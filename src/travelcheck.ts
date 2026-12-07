// The world map travel checker's in-page half (tools/travelcheck.mjs): a walk from a start to a
// destination (CE worldmap.cc wmPartyInitWalking), run frame by frame through walkFrame (the walk
// of one wmWorldMapFunc frame: wmPartyWalkingStep with the terrain counter and the walk masks, the
// car's extra steps and wmCarUseGas, running out of gas, wmMarkSubTileRadiusVisited,
// wmGameTimeIncrement with Pathfinder). The car, its fuel and upgrade GVARs, Pathfinder and
// Scout, the terrain counter and the time remainder are set first. The subtile states start
// unknown; the clock's queued events are held off while the walk runs. The CE reference is in
// tools/travelcheck.mjs; everything is put back.
import { world } from './state/world.js'
import * as GameTime from './gametime.js'
import { processTimeJump } from './gameTick.js'
import { getGlobalVars, setGlobalVar } from './globalVars.js'
import {
    deserializeSquareStates,
    endWalk,
    getCarAreaId,
    getCarFuel,
    getCurrentAreaId,
    getIsInCar,
    getPlayerWorldPos,
    getWorldmapPlayer,
    init as initWorldmap,
    NUM_SQUARES_X,
    NUM_SQUARES_Y,
    partyInitWalking,
    serializeSquareStates,
    setCarAreaId,
    setCarFuel,
    setCurrentAreaId,
    setInstantTravel,
    setIsInCar,
    setPlayerWorldPos,
    setWalkCounters,
    walkFrame,
    walkState,
    WORLDMAP_DISCOVERED,
    WORLDMAP_SEEN,
} from './worldmap/Worldmap.js'

export interface TravelCase {
    x: number
    y: number
    tx: number // the destination
    ty: number
    frames: number // at most
    car: boolean
    fuel: number
    gvars: Record<number, number> // the car upgrades
    pathfinder: number // ranks
    scout: boolean
    counter: number // _terrainCounter before the walk
    remainder: number // gGameTimeIncRemainder before the walk
}

export interface TravelResult {
    case: number
    error?: string
    frames?: number // walked
    path?: [number, number][] // the position after each frame
    end?: ReturnType<typeof walkState>
    ticks?: number // game time passed
    subtiles?: [number, number][] // [index y * 28 + x, 1 known / 2 visited] of every subtile no longer unknown
}

export function travelTry(cases: TravelCase[]): TravelResult[] {
    const p = world.player!
    if (!getWorldmapPlayer()) {
        initWorldmap()
    }
    const areas = Object.values(world.mapAreas ?? {}) as unknown as {
        worldPosition: { x: number; y: number }
        state: unknown
        visitedState: unknown
    }[]
    const keep = {
        perks: p.perks.slice(),
        time: world.gameTickTime,
        gvars: { ...(getGlobalVars() as Record<number, number>) },
        pos: getPlayerWorldPos(),
        car: getIsInCar(),
        fuel: getCarFuel(),
        area: getCurrentAreaId(),
        carArea: getCarAreaId(),
        squares: serializeSquareStates(),
        walk: walkState(),
        // running out of gas moves the CITY_CAR_OUT_OF_GAS area onto the party and makes it known
        areas: areas.map((a) => ({
            worldPosition: { ...a.worldPosition },
            state: a.state,
            visitedState: a.visitedState,
        })),
        known: new Set(world.knownAreas),
    }
    const unknown = new Array<number>(NUM_SQUARES_X * NUM_SQUARES_Y).fill(0)
    const out: TravelResult[] = []
    setInstantTravel(false)
    GameTime.setTimeJumpHandler(() => {}) // no timed events or midnights while the walks run
    try {
        cases.forEach((c, i) => {
            try {
                p.perks = [...new Array<string>(c.pathfinder).fill('Pathfinder'), ...(c.scout ? ['Scout'] : [])]
                for (const [g, v] of Object.entries(c.gvars)) {
                    setGlobalVar(Number(g), v)
                }
                deserializeSquareStates(unknown)
                setPlayerWorldPos(c.x, c.y)
                setIsInCar(c.car)
                setCarFuel(c.fuel)
                setCurrentAreaId(-1)
                setWalkCounters(c.counter, c.remainder)
                const t0 = world.gameTickTime
                partyInitWalking(c.tx, c.ty)
                const path: [number, number][] = []
                let frames = 0
                while (frames < c.frames && walkState().isWalking) {
                    walkFrame()
                    frames++
                    const s = walkState()
                    path.push([s.x, s.y])
                }
                const subtiles: [number, number][] = []
                ;(serializeSquareStates() ?? []).forEach((st, k) => {
                    // CE's numbering (wmSubTileGetVisitedState): DH2's SEEN is known (1), DISCOVERED visited (2)
                    if (st === WORLDMAP_SEEN) {
                        subtiles.push([k, 1])
                    } else if (st === WORLDMAP_DISCOVERED) {
                        subtiles.push([k, 2])
                    }
                })
                out.push({ case: i, frames, path, end: walkState(), ticks: world.gameTickTime - t0, subtiles })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        endWalk()
        GameTime.setTimeJumpHandler(processTimeJump)
        areas.forEach((a, k) => Object.assign(a, keep.areas[k]))
        world.knownAreas.clear()
        keep.known.forEach((id) => world.knownAreas.add(id))
        p.perks = keep.perks
        world.gameTickTime = keep.time
        const now = getGlobalVars() as Record<number, number>
        for (const [g, v] of Object.entries(keep.gvars)) {
            if (now[Number(g)] !== v) {
                setGlobalVar(Number(g), v)
            }
        }
        deserializeSquareStates(keep.squares)
        if (keep.pos) {
            setPlayerWorldPos(keep.pos.x, keep.pos.y)
        }
        setIsInCar(keep.car)
        setCarFuel(keep.fuel)
        setCurrentAreaId(keep.area)
        setCarAreaId(keep.carArea)
        setWalkCounters(keep.walk.terrainCounter, keep.walk.remainder)
    }
    return out
}
