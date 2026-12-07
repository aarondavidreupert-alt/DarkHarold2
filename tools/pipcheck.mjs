// npm run pipcheck — the Pip-Boy STATUS page against fallout2-ce pipboy.cc. The quest and holodisk
// tables are read from data/data/quests.txt and holodisk.txt as CE questInit / holodiskInit do
// (fileReadString, leading blanks and '#' lines skipped, strtok on " \t,", a line short of fields
// dropped, atoi; the quests sorted by location — questDescriptionCompare looks at nothing else, and
// CE's qsort leaves the order inside a location to the C library, so this keeps quests.txt's) and
// compared with DH2's (dh2check.pipTexts). Then for seeded GVAR states (dh2check.pipTry renders the
// page and opens each location) the page follows CE pipboyWindowHandleStatus /
// pipboyWindowRenderQuestLocationList:
//   - a location for each run of quests of one location that has a quest with GVAR ≥ its display
//     threshold, in table order; the holodisks whose GVAR is not 0, in holodisk.txt order;
//   - a location's list: "N. text" for each of its shown quests, struck through once the GVAR
//     reaches the completed threshold.
// The texts are DH2's own map.msg / quests.msg / pipboy.msg (pipTexts).
//
//   node tools/pipcheck.mjs [--cases N] [--seed S] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

const atoi = (s) => {
    const m = /^[ \t]*[+-]?\d+/.exec(s)
    return m ? parseInt(m[0], 10) : 0
}

/** pipboy.cc questInit / holodiskInit's line reading: the first `n` fields of each kept line. */
export function ceTable(text, n) {
    const rows = []
    for (const raw of text.split('\n')) {
        // fileReadString keeps the line ending; strtok's delimiters do not include '\r' / '\n'
        const pch = raw.replace(/^\s+/, '')
        if (pch.startsWith('#')) {
            continue
        }
        const toks = pch.split(/[ \t,]+/).filter((t) => t !== '')
        if (toks.length < n) {
            continue
        }
        rows.push(toks.slice(0, n).map(atoi))
    }
    return rows
}

export function ceQuests(text) {
    return ceTable(text, 5)
        .map(([location, description, gvar, display, completed]) => ({
            location,
            description,
            gvar,
            display,
            completed,
        }))
        .sort((a, b) => a.location - b.location)
}

export function ceHolodisks(text) {
    return ceTable(text, 3).map(([gvar, name]) => ({ gvar, name }))
}

/** pipboyWindowRenderQuestLocationList, pipboyWindowHandleStatus (a location's list), the holodisks. */
export function cePage(t, gvar) {
    const g = (n) => gvar[n] ?? 0
    const locations = []
    const quests = []
    for (let i = 0; i < t.quests.length; i++) {
        const q = t.quests[i]
        if (q.display > g(q.gvar)) {
            continue
        }
        locations.push(t.map[q.location] ?? '')
        const lines = []
        let number = 1
        for (let k = i; k < t.quests.length; k++) {
            const r = t.quests[k]
            if (g(r.gvar) >= r.display) {
                lines.push({ text: `${number}. ${t.quest[r.description] ?? ''}`, strike: g(r.gvar) >= r.completed })
                number++
            }
            if (k !== t.quests.length - 1 && r.location !== t.quests[k + 1].location) {
                break
            }
        }
        quests.push({ location: t.map[q.location] ?? '', lines })
        // skip the quests of the same location
        while (i < t.quests.length - 1 && t.quests[i].location === t.quests[i + 1].location) {
            i++
        }
    }
    const disks = t.holodisks.filter((h) => g(h.gvar) !== 0).map((h) => t.pipboy[h.name] ?? '')
    return { locations, disks, quests }
}

export function makeCases(t, n, seed) {
    const d = dice(seed)
    const cases = []
    for (let i = 0; i < n; i++) {
        const set = []
        const k = d.int(0, 25)
        for (let j = 0; j < k; j++) {
            const q = d.pick(t.quests)
            set.push([
                q.gvar,
                d.pick([q.display - 1, q.display, q.display + 1, q.completed - 1, q.completed, q.completed + 3, 0]),
            ])
        }
        for (const h of t.holodisks) {
            if (d.chance(0.1)) {
                set.push([h.gvar, d.pick([1, 2, -1])])
            }
        }
        cases.push(set)
    }
    return cases
}

async function play(n, seed, data) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.PIPCHECK_PORT || 8162)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        const t = await session.page.evaluate(() => window.dh2check.pipTexts())
        const cases = makeCases(t, n, seed)
        const results = []
        for (let i = 0; i < cases.length; i += 100) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.pipTry(cs), cases.slice(i, i + 100)),
                180000,
                'pipTry',
            )
            for (const x of r) {
                results.push({ ...x, case: x.case + i })
            }
        }
        return { t, cases, results, pageErrors: session.errors, data }
    } finally {
        if (session) {
            await close(session.browser)
        }
        server.kill()
    }
}

export function compare(t, set, r) {
    if (r.error) {
        return [{ key: 'error', text: r.error.split('\n')[0] }]
    }
    const gvar = {}
    for (const [g, v] of set) {
        gvar[g] = v
    }
    const exp = cePage(t, gvar)
    const label = set.map(([g, v]) => `${g}=${v}`).join(' ')
    const out = []
    for (const k of ['locations', 'disks', 'quests']) {
        const a = JSON.stringify(r[k])
        const b = JSON.stringify(exp[k])
        if (a !== b) {
            out.push({ key: k, text: `${label}: DH2 ${a.slice(0, 300)}, CE ${b.slice(0, 300)}` })
        }
    }
    return out
}

async function main() {
    const args = process.argv.slice(2)
    const opt = (name, def) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : def
    }
    const n = Number(opt('--cases', 500))
    const seed = Number(opt('--seed', 1))
    const data = dataDir(path.join(here, '..'), undefined)
    const t0 = Date.now()
    const { t, cases, results, pageErrors } = await play(n, seed, data)
    const groups = new Map()
    let count = 0
    const add = (f) => {
        count++
        if (!groups.has(f.key)) {
            groups.set(f.key, [])
        }
        groups.get(f.key).push(f)
    }
    // the tables themselves (the page's start state has the GVARs of a new game: zeros for quests;
    // the cases set every GVAR they use, so the start state does not decide them)
    const read = (f) => fs.readFileSync(path.join(data, 'data', 'data', f), 'latin1').replace(/\r\n/g, '\n')
    const q = ceQuests(read('quests.txt'))
    const h = ceHolodisks(read('holodisk.txt'))
    if (JSON.stringify(q) !== JSON.stringify(t.quests)) {
        add({ key: 'table: quests.txt', text: `DH2 ${t.quests.length} rows, CE ${q.length} rows` })
    }
    if (JSON.stringify(h) !== JSON.stringify(t.holodisks)) {
        add({ key: 'table: holodisk.txt', text: `DH2 ${t.holodisks.length} rows, CE ${h.length} rows` })
    }
    for (const r of results) {
        for (const f of compare(t, cases[r.case], r)) {
            add(f)
        }
    }
    const keys = [...groups.keys()].sort()
    if (args.includes('--json')) {
        console.log(
            JSON.stringify(
                keys.map((k) => groups.get(k)),
                null,
                1,
            ),
        )
    } else {
        for (const k of keys) {
            const g = groups.get(k)
            console.log(`${k}: ${g.length}× — ${g[0].text}`)
            if (args.includes('--verbose')) {
                for (const f of g.slice(1, 6)) {
                    console.log(`    ${f.text}`)
                }
            }
        }
    }
    if (pageErrors.length) {
        console.log(`page errors: ${pageErrors.slice(0, 5).join(' | ')}`)
    }
    console.log(
        `pipcheck: ${t.quests.length} quests, ${t.holodisks.length} holodisks, ${results.filter((r) => !r.error).length}/${n} pages (seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
    )
    if (keys.length) {
        process.exitCode = 1
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => {
        console.error(e)
        process.exit(2)
    })
}
