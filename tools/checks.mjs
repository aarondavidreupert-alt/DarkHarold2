// npm run checks — every `npm run <name>check` (package.json scripts ending in "check": the CE
// comparisons under tools/*check.mjs, plus scriptlint) in one go, with one summary at the end.
// TypeScript is compiled once (the scripts' own `tsc -p . &&` is skipped); each check runs as its own
// node process, as `npm run <name>` would, with the arguments package.json gives it. Exit code 2 from
// a check means "no game data" (the checks' convention) and counts as skipped, not failed.
//
//   node tools/checks.mjs [--only a,b] [--skip a,b] [--verbose] [-- <args for every check>]
//
// Exit code: 1 if any check failed, else 0. Without the extracted game data most checks are skipped:
// like parity, smoke and storycrawl they run locally, not in CI (wiki/autocrawler.md).
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const dash = argv.indexOf('--')
const own = dash < 0 ? argv : argv.slice(0, dash)
const passArgs = dash < 0 ? [] : argv.slice(dash + 1)
const listArg = (flag) => {
    const i = own.indexOf(flag)
    return i < 0 ? null : own[i + 1].split(',').map((s) => s.trim().replace(/check$/, '') + 'check')
}
const only = listArg('--only')
const skip = listArg('--skip') ?? []
const verbose = own.includes('--verbose')

/** package.json's check scripts: name -> the node command after its `tsc -p . &&`. */
export function checkScripts(pkg) {
    const out = []
    for (const [name, cmd] of Object.entries(pkg.scripts ?? {})) {
        if (!/check$/.test(name) || name === 'checks') {
            continue
        }
        const nodeCmd = cmd.replace(/^tsc -p \. && /, '')
        if (!nodeCmd.startsWith('node ')) {
            continue
        }
        out.push({
            name,
            args: nodeCmd
                .slice('node '.length)
                .match(/"[^"]*"|\S+/g)
                .map((a) => a.replace(/^"|"$/g, '')),
        })
    }
    return out
}

function main() {
    const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
    let checks = checkScripts(pkg).filter((c) => !skip.includes(c.name))
    if (only) {
        checks = checks.filter((c) => only.includes(c.name))
    }
    const tsc = spawnSync('npx', ['tsc', '-p', '.'], { cwd: root, stdio: 'inherit', shell: true })
    if (tsc.status !== 0) {
        console.error('checks: tsc failed')
        process.exit(1)
    }
    const results = []
    for (const c of checks) {
        const t0 = Date.now()
        const r = spawnSync(process.execPath, [...c.args, ...passArgs], {
            cwd: root,
            encoding: 'utf8',
            stdio: verbose ? 'inherit' : 'pipe',
            maxBuffer: 1 << 28,
        })
        const secs = ((Date.now() - t0) / 1000).toFixed(1)
        const status = r.status === 0 ? 'pass' : r.status === 2 ? 'skip' : 'FAIL'
        results.push({ name: c.name, status, secs })
        console.log(`${status.padEnd(4)} ${c.name.padEnd(14)} ${secs.padStart(6)} s`)
        if (status === 'FAIL' && !verbose) {
            // the last lines of a failing check, enough to see what it reports
            const tail = `${r.stdout ?? ''}${r.stderr ?? ''}`.trimEnd().split('\n').slice(-12)
            for (const line of tail) {
                console.log('     | ' + line)
            }
        }
    }
    const count = (s) => results.filter((r) => r.status === s).length
    console.log(`\nchecks: ${count('pass')} passed, ${count('FAIL')} failed, ${count('skip')} skipped (no game data)`)
    const failed = results.filter((r) => r.status === 'FAIL').map((r) => r.name)
    if (failed.length) {
        console.log('failed: ' + failed.join(', '))
    }
    process.exit(failed.length ? 1 : 0)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main()
}
