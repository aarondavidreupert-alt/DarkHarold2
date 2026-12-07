// The map aging checker's in-page half (tools/agecheck.mjs): what a revisited map does to its objects
// (mapLoader.ts mapLoadSavedAging, CE map.cc mapLoadSaved / _map_age_dead_critters). Per case the map's
// object lists are swapped for empty ones holding only the case's critters (living and dead, with
// items) and lockable containers (jammed or not) on the three elevations; the map's name is set to the
// case's (maps.txt dead_bodies_age), the clock and lastVisitTime to the case's, the RNG seeded. Then
// mapLoadSavedAging, and read back: each critter (still there, HP, fleeing, the quantity of items dropped on its tile),
// the blood / bones piles (tile, elevation, frame), each lock's jammed flag. Facts the reference needs
// (kill type, proto flags, Max HP, the pile art's frame count, dead_bodies_age as DH2 reads it) are
// reported. Everything is put back.
import { world } from './state/world.js'
import { assets } from './state/assets.js'
import type { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { mapLoadSavedAging } from './map/mapLoader.js'
import { mapDeadBodiesAge } from './data.js'
import { fromTileNum, toTileNum } from './tile.js'
import { randomBetween, randomDraws, randomSeedExact } from './random.js'

const PID_BLOOD = 0x5000004

export interface AgeCase {
    seed: number
    map: string
    now: number // game ticks
    last: number // lastVisitTime
    critters: {
        pid: number
        tile: number
        elevation: number
        dead: boolean
        hp: number
        flee: boolean
        items: number
    }[]
    locks: { pid: number; tile: number; elevation: number; jammed: boolean }[]
    item: number // the pid of the items critters carry
}

export interface AgeResult {
    case: number
    error?: string
    ages?: boolean
    facts?: { killType: number; flags: number; maxHp: number; hp: number }[]
    bloodFrames?: number
    critters?: { present: boolean; hp: number; flee: boolean; dropped: number }[]
    blood?: { tile: number; elevation: number; frame: number }[]
    locks?: boolean[]
    draws?: number // random numbers drawn by the aging
}

/** dead_bodies_age as DH2 reads it, for every map in maps.txt; the pids of the lockable objects (doors,
 *  containers: CE _obj_is_lockable) on the loaded map, for the cases' locks. */
export function ageMaps(names: string[]): { ages: Record<string, boolean>; lockables: number[] } {
    const lockables = new Set<number>()
    for (const o of world.gMap!.objects!.flat()) {
        if (o.subtype === 'door' || o.subtype === 'container') {
            lockables.add(o.pid)
        }
    }
    return { ages: Object.fromEntries(names.map((n) => [n, mapDeadBodiesAge(n)])), lockables: [...lockables] }
}

export function ageTry(cases: AgeCase[]): AgeResult[] {
    const gMap = world.gMap!
    const keep = { objects: gMap.objects, name: gMap.name, last: gMap.lastVisitTime, time: world.gameTickTime }
    const out: AgeResult[] = []
    try {
        cases.forEach((c, i) => {
            try {
                gMap.objects = [[], [], []]
                gMap.name = c.map
                gMap.lastVisitTime = c.last
                world.gameTickTime = c.now
                const critters: Critter[] = []
                for (const d of c.critters) {
                    const m = createObjectWithPID(d.pid) as Critter
                    m.position = fromTileNum(d.tile)
                    gMap.addObject(m, d.elevation)
                    m.position = fromTileNum(d.tile)
                    m.dead = d.dead
                    m.stats.setBase('HP', d.hp)
                    m.fleeing = d.flee
                    for (let k = 0; k < d.items; k++) {
                        m.addInventoryItem(createObjectWithPID(c.item), 1)
                    }
                    critters.push(m)
                }
                const locks: Obj[] = []
                for (const d of c.locks) {
                    const o = createObjectWithPID(d.pid)
                    o.position = fromTileNum(d.tile)
                    gMap.addObject(o, d.elevation)
                    o.position = fromTileNum(d.tile)
                    o.jammed = d.jammed
                    locks.push(o)
                }
                const facts = critters.map((m) => ({
                    killType: m.killType ?? 0,
                    flags: (m.pro?.extra?.flags ?? 0) >>> 0,
                    maxHp: m.getStat('Max HP'),
                    hp: m.getStat('HP'),
                }))
                const bloodArt = createObjectWithPID(PID_BLOOD).art
                const bloodFrames = assets.imageInfo?.[bloodArt]?.numFrames ?? 9
                randomSeedExact(c.seed)
                randomBetween(0, 100)
                const draws0 = randomDraws
                mapLoadSavedAging(gMap)
                const draws = randomDraws - draws0
                const all = gMap.objects.flatMap((l, e) => l.map((o) => ({ o, e })))
                out.push({
                    case: i,
                    ages: mapDeadBodiesAge(c.map),
                    facts,
                    bloodFrames,
                    critters: critters.map((m) => ({
                        present: all.some((x) => x.o === m),
                        hp: m.getStat('HP'),
                        flee: !!m.fleeing,
                        dropped: all
                            .filter(
                                (x) =>
                                    x.o.type === 'item' &&
                                    x.o.pid === c.item &&
                                    x.o.position.x === m.position.x &&
                                    x.o.position.y === m.position.y &&
                                    x.e === (m.elevation ?? 0),
                            )
                            .reduce((n, x) => n + (x.o.amount ?? 1), 0),
                    })),
                    blood: all
                        .filter((x) => x.o.pid === PID_BLOOD)
                        .map((x) => ({ tile: toTileNum(x.o.position), elevation: x.e, frame: x.o.frame ?? 0 })),
                    locks: locks.map((o) => !!o.jammed),
                    draws,
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        gMap.objects = keep.objects
        gMap.name = keep.name
        gMap.lastVisitTime = keep.last
        world.gameTickTime = keep.time
    }
    return out
}
