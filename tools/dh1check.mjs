// `npm run dh1check` (wiki/dh1_plan.md, Phase 6): DH1's (Fallout 1's) game checks in one run, so they
// join `npm run checks`: tools/parity.mjs --game dh1 (VM vs Lua on the Vault 13 / Shady Sands scripts,
// against its DH1 baseline), tools/smoke.mjs --game dh1 (seven F1 maps boot without page errors) and
// tools/storycrawl.mjs --game dh1 (the story crawler gives the same trace on both backends).
//
//   node tools/dh1check.mjs [--only parity,smoke,storycrawl]
//
// Needs a converted Fallout 1 install in games/dh1/ (tools/setup.py --game dh1): exit code 2 without
// it (the checks' "no game data", counted as skipped by tools/checks.mjs). Local only, like parity.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
if (!existsSync(path.join(root, 'games', 'dh1', 'maps'))) {
    console.error('dh1check: no games/dh1/maps/. Convert a Fallout 1 install first (tools/setup.py --game dh1).')
    process.exit(2)
}
const i = process.argv.indexOf('--only')
const only = i >= 0 ? process.argv[i + 1].split(',') : null
const steps = ['parity', 'smoke', 'storycrawl'].filter((s) => !only || only.includes(s))

const failed = []
for (const step of steps) {
    const t0 = Date.now()
    const r = spawnSync(process.execPath, [path.join('tools', `${step}.mjs`), '--game', 'dh1'], {
        cwd: root,
        stdio: 'inherit',
    })
    const secs = Math.round((Date.now() - t0) / 1000)
    console.log(`dh1check: ${step} ${r.status === 0 ? 'ok' : 'FAILED'} (${secs} s)`)
    if (r.status !== 0) failed.push(step)
}
console.log(failed.length ? `dh1check: FAILED (${failed.join(', ')})` : `dh1check: all ${steps.length} OK`)
process.exit(failed.length ? 1 : 0)
