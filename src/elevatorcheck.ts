// The elevator checker's in-page half (tools/elevatorcheck.mjs): on a map with elevators, the dude
// is put next to an elevator stub (or anywhere, for an elevator asked by type) on an elevation, a
// script's metarule(METARULE_ELEVATOR) request runs (scripting.ts requestElevator), and a floor
// button is pressed. Reported: the panel's start floor and travel sound, then where the dude ends up
// (tile, elevation, rotation) or the map transition asked, and the elevator doors on his elevation
// before and after — for CE elevator.cc elevatorSelectLevel and scripts.cc scriptsHandleRequests.
import { world } from './state/world.js'
import { services } from './state/services.js'
import { enterMap } from './autocheck.js'
import { requestElevator } from './scripting.js'
import * as UiElevator from './uiElevator.js'
import { fromTileNum, toTileNum } from './tile.js'
import type { Obj } from './object.js'
import type { Point } from './geometry.js'

export interface ElevatorCase {
    elevation: number
    stubTile: number // the stub the request finds (-1: none, the type asked)
    type: number // the type the script asks (a stub's wins)
    button: number // 0-based floor button
    dudeTile: number // where the dude stands when it asks
}

export interface ElevatorDoor {
    index: number // in the elevation's object list
    tile: number
    open: boolean
    frame: number
}

export interface ElevatorResult {
    case: number
    error?: string
    mapID?: number
    start?: number
    sound?: string | null
    transition?: { mapID: number; tile: number; level: number; rotation: number | undefined } | null
    tile?: number
    elevation?: number
    rotation?: number
    blocked?: boolean // the floor's tile was taken (CE _obj_attempt_placement moves him on)
    doorsBefore?: ElevatorDoor[]
    doorsAfter?: ElevatorDoor[]
}

const DOOR_PIDS = new Set([153, 421, 470])

function doors(elevation: number): ElevatorDoor[] {
    const out: ElevatorDoor[] = []
    world.gMap!.getObjects(elevation).forEach((o: Obj, index: number) => {
        if (o.type === 'scenery' && DOOR_PIDS.has(o.pidID as number) && o.position) {
            out.push({ index, tile: toTileNum(o.position), open: !!o.open, frame: o.frame ?? 0 })
        }
    })
    return out
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function elevatorTry(map: string, cases: ElevatorCase[]): Promise<ElevatorResult[] | string> {
    if (!(await enterMap(map, 500))) {
        return 'map did not load'
    }
    const gMap = world.gMap!
    const dude = world.player!
    const out: ElevatorResult[] = []
    const audio = services.audioEngine as unknown as { playSfxByName: (n: string) => void }
    const keepSfx = audio.playSfxByName
    const keepLoad = gMap.loadMapByID
    let transition: ElevatorResult['transition']
    audio.playSfxByName = () => {}
    gMap.loadMapByID = ((mapID: number, position?: Point, level?: number, rotation?: number) => {
        transition = { mapID, tile: position ? toTileNum(position) : -1, level: level ?? 0, rotation }
    }) as typeof gMap.loadMapByID
    try {
        for (let i = 0; i < cases.length; i++) {
            const c = cases[i]
            try {
                transition = null
                if (world.currentElevation !== c.elevation) {
                    gMap.changeElevation(c.elevation, true)
                }
                dude.clearAnim()
                dude.move(fromTileNum(c.dudeTile), undefined, true, false)
                dude.orientation = 0
                // (doors as the map has them: some open, to see which one is shut)
                for (const d of doors(c.elevation)) {
                    const o = gMap.getObjects(c.elevation)[d.index]
                    o.open = true
                    o.frame = 1
                }
                const doorsBefore = doors(c.elevation)
                // the request's script object: a probe on the stub's tile, else the dude's
                const self = {
                    position: fromTileNum(c.stubTile >= 0 ? c.stubTile : c.dudeTile),
                    elevation: c.elevation,
                }
                requestElevator(self as unknown as Obj, c.type)
                await sleep(20)
                const start = UiElevator.lastElevatorStart
                const button = document.getElementById('elevatorButton' + (c.button + 1))
                if (!button) {
                    throw new Error('no elevator button ' + (c.button + 1))
                }
                const desc = UiElevator.activeElevatorButtons()?.[c.button]
                const tileWas = desc ? gMap.blockingObjectAt(desc.tileNum, desc.level, 0, null) !== null : false
                button.click()
                // the gauge: up to 12 frames of 276 ms, then 200 ms
                for (let t = 0; t < 60 && UiElevator.activeElevatorButtons() !== null; t++) {
                    await sleep(100)
                }
                await sleep(50)
                out.push({
                    case: i,
                    mapID: gMap.mapID,
                    start,
                    sound: UiElevator.lastElevatorSound,
                    transition,
                    tile: toTileNum(dude.position),
                    elevation: dude.elevation,
                    rotation: dude.orientation,
                    blocked: tileWas,
                    doorsBefore,
                    doorsAfter: doors(c.elevation),
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
                UiElevator.uiElevatorDone()
            }
        }
    } finally {
        audio.playSfxByName = keepSfx
        gMap.loadMapByID = keepLoad
    }
    return out
}
