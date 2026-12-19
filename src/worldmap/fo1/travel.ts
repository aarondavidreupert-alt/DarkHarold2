// Fallout 1's world map state and the travel that happens without the window (DH1): fallout1-ce
// worldmap.cc init_world_map / save_world_map / load_world_map (the state), worldmap_script_jump
// (map.cc map_check_state after a map change, CheckEvents after an explosion) and party.cc
// partyMemberRestingHeal (a travelled day). The window is src/worldmap/fo1/F1Worldmap.ts.

import { world } from '../../state/world.js'
import * as GameTime from '../../gametime.js'
import { randomBetween } from '../../random.js'
import { drawHP } from '../../hudRefresh.js'
import { dbg } from '../../logger.js'
import { F1_MAP_TOWN, F1_TOWN_COUNT } from './tables.js'
import {
    F1TravelLine,
    F1WorldState,
    f1CalcTimeAdder,
    f1InCity,
    f1InitWorldState,
    f1TargetTown,
    f1TerrainAt,
} from './rules.js'

/** The world map's saved state (worldmap.cc WorldGrid, TwnSelKnwFlag, first_visit_flag, ...). */
export let f1World: F1WorldState = f1InitWorldState()

/** worldmap.cc init_world_map (game.cc game_init / game_reset). */
export function f1WorldReset(): void {
    f1World = f1InitWorldState()
}

/** worldmap.cc save_world_map: a copy for the save. */
export function f1WorldSave(): F1WorldState {
    return JSON.parse(JSON.stringify(f1World))
}

/** worldmap.cc load_world_map (a save from before DH1 Phase 4 has none: the new game's state). */
export function f1WorldLoad(saved: F1WorldState | undefined): void {
    f1World = saved ? JSON.parse(JSON.stringify(saved)) : f1InitWorldState()
}

/** worldmap.cc xlate_mapidx_to_town */
export function f1MapTown(mapIndex: number): number {
    return mapIndex >= 0 && mapIndex < F1_MAP_TOWN.length ? F1_MAP_TOWN[mapIndex] : -1
}

export const f1Roll = (lo: number, hi: number): number => randomBetween(lo, hi)

/** party.cc partyMemberRestingHeal(hours): every party member (the dude is the first) gains its
 *  Healing Rate once per 3 hours (critter_adjust_hits: up to its Max HP). */
export function f1PartyRestingHeal(hours: number): void {
    const times = Math.trunc(hours / 3)
    if (times === 0) {
        return
    }
    for (const c of world.gParty?.getPartyMembersAndPlayer() ?? [world.player]) {
        if (!c || c.type !== 'critter' || c.dead) {
            continue
        }
        const max = c.getStat('Max HP')
        c.stats.setBase('HP', Math.min(max, c.getStat('HP') + times * c.getStat('Healing Rate')))
    }
    if (world.player) {
        drawHP(world.player.getStat('HP'))
    }
}

/** The dude's travel speed (worldmap.cc CalcTimeAdder). */
export function f1TimeAdder(): { wmapDay: number; timeAdder: number } {
    const p = world.player
    const pathfinder = p?.perks.filter((n: string) => n === 'Pathfinder').length ?? 0
    return f1CalcTimeAdder(p?.getSkill('Outdoorsman') ?? 0, pathfinder)
}

/** worldmap.cc worldmap_script_jump: the party walks to the town at once, the time passing with
 *  each step as on the world map (a mountain step every other turn; in a town an extra step every
 *  fourth, and no time — as the exe), healing every travelled day; no walk mask, no encounters.
 *  The exe adds the time with inc_game_time and its queue runs at the next turn of the game loop;
 *  DH1 advances the clock a step at a time (GameTime.advanceTicks), its events running as they
 *  come due. */
export function f1ScriptJump(city: number): void {
    if (city < 0 || city >= F1_TOWN_COUNT || f1InCity(f1World.x, f1World.y) === city) {
        return
    }
    const line = new F1TravelLine(f1World, f1TargetTown(city, f1Roll))
    const { wmapDay, timeAdder } = f1TimeAdder()
    dbg('worldmap', `[F1 worldmap] script jump to town ${city}`)
    let mile = 0
    let counter = 0
    let done = false
    while (!done) {
        switch (f1TerrainAt(f1World.x, f1World.y)) {
            case 1:
                counter--
                if (counter <= 0) {
                    counter = 2
                    done = line.step()
                }
                GameTime.advanceTicks(timeAdder)
                break
            case 2:
                done = line.step()
                counter--
                if (counter <= 0 && !done) {
                    counter = 4
                    done = line.step()
                }
                break
            default:
                done = line.step()
                counter = 0
                GameTime.advanceTicks(timeAdder)
                break
        }
        if (++mile >= wmapDay) {
            mile = 0
            f1PartyRestingHeal(24)
        }
    }
}
