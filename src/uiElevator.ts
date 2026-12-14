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

// Elevator panel: floor-button overlay used when the player steps on an
// elevator tile. Picks an art frame for the elevator type, optionally a
// label strip, and wires per-floor buttons that load the corresponding
// map / change elevation.

import { world } from './state/world.js'
import { uiState } from './state/uiState.js'
import { services } from './state/services.js'
import { Elevator } from './data.js'
import { hexDistance } from './geometry.js'
import type { Point } from './geometry.js'
import { ceElevatorStartLevel } from './ceElevators.js'
import { f1ElevatorStartLevel } from './fo1/elevators.js'
import { isDh1 } from './gameProfile.js'
import { lookupInterfaceArt } from './pro.js'
import { fromTileNum } from './tile.js'
import { UIMode } from './uiMode.js'
import { $id, $qa, showv, hidev } from './uiDom.js'
import { dbg } from './logger.js'
import { assetUrl } from './modAssets.js'

// CE ref: elevator.cc — gauge sprite gaj000.png: 92×715, 13 rows (frames 0-12).
// Frame 0 = needle at bottom, frame 12 = needle at top.
// CE always spends ~276ms per gauge frame step regardless of elevator size.
const GAUGE_FRAME_H = 55 // 715 / 13
const GAUGE_FRAME_MS = 276 // CE: ~276ms per visible frame step

function gaugeFrameForFloor(floorIdx: number, levels: number): number {
    if (levels <= 1) {
        return 0
    }
    return Math.round((floorIdx * 12.0) / (levels - 1))
}

function setGaugeFrame(frame: number): void {
    const $g = $id('elevatorPositioner')
    $g.style.backgroundPositionY = -(frame * GAUGE_FRAME_H) + 'px'
}

function animateGauge(fromFloor: number, toFloor: number, levels: number, onDone: () => void): void {
    const fromFrame = gaugeFrameForFloor(fromFloor, levels)
    const toFrame = gaugeFrameForFloor(toFloor, levels)
    if (fromFrame === toFrame) {
        onDone()
        return
    }
    const step = fromFrame < toFrame ? 1 : -1
    const delay = Math.max(16, Math.round(GAUGE_FRAME_MS))
    let cur = fromFrame
    function tick(): void {
        cur += step
        setGaugeFrame(cur)
        if (cur === toFrame) {
            setTimeout(onDone, 200)
            return
        }
        setTimeout(tick, delay)
    }
    setTimeout(tick, delay)
}

// CE elevator.cc elevatorSelectLevel: Esc leaves without moving; a key from the elevator's
// gElevatorLevelLabels row (e.g. G / 1, 3 / 4 / 6) picks that floor. CE's toupper result is
// unused, so the labels match as typed (Shift+G for G).
let activeElevator: Elevator | null = null
export function elevatorKey(e: KeyboardEvent): boolean {
    if (!activeElevator) {
        return false
    }
    if (e.key === 'Escape') {
        uiElevatorDone()
        return true
    }
    if (e.key.length !== 1) {
        return false
    }
    const idx = activeElevator.levelLabels.slice(0, activeElevator.buttonCount).indexOf(e.key)
    if (idx === -1) {
        return false
    }
    $id('elevatorButton' + (idx + 1)).click()
    return true
}

/** The open elevator panel's floors (DH2 agent, src/agentApi.ts): map and elevation per button. */
export function elevatorFloors(): { mapID: number; level: number }[] | null {
    if (!activeElevator) {
        return null
    }
    return activeElevator.buttons
        .slice(0, activeElevator.buttonCount)
        .map((b) => ({ mapID: b.mapID, level: Number(b.level) || 0 }))
}

/** The open panel's floors (null: no panel). */
export function activeElevatorButtons(): Elevator['buttons'] | null {
    return activeElevator?.buttons ?? null
}

export function uiElevatorDone() {
    activeElevator = null
    uiState.uiMode = UIMode.none
    hidev($id('elevatorBox'))

    // flip all buttons to hidden
    for (const $elevatorButton of $qa('.elevatorButton')) {
        hidev($elevatorButton)
        $elevatorButton.onclick = null
    }
    hidev($id('elevatorLabel'))
}

// CE elevator.cc gElevatorSoundEffects[floors - 2][floors travelled] ("ERROR" slots: none)
const ELEVATOR_SOUNDS: (string | null)[][] = [
    ['elv1_1', 'elv1_1', null, null],
    ['elv1_2', 'elv1_2', 'elv1_1', null],
    ['elv1_3', 'elv1_3', 'elv2_3', 'elv1_1'],
]

/** CE elevator.cc elevatorSelectLevel for an elevator of `type` asked at `level` (scripts.cc
 *  scriptsRequestElevator: the stub's level, else gElevation), then scripts.cc
 *  scriptsHandleRequests (SCRIPT_REQUEST_ELEVATOR) for the floor picked. */
export function uiElevator(elevator: Elevator, type: number, level: number) {
    uiState.uiMode = UIMode.elevator
    activeElevator = elevator
    const art = lookupInterfaceArt(elevator.type)
    dbg('map', `[Elevator] art: ${art}`)
    dbg('map', `[Elevator] buttons: ${elevator.buttonCount}`)

    if (elevator.labels !== -1) {
        const labelArt = lookupInterfaceArt(elevator.labels)
        dbg('map', `[Elevator] label art: ${labelArt}`)

        const $elevatorLabel = $id('elevatorLabel')
        showv($elevatorLabel)
        $elevatorLabel.style.backgroundImage = `url('${assetUrl(labelArt + '.png')}')`
    }

    const $elevatorBox = $id('elevatorBox')
    showv($elevatorBox)
    $elevatorBox.style.backgroundImage = `url('${assetUrl(art + '.png')}')`

    // the floor the gauge starts on (CE's, not clamped: see ceElevatorStartLevel)
    const currentFloorIdx = (isDh1() ? f1ElevatorStartLevel : ceElevatorStartLevel)(type, world.gMap!.mapID, level)
    lastElevatorStart = currentFloorIdx
    setGaugeFrame(gaugeFrameForFloor(currentFloorIdx, elevator.buttonCount))

    // flip the buttons we need visible
    for (let i = 1; i <= elevator.buttonCount; i++) {
        const $elevatorButton = $id('elevatorButton' + i)
        showv($elevatorButton)
        $elevatorButton.onclick = () => {
            const targetFloorIdx = i - 1
            const mapID = elevator.buttons[targetFloorIdx].mapID
            const toLevel = Number(elevator.buttons[targetFloorIdx].level) || 0
            const tile = elevator.buttons[targetFloorIdx].tileNum
            const position = fromTileNum(tile)

            const proceed = (): void => {
                uiElevatorDone()
                elevatorArrive(mapID, toLevel, tile, position)
            }

            if (targetFloorIdx !== currentFloorIdx) {
                // CE elevator.cc elevatorSelectLevel: the travel sound by the car's floor count
                // and the floors travelled (gElevatorSoundEffects), before the gauge moves
                const sfx = ELEVATOR_SOUNDS[elevator.buttonCount - 2]?.[Math.abs(targetFloorIdx - currentFloorIdx)]
                lastElevatorSound = sfx ?? null
                if (sfx) {
                    services.audioEngine.playSfxByName(sfx)
                }
                // CE ref: elevator.cc — animate gauge needle before map load
                animateGauge(currentFloorIdx, targetFloorIdx, elevator.buttonCount, proceed)
            } else {
                lastElevatorSound = null
                proceed()
            }
        }
    }
}

// (for the elevator checker, src/elevatorcheck.ts: the last panel's start floor and travel sound)
export let lastElevatorStart = -1
export let lastElevatorSound: string | null = null

// CE scripts.cc: the elevator door pids (0x2000099, 0x20001A5, 0x20001D6)
const DOOR_PIDS = new Set([153, 421, 470])

/** CE scripts.cc scriptsHandleRequests, SCRIPT_REQUEST_ELEVATOR: on the same map and elevation the
 *  dude is only placed (reg_anim_clear, ROTATION_SE, _obj_attempt_placement); else the first
 *  elevator door within 4 hexes of him on his elevation is shut (frame 0, not open) before he goes
 *  — placed on the other elevation, or by a map transition facing SE. */
export function elevatorArrive(mapID: number, level: number, tile: number, position: Point): void {
    const map = world.gMap!
    const dude = world.player!
    const ROTATION_SE = 2
    const sameLevel = mapID === map.mapID && level === dude.elevation
    if (!sameLevel) {
        const door = map
            .getObjects(dude.elevation)
            .find(
                (o) =>
                    o.type === 'scenery' &&
                    DOOR_PIDS.has(o.pidID as number) &&
                    !!o.position &&
                    hexDistance(o.position, dude.position) <= 4,
            )
        if (door) {
            door.frame = 0
            door.open = false
        } else {
            dbg('map', "[Elevator] couldn't find old elevator doors")
        }
    }
    if (mapID !== map.mapID) {
        dbg('map', `[Elevator] → map ${mapID}, level ${level} @ (${position.x}, ${position.y})`)
        map.loadMapByID(mapID, position, level, ROTATION_SE)
        return
    }
    dude.clearAnim()
    dude.orientation = ROTATION_SE
    const placed = map.attemptPlacement(tile, level, 0)
    dbg('map', `[Elevator] → level ${level} @ tile ${placed}`)
    dude.move(fromTileNum(placed), undefined, true, false) // objectSetLocation: no spatial (AG38)
    if (level !== map.currentElevation) {
        map.changeElevationFaded(level, true)
    }
}
