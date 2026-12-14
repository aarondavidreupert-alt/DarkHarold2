// gameProfile.ts: which game a page runs (DH2 / DH1, wiki/dh1_plan.md) and where its data is.
// Expected values: DH1's start map and the F1 tables from fallout1-ce (main.cc main_load_new
// "V13Ent.map"; worldmap.cc CityMusic; elevator.cc retvals / elevator_select).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gameFromHash, gamePath, gameStorageName, setGame, startMapName } from '../js/gameProfile.js'
import { F1_CITY_MUSIC, F1_MAP_COUNT } from '../js/fo1/mapTable.js'
import { F1_ELEVATORS, f1ElevatorStartLevel } from '../js/fo1/elevators.js'

test('#game=dh1 picks DH1, anything else DH2', () => {
    assert.equal(gameFromHash('#game=dh1'), 'dh1')
    assert.equal(gameFromHash('#dev&game=dh1&novid'), 'dh1')
    assert.equal(gameFromHash(''), 'dh2')
    assert.equal(gameFromHash('#game=dh10'), 'dh2')
    assert.equal(gameFromHash('#nogame=dh1'), 'dh2')
})

test('DH2 keeps every path and storage name', () => {
    setGame('dh2')
    assert.equal(gamePath('art/intrface/iface.png'), 'art/intrface/iface.png')
    assert.equal(gamePath('maps/artemple.json'), 'maps/artemple.json')
    assert.equal(gameStorageName('darkfo'), 'darkfo')
    assert.equal(startMapName(), 'artemple')
})

test('DH1 game data is under games/dh1/, the engine files are shared', () => {
    setGame('dh1')
    try {
        for (const p of [
            'art/imageMap.json',
            'proto/pro.json',
            'maps/v13ent.json',
            'data/scripts/v13cave.lua',
            'audio/sfx/beer.wav',
            'lut/lst/scripts.json',
            'mods/x/manifest.json',
            'fallout.cfg',
        ]) {
            assert.equal(gamePath(p), 'games/dh1/' + p)
        }
        for (const p of [
            'shaders/vertex.glsl',
            'lut/color_lut.json',
            'lut/color_rgb.json',
            'lib/wasmoon/glue.wasm',
            'ui.css',
            'img/x.png',
            'js/main.js',
        ]) {
            assert.equal(gamePath(p), p)
        }
        assert.equal(gameStorageName('darkfo'), 'darkfo-dh1')
        // fallout1-ce main.cc main_load_new
        assert.equal(startMapName(), 'v13ent')
    } finally {
        setGame('dh2')
    }
})

test('the F1 map table has fallout1-ce worldmap.cc CityMusic for every map', () => {
    assert.equal(F1_MAP_COUNT, 66)
    assert.equal(F1_CITY_MUSIC.length, F1_MAP_COUNT)
    assert.equal(F1_CITY_MUSIC[6], '06vault') // VAULT13
    assert.equal(F1_CITY_MUSIC[35], '06vault') // V13ENT
    assert.equal(F1_CITY_MUSIC[65], '01hub') // HUBMIS1
})

test('the F1 elevators: fallout1-ce elevator.cc retvals and elevator_select', () => {
    assert.equal(F1_ELEVATORS.length, 12)
    // VAULT_13: three floors of map 6
    assert.deepEqual(
        F1_ELEVATORS[8].buttons.map((b) => [b.mapID, b.level, b.tileNum]),
        [
            [6, 0, 14104],
            [6, 1, 22504],
            [6, 2, 17312],
        ],
    )
    assert.equal(F1_ELEVATORS[8].levelLabels, '123')
    // the start floor is the elevation on a map whose first floor is that map's
    assert.equal(f1ElevatorStartLevel(8, 6, 2), 2)
    // MASTER_UPPER on map 34 (its third floor): 0 + index 2
    assert.equal(f1ElevatorStartLevel(2, 34, 0), 2)
    // GLOW_LOWER asked on map 42 at elevation 2: index 0 (42 / 2 is its first floor), then -2
    assert.equal(f1ElevatorStartLevel(7, 42, 2), 0)
})
