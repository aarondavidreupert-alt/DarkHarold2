// npm run sightcheck — obj_can_see_obj's line of sight against fallout2-ce. Seeded cases
// (dh2check.sightTry, src/sightcheck.ts) put an observer, a target and a few blockers near the dude, the
// map's other objects taken away:
//   - animation.cc _make_straight_path_func(observer, its tile, the target's tile, NULL, &obstacle, 16,
//     _obj_blocking_at): the observer's own tile first, then the line from hex centre to hex centre
//     (tileToScreenXY + (16, 8)), stepping a pixel along the longer screen axis (Bresenham, `middle`),
//     each new tile (tileFromScreenXY) tested, until the target's centre row / column is reached
//     (no obstacle then); the 200-node cap (a line of 3200 pixels) is never hit this near;
//   - object.cc _obj_blocking_at(observer, tile): the first object on the tile that is a critter,
//     scenery or wall without OBJECT_HIDDEN or OBJECT_NO_BLOCK (the observer excluded), else the first
//     such OBJECT_MULTIHEX object on a neighbour (tileGetTileInDirection, rotations 0 to 5) — shoot-
//     through and light-through flags do not matter (a6 is 16, not 32);
//   - interpreter_extra.cc opObjectCanSeeObject: isWithinPerception (npm run perccheck checks it; DH2's
//     answer is used) and the obstacle is the target.
// One object a tile, so the order of a tile's object list does not matter.
//
//   node tools/sightcheck.mjs [--cases N] [--seed S] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'
import { step } from './pathcheck.mjs'
import { tileToScreenXY, tileFromScreenXY } from './burstcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

export const OBJECT_HIDDEN = 0x1
export const OBJECT_NO_BLOCK = 0x10
export const OBJECT_MULTIHEX = 0x800
export const OBJECT_LIGHT_THRU = 0x20000000
export const OBJECT_SHOOT_THRU = 0x80000000

/**
 * object.cc _obj_blocking_at; `objs` [{tile, kind, flags, id}] (the observer is not among them).
 * Returns the object's id or null.
 */
export function blockingAt(objs, tile) {
    if (tile < 0 || tile >= 40000) {
        return null
    }
    const blocks = (o) =>
        (o.flags & OBJECT_HIDDEN) === 0 &&
        (o.flags & OBJECT_NO_BLOCK) === 0 &&
        (o.kind === 'critter' || o.kind === 'scenery' || o.kind === 'wall')
    for (const o of objs) {
        if (o.tile === tile && blocks(o)) {
            return o.id
        }
    }
    for (let rotation = 0; rotation < 6; rotation++) {
        const nb = step(tile, rotation)
        for (const o of objs) {
            if (o.tile === nb && (o.flags & OBJECT_MULTIHEX) !== 0 && blocks(o)) {
                return o.id
            }
        }
    }
    return null
}

/** animation.cc _make_straight_path_func with _obj_blocking_at, a6 16: the obstacle's id or null. */
export function straightObstacle(objs, from, to) {
    const first = blockingAt(objs, from)
    if (first !== null) {
        return first
    }
    let [fromX, fromY] = tileToScreenXY(from)
    fromX += 16
    fromY += 8
    let [toX, toY] = tileToScreenXY(to)
    toX += 16
    toY += 8
    const stepX = Math.sign(toX - fromX)
    const stepY = Math.sign(toY - fromY)
    const ddx = 2 * Math.abs(toX - fromX)
    const ddy = 2 * Math.abs(toY - fromY)
    let tileX = fromX
    let tileY = fromY
    let prevTile = from
    const yMajor = ddx <= ddy
    let middle = yMajor ? ddx - Math.trunc(ddy / 2) : ddy - Math.trunc(ddx / 2)
    for (;;) {
        const tile = tileFromScreenXY(tileX, tileY)
        if (yMajor ? tileY === toY : tileX === toX) {
            return null
        }
        if (yMajor) {
            if (middle >= 0) {
                tileX += stepX
                middle -= ddy
            }
            tileY += stepY
            middle += ddx
        } else {
            if (middle >= 0) {
                tileY += stepY
                middle -= ddx
            }
            tileX += stepX
            middle += ddy
        }
        if (tile !== prevTile) {
            const o = blockingAt(objs, tile)
            if (o !== null) {
                return o
            }
            prevTile = tile
        }
    }
}

/** The case's objects for the reference: the target (id -2) and the blockers (their index). */
export function caseObjects(c) {
    return [
        { tile: c.targetTile, kind: 'critter', flags: c.targetFlags, id: -2 },
        ...c.blockers.map((b, i) => ({ tile: b.tile, kind: b.kind, flags: b.flags >>> 0, id: i })),
    ]
}

export function ceObstacle(c) {
    const o = straightObstacle(caseObjects(c), c.observerTile, c.targetTile)
    return o === null ? -1 : o
}

const FLAG_CHOICES = [OBJECT_HIDDEN, OBJECT_NO_BLOCK, OBJECT_MULTIHEX, OBJECT_SHOOT_THRU, OBJECT_LIGHT_THRU]

/** `pools` {critter, scenery, wall, item}: full pids. */
export function makeCases(pools, center, n, seed) {
    const d = dice(seed)
    const cx = center % 200
    const cy = Math.trunc(center / 200)
    const near = (x, y, r) =>
        Math.min(190, Math.max(10, y + d.int(-r, r))) * 200 + Math.min(190, Math.max(10, x + d.int(-r, r)))
    const flags = (p) => {
        let f = 0
        for (const flag of FLAG_CHOICES) {
            if (d.chance(p)) {
                f |= flag
            }
        }
        return f >>> 0
    }
    const cases = []
    for (let i = 0; i < n; i++) {
        const observerTile = near(cx, cy, 10)
        let targetTile = near(observerTile % 200, Math.trunc(observerTile / 200), d.pick([2, 5, 10, 20]))
        if (targetTile === observerTile) {
            targetTile = observerTile + 1
        }
        const used = new Set([observerTile, targetTile])
        // blockers within the box around the two
        const x0 = Math.min(observerTile % 200, targetTile % 200)
        const x1 = Math.max(observerTile % 200, targetTile % 200)
        const y0 = Math.min(Math.trunc(observerTile / 200), Math.trunc(targetTile / 200))
        const y1 = Math.max(Math.trunc(observerTile / 200), Math.trunc(targetTile / 200))
        const blockers = []
        const count = d.int(0, 12)
        for (let k = 0; k < count; k++) {
            const tile = d.int(y0 - 1, y1 + 1) * 200 + d.int(x0 - 1, x1 + 1)
            if (used.has(tile)) {
                continue
            }
            used.add(tile)
            const kind = d.pick(['critter', 'scenery', 'scenery', 'wall', 'wall', 'item'])
            blockers.push({ tile, kind, pid: d.pick(pools[kind]), flags: flags(0.2) })
        }
        cases.push({
            observer: d.pick(pools.critter),
            observerTile,
            target: d.pick(pools.critter),
            targetTile,
            targetFlags: d.chance(0.3) ? OBJECT_MULTIHEX : 0,
            blockers,
        })
    }
    return cases
}

export function compare(c, r) {
    if (r.error) {
        return [{ key: 'error', text: r.error.split('\n')[0] }]
    }
    const out = []
    const name = (o) => (o === -1 ? 'none' : o === -2 ? 'the target' : `blocker ${o}`)
    const label = `from ${c.observerTile} to ${c.targetTile}${c.targetFlags ? ' (target multihex)' : ''}, blockers ${c.blockers.map((b) => `${b.kind}@${b.tile}/${(b.flags >>> 0).toString(16)}`).join(' ')}`
    const obstacle = ceObstacle(c)
    if (r.obstacle !== obstacle) {
        out.push({
            key: '_make_straight_path obstacle',
            text: `${label}: DH2 ${name(r.obstacle)}, CE ${name(obstacle)}`,
        })
    }
    const see = r.within && obstacle === -2 ? 1 : 0
    if (r.see !== see) {
        out.push({ key: 'obj_can_see_obj', text: `${label} (within ${r.within}): DH2 ${r.see}, CE ${see}` })
    }
    return out
}

async function main() {
    const args = process.argv.slice(2)
    const opt = (name, def) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : def
    }
    const n = Number(opt('--cases', 3000))
    const seed = Number(opt('--seed', 1))
    const root = path.join(here, '..')
    const data = dataDir(root, undefined)
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    const pids = (list, type, keep) =>
        Object.values(list)
            .filter((p) => p && keep(p))
            .map((p) => ((type << 24) | p.pid) >>> 0)
    const pools = {
        critter: pids(pro.critters, 1, (p) => p.extra?.baseStats),
        // generic scenery (no doors, stairs, elevators, ladders)
        scenery: pids(pro.scenery, 2, (p) => p.extra?.subType === 5),
        wall: pids(pro.walls, 3, () => true),
        item: pids(pro.items, 0, (p) => p.extra?.subType === 2 || p.extra?.subType === 5),
    }
    const t0 = Date.now()
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const port = Number(process.env.SIGHTCHECK_PORT || 8171)
    const server = await startServer(root, data, port)
    let session = null
    const results = []
    let cases = []
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        const p = await session.page.evaluate(() => window.globalState.player.position)
        cases = makeCases(pools, p.y * 200 + p.x, n, seed)
        for (let i = 0; i < cases.length; i += 300) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.sightTry(cs), cases.slice(i, i + 300)),
                180000,
                'sightTry',
            )
            for (const x of r) {
                results.push({ ...x, case: x.case + i })
            }
        }
    } finally {
        if (session) {
            await close(session.browser)
        }
        server.kill()
    }
    const groups = new Map()
    let count = 0
    for (const r of results) {
        for (const f of compare(cases[r.case], r)) {
            count++
            if (!groups.has(f.key)) {
                groups.set(f.key, [])
            }
            groups.get(f.key).push(f)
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
    if (session?.errors?.length) {
        console.log(`page errors: ${session.errors.slice(0, 5).join(' | ')}`)
    }
    const seen = results.filter((r) => r.see === 1).length
    console.log(
        `sightcheck: ${results.filter((r) => !r.error).length}/${n} cases (${seen} seen; seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
