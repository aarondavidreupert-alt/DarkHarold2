// The spatial trigger checker's in-page half (tools/spatialcheck.mjs): on the loaded map, a critter
// is moved onto tiles near the map's spatial scripts and the spatial_p_procs that run are recorded
// (each spatial's proc is swapped for a recorder, so no script runs). Per case the move is one of:
//   - walk: Critter.move with its defaults, a step of a walk (CE animation.cc _object_move →
//     scripts.cc scriptsExecSpatialProc);
//   - straight: Critter.move(…, false), a knockback step (CE _object_straight_move: no spatial);
//   - place: Critter.move(…, true, false), objectSetLocation (placement, elevators, encounters).
// The critter may be hidden or flat. The map's spatials (tile, elevation, radius) are reported so the
// reference applies CE's rule to them. Everything is put back.
import { world } from './state/world.js'
import type { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { fromTileNum, toTileNum } from './tile.js'
import { Config } from './config.js'

export interface SpatialCase {
    tile: number
    elevation: number
    move: 'walk' | 'straight' | 'place'
    hidden: boolean
    flat: boolean
}

export interface SpatialInfo {
    tile: number
    elevation: number
    radius: number
    script: string
}

export interface SpatialResult {
    case: number
    error?: string
    fired?: number[] // indexes into the spatial list, in the order they ran
    source?: boolean // every recorded run had the moving critter as source_obj
}

type Proc = { spatial_p_proc?: () => void; source_obj?: unknown }

/** The loaded map's spatial scripts, the index each case refers to. */
export function spatialList(): SpatialInfo[] {
    const out: SpatialInfo[] = []
    const levels = world.gMap?.numLevels ?? 3
    for (let e = 0; e < levels; e++) {
        for (const s of (world.gMap!.getSpatials(e) ?? []) as (Obj & { range?: number })[]) {
            out.push({
                tile: toTileNum(s.position),
                elevation: e,
                radius: s.range ?? 0,
                script: String(s.script ?? ''),
            })
        }
    }
    return out
}

export function spatialTry(cases: SpatialCase[]): SpatialResult[] {
    const spatials: { obj: Obj; e: number }[] = []
    const levels = world.gMap?.numLevels ?? 3
    for (let e = 0; e < levels; e++) {
        for (const s of (world.gMap!.getSpatials(e) ?? []) as Obj[]) {
            spatials.push({ obj: s, e })
        }
    }
    const kept = spatials.map(({ obj }) => {
        const sc = obj._script as Proc | undefined
        return { sc, proc: sc?.spatial_p_proc }
    })
    let fired: number[] = []
    let sourceOk = true
    let mover: Critter | null = null
    spatials.forEach(({ obj }, k) => {
        const sc = obj._script as Proc | undefined
        if (sc && sc.spatial_p_proc) {
            sc.spatial_p_proc = () => {
                fired.push(k)
                if (sc.source_obj !== mover) {
                    sourceOk = false
                }
            }
        }
    })
    // the mover is not on the map: no z-order; doors it would open on the way are put back
    const keepZ = Config.engine.doZOrder
    Config.engine.doZOrder = false
    const doors = (world.gMap?.getObjects() ?? [])
        .filter((o) => o.subtype === 'door')
        .map((o) => ({ o, open: (o as Obj & { open?: boolean }).open }))
    const out: SpatialResult[] = []
    try {
        cases.forEach((c, i) => {
            try {
                fired = []
                sourceOk = true
                const m = createObjectWithPID(0x1000000 | 1) as Critter
                m.elevation = c.elevation
                m.position = fromTileNum(c.tile < 10 ? 10 : c.tile + 1)
                m.visible = !c.hidden
                m.flags = ((m.flags ?? 0) & ~0x08) | (c.flat ? 0x08 : 0)
                mover = m
                const to = fromTileNum(c.tile)
                if (c.move === 'walk') {
                    m.move(to)
                } else if (c.move === 'straight') {
                    m.move(to, undefined, false)
                } else {
                    m.move(to, undefined, true, false)
                }
                out.push({ case: i, fired: fired.slice(), source: sourceOk })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        Config.engine.doZOrder = keepZ
        for (const { o, open } of doors) {
            ;(o as Obj & { open?: boolean }).open = open
        }
        kept.forEach(({ sc, proc }) => {
            if (sc && proc) {
                sc.spatial_p_proc = proc
            }
        })
    }
    return out
}
