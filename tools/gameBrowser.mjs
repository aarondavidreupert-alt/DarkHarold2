// Headless game sessions for the DH2 check tools (tools/autocheck.mjs, tools/questcheck.mjs):
// the extracted data, agent/server.py, a swiftshader Chromium with the game booted.

import { spawn, execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'

/** The checkout with the extracted data: `named`, this one, or the main worktree. */
export function dataDir(root, named) {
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

/** agent/server.py serving `root`, with the data from `data`. */
export function startServer(root, data, port) {
    const candidates = process.env.PARITY_PYTHON ? [process.env.PARITY_PYTHON] : ['python', 'python3']
    const args = ['agent/server.py', '--port', String(port), '--root', root, '--fallback', data]
    return new Promise((resolve, reject) => {
        const tryNext = (i, lastError) => {
            if (i >= candidates.length) return reject(new Error(`could not start python (${lastError})`))
            // stdio 'ignore': an unread pipe fills up and blocks the server
            const proc = spawn(candidates[i], args, { cwd: root, stdio: 'ignore' })
            proc.once('error', (e) => tryNext(i + 1, e.message))
            proc.once('spawn', () => resolve(proc))
        }
        tryNext(0)
    })
}

export async function waitForServer(base) {
    for (let i = 0; i < 100; i++) {
        try {
            if ((await fetch(base + 'play.html')).ok) return
        } catch {
            // not listening yet
        }
        await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error(`server did not answer at ${base}`)
}

export async function launchBrowser() {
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

export function withTimeout(promise, ms, what) {
    let timer
    return Promise.race([
        promise,
        new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`${what}: no answer in ${ms / 1000} s`)), ms)
        }),
    ]).finally(() => clearTimeout(timer))
}

/** A browser with the game booted on `map`; `errors` collects page errors. */
export async function boot(base, map, backend) {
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

export const close = (b) => b && withTimeout(b.close(), 10000, 'browser.close').catch(() => {})
