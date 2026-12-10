/*
Copyright 2026 DarkHarold2 contributors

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

// Using an item *on* something — CE proto.cc _proto_action_can_use_on, the HUD's
// use crosshair (interface.cc _intface_use_item → GAME_MOUSE_MODE_USE_CROSSHAIR,
// game_mouse.cc:1019) and proto_instance.cc _obj_use_item_on /
// _protinst_use_item_on / _protinst_default_use_item.

import { recordAction } from './actionLog.js'
import { useDrug } from './drugs.js'
import { hexDistance, hexNeighbors } from './geometry.js'
import { world } from './state/world.js'
import { uiState } from './state/uiState.js'
import { dbg } from './logger.js'
import { Critter, Obj, refillHand } from './object.js'
import * as Scripting from './scripting.js'
import { skillUse } from './skillUse.js'
import { drawAP, drawHP, uiDrawWeapon } from './hudRefresh.js'
import { uiLog } from './messageLog.js'
import { getMessage, getProtoMsg, getRandomInt } from './util.js'
import { Config } from './config.js'
import { ammoGetCapacity, ammoGetQuantity } from './weaponAmmo.js'
import * as Worldmap from './worldmap.js'
import { ANIM, critterWeaponCode, playCharAnimSfx } from './sfxNames.js'

const PROTO_ID_FIRST_AID_KIT = 47
const PROTO_ID_DOCTORS_BAG = 91
const PROTO_ID_FIELD_MEDIC_FIRST_AID_KIT = 408
const PROTO_ID_PARAMEDICS_BAG = 409

// CE itemGetActionPointCost — a non-weapon item costs 2 AP.
const USE_ITEM_AP = 2

// The item waiting for its target while the use crosshair is active.
let pendingItem: Obj | null = null

// CE proto.cc _proto_action_can_use_on — extendedFlags 0x1000 ("use on"; byte 3 of
// the PRO flagsExt = DH2's weaponFlags 0x10) or any drug.
export function itemCanUseOn(item: Obj): boolean {
    const extra: any = item.pro?.extra
    if (!extra) {
        return false
    }
    if (((extra.weaponFlags ?? 0) & 0x10) !== 0) {
        return true
    }
    return item.type === 'item' && item.subtype === 'drug'
}

// interface.cc _intface_use_item — USE_CROSSHAIR cursor for `item`.
export function beginUseItemOn(item: Obj): void {
    pendingItem = item
    uiState.cursorMode = 'useItem'
}

export function cancelUseItemOn(): void {
    pendingItem = null
    if (uiState.cursorMode === 'useItem') {
        uiState.cursorMode = 'move'
    }
}

// game_mouse.cc:1019 — a click in use-crosshair mode: use the item on the object
// under the cursor (in combat only with 2 AP), then back to the move cursor either way.
export function usePendingItemOn(target: Obj | null): void {
    const item = pendingItem
    if (item) {
        recordAction({ t: 'useOn', item, o: target })
    }
    pendingItem = null
    uiState.cursorMode = 'move'
    const player = world.player as unknown as Critter
    if (!item || !target || !player) {
        return
    }

    if (world.inCombat) {
        const ap = player.AP
        if (!ap || ap.getAvailableCombatAP() < USE_ITEM_AP) {
            uiLog(getProtoMsg(700) ?? "You don't have enough action points.")
            return
        }
    }

    // CE _action_use_an_item_on_object with an item: after the walk a drawn weapon put away
    // (ANIM_PUT_AWAY with its sound), no magic-hands animation, _obj_use_item_on, then the weapon
    // taken out (animationRegisterTakeOutWeapon). An action cut short (Critter.clearAnim, CE
    // reg_anim_clear) before _obj_use_item_on does not run it — not a forced callback.
    const weaponCode = critterWeaponCode(player)
    const act = () => {
        const useAndDraw = () => {
            player.clearAnim()
            objUseItemOn(player, target, item)
            if (weaponCode > 0 && player.hasAnimation('weapon-draw')) {
                playCharAnimSfx(player, ANIM.takeOut, weaponCode)
                player.staticAnimation('weapon-draw', () => player.clearAnim())
            }
        }
        if (weaponCode > 0 && player.hasAnimation('weapon-holster')) {
            playCharAnimSfx(player, ANIM.putAway)
            player.staticAnimation('weapon-holster', useAndDraw)
        } else {
            useAndDraw()
        }
    }
    // CE game_mouse.cc (USE_CROSSHAIR): in combat the AP go once the action is registered —
    // before the walk, so an action cut short keeps them spent
    const pay = () => {
        if (world.inCombat) {
            player.AP?.subtractCombatAP(USE_ITEM_AP)
            if (player.AP) {
                drawAP(player.AP.getAvailableCombatAP(), player.AP.getTotalMaxAP(), player.AP.move)
            }
        }
    }

    // actions.cc _action_use_an_item_on_object — walk next to the target first.
    if (
        target === player ||
        Config.engine.doInfiniteUse === true ||
        hexDistance(player.position, target.position) <= 1
    ) {
        pay()
        act()
        return
    }
    const map = world.gMap!
    let dest: { x: number; y: number } | null = null
    let best = Infinity
    for (const n of hexNeighbors(target.position)) {
        if (map.recalcPath(player.position, n).length > 0) {
            const d = hexDistance(player.position, n)
            if (d < best) {
                best = d
                dest = n
            }
        }
    }
    if (!dest) {
        uiLog(getMessage('misc', 2000) ?? 'You cannot get there.') // CE actions.cc _is_next_to
        return
    }
    if (world.inCombat) {
        const moveAP = (player.AP?.getAvailableMoveAP() ?? 0) - USE_ITEM_AP
        if (
            !player.walkTo(
                dest,
                Config.engine.doAlwaysRun,
                () => {
                    player.clearAnim()
                    act()
                },
                moveAP,
            )
        ) {
            uiLog(getMessage('misc', 2000) ?? 'You cannot get there.') // CE actions.cc _is_next_to
            return
        }
        pay()
        player.AP?.subtractMoveAP(player.path.path.length - 1)
    } else {
        // CE: animationRegisterRunToObject when objectGetDistanceBetween >= 5
        const run = Config.engine.doAlwaysRun || hexDistance(player.position, target.position) >= 5
        player.walkTo(dest, run, () => {
            player.clearAnim()
            act()
        })
    }
}

function removeOne(user: Critter, item: Obj): void {
    const idx = user.inventory.indexOf(item)
    if (idx !== -1) {
        if (item.amount > 1) {
            item.amount--
        } else {
            user.inventory.splice(idx, 1)
        }
        return
    }
    const u = user
    if (item.amount > 1) {
        item.amount--
        return
    }
    // CE _obj_use_item_on: itemRemove + itemReplace — the hand takes an identical item
    if (u.leftHand === item) {
        refillHand(user, 'leftHand', item)
    } else if (u.rightHand === item) {
        refillHand(user, 'rightHand', item)
    }
}

// proto_instance.cc _obj_use_item_on — rc 1 = the item is used up.
export function objUseItemOn(user: Critter, target: Obj, item: Obj): number {
    let rc = protinstUseItemOn(user, target, item)
    if (rc === 1) {
        removeOne(user, item)
        if (user.isPlayer) {
            uiDrawWeapon()
        }
        rc = 0
    }
    world.gMap?.updateMap() // scriptsExecMapUpdateProc
    return rc
}

// proto_instance.cc _protinst_use_item_on
function protinstUseItemOn(user: Critter, target: Obj, item: Obj): number {
    let messageId = -1
    let criticalChanceModifier = 0
    let skill: 'First Aid' | 'Doctor' | null = null
    switch (item.pid) {
        case PROTO_ID_DOCTORS_BAG:
            messageId = 900
            criticalChanceModifier = 20
            skill = 'Doctor'
            break
        case PROTO_ID_FIRST_AID_KIT:
            messageId = 901
            criticalChanceModifier = 20
            skill = 'First Aid'
            break
        case PROTO_ID_PARAMEDICS_BAG:
            messageId = 910
            criticalChanceModifier = 40
            skill = 'Doctor'
            break
        case PROTO_ID_FIELD_MEDIC_FIRST_AID_KIT:
            messageId = 911
            criticalChanceModifier = 40
            skill = 'First Aid'
            break
    }

    if (skill === null) {
        // CE: an unscripted item — the target's use_obj_on_p_proc (target_obj = item), the
        // engine default unless it overrides (then its scr_return value). A scripted item —
        // its own use_obj_on_p_proc (target_obj = target) decides by its scr_return value,
        // not the override: 0 goes on to the target's proc and the default; anything else is
        // the result (1 uses the item up).
        if (!item._script) {
            if (Scripting.useObjOnMe(target, item, user)) {
                return target._script?.returnValue ?? 0
            }
            return defaultUseItem(user, target, item)
        }
        Scripting.useObjOnItem(item, user, target)
        const rv = item._script.returnValue ?? 0
        if (rv !== 0) {
            return rv
        }
        if (Scripting.useObjOnMe(target, item, user)) {
            return rv
        }
        return defaultUseItem(user, target, item)
    }

    if (world.inCombat) {
        if (user.isPlayer) {
            uiLog(getProtoMsg(902) ?? 'You cannot do that in combat.')
        }
        return -1
    }
    if (target.type !== 'critter') {
        if (user.isPlayer) {
            uiLog(getProtoMsg(582) ?? 'That does nothing.')
        }
        return -1
    }
    if (skillUse(user, target as Critter, skill, criticalChanceModifier).rc !== 0) {
        return 0
    } // the kit isn't touched
    if (getRandomInt(1, 10) !== 1) {
        return 0
    }
    if (user.isPlayer) {
        uiLog(getProtoMsg(messageId) ?? 'The supplies run out.')
    }
    return 1
}

// proto_instance.cc _protinst_default_use_item
function defaultUseItem(user: Critter, target: Obj, item: Obj): number {
    if (item.subtype === 'drug') {
        if (target.type !== 'critter') {
            if (user.isPlayer) {
                uiLog(getProtoMsg(582) ?? 'That does nothing.')
            }
            return -1
        }
        const critter = target as Critter
        if (critter.dead) {
            uiLog(getProtoMsg(583 + getRandomInt(0, 3)) ?? "That won't work on the dead.")
            return -1
        }
        const rc = useDrug(item, critter) ? 1 : -1
        dbg('object', `[UseItemOn] ${item.name} on ${critter.name}: rc=${rc}`)
        if (user.isPlayer && critter !== (user as Critter)) {
            const fmt = getProtoMsg(581) ?? 'You use the %s on %s.'
            uiLog(fmt.replace('%s', item.name ?? 'item').replace('%s', critter.name ?? 'it'))
        }
        if (critter.isPlayer) {
            drawHP(critter.getStat('HP'))
        }
        return rc
    }
    // SFALL fix kept by CE: only on the car or its trunk.
    if (item.subtype === 'ammo' && (target.pid === PROTO_ID_CAR || target.pid === PROTO_ID_CAR_TRUNK)) {
        const rc = usePowerOnCar(item)
        if (rc === 1) {
            return 1
        }
        if (rc === 0) {
            return -1
        }
    }
    // Not ported: flares (_obj_use_flare).
    if (user.isPlayer) {
        uiLog(getProtoMsg(582) ?? 'That does nothing.')
    }
    return -1
}

const PROTO_ID_CAR = 0x20003f1
const PROTO_ID_CAR_TRUNK = 455
const PROTO_ID_SMALL_ENERGY_CELL = 38
const PROTO_ID_MICRO_FUSION_CELL = 39

// CE proto_instance.cc _obj_use_power_on_car: a Small Energy Cell gives 16000 fuel, a Micro
// Fusion Cell 40000, scaled by the charge left (wmCarFillGas); proto.msg 595. A full tank
// gives 596 and keeps the cell (SFALL fix). -1: not a power cell.
function usePowerOnCar(item: Obj): number {
    const density =
        item.pid === PROTO_ID_SMALL_ENERGY_CELL ? 16000 : item.pid === PROTO_ID_MICRO_FUSION_CELL ? 40000 : 0
    if (density === 0) {
        return -1
    }
    if (Worldmap.getCarFuel() < Worldmap.CAR_FUEL_MAX) {
        const capacity = Math.max(1, ammoGetCapacity(item))
        Worldmap.addCarFuel(Math.trunc((ammoGetQuantity(item) * density) / capacity))
        uiLog(getProtoMsg(595) ?? 'You charge the car with more power.')
        return 1
    }
    uiLog(getProtoMsg(596) ?? 'The car is already full of power.')
    return 0
}
