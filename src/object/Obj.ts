/*
Copyright 2014 darkf

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
*/

// Obj base class + top-of-file helpers + SerializedObj interface.
// Split out of object.ts per wiki/ts-split-refactor.md §2.

import { frameDue, gameNow } from '../frameClock.js'
import * as GameTime from '../gametime.js'
import { playOpenSfx, SCENERY_SOUND_EFFECT } from '../sfxNames.js'
import { ammoFromRounds, ammoGetCapacity, ammoGetQuantity, ammoMergeInto, initWeaponAmmo } from '../weaponAmmo.js'
import type { Proto } from '../protoTypes.js'
import { skillMaxValue } from '../skills.js'

// Object kinds as getPROTypeName() names them (plus map-object kinds that carry no proto).
export type ObjType = 'item' | 'critter' | 'scenery' | 'wall' | 'tile' | 'misc' | 'spatial'
import { getLstId, lookupScriptName } from '../data.js'
import * as Events from '../events.js'
import { hexDistance, hexIsInFrontOf, Point } from '../geometry.js'
import { explosionRingCritters } from '../combat/explosion.js'
import { Combat } from '../combat/Combat.js'
import { world } from '../state/world.js'
import { assets } from '../state/assets.js'
import * as Lightmap from '../lightmap.js'
import { dbg, dbgWarn } from '../logger.js'
import { getPROSubTypeName, getPROTypeName, loadPRO, lookupArt, makePID } from '../pro.js'
import * as Scripting from '../scripting.js'

import { uiPort } from '../uiPort.js'
import { uiDrawWeapon } from '../hudRefresh.js'
import { uiLog } from '../messageLog.js'
import { getMessage, getRandomInt, RollResult } from '../util.js'
import { skillRoll } from '../skillUse.js'
import { uiGetTimer } from '../uiBarter/swap.js'
import { Config } from '../config.js'
import type { Critter } from './Critter.js'
import { sfallIniGetString } from '../sfallIni.js'
import type { objUseMethods } from './objUse.js'

// Module state the Obj methods share (an object, so the methods kept in object/objUse.ts can
// assign it too; wiki/code_quality.md Q16).
export const objState = {
    // CE actions.cc _action_in_explode: an animated explosion is on screen (a stale flag — a
    // map change cut the animation short — runs out after 5 s)
    explosionStarted: -1,
}

// Late-bound factory hooks — set by factories.ts at module-init time.
// Direct static import would create a cycle: Obj.ts → factories.ts → items.ts
// → (extends Obj at module init) → TDZ on Obj. See wiki/ts-split-refactor.md
// §2 "Circular-dependency risks" — factories.ts is required to depend on
// Obj.ts and items.ts requires Obj.ts at module init, so the edge that has
// to be lazy is Obj.ts → factories.ts.
let _createObjectWithPID: ((pid: number, sid?: number) => Obj) | null = null
let _objFromMapObject: ((mobj: any, deserializing?: boolean) => Obj) | null = null
let _deserializeObj: ((mobj: SerializedObj) => Obj) | null = null
export function _registerObjectFactories(fns: {
    createObjectWithPID: typeof _createObjectWithPID
    objFromMapObject: typeof _objFromMapObject
    deserializeObj: typeof _deserializeObj
}): void {
    _createObjectWithPID = fns.createObjectWithPID
    _objFromMapObject = fns.objFromMapObject
    _deserializeObj = fns.deserializeObj
}
export const createObjectWithPID = (pid: number, sid?: number): Obj => _createObjectWithPID!(pid, sid)
const objFromMapObject = (mobj: any, deserializing?: boolean): Obj => _objFromMapObject!(mobj, deserializing)
const deserializeObj = (mobj: SerializedObj): Obj => _deserializeObj!(mobj)

// Collection of functions for working with game objects

let _lastObjectUID = 0

export function objectIsWeapon(obj: any): boolean {
    if (obj === undefined || obj === null) {
        return false
    }
    //return obj.type === "item" && obj.pro.extra.subType === 3 // weapon subtype
    return obj.weapon !== undefined
}

// A new object made by splitting a stack gets its own uid (cloneItem keeps it: barter's
// working copies are matched to their originals by it). Saved timers are keyed by uid.
export function giveNewUid(obj: Obj): Obj {
    obj.uid = _lastObjectUID++
    return obj
}

export function cloneItem(item: Obj): Obj {
    const clone = Object.create(Object.getPrototypeOf(item))
    Object.assign(clone, item)
    if (item.inventory) {
        clone.inventory = item.inventory.map(cloneItem)
    }
    return clone
}

export function objectGetDamageType(obj: any): string {
    // TODO: any (where does dmgType go? WeaponObj?)
    if (obj.dmgType !== undefined) {
        return obj.dmgType
    }
    throw new Error('no damage type for obj: ' + obj)
}

// CE item.cc explosiveActivate / _queue_do_explosion_: dynamite (51 → armed 206) and
// plastic explosives (85 → 209); damage 30-50 / 40-80, +10 each with the player's
// Demolition Expert.
const EXPLOSIVES: { [pid: number]: { active: number; min: number; max: number } } = {
    51: { active: 206, min: 30, max: 50 },
    85: { active: 209, min: 40, max: 80 },
}

/** CE item.cc explosiveGetDamage: the damage range of an explosive, or null — with
 *  sfall's ddraw.ini [Misc] Dynamite_DmgMin / _DmgMax and PlasticExplosive_DmgMin / _DmgMax
 *  (explosionsReset: max clamped to 0..9999, min to 0..max). `plainOnly` (sfall
 *  explosions_metarule 6) answers for the unarmed pids only, as CE; the timed explosion
 *  asks with the armed pid (CE's call there matches nothing and reads uninitialised
 *  values — DH2 uses the explosive's range). */
export function explosiveGetDamage(pid: number, plainOnly = false): { min: number; max: number } | null {
    const ini = (key: string) => {
        const v = parseInt(sfallIniGetString('ddraw.ini|Misc|' + key) ?? '', 10)
        return isNaN(v) ? null : v
    }
    for (const [p, d] of Object.entries(EXPLOSIVES)) {
        if (Number(p) !== pid && (plainOnly || d.active !== pid)) {
            continue
        }
        const name = Number(p) === 51 ? 'Dynamite' : 'PlasticExplosive'
        const max = Math.max(0, Math.min(9999, ini(name + '_DmgMax') ?? d.max))
        const min = Math.max(0, Math.min(max, ini(name + '_DmgMin') ?? d.min))
        return { min, max }
    }
    return null
}

// CE proto_instance.cc _obj_use_explosive — set the timer (10-180 s), then a Traps
// roll (none with Demolition Expert): success arms it for 10 × seconds ticks, a
// failure goes off early (half the time), a critical failure at once — both with
// "Due to your inept handling..." (misc.msg 4000). It returns 2 whatever happened (a ticking
// one, Cancel), and the callers then move it:
// - from the inventory window (CE inventory.cc GAME_MOUSE_ACTION_MENU_ITEM_USE): one comes off
//   the list (itemRemove: one of a stack splits off) and is added back after (itemAdd: an
//   identical stack, else the end of the list — an armed one is never identical); one in a hand
//   (itemSlot) stays there — to drop by hand, plant on someone or put in a container;
// - from the hand on the interface bar (CE _obj_use_item rc 2): out of the hand after the use
//   (itemRemove + itemReplace: the hand takes an identical one — only after a Cancel, an armed
//   one has another pid), put down at the user's feet (_obj_connect), then
//   _protinstTestDroppedExplosive.
export async function useExplosive(obj: Obj, source: Critter, fromInventory = false): Promise<void> {
    if (!source.isPlayer) {
        return
    }
    const inHand = source.leftHand === obj || source.rightHand === obj
    // the one used: off a stack first (the rest stays where it is)
    let one = obj
    if ((obj.amount ?? 1) > 1) {
        // CE item.cc itemRemove: a part of a stack leaves as a separate object (_obj_copy), with an id
        // of its own — the armed one's queued explosion is saved under its uid
        obj.amount -= 1
        one = giveNewUid(cloneItem(obj))
        one.amount = 1
    } else if (fromInventory && !inHand) {
        const i = source.inventory.indexOf(obj)
        if (i !== -1) {
            source.inventory.splice(i, 1)
        }
    }
    const detonate = await armExplosive(one, source)
    if (fromInventory) {
        if (!inHand) {
            // itemAdd: an identical stack (an unarmed one after a Cancel), else the end of the list
            const stack = source.inventory.find((s) => s !== one && s.approxEq(one))
            if (stack) {
                stack.amount += 1
            } else {
                source.inventory.push(one)
            }
        }
    } else {
        // the bar: out of the hand (itemReplace refills it from an identical one), at the feet
        if (one === obj) {
            takeOneFromOwner(obj, source)
        }
        const gMap = world.gMap
        if (gMap) {
            gMap.addObject(one)
            one.position = { x: source.position.x, y: source.position.y }
            if (EXPLOSIVES_ARMED.includes(one.pid)) {
                testDroppedExplosive(source)
            }
        }
    }
    // the inventory window (open while the timer was set) redraws on statsChanged — it drew
    // itself before the timer dialog closed
    Events.emit('statsChanged')
    detonate?.()
}

const EXPLOSIVES_ARMED = [206, 209] // CE explosiveIsActiveExplosive

// The _obj_use_explosive part: the timer, the roll, the queued explosion. Returns the delay-0
// failure's explosion, for the caller to run once the explosive is where it goes (CE queues it at
// 0 ticks: it goes off on the next queue pass).
async function armExplosive(obj: Obj, source: Critter): Promise<(() => void) | null> {
    const desc = EXPLOSIVES[obj.pid]
    if (
        !desc ||
        Scripting.timeEventList.some(
            (e) => e.obj === obj && (e.userdata === 'explosion' || e.userdata === 'explosionFailure'),
        )
    ) {
        // an armed explosive (206 / 209), OBJECT_QUEUED: "The timer is already ticking!"
        uiLog(getMessage('proto', 590) ?? 'The timer is already ticking!')
        return null
    }
    const seconds = await uiGetTimer(obj)
    if (seconds === -1) {
        return null
    }
    uiLog(getMessage('proto', 589) ?? 'You set the timer.')
    // explosiveActivate: the armed proto
    switchItemProto(obj, desc.active)

    let delay = 10 * seconds
    const roll = source.hasPerk('Demolition Expert') ? RollResult.Success : skillRoll(source, 'Traps', 0)
    let failure = false
    if (roll === RollResult.CriticalFailure) {
        delay = 0
        failure = true
    } else if (roll === RollResult.Failure) {
        delay = Math.trunc(delay / 2)
        failure = true
    }
    dbg('object', `[Object] explosive armed: ${seconds}s, Traps ${RollResult[roll]}, fires in ${delay} ticks`)
    if (delay === 0) {
        const dmg = explosiveGetDamage(obj.pid) ?? desc
        return () => explosiveDetonate(obj, dmg.min, dmg.max, failure)
    }
    scheduleExplosion(obj, delay, failure)
    return null
}

// CE queue.cc EVENT_TYPE_EXPLOSION / EXPLOSION_FAILURE on an armed explosive (also queueLoad:
// the event keeps only its owner, the damage comes from the pid, explosiveGetDamage)
export function scheduleExplosion(obj: Obj, ticks: number, failure: boolean): void {
    const dmg = explosiveGetDamage(obj.pid)
    if (!dmg) {
        return
    }
    // CE queue.cc _queue_explode_exit: leaving the map sets it off at once, unanimated
    Scripting.timeEventList.push({
        obj,
        ticks,
        userdata: failure ? 'explosionFailure' : 'explosion',
        fn: () => explosiveDetonate(obj, dmg.min, dmg.max, failure),
        leaveMap: () => {
            explosiveDetonate(obj, dmg.min, dmg.max, false, false)
            return true
        },
    })
}

// CE item.cc itemRemove(owner, item, 1) + itemReplace: a single item comes off the stack
// (or out of the hand, which then takes an identical item from the inventory). Returns it.
function takeOneFromOwner(obj: Obj, owner: Critter): Obj {
    const a = owner as any
    if ((obj.amount ?? 1) > 1) {
        obj.amount -= 1
        const one = giveNewUid(cloneItem(obj)) // CE itemRemove: a separate object (_obj_copy)
        one.amount = 1
        return one
    }
    const idx = owner.inventory.indexOf(obj)
    if (idx !== -1) {
        owner.inventory.splice(idx, 1)
    }
    for (const hand of ['leftHand', 'rightHand'] as const) {
        if (a[hand] === obj) {
            refillHand(owner, hand, obj)
        }
    }
    return obj
}

// CE item.cc itemReplace: the hand whose item was used up takes an identical one (same pid, no
// script) from the inventory or a carried bag; else it is empty (an NPC's: its fist).
export function refillHand(owner: Critter, hand: 'leftHand' | 'rightHand', used: Obj): void {
    const a = owner as any
    const find = (list: Obj[]): { list: Obj[]; item: Obj } | null => {
        for (const it of list) {
            if (it.pid === used.pid && !it._script) {
                return { list, item: it }
            }
            if (it.subtype === 'container' && it.inventory?.length) {
                const inner = find(it.inventory)
                if (inner) {
                    return inner
                }
            }
        }
        return null
    }
    const same = find(owner.inventory)
    if (!same) {
        a[hand] = owner.isPlayer ? null : (owner.constructor as any).makeFist?.()
    } else if ((same.item.amount ?? 1) > 1) {
        same.item.amount -= 1
        a[hand] = Object.assign(cloneItem(same.item), { amount: 1 })
    } else {
        same.list.splice(same.list.indexOf(same.item), 1)
        a[hand] = same.item
    }
    if (owner.isPlayer) {
        uiDrawWeapon()
    }
}

// CE proto_instance.cc _protinstTestDroppedExplosive: the critters in the would-be blast
// around the dude that aren't on his team and pass a PE roll suspect him; the first one
// starts a fight out of combat.
export function testDroppedExplosive(dude: Critter): void {
    if (!dude.isPlayer) {
        return
    }
    const elevation = world.gMap?.currentElevation ?? 0
    let watcher: Critter | null = null
    for (const c of explosionRingCritters(dude.position, elevation, dude, false)) {
        if (c === dude || c.dead || c.teamNum === dude.teamNum) {
            continue
        }
        if (getRandomInt(1, 10) > c.getStat('PER')) {
            continue
        } // statRoll(STAT_PERCEPTION) < success
        c.whoHitMe = dude
        watcher ??= c
    }
    if (watcher && !world.inCombat) {
        const attacker = watcher
        setTimeout(() => {
            if (world.inCombat || attacker.dead) {
                return
            }
            Combat.start(undefined, {
                attacker,
                defender: dude,
                actionPointsBonus: 0,
                accuracyBonus: 0,
                damageBonus: 0,
                minDamage: 0,
                maxDamage: 99999,
                overrideAttackResults: false,
                attackerResults: 0,
                targetResults: 0,
            })
        }, 0)
    }
}

// The item becomes another proto in place (CE: item->pid = …) — art, inventory art, name.
export function switchItemProto(obj: Obj, pid: number): void {
    const pro = loadPRO(pid, pid & 0xffff)
    if (!pro) {
        return
    }
    obj.pid = pid
    obj.pro = pro
    obj.art = lookupArt(makePID(pro.frmType, pro.frmPID))
    const invPID = (pro.extra?.invFRM ?? -1) & 0xffff
    const invName = invPID !== 0xffff ? getLstId('art/inven/inven', invPID) : null
    if (invName) {
        obj.invArt = 'art/inven/' + invName.split('.')[0]
    }
    obj.name = getMessage('pro_item', pro.textID) ?? obj.name
}

// CE item.cc booksInit (vanilla table): book PID → [proto.msg line, skill]
export const BOOKS: { [pid: number]: [number, string] } = {
    73: [802, 'Science'], // PROTO_ID_BIG_BOOK_OF_SCIENCE
    76: [803, 'Repair'], // PROTO_ID_DEANS_ELECTRONICS
    80: [804, 'First Aid'], // PROTO_ID_FIRST_AID_BOOK
    102: [805, 'Small Guns'], // PROTO_ID_GUNS_AND_BULLETS
    86: [806, 'Outdoorsman'], // PROTO_ID_SCOUT_HANDBOOK
}

// CE proto_instance.cc _obj_use_book: not in combat (proto.msg 902); the dude's skill
// rises by (100 − skill) / 10 points (×1.5 with Comprehension) — none past 100, "You
// learn nothing new." (801) — and reading takes (11 − INT) hours; "You read the book."
// (800) and the book's line. The book is used up (return 1).
export function useBook(book: Obj): void {
    const [messageId0, skill] = BOOKS[book.pid]
    if (world.inCombat) {
        uiLog(getMessage('proto', 902) ?? 'You cannot do that in combat.')
        return
    }
    const dude = world.player as Critter
    let messageId = messageId0
    let increase = Math.trunc((100 - dude.getSkill(skill)) / 10)
    if (increase <= 0) {
        messageId = 801
    } else {
        if (dude.hasPerk('Comprehension')) {
            increase = Math.trunc((150 * increase) / 100)
        }
        for (let i = 0; i < increase; i++) {
            if (dude.getSkill(skill) >= skillMaxValue()) {
                break
            } // skillAddForce: −3 at the cap
            dude.skills.baseSkills[skill] = dude.skills.getBase(skill) + 1
        }
    }
    GameTime.advanceSeconds(3600 * (11 - dude.getStat('INT')))
    world.gMap?.updateMap() // scriptsExecMapUpdateProc
    uiLog(getMessage('proto', 800) ?? 'You read the book.')
    const line = getMessage('proto', messageId)
    if (line) {
        uiLog(line)
    }
    // _obj_use_item: rc 1 — the book is gone
    const i = dude.inventory.indexOf(book)
    if (i !== -1) {
        if ((book.amount ?? 1) > 1) {
            book.amount -= 1
        } else {
            dude.inventory.splice(i, 1)
        }
    }
}

export const PROTO_ID_FLARE = 79
export const PROTO_ID_LIT_FLARE = 205
// CE proto_types.h: the misc items _obj_use_misc_item uses up
export const MISC_USE_CONSUMED: ReadonlySet<number> = new Set([431, 444, 331, 499, 523, 516])

// The critter carrying `item` (in a hand or the inventory), if any.
export function itemOwner(item: Obj): Critter | null {
    const gMap = world.gMap
    const player = world.player as Critter | null
    const has = (c: any) => c && (c.inventory?.includes(item) || c.leftHand === item || c.rightHand === item)
    if (has(player)) {
        return player
    }
    return (gMap?.getObjects().find((o) => o.type === 'critter' && has(o)) as Critter | undefined) ?? null
}

// CE inventory.cc _invenWieldFunc (PROTO_ID_LIT_FLARE): a lit flare in a hand lights its
// holder with the larger of the two lights; without it the holder's own light comes
// back (the dude 4 hexes at full intensity — objectsInit — an NPC its proto's).
export function updateHandFlareLight(c: Critter): void {
    const a = c
    let radius = c.isPlayer ? 4 : (c.pro?.lightDistance ?? 0)
    let intensity = c.isPlayer ? 65536 : (c.pro?.lightIntensity ?? 0)
    // CE inventory.cc _inven_update_lighting: the dude's light is max(4, the hand item's
    // lightDistance) at 0x10000 — any light-giving item, the lit flare among them
    for (const h of [a.leftHand, a.rightHand]) {
        if (!h || h.pid === undefined) {
            continue
        }
        const r = h.pid === PROTO_ID_LIT_FLARE ? (h.lightRadius ?? 8) : (h.lightRadius ?? h.pro?.lightDistance ?? 0)
        if (!(r > 0)) {
            continue
        }
        radius = Math.max(radius, r)
        if (!c.isPlayer) {
            intensity = Math.max(intensity, h.lightIntensity ?? 65536)
        }
    }
    c.lightRadius = radius
    c.lightIntensity = intensity
}

// CE proto_instance.cc _obj_use_flare: "You light the flare." (proto.msg 587 — CE prints
// 588 in both branches, the text says 587 is meant), the flare becomes the lit flare
// with an 8-hex full light, and burns out (is destroyed) after 72000 ticks; "The flare
// is already lit." (588) while it burns.
export function useFlare(obj: Obj, source: Critter): boolean {
    if (obj.pid !== PROTO_ID_FLARE) {
        return false
    }
    if (Scripting.timeEventList.some((e) => e.obj === obj && e.userdata === 'flare')) {
        if (source.isPlayer) {
            uiLog(getMessage('proto', 588) ?? 'The flare is already lit.')
        }
        return true
    }
    if (source.isPlayer) {
        uiLog(getMessage('proto', 587) ?? 'You light the flare.')
    }
    switchItemProto(obj, PROTO_ID_LIT_FLARE)
    obj.lightRadius = 8
    obj.lightIntensity = 65536
    scheduleFlareBurnOut(obj, 72000)
    const owner = itemOwner(obj)
    if (owner) {
        updateHandFlareLight(owner)
    } else if (Config.engine.doFloorLighting) {
        Lightmap.rebuildLight()
    }
    return true
}

// CE queue.cc EVENT_TYPE_FLARE (flareEventProcess) on a lit flare (also queueLoad)
export function scheduleFlareBurnOut(obj: Obj, ticks: number): void {
    const burnOut = () => {
        const owner = itemOwner(obj)
        if (owner) {
            const a = owner
            if (a.leftHand === obj) {
                a.leftHand = owner.isPlayer ? undefined : (owner.constructor as any).makeFist?.()
            }
            if (a.rightHand === obj) {
                a.rightHand = owner.isPlayer ? undefined : (owner.constructor as any).makeFist?.()
            }
            const i = owner.inventory.indexOf(obj)
            if (i !== -1) {
                owner.inventory.splice(i, 1)
            }
            updateHandFlareLight(owner)
            if (owner.isPlayer) {
                uiDrawWeapon()
            }
        } else {
            world.gMap?.destroyObject(obj)
            if (Config.engine.doFloorLighting) {
                Lightmap.rebuildLight()
            }
        }
    }
    // its clear proc is flareEventProcess too — leaving the map burns it out
    Scripting.timeEventList.push({
        obj,
        ticks,
        userdata: 'flare',
        fn: burnOut,
        leaveMap: () => {
            burnOut()
            return true
        },
    })
}
export function explosionRunning(): boolean {
    return objState.explosionStarted >= 0 && gameNow() - objState.explosionStarted < 5000
}

// CE queue.cc explosionEventProcess / explosionFailureEventProcess → _queue_do_explosion_:
// at the owner's tile when carried.
function explosiveDetonate(obj: Obj, min: number, max: number, failure: boolean, animate = true): void {
    const gMap = world.gMap
    if (!gMap) {
        return
    }
    if (failure) {
        uiLog(getMessage('misc', 4000) ?? 'Due to your inept handling, the explosive detonates prematurely.')
    }
    const player = world.player
    if (player?.hasPerk('Demolition Expert')) {
        min += 10
        max += 10
    }
    // CE objectGetOwner: carried in the inventory or in a hand — it goes off at the owner's tile
    const owner = itemOwner(obj)
    if (owner) {
        const idx = owner.inventory.indexOf(obj)
        if (idx !== -1) {
            owner.inventory.splice(idx, 1)
        }
        for (const hand of ['leftHand', 'rightHand'] as const) {
            if (owner[hand] === obj) {
                owner[hand] = undefined
                if (owner.isPlayer) {
                    uiDrawWeapon()
                }
            }
        }
        obj.position = { ...owner.position }
        gMap.addObject(obj)
    }
    // _queue_do_explosion_: another explosion still running (−2) re-queues it 50 ticks on,
    // as a plain explosion (no second "inept handling" line); else the explosive is gone
    // (_obj_destroy) — the blast's animation and damage run without it
    if (!obj.explode(player ?? null, min, max, 3, animate)) {
        scheduleExplosion(obj, 50, false)
    } else {
        gMap.destroyObject(obj)
    }
}

// Set the object (door/container) open/closed; returns true if possible, false if not (e.g. locked).
// `ignoreLock`: the dude's / a critter's use of a door, where CE leaves the lock to the door's
// script (_obj_use_door plays the locked sound and opens it when the script doesn't override).
export function setObjectOpen(obj: Obj, open: boolean, loot = true, signalEvent = true, ignoreLock = false): boolean {
    if (!obj.isDoor && !obj.isContainer) {
        return false
    }

    // Open/closable doors/containers
    // TODO: Door/Container subclasses
    if (obj.locked && !ignoreLock) {
        // CE ref: proto_instance.cc:1712 _obj_use_door — SLDOORS<id> for locked doors;
        //         proto_instance.cc:1804 — ILCNTNR<id> + msg 487 for locked containers
        playOpenSfx(obj, SCENERY_SOUND_EFFECT.locked)
        if (obj.isContainer) {
            uiLog('It is locked.')
        }
        return false
    }

    obj.open = open
    setDoorPassable(obj, open)
    // CE ref: proto_instance.cc:1764/1773 (doors) and :1842/1846 (containers) —
    // sfxBuildOpenName(obj, OPEN / CLOSED): S{O,C}DOORS<id> / I{O,C}CNTNR<id>.
    playOpenSfx(obj, open ? SCENERY_SOUND_EFFECT.open : SCENERY_SOUND_EFFECT.closed)

    if (signalEvent) {
        Events.emit('objSetOpen', { obj, open })
        Events.emit(open ? 'objOpen' : 'objClose', { obj })
    }

    // Animate open/closed
    obj.singleAnimation(!open, function () {
        obj.anim = null
        if (loot && obj.isContainer && open) {
            // loot a container
            uiPort.uiLoot(obj)
        }
    })

    return true
}

// CE item.cc itemAdd on an inventory list (a critter's, a bag's, a trade table's): joins a stack of the
// same item; an ammo stack combines its top boxes (ammoMergeInto). Ammo `amount` counts boxes, as CE's
// quantity does. Without one, a copy of `count` goes to the end of the list.
export function listAddItem(list: Obj[], item: Obj, count = 1): void {
    for (const stack of list) {
        if (!stack.approxEq(item)) {
            continue
        }
        if (item.subtype === 'ammo') {
            ammoMergeInto(stack, count, ammoGetQuantity(item))
        } else {
            stack.amount += count
        }
        return
    }
    list.push(item.clone().setAmount(count))
}

// CE item.cc itemRemove(owner, item, 1) for an item the owner keeps: one of a stack splits off (the
// stack stays where it is, an ammo stack's next box full), a single item leaves the list. Returns the
// item taken; listStackItem puts it back (inventory.cc _drop_ammo_into_weapon,
// GAME_MOUSE_ACTION_MENU_ITEM_UNLOAD).
export function listTakeOne(list: Obj[], item: Obj): Obj {
    const i = list.indexOf(item)
    if (i === -1) {
        return item
    }
    if ((item.amount ?? 1) > 1) {
        const one = item.clone().setAmount(1)
        item.amount -= 1
        if (item.subtype === 'ammo') {
            item.ammoQuantity = ammoGetCapacity(item)
        }
        return one
    }
    list.splice(i, 1)
    return item
}

// CE item.cc itemAdd for an object the owner already has (a weapon or armor coming back from a hand
// or the body, inventory.cc _inven_pickup / _switch_hand; an unloaded weapon): it joins a stack of the
// same item, the object itself goes to the end when there is none
export function listStackItem(list: Obj[], item: Obj): void {
    const stack = list.find((s) => s !== item && s.approxEq(item))
    if (!stack) {
        if (!list.includes(item)) {
            list.push(item)
        }
        return
    }
    const i = list.indexOf(item)
    if (i !== -1) {
        list.splice(i, 1)
    }
    if (item.subtype === 'ammo') {
        ammoMergeInto(stack, item.amount, ammoGetQuantity(item))
    } else {
        stack.amount += item.amount
    }
}

// CE object.cc objectGetOwner: the top of the owner chain — the critter carrying `obj`, in its
// inventory, in a hand or in a bag (bags in bags included). DH2 keeps no owner pointer, so the
// dude's and the party's inventories are searched (bags are opened in their inventories only).
export function carriedBy(obj: Obj): Critter | null {
    const holds = (list: (Obj | undefined)[]): boolean =>
        list.some((o) => !!o && (o === obj || (o.subtype === 'container' && holds(o.inventory))))
    const critters = world.gParty?.getPartyMembersAndPlayer() ?? (world.player ? [world.player] : [])
    for (const c of critters) {
        const hands = c as unknown as { leftHand?: Obj; rightHand?: Obj }
        if (holds([...c.inventory, hands.leftHand, hands.rightHand])) {
            return c
        }
    }
    return null
}

// CE item.cc itemIsHidden: the proto's ITEM_HIDDEN (extendedFlags 0x08000000 — the high
// byte tools/proto.py keeps as itemFlags), set on natural weapons (claws, spore spikes,
// robot and turret guns). Not the object flag OBJECT_HIDDEN.
export function itemIsHidden(item: Obj | null | undefined): boolean {
    return !!item && ((item.pro?.extra?.itemFlags ?? 0) & 0x08) !== 0
}

// CE proto_instance.cc _check_door_state: an open door (CE _obj_is_portal) gets
// OBJECT_OPEN_DOOR (shoot-through, light-through, no-block), a closed one loses it, and
// the light is rebuilt — every blocking, line-of-fire and light query reads these flags.
const OBJECT_OPEN_DOOR = 0xa0000010
export function setDoorPassable(obj: Obj, open: boolean): void {
    if (!obj.isDoor) {
        return
    }
    const flags = (obj.flags ?? 0) >>> 0
    obj.flags = (open ? flags | OBJECT_OPEN_DOOR : flags & ~OBJECT_OPEN_DOOR) >>> 0
    if (Config.engine.doFloorLighting) {
        Lightmap.rebuildLight()
    }
}

// Toggle the object (door/container) open/closed; returns true if possible, false if not (e.g. locked)
export function toggleObjectOpen(obj: Obj, loot = true, signalEvent = true): boolean {
    return setObjectOpen(obj, !obj.open, loot, signalEvent)
}

function objectFindIndex(obj: Obj): number {
    return world.gMap!.getObjects().findIndex((object) => object === obj)
}

// CE ref: proto_instance.cc:2171 objectUnjamAll — clears jammed flag on all map objects, every
// elevation (objectFindFirst walks the whole object list; DH2 did the current one only, AG40).
// Called by the midnight queue event (GTC5) and on a revisit after a day (mapLoadSaved).
export function objectUnjamAll(): void {
    if (!world.gMap?.objects) {
        return
    }
    for (const obj of world.gMap.objects.flat()) {
        if (obj.jammed) {
            obj.jammed = false
        }
    }
}

// CE object.cc OBJECT_FLAT: drawn before the other objects on its tile
const OBJECT_FLAT = 0x08

function tileOf(o: Obj): number {
    return o.position.y * 200 + o.position.x
}

/** Draw order, Config.engine.objectSort ([dh2] object_sort). < 0: `a` is drawn first. */
function objectZCompare(a: Obj, b: Obj): number {
    if (Config.engine.objectSort === 'dh2') {
        return objectZCompareDH2(a, b)
    }
    // CE object.cc _obj_render_pre_roof walks the view's hexes in _orderTable order, which
    // _obj_order_table_init sorts by tile offset (_obj_order_comp_func_even/odd): ascending
    // tile number. On one tile _obj_insert keeps flat objects first, the rest in insertion
    // order (equal here, so the stable sort / insertion after equals keeps it).
    const d = tileOf(a) - tileOf(b)
    if (d !== 0) {
        return d
    }
    const flatA = ((a.flags ?? 0) & OBJECT_FLAT) !== 0
    const flatB = ((b.flags ?? 0) & OBJECT_FLAT) !== 0
    if (flatA !== flatB) {
        return flatA ? -1 : 1
    }
    if (Config.engine.objectSort === 'ce-dh2') {
        // DH2 tie-break: a wall before whatever else stands on its tile
        if (a.type === 'wall' && b.type !== 'wall') {
            return -1
        }
        if (b.type === 'wall' && a.type !== 'wall') {
            return 1
        }
    }
    return 0
}

// [dh2] object_sort=dh2: the previous DH2 order (screen-space pairwise test). Not a
// total order: objectZOrder's insertion depends on the array around it.
function objectZCompareDH2(a: Obj, b: Obj): number {
    // CE ref: tile.cc tileIsInFrontOf — screen-space hex test correct for all
    // 6 hex directions. Falls back to hex-y / hex-x ordering only when both
    // tiles project to identical screen coordinates (shared tile), with walls
    // sorted underneath so they render first.
    if (a.position.x === b.position.x && a.position.y === b.position.y) {
        if (a.type === 'wall' && b.type !== 'wall') {
            return -1
        }
        if (b.type === 'wall' && a.type !== 'wall') {
            return 1
        }
        return 0
    }
    const aInFront = hexIsInFrontOf(a.position, b.position)
    const bInFront = hexIsInFrontOf(b.position, a.position)
    if (aInFront && !bInFront) {
        return 1
    } // a renders later → drawn on top
    if (bInFront && !aInFront) {
        return -1
    }
    // Ambiguous (neither strictly in front) — fall back to a stable ordering.
    if (a.position.y !== b.position.y) {
        return a.position.y - b.position.y
    }
    return a.position.x - b.position.x
}

function objectZOrder(obj: Obj, index: number): void {
    const oldIdx = index !== undefined ? index : objectFindIndex(obj)
    if (oldIdx === -1) {
        dbgWarn('object', '[Object] objectZOrder: no such object')
        return
    }

    // TOOD: mutable/potentially unsafe usage of getObjects
    const objects = world.gMap!.getObjects()

    objects.splice(oldIdx, 1) // remove the object...

    let inserted = false
    for (let i = 0; i < objects.length; i++) {
        const zc = objectZCompare(obj, objects[i])
        // dh2: the old test exactly (only a strict "in front" -1 counts)
        if (Config.engine.objectSort === 'dh2' ? zc === -1 : zc < 0) {
            objects.splice(i, 0, obj) // insert at new index
            inserted = true
            break
        }
    }

    if (!inserted) {
        // couldn't find a spot, just add it in
        objects.push(obj)
    }
}

export function zsort(objects: Obj[]): void {
    objects.sort(objectZCompare)
}

/** Re-place `obj` in its elevation's draw order after its tile was set without move()
 *  (script move_to, override_map_start, the party placed on a map): CE objectSetLocation
 *  re-inserts the object by its tile. Left in its old slot, the walls between the old and
 *  the new tile drew over it (the player at an overridden map start, known_bugs CA65). */
export function zsortObject(obj: Obj): void {
    const levels: Obj[][] | null | undefined = world.gMap?.objects
    const level = levels?.find((l) => l?.includes(obj))
    if (!level) {
        return
    }
    if (Config.engine.objectSort === 'dh2') {
        if (level === world.gMap!.getObjects()) {
            objectZOrder(obj, level.indexOf(obj))
        }
        return
    }
    level.splice(level.indexOf(obj), 1)
    const at = level.findIndex((o) => objectZCompare(obj, o) < 0)
    level.splice(at === -1 ? level.length : at, 0, obj)
}

/** Put every elevation's objects in draw order after a map or save load: the arrays
 *  come from the map file or a save in whatever order they had, and objectZOrder's
 *  insertion assumes the rest is sorted (an object placed early drew walls over the
 *  player for good). Not for object_sort=dh2, whose test is not a total order. */
export function zsortMap(levels: Obj[][] | null): void {
    if (!levels || Config.engine.objectSort === 'dh2') {
        return
    }
    for (const level of levels) {
        if (level) {
            zsort(level)
        }
    }
}

// Spatial trigger lookup — shared by Obj.explode and Critter.move. CE scripts.cc
// scriptsExecSpatialProc: the spatial's own tile always; otherwise within its radius,
// and a radius of 0 means that tile only.
// CE scripts.cc scriptsExecSpatialProc(object, tile, elevation): the spatials of the moving
// object's elevation (a critter on another floor than the dude's triggers its own floor's)
export function hitSpatialTrigger(position: Point, elevation?: number): any {
    return (world.gMap!.getSpatials(elevation) ?? []).filter((spatial: any) => {
        const distance = hexDistance(position, spatial.position)
        if (distance === 0) {
            return true
        }
        const radius = spatial.range ?? 0
        return radius !== 0 && distance <= radius
    })
}

export interface SerializedObj {
    uid: number

    pid: number
    pidID: number
    type: string
    pro: any
    flags: number
    art: string
    frmPID: number
    orientation: number
    visible: boolean

    extra: any

    script: string
    _script: Scripting.SerializedScript | null | undefined

    name: string
    subtype: string
    invArt: string

    frame: number

    amount: number
    position: Point
    inventory: SerializedObj[]

    lightRadius: number
    lightIntensity: number

    miscOn?: boolean
    miscCharges?: number
    ammoQuantity?: number
    ammoTypePid?: number
    // door / container state (set only when true)
    open?: boolean
    locked?: boolean
    jammed?: boolean
}

// CE object.cc objectCreateWithFidPid: a new object takes only these proto flags — flat (0x08),
// no-block (0x10), multihex (0x800), one transparency (0x8000 none, else wall 0x10000, glass 0x20000,
// steam 0x40000, energy 0x80000, red 0x4000), light-thru (0x20000000), shoot-thru (0x80000000) —
// never hidden or the hand / worn bits: six ammo protos have flags 0xFFFFEFFF (known_bugs AG11).
export function protoObjectFlags(protoFlags: number | undefined): number {
    const f = (protoFlags ?? 0) >>> 0
    let flags = f & (0x08 | 0x10 | 0x800 | 0x20000000 | 0x80000000)
    // the first of the transparency bits, in CE's order
    const trans = [0x8000, 0x10000, 0x20000, 0x40000, 0x80000, 0x4000].find((bit) => (f & bit) !== 0)
    if (trans !== undefined) {
        flags |= trans
    }
    return flags | 0 // the int CE keeps (shoot-thru is the sign bit)
}

// the class + interface merge is intended: the interface carries the methods installed below
// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
export class Obj {
    uid = -1 // Unique ID given to all objects, to distinguish objects with the same PIDs

    pid!: number // PID (Prototype IDentifier)
    pidID!: number // ID (not type) part of the PID
    type: ObjType | null = null // getPROTypeName(): item/critter/scenery/wall/tile/misc
    pro: Proto | null = null // PRO object (shared per pid — see weaponAmmo.ts for per-object state)
    flags = 0 // Flags from PRO; may be overriden by map objects
    art!: string // TODO: Path // Art path
    frmPID: number | null = null // Art FID
    // Direction the object is facing: 0 (ROTATION_NE) until set, as CE object.cc objectAllocate memsets a
    // new Object (objectCreateWithFidPid, create_object_sid); null made the renderer set it on the first draw
    orientation: number | null = 0
    visible = true // Is the object visible?
    open = false // Is the object open? (Mainly for doors)
    locked = false // Is the object locked? (Mainly for doors)
    jammed = false // Is the lock jammed? (CE DOOR_FLAG_JAMMGED / OBJ_JAMMED)

    extra!: { [key: string]: any } // per-object map data (fomap.py item/scenery/misc extras)

    script!: string // Script name
    _script: Scripting.Script | null | undefined // Live script object

    // TOOD: unify these
    name!: string // = "<unnamed obj>"; // Only for some critters at the moment.
    subtype!: string // Some objects, like items and scenery, have subtypes
    invArt!: string // Art path used for in-inventory image

    anim: string | null = null // Current animation name ('idle', 'walk', 'attack', ...)
    animCallback: (() => void) | null = null // Callback when current animation is finished playing
    frame = 0 // Animation frame index
    lastFrameTime = 0 // Time since last animation frame played

    // Frame shift/offset
    // For static animations, this is just null (effectively just the frame offset as declared in the .FRM),
    // but for walk/run animations it is the sum of frame offsets between the last action frame
    // and the current frame.
    shift: Point | null = null

    // Carry-offset accumulated across FRM art transitions so that switching FRMs never causes a
    // visual jump. Mirrors CE's obj->x/y (object.cc) which is reset on objectSetLocation (tile
    // change during walk) and otherwise carries forward. Reset to {0,0} on walk end; updated at
    // every art switch via the exact zero-jump formula (see Critter.staticAnimation / clearAnim).
    artOffset: Point = { x: 0, y: 0 }
    // CE obj->x/y sub-tile offset while not walking (Config.engine.animOffsetModel 'ce');
    // see critterAnimation.ts ceOffsetAdd / ceStandOffset.
    ceOff: Point = { x: 0, y: 0 }

    // Outline color, if outlined
    outline: string | null = null

    amount = 1 // TODO: Where does this belong? Items and misc seem to have it, or is Money an Item?
    position: Point = { x: -1, y: -1 }
    elevation: number = 0 // CE ref: obj_types.h Object.elevation — which map level this object is on
    inventory: Obj[] = []

    // CE: an object has no light (0, 0) until objectSetLight gives it one
    lightRadius = 0
    lightIntensity = 0

    miscOn?: boolean // CE ref: item.cc miscItemIsOn() — true while trickle event is queued
    miscCharges?: number // CE ref: item.cc — remaining charge count (Stealth Boy / Geiger Counter)
    ammoQuantity?: number // CE obj->data.item.weapon.ammoQuantity — rounds loaded (weapons; see weaponAmmo.ts)
    ammoTypePid?: number // CE obj->data.item.weapon.ammoTypePid — loaded ammo type

    static fromPID(pid: number, sid?: number): Obj {
        return Obj.fromPID_(new Obj(), pid, sid)
    }

    static fromPID_<T extends Obj>(obj: T, pid: number, sid?: number): T {
        dbg('object', `[Object] fromPID: pid=${pid}, sid=${sid}`)
        const pidType = (pid >> 24) & 0xff
        const pidID = pid & 0xffff

        const pro: Proto = loadPRO(pid, pidID)!
        obj.type = getPROTypeName(pidType)
        obj.pid = pid
        obj.pro = pro
        obj.flags = protoObjectFlags(obj.pro.flags)
        // CE object.cc objectCreateWithFidPid → objectSetLight(proto lightDistance, lightIntensity):
        // an intensity above 0 lights (the distance capped at 8, 0 lighting the tile alone)
        if ((pro.lightIntensity ?? 0) > 0) {
            obj.lightRadius = Math.min(pro.lightDistance ?? 0, 8)
            obj.lightIntensity = pro.lightIntensity ?? 0
        }

        // TODO: Subclasses
        if (pidType === 0) {
            // item — PRO JSON uses camelCase 'subType' (from proto.py), not 'subtype'
            obj.subtype = getPROSubTypeName(pro.extra.subType ?? pro.extra.subtype)
            obj.name = getMessage('pro_item', pro.textID)!

            const invPID = pro.extra.invFRM & 0xffff
            dbg('object', `[Object] invPID: ${invPID}, pid=${pid}`)
            if (invPID !== 0xffff) {
                obj.invArt = 'art/inven/' + getLstId('art/inven/inven', invPID)!.split('.')[0]
            }
        }

        if (obj.pro !== undefined) {
            obj.art = lookupArt(makePID(obj.pro.frmType, obj.pro.frmPID))
        } else {
            obj.art = 'art/items/RESERVED'
        }

        initWeaponAmmo(obj)
        // CE proto.cc _proto_update_gen: a new ammo object holds a full box (ammo.quantity =
        // the proto's); left unset, the save wrote nothing and the load took the stack's box
        // count for rounds (known_bugs AG10)
        if (obj.subtype === 'ammo') {
            obj.ammoQuantity = ammoGetCapacity(obj)
        }
        // CE proto.cc _proto_update_gen: a new scenery object takes its proto's door flags,
        // stairs / ladder destinations and elevator; a new exit grid goes nowhere yet
        const ex = pro?.extra ?? {}
        if (pidType === 2) {
            const e: any = (obj.extra = obj.extra ?? {})
            switch (ex.subType) {
                case 0: {
                    // SCENERY_TYPE_DOOR: openFlags (proto.py reads it as walkthroughFlag)
                    const f = ex.walkthroughFlag ?? 0
                    e.openFlags = f
                    obj.locked = (f & 0x02000000) !== 0
                    obj.jammed = (f & 0x04000000) !== 0
                    break
                }
                case 1:
                    e.destination = ex.destination
                    e.destinationMap = ex.destinationMap
                    break // stairs
                case 2:
                    e.elevatorType = ex.elevatorType
                    e.elevatorLevel = ex.elevatorLevel
                    break // elevator
                case 3:
                case 4:
                    e.destinationMap = ex.destination
                    break // ladders: field_0 is the map
            }
        } else if (pidType === 5 && pid >= 0x5000010 && pid <= 0x5000017) {
            obj.extra = {
                ...(obj.extra ?? {}),
                exitMapID: -1,
                startingPosition: -1,
                startingElevation: 0,
                startingOrientation: 0,
            }
        }
        obj.init()
        obj.loadScript(sid)
        return obj
    }

    static fromMapObject(mobj: any, deserializing = false): Obj {
        return Obj.fromMapObject_(new Obj(), mobj, deserializing)
    }

    static fromMapObject_<T extends Obj>(obj: T, mobj: any, deserializing = false): T {
        // Load an Obj from a map object
        if (mobj.uid) {
            obj.uid = mobj.uid
            // keep new uids clear of restored ones (saved timers are keyed by uid, CE object ids)
            if (mobj.uid >= _lastObjectUID) {
                _lastObjectUID = mobj.uid + 1
            }
        }
        obj.pid = mobj.pid
        obj.pidID = mobj.pidID
        obj.frmPID = mobj.frmPID
        // (a record without one, a created object from a save before AG62: CE's 0, objectAllocate)
        obj.orientation = mobj.orientation ?? 0
        if (obj.type === null) {
            obj.type = mobj.type
        }
        obj.art = mobj.art
        obj.position = mobj.position
        obj.lightRadius = mobj.lightRadius
        obj.lightIntensity = mobj.lightIntensity
        obj.subtype = mobj.subtype
        obj.amount = mobj.amount
        obj.inventory = mobj.inventory
        obj.script = mobj.script
        obj.extra = mobj.extra
        obj.miscOn = mobj.miscOn
        obj.miscCharges = mobj.miscCharges
        if (deserializing) {
            // door / container state saved by serialize() (CE keeps it in data.flags /
            // door.openFlags and the frame, _obj_save_obj)
            obj.open = !!mobj.open
            obj.locked = !!mobj.locked
            obj.jammed = !!mobj.jammed
            if (obj.open && typeof mobj.frame === 'number') {
                obj.frame = mobj.frame
            }
        } else {
            // CE objectIsLocked / objectIsJammed: a door keeps its lock in door.openFlags,
            // anything else in data.flags (tools/fomap.py emits both from the .map)
            const lockFlags = (mobj.type === 'scenery' ? mobj.extra?.openFlags : mobj.dataFlags) ?? 0
            obj.locked = (lockFlags & 0x02000000) !== 0 // DOOR_FLAG_LOCKED / CONTAINER_FLAG_LOCKED
            obj.jammed = (lockFlags & 0x04000000) !== 0 // DOOR_FLAG_JAMMGED / OBJ_JAMMED
            // CE door.openFlags 0x01 (_check_door_state) / objectIsOpen (frame != 0): a door
            // the map leaves open, drawn on its saved frame; its flags already carry OBJECT_OPEN_DOOR
            if (mobj.type === 'scenery' && (lockFlags & 0x01) !== 0) {
                obj.open = true
                if (typeof mobj.frame === 'number') {
                    obj.frame = mobj.frame
                }
            }
        }

        obj.pro = mobj.pro || loadPRO(obj.pid, obj.pidID)
        if (!deserializing && typeof mobj.extra?.charges === 'number' && mobj.extra.charges >= 0) {
            // CE misc.charges from the .map: a money pile on the ground holds its amount
            // there (itemGetMoney; _obj_pickup takes at least 1), a charged item its charges.
            if (obj.pid === 41 && mobj.amount === undefined) {
                obj.amount = Math.max(1, mobj.extra.charges)
            } // PROTO_ID_MONEY
            else if (
                obj.pid !== 41 &&
                mobj.miscCharges === undefined &&
                mobj.extra.charges !== obj.pro?.extra?.charges
            ) {
                obj.miscCharges = mobj.extra.charges
            }
        }
        if (obj.subtype === 'ammo') {
            if (deserializing && mobj.ammoQuantity === undefined) {
                // saves from before the CE ammo model kept the rounds in `amount`
                ammoFromRounds(obj, obj.amount ?? 1)
            } else {
                // CE proto.cc objectDataRead: the map stores the top box's rounds
                obj.ammoQuantity = mobj.ammoQuantity ?? mobj.extra?.ammoCount
            }
        }
        if (obj.subtype === 'weapon') {
            if (deserializing && mobj.ammoQuantity === undefined && mobj.pro?.extra) {
                // Saves from before per-object ammo kept the loaded rounds/type in a
                // copy of the proto; take them from there and go back to the real proto.
                obj.ammoQuantity = mobj.pro.extra.rounds
                obj.ammoTypePid = mobj.pro.extra.ammoPID
                obj.pro = loadPRO(obj.pid, obj.pidID) ?? mobj.pro
            } else {
                obj.ammoQuantity = mobj.ammoQuantity
                obj.ammoTypePid = mobj.ammoTypePid
            }
            // CE proto.cc:585 objectDataRead — the map stores ammoQuantity/ammoTypePid.
            initWeaponAmmo(obj, mobj.extra?.ammoQuantity, mobj.extra?.ammoTypePid)
        }
        obj.flags = mobj.flags // NOTE: Tested with two objects in Mapper, map object flags seem to inherit PROs already and should thus use them
        // saves from before known_bugs AG11 hold created items with all their proto's flags: hidden,
        // both hands and worn at once, which no real object has — keep what CE would have given it
        if (deserializing && ((mobj.flags ?? 0) & 0x07000001) === 0x07000001) {
            obj.flags = protoObjectFlags(mobj.flags)
        }
        // CE object.cc _obj_adjust_light lights an object only with OBJECT_LIGHTING (0x20), which
        // objectSetLight sets for an intensity above 0; a map keeps the flag, so an unlit lamp of the
        // map gives no light until a script lights it. DH2 lights whatever has an intensity above
        // 0 (lightmap.ts): such a lamp starts with no light (known_bugs AG35).
        if (!deserializing && ((mobj.flags ?? 0) & 0x20) === 0) {
            obj.lightRadius = 0
            obj.lightIntensity = 0
        }
        // saves from before AG35 hold DH2's old 'no light' default (distance 0, intensity 655)
        if (deserializing && obj.lightRadius === 0 && obj.lightIntensity === 655) {
            obj.lightIntensity = 0
        }
        // CE: an object's visibility is its OBJECT_HIDDEN flag (0x01; objectHide / objectShow,
        // set_obj_visibility keeps `visible` in step). A load left every object visible, so the
        // ones scripts keep hidden came out — Lara's gang waiting for the attack on the Den church
        // walked in after a reload (known_bugs CA131).
        obj.visible = ((obj.flags ?? 0) & 0x01) === 0 && !(deserializing && mobj.visible === false)

        // etc? TODO: check this!

        obj.init()

        if (deserializing) {
            obj.inventory = mobj.inventory.map((obj: SerializedObj) => deserializeObj(obj))
            obj.script = mobj.script

            if (mobj._script) {
                obj._script = Scripting.deserializeScript(mobj._script)
            }
            // CE critterGetName: scrname.msg's name for the script, also for a map from a save
            // or the map cache (init() set the proto name: Rebecca in the Den read "Master Trader")
            if (obj.script) {
                obj.scriptAttached()
            }

            // TODO: Should we load the script if mobj._script does not exist?
        } else if (Config.engine.doLoadScripts) {
            obj.loadScript(-1, false)
            // CE critterGetName: a critter without a script still takes its name from scrname.msg by
            // its scriptIndex (fomap.py: nameScript)
            if (!obj.script && typeof mobj.nameScript === 'string') {
                obj.nameFromScript(mobj.nameScript)
            }
        }

        return obj
    }

    init() {
        if (this.uid === -1) {
            this.uid = _lastObjectUID++
        }

        if (this.inventory !== undefined) {
            // containers and critters
            this.inventory = this.inventory.map((obj) => objFromMapObject(obj))
        }
    }

    // `fromProto` false for an object a map lists: CE object.cc objectLoadAll attaches a script only
    // through the object's own sid, never the proto's (a new object gets the proto's,
    // proto_instance.cc _obj_new_sid)
    loadScript(sid = -1, fromProto = true): void {
        let scriptName = null

        if (sid >= 0) {
            scriptName = lookupScriptName(sid)
        } else if (this.script) {
            scriptName = this.script
        } else if (fromProto && this.pro?.extra) {
            // Resolve from proto. Scenery protos store the script id under
            // `scriptPID` (proto.py:65); items/critters use `scriptID`
            // (proto.py:101, 212). -1 means no script.
            const protoSid = this.pro.extra.scriptPID ?? this.pro.extra.scriptID ?? -1
            if (protoSid >= 0) {
                const lstIndex = protoSid & 0xffff
                // SID-keyed stub takes priority — works even if scripts.lst
                // resolution returns an unexpected name or throws.
                const sidStub = Scripting.loadScriptBySid(lstIndex)
                if (sidStub) {
                    dbg('object', `[Script] PRO sid=${lstIndex} → applying SID stub for pid=${this.pid}`)
                    this.script = sidStub.scriptName
                    this._script = sidStub
                    try {
                        Scripting.initScript(this._script, this)
                    } catch (e) {
                        dbgWarn('object', `[Script] initScript stub error for sid=${lstIndex}:`, e)
                    }
                    this.scriptAttached()
                    return
                }
                try {
                    // A proto's sid is a 0-based scripts.lst index (CE proto_instance.cc
                    // _obj_new_sid: script->index = sid & 0xFFFFFF; scripts.cc scriptsGetFileName
                    // reads gScriptsListEntries[index]); lookupScriptName takes the 1-based number.
                    scriptName = lookupScriptName(lstIndex + 1)
                    dbg('object', `[Script] PRO sid=${lstIndex} → name='${scriptName}' (pid=${this.pid})`)
                } catch (e) {
                    dbgWarn('object', `[Script] PRO sid=${lstIndex} lookup failed for pid=${this.pid}:`, e)
                }
            }
        }

        if (scriptName != null) {
            if (Config.engine.doLogScriptLoads) {
                dbg('object', '[Script] loadScript: loading %s (sid=%d)', scriptName, sid)
            }
            // Guarded: many proto-derived script names point at .int files that
            // may not be present in this build. A missing file must not crash
            // the whole map load.
            let script: Scripting.Script | null = null
            try {
                script = Scripting.loadScript(scriptName)
            } catch (e) {
                dbgWarn('object', '[Script] loadScript: error loading %s (sid=%d):', scriptName, sid, e)
            }
            if (!script) {
                dbgWarn('object', '[Script] loadScript: failed for %s (sid=%d)', scriptName, sid)
            } else {
                this.script = scriptName
                this._script = script
                try {
                    Scripting.initScript(this._script, this)
                } catch (e) {
                    dbgWarn('object', '[Script] initScript error for %s:', scriptName, e)
                }
                this.scriptAttached()
            }
        }
    }

    // Called once a script is attached (Critter: CE critterGetName's scrname.msg name)
    protected scriptAttached(): void {}
    /** The object's CE fid (`obj->fid`, what obj_art_fid returns): the map's, else its proto's
     *  (proto.cc: a new object takes its proto's fid). Critters build theirs (Critter.ceFid). */
    ceFid(): number {
        if (this.frmPID !== null && this.frmPID !== undefined) {
            return this.frmPID >>> 0
        }
        return this.pro ? ((this.pro.frmType << 24) | (this.pro.frmPID & 0xffffff)) >>> 0 : 0
    }

    nameFromScript(script: string): void {
        void script // (a critter only: Critter.nameFromScript)
    }

    enterMap(): void {
        // TODO: do we updateMap?
        // TODO: is this correct?
        // TODO: map objects should be a registry, and this should be activated when objects
        // are added in. @important

        if (this._script) {
            Scripting.objectEnterMap(this, world.currentElevation, world.gMap!.mapID)
        }
    }

    setAmount(amount: number): Obj {
        this.amount = amount
        return this
    }

    // Moves the object; returns `true` if successfully moved,
    // or `false` if interrupted (such as by an exit grid).
    move(position: Point, curIdx?: number, signalEvents = true): boolean {
        this.position = position

        if (signalEvents) {
            Events.emit('objMove', { obj: this, position })
        }

        // rebuild the lightmap (critters skip static rebake — dynamic light is recomputed each frame)
        if (Config.engine.doFloorLighting && this.type !== 'critter') {
            Lightmap.rebuildLight()
        }

        // give us a new z-order
        if (Config.engine.doZOrder !== false) {
            objectZOrder(this, curIdx!)
        }

        return true
    }

    updateAnim(): void {
        if (!this.anim) {
            return
        }
        if (this.anim === 'dead') {
            return
        } // corpse is frozen, never step frames

        const imageInfo = assets.imageInfo![this.art]
        if (!imageInfo) {
            return
        } // image metadata not yet loaded, skip this tick

        const time = gameNow()
        let fps = imageInfo.fps
        if (fps === 0) {
            fps = 10
        } // XXX: ?

        if (frameDue(time, this.lastFrameTime, 1000 / fps)) {
            if (this.anim === 'reverse') {
                this.frame--
            } else {
                this.frame++
            }
            this.lastFrameTime = time

            if (this.frame === -1 || this.frame === imageInfo.numFrames) {
                // animation is done
                if (this.anim === 'reverse') {
                    this.frame++
                } else {
                    this.frame--
                }
                if (this.animCallback) {
                    this.animCallback()
                }
            }
        }
    }

    blocks(): boolean {
        // TODO: We could make use of subclass polymorphism to reduce the cases here
        // NOTE: This may be overloaded in subclasses

        if (this.type === 'misc') {
            return false
        }
        // CE object.cc _obj_blocking_at: only critters, scenery and walls block; an item
        // on the floor (dropped, thrown, ...) never does.
        if (this.type === 'item') {
            return false
        }
        if (!this.pro) {
            return true
        } // XXX: ?
        if (this.subtype === 'door') {
            return !this.open
        }
        if (this.visible === false) {
            return false
        }

        return !(this.pro.flags & 0x00000010 /* NoBlock */)
    }

    // Pathfinding-only predicate. CE pathfinder allows traversal through
    // closed-but-unlocked doors — the engine opens them mid-walk
    // (animation.cc:1805). Locked/jammed doors remain blockers. Shooting LoF
    // still uses `blocks()` so bullets do not pass through closed doors.
    inAnim(): boolean {
        return !!this.animCallback // TODO: find a better way
    }

    // Non-critter objects have no animation set — always returns false.
    // Critter overrides this with the real lookup.
    hasAnimation(_anim: string): boolean {
        return false
    }

    // Clear any animation the object has
    clearAnim(): void {
        this.frame = 0
        this.animCallback = null
        this.anim = null
        this.shift = null
    }

    singleAnimation(reversed?: boolean, callback?: () => void): void {
        if (reversed) {
            this.frame = assets.imageInfo![this.art].numFrames - 1
        } else {
            this.frame = 0
        }
        // CE animation.cc: the first frame is shown for a full 1000 / fps like every other
        // (0 here advanced it on the next tick — an animate_forever loop, e.g. the New Reno
        // casino lights, flashed frame 0 for one tick and blinked far too fast).
        this.lastFrameTime = gameNow()
        this.anim = reversed ? 'reverse' : 'single'
        this.animCallback =
            callback ||
            (() => {
                this.anim = null
            })
    }

    // Are two objects approximately (not necessarily strictly) equal?
    // CE item.cc _item_identical — when two items share one inventory stack: same PID
    // and script (a scripted item is its own), neither equipped / worn nor queued (a lit
    // flare, an armed explosive, a running Stealth Boy), not containers, no inventories,
    // and the same item data (a device's charges; a weapon's load in WeaponObj; an ammo
    // box's or money's own quantity doesn't count).
    approxEq(obj: Obj): boolean {
        if (this.pid !== obj.pid) {
            return false
        }
        if (this._script || obj._script) {
            return false
        }
        const HELD = 0x1000000 | 0x2000000 | 0x4000000 // OBJECT_IN_LEFT/RIGHT_HAND, OBJECT_WORN (OBJECT_EQUIPPED)
        if ((((this.flags ?? 0) | (obj.flags ?? 0)) & HELD) !== 0) {
            return false
        }
        if (Scripting.timeEventList.some((e) => e.obj === this || e.obj === obj)) {
            return false
        } // OBJECT_QUEUED
        if (this.subtype === 'container') {
            return false
        }
        if ((this.inventory?.length ?? 0) !== 0 || (obj.inventory?.length ?? 0) !== 0) {
            return false
        }
        // (money keeps a pile's amount in the field a misc item's charges share, ItemObjectData's
        // union: left out like an ammo box's quantity)
        if (this.pid !== 41 && (this.miscCharges ?? 0) !== (obj.miscCharges ?? 0)) {
            return false
        }
        return true
    }

    clone(): Obj {
        if (this._script) {
            dbg('object', '[Object] cloning an object with a script: %o', this)
            const _script = this._script
            this._script = null
            const obj = cloneItem(this)
            this._script = _script
            obj.loadScript()
            return obj
        }

        return cloneItem(this)
    }

    // CE item.cc itemAdd — joins a stack of the same item (listAddItem)
    addInventoryItem(item: Obj, count = 1): void {
        listAddItem(this.inventory, item, count)
    }

    // CE item.cc itemRemove(owner, item, 1) for an item the owner keeps (listTakeOne)
    takeOneInventoryItem(item: Obj): Obj {
        return listTakeOne(this.inventory, item)
    }

    // CE item.cc itemAdd for an object the critter already owns (listStackItem)
    stackInventoryItem(item: Obj): void {
        listStackItem(this.inventory, item)
    }

    // CE item.cc itemGetWeight — the proto weight (0 when hidden); power armors weigh
    // half, a container adds its contents, a loaded weapon its rounds (by the box).
    getWeight(): number {
        const ex = this.pro?.extra ?? {}
        let weight = ex.weight ?? 0
        if (itemIsHidden(this)) {
            weight = 0
        } // CE itemGetWeight: itemIsHidden
        const POWER_ARMORS = [3, 232, 348, 349] // PROTO_ID_POWER_ARMOR, HARDENED, ADVANCED, ADVANCED_MK_II
        if (this.subtype === 'armor' && POWER_ARMORS.includes(this.pid)) {
            weight = Math.trunc(weight / 2)
        } else if (this.subtype === 'container') {
            weight += this.getInventoryWeight()
        } else if (this.subtype === 'weapon') {
            const rounds = this.ammoQuantity ?? 0
            const ammoPid = this.ammoTypePid ?? -1
            if (rounds > 0 && ammoPid !== -1) {
                const ammo = loadPRO(ammoPid, ammoPid & 0xffff)
                const perBox = Math.max(1, ammo?.extra?.quantity ?? 1)
                weight += (ammo?.extra?.weight ?? 0) * (Math.trunc((rounds - 1) / perBox) + 1)
            }
        }
        return weight
    }

    // The weight of `count` of this item (ammo: `count` boxes).
    stackWeight(count: number = this.amount ?? 1): number {
        return this.getWeight() * count
    }

    // CE item.cc itemGetCost — proto cost; a container adds its contents, a loaded weapon
    // its rounds' share of a box, an ammo box only the share of its rounds left.
    getCost(): number {
        const ex = this.pro?.extra ?? {}
        let cost = ex.cost ?? 0
        if (this.subtype === 'container') {
            for (const it of this.inventory) {
                cost += it.stackCost()
            }
        } else if (this.subtype === 'weapon') {
            const rounds = ammoGetQuantity(this)
            const ammoPid = this.ammoTypePid ?? -1
            if (rounds > 0 && ammoPid !== -1) {
                const ammo = loadPRO(ammoPid, ammoPid & 0xffff)
                const perBox = Math.max(1, ammo?.extra?.quantity ?? 1)
                cost += Math.trunc((rounds * (ammo?.extra?.cost ?? 0)) / perBox)
            }
        } else if (this.subtype === 'ammo') {
            cost = Math.trunc((cost * ammoGetQuantity(this)) / ammoGetCapacity(this))
        }
        return cost
    }

    // CE item.cc objectGetCost for one inventory entry: an ammo stack is its full boxes
    // plus the partial top box.
    stackCost(count: number = this.amount ?? 1): number {
        if (this.subtype === 'ammo') {
            return (this.pro?.extra?.cost ?? 0) * Math.max(0, count - 1) + this.getCost()
        }
        return this.getCost() * count
    }

    // CE item.cc objectGetInventoryWeight — every carried item; a critter also counts
    // what it holds and wears outside the inventory list.
    getInventoryWeight(): number {
        let w = 0
        for (const item of this.inventory) {
            w += item.stackWeight()
        }
        if (this.type === 'critter') {
            const self = this as any
            for (const slot of ['leftHand', 'rightHand', 'armor']) {
                const item = self[slot]
                if (
                    item &&
                    item.pid !== undefined &&
                    !this.inventory.includes(item) &&
                    typeof item.stackWeight === 'function'
                ) {
                    w += item.stackWeight()
                }
            }
        }
        return w
    }

    // CE ref: item.cc:253 itemAttemptAdd — critters reject anything that would exceed
    // STAT_CARRY_WEIGHT; item containers reject when containerGetTotalSize + size*qty
    // reaches proto maxSize (note CE's `>=`, item.cc:269), or when the critter carrying the
    // bag (objectGetOwner) would go past its carry weight. Other owners always pass.
    canCarry(item: Obj, count = 1): boolean {
        if (this.type === 'item' && this.subtype === 'container') {
            const maxSize = this.pro?.extra?.maxSize
            if (typeof maxSize === 'number') {
                let total = 0
                for (const it of this.inventory) {
                    total += (it.pro?.extra?.size ?? 0) * (it.amount ?? 1)
                }
                if (total + (item.pro?.extra?.size ?? 0) * count >= maxSize) {
                    return false
                }
            }
            const owner = carriedBy(this)
            if (!owner) {
                return true
            }
            // CE _drop_into_container removes a carried item before itemAttemptAdd: its weight
            // is not counted twice
            const moved = carriedBy(item) === owner ? item.stackWeight(count) : 0
            return owner.getInventoryWeight() - moved + item.stackWeight(count) <= owner.getStat('Carry')
        }
        if (this.type !== 'critter') {
            return true
        }
        // CE item.cc itemAttemptAdd: a non-biped critter takes nothing (-5) unless it has
        // CRITTER_BARTER (sfall fix: Skynet, Goris)
        const extra = this.pro?.extra
        if ((extra?.bodyType ?? 0) !== 0 && ((extra?.flags ?? 0) & 0x02) === 0) {
            return false
        }
        const max = (this as unknown as Critter).getStat?.('Carry') ?? Infinity
        const addWeight = item.stackWeight(count)
        return this.getInventoryWeight() + addWeight <= max
    }

    getMessageCategory(): string {
        const categories: { [category: string]: string } = {
            item: 'pro_item',
            critter: 'pro_crit',
            scenery: 'pro_scen',
            wall: 'pro_wall',
            misc: 'pro_misc',
        }
        return categories[this.type!]
    }

    getDescription(): string | null {
        if (!this.pro) {
            return null
        }

        return getMessage(this.getMessageCategory(), this.pro.textID + 1) || null
    }

    getName(): string {
        if (this.pro) {
            const name = getMessage(this.getMessageCategory(), this.pro.textID)
            if (name) {
                return name
            }
        }
        return this.name ?? 'Unknown object'
    }

    getLookText(): string {
        const desc = this.getDescription()
        return desc ?? this.getName()
    }

    get money(): number {
        // CE ref: item.cc itemGetMoney — sums all ITEM_TYPE_MONEY entries; a
        // critter or container can hold multiple money piles that all count.
        const MONEY_PID = 41
        let total = 0
        for (const item of this.inventory) {
            if (item.pid === MONEY_PID) {
                total += item.amount ?? 0
            }
        }
        return total
    }

    get isDoor(): boolean {
        return this.type === 'scenery' && this.pro!.extra.subType === 0 // SCENERY_DOOR
    }

    get isStairs(): boolean {
        return this.type === 'scenery' && this.pro!.extra.subType === 1 // SCENERY_STAIRS
    }

    get isLadder(): boolean {
        return (
            this.type === 'scenery' &&
            (this.pro!.extra.subType === 3 || // SCENERY_LADDER_BOTTOM
                this.pro!.extra.subType === 4)
        ) // SCENERY_LADDER_TOP
    }

    get isContainer(): boolean {
        return this.type === 'item' && this.pro!.extra.subType === 1 // SUBTYPE_CONTAINER
    }

    // CE proto.cc _proto_action_can_pickup: any item but a container without ext flag 0x8000
    // (bags and backpacks have it; chests and lockers don't, they are opened). 0x8000 is
    // bit 7 of the proto JSON's weaponFlags byte.
    get canPickUp(): boolean {
        return this.type === 'item' && (!this.isContainer || ((this.pro?.extra?.weaponFlags ?? 0) & 0x80) !== 0)
    }

    get isExplosive(): boolean {
        // CE explosiveIsExplosive + explosiveIsActiveExplosive (armed 206 / 209)
        return (
            this.pid === 85 /* Plastic Explosives */ ||
            this.pid === 51 /* Dynamite */ ||
            this.pid === 206 ||
            this.pid === 209
        )
    }

    get isSelectable(): boolean {
        return this.visible !== false && (this.canUse || this.type === 'critter' || this.type === 'item')
    }

    get canUse(): boolean {
        if (this._script?.use_p_proc !== undefined) {
            return true
        } else if (this.isExplosive) {
            return !(this as any).armed // already armed → only Drop is shown
        } else if (this.type === 'item' || this.type === 'scenery') {
            if (this.isDoor || this.isStairs || this.isLadder) {
                return true
            } else {
                // CE ref: proto.cc:257 _proto_action_can_use() bit 0x0800.
                // FO2 .pro files are big-endian; proto.py reads an item's 4 extendedFlags
                // bytes separately as itemFlags/actionFlags/weaponFlags/attackMode, so
                // bit 0x0800 lands in byte 2 (weaponFlags, bit 0x08). Scenery keeps the
                // whole int32 as extendedFlags.
                if (this.type === 'scenery') {
                    return ((this.pro!.extra.extendedFlags ?? 0) & 0x0800) !== 0
                }
                return (this.pro!.extra.weaponFlags & 0x08) !== 0
            }
        }
        return false
    }

    // TODO: override this for subclasses
    serialize(): SerializedObj {
        return {
            uid: this.uid,
            pid: this.pid,
            pidID: this.pidID,
            type: this.type!,
            pro: this.pro, // XXX: if pro changes in the future, this should be cloned
            flags: this.flags,
            art: this.art,
            frmPID: this.frmPID!,
            orientation: this.orientation!,
            visible: this.visible,
            extra: this.extra,
            script: this.script,
            _script: this._script && typeof this._script._serialize === 'function' ? this._script._serialize() : null,
            name: this.name,
            subtype: this.subtype,
            invArt: this.invArt,
            frame: this.frame,
            amount: this.amount,
            position: { x: this.position.x, y: this.position.y },
            inventory: this.inventory
                .map((obj) => {
                    if (typeof obj.serialize !== 'function') {
                        dbgWarn('object', '[Serialize] skipping non-serializable object', obj)
                        return null
                    }
                    return obj.serialize()
                })
                .filter((obj) => obj !== null),
            lightRadius: this.lightRadius,
            lightIntensity: this.lightIntensity,
            miscOn: this.miscOn,
            miscCharges: this.miscCharges,
            open: this.open || undefined,
            locked: this.locked || undefined,
            jammed: this.jammed || undefined,
            // an ammo stack always writes its top box (unset is a full box): a record without it
            // is a save from before the box model (fromMapObject_ → ammoFromRounds)
            ammoQuantity: this.subtype === 'ammo' ? ammoGetQuantity(this) : this.ammoQuantity,
            ammoTypePid: this.ammoTypePid,
        }
    }
}

// Obj's methods kept in other files by topic (wiki/code_quality.md Q16): installed on the prototype
// by classParts.ts (so this module does not import them: they import half the engine), typed through
// the interface merge below.
type ObjMethods = typeof objUseMethods
// eslint-disable-next-line @typescript-eslint/no-empty-object-type, @typescript-eslint/no-unsafe-declaration-merging
export interface Obj extends ObjMethods {}
