// npm run travelcheck — world map travel against fallout2-ce. Seeded walks (start, destination,
// on foot or in the car with its fuel and upgrades, Pathfinder, Scout, the terrain counter and the
// time remainder left by an earlier walk) run frame by frame through DH2's walkFrame in the page
// (src/travelcheck.ts); the expected walk follows CE worldmap.cc:
//   - wmPartyInitWalking: the Bresenham line (main and cross axis steps);
//   - wmPartyWalkingStep: _terrainCounter 1..4, a step when counter / terrain difficulty ≥ 1
//     (worldmap.txt terrain_types, at least 1 — the sfall Pathfinder fix), a step into the walk
//     mask (wmWorldPosInvalid on data\<walk_mask_name>.msk, its bit quirk included) ends the walk;
//   - wmWorldMapFunc's walking frame: one step, in the car 3 more (+1 GVAR_CAR_BLOWER, +1
//     GVAR_NEW_RENO_CAR_UPGRADE, +3 GVAR_NEW_RENO_SUPER_CAR) and wmCarUseGas(100) (super car −90 %,
//     New Reno upgrade −10 %, fuel cell regulator / 2), out of gas the party leaves the car;
//     wmMarkSubTileRadiusVisited (radius 1, Scout 2; wmSubTileMarkRadiusVisited with the
//     subtile's fill, wmMarkSubTileOffsetVisitedFunc's tile wrapping); the walk ends at distance 0;
//     wmGameTimeIncrement(18000) (Pathfinder: 25 % a rank off, the remainder kept by modf).
// Not compared: the healing once a real second, the encounter roll (npm run worldcheck), and the
// area the party is in after running out of gas (CE matches the mouse's world position there).
//
//   node tools/travelcheck.mjs [--cases N] [--seed S] [--data DIR] [--map NAME] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'
import { readCeWorld } from './worldcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

// worldmap.cc / worldmap.h
const WM_TILE_WIDTH = 350
const WM_TILE_HEIGHT = 300
const WM_SUBTILE_SIZE = 50
const SUBTILE_GRID_WIDTH = 7
const SUBTILE_GRID_HEIGHT = 6
const SUBTILE_STATE_KNOWN = 1
const SUBTILE_STATE_VISITED = 2
const SUBTILE_FILL_S = 2
const SUBTILE_FILL_W = 4
export const GVAR_CAR_BLOWER = 439
export const GVAR_CAR_UPGRADE_FUEL_CELL_REGULATOR = 453
export const GVAR_NEW_RENO_CAR_UPGRADE = 455
export const GVAR_NEW_RENO_SUPER_CAR = 456
const CAR_FUEL_MAX = 80000

/** worldmap.txt, maps.txt and the walk masks a CE walk needs (masks: name → 13200 bytes) */
export function readCeTravel(worldmapTxt, mapsTxt, readMask) {
    const ce = readCeWorld(worldmapTxt, mapsTxt)
    ce.masks = ce.tiles.map((t) => (t.walkMask ? readMask(t.walkMask) : null))
    return ce
}

/** wmWorldPosInvalid */
export function worldPosInvalid(ce, x, y) {
    const tileIdx = Math.trunc(y / WM_TILE_HEIGHT) * ce.horiz + (Math.trunc(x / WM_TILE_WIDTH) % ce.horiz)
    const mask = ce.masks[tileIdx]
    if (!mask) return false
    const pos = (y % WM_TILE_HEIGHT) * 44 + Math.trunc((x % WM_TILE_WIDTH) / 8)
    const bit = 1 << (Math.trunc((x % WM_TILE_WIDTH) / 8) & 3)
    return (mask[pos] & bit) !== 0
}

/** wmFindCurSubTileFromPos */
function subtileAt(ce, x, y) {
    const tile = Math.trunc(y / WM_TILE_HEIGHT) * ce.horiz + (Math.trunc(x / WM_TILE_WIDTH) % ce.horiz)
    return ce.tiles[tile].subtiles[Math.trunc((y % WM_TILE_HEIGHT) / WM_SUBTILE_SIZE)][
        Math.trunc((x % WM_TILE_WIDTH) / WM_SUBTILE_SIZE)
    ]
}

/** the subtile's index in DH2's one grid of subtiles (src/worldmap: y * 28 + x) */
function gridIndex(ce, tile, sx, sy) {
    const gx = (tile % ce.horiz) * SUBTILE_GRID_WIDTH + sx
    const gy = Math.trunc(tile / ce.horiz) * SUBTILE_GRID_HEIGHT + sy
    return gy * ce.horiz * SUBTILE_GRID_WIDTH + gx
}

/** wmMarkSubTileOffsetVisitedFunc */
function markOffset(ce, g, tile, subtileX, subtileY, offsetX, offsetY, state) {
    let x = subtileX + offsetX
    let y = subtileY + offsetY
    let t = tile
    if (x >= 0) {
        if (x >= SUBTILE_GRID_WIDTH) {
            if (tile % ce.horiz === ce.horiz - 1) return
            t = tile + 1
            x %= SUBTILE_GRID_WIDTH
        }
    } else {
        if (!(tile % ce.horiz)) return
        x += SUBTILE_GRID_WIDTH
        t = tile - 1
    }
    if (y >= 0) {
        if (y >= SUBTILE_GRID_HEIGHT) {
            if (t > ce.tiles.length - ce.horiz - 1) return
            t += ce.horiz
            y %= SUBTILE_GRID_HEIGHT
        }
    } else {
        if (t < ce.horiz) return
        y += SUBTILE_GRID_HEIGHT
        t -= ce.horiz
    }
    const k = gridIndex(ce, t, x, y)
    if (state !== SUBTILE_STATE_KNOWN || g.subtiles[k] === 0) g.subtiles[k] = state
}

/** wmMarkSubTileRadiusVisited → wmSubTileMarkRadiusVisited */
function markRadiusVisited(ce, g, x, y, scout) {
    const radius = scout ? 2 : 1
    const tile = (Math.trunc(x / WM_TILE_WIDTH) % ce.horiz) + Math.trunc(y / WM_TILE_HEIGHT) * ce.horiz
    let subtileX = Math.trunc((x % WM_TILE_WIDTH) / WM_SUBTILE_SIZE)
    let subtileY = Math.trunc((y % WM_TILE_HEIGHT) / WM_SUBTILE_SIZE)
    for (let oy = -radius; oy <= radius; oy++) {
        for (let ox = -radius; ox <= radius; ox++)
            markOffset(ce, g, tile, subtileX, subtileY, ox, oy, SUBTILE_STATE_KNOWN)
    }
    g.subtiles[gridIndex(ce, tile, subtileX, subtileY)] = SUBTILE_STATE_VISITED
    const fill = ce.tiles[tile].subtiles[subtileY][subtileX].fill
    if (fill === SUBTILE_FILL_S) {
        while (subtileY-- > 0) markOffset(ce, g, tile, subtileX, subtileY, 0, 0, SUBTILE_STATE_VISITED)
    } else if (fill === SUBTILE_FILL_W) {
        while (subtileX-- >= 0) markOffset(ce, g, tile, subtileX, subtileY, 0, 0, SUBTILE_STATE_VISITED)
        if (tile % ce.horiz > 0) {
            for (subtileX = 0; subtileX < SUBTILE_GRID_WIDTH; subtileX++) {
                markOffset(ce, g, tile - 1, subtileX, subtileY, 0, 0, SUBTILE_STATE_VISITED)
            }
        }
    }
}

/** wmPartyInitWalking */
function initWalking(g, x, y) {
    g.isWalking = true
    const dx = Math.abs(x - g.x)
    const dy = Math.abs(y - g.y)
    if (dx < dy) {
        Object.assign(g, {
            distance: dy,
            mainStep: 2 * dx,
            mainX: 0,
            lineDelta: 2 * dx - dy,
            crossStep: 2 * (dx - dy),
            crossX: 1,
            mainY: 1,
            crossY: 1,
        })
    } else {
        Object.assign(g, {
            distance: dx,
            mainStep: 2 * dy,
            mainY: 0,
            lineDelta: 2 * dy - dx,
            crossStep: 2 * (dy - dx),
            mainX: 1,
            crossX: 1,
            crossY: 1,
        })
    }
    if (x < g.x) {
        g.crossX = -g.crossX
        g.mainX = -g.mainX
    }
    if (y < g.y) {
        g.crossY = -g.crossY
        g.mainY = -g.mainY
    }
}

/** wmPartyWalkingStep */
function walkingStep(ce, g) {
    if (g.distance <= 0) return
    g.counter++
    if (g.counter > 4) g.counter = 1
    let difficulty = ce.terrains[subtileAt(ce, g.x, g.y).terrain]?.difficulty ?? 0
    if (difficulty < 1) difficulty = 1
    if (Math.trunc(g.counter / difficulty) < 1) return
    const cross = g.lineDelta >= 0
    const nx = g.x + (cross ? g.crossX : g.mainX)
    const ny = g.y + (cross ? g.crossY : g.mainY)
    if (worldPosInvalid(ce, nx, ny)) {
        g.isWalking = false
        g.distance = 0
        return
    }
    g.lineDelta += cross ? g.crossStep : g.mainStep
    g.x = nx
    g.y = ny
    g.distance--
}

/** wmCarUseGas */
function carUseGas(g, gvars, amount) {
    if (gvars[GVAR_NEW_RENO_SUPER_CAR]) amount -= Math.trunc((amount * 90) / 100)
    if (gvars[GVAR_NEW_RENO_CAR_UPGRADE]) amount -= Math.trunc((amount * 10) / 100)
    if (gvars[GVAR_CAR_UPGRADE_FUEL_CELL_REGULATOR]) amount = Math.trunc(amount / 2)
    g.fuel = Math.max(0, g.fuel - amount)
}

/** wmGameTimeIncrement (no queued events) */
function gameTimeIncrement(g, ticks, rank) {
    const bonus = ticks * rank * 0.25 + g.remainder
    const whole = Math.trunc(bonus)
    g.remainder = bonus - whole
    g.ticks += ticks - whole
}

/** the walk of wmWorldMapFunc's frames, until it ends or `c.frames` ran */
export function expect(c, ce) {
    const g = {
        x: c.x,
        y: c.y,
        counter: c.counter,
        remainder: c.remainder,
        inCar: c.car,
        fuel: c.fuel,
        ticks: 0,
        outOfGas: false,
        subtiles: new Array(ce.tiles.length * SUBTILE_GRID_WIDTH * SUBTILE_GRID_HEIGHT).fill(0),
    }
    initWalking(g, c.tx, c.ty)
    const path = []
    let frames = 0
    while (frames < c.frames && g.isWalking) {
        walkingStep(ce, g)
        if (g.inCar) {
            let extra = 3
            if (c.gvars[GVAR_CAR_BLOWER]) extra++
            if (c.gvars[GVAR_NEW_RENO_CAR_UPGRADE]) extra++
            if (c.gvars[GVAR_NEW_RENO_SUPER_CAR]) extra += 3
            for (let i = 0; i < extra; i++) walkingStep(ce, g)
            carUseGas(g, c.gvars, 100)
            if (g.fuel <= 0) {
                g.isWalking = false
                g.inCar = false
                g.outOfGas = true
            }
        }
        markRadiusVisited(ce, g, g.x, g.y, c.scout)
        if (g.distance <= 0) g.isWalking = false
        gameTimeIncrement(g, 18000, c.pathfinder)
        frames++
        path.push([g.x, g.y])
    }
    const subtiles = []
    g.subtiles.forEach((s, k) => s && subtiles.push([k, s]))
    return { frames, path, g, subtiles }
}

/** a walkable start: not in the walk mask */
function walkable(ce, x, y) {
    return !worldPosInvalid(ce, x, y)
}

export function makeCases(ce, n, seed) {
    const d = dice(seed)
    const W = ce.horiz * WM_TILE_WIDTH
    const H = (ce.tiles.length / ce.horiz) * WM_TILE_HEIGHT
    const cases = []
    while (cases.length < n) {
        const x = d.int(0, W - 1)
        const y = d.int(0, H - 1)
        if (!walkable(ce, x, y)) continue
        // short hops, long trips, and walks straight along an axis
        const kind = d.pick(['near', 'near', 'far', 'axis'])
        const r = kind === 'far' ? 600 : 120
        let tx = Math.min(W - 1, Math.max(0, x + d.int(-r, r)))
        let ty = Math.min(H - 1, Math.max(0, y + d.int(-r, r)))
        if (kind === 'axis') {
            if (d.chance(0.5)) tx = x
            else ty = y
        }
        const car = d.chance(0.5)
        const gvars = {}
        for (const gv of [
            GVAR_CAR_BLOWER,
            GVAR_CAR_UPGRADE_FUEL_CELL_REGULATOR,
            GVAR_NEW_RENO_CAR_UPGRADE,
            GVAR_NEW_RENO_SUPER_CAR,
        ]) {
            gvars[gv] = car && d.chance(0.3) ? 1 : 0
        }
        cases.push({
            x,
            y,
            tx,
            ty,
            frames: d.int(1, 400),
            car,
            // a low tank runs out on the way, an empty one in the first frame
            fuel: car ? d.pick([0, d.int(1, 2000), d.int(1, CAR_FUEL_MAX), CAR_FUEL_MAX]) : d.int(0, CAR_FUEL_MAX),
            gvars,
            pathfinder: d.pick([0, 0, 1, 2]),
            scout: d.chance(0.3),
            counter: d.int(1, 4),
            remainder: d.pick([0, 0, 0.25, 0.5, 0.75]),
        })
    }
    return cases
}

export function compare(c, r, ce) {
    if (r.error) return [{ key: 'error', text: r.error.split('\n').slice(0, 2).join(' | ') }]
    const e = expect(c, ce)
    const out = []
    const who = `(${c.x},${c.y} → ${c.tx},${c.ty}${c.car ? `, car fuel ${c.fuel} ${JSON.stringify(c.gvars)}` : ''}, counter ${c.counter})`
    const k = e.path.findIndex((p, i) => !r.path[i] || p[0] !== r.path[i][0] || p[1] !== r.path[i][1])
    if (k >= 0) {
        out.push({
            key: 'path',
            text: `frame ${k + 1}: DH2 at ${r.path[k] ?? 'nothing'}, CE at ${e.path[k]} ${who}`,
        })
    }
    if (e.frames !== r.frames) out.push({ key: 'frames', text: `walked ${r.frames} frames, CE ${e.frames} ${who}` })
    const s = r.end
    const pairs = [
        ['isWalking', s.isWalking, e.g.isWalking],
        ['terrainCounter', s.terrainCounter, e.g.counter],
        ['remainder', s.remainder, e.g.remainder],
        ['ticks', r.ticks, e.g.ticks],
        ['isInCar', s.isInCar, e.g.inCar],
        ['fuel', s.fuel, e.g.fuel],
    ]
    // CE leaves walkDistance as it was when the car runs out of gas (the walk is over either way)
    if (!e.g.outOfGas) pairs.push(['distance', s.distance, e.g.distance], ['lineDelta', s.lineDelta, e.g.lineDelta])
    for (const [key, dh2, want] of pairs) {
        if (dh2 !== want) out.push({ key, text: `${key}: DH2 ${dh2}, CE ${want} ${who}` })
    }
    const sub = (l) => l.map(([i, st]) => `${i}:${st}`).join(' ')
    if (sub(e.subtiles) !== sub(r.subtiles)) {
        const want = new Map(e.subtiles)
        const got = new Map(r.subtiles)
        const diff = [...new Set([...want.keys(), ...got.keys()])]
            .filter((i) => want.get(i) !== got.get(i))
            .slice(0, 4)
            .map((i) => `subtile ${i}: DH2 ${got.get(i) ?? 0}, CE ${want.get(i) ?? 0}`)
        out.push({ key: 'subtiles', text: `${diff.join(', ')} ${who}` })
    }
    return out
}

async function play(cases, map) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.TRAVELCHECK_PORT || 8145)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, map, 'lua')
        const results = []
        for (let i = 0; i < cases.length; i += 100) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.travelTry(cs), cases.slice(i, i + 100)),
                180000,
                'travelTry',
            )
            for (const x of r) results.push({ ...x, case: x.case + i })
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
    const n = Number(opt('--cases', 2000))
    const seed = Number(opt('--seed', 1))
    const data = opt('--data', dataDir(path.join(here, '..'), undefined))
    const dir = path.join(data, 'data', 'data')
    const ce = readCeTravel(
        fs.readFileSync(path.join(dir, 'worldmap.txt'), 'latin1'),
        fs.readFileSync(path.join(dir, 'maps.txt'), 'latin1'),
        (name) => {
            const f = path.join(dir, `${name}.msk`)
            return fs.existsSync(f) ? new Uint8Array(fs.readFileSync(f)) : null
        },
    )
    const cases = makeCases(ce, n, seed)
    const t0 = Date.now()
    const { results, pageErrors } = await play(cases, opt('--map', 'artemple'))
    const groups = new Map()
    let count = 0
    for (const r of results) {
        for (const f of compare(cases[r.case], r, ce)) {
            count++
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
            if (args.includes('--verbose')) for (const f of g.slice(1, 3)) console.log(`    ${f.text}`)
        }
    }
    if (pageErrors.length) console.log(`page errors: ${pageErrors.slice(0, 5).join(' | ')}`)
    const frames = results.reduce((s, r) => s + (r.frames ?? 0), 0)
    console.log(
        `travelcheck: ${results.filter((r) => !r.error).length}/${n} walks, ${frames} frames (seed ${seed}) in ` +
            `${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
    )
    if (keys.length) process.exitCode = 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => {
        console.error(e)
        process.exit(2)
    })
}
