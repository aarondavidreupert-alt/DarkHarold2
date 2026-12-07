// npm run spatialcheck — spatial scripts against fallout2-ce. On every map with spatial scripts
// (27 of them), a critter steps onto tiles on and around the spatials (dh2check.spatialTry,
// src/spatialcheck.ts records which spatial_p_procs would run) and the expected set follows CE:
//   - animation.cc: scriptsExecSpatialProc runs only from _object_move (a step of a walk or run);
//     _object_straight_move (knockback) and objectSetLocation (placement, elevators, encounters)
//     run none;
//   - scripts.cc scriptsExecSpatialProc: not for a hidden or flat object, nor a tile below 10; the
//     spatials of the mover's elevation, in their order, whose tile is the mover's, or whose radius
//     is not 0 and tileDistanceBetween ≤ radius; source_obj is the mover.
// tileDistanceBetween is tools/burstcheck.mjs's port of tile.cc.
//
//   node tools/spatialcheck.mjs [--cases N per map] [--seed S] [--maps a,b] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'
import { tileDistance } from './burstcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

/** scripts.cc scriptsExecSpatialProc for one move: the indexes of the spatials that run. */
export function ceSpatials(spatials, c) {
    if (c.move !== 'walk' || c.hidden || c.flat || c.tile < 10) {
        return []
    }
    const out = []
    spatials.forEach((s, k) => {
        if (s.elevation !== c.elevation) {
            return
        }
        if (s.tile === c.tile || (s.radius !== 0 && tileDistance(s.tile, c.tile) <= s.radius)) {
            out.push(k)
        }
    })
    return out
}

/** Tiles on, inside, at and just past each spatial's radius, on its elevation and the others. */
export function makeCases(spatials, n, seed) {
    const d = dice(seed)
    const cases = []
    const off = (t, r) => {
        let x = (t % 200) + d.int(-r, r)
        let y = Math.trunc(t / 200) + d.int(-r, r)
        x = Math.max(1, Math.min(198, x))
        y = Math.max(1, Math.min(198, y))
        return x + 200 * y
    }
    for (let i = 0; i < n && spatials.length; i++) {
        const s = d.pick(spatials)
        const r = d.chance(0.25) ? 0 : s.radius + d.int(0, 2)
        const move = d.chance(0.7) ? 'walk' : d.pick(['straight', 'place'])
        cases.push({
            tile: d.chance(0.02) ? d.int(0, 9) : off(s.tile, r),
            elevation: d.chance(0.85) ? s.elevation : d.int(0, 2),
            move,
            hidden: d.chance(0.05),
            flat: d.chance(0.05),
        })
    }
    return cases
}

async function play(maps, n, seed) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.SPATIALCHECK_PORT || 8161)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        const out = []
        for (const [i, name] of maps.entries()) {
            const loaded = await withTimeout(
                session.page.evaluate((m) => window.dh2check.enterMap(m, 500), name),
                120000,
                `enterMap ${name}`,
            ).catch(() => false)
            if (!loaded) {
                out.push({ name, error: 'map did not load' })
                continue
            }
            const spatials = await session.page.evaluate(() => window.dh2check.spatialList())
            const cases = makeCases(spatials, n, seed * 1000 + i)
            const results = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.spatialTry(cs), cases),
                120000,
                `spatialTry ${name}`,
            )
            out.push({ name, spatials, cases, results })
        }
        return { out, pageErrors: session.errors }
    } finally {
        if (session) {
            await close(session.browser)
        }
        server.kill()
    }
}

export function compare(name, spatials, c, r) {
    const label = `${name} tile ${c.tile} elev ${c.elevation} ${c.move}${c.hidden ? ' hidden' : ''}${c.flat ? ' flat' : ''}`
    if (r.error) {
        return [{ key: 'error', text: `${label}: ${r.error.split('\n')[0]}` }]
    }
    const exp = ceSpatials(spatials, c)
    const out = []
    const show = (ks) => ks.map((k) => `${spatials[k].script}@${spatials[k].tile}/r${spatials[k].radius}`).join(', ')
    if (JSON.stringify(r.fired) !== JSON.stringify(exp)) {
        out.push({ key: `${c.move}: fired`, text: `${label}: DH2 [${show(r.fired)}], CE [${show(exp)}]` })
    }
    if (r.fired.length && !r.source) {
        out.push({ key: 'source_obj', text: `${label}: source_obj is not the mover` })
    }
    return out
}

async function main() {
    const args = process.argv.slice(2)
    const opt = (name, def) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : def
    }
    const n = Number(opt('--cases', 200))
    const seed = Number(opt('--seed', 1))
    const data = dataDir(path.join(here, '..'), undefined)
    const only = opt('--maps', null)
    const maps = only
        ? only.split(',')
        : fs
              .readdirSync(path.join(data, 'maps'))
              .filter((f) => f.endsWith('.json'))
              .filter((f) => {
                  try {
                      const m = JSON.parse(fs.readFileSync(path.join(data, 'maps', f), 'utf8'))
                      return (m.levels ?? []).some((l) => (l.spatials?.length ?? 0) > 0)
                  } catch {
                      return false
                  }
              })
              .map((f) => f.replace(/\.json$/, ''))
              .sort()
    const t0 = Date.now()
    const { out, pageErrors } = await play(maps, n, seed)
    const groups = new Map()
    let count = 0
    let total = 0
    let spatialCount = 0
    for (const m of out) {
        if (m.error) {
            count++
            groups.set(`load: ${m.name}`, [{ text: m.error }])
            continue
        }
        spatialCount += m.spatials.length
        for (const r of m.results) {
            total++
            for (const f of compare(m.name, m.spatials, m.cases[r.case], r)) {
                count++
                if (!groups.has(f.key)) {
                    groups.set(f.key, [])
                }
                groups.get(f.key).push(f)
            }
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
        `spatialcheck: ${out.length} maps, ${spatialCount} spatials, ${total} moves (seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
