// Fallout 1's world map rules and state (DH1): fallout1-ce worldmap.cc as pure functions on a plain
// state object — the travel line, its time, the encounter rolls, what the party sees, which towns
// and entrances are known. The window and the game hooks are src/worldmap/fo1/F1Worldmap.ts and
// src/uiWorldmapF1.ts. Node-safe: only the tables.

import {
    F1_CITY_GVAR,
    F1_CITY_LOCATION,
    F1_ENCOUNTER_CHANCE,
    F1_ENTRANCE_GVARS,
    F1_OCEAN_SEE_X,
    F1_SPECIAL_RANGES,
    F1_TERRAIN,
    F1_TOWN_BROTHERHOOD,
    F1_TOWN_CATHEDRAL,
    F1_TOWN_COUNT,
    F1_TOWN_HOTSPOTS,
    F1_TOWN_MILITARY_BASE,
    F1_TOWN_SPECIAL_12,
    F1_TOWN_SPECIAL_13,
    F1_TOWN_SPECIAL_14,
    F1_TOWN_VAULT_13,
    F1_WM_COLUMNS,
    F1_WM_ROWS,
    F1_WM_SQUARE,
} from './tables.js'

/** fallout1-ce game_vars.h */
export const F1_GVAR_VATS_BLOWN = 17
export const F1_GVAR_MASTER_BLOWN = 18
export const F1_GVAR_LOAD_MAP_INDEX = 32
export const F1_GVAR_COUNTDOWN_TO_DESTRUCTION = 55
export const F1_GVAR_WORLD_TERRAIN = 65
export const F1_GVAR_VATS_COUNTDOWN = 147
export const F1_GVAR_PLAYER_REPUTATION = 155 // GVAR_PLAYER_REPUATION
export const F1_GVAR_DESTROY_MASTER_4 = 308
export const F1_GVAR_DESTROY_MASTER_5 = 309

/** What save_world_map writes (worldmap.cc): WorldGrid (0 unseen, 1 seen, 2 visited), TwnSelKnwFlag
 *  (15 town maps × 7 entrances), first_visit_flag (a bit per town, set once entered or known),
 *  encounter_specials (a bit per special encounter met), our_town / our_section, the position. */
export interface F1WorldState {
    grid: number[][]
    known: number[][]
    firstVisit: number
    specials: number
    town: number
    section: number
    x: number
    y: number
}

/** The centre of a town's square (TargetTown / init_world_map without the random offset). */
export function f1TownCentre(town: number): { x: number; y: number } {
    const [column, row] = F1_CITY_LOCATION[town]
    return { x: F1_WM_SQUARE * column + F1_WM_SQUARE / 2, y: F1_WM_SQUARE * row + F1_WM_SQUARE / 2 }
}

/** worldmap.cc init_world_map: nothing seen, the party at Vault 13 (town 0, section 1), Vault 13
 *  known with its first entrance. */
export function f1InitWorldState(): F1WorldState {
    const start = f1TownCentre(F1_TOWN_VAULT_13)
    const known = Array.from({ length: 15 }, () => new Array<number>(7).fill(0))
    known[F1_TOWN_VAULT_13][0] = 1
    return {
        grid: Array.from({ length: F1_WM_ROWS }, () => new Array<number>(F1_WM_COLUMNS).fill(0)),
        known,
        firstVisit: 1,
        specials: 0,
        town: 0,
        section: 1,
        x: start.x,
        y: start.y,
    }
}

/** worldmap.cc InCity: the town whose square holds the point, else -1. */
export function f1InCity(x: number, y: number): number {
    const column = Math.trunc(x / F1_WM_SQUARE)
    const row = Math.trunc(y / F1_WM_SQUARE)
    return F1_CITY_LOCATION.findIndex(([c, r]) => c === column && r === row)
}

/** WorldTerraTable at a point. */
export function f1TerrainAt(x: number, y: number): number {
    return F1_TERRAIN[Math.trunc(y / F1_WM_SQUARE)]?.[Math.trunc(x / F1_WM_SQUARE)] ?? 0
}

/** worldmap.cc CalcTimeAdder: steps per travelled day 60 + 60 · min(Outdoorsman, 100) / 100, ticks per
 *  step 864000 / that, 25 % less per Pathfinder rank (float, truncated as the exe does). */
export function f1CalcTimeAdder(outdoorsman: number, pathfinder: number): { wmapDay: number; timeAdder: number } {
    const f = Math.fround
    const skill = Math.min(outdoorsman, 100)
    const wmapDay = Math.trunc(f(f(f(skill / 100) * 60) + 60))
    let timeAdder = Math.trunc(f(864000 / wmapDay))
    timeAdder = Math.trunc(timeAdder * (1 - pathfinder * 0.25))
    return { wmapDay, timeAdder }
}

/** worldmap.cc world_move_init / world_move_step: the Bresenham line from the position to the target. */
export class F1TravelLine {
    oldX = 0
    oldY = 0
    private dx = 0
    private dy = 0
    private incX = 1
    private incY = 1
    private error = 0
    private index = 0

    constructor(
        public pos: { x: number; y: number },
        public target: { x: number; y: number },
    ) {
        this.oldX = pos.x
        this.oldY = pos.y
        this.dx = target.x - pos.x
        this.dy = target.y - pos.y
        if (this.dx < 0) {
            this.incX = -1
            this.dx = -this.dx
        }
        if (this.dy < 0) {
            this.incY = -1
            this.dy = -this.dy
        }
    }

    /** One step along the line; true at its end (world_move_step returns 1, nothing moved). */
    step(): boolean {
        this.oldX = this.pos.x
        this.oldY = this.pos.y
        if (this.dx <= this.dy) {
            if (++this.index > this.dy) {
                return true
            }
            this.error += this.dx
            if (this.error > 0) {
                this.error -= this.dy
                this.pos.x += this.incX
            }
            this.pos.y += this.incY
        } else {
            if (++this.index > this.dx) {
                return true
            }
            this.error += this.dy
            if (this.error > this.dx) {
                this.error -= this.dx
                this.pos.y += this.incY
            }
            this.pos.x += this.incX
        }
        return false
    }
}

/** world_map: a step onto a set bit of WALKMASK_MASK_DATA (x below 1064, y above 0) is undone. */
export function f1WalkBlocked(mask: Uint8Array, x: number, y: number): boolean {
    if (x >= 1064 || y <= 0) {
        return false
    }
    return ((0x80 >> (x % 8)) & mask[y * 133 + Math.trunc(x / 8)]) !== 0
}

/** world_map, once a travelled day outside a town: 3d6 below 6 / 7 / 9 / 10 by the square's level. */
export function f1EncounterHappens(roll3d6: number, x: number, y: number): boolean {
    if (f1InCity(x, y) !== -1) {
        return false
    }
    const level = F1_ENCOUNTER_CHANCE[Math.trunc(y / F1_WM_SQUARE)]?.[Math.trunc(x / F1_WM_SQUARE)] ?? 0
    return roll3d6 < [6, 7, 9, 10][level]
}

/** world_map, after an encounter: 3d6 − 5 + LK + 2 · Explorer of 18 or more (and not all six met)
 *  picks a special by d100 (SpclEncRange); one met already gives another try, until a roll falls below
 *  18. Returns the special's index (-1: an ordinary encounter) and the new encounter_specials. */
export function f1SpecialEncounter(
    roll: (lo: number, hi: number) => number,
    luck: number,
    explorer: number,
    specials: number,
): { index: number; specials: number } {
    for (;;) {
        const chance = roll(1, 6) + roll(1, 6) + roll(1, 6) - 5 + luck + 2 * explorer
        if (chance < 18 || specials === 63) {
            return { index: -1, specials }
        }
        const d100 = roll(1, 100)
        for (let i = 0; i < 6; i++) {
            const [start, end] = F1_SPECIAL_RANGES[i]
            if (d100 >= start && d100 <= end) {
                if ((specials & (1 << i)) !== 0) {
                    break
                }
                return { index: i, specials: specials | (1 << i) }
            }
        }
    }
}

/** worldmap.cc UpdVisualArea: the square visited (2), its neighbours seen (1) — two rings with Scout;
 *  on a row's coast (column ≤ OceanSeeXTable) the sea west of it counts as visited. As the exe: a
 *  column off the west edge drops the first offset for the rows after it, one off the east the last. */
export function f1UpdateVisualArea(state: F1WorldState, scout: boolean): void {
    const column = Math.trunc(state.x / F1_WM_SQUARE)
    const row = Math.trunc(state.y / F1_WM_SQUARE)
    state.grid[row][column] = 2
    const reach = scout ? 2 : 1
    const size = 2 * reach + 1
    let first = 0
    let last = size
    for (let r = 0; r < size; r++) {
        const y = row + r - reach
        if (y >= F1_WM_ROWS) {
            break
        }
        if (y < 0) {
            continue
        }
        for (let c = first; c < last; c++) {
            const x = column + c - reach
            if (x < 0) {
                first++
            } else if (x >= F1_WM_COLUMNS) {
                last--
            } else if (state.grid[y][x] !== 2) {
                state.grid[y][x] = 1
            }
        }
    }
    if (column <= F1_OCEAN_SEE_X[row]) {
        for (let x = 0; x < F1_OCEAN_SEE_X[row]; x++) {
            state.grid[row][x] = 2
        }
    }
}

/** worldmap.cc UpdateTownStatus: the entrances known from ElevXgvar, a town known from cityXgvar (its
 *  square seen, entered once, entrance 0); Vault 13's other entrances only after the first day; the
 *  crater maps (12, 13) once the Cathedral / Military Base was known or blown up, 14 with the
 *  Brotherhood's lower levels. */
export function f1UpdateTownStatus(state: F1WorldState, gvar: (n: number) => number, gameTime: number): void {
    for (let city = 1; city < F1_TOWN_COUNT; city++) {
        for (let entrance = 0; entrance < 7; entrance++) {
            const g = F1_ENTRANCE_GVARS[city][entrance]
            if (g === 0) {
                break
            }
            state.known[city][entrance] = gvar(g) !== 0 ? 1 : 0
        }
        if (gvar(F1_CITY_GVAR[city]) === 1) {
            const [c, r] = F1_CITY_LOCATION[city]
            if (state.grid[r][c] === 0) {
                state.grid[r][c] = 1
            }
            state.firstVisit |= 1 << city
            state.known[city][0] = 1
        }
    }
    const afterFirstDay = Math.trunc(gameTime / 864000) !== 0 ? 1 : 0
    state.known[F1_TOWN_VAULT_13] = [1, afterFirstDay, afterFirstDay, afterFirstDay, ...state.known[0].slice(4)]
    const k = state.known
    if (gvar(F1_GVAR_MASTER_BLOWN) !== 0 || k[F1_TOWN_CATHEDRAL][0] || k[F1_TOWN_CATHEDRAL][1]) {
        k[F1_TOWN_SPECIAL_12][0] = 1
    }
    if (gvar(F1_GVAR_VATS_BLOWN) !== 0 || k[F1_TOWN_MILITARY_BASE].slice(0, 5).some((v) => v)) {
        k[F1_TOWN_SPECIAL_13][0] = 1
    }
    if (k[F1_TOWN_BROTHERHOOD].slice(1, 5).some((v) => v)) {
        k[F1_TOWN_SPECIAL_14][0] = 1
    }
}

/** worldmap.cc TargetTown: the town's centre, up to 16 px off each way (roll_random(0, 16), then a
 *  coin for the sign; x first). */
export function f1TargetTown(town: number, roll: (lo: number, hi: number) => number): { x: number; y: number } {
    const t = f1TownCentre(town)
    let offset = roll(0, 16)
    t.x += roll(0, 1) ? offset : -offset
    offset = roll(0, 16)
    t.y += roll(0, 1) ? offset : -offset
    return t
}

/** worldmap.cc LoadTownMap: with the Master blown up the Cathedral's entrance loads CHILDEAD, with the
 *  vats any Military Base entrance MBDEAD (entrance 0). */
export function f1TownMapFile(
    file: string,
    mapIndex: number,
    gvar: (n: number) => number,
): { file: string; mapIndex: number } {
    if (gvar(F1_GVAR_MASTER_BLOWN) !== 0 && file === F1_TOWN_HOTSPOTS[F1_TOWN_CATHEDRAL][0].map) {
        return { file: 'CHILDEAD.MAP', mapIndex: 0 }
    }
    if (
        gvar(F1_GVAR_VATS_BLOWN) !== 0 &&
        F1_TOWN_HOTSPOTS[F1_TOWN_MILITARY_BASE].slice(0, 5).some((h) => h.map === file)
    ) {
        return { file: 'MBDEAD.MAP', mapIndex: 0 }
    }
    return { file, mapIndex }
}

/** worldmap.cc RegTMAPsels: the town map shown for a town (the craters once blown up) and its known
 *  entrances, each with its index in TownHotSpots (tcode_xref). */
export function f1TownMapEntrances(
    state: F1WorldState,
    town: number,
    gvar: (n: number) => number,
): { mapTown: number; labelMode: 0 | 1 | 2; entrances: number[] } {
    let mapTown = town
    let labelMode: 0 | 1 | 2 = 0
    if (town === F1_TOWN_CATHEDRAL && gvar(F1_GVAR_MASTER_BLOWN) !== 0) {
        mapTown = F1_TOWN_SPECIAL_12
        labelMode = 1
    } else if (town === F1_TOWN_MILITARY_BASE && gvar(F1_GVAR_VATS_BLOWN) !== 0) {
        mapTown = F1_TOWN_SPECIAL_13
        labelMode = 2
    }
    const entrances: number[] = []
    F1_TOWN_HOTSPOTS[mapTown].forEach((_h, i) => {
        if (state.known[mapTown][i]) {
            entrances.push(i)
        }
    })
    return { mapTown, labelMode, entrances }
}
