// The car-on-the-map checker's in-page half (tools/carcheck.mjs). The car on a local map is the town
// scripts' business, as in CE: the map script creates it (create_object_sid PID_DRIVABLE_CAR, sid
// 304) when car_current_town (metarule 30) is the map's load area, the trunk (zicrtrnk, in the
// party) parks next to it, and the car's use_p_proc calls give_car_to_party (metarule 31). Per case
// the party arrives the way CE's world map lets it out of the car (worldmap.cc wmWorldMapFunc:
// isInCar off, currentCarAreaId = the area), with the trunk in the party, GVAR_PLAYER_GOT_CAR set
// GVAR_CAR_PLACED_TILE 0 and the Den's car-driven flag; the map is loaded fresh (not a saved game). Reported: the cars,
// blockers and trunk on the map, GVAR_CAR_PLACED_TILE, and what using the car does with the case's
// fuel (in the car, the world map open, the out-of-gas area, the message). Everything is put back as
// far as a map change allows: the checker reloads the start map afterwards.
import { world } from './state/world.js'
import { uiState } from './state/uiState.js'
import { UIMode } from './uiMode.js'
import type { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { getGlobalVar, setGlobalVar } from './globalVars.js'
import { toTileNum } from './tile.js'
import { uiPort } from './uiPort.js'
import * as Worldmap from './worldmap.js'
import { $id } from './uiDom.js'

const PID_DRIVABLE_CAR = 0x020003f1
const PID_CAR_TRUNK = 455
const PID_BLOCKING_HEX = 0x2000043
const GVAR_PLAYER_GOT_CAR = 18
const GVAR_CAR_PLACED_TILE = 633
const GVAR_DEN_FLAG_3 = 447
const CITY_CAR_OUT_OF_GAS = 21

export interface CarCase {
    map: string
    area: number // the area the party arrives in (currentCarAreaId)
    fuel: number
}

export interface CarObj {
    tile: number
    elevation: number
    visible?: boolean
    sid?: number
}

export interface CarResult {
    case: number
    error?: string
    loaded?: boolean
    script?: string // the map's script
    playerElevation?: number
    cars?: CarObj[]
    blockers?: CarObj[]
    trunk?: CarObj | null // the trunk object (null: not on the map)
    trunkBefore?: CarObj // the trunk before the map enter (it keeps its tile across maps)
    trunkInParty?: boolean
    placedTile?: number // GVAR_CAR_PLACED_TILE after the map enter
    carArea?: number // metarule 30 after the map enter
    // using the (first) car
    useRc?: boolean
    inCar?: boolean
    worldmapOpen?: boolean
    fuelAfter?: number
    outOfGasVisited?: number
    message?: string // the last line of the message window, if the use added one
}

function objectsOf(pid: number): Obj[] {
    const out: Obj[] = []
    world.gMap!.objects!.forEach((level) => {
        for (const o of level) {
            if (o.pid === pid) {
                out.push(o)
            }
        }
    })
    return out
}

function where(o: Obj): CarObj {
    return {
        tile: toTileNum(o.position),
        elevation: o.elevation,
        visible: ((o.flags ?? 0) & 0x1) === 0, // OBJECT_HIDDEN
        sid: (o as { _script?: { scriptID?: number } })._script?.scriptID,
    }
}

function lastLogLine(): { seq: number; text: string } {
    const li = $id('displayLog')?.lastElementChild as HTMLElement | null
    return { seq: Number(li?.dataset.seq ?? -1), text: li?.textContent?.replace(/^•/, '') ?? '' }
}

/** `enterMap` is dh2check.enterMap (src/autocheck.ts), passed in by the runner to keep the import graph flat. */
export async function carTry(
    c: CarCase,
    index: number,
    enterMap: (name: string, settleMs?: number) => Promise<boolean>,
): Promise<CarResult> {
    const p = world.player!
    const party = world.gParty!
    try {
        // the trunk travels in the party (zicrtrnk party_adds itself)
        let trunk = party.getPartyMembers().find((m: Obj) => m.pid === PID_CAR_TRUNK) as Obj | undefined
        if (!trunk) {
            trunk = createObjectWithPID(PID_CAR_TRUNK, 920)
            party.addPartyMember(trunk as Critter)
        }
        const trunkBefore = where(trunk)
        setGlobalVar(GVAR_PLAYER_GOT_CAR, 1)
        setGlobalVar(GVAR_CAR_PLACED_TILE, 0)
        // the Den's "car driven" flag (zsdrvcar use_p_proc sets it), so denbus1 / denbus2 place the car
        setGlobalVar(GVAR_DEN_FLAG_3, getGlobalVar(GVAR_DEN_FLAG_3) | 0x8000)
        // CE wmWorldMapFunc entering an area in the car: isInCar = false, currentCarAreaId = area
        Worldmap.setIsInCar(false)
        Worldmap.setCarAreaId(c.area)
        Worldmap.setCarFuel(c.fuel)
        const loaded = await enterMap(c.map, 800)
        const out: CarResult = { case: index, loaded, trunkBefore }
        if (!loaded) {
            return out
        }
        const cars = objectsOf(PID_DRIVABLE_CAR)
        const trunks = objectsOf(PID_CAR_TRUNK)
        out.script = (world.gMap!.mapScript as { scriptName?: string } | null)?.scriptName
        out.playerElevation = p.elevation
        out.cars = cars.map(where)
        out.blockers = objectsOf(PID_BLOCKING_HEX).map(where)
        out.trunk = trunks.length ? where(trunks[0]) : null
        out.trunkInParty = party.getPartyMembers().some((m: Obj) => m.pid === PID_CAR_TRUNK)
        out.placedTile = getGlobalVar(GVAR_CAR_PLACED_TILE)
        out.carArea = Worldmap.getCarAreaId()
        if (cars.length) {
            const before = lastLogLine()
            out.useRc = (cars[0] as unknown as { use(who?: Critter): boolean }).use(p)
            out.inCar = Worldmap.getIsInCar()
            out.worldmapOpen = uiState.uiMode === UIMode.worldMap
            out.fuelAfter = Worldmap.getCarFuel()
            out.outOfGasVisited = world.mapAreas?.[CITY_CAR_OUT_OF_GAS]?.visitedState ?? -1
            const after = lastLogLine()
            out.message = after.seq !== before.seq ? after.text : undefined
            if (out.worldmapOpen) {
                uiPort.uiCloseWorldMap()
            }
            Worldmap.setIsInCar(false)
        }
        return out
    } catch (e) {
        return { case: index, error: String((e as Error)?.stack ?? e) }
    }
}
