// The sight checker's in-page half (tools/sightcheck.mjs). Per case the map's objects are swapped for
// an observer (a proto critter), a target (a proto critter, multihex or not) and a few blockers —
// critters, scenery, walls and items with the case's flags (OBJECT_HIDDEN, OBJECT_NO_BLOCK,
// OBJECT_MULTIHEX, OBJECT_SHOOT_THRU, OBJECT_LIGHT_THRU), one object a tile — on the dude's elevation.
// Reported: the first obstacle of the observer's straight line to the target (GameMap.straightPathObstacle,
// CE animation.cc _make_straight_path_func with _obj_blocking_at), isWithinPerception, and
// obj_can_see_obj (CE interpreter_extra.cc opObjectCanSeeObject) with [dh2] sight_through=ce.
// The map's objects and the sight_through option are put back.
import { world } from './state/world.js'
import { Config } from './config.js'
import type { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { isWithinPerception } from './perception.js'
import { objCanSeeObj } from './scripting.js'
import { fromTileNum } from './tile.js'

export interface SightBlocker {
    tile: number
    kind: 'critter' | 'scenery' | 'wall' | 'item'
    pid: number
    flags: number
}

export interface SightCase {
    observer: number // pid
    observerTile: number
    target: number // pid
    targetTile: number
    targetFlags: number
    blockers: SightBlocker[]
}

export interface SightResult {
    case: number
    error?: string
    obstacle?: number // -1 none, -2 the target, else the blocker's index
    within?: boolean
    see?: number
}

export function sightTry(cases: SightCase[]): SightResult[] {
    const p = world.player!
    const gm = world.gMap!
    const keep = { objects: gm.objects, sight: Config.engine.sightThrough }
    const out: SightResult[] = []
    const place = (o: Obj, tile: number, flags?: number) => {
        o.position = fromTileNum(tile)
        o.elevation = p.elevation
        if (flags !== undefined) {
            o.flags = flags
        }
        gm.objects![p.elevation].push(o)
        return o
    }
    try {
        Config.engine.sightThrough = 'ce'
        cases.forEach((c, i) => {
            try {
                gm.objects = [[], [], []]
                const observer = place(createObjectWithPID(c.observer), c.observerTile) as Critter
                const target = place(createObjectWithPID(c.target), c.targetTile, c.targetFlags) as Critter
                const blockers = c.blockers.map((b) => place(createObjectWithPID(b.pid), b.tile, b.flags))
                const o = gm.straightPathObstacle(observer, observer.position, target.position, 0, null)
                out.push({
                    case: i,
                    obstacle: o === null ? -1 : o === target ? -2 : blockers.indexOf(o),
                    within: isWithinPerception(observer, target),
                    see: +objCanSeeObj(observer, target),
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            } finally {
                gm.objects = keep.objects
            }
        })
    } finally {
        gm.objects = keep.objects
        Config.engine.sightThrough = keep.sight
    }
    return out
}
