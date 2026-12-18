// `npm run smoke`: boots play.html?<map> in headless Chromium against a local `python -m http.server`
// and fails on any uncaught page error or console error while the map loads and the game runs for a
// few seconds. Complements `npm run parity` (which only loads the modules and runs scripts) for
// changes to startup, loading, rendering and the game loop.
//
//   node tools/smoke.mjs [map ...]     default: artemple klamall denbus1
//
// Needs the extracted game data, so it is a local script, not in GitHub CI (like tools/parity.mjs).
// Environment: SMOKE_PORT (default 8126), PARITY_PYTHON, SMOKE_SCREENSHOT_DIR (writes <map>.png).
//
// SMOKE_IMPORT=1 boots the maps from the browser import alone (wiki/browser_import_plan.md): a Node
// server serves the project without art/ proto/ maps/ data/ audio/ mods/ fallout2.cfg and the
// generated lut/ files, so every game file comes from the service worker (sw.js) out of OPFS. The
// import lives in a Playwright profile, SMOKE_IMPORT_PROFILE (default <tmp>/dh2-smoke-import; OPFS is
// per origin: keep SMOKE_PORT), made once by picking SMOKE_IMPORT_SRC (the Fallout 2 install folder;
// default the Steam one) in import.html's folder input, as a player does — the .dat files, the loose
// data/ files and sound/music — about 6 min headless; SMOKE_IMPORT=fresh deletes the profile and imports
// again (after a change to src/import/). It also checks the play.html guard: no data → the message; a hard reload
// → one reload, then the boot. Any synchronous request for a game file fails the map, as the
// service worker never sees it (Chromium). The import stays in the profile: never commit it.
import { execFileSync, spawn } from 'node:child_process'
import { createReadStream, existsSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const root = fileURLToPath(new URL('..', import.meta.url))
const port = Number(process.env.SMOKE_PORT || 8126)
const maps = process.argv.slice(2).length ? process.argv.slice(2) : ['artemple', 'klamall', 'denbus1']
const shotDir = process.env.SMOKE_SCREENSHOT_DIR
const importMode = process.env.SMOKE_IMPORT
const importSrc = process.env.SMOKE_IMPORT_SRC || 'C:/Program Files (x86)/Steam/steamapps/common/Fallout 2'
const importProfile = process.env.SMOKE_IMPORT_PROFILE || join(tmpdir(), 'dh2-smoke-import')
/** What the service worker answers from the import (src/import/swServe.ts); a sync XHR there misses it. */
const IMPORT_PATH = /^(art|proto|maps|lut|data|audio|fallout2\.cfg)/

if (importMode) {
    if (!existsSync(join(importSrc, 'master.dat'))) {
        console.error(`smoke: no master.dat in ${importSrc}. Set SMOKE_IMPORT_SRC to the Fallout 2 install folder.`)
        process.exit(2)
    }
} else if (!existsSync(root + 'maps')) {
    console.error('smoke: no maps/ in the project root. Extract the game data first (see README.md).')
    process.exit(2)
}

function startServer() {
    const candidates = process.env.PARITY_PYTHON ? [process.env.PARITY_PYTHON] : ['python', 'python3']
    return new Promise((resolve, reject) => {
        const tryNext = (i, lastError) => {
            if (i >= candidates.length) return reject(new Error(`smoke: could not start python (${lastError})`))
            const proc = spawn(candidates[i], ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], {
                cwd: root,
                stdio: 'ignore', // never 'pipe' without reading it: the request log fills the pipe and the server blocks
            })
            proc.once('error', (e) => tryNext(i + 1, e.message))
            proc.once('spawn', () => resolve(proc))
        }
        tryNext(0)
    })
}

const TYPES = {
    '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
    '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.wasm': 'application/wasm',
    '.glsl': 'text/plain', '.txt': 'text/plain', '.woff': 'font/woff', '.dat': 'application/octet-stream',
}

/** SMOKE_IMPORT: the project without its game data (the tracked lut/ files stay). */
function startImportServer() {
    const tracked = new Set(execFileSync('git', ['ls-files', 'lut'], { cwd: root, encoding: 'utf8' }).split('\n'))
    const hidden = (p) => /^(art|proto|maps|data|audio|mods|fallout2\.cfg)(\/|$)/i.test(p) || (/^lut\//i.test(p) && !tracked.has(p))
    const server = createServer((req, res) => {
        const path = decodeURIComponent(new URL(req.url, 'http://x').pathname).slice(1) || 'index.html'
        const file = !path.includes('..') && !hidden(path) ? join(root, path) : null
        let stat = null
        try {
            stat = file && statSync(file)
        } catch {
            // missing
        }
        if (!stat || !stat.isFile()) {
            res.writeHead(404).end()
            return
        }
        res.writeHead(200, {
            'Content-Type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream',
            'Content-Length': stat.size,
            'Last-Modified': stat.mtime.toUTCString(),
            'Cache-Control': 'no-cache',
        })
        if (req.method === 'HEAD') res.end()
        else createReadStream(file).pipe(res)
    })
    return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ kill: () => server.close() })))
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
    throw new Error(`smoke: http.server did not answer on port ${port}`)
}

const browserArgs = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required']

async function launchBrowser() {
    try {
        return await chromium.launch({ headless: true, args: browserArgs })
    } catch {
        return await chromium.launch({ headless: true, args: browserArgs, channel: 'chrome' })
    }
}

/** SMOKE_IMPORT: the persistent profile that holds the import (OPFS + the service worker). A
 *  persistent context is its own browser: close() closes both. */
async function launchImportProfile() {
    const opts = { headless: true, args: browserArgs, viewport: { width: 800, height: 600 } }
    try {
        return await chromium.launchPersistentContext(importProfile, opts)
    } catch {
        return await chromium.launchPersistentContext(importProfile, { ...opts, channel: 'chrome' })
    }
}

/** Whether import.html's manifest is in the profile's OPFS. */
function hasImport(page) {
    return page.evaluate(async () => {
        try {
            const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('dh2import')
            return JSON.parse(await (await (await dir.getFileHandle('import.json')).getFile()).text())
        } catch {
            return null
        }
    })
}

/** SMOKE_IMPORT: the guard without data, then the import into the profile (once, or again for
 *  SMOKE_IMPORT=fresh). Returns the problems found. */
async function prepareImport(base) {
    const problems = []
    // a profile without the import: play.html must say so instead of booting (src/dataGuard.ts)
    const bare = await launchBrowser()
    try {
        const page = await bare.newPage()
        await page.goto(base + 'play.html', { timeout: 60000 })
        await page.waitForSelector('#noGameData', { timeout: 15000 })
        console.log('ok   guard: no game data → the message linking to import.html')
    } catch (e) {
        problems.push('guard without data: ' + e.message.split('\n')[0])
    } finally {
        await withTimeout(bare.close(), 10000, 'browser.close').catch(() => {})
    }

    if (importMode === 'fresh') rmSync(importProfile, { recursive: true, force: true })
    const context = await launchImportProfile()
    try {
        const page = context.pages()[0] || (await context.newPage())
        await page.goto(base + 'import.html', { timeout: 60000 })
        let manifest = await hasImport(page)
        if (!manifest || importMode === 'fresh') {
            console.log(`importing ${importSrc} into ${importProfile} ...`)
            const t0 = Date.now()
            // the install folder, as a player picks it (import.html sorts out the archives, data/, music)
            await page.setInputFiles('#folder', importSrc)
            await page.waitForFunction(() => !document.getElementById('start').disabled, null, { timeout: 120000 })
            console.log('  picked: ' + (await page.textContent('#picked')).split('\n').join(', '))
            await page.click('#start')
            await page.waitForFunction(
                () => window.dh2ImportResult || document.getElementById('log').textContent.includes('ERROR'),
                null, { timeout: 15 * 60000, polling: 1000 })
            const log = await page.evaluate(() => document.getElementById('log').textContent)
            if (log.includes('ERROR')) throw new Error('import failed:\n' + log.split('\n').filter((l) => l.includes('ERROR')).join('\n'))
            manifest = await hasImport(page)
            console.log(`imported in ${Math.round((Date.now() - t0) / 1000)} s: ${manifest.files} files, ${Math.round(manifest.bytes / 1e6)} MB`)
        } else {
            console.log(`using the import of ${manifest.date} in ${importProfile} (SMOKE_IMPORT=fresh imports again)`)
        }
    } catch (e) {
        problems.push('import: ' + e.message)
    } finally {
        await withTimeout(context.close(), 10000, 'context.close').catch(() => {})
    }
    return problems
}

/** Reject after `ms`: page.evaluate has no timeout of its own, and a busy page never answers. */
function withTimeout(promise, ms, what) {
    let timer
    return Promise.race([promise, new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${what}: no answer in ${ms / 1000} s`)), ms)
    })]).finally(() => clearTimeout(timer))
}

const server = importMode ? await startImportServer() : await startServer()
let browser
let failed = 0
try {
    const base = `http://127.0.0.1:${port}/`
    await waitForServer(base)
    if (importMode) {
        const problems = await prepareImport(base)
        if (problems.length) {
            for (const p of problems) console.log('FAIL ' + p)
            throw new Error('smoke: the import setup failed')
        }
    }
    for (const map of maps) {
        if (browser) await withTimeout(browser.close(), 10000, 'browser.close').catch(() => {})
        browser = importMode ? await launchImportProfile() : await launchBrowser()
        const page = importMode ? browser.pages()[0] || (await browser.newPage()) : await browser.newPage({ viewport: { width: 800, height: 600 } })
        const problems = []
        page.on('pageerror', (e) => problems.push('page error: ' + (e.stack || e.message)))
        const missing = []
        page.on('console', (m) => {
            // 404s are probes for optional files (data/scripts/<name>.lua, mod copies): listed, not failures
            if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) problems.push('console error: ' + m.text())
        })
        page.on('response', (r) => {
            if (r.status() === 404) missing.push(r.url().slice(base.length))
        })
        // count synchronous XHRs (wiki/code_quality.md Q13: they freeze the page while they wait)
        await page.addInitScript(() => {
            const open = XMLHttpRequest.prototype.open
            window.__syncXhr = []
            XMLHttpRequest.prototype.open = function (method, url, async, ...rest) {
                if (async === false) window.__syncXhr.push(String(url))
                return open.call(this, method, url, async === undefined ? true : async, ...rest)
            }
        })
        const started = Date.now()
        await page.goto(`${base}play.html?${map}`, { timeout: 60000 }).catch((e) => problems.push('goto: ' + e.message))
        const booted = () => page.waitForFunction(
            () => window.globalState && window.globalState.gMap && window.globalState.player &&
                !window.globalState.isLoading && !window.globalState.isInitializing,
            null, { timeout: 120000, polling: 250 })
        let state = 'timeout'
        try {
            if (importMode && map === maps[0]) {
                // a hard reload (Ctrl+Shift+R) bypasses the service worker: the guard reloads once
                await booted()
                const cdp = await browser.newCDPSession(page)
                await cdp.send('Page.reload', { ignoreCache: true })
                await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 60000 })
                console.log('ok   guard: hard reload → reloaded under the service worker')
            }
            await booted()
            state = 'loaded'
            // let the game loop run: scripts' map_enter / critter_p_proc, timed events, rendering
            await page.waitForTimeout(4000)
        } catch {
            // reported below
        }
        const info = await withTimeout(page.evaluate(() => {
            const g = window.globalState
            return g && g.gMap ? { map: g.gMap.name, objects: g.gMap.getObjects().length, tick: g.gameTickTime,
                syncXhr: window.__syncXhr.length, sw: !!navigator.serviceWorker?.controller } : null
        }), 15000, 'reading the game state').catch((e) => { problems.push(e.message); return null })
        if (importMode && info) {
            // the service worker never sees a synchronous request (Chromium): each one of a game file failed
            const missed = (await page.evaluate(() => window.__syncXhr))
                .map((u) => u.replace(/^https?:\/\/[^/]+\//, ''))
                .filter((u) => IMPORT_PATH.test(u))
            info.syncXhrMissed = missed.length
            for (const u of missed) problems.push('synchronous request the service worker does not answer: ' + u)
            if (!info.sw) problems.push('play.html is not controlled by the service worker')
        }
        if (shotDir) {
            await withTimeout(page.screenshot({ path: `${shotDir}/${map}.png` }), 30000, 'screenshot')
                .catch((e) => console.log('  (no screenshot: ' + e.message.split('\n')[0] + ')'))
        }
        const secs = Math.round((Date.now() - started) / 1000)
        if (state !== 'loaded' || problems.length) {
            failed++
            console.log(`FAIL ${map} (${state}, ${secs} s) ${JSON.stringify(info)}`)
            for (const p of problems.slice(0, 20)) console.log('  ' + p.split('\n').slice(0, 6).join('\n    '))
        } else {
            console.log(`ok   ${map} (${secs} s) ${JSON.stringify(info)}`)
        }
        if (process.env.SMOKE_SYNC_XHR && info) {
            const urls = await page.evaluate(() => window.__syncXhr)
            const kinds = {}
            for (const u of urls) {
                const k = u.replace(/^https?:\/\/[^/]+\//, '').replace(/[^/]+$/, '*')
                kinds[k] = (kinds[k] || 0) + 1
            }
            console.log('  sync XHR by folder: ' + JSON.stringify(kinds))
            if (process.env.SMOKE_SYNC_XHR === 'all') console.log(urls.map((u) => '    ' + u).join('\n'))
        }
        if (missing.length) console.log(`  404 (optional files): ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ', ...' : ''}`)
        await withTimeout(page.close(), 10000, 'page.close').catch(() => {})
    }
} catch (e) {
    failed++
    console.error(e.message)
} finally {
    if (browser) await withTimeout(browser.close(), 10000, 'browser.close').catch(() => {})
    server.kill()
}
console.log(failed ? `smoke: ${failed} of ${maps.length} failed` : `smoke: all ${maps.length} maps OK`)
process.exit(failed ? 1 : 0)
