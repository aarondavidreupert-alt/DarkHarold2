// The path finding checker's in-page half (tools/pathcheck.mjs). On a map (entered by the runner),
// per case: a mover (the player or a critter of the map), a start (the mover's tile), a goal some hexes
// away, whether the goal must be free (CE's a5) and whether combat is on; reported are DH2's rotations
// from map/pathfinder.ts pathfinderFindPath — the walking path finder (CE animation.cc
// pathfinderFindPath with _obj_blocking_at). Also reported, once per map, every object of the elevation
// with what CE's blocking test reads (type, object flags, hidden, a door open — OBJECT_OPEN_DOOR —, a
// dead critter — OBJECT_NO_BLOCK —, the door's lock and walk-through flag, the pid for radioactive goo),
// so the reference builds the blocking itself. [dh2] walk_limit (the map border) is off while the cases
// run: it is a DH2 addition. Everything is put back.
import { world } from './state/world.js'
import { Config } from './config.js'
import type { Critter, Obj } from './object.js'
import { pathfinderFindPath, blockingMap } from './map/pathfinder.js'
import { HEX_GRID_SIZE, hexDistance } from './geometry.js'

export interface PathObj {
    tile: number
    type: string
    flags: number // object flags as DH2 holds them
    proFlags: number
    hidden: boolean
    dead: boolean
    door: boolean
    open: boolean
    locked: boolean
    walkThru: number // the door proto's openFlags (walkthroughFlag)
    pid: number
    mover: number // the index of the case movers this object is, -1 none
}

export interface PathMap {
    elevation: number
    player: number // the player's tile
    objects: PathObj[]
    movers: { tile: number; isPlayer: boolean; bodyType: number; killType: number; critter: boolean }[]
    cases: { mover: number; from: number; to: number; goalFree: boolean; combat: boolean; rotations: number[] }[]
}

function lcg(seed: number): () => number {
    let s = seed >>> 0 || 1
    return () => {
        s = (Math.imul(s, 1103515245) + 12345) >>> 0
        return s / 4294967296
    }
}

export function pathTry(count: number, seed: number): PathMap {
    const p = world.player!
    const gMap = world.gMap!
    const elevation = p.elevation
    const W = HEX_GRID_SIZE
    const keep = { combat: world.inCombat, border: Config.ui.walkLimitToBorder }
    const r = lcg(seed)
    try {
        Config.ui.walkLimitToBorder = false
        const all = gMap.getObjects(elevation).filter((o: Obj) => o.position)
        const critters = all.filter(
            (o: Obj) => o.type === 'critter' && o !== p && !(o as Critter).dead && o.visible !== false,
        ) as Critter[]
        const movers: Obj[] = [p, ...critters.slice(0, 4)]
        const free = blockingMap(null, elevation).block
        const tileOf = (o: Obj) => o.position.y * W + o.position.x
        const cases: PathMap['cases'] = []
        for (let i = 0; i < count; i++) {
            const m = Math.floor(r() * movers.length)
            const mover = movers[m]
            const from = mover.position
            // a goal 1–25 hexes away, on the grid; free or not
            let to = from
            for (let k = 0; k < 50; k++) {
                const x = from.x + Math.floor(r() * 41) - 20
                const y = from.y + Math.floor(r() * 41) - 20
                if (x < 1 || y < 1 || x >= W - 1 || y >= W - 1) {
                    continue
                }
                const d = hexDistance(from, { x, y })
                if (d < 1 || d > 25) {
                    continue
                }
                to = { x, y }
                if (!free.has(y * W + x) || r() < 0.2) {
                    break
                }
            }
            const goalFree = r() < 0.7
            const combat = r() < 0.3
            world.inCombat = combat
            const rotations = pathfinderFindPath(mover, from, to, goalFree)
            cases.push({ mover: m, from: tileOf(mover), to: to.y * W + to.x, goalFree, combat, rotations })
        }
        return {
            elevation,
            player: tileOf(p),
            objects: all.map((o: Obj) => ({
                tile: tileOf(o),
                type: o.type ?? '',
                flags: (o.flags ?? 0) >>> 0,
                proFlags: (o.pro?.flags ?? 0) >>> 0,
                hidden: o.visible === false,
                dead: o.type === 'critter' && (o as Critter).dead === true,
                door: o.type === 'scenery' && o.subtype === 'door',
                open: (o as { open?: boolean }).open === true,
                locked: (o as { locked?: boolean }).locked === true,
                walkThru: o.pro?.extra?.walkthroughFlag ?? 0,
                pid: (o.pid as number) ?? -1,
                mover: movers.indexOf(o),
            })),
            movers: movers.map((o) => ({
                tile: tileOf(o),
                isPlayer: o === p,
                bodyType: o.pro?.extra?.bodyType ?? 0,
                killType: (o as Critter).killType ?? 0,
                critter: o.type === 'critter',
            })),
            cases,
        }
    } finally {
        world.inCombat = keep.combat
        Config.ui.walkLimitToBorder = keep.border
    }
}
