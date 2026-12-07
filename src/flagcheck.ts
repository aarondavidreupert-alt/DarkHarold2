// The flag checker's in-page half (tools/flagcheck.mjs): every object of the loaded map through the
// scripts' obj_type, obj_item_subtype, obj_is_open, obj_is_locked and critter_state, with the facts
// CE's answers need (the fid, the frame, the proto's item type, a critter's results and death).
import { world } from './state/world.js'
import { Script } from './scripting.js'
import type { Critter, Obj } from './object.js'
import { enterMap } from './autocheck.js'
import { toTileNum } from './tile.js'

export interface FlagObject {
    elevation: number
    index: number
    pid: number
    pidType: number
    typeName: string
    art: string
    tile: number
    scripted: boolean
    fid: number
    frame: number
    protoSubtype: number
    dead: boolean
    results: number
    knockdown: boolean // the fid's animation a single-frame fall (ANIM_FALL_BACK_SF / _FRONT_SF)
    got: { type: number; subtype: number; open: number; locked: number; state?: number }
}

export async function flagMapTry(map: string): Promise<FlagObject[] | string> {
    if (!(await enterMap(map))) {
        return 'map did not load'
    }
    const s = Object.create(Script.prototype) as Script
    const out: FlagObject[] = []
    for (const e of [0, 1, 2]) {
        world.gMap!.getObjects(e).forEach((o: Obj, index: number) => {
            if (o === world.player || !o.position) {
                return
            }
            const fid = o.ceFid() >>> 0
            const anim = (fid >>> 16) & 0xff
            const c = o as Critter
            const isCritter = o.type === 'critter'
            out.push({
                elevation: e,
                index,
                pid: o.pid >>> 0,
                pidType: (o.pid >>> 24) & 0xff,
                typeName: String(o.type),
                art: String(o.art ?? '')
                    .split('/')
                    .pop()!,
                tile: toTileNum(o.position),
                scripted: !!o._script,
                fid,
                frame: o.frame ?? 0,
                protoSubtype: o.pid === 383 ? 5 : ((o.pro?.extra?.subType as number | undefined) ?? -1),
                dead: isCritter && !!c.dead,
                results: isCritter ? (c.injuryFlags ?? 0) : 0,
                knockdown: anim === 36 || anim === 37,
                got: {
                    type: s.obj_type(o) as number,
                    subtype: s.obj_item_subtype(o) as number,
                    open: s.obj_is_open(o) as number,
                    locked: s.obj_is_locked(o) as number,
                    state: isCritter ? (s.critter_state(c) as number) : undefined,
                },
            })
        })
    }
    return out
}
