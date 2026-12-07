// The animation checker's in-page half (tools/animcheck.mjs, parts seq and abort): the dude does an
// action through the player's own entry points — a click on an item (pick it up) or a scenery object
// (use it), a skill on it, an item used on it — from a few hexes away or next to it, with or without a
// weapon in hand. The sequence is recorded as tokens: the dude's animations as they change (walk, run,
// a static animation by name, idle), the procs a probe script on the objects sees (and whether the
// dude's static animation was still playing), and the sounds played. `abort`: the action is cut
// (Critter.clearAnim, DH2's reg_anim_clear) while walking or in the static animation; what still
// happens after that is recorded too. Checked against CE's animationRegister* sequences.
import { world } from './state/world.js'
import { uiState } from './state/uiState.js'
import { services } from './state/services.js'
import { Script } from './scripting.js'
import type { Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { playerUse } from './playerUse.js'
import { uiPrimaryAction } from './uiContextMenu.js'
import { hexInDirectionDistance } from './geometry.js'
import { beginUseItemOn, usePendingItemOn } from './useItemOn.js'
import { invenWield, invenUnwield } from './inventoryWield.js'
import { UIMode } from './uiMode.js'
import { Skills } from './skills.js'

export interface AnimSeqCase {
    // useObj*: a script's use_obj on the scenery (CE opUseObject) — from a critter's script (the
    // dude's, target_obj him), with target_obj an item (not a critter), or from a scenery's script
    action: 'pickup' | 'use' | 'useOn' | 'skill' | 'useObj' | 'useObjItemTarget' | 'useObjFromScenery'
    distance: number // hexes east of the dude
    weapon: number // a weapon pid in the active hand, −1 none
    abort: 'none' | 'walk' | 'anim'
    scenery: number
    item: number
}

export interface AnimSeqResult {
    case: number
    error?: string
    tokens?: string[]
    aborted?: boolean // the abort point was reached and the action cut
    pickedUp?: boolean
    weaponCode?: number // the dude's fid weapon code when the action started (CE (fid & 0xF000) >> 12)
}

const PROCS = ['use_p_proc', 'use_obj_on_p_proc', 'pickup_p_proc', 'use_skill_on_p_proc']
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function animSeqTry(cases: AnimSeqCase[]): Promise<AnimSeqResult[]> {
    const dude = world.player!
    const map = world.gMap!
    const out: AnimSeqResult[] = []
    const audio = services.audioEngine as unknown as { playSfxByName: (n: string, ...rest: unknown[]) => void }
    const keepSfx = audio.playSfxByName
    const keepPos = { ...dude.position }
    const keepInv = dude.inventory.slice()
    const keepHands = { left: dude.leftHand, right: dude.rightHand }
    let tokens: string[] = []
    const push = (t: string) => {
        if (tokens[tokens.length - 1] !== t) {
            tokens.push(t)
        }
    }
    const statics = (a: string) => a !== 'idle' && a !== 'walk' && a !== 'run' && a !== 'dead' && !!a
    // ('monitor' is the message log's new-line sound, messageLog.ts — not the action's)
    audio.playSfxByName = (n: string) => {
        if (n !== 'monitor') {
            push('sfx:' + n)
        }
    }
    try {
        for (let i = 0; i < cases.length; i++) {
            const c = cases[i]
            const placed: Obj[] = []
            try {
                tokens = []
                dude.clearAnim()
                dude.position = { ...keepPos }
                dude.orientation = 2
                dude.inventory = []
                invenUnwield(dude, 'leftHand')
                invenUnwield(dude, 'rightHand')
                ;(dude as unknown as { activeHand: string }).activeHand = 'rightHand'
                if (c.weapon >= 0) {
                    const w = createObjectWithPID(c.weapon) as Obj
                    dude.inventory.push(w)
                    invenWield(dude, w, 'rightHand')
                }
                dude.setIdleArt?.()
                const probe = (obj: Obj) => {
                    const s = Object.create(Script.prototype) as Script
                    const any = s as unknown as Record<string, unknown>
                    any.scriptName = 'animcheck'
                    any.lvars = {}
                    any._didOverride = false
                    for (const proc of PROCS) {
                        any[proc] = () => push(`proc:${proc}@${statics(dude.anim ?? '') ? 'during' : 'after'}`)
                    }
                    obj._script = s
                }
                // a direction whose hexes up to the target are free and reachable
                let at: { x: number; y: number } | null = null
                for (let d = 0; d < 6 && !at; d++) {
                    let free = true
                    for (let k = 1; k < c.distance && free; k++) {
                        const h = hexInDirectionDistance(dude.position, d, k)
                        free = map.objectsAtPosition(h).every((o: Obj) => !o.blocks())
                    }
                    const p = hexInDirectionDistance(dude.position, d, c.distance)
                    if (free && (c.distance <= 1 || map.recalcPath(dude.position, p, false).length > 0)) {
                        at = p
                    }
                }
                if (!at) {
                    throw new Error(`no free line of ${c.distance} hexes`)
                }
                const target = createObjectWithPID(c.action === 'pickup' ? c.item : c.scenery) as Obj
                target.position = at
                map.addObject(target, dude.elevation)
                placed.push(target)
                probe(target)
                let held: Obj | null = null
                if (c.action === 'useOn') {
                    held = createObjectWithPID(c.item) as Obj
                    dude.inventory.push(held)
                    probe(held)
                }
                // run the action as the player does
                const hex = { ...at }
                const weaponCode = (dude.ceFid() >>> 12) & 0xf
                if (c.action === 'skill') {
                    uiState.uiMode = UIMode.useSkill
                    uiState.skillMode = Skills.Science
                    playerUse(target, { hex, run: false })
                } else if (c.action === 'useOn') {
                    beginUseItemOn(held!)
                    usePendingItemOn(target)
                } else if (c.action.startsWith('useObj')) {
                    const s = Object.create(Script.prototype) as Script
                    const any = s as unknown as Record<string, unknown>
                    any.scriptName = 'animcheck'
                    let self: Obj = dude
                    let targetObj: Obj = dude
                    if (c.action === 'useObjItemTarget') {
                        targetObj = createObjectWithPID(c.item) as Obj
                    } else if (c.action === 'useObjFromScenery') {
                        self = createObjectWithPID(c.scenery) as Obj
                        targetObj = self
                    }
                    any.self_obj = self
                    any.target_obj = targetObj
                    s.use_obj(target)
                } else {
                    // CE game_mouse.cc _gmouse_handle_event (ARROW): an item is picked up, scenery used
                    uiPrimaryAction(target)
                }
                // follow it: the animation tokens, the abort point
                let aborted = false
                let walked = 0
                let lastPos = `${dude.position.x},${dude.position.y}`
                let idleFor = 0 // polls in a row standing (the end: 300 ms of it, after the start)
                for (let t = 0; t < 600; t++) {
                    const a = dude.anim ?? 'idle'
                    push(a === 'reverse' ? 'anim:reverse' : statics(a) ? 'anim:' + a : a)
                    const pos = `${dude.position.x},${dude.position.y}`
                    if (pos !== lastPos) {
                        walked++
                        lastPos = pos
                    }
                    if (!aborted && c.abort === 'walk' && (a === 'walk' || a === 'run') && walked >= 1) {
                        dude.clearAnim()
                        aborted = true
                        push('abort')
                    } else if (!aborted && c.abort === 'anim' && statics(a) && dude.frame >= 1) {
                        dude.clearAnim()
                        aborted = true
                        push('abort')
                    }
                    idleFor = (dude.anim ?? 'idle') === 'idle' && !dude.inAnim() ? idleFor + 1 : 0
                    if (t > 20 && idleFor >= 12) {
                        break
                    }
                    await sleep(25)
                }
                out.push({
                    case: i,
                    tokens: tokens.slice(),
                    aborted,
                    weaponCode,
                    pickedUp: c.action === 'pickup' ? !map.getObjects(dude.elevation).includes(target) : undefined,
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e), tokens: tokens.slice() })
            } finally {
                uiState.uiMode = UIMode.none
                for (const o of placed) {
                    if (map.getObjects(dude.elevation).includes(o)) {
                        map.removeObject(o)
                    }
                }
            }
        }
    } finally {
        audio.playSfxByName = keepSfx
        dude.clearAnim()
        dude.position = keepPos
        dude.inventory = keepInv
        dude.leftHand = keepHands.left
        dude.rightHand = keepHands.right
    }
    return out
}
