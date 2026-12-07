// Path finding checker (npm run pathcheck): DH2's walking path finder against CE animation.cc
// pathfinderFindPath with object.cc _obj_blocking_at. Maps are picked at random (seeded, --maps N
// --seed S, or --only a,b); on each, dh2check.pathTry (src/pathcheck.ts) runs --cases paths (the
// player or a critter of the map from its tile to a goal 1–25 hexes away, the goal free or not, in
// combat or not) and reports DH2's rotations and every object of the elevation as CE's blocking test
// sees it. The reference ports:
//   - _obj_blocking_at: a critter, scenery or wall that is not hidden and not OBJECT_NO_BLOCK (an open
//     door: OBJECT_OPEN_DOOR; a dead critter: critterKill's OBJECT_NO_BLOCK), and an OBJECT_MULTIHEX one
//     on a neighbouring hex; the mover is excluded;
//   - canUseDoor (the dude only through a walk-through portal, biped / robotic, unlocked, no gecko);
//   - pathfinderFindPath: the goal tested only with a5, tiles taken once, estimate _idist of the
//     tileToScreenXY positions (with C's truncating division around the view's centre tile — the
//     player's —, as tile.cc), cost 50 a step, +10 for a turn outside combat, +400 (geckos +100) on
//     radioactive goo, the lowest estimate + cost (first slot on a tie), 2000 open / closed nodes,
//     800 rotations, tileGetTileInDirection's edge stop.
// Compared: path or none, its length and cost (the rotations' CE cost). Same length and cost by another
// route is listed apart, not counted: it comes from the screen positions' rounding.
//
// Usage: node tools/pathcheck.mjs [--maps N] [--cases N] [--seed S] [--only a,b] [--json] [--verbose]
// Needs the extracted game data (local only, like npm run smoke).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'
import { parseMapsTxt } from './exitcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

const W = 200
const DIR = [
    [-1, W - 1, W, W + 1, 1, -W],
    [-W - 1, -1, W, 1, 1 - W, -W],
]
const isEdge = (t) => t < W || t >= W * W - W || t % W === 0 || t % W === W - 1
const valid = (t) => t >= 0 && t < W * W

/** tile.cc tileGetTileInDirection (one hex). */
export function step(tile, rotation) {
    if (isEdge(tile)) return tile
    return tile + DIR[(tile % W) & 1][rotation]
}

/** C integer division (truncates toward zero). */
const cdiv = (a, b) => Math.trunc(a / b)

/** tile.cc tileToScreenXY around the centre tile (the offsets cancel in _idist). */
export function tileToScreen(tile, center) {
    // tileSetCenter: _tile_x is made even (an odd centre column moves the offset instead, which cancels)
    let tx = W - 1 - (center % W)
    if (tx & 1) tx -= 1
    const ty = Math.trunc(center / W)
    const v3 = W - 1 - (tile % W)
    const v4 = Math.trunc(tile / W)
    let x = 0
    let y = 0
    const v5 = cdiv(v3 - tx, -2)
    x += 48 * cdiv(v3 - tx, 2)
    y += 12 * v5
    if (v3 & 1) {
        if (v3 <= tx) {
            x -= 16
            y += 12
        } else x += 32
    }
    const v6 = v4 - ty
    x += 16 * v6
    y += 12 * v6
    return [x, y]
}

/** animation.cc _idist. */
export function idist(x1, y1, x2, y2) {
    const dx = Math.abs(x2 - x1)
    const dy = Math.abs(y2 - y1)
    const dm = dx <= dy ? dx : dy
    return dx + dy - Math.trunc(dm / 2)
}

const FIRST_GOO = 0x20003d9
const LAST_GOO = 0x20003dc

/** object.cc _obj_blocking_at for every tile: Map tile → the first blocking object (mover excluded). */
export function ceBlocking(objects, moverIndex) {
    const own = new Map()
    const blocks = (o) =>
        (o.type === 'critter' || o.type === 'scenery' || o.type === 'wall') &&
        !o.hidden &&
        (o.flags & 0x01) === 0 &&
        (o.flags & 0x10) === 0 &&
        !(o.door && o.open) &&
        !o.dead &&
        o.mover !== moverIndex
    for (const o of objects) {
        if (!valid(o.tile) || !blocks(o)) continue
        if (!own.has(o.tile)) own.set(o.tile, o)
    }
    const multi = objects.filter((o) => valid(o.tile) && blocks(o) && (o.flags & 0x800) !== 0)
    return (tile) => {
        if (!valid(tile)) return null
        if (own.has(tile)) return own.get(tile)
        for (const o of multi) {
            for (let r = 0; r < 6; r++) if (step(tile, r) === o.tile) return o
        }
        return null
    }
}

/** animation.cc canUseDoor. */
export function ceCanUseDoor(mover, door) {
    if (mover.isPlayer && (door.walkThru & 0x04) === 0) return false
    if (!mover.critter) return false
    if (door.type !== 'scenery' || !door.door) return false
    if (mover.bodyType !== 0 && mover.bodyType !== 2) return false
    if (door.locked) return false
    if (mover.killType === 15) return false
    return true
}

/** animation.cc pathfinderFindPath: the rotations (empty: no path). */
export function cePath(m, c) {
    const mover = m.movers[c.mover]
    const block = ceBlocking(m.objects, c.mover)
    const goo = new Set(m.objects.filter((o) => o.pid >= FIRST_GOO && o.pid <= LAST_GOO).map((o) => o.tile))
    const { from, to } = c
    if (c.goalFree && block(to)) return []
    const center = m.player
    const notInCombat = !c.combat
    const processed = new Set([from])
    const [tox, toy] = tileToScreen(to, center)
    const [fx, fy] = tileToScreen(from, center)
    const open = new Array(2000).fill(null)
    open[0] = { tile: from, from: -1, rotation: 0, estimate: idist(fx, fy, tox, toy), cost: 0 }
    const closed = []
    let openCount = 1
    let temp
    for (;;) {
        let best = -1
        for (let i = 0, seen = 0; seen < openCount; i++) {
            const n = open[i]
            if (!n) continue
            seen++
            if (best === -1 || n.estimate + n.cost < open[best].estimate + open[best].cost) best = i
        }
        temp = open[best]
        open[best] = null
        openCount--
        if (temp.tile === to) {
            if (openCount === 0) openCount = 1
            break
        }
        closed.push(temp)
        if (closed.length === 2000) return []
        for (let rotation = 0; rotation < 6; rotation++) {
            const tile = step(temp.tile, rotation)
            if (processed.has(tile)) continue
            if (tile !== to) {
                const o = block(tile)
                if (o && !ceCanUseDoor(mover, o)) continue
            }
            let slot = 0
            while (slot < 2000 && open[slot]) slot++
            openCount++
            if (openCount === 2000) return []
            processed.add(tile)
            const [x, y] = tileToScreen(tile, center)
            let cost = temp.cost + 50
            if (notInCombat && temp.rotation !== rotation) cost += 10
            if (mover.critter && goo.has(tile)) cost += mover.killType === 15 ? 100 : 400
            open[slot] = { tile, from: temp.tile, rotation, estimate: idist(x, y, tox, toy), cost }
        }
        if (openCount === 0) break
    }
    if (openCount === 0) return []
    const out = []
    for (let i = 0; i < 800 && temp.tile !== from; i++) {
        out.push(temp.rotation)
        temp = closed.find((n) => n.tile === temp.from)
    }
    return out.reverse()
}

/** The CE cost of walking the rotations (the start node's rotation is 0); null: off the grid. */
export function pathCost(m, c, rotations) {
    const mover = m.movers[c.mover]
    const goo = new Set(m.objects.filter((o) => o.pid >= FIRST_GOO && o.pid <= LAST_GOO).map((o) => o.tile))
    let tile = c.from
    let prev = 0
    let cost = 0
    for (const r of rotations) {
        tile = step(tile, r)
        cost += 50
        if (!c.combat && prev !== r) cost += 10
        if (mover.critter && goo.has(tile)) cost += mover.killType === 15 ? 100 : 400
        prev = r
    }
    return { cost, end: tile }
}

/** One case's differences. */
export function compare(name, m, c) {
    const want = cePath(m, c)
    const got = c.rotations
    const tag = `${name} ${c.from}→${c.to}${c.goalFree ? '' : ' (goal may be blocked)'}${c.combat ? ' in combat' : ''}${m.movers[c.mover].isPlayer ? '' : ' (critter)'}`
    if (!want.length && !got.length) return []
    if (!want.length || !got.length) {
        return [{ key: 'path or none', text: `${tag}: DH2 ${got.length} steps, CE ${want.length}` }]
    }
    const w = pathCost(m, c, want)
    const g = pathCost(m, c, got)
    if (g.end !== c.to) return [{ key: 'path end', text: `${tag}: DH2 ends at ${g.end}` }]
    // the first tile of DH2s path that CE would not enter
    const block = ceBlocking(m.objects, c.mover)
    let t = c.from
    for (const r of got) {
        t = step(t, r)
        const o = t !== c.to ? block(t) : null
        if (o && !ceCanUseDoor(m.movers[c.mover], o)) {
            const what = `${o.type}${o.door ? (o.open ? ' door (open)' : ' door') : ''} pid 0x${o.pid.toString(16)} at ${o.tile}, flags 0x${o.flags.toString(16)}, proto 0x${o.proFlags.toString(16)}${o.hidden ? ' hidden' : ''}`
            return [{ key: 'DH2 walks through a CE blocker', text: `${tag}: ${what}` }]
        }
    }
    if (want.length !== got.length || w.cost !== g.cost) {
        return [
            {
                key: 'path length / cost',
                text: `${tag}: DH2 ${got.length} steps cost ${g.cost}, CE ${want.length} cost ${w.cost}`,
            },
        ]
    }
    if (want.join('') !== got.join(''))
        return [{ key: 'same cost, other route', text: `${tag}: DH2 ${got.join('')}, CE ${want.join('')}` }]
    return []
}

function pickMaps(data, n, seed) {
    const maps = parseMapsTxt(fs.readFileSync(path.join(data, 'data', 'data', 'maps.txt'), 'latin1'))
        .filter(Boolean)
        .map((m) => m.file.toLowerCase().replace(/\.map$/, ''))
        .filter((m) => fs.existsSync(path.join(data, 'maps', `${m}.json`)))
    const r = dice(seed)
    const out = new Set()
    while (out.size < Math.min(n, maps.length)) out.add(r.pick(maps))
    return [...out]
}

async function play(maps, count, seed, start) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.PATHCHECK_PORT || 8154)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, start, 'lua')
        const out = []
        for (const [i, name] of maps.entries()) {
            const loaded = await withTimeout(
                session.page.evaluate((n) => window.dh2check.enterMap(n, 500), name),
                120000,
                `enterMap ${name}`,
            ).catch(() => false)
            if (!loaded) {
                out.push({ name, error: 'map did not load' })
                continue
            }
            const m = await withTimeout(
                session.page.evaluate((a) => window.dh2check.pathTry(a.count, a.seed), {
                    count,
                    seed: seed * 1000 + i,
                }),
                300000,
                `pathTry ${name}`,
            ).catch((e) => ({ error: String(e) }))
            out.push({ name, ...m })
        }
        return { out, pageErrors: session.errors }
    } finally {
        if (session) await close(session.browser)
        server.kill()
    }
}

async function main() {
    const args = process.argv.slice(2)
    const opt = (name, def) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : def
    }
    const data = dataDir(path.join(here, '..'), undefined)
    const seed = Number(opt('--seed', 1))
    const only = opt('--only', null)
    const maps = only ? only.split(',') : pickMaps(data, Number(opt('--maps', 15)), seed)
    const count = Number(opt('--cases', 200))
    const t0 = Date.now()
    const { out, pageErrors } = await play(maps, count, seed, opt('--map', 'artemple'))
    const groups = new Map()
    const add = (f) => {
        if (!groups.has(f.key)) groups.set(f.key, [])
        groups.get(f.key).push(f)
    }
    let paths = 0
    for (const m of out) {
        if (m.error) {
            add({ key: 'error', text: `${m.name}: ${m.error.split('\n')[0]}` })
            continue
        }
        for (const c of m.cases) {
            paths++
            compare(m.name, m, c).forEach(add)
        }
    }
    const info = new Set(['same cost, other route'])
    const keys = [...groups.keys()].sort()
    let count2 = 0
    keys.forEach((k) => {
        if (!info.has(k)) count2 += groups.get(k).length
    })
    if (args.includes('--json'))
        console.log(
            JSON.stringify(
                keys.map((k) => groups.get(k)),
                null,
                1,
            ),
        )
    else {
        for (const k of keys) {
            const g = groups.get(k)
            console.log(`${k}${info.has(k) ? ' (not counted)' : ''}: ${g.length}× — ${g[0].text}`)
            if (args.includes('--verbose')) for (const f of g.slice(1, 40)) console.log(`    ${f.text}`)
        }
    }
    if (pageErrors.length) console.log(`page errors: ${pageErrors.slice(0, 5).join(' | ')}`)
    console.log(
        `pathcheck: ${out.length} maps, ${paths} paths in ${Math.round((Date.now() - t0) / 1000)} s, ` +
            `${count2} mismatches in ${keys.filter((k) => !info.has(k)).length} groups`,
    )
    if (count2) process.exitCode = 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => {
        console.error(e)
        process.exit(2)
    })
}
