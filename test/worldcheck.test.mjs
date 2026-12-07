// tools/worldcheck.mjs (the world map checker's CE reference) against fallout2-ce, worked out by hand
// from the CE function named in each test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseTableEntry, evalCond, readCeWorld, expect } from '../tools/worldcheck.mjs'

const mapIdx = (name) => ({ 'special bridge encounter': 7, 'desert encounter 1': 0 })[name] ?? -1
const isType = (name) => ['player', 'raiders', 'special1'].includes(name)

test('"Special" not followed by "Enc:": the condition is never read (worldmap.cc wmParseEncounterTableIndex)', () => {
    // "special" consumes 8 characters, wmParseEncounterSubEncStr fails on "if(..." → the loop breaks
    const e = parseTableEntry('Chance:1%,Special,If(Player(Level) > 3)', mapIdx, isType)
    assert.equal(e.chance, 1)
    assert.equal(e.special, true)
    assert.deepEqual(e.cond.entries, [])
})

test('counter, map, encounter and an AND condition (wmParseConditional / wmParseSubConditional)', () => {
    const e = parseTableEntry(
        'Chance:1%,Counter:1,Special,Map:Special Bridge Encounter,Enc:Special1, If(Player(Level) > 9) And If(Global(605) < 1)',
        mapIdx,
        isType,
    )
    assert.deepEqual(
        { chance: e.chance, counter: e.counter, special: e.special, map: e.map },
        { chance: 1, counter: 1, special: true, map: 7 },
    )
    // operators: wmConditionalOpStrs "_", "==", "!=", "<", ">" → > is 4, < is 3
    assert.deepEqual(e.cond.entries, [
        { type: 'player', op: 4, param: 0, value: 9 },
        { type: 'global', op: 3, param: 605, value: 1 },
    ])
    assert.deepEqual(e.cond.logic, ['and', undefined])
    // an unknown encounter type (wmParseFindSubEncTypeMatch fails): the condition is not read
    assert.deepEqual(
        parseTableEntry('Chance:5%,Enc:(1-2) Ghosts,If(Player(Level) > 9)', mapIdx, isType).cond.entries,
        [],
    )
    // "(2-5) Raiders AMBUSH Player" then Scenery: the condition after it is read
    const r = parseTableEntry(
        'Chance:50%,Enc:(2-5) Raiders AMBUSH Player,Scenery:Normal,If(Global(5) < -2)',
        mapIdx,
        isType,
    )
    assert.deepEqual(r.cond.entries, [{ type: 'global', op: 3, param: 5, value: -2 }])
})

test('wmEvalConditional: a failing entry before AND stops, otherwise the last entry decides', () => {
    const env = { gvar: (g) => ({ 1: 1, 2: 0 })[g] ?? 0, level: 5, ticks: 0, hour: 0 }
    const g = (param, value) => ({ type: 'global', op: 1, param, value }) // Global(param) == value
    assert.equal(evalCond({ entries: [g(1, 1), g(2, 1)], logic: ['and'] }, env), false)
    assert.equal(evalCond({ entries: [g(1, 0), g(2, 0)], logic: ['and'] }, env), false)
    // OR: the first entry holds, the second does not → false (the last one decides)
    assert.equal(evalCond({ entries: [g(1, 1), g(2, 1)], logic: ['or'] }, env), false)
    assert.equal(evalCond({ entries: [g(1, 0), g(2, 0)], logic: ['or'] }, env), true)
    assert.equal(evalCond({ entries: [], logic: [] }, env), true)
    // Player(Level) > 4, days_played < 2 (ticks / 864000), time_of_day > 11 (hour / 100)
    assert.equal(evalCond({ entries: [{ type: 'player', op: 4, value: 4 }], logic: [] }, env), true)
    assert.equal(
        evalCond({ entries: [{ type: 'days', op: 3, value: 2 }], logic: [] }, { ...env, ticks: 2 * 864000 }),
        false,
    )
    assert.equal(evalCond({ entries: [{ type: 'time', op: 4, value: 11 }], logic: [] }, { ...env, hour: 1230 }), true)
})

// Two tiles across (num_horizontal_tiles=2), tile 1 has encounter_difficulty 10
const txt = `[Data]
Forced=100%
Rare=4%
None=0%
terrain_types=Desert:1, Mountain:2
[Random Maps: Desert]
map_00=Desert Encounter 1
[Encounter Table 0]
lookup_name=DstN
enc_00=Chance:50%,Enc:(2-5) Raiders AMBUSH Player
[Tile Data]
num_horizontal_tiles=2
[Tile 0]
0_0=Desert,No_Fill,None,Rare,Forced,DstN
[Tile 1]
encounter_difficulty=10
walk_mask_name=wrldmp01
6_5=Mountain,Fill_W,Forced,None,None,DstN
`
const maps = '[Map 000]\nlookup_name=Desert Encounter 1\nmap_name=desert1\n'
const ce = readCeWorld(txt, maps)
const page = { inArea: false, outdoorsman: 50, luk: 5, level: 1 }
const base = { seed: 1, difficulty: 1, perks: [], sensor: false, car: false, gvars: {}, spent: [], horrigan: false }

test('readCeWorld: frequencies, subtiles x_y, the table and the terrain maps (wmConfigInit, wmParseSubTileInfo)', () => {
    assert.deepEqual(ce.freq, [0, 4, 0, 0, 0, 100]) // wmFreqStrs order: none, rare, uncommon, common, frequent, forced
    // "6_5" is row (x) 6, column (y) 5: subtiles[column][row]
    assert.deepEqual(ce.tiles[1].subtiles[5][6], { terrain: 1, fill: 4, chance: [5, 0, 0], table: 0 })
    assert.equal(ce.tiles[1].difficulty, 10)
    assert.deepEqual(ce.terrains[0].maps, [0])
    // wmParseTerrainTypes: the difficulty after ':'; the tile's walk_mask_name (wmConfigInit)
    assert.deepEqual(
        ce.terrains.map((t) => t.difficulty),
        [1, 2],
    )
    assert.deepEqual([ce.tiles[0].walkMask, ce.tiles[1].walkMask], [null, 'wrldmp01'])
})

test('wmRndEncounterOccurred: None never rolls; in an area nothing; Horrigan after day 35', () => {
    // tile 0, subtile 0_0 in the morning (6:00..11:59): None
    const morning = 8 * 36000
    assert.equal(expect({ ...base, x: 10, y: 10, ticks: morning }, page, ce).mapId, null)
    assert.equal(expect({ ...base, x: 10, y: 10, ticks: 20 * 36000 }, { ...page, inArea: true }, ce).mapId, null)
    // day 36 (ticks / 864000 > 35) and not met yet: MAP_IN_GAME_MOVIE1 (149), blinking as special
    const h = expect({ ...base, x: 10, y: 10, ticks: 36 * 864000, horrigan: true }, page, ce)
    assert.deepEqual([h.mapId, h.blink], [149, 'special'])
})

test('wmFindCurSubTileFromPos: x below 350 is tile 0, from 350 the next tile', () => {
    // tile 1's subtile 6_5 is x 350 + 300..349, y 250..299; Forced in the morning: the only entry,
    // the table has no maps → the terrain's (Mountain: none) → no map, CE undefined
    assert.deepEqual(expect({ ...base, x: 350 + 320, y: 260, ticks: 8 * 36000 }, page, ce).skip !== undefined, true)
    // x 320 is still tile 0, whose subtile 6_5 is not set: no encounter
    assert.equal(expect({ ...base, x: 320, y: 260, ticks: 8 * 36000 }, page, ce).mapId, null)
})
