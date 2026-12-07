// Car-on-the-map checker (npm run carcheck): every map whose script places the car
// (create_object_sid(PID_DRIVABLE_CAR, tile, elevation, 304) in its decompiled data/scripts/*.lua)
// is entered the way CE's world map lets the party out of the car (worldmap.cc wmWorldMapFunc:
// isInCar off, currentCarAreaId = the area of city.txt holding the map, as wmMatchAreaContainingMapIdx),
// with the trunk in the party, GVAR_PLAYER_GOT_CAR set, GVAR_CAR_PLACED_TILE 0 and the Den's "car
// driven" flag (GVAR_DEN_FLAG_3 0x8000, set by zsdrvcar's use_p_proc). dh2check.carTry
// (src/carcheck.ts) reports the map; the expectations follow the scripts and CE:
//   - one car, on a tile and elevation the map script names, GVAR_CAR_PLACED_TILE that tile;
//   - the trunk (zicrtrnk map_enter_p_proc): on the car's elevation at tile_num_in_direction(
//     tile_num_in_direction(car, 5, 2), 4, 1) (tile.cc tileGetTileInDirection), visible, with
//     blocking hexes NE and E of it, unless the trunk already stood there before the map loaded;
//     hidden when the car is on another elevation or absent;
//   - car_current_town (metarule 30, wmCarCurrentArea) still the area;
//   - using the car (zsdrvcar use_p_proc): with fuel, give_car_to_party (wmCarGiveToParty) — in the
//     car, the world map open (transition map -2), CITY_CAR_OUT_OF_GAS unvisited,
//     GVAR_CAR_PLACED_TILE -1 —; with an empty tank (METARULE3_CAR_OUT_OF_FUEL) nothing happens.
// Maps where no car appears are listed with the script's guard (a town condition, not compared).
//
// Usage: node tools/carcheck.mjs [--map M] [--data DIR] [--only a,b] [--fuel N] [--json] [--verbose]
// Needs the extracted game data and the decompiled scripts (local only, like npm run smoke).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { parseMapsTxt } from './exitcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

/** city.txt: [{area, map}] for every entrance, on or off (wmMatchAreaContainingMapIdx reads them all). */
export function cityEntrances(text) {
    const out = []
    let area = -1
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.replace(/;.*$/, '').trim()
        const head = /^\[Area (\d+)\]$/i.exec(line)
        if (head) area = Number(head[1])
        const m = /^entrance_\d+\s*=\s*\w+\s*,\s*-?\d+\s*,\s*-?\d+\s*,\s*([^,]+?)\s*,/i.exec(line)
        if (m) out.push({ area, map: m[1] })
    }
    return out
}

const W = 200

// tile.cc _dir_tile (hex grid width 200): [parity][rotation]
const DIR = [
    [-1, W - 1, W, W + 1, 1, -W],
    [-W - 1, -1, W, 1, 1 - W, -W],
]

/** tile.cc tileIsEdge. */
function isEdge(t) {
    return t < W || t >= W * W - W || t % W === 0 || t % W === W - 1
}

/** tile.cc tileGetTileInDirection. */
export function tileInDirection(tile, rotation, distance) {
    let t = tile
    for (let i = 0; i < distance; i++) {
        if (isEdge(t)) break
        t += DIR[(t % W) & 1][rotation]
    }
    return t
}

/** The car placements a decompiled map script makes: [{tile, elevation}] (literal arguments). */
export function scriptCarTiles(lua) {
    const out = []
    const re = /create_object_sid\(PID_DRIVABLE_CAR,\s*(-?\d+),\s*(-?\d+),\s*304\)/g
    for (let m; (m = re.exec(lua));) out.push({ tile: Number(m[1]), elevation: Number(m[2]) })
    return out
}

/** Where zicrtrnk parks the trunk next to the car, and its two blocking hexes. */
export function trunkPlace(carTile) {
    const trunk = tileInDirection(tileInDirection(carTile, 5, 2), 4, 1)
    const b1 = tileInDirection(trunk, 1, 1)
    const b2 = tileInDirection(b1, 2, 1)
    return { trunk, blockers: [b1, b2] }
}

/** The cases: every map whose script places the car, with fuel and with an empty tank. */
export function makeCases(data) {
    const scripts = path.join(data, 'data', 'scripts')
    const maps = parseMapsTxt(fs.readFileSync(path.join(data, 'data', 'data', 'maps.txt'), 'latin1'))
    const entrances = cityEntrances(fs.readFileSync(path.join(data, 'data', 'data', 'city.txt'), 'latin1'))
    const cases = []
    for (const m of maps) {
        if (!m) continue
        const name = m.file.toLowerCase().replace(/\.map$/, '')
        const json = path.join(data, 'maps', `${name}.json`)
        if (!fs.existsSync(json)) continue
        const script = JSON.parse(fs.readFileSync(json, 'utf8')).script
        const lua = script ? path.join(scripts, `${script}.lua`) : null
        if (!lua || !fs.existsSync(lua)) continue
        const tiles = scriptCarTiles(fs.readFileSync(lua, 'latin1'))
        if (!tiles.length) continue
        // worldmap.cc wmMatchAreaContainingMapIdx: the first area with an entrance to the map, else 0
        const e = entrances.find((x) => x.map.toLowerCase() === (m.lookup ?? '').toLowerCase())
        const area = e ? e.area : 0
        cases.push({ map: name, script, area, fuel: 40000, tiles })
        cases.push({ map: name, script, area, fuel: 0, tiles })
    }
    return cases
}

/** What the scripts and CE give for the case and DH2's result: a list of differences. */
export function compare(c, r) {
    const out = []
    const tag = `${c.map} (area ${c.area}, fuel ${c.fuel})`
    const add = (key, text) => out.push({ key, text: `${tag}: ${text}` })
    if (r.error) return [{ key: 'error', text: `${tag}: ${r.error.split('\n')[0]}` }]
    if (!r.loaded) return [{ key: 'map did not load', text: tag }]
    if (r.carArea !== c.area) add('car_current_town', `DH2 ${r.carArea}, CE ${c.area}`)
    const cars = r.cars ?? []
    if (cars.length === 0) {
        add('no car (script guard)', 'the script placed no car')
        if (r.trunk && r.trunk.visible) add('trunk without car', `visible at ${r.trunk.tile}`)
        return out
    }
    if (cars.length > 1) add('several cars', cars.map((x) => `${x.tile}/${x.elevation}`).join(', '))
    const car = cars[0]
    if (!c.tiles.some((t) => t.tile === car.tile && t.elevation === car.elevation)) {
        add(
            'car tile',
            `DH2 ${car.tile}/${car.elevation}, script ${c.tiles.map((t) => `${t.tile}/${t.elevation}`).join(' ')}`,
        )
    }
    if (r.placedTile !== car.tile && !(c.fuel > 0 && r.placedTile === -1)) {
        add('GVAR_CAR_PLACED_TILE', `DH2 ${r.placedTile}, car at ${car.tile}`)
    }
    const want = trunkPlace(car.tile)
    if (car.elevation === r.playerElevation) {
        if (!r.trunk) add('trunk', 'not on the map')
        else {
            if (r.trunk.tile !== want.trunk || r.trunk.elevation !== car.elevation) {
                add('trunk tile', `DH2 ${r.trunk.tile}/${r.trunk.elevation}, CE ${want.trunk}/${car.elevation}`)
            }
            if (!r.trunk.visible) add('trunk hidden', `next to the car at ${want.trunk}`)
        }
        // party_member.cc _partyMemberSyncPosition places critters only: the trunk (an item) keeps
        // its tile from the map before, and a trunk already at its spot makes zicrtrnk and the map
        // script skip the parking and its blocking hexes (CE does the same on an unsaved map re-entered,
        // or one whose car stands where the last map's did)
        const parked = r.trunkBefore && r.trunkBefore.tile === want.trunk && r.trunkBefore.elevation === car.elevation
        for (const b of parked ? [] : want.blockers) {
            if (!(r.blockers ?? []).some((x) => x.tile === b && x.elevation === car.elevation)) {
                add('trunk blockers', `no blocking hex at ${b}`)
            }
        }
    } else if (r.trunk && r.trunk.visible) {
        add('trunk visible', `car on elevation ${car.elevation}, trunk on ${r.playerElevation}`)
    }
    if (c.fuel > 0) {
        if (!r.inCar) add('use car: not in the car', `message ${r.message ?? '-'}`)
        if (!r.worldmapOpen) add('use car: no world map', '')
        if (r.outOfGasVisited !== 0) add('use car: out-of-gas area', `visitedState ${r.outOfGasVisited}`)
    } else {
        if (r.inCar || r.worldmapOpen)
            add('use car with an empty tank', `in car ${r.inCar}, world map ${r.worldmapOpen}`)
    }
    return out
}

async function play(cases, map) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.CARCHECK_PORT || 8150)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, map, 'lua')
        const results = []
        for (let i = 0; i < cases.length; i++) {
            const c = cases[i]
            const r = await withTimeout(
                session.page.evaluate((a) => window.dh2check.carTry(a.c, a.i, window.dh2check.enterMap), {
                    c: { map: c.map, area: c.area, fuel: c.fuel },
                    i,
                }),
                120000,
                `carTry ${c.map}`,
            ).catch((e) => ({ case: i, error: String(e) }))
            results.push(r)
        }
        return { results, pageErrors: session.errors }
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
    const data = opt('--data', dataDir(path.join(here, '..'), undefined))
    let cases = makeCases(data)
    const only = opt('--only', null)
    if (only) cases = cases.filter((c) => only.split(',').includes(c.map))
    const fuel = opt('--fuel', null)
    if (fuel !== null) cases = cases.filter((c) => c.fuel === Number(fuel))
    const t0 = Date.now()
    const { results, pageErrors } = await play(cases, opt('--map', 'artemple'))
    const groups = new Map()
    let count = 0
    for (const r of results) {
        for (const f of compare(cases[r.case], r)) {
            if (f.key !== 'no car (script guard)') count++
            if (!groups.has(f.key)) groups.set(f.key, [])
            groups.get(f.key).push(f)
        }
    }
    const keys = [...groups.keys()].sort()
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
            console.log(`${k}: ${g.length}× — ${g[0].text}`)
            if (args.includes('--verbose')) for (const f of g.slice(1, 40)) console.log(`    ${f.text}`)
        }
    }
    if (pageErrors.length) console.log(`page errors: ${pageErrors.slice(0, 5).join(' | ')}`)
    const placed = results.filter((r) => (r.cars ?? []).length).length
    console.log(
        `carcheck: ${results.filter((r) => r.loaded).length}/${cases.length} map entries, ${placed} with the car, in ` +
            `${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.filter((k) => k !== 'no car (script guard)').length} groups`,
    )
    if (count) process.exitCode = 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => {
        console.error(e)
        process.exit(2)
    })
}
