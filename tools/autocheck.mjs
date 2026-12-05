// `npm run autocheck`: gameplay invariant checks in headless Chromium through `window.dh2check`
// (src/autocheck.ts), next to `npm run smoke` / `npm run storycrawl`. Prints a short pass/fail report.
//
//   node tools/autocheck.mjs [--checks saveload,gvars,barter] [--maps a,b] [--json out.json]
//                            [--gvar-maps a,b] [--gvar-saves x.json,y.json] [--barter-map klamall]
//                            [--backend lua|vm] [--data <checkout with the extracted data>] [--warnings]
//
// saveload  every map in maps.txt that has a maps/<name>.json (or --maps): enter, save, load,
//           compare the player, the inventory, GVARs, MVARs and every object (known_bugs AG9)
// gvars     the story crawler over --gvar-maps (default its own maps), then each exported save in
//           --gvar-saves (agent_saves/, loaded and crawled on its map), with a watcher on every
//           GVAR write: counters below 0, story states going back or skipping steps (AG8)
// barter    trades through the barter screen on --barter-map; money and items conserved
// errors    the error log in each exported save (agent_saves/, or --error-saves a.json,b.json)
//
// After the checks it lists the errors and warnings the games in the browsers logged
// (src/errorLog.ts: one line per kind, with a count; --all-errors for all of them). Listed, not failed.
//
// Needs the extracted game data: local only, like smoke / storycrawl. In a git worktree without
// the data, files are served from the main checkout (agent/server.py --fallback); --data or
// AUTOCHECK_DATA names another. Environment: AUTOCHECK_PORT (default 8128), PARITY_PYTHON.
import { spawn, execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { parseGvarDefines, parseGvarNames } from '../js/autocheck/gvarRules.js'
import { ErrorLog, errorLogTable } from '../js/errorLog.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const port = Number(process.env.AUTOCHECK_PORT || 8128)
const arg = (name) => {
    const i = process.argv.indexOf(name)
    return i >= 0 ? process.argv[i + 1] : null
}
const list = (s) => (s ? s.split(',').filter(Boolean) : null)
const checks = list(arg('--checks')) ?? ['saveload', 'gvars', 'barter']
const backend = arg('--backend') || 'lua'
const jsonOut = arg('--json')
const BATCH = 20 // maps per browser: a fresh one now and then keeps memory down

function dataDir() {
    const named = arg('--data') || process.env.AUTOCHECK_DATA
    if (named) return named
    if (existsSync(join(root, 'maps'))) return root
    try {
        // the main worktree (the first one listed) has the extracted data
        const out = execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd: root, encoding: 'utf8' })
        const main = out.match(/^worktree (.+)$/m)?.[1]
        if (main && existsSync(join(main, 'maps'))) return main
    } catch {
        // not a git checkout
    }
    return null
}

const data = dataDir()
if (!data) {
    console.error('autocheck: no maps/ found. Extract the game data first (README.md), or pass --data <checkout>.')
    process.exit(2)
}
if (!existsSync(join(root, 'js', 'main.js'))) {
    console.error('autocheck: no js/ — run `npx tsc` first (npm run autocheck does).')
    process.exit(2)
}

/** maps.txt map_name entries (the .map file) that have a converted map, in maps.txt order (data.ts
 *  parseMapInfo reads the same file). */
function gameMaps() {
    const text = readFileSync(join(data, 'data', 'data', 'maps.txt'), 'latin1')
    const names = []
    for (const m of text.matchAll(/^\s*map_name\s*=\s*([^;\r\n]+)/gim)) {
        const name = m[1].trim().toLowerCase()
        if (existsSync(join(data, 'maps', name + '.json')) && !names.includes(name)) names.push(name)
    }
    return names
}

function startServer() {
    const candidates = process.env.PARITY_PYTHON ? [process.env.PARITY_PYTHON] : ['python', 'python3']
    const args = ['agent/server.py', '--port', String(port), '--root', root, '--fallback', data]
    return new Promise((resolve, reject) => {
        const tryNext = (i, lastError) => {
            if (i >= candidates.length) return reject(new Error(`autocheck: could not start python (${lastError})`))
            // stdio 'ignore': an unread pipe fills up and blocks the server
            const proc = spawn(candidates[i], args, { cwd: root, stdio: 'ignore' })
            proc.once('error', (e) => tryNext(i + 1, e.message))
            proc.once('spawn', () => resolve(proc))
        }
        tryNext(0)
    })
}

async function waitForServer(base) {
    for (let i = 0; i < 100; i++) {
        try {
            if ((await fetch(base + 'play.html')).ok) return
        } catch {
            // not listening yet
        }
        await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error(`autocheck: server did not answer on port ${port}`)
}

async function launchBrowser() {
    const args = [
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--autoplay-policy=no-user-gesture-required',
    ]
    try {
        return await chromium.launch({ headless: true, args })
    } catch {
        return await chromium.launch({ headless: true, args, channel: 'chrome' })
    }
}

function withTimeout(promise, ms, what) {
    let timer
    return Promise.race([
        promise,
        new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`${what}: no answer in ${ms / 1000} s`)), ms)
        }),
    ]).finally(() => clearTimeout(timer))
}

/** A browser with the game booted on `map`; `errors` collects page errors. */
async function boot(base, map) {
    const browser = await launchBrowser()
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(`${base}play.html?${map}#agent&nomovies&dev&script_backend=${backend}`, { timeout: 60000 })
    await page.waitForFunction(
        () =>
            window.globalState &&
            window.globalState.gMap &&
            window.globalState.player &&
            window.dh2check &&
            !window.globalState.isLoading &&
            !window.globalState.isInitializing,
        null,
        { timeout: 120000, polling: 250 },
    )
    return { browser, page, errors }
}

const close = (b) => b && withTimeout(b.close(), 10000, 'browser.close').catch(() => {})
const report = {}
// every browser's error log (src/errorLog.ts), added up: listed after the checks
const sessionErrors = new ErrorLog()

/** Close a session's browser, keeping the errors and warnings its game logged. */
async function closeSession(session) {
    if (!session?.browser) return
    const log = await withTimeout(
        session.page.evaluate(() => window.dh2check?.errorLog()),
        10000,
        'errorLog',
    ).catch(() => null)
    sessionErrors.merge(log)
    await close(session.browser)
}
let failures = 0
const fmt = (v) => JSON.stringify(v)

// ─── save / load ──────────────────────────────────────────────────────────────

async function checkSaveLoad(base) {
    const maps = list(arg('--maps')) ?? gameMaps()
    const results = []
    const seen = new Map() // mismatch list → first map with it
    let session = null
    for (let i = 0; i < maps.length; i++) {
        const map = maps[i]
        if (!session || i % BATCH === 0) {
            await closeSession(session)
            session = await boot(base, map).catch((e) => ({ failed: e.message }))
            if (session.failed) {
                results.push({ map, status: 'error', reason: 'boot: ' + session.failed, mismatches: [] })
                session = null
                continue
            }
        }
        const errorsBefore = session.errors.length
        const r = await withTimeout(
            session.page.evaluate((m) => window.dh2check.saveLoad(m), map),
            180000,
            `saveLoad ${map}`,
        ).catch((e) => ({ map, status: 'error', reason: e.message.split('\n')[0], mismatches: [] }))
        r.pageErrors = session.errors.slice(errorsBefore)
        results.push(r)
        const fails = r.mismatches.filter((m) => m.severity === 'fail')
        const warns = r.mismatches.length - fails.length
        const tag = { ok: 'ok  ', mismatch: 'FAIL', skipped: 'skip', error: 'ERR ' }[r.status] ?? r.status
        // one bug shows on every map (the dude's inventory goes along): list it once
        const key = fmt(fails.map((m) => [m.what, m.before, m.after]))
        const sameAs = fails.length ? seen.get(key) : undefined
        if (fails.length && !sameAs) seen.set(key, map)
        console.log(
            `${tag} saveload ${map}` +
                (r.reason ? ` (${r.reason.split('\n')[0]})` : '') +
                (fails.length ? `: ${fails.length} mismatches` : '') +
                (sameAs ? `, the same as ${sameAs}` : '') +
                (warns ? ` (${warns} warnings)` : ''),
        )
        if (!sameAs)
            for (const m of fails.slice(0, 8)) console.log(`       ${m.what}: ${fmt(m.before)} → ${fmt(m.after)}`)
        if (process.argv.includes('--warnings'))
            for (const m of r.mismatches.filter((x) => x.severity === 'warn').slice(0, 8))
                console.log(`       warn ${m.what}: ${fmt(m.before)} → ${fmt(m.after)}`)
        if (r.status === 'error' || r.reason === 'player dead') {
            // a stuck page, or a map that killed the dude: the next map starts in a new browser
            await closeSession(session)
            session = null
        }
    }
    await closeSession(session)
    const count = (s) => results.filter((r) => r.status === s).length
    const summary = `${results.length} maps: ${count('ok')} ok, ${count('mismatch')} mismatch, ${count('skipped')} skipped, ${count('error')} error`
    failures += count('mismatch') + count('error')
    report.saveload = { summary, results }
    return summary
}

// ─── GVAR watcher ─────────────────────────────────────────────────────────────

async function checkGvars(base) {
    // GVAR names: the scripts' global.h when the script sources are there, else vault13.gam's order
    const header = join(data, 'data', 'scripts_src', 'headers', 'global.h')
    const gam = join(data, 'data', 'data', 'vault13.gam')
    const names = existsSync(header)
        ? parseGvarDefines(readFileSync(header, 'latin1'))
        : existsSync(gam)
          ? parseGvarNames(readFileSync(gam, 'latin1'))
          : {}
    const runs = []
    const crawlMaps = list(arg('--gvar-maps'))
    const saves = list(arg('--gvar-saves')) ?? []
    const jobs = [{ label: `story crawler ${crawlMaps ? crawlMaps.join(',') : '(default maps)'}`, maps: crawlMaps }]
    for (const s of saves) jobs.push({ label: `save ${s}`, save: s })
    for (const job of jobs) {
        let session
        try {
            session = await boot(base, 'arvillag')
            const r = await withTimeout(
                session.page.evaluate(
                    async ({ job, names }) => {
                        window.Config.engine.debug = true
                        let maps = job.maps ?? undefined
                        if (job.save) {
                            const id = await window.dh2agent.importSave(job.save)
                            await window.dh2agent.load(id)
                            maps = [window.globalState.gMap.name]
                        }
                        window.dh2check.watchGvars(names)
                        const crawl = await window.autoCrawler.runStoryCrawler(maps ? { maps } : {})
                        const rep = window.dh2check.gvarReport()
                        return { ...rep, steps: crawl?.summary?.steps ?? 0, maps: crawl?.maps?.map((m) => m.map) ?? [] }
                    },
                    { job, names },
                ),
                1800000,
                job.label,
            )
            runs.push({ label: job.label, ...r, pageErrors: session.errors })
            const fails = r.flags.filter((f) => f.severity === 'fail')
            console.log(
                `${fails.length ? 'FAIL' : 'ok  '} gvars ${job.label}: ${r.writes} writes over ${r.steps} steps` +
                    ` (${r.maps.join(',')}), ${fails.length} fails, ${r.flags.length - fails.length} warnings`,
            )
            for (const f of r.flags.slice(0, 12))
                console.log(`       ${f.severity === 'fail' ? 'FAIL' : 'warn'} ${f.rule} [${f.write.map}] ${f.detail}`)
            failures += fails.length
        } catch (e) {
            failures++
            runs.push({ label: job.label, error: e.message })
            console.log(`ERR  gvars ${job.label}: ${e.message.split('\n')[0]}`)
        } finally {
            await closeSession(session)
        }
    }
    const nFlags = runs.reduce((n, r) => n + (r.flags?.length ?? 0), 0)
    const nFails = runs.reduce((n, r) => n + (r.flags?.filter((f) => f.severity === 'fail').length ?? 0), 0)
    const summary = `${runs.length} runs, ${runs.reduce((n, r) => n + (r.writes ?? 0), 0)} writes: ${nFails} fails, ${nFlags - nFails} warnings, ${runs.filter((r) => r.error).length} errors`
    report.gvars = { summary, runs }
    return summary
}

// ─── barter ───────────────────────────────────────────────────────────────────

async function checkBarter(base) {
    const map = arg('--barter-map') || 'klamall'
    let session
    try {
        session = await boot(base, map)
        const r = await withTimeout(
            session.page.evaluate(() => window.dh2check.barter()),
            60000,
            'barter',
        )
        if (!r) throw new Error(`no merchant on ${map}`)
        let problems = 0
        for (const s of r.steps) {
            problems += s.problems.length
            console.log(
                `${s.problems.length ? 'FAIL' : 'ok  '} barter ${s.step}: ${s.accepted ? 'accepted' : 'refused'}`,
            )
            for (const p of s.problems) console.log(`       ${p}`)
        }
        for (const e of session.errors) console.log(`       page error: ${e.split('\n')[0]}`)
        failures += problems + session.errors.length
        const summary = `${r.steps.length} trades with ${r.merchant} on ${map}: ${problems} problems, ${session.errors.length} page errors`
        report.barter = { summary, ...r, pageErrors: session.errors }
        return summary
    } catch (e) {
        failures++
        report.barter = { summary: 'error: ' + e.message.split('\n')[0] }
        console.log(`ERR  barter: ${e.message.split('\n')[0]}`)
        return report.barter.summary
    } finally {
        await closeSession(session)
    }
}

// ─── error logs of exported saves ─────────────────────────────────────────────

/** The error log each exported save carries (src/errorLog.ts; no browser needed): every save in
 *  agent_saves/, or --error-saves a.json,b.json. Read only: lists, never fails. */
function checkErrorSaves() {
    const dir = join(data, 'agent_saves')
    const files =
        list(arg('--error-saves')) ??
        (existsSync(dir) ? readdirSync(dir).filter((f) => /\.json$/.test(f) && !f.endsWith('.tmp')) : [])
    const all = new ErrorLog()
    let withLog = 0
    for (const f of files) {
        try {
            const save = JSON.parse(readFileSync(join(dir, f), 'utf8'))
            if (!save.errorLog) continue
            withLog++
            all.merge(save.errorLog)
            const n = Object.keys(save.errorLog.entries ?? {}).length
            console.log(`     errors ${f}: ${n} kinds, ${errorLogTable(save.errorLog).filter(isBad).length} errors`)
        } catch (e) {
            console.log(`ERR  errors ${f}: ${e.message.split('\n')[0]}`)
        }
    }
    printErrors('errors in the saves (added up)', all.toJSON())
    report.errorSaves = { files: files.length, withLog, log: all.toJSON() }
    return `${files.length} saves, ${withLog} with an error log, ${all.entries.size} kinds`
}

const isBad = (row) => /^(uncaught|rejection|error)/.test(row.level) && !row.level.includes('(expected)')

function printErrors(title, log) {
    const rows = errorLogTable(log)
    if (!rows.length) return
    const limit = process.argv.includes('--all-errors') ? rows.length : 15
    console.log(`\n── ${title}: ${rows.length} kinds, ${rows.filter(isBad).length} errors ──`)
    for (const r of rows.slice(0, limit))
        console.log(`  ${String(r.count).padStart(6)} ${r.level.padEnd(18)} ${r.text}${r.maps ? `  [${r.maps}]` : ''}`)
    if (rows.length > limit) console.log(`  … ${rows.length - limit} more (--all-errors, or --json)`)
}

// ─── main ─────────────────────────────────────────────────────────────────────

const server = await startServer()
const summaries = []
const started = Date.now()
try {
    const base = `http://127.0.0.1:${port}/`
    await waitForServer(base)
    const run = { saveload: checkSaveLoad, gvars: checkGvars, barter: checkBarter, errors: checkErrorSaves }
    for (const c of checks) {
        if (!run[c]) {
            console.error(`autocheck: unknown check ${c} (saveload, gvars, barter, errors)`)
            failures++
            continue
        }
        summaries.push(`${c}: ${await run[c](base)}`)
    }
} catch (e) {
    failures++
    console.error(e.message)
} finally {
    server.kill()
}
// what the games in the browsers logged (listed, not failed: much of it is old noise)
printErrors('errors and warnings the games logged', sessionErrors.toJSON())
report.errors = sessionErrors.toJSON()
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(report, null, 1))
console.log(`\n── autocheck (${backend}, ${Math.round((Date.now() - started) / 1000)} s) ──`)
for (const s of summaries) console.log('  ' + s)
console.log(failures ? `autocheck: FAILED (${failures})` : 'autocheck: OK')
process.exit(failures ? 1 : 0)
