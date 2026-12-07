// npm run portalcheck — stairs, ladders and map transitions against fallout2-ce:
//   - every stairs and ladder object of the converted maps, plus seeded edge cases (map 0 / −1 / −2,
//     tile 0 / −1, the Modoc B&B and Squat A maps, this map at this or another elevation), through
//     dh2check.portalTry (src/mapTransition.ts) against proto_instance.cc useStairs (another map when
//     destinationMap > 0) / useLadderUp / useLadderDown (when destinationMap != 0) with obj_types.h
//     builtTileGetTile / GetElevation / GetRotation, and map.cc mapSetTransition / mapHandleTransition;
//   - a few of them used for real (dh2check.portalWalk): where the dude stands afterwards.
//
//   node tools/portalcheck.mjs [--walks N] [--seed S] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

const SCENERY_TYPE_STAIRS = 1
const SCENERY_TYPE_LADDER_UP = 3
const SCENERY_TYPE_LADDER_DOWN = 4
const MAP_MODOC_BEDNBREAKFAST = 19
const MAP_THE_SQUAT_A = 37

/** proto_instance.cc useStairs / useLadderUp / useLadderDown. */
export function ceUse(stairs, builtTile, destinationMap) {
    if (builtTile === -1 || builtTile === undefined) {
        return { kind: 'fail' }
    }
    const tile = builtTile & 0x3ffffff // BUILT_TILE_TILE_MASK
    const elevation = (builtTile & 0xe0000000) >>> 29 // BUILT_TILE_ELEVATION_MASK
    const map = destinationMap ?? 0
    if (stairs ? map > 0 : map !== 0) {
        return { kind: 'transition', map, tile, elevation, rotation: (builtTile & 0x1c000000) >>> 26 }
    }
    return { kind: 'move', tile, elevation }
}

/** map.cc mapSetTransition + mapHandleTransition (outside combat). */
export function cePlan(t, currentMap, currentElevation) {
    const map = t.map === 0 ? -2 : t.map
    if (map === -1) {
        return { action: 'townmap', place: false }
    }
    if (map === -2) {
        return { action: 'worldmap', place: false }
    }
    const action = map !== currentMap || currentElevation === t.elevation ? 'load' : 'stay'
    const place =
        t.tile !== -1 &&
        t.tile !== 0 &&
        map !== MAP_MODOC_BEDNBREAKFAST &&
        map !== MAP_THE_SQUAT_A &&
        t.elevation >= 0 &&
        t.elevation <= 2
    return { action, place }
}

export function ceResult(c) {
    const use = ceUse(c.stairs, c.destination, c.destinationMap)
    return { use, plan: use.kind === 'transition' ? cePlan(use, c.currentMap, c.currentElevation) : null }
}

/** The stairs and ladders of the converted maps (scenery type from the proto). */
export function mapPortals(data) {
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    const sceneryType = new Map(
        Object.values(pro.scenery)
            .filter(Boolean)
            .map((p) => [p.pid, p.extra?.subType]),
    )
    const out = []
    for (const f of fs.readdirSync(path.join(data, 'maps'))) {
        if (!/^[^.]+\.json$/.test(f)) {
            continue
        }
        const text = fs.readFileSync(path.join(data, 'maps', f), 'utf8')
        if (!text.trim()) {
            continue
        }
        const m = JSON.parse(text)
        ;(m.levels ?? []).forEach((l, elevation) => {
            for (const o of l.objects ?? []) {
                if (o.type !== 'scenery') {
                    continue
                }
                const t = sceneryType.get(o.pid & 0xffffff)
                if (t !== SCENERY_TYPE_STAIRS && t !== SCENERY_TYPE_LADDER_UP && t !== SCENERY_TYPE_LADDER_DOWN) {
                    continue
                }
                out.push({
                    map: f.slice(0, -5),
                    mapID: m.mapID,
                    elevation,
                    tile: o.position.y * 200 + o.position.x,
                    pid: o.pid,
                    stairs: t === SCENERY_TYPE_STAIRS,
                    destination: o.extra?.destination ?? -1,
                    destinationMap: o.extra?.destinationMap ?? 0,
                })
            }
        })
    }
    return out
}

export function makeCases(portals, n, seed) {
    const d = dice(seed)
    const cases = portals.map((p) => ({
        stairs: p.stairs,
        destination: p.destination,
        destinationMap: p.destinationMap,
        currentMap: p.mapID,
        currentElevation: p.elevation,
        where: `${p.map} e${p.elevation} tile ${p.tile}`,
    }))
    for (let i = 0; i < n; i++) {
        const tile = d.pick([-1, 0, 1, d.int(2, 39999)])
        const elevation = d.int(0, 3)
        const rotation = d.int(0, 5)
        const destination =
            tile === -1 && d.chance(0.5) ? -1 : (elevation << 29) | (rotation << 26) | (tile & 0x3ffffff) | 0
        const currentMap = d.int(0, 40)
        cases.push({
            stairs: d.chance(0.5),
            destination,
            destinationMap: d.pick([-2, -1, 0, currentMap, MAP_MODOC_BEDNBREAKFAST, MAP_THE_SQUAT_A, d.int(1, 150)]),
            currentMap,
            currentElevation: d.int(0, 2),
            where: 'seeded',
        })
    }
    return cases
}

async function main() {
    const args = process.argv.slice(2)
    const opt = (name, def) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : def
    }
    const seed = Number(opt('--seed', 1))
    const walks = Number(opt('--walks', 8))
    const root = path.join(here, '..')
    const data = dataDir(root, undefined)
    const portals = mapPortals(data)
    const cases = makeCases(portals, 2000, seed)
    const t0 = Date.now()
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const port = Number(process.env.PORTALCHECK_PORT || 8175)
    const server = await startServer(root, data, port)
    let session = null
    let results = []
    const walked = []
    // walks: transitions to a map that place the dude, or moves on this map
    const d = dice(seed + 1)
    const walkable = portals.filter((p) => {
        const r = ceResult({ ...p, currentMap: p.mapID, currentElevation: p.elevation })
        return r.use.kind === 'move' || (r.plan && r.plan.action !== 'townmap' && r.plan.action !== 'worldmap')
    })
    const pickWalks = []
    while (pickWalks.length < Math.min(walks, walkable.length)) {
        const p = d.pick(walkable)
        if (!pickWalks.includes(p)) {
            pickWalks.push(p)
        }
    }
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        results = await withTimeout(
            session.page.evaluate((cs) => window.dh2check.portalTry(cs), cases),
            120000,
            'portalTry',
        )
        for (const p of pickWalks) {
            const r = await withTimeout(
                session.page.evaluate((c) => window.dh2check.portalWalk(c), {
                    map: p.map,
                    elevation: p.elevation,
                    tile: p.tile,
                    pid: p.pid,
                }),
                120000,
                `portalWalk ${p.map}`,
            ).catch((e) => ({ status: 'error', reason: e.message.split('\n')[0] }))
            walked.push({ p, r })
        }
    } finally {
        if (session) {
            await close(session.browser)
        }
        server.kill()
    }
    const groups = new Map()
    const note = (key, text) => {
        if (!groups.has(key)) {
            groups.set(key, [])
        }
        groups.get(key).push(text)
    }
    cases.forEach((c, i) => {
        const want = ceResult(c)
        const got = results[i]
        if (JSON.stringify(want) !== JSON.stringify(got)) {
            const key = `${c.stairs ? 'stairs' : 'ladder'} ${want.use.kind}${want.plan ? ' ' + want.plan.action : ''}`
            note(
                key,
                `${c.where} (${c.destination}, map ${c.destinationMap}): CE ${JSON.stringify(want)}, DH2 ${JSON.stringify(got)}`,
            )
        }
    })
    for (const { p, r } of walked) {
        if (r.status !== 'ok') {
            note(`walk ${r.status}`, `${p.map} tile ${p.tile}: ${(r.reason ?? '').split('\n')[0]}`)
            continue
        }
        const use = ceUse(p.stairs, p.destination, p.destinationMap)
        const plan = use.kind === 'transition' ? cePlan(use, p.mapID, p.elevation) : null
        const want = { tile: use.tile, elevation: use.elevation }
        if (use.kind === 'transition') {
            want.map = use.map
            want.rotation = use.rotation
        }
        if (plan && !plan.place) {
            continue // the map's entrance: not the transition's
        }
        for (const k of Object.keys(want)) {
            if (want[k] !== r[k]) {
                note(
                    `walk ${k}`,
                    `${p.map} e${p.elevation} tile ${p.tile} → CE ${JSON.stringify(want)}, DH2 ${JSON.stringify(r)}`,
                )
                break
            }
        }
    }
    const keys = [...groups.keys()].sort()
    if (args.includes('--json')) {
        console.log(JSON.stringify(Object.fromEntries(keys.map((k) => [k, groups.get(k)])), null, 1))
    } else {
        for (const k of keys) {
            const g = groups.get(k)
            console.log(`${k}: ${g.length}× — ${g[0]}`)
            if (args.includes('--verbose')) {
                for (const x of g.slice(1, 6)) {
                    console.log(`    ${x}`)
                }
            }
        }
    }
    console.log(
        `portalcheck: ${portals.length} stairs and ladders + ${cases.length - portals.length} seeded cases, ${walked.length} walks (seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${keys.length} groups differ`,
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
