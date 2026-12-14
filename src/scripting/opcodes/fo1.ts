// Copyright 2026 DarkHarold2 contributors
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

// The Fallout 1 intrinsics whose opcode numbers Fallout 2 gave to other functions (DH1,
// wiki/fallout1.md "Scripting"). The VM bridge maps the numbers to these in DH1
// (vmBridge.ts F1_BRIDGE_OPS); the decompiler names them in F1 scripts (tools/int2lua.py
// F1_INTRINSICS), so the Lua backend calls the same methods. Of the 952 F1 scripts only one
// calls one of them (town_map).

import type { Script } from '../../scripting.js'
import { dbgWarn } from '../../logger.js'
import { requestScript } from '../../scripting.js'
import { uiPort } from '../../uiPort.js'
import { world } from '../../state/world.js'
import { Config } from '../../config.js'
import * as Lightmap from '../../lightmap.js'

export const fo1Opcodes = {
    // fallout1-ce intextra.cc op_reaction_roll → reaction.cc reaction_roll: always 0
    reaction_roll(this: Script): number {
        return 0
    },
    // fallout1-ce intextra.cc op_animate_jump: "INVALID ACTION", nothing else
    animate_jump(this: Script): void {
        dbgWarn('script', `${this.scriptName}: animate_jump: invalid action (fallout1-ce op_animate_jump)`)
    },
    // fallout1-ce intextra.cc op_barter_offer / op_barter_asking: the arguments are popped, nothing else
    barter_offer(this: Script): void {},
    barter_asking(this: Script): void {},
    // fallout1-ce intextra.cc op_turn_off_objs_in_area / op_turn_on_objs_in_area
    turn_off_objs_in_area(this: Script, elevFrom: number, elevTo: number, tileFrom: number, tileTo: number): void {
        objsAreaTurnOnOff(elevFrom, elevTo, tileFrom, tileTo, false)
    },
    turn_on_objs_in_area(this: Script, elevFrom: number, elevTo: number, tileFrom: number, tileTo: number): void {
        objsAreaTurnOnOff(elevFrom, elevTo, tileFrom, tileTo, true)
    },
    // fallout1-ce intextra.cc op_town_map → scripts_request_townmap: in combat the fight ends
    // (game_user_wants_to_quit); scripts.cc handles SCRIPT_REQUEST_TOWN_MAP with world_map (state 0),
    // the world view — despite the name — before SCRIPT_REQUEST_WORLD_MAP
    town_map(this: Script): void {
        if (world.inCombat) {
            world.combat?.end()
        }
        requestScript('townMap', () => uiPort.uiWorldMap(false))
    },
}

/** fallout1-ce intextra.cc objs_area_turn_on_off: hides (or shows) the objects of the
 *  elevations elevFrom..elevTo whose tile lies in the rectangle between tileFrom and tileTo.
 *  CE's loop never advances the elevation (it would hang if a script called it) and its
 *  tile swap drops tileFrom; DH1 takes each elevation once and swaps both tiles. */
function objsAreaTurnOnOff(elevFrom: number, elevTo: number, tileFrom: number, tileTo: number, on: boolean): void {
    const map = world.gMap
    if (!map) {
        return
    }
    if (elevFrom > elevTo) {
        ;[elevFrom, elevTo] = [elevTo, elevFrom]
    }
    if (tileFrom > tileTo) {
        ;[tileFrom, tileTo] = [tileTo, tileFrom]
    }
    for (let elev = elevFrom; elev <= elevTo; elev++) {
        for (const obj of map.getObjects(elev)) {
            const hidden = ((obj.flags ?? 0) & 0x01) !== 0 // OBJECT_HIDDEN
            if (hidden !== on) {
                continue
            }
            const tile = obj.position.y * 200 + obj.position.x
            // CE: tile in [from, to] and its row within the rectangle's rows
            if (
                tile < tileFrom ||
                tile > tileTo ||
                Math.trunc((tile - tileFrom) / 200) > Math.trunc(tileTo / 200) - Math.trunc(tileFrom / 200)
            ) {
                continue
            }
            obj.visible = on
            obj.flags = on ? (obj.flags ?? 0) & ~0x01 : (obj.flags ?? 0) | 0x01
        }
    }
    if (Config.engine.doFloorLighting) {
        Lightmap.resetLight()
        Lightmap.rebuildLight()
    }
}
