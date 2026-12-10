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

// Right-click "what would you like to do?" context menu shown above an
// in-world Obj. Per object type/state, picks an appropriate set of action
// buttons (talk / use / look / pickup / loot) plus the always-visible
// inventory and skill (skilldex) buttons.

import { objExamine } from './examine.js'
import { world } from './state/world.js'
import { uiState } from './state/uiState.js'
import { dbg, dbgWarn } from './logger.js'
import { Critter, Obj } from './object.js'
import * as Scripting from './scripting.js'
import { uiLog } from './messageLog.js'
import { showInventoryUseOn } from './uiInventory.js'
import { uiLoot } from './uiLoot.js'
import { closeSkilldex, showSkilldex } from './uiSkilldex.js'
import { playerUse } from './playerUse.js'
import { Skills } from './skills.js'
import { hexDirectionTo, hexDistance, hexInDirection } from './geometry.js'
import { toTileNum } from './tile.js'
import { closeAllPanels, isSkilldexOpen } from './uiPanels.js'
import { UIMode } from './uiMode.js'
import { $id, clearEl, makeEl } from './uiDom.js'
import { elevatorSpatialFor } from './elevatorUse.js'
import { Config } from './config.js'
import { recordAction } from './actionLog.js'
import { approachToTalk } from './talkApproach.js'
import { pathfinderFindPath } from './map/pathfinder.js'

export function uiHideContextMenu() {
    // only the menu's own mode: a window an action opened keeps its mode
    if (uiState.uiMode === UIMode.contextMenu) {
        uiState.uiMode = UIMode.none
    }
    // CE: the mode stays ARROW after an action menu ([dh2] mouse_mode=ce); DH2 goes back to move
    uiState.cursorMode = Config.ui.mouseMode === 'ce' ? 'command' : 'move'
    // no action icon until the mouse moves and rests again (CE gameMouseRefresh): a hover
    // timer from before the menu put the binoculars back next to the cursor
    if (uiState.commandModeTimer !== null) {
        clearTimeout(uiState.commandModeTimer)
        uiState.commandModeTimer = null
    }
    uiState.showLookCursor = false
    $id('itemContextMenu').style.visibility = 'hidden'
}

// The actions behind the menu's icons (and CE's click actions, uiPrimaryAction). The ones that
// act in the world go to the action recorder first (actionLog.ts; a no-op unless recording); the
// inventory and skill icons only open a window, whose pick is recorded where it is made.
function objectActions(obj: Obj) {
    const actions = rawObjectActions(obj)
    const recorded = (name: ObjectActionName) => () => {
        recordAction({ t: 'act', a: name, o: obj })
        actions[name]()
    }
    return {
        ...actions,
        look: recorded('look'),
        talk: recorded('talk'),
        use: recorded('use'),
        pickUp: recorded('pickUp'),
        rotate: recorded('rotate'),
        loot: recorded('loot'),
        push: recorded('push'),
        elevator: recorded('elevator'),
    }
}

export type ObjectActionName = 'look' | 'talk' | 'use' | 'pickUp' | 'rotate' | 'loot' | 'push' | 'elevator'

/** Replay (src/autocrawler/replay.ts): an action-menu action, as a click on its icon runs it. */
export function performObjectAction(obj: Obj, name: ObjectActionName): void {
    rawObjectActions(obj)[name]()
}

function rawObjectActions(obj: Obj) {
    const player = world.player as Critter
    return {
        // CE: LOOK → _obj_examine (proto_instance.cc _obj_examine_func)
        look: () => {
            for (const line of objExamine(player, obj)) {
                uiLog(line)
            }
        },
        // CE: INVENTORY → inventoryOpenUseItemOn(target)
        inventory: () => showInventoryUseOn(obj),
        // CE: USE_SKILL → skilldexOpen, then actionUseSkill(gDude, target, skill)
        skill: () => {
            if (isSkilldexOpen()) {
                closeSkilldex()
                return
            }
            closeAllPanels()
            showSkilldex((sk: Skills) => {
                uiState.uiMode = UIMode.useSkill
                uiState.skillMode = sk
                playerUse(obj)
            })
        },
        talk: () => {
            // CE actions.cc actionTalk — walk up to the critter, then its talk_p_proc
            if (!obj._script) {
                dbgWarn('dialogue', '[Dialog] obj has no script')
                return
            }
            approachToTalk(player, obj, () => {
                dbg('dialogue', '[Dialog] talking to ' + obj.name)
                Scripting.talk(obj._script!, obj)
            })
        },
        use: () => {
            player.walkInFrontOfToAct(
                obj.position,
                () => {
                    player.clearAnim()
                    obj.useAction(player) // CE _action_use_an_object: holster, magic hands, _obj_use
                },
                3,
                obj.isLadder && obj.pro?.extra?.subType === 3 ? hexInDirection(obj.position, 2) : undefined,
            ) // CE _action_climb_ladder: from the SE neighbour
        },
        // CE actionPickUp: a container that can't be picked up is opened
        pickUp: () => {
            if (obj.canPickUp) {
                obj.pickup(player)
            } else {
                rawObjectActions(obj).use()
            }
        },
        rotate: () => {
            player.orientation = (player.orientation! + 1) % 6
        }, // objectRotateClockwise
        loot: () => uiLootWalk(obj), // _action_loot_container
        push: () => actionPush(player, obj as Critter),
        // [dh2] elevator_use: walk into the elevator, which runs its spatial script as
        // stepping in does (DH2 addition; CE has no Use on elevators)
        elevator: () => {
            const spatial = elevatorSpatialFor(obj)
            if (spatial) {
                player.walkTo({ ...spatial.position }, false)
            }
        },
    }
}

// CE game_mouse.cc _gmouse_handle_event (ARROW mode, button released before the menu opened):
// the object's primary action — pick up an item, rotate the dude, talk to a talkable critter
// (examine it in combat), loot any other critter, use usable scenery, else examine.
export function uiPrimaryAction(obj: Obj): void {
    const a = objectActions(obj)
    if (obj.type === 'item') {
        a.pickUp()
    } else if (obj.type === 'critter') {
        const c = obj as Critter
        if (c === world.player) {
            if (!c.anim || c.anim === 'idle') {
                a.rotate()
            }
        } else if (objActionCanTalkTo(c)) {
            if (world.inCombat) {
                a.look()
            } else {
                a.talk()
            }
        } else {
            a.loot()
        }
    } else if (obj.type === 'scenery') {
        if (obj.canUse) {
            a.use()
        } else {
            a.look()
        }
    } else if (obj.type === 'wall') {
        a.look()
    }
}

export function uiContextMenu(obj: Obj, evt: any) {
    uiState.uiMode = UIMode.contextMenu
    // the hover's action icon goes while the menu is open (it shows its own)
    if (uiState.commandModeTimer !== null) {
        clearTimeout(uiState.commandModeTimer)
        uiState.commandModeTimer = null
    }
    uiState.showLookCursor = false

    function button(obj: Obj, action: string, onclick: (() => void) | undefined = undefined) {
        return makeEl('div', {
            id: 'context_' + action,
            classes: ['itemContextMenuButton'],
            click: () => {
                // close the menu first: an action can open its window at once (talk next to the
                // critter, inventory, skilldex), and closing after it reset that window's UI mode
                // to none — a dialogue then could not be ended
                uiHideContextMenu()
                if (onclick) {
                    onclick()
                }
            },
        })
    }

    const $menu = $id('itemContextMenu')
    clearEl($menu)
    // #itemContextMenu lives inside #uiStage, which is centered via
    // transform: translate(-50%, -50%). Convert viewport-relative click
    // coords to the stage's local frame so the menu appears under the
    // cursor regardless of viewport size. (Same transform as
    // makeItemContextMenu below.)
    const stage = document.getElementById('uiStage')
    const rect = stage?.getBoundingClientRect()
    const lx = rect ? evt.clientX - rect.left : evt.clientX
    const ly = rect ? evt.clientY - rect.top : evt.clientY
    Object.assign($menu.style, {
        visibility: 'visible',
        left: `${lx}px`,
        top: `${ly}px`,
    })
    const player = world.player as Critter
    const add = (action: string, fn?: () => void) => $menu.appendChild(button(obj, action, fn))
    const { look, inventory, skill, talk, use, pickUp, rotate, loot, push, elevator } = objectActions(obj)

    // CE game_mouse.cc gameMouseHandleActionMenu — the icons per object type
    const critter = obj.type === 'critter' ? (obj as Critter) : null
    if (obj.type === 'item') {
        // ITEM: USE (actionPickUp: a container that can't be picked up is opened) LOOK
        // [INVENTORY SKILL for containers] CANCEL
        add('use', pickUp)
        add('look', look)
        if (obj.isContainer) {
            add('inventory', inventory)
            add('skill', skill)
        }
    } else if (critter) {
        if (critter === player) {
            add('rotate', rotate)
        } else {
            if (objActionCanTalkTo(critter)) {
                if (!world.inCombat) {
                    add('talk', talk)
                }
            } else if ((critterProtoFlags(critter) & CRITTER_NO_STEAL) === 0) {
                add('use', loot) // _action_loot_container
            }
            if (actionCheckPush(player, critter)) {
                add('push', push)
            }
        }
        add('look', look)
        add('inventory', inventory)
        add('skill', skill)
    } else if (obj.type === 'scenery') {
        if (obj.canUse) {
            add('use', use)
        } else if (elevatorSpatialFor(obj)) {
            add('use', elevator)
        } // [dh2] elevator_use (rawObjectActions)
        add('look', look)
        add('inventory', inventory)
        add('skill', skill)
    } else if (obj.type === 'wall') {
        add('look', look)
        if (obj.canUse) {
            add('inventory', inventory)
        }
    } else {
        add('look', look)
    }
    add('cancel')
    clampAboveBar($menu, rect, ly)
}

// CE game_mouse.cc gameMouseRenderActionMenuItems (height = screen height - 99): a menu that
// would reach the interface bar is moved up so its last row ends 2 pixels above the bar
function clampAboveBar($menu: HTMLElement, stageRect: DOMRect | undefined, ly: number): void {
    const bar = document.getElementById('bar')
    if (!stageRect || !bar || bar.offsetParent === null) {
        return
    }
    const barTop = bar.getBoundingClientRect().top - stageRect.top
    const menuHeight = $menu.getBoundingClientRect().height
    if (ly + menuHeight - 1 >= barTop) {
        $menu.style.top = `${Math.max(0, barTop - menuHeight - 1)}px`
    }
}

// CE critter.h CRITTER_NO_STEAL
const CRITTER_NO_STEAL = 0x20

// CE game_mouse.cc gameMouseRefresh (ARROW mode): the pointed object's primary action, whose
// icon the cursor shows — USE for items and usable scenery, TALK for a talkable critter out of
// combat, LOOK in combat / for walls / other scenery / no-steal critters, ROTATE for the dude
export function primaryActionIcon(obj: Obj): string {
    const icon = (name: string) => 'art/intrface/' + name
    if (obj.type === 'item') {
        return icon('usegetn')
    }
    if (obj.type === 'critter') {
        const c = obj as Critter
        if (c === world.player) {
            return icon('rotaten')
        }
        if (objActionCanTalkTo(c)) {
            return icon(world.inCombat ? 'lookn' : 'talkn')
        }
        return icon((critterProtoFlags(c) & CRITTER_NO_STEAL) !== 0 ? 'lookn' : 'usegetn')
    }
    if (obj.type === 'scenery') {
        return icon(obj.canUse ? 'usegetn' : 'lookn')
    }
    return icon('lookn')
}
function critterProtoFlags(c: Critter): number {
    return (c.pro?.extra?.flags ?? 0) >>> 0
}

// CE object.cc _obj_action_can_talk_to: a critter that is active (alive, not knocked
// out or down).
function objActionCanTalkTo(c: Critter): boolean {
    return !c.dead && !c.isKnockedDown && ((c.injuryFlags ?? 0) & 0x01) === 0 // DAM_KNOCKED_OUT
}

// CE actions.cc _action_loot_container: walk (run from 5 hexes) to it, then loot.
function uiLootWalk(target: Obj): void {
    const player = world.player as Critter
    player.walkInFrontOfToAct(target.position, () => {
        player.clearAnim()
        uiLoot(target)
    })
}

// CE actions.cc actionCheckPush: a different, active critter in talking range whose
// script has push_p_proc; in combat not an ally the pusher hit, nor one whose attacker
// is on the pusher's team.
function actionCheckPush(pusher: Critter, target: Critter): boolean {
    if (pusher === target || !objActionCanTalkTo(target)) {
        return false
    }
    // _action_can_talk_to: a path that sight-blocking scenery / walls don't cut, then ≤ 12 hexes
    if (pathfinderFindPath(pusher, pusher.position, target.position, false, 'sight').length === 0) {
        return false
    }
    if (hexDistance(pusher.position, target.position) > 12) {
        return false
    }
    if (!target._script || target._script.push_p_proc === undefined) {
        return false
    }
    if (world.inCombat) {
        const whoHitPusher = pusher.whoHitMe
        if (target.teamNum === pusher.teamNum && target === whoHitPusher) {
            return false
        }
        const whoHitTarget = target.whoHitMe as Critter | null
        if (whoHitTarget && whoHitTarget.teamNum === pusher.teamNum) {
            return false
        }
    }
    return true
}

// CE actions.cc actionPush: push_p_proc (unless it overrides), then the target steps
// one hex away from the pusher — straight on, else turning ±1, ±2, 3.
function actionPush(pusher: Critter, target: Critter): void {
    if (!actionCheckPush(pusher, target)) {
        return
    }
    if (Scripting.push(target, pusher)) {
        return
    }
    const map = world.gMap
    if (!map) {
        return
    }
    const rotation = hexDirectionTo(pusher.position, target.position)
    for (const turn of [0, 1, 5, 2, 4, 3]) {
        const dest = hexInDirection(target.position, (rotation + turn) % 6)
        if (map.blockingObjectAt(toTileNum(dest), target.elevation ?? map.currentElevation, 0, target) !== null) {
            continue
        }
        target.orientation = hexDirectionTo(target.position, dest)
        // CE: in combat the pushed critter moves on its own AP (none left: it stays)
        if (world.inCombat && target.AP) {
            if (target.AP.getAvailableMoveAP() <= 0) {
                return
            }
            if (target.walkTo(dest, false, undefined, 1)) {
                target.AP.subtractMoveAP(1)
            }
            return
        }
        target.walkTo(dest, false)
        return
    }
}
