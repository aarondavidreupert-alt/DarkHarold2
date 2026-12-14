// DH1's Fallout 1 world map rules and tables (src/worldmap/fo1/tables.ts, rules.ts). Expected values
// come from fallout1-ce (the vendored raw/fallout1-ce/src/game/worldmap.cc and worldmap_walkmask.cc);
// each test names the function.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
    F1_MAP_TOWN,
    F1_RANDOM_MAPS,
    F1_TOWN_HOTSPOTS,
    F1_SPECIAL_MAPS,
    f1WalkMask,
} from '../js/worldmap/fo1/tables.js'
import {
    F1TravelLine,
    f1CalcTimeAdder,
    f1EncounterHappens,
    f1InCity,
    f1InitWorldState,
    f1SpecialEncounter,
    f1TownMapFile,
    f1UpdateTownStatus,
    f1UpdateVisualArea,
    f1WalkBlocked,
} from '../js/worldmap/fo1/rules.js'

test('worldmap_walkmask.cc WALKMASK_MASK_DATA: the run-length copy gives back every byte', () => {
    const src = readFileSync(new URL('../raw/fallout1-ce/src/game/worldmap_walkmask.cc', import.meta.url), 'utf8')
    const body = src.slice(src.indexOf('WALKMASK_MASK_DATA'))
    const bytes = [...body.matchAll(/0x([0-9A-Fa-f]{2})/g)].map((m) => parseInt(m[1], 16))
    assert.equal(bytes.length, 1500 * 133)
    const mask = f1WalkMask()
    assert.deepEqual([...mask], bytes)
    // world_map: the bit 128 >> (x % 8) of byte [y][x / 8]; x from 1064 on is never blocked
    const i = bytes.findIndex((b) => b !== 0)
    const y = Math.trunc(i / 133)
    const x = (i % 133) * 8 + Math.clz32(bytes[i]) - 24
    assert.equal(f1WalkBlocked(mask, x, y), true)
    assert.equal(f1WalkBlocked(mask, 1064, y), false)
})

test('worldmap.cc tables: TownHotSpots, xlate_town_table, RandEnctNames, spcl_map_name', () => {
    assert.deepEqual(F1_TOWN_HOTSPOTS[0][0], { x: 202, y: 303, mapIndex: 0, map: 'V13ENT.MAP' })
    assert.equal(F1_TOWN_HOTSPOTS[0].length, 4) // VAULT 13: V13ENT + 3 × VAULT13
    assert.equal(F1_MAP_TOWN.length, 66)
    assert.equal(F1_MAP_TOWN[0], 1) // DESERT1 → TOWN_VAULT_15
    assert.deepEqual(F1_RANDOM_MAPS[2], ['CITY1.MAP', null, null])
    assert.equal(F1_SPECIAL_MAPS[2], 'USEDCAR.MAP')
})

test('worldmap.cc CalcTimeAdder: 60 + 60 · OD / 100 steps a day, Pathfinder 25 % less a step', () => {
    assert.deepEqual(f1CalcTimeAdder(0, 0), { wmapDay: 60, timeAdder: 14400 })
    assert.deepEqual(f1CalcTimeAdder(50, 0), { wmapDay: 90, timeAdder: 9600 })
    assert.deepEqual(f1CalcTimeAdder(100, 1), { wmapDay: 120, timeAdder: 5400 })
    assert.deepEqual(f1CalcTimeAdder(150, 0), { wmapDay: 120, timeAdder: 7200 }) // capped at 100
})

test("worldmap.cc world_move_step: the exe's line (error > dx) never reaches a shallow target's row", () => {
    const pos = { x: 0, y: 0 }
    const line = new F1TravelLine(pos, { x: 3, y: 1 })
    assert.equal(line.step(), false)
    assert.equal(line.step(), false)
    assert.equal(line.step(), false)
    assert.deepEqual(pos, { x: 3, y: 0 })
    assert.equal(line.step(), true) // line_index > deltaLineX: the end, nothing moved
    assert.deepEqual(pos, { x: 3, y: 0 })
    const steep = { x: 10, y: 10 }
    const down = new F1TravelLine(steep, { x: 10, y: 7 })
    while (!down.step()) {
        // walks up three rows
    }
    assert.deepEqual(steep, { x: 10, y: 7 })
})

test('worldmap.cc world_map: an encounter on 3d6 below 6 / 7 / 9 / 10 by the square, none in a town', () => {
    // WorldEcountChanceTable[0][3] = 3 (desert), [5][10] = 1
    assert.equal(f1EncounterHappens(9, 3 * 50 + 1, 1), true)
    assert.equal(f1EncounterHappens(10, 3 * 50 + 1, 1), false)
    assert.equal(f1EncounterHappens(6, 10 * 50 + 1, 5 * 50 + 1), true)
    assert.equal(f1EncounterHappens(7, 10 * 50 + 1, 5 * 50 + 1), false)
    // city_location VAULT 13 = (16, 1)
    assert.equal(f1InCity(16 * 50 + 25, 75), 0)
    assert.equal(f1EncounterHappens(3, 16 * 50 + 25, 75), false)
})

test('worldmap.cc world_map: special encounters — 3d6 − 5 + LK + 2 · Explorer ≥ 18, then d100 in SpclEncRange', () => {
    const rolls = (list) => () => list.shift()
    // 6 + 6 + 6 − 5 + 5 = 18; d100 35 → { 31, 50 } → index 1 (TALKCOW)
    assert.deepEqual(f1SpecialEncounter(rolls([6, 6, 6, 35]), 5, 0, 0), { index: 1, specials: 2 })
    // met already: the loop rolls again; 1 + 1 + 1 − 5 + 5 = 3 < 18: an ordinary encounter
    assert.deepEqual(f1SpecialEncounter(rolls([6, 6, 6, 35, 1, 1, 1]), 5, 0, 2), { index: -1, specials: 2 })
    // Explorer: 4 + 4 + 4 − 5 + 5 + 2 = 14; with LK 9: 18 → d100 100 → index 5
    assert.deepEqual(f1SpecialEncounter(rolls([4, 4, 4]), 5, 1, 0), { index: -1, specials: 0 })
    assert.deepEqual(f1SpecialEncounter(rolls([4, 4, 4, 100]), 9, 1, 0), { index: 5, specials: 32 })
    // all six met (63): none, whatever the roll
    assert.deepEqual(f1SpecialEncounter(rolls([6, 6, 6]), 10, 1, 63), { index: -1, specials: 63 })
})

test('worldmap.cc init_world_map / UpdVisualArea: Vault 13 visited, its neighbours seen; Scout two rings', () => {
    const s = f1InitWorldState()
    assert.deepEqual(
        { x: s.x, y: s.y, town: s.town, section: s.section, firstVisit: s.firstVisit },
        {
            x: 825,
            y: 75,
            town: 0,
            section: 1,
            firstVisit: 1,
        },
    )
    f1UpdateVisualArea(s, false)
    assert.equal(s.grid[1][16], 2)
    assert.deepEqual([s.grid[0][15], s.grid[0][17], s.grid[2][16], s.grid[2][18]], [1, 1, 1, 0])
    const scout = f1InitWorldState()
    f1UpdateVisualArea(scout, true)
    assert.deepEqual([scout.grid[3][18], scout.grid[3][19]], [1, 0])
    // OceanSeeXTable[10] = 2: at column 2 of row 10 the sea west of it is visited too
    const coast = f1InitWorldState()
    coast.x = 2 * 50 + 10
    coast.y = 10 * 50 + 10
    f1UpdateVisualArea(coast, false)
    assert.deepEqual([coast.grid[10][0], coast.grid[10][1], coast.grid[10][2]], [2, 2, 2])
})

test("worldmap.cc UpdateTownStatus: cityXgvar marks a town known, Vault 13's levels open after day 1", () => {
    const s = f1InitWorldState()
    const gvars = { 70: 1, 562: 0, 563: 5 } // VAULT 15 known (cityXgvar 70), its entrance 1 (ElevXgvar 563)
    f1UpdateTownStatus(s, (n) => gvars[n] ?? 0, 100)
    assert.equal(s.firstVisit & 2, 2)
    assert.equal(s.grid[1][25], 1) // city_location VAULT 15 = (25, 1)
    assert.deepEqual(s.known[1].slice(0, 4), [1, 1, 0, 0])
    assert.deepEqual(s.known[0].slice(0, 4), [1, 0, 0, 0])
    f1UpdateTownStatus(s, (n) => gvars[n] ?? 0, 864000)
    assert.deepEqual(s.known[0].slice(0, 4), [1, 1, 1, 1])
})

test('worldmap.cc LoadTownMap: the craters once the Master or the vats are blown up', () => {
    const blown = (n) => (n === 18 || n === 17 ? 1 : 0) // GVAR_MASTER_BLOWN, GVAR_VATS_BLOWN
    const cathedral = F1_TOWN_HOTSPOTS[11][0].map
    assert.deepEqual(f1TownMapFile(cathedral, 3, blown), { file: 'CHILDEAD.MAP', mapIndex: 0 })
    assert.deepEqual(f1TownMapFile(F1_TOWN_HOTSPOTS[8][0].map, 0, blown), { file: 'MBDEAD.MAP', mapIndex: 0 })
    assert.deepEqual(f1TownMapFile('V13ENT.MAP', 0, blown), { file: 'V13ENT.MAP', mapIndex: 0 })
    assert.deepEqual(
        f1TownMapFile(cathedral, 3, () => 0),
        { file: cathedral, mapIndex: 3 },
    )
})
