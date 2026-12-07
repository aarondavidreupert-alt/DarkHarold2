// The art fid checker's in-page half (tools/fidcheck.mjs):
//   - fidMapTry: every object of the loaded map through the scripts' obj_art_fid, art_anim and obj_pid,
//     with the fid and pid the map file gave it (Obj.frmPID; mapfilecheck checks those against the
//     .map files) — CE map.cc mapLoad keeps the file's fid (objectRead) until something changes it;
//   - fidDudeTry: the dude with a seeded armor, hand items, active hand and stance (standing, walking
//     or running: Critter.walkTo), through obj_art_fid and art_anim, with the facts CE's fid needs (the
//     armor's art, the active hand's weapon animation code, the unarmored art line);
//   - fidDeathTry: critters killed at each rotation, their corpses' fid (rotation bits).
import { world } from './state/world.js'
import { Script } from './scripting.js'
import type { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { invenWield, invenUnwield } from './inventoryWield.js'
import { critterArtIndex } from './pro.js'
import { uiPort } from './uiPort.js'
import { enterMap } from './autocheck.js'
import { critterKill } from './critter/lifecycle.js'

export interface FidObject {
    elevation: number
    index: number
    type: string
    pid: number
    mapFid: number | null
    fid: number
    anim: number
    objPid: number
    art: string
    dead: boolean
    playing: string // a critter's animation under way (Critter.anim while inAnim), '' none
    tile: number
    scripted: boolean // has a script of its own (its procs may change the inventory, as in CE)
    carrying?: Record<number, number> // obj_is_carrying_obj_pid for every pid in its inventory tree
}

function treePids(o: Obj, into: Set<number>): Set<number> {
    for (const it of o.inventory ?? []) {
        into.add(it.pid >>> 0)
        treePids(it, into)
    }
    return into
}

export async function fidMapTry(map: string): Promise<FidObject[] | string> {
    if (!(await enterMap(map))) {
        return 'map did not load'
    }
    const s = Object.create(Script.prototype) as Script
    const out: FidObject[] = []
    for (const e of [0, 1, 2]) {
        world.gMap!.getObjects(e).forEach((o, index) => {
            if (o === world.player) {
                return
            }
            const fid = s.obj_art_fid(o) >>> 0
            out.push({
                elevation: e,
                index,
                type: String(o.type),
                pid: o.pid >>> 0,
                mapFid: o.frmPID === null || o.frmPID === undefined ? null : o.frmPID >>> 0,
                fid,
                anim: s.art_anim(fid),
                objPid: (s.obj_pid(o) ?? -1) >>> 0,
                art: o.art,
                dead: !!(o as Critter).dead,
                playing: o.type === 'critter' && (o as Critter).inAnim() ? String((o as Critter).anim) : '',
                tile: o.position.y * 200 + o.position.x,
                scripted: !!o._script,
                carrying: o.inventory
                    ? Object.fromEntries(
                          [...treePids(o, new Set())].map((pid) => [pid, s.obj_is_carrying_obj_pid(o, pid)]),
                      )
                    : undefined,
            })
        })
    }
    return out
}

export interface FidDudeCase {
    armor: number // item pid, -1 none
    left: number
    right: number
    activeHand: 'leftHand' | 'rightHand'
    stance: 'stand' | 'walk' | 'run'
}

export interface FidDudeResult {
    case: number
    error?: string
    fid?: number
    anim?: number
    moving?: string // the anim the walk started with ('walk' / 'run'), or ''
    armorFid?: number // the armor proto's fid for the dude's gender
    weaponCode?: number // the active hand item's weapon animation code (0: none / not a weapon)
    baseIndex?: number // the unarmored art line
}

export function fidDudeTry(cases: FidDudeCase[]): FidDudeResult[] {
    const s = Object.create(Script.prototype) as Script
    const p = world.player!
    // (the dude's armor, active hand and unarmored art: Player fields Critter does not declare)
    const pa = p as unknown as {
        armor: Obj | null
        activeHand: 'leftHand' | 'rightHand'
        _baseArt?: string
        leftHand?: Obj
        rightHand?: Obj
    }
    const keep = {
        armor: pa.armor,
        left: p.leftHand,
        right: p.rightHand,
        active: pa.activeHand,
        inventory: p.inventory.slice(),
        art: p.art,
        position: { ...p.position },
        orientation: p.orientation,
        holstered: p.holstered,
    }
    const unarmored = keep.armor ? (pa._baseArt ?? p.art) : p.art
    const out: FidDudeResult[] = []
    try {
        cases.forEach((c, i) => {
            try {
                p.inventory = []
                invenUnwield(p, 'leftHand')
                invenUnwield(p, 'rightHand')
                pa.armor = null
                uiPort.applyArmorArt(null)
                p.art = unarmored
                pa.activeHand = c.activeHand
                p.holstered = false
                let armorFid = -1
                if (c.armor >= 0) {
                    const armor = createObjectWithPID(c.armor) as Obj
                    p.inventory.push(armor)
                    invenWield(p, armor, 'leftHand') // (armor: invenWield puts it on whatever the hand)
                    const x = armor.pro?.extra as { maleFID?: number; femaleFID?: number } | undefined
                    armorFid = (p.gender === 'female' ? x?.femaleFID : x?.maleFID) ?? -1
                }
                for (const [pid, hand] of [
                    [c.left, 'leftHand'],
                    [c.right, 'rightHand'],
                ] as const) {
                    if (pid >= 0) {
                        const item = createObjectWithPID(pid) as Obj
                        p.inventory.push(item)
                        invenWield(p, item, hand)
                    }
                }
                p.setIdleArt?.()
                const active = pa[c.activeHand] as Obj | undefined
                const weaponCode =
                    active && active.subtype === 'weapon' ? ((active.pro?.extra?.animCode as number) ?? 0) : 0
                let moving = ''
                if (c.stance !== 'stand') {
                    const to = { x: p.position.x + 4, y: p.position.y }
                    if (p.walkTo(to, c.stance === 'run')) {
                        moving = p.anim
                    }
                }
                const fid = s.obj_art_fid(p) >>> 0
                out.push({
                    case: i,
                    fid,
                    anim: s.art_anim(fid),
                    moving,
                    armorFid,
                    weaponCode,
                    baseIndex: critterArtIndex(unarmored),
                })
                p.clearAnim()
                p.position = { ...keep.position }
                p.orientation = keep.orientation
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        p.clearAnim()
        p.position = { ...keep.position }
        p.orientation = keep.orientation
        p.inventory = keep.inventory
        p.leftHand = keep.left
        p.rightHand = keep.right
        pa.activeHand = keep.active
        pa.armor = keep.armor
        p.art = keep.art
        p.holstered = keep.holstered
    }
    return out
}

export interface FidDeathCase {
    pid: number // a critter proto
    orientation: number
    animate: boolean // the full death (actions.cc _show_damage_to_object), else a corpse's fall
}

export interface FidDeathResult {
    case: number
    error?: string
    art?: string
    fid?: number
    dead?: boolean // the death animation ran to its end (Critter.anim 'dead')
}

/** Critters killed by the dude, each at its rotation, after their death animation: the corpse's
 *  obj_art_fid (the rotation bits of a FRM split by direction, art.cc buildFid). */
export async function fidDeathTry(cases: FidDeathCase[]): Promise<FidDeathResult[]> {
    const s = Object.create(Script.prototype) as Script
    const dude = world.player!
    const map = world.gMap!
    const placed: Critter[] = []
    const out: FidDeathResult[] = []
    try {
        cases.forEach((c, i) => {
            try {
                const critter = createObjectWithPID(c.pid) as Critter
                critter.position = { x: dude.position.x + 2 + (i % 8), y: dude.position.y - 4 + Math.floor(i / 8) }
                critter.orientation = c.orientation
                map.addObject(critter, dude.elevation)
                placed[i] = critter
                critterKill(critter, dude, false, { animate: c.animate, damage: 50 })
            } catch (e) {
                out[i] = { case: i, error: String((e as Error)?.stack ?? e) }
            }
        })
        // (up to 15 s for the death animations to end)
        for (let t = 0; t < 150 && placed.some((c) => c && c.anim !== 'dead'); t++) {
            await new Promise((r) => setTimeout(r, 100))
        }
        placed.forEach((c, i) => {
            if (c && !out[i]) {
                out[i] = { case: i, art: c.art, fid: s.obj_art_fid(c) >>> 0, dead: c.anim === 'dead' }
            }
        })
    } finally {
        for (const c of placed) {
            if (c && map.getObjects(dude.elevation).includes(c)) {
                map.removeObject(c)
            }
        }
    }
    return out
}
