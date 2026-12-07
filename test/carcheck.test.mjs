// tools/carcheck.mjs (the car-on-the-map checker's reference) against fallout2-ce and the map
// scripts, worked out by hand from the CE function named in each test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tileInDirection, trunkPlace, scriptCarTiles, cityEntrances, compare } from '../tools/carcheck.mjs'

test('tile.cc tileGetTileInDirection: _dir_tile by column parity, stopping at the edge', () => {
    // 18724: column 124 (even) — rotation 5 is −200 for both parities
    assert.equal(tileInDirection(18724, 5, 2), 18324)
    // even column, rotation 4: +1; odd column (18325), rotation 1: −1
    assert.equal(tileInDirection(18324, 4, 1), 18325)
    assert.equal(tileInDirection(18325, 1, 1), 18324)
    // odd column, rotation 0: −201; even column, rotation 0: −1
    assert.equal(tileInDirection(201, 0, 1), 0)
    assert.equal(tileInDirection(402, 0, 1), 401)
    // tileIsEdge: a tile on the top row does not move
    assert.equal(tileInDirection(150, 2, 3), 150)
})

test('zicrtrnk map_enter_p_proc: the trunk two hexes up and one right of the car, blockers NE then E', () => {
    // rndtinwd's car at 18724
    assert.deepEqual(trunkPlace(18724), { trunk: 18325, blockers: [18324, 18524] })
})

test('the car placements of a decompiled map script and city.txt entrances', () => {
    const lua =
        'Scenery_Creation = create_object_sid(PID_DRIVABLE_CAR, 18724, 0, 304)\n' +
        'x = create_object_sid(PID_DRIVABLE_CAR, 21298, 1, 304)\n' +
        'y = create_object_sid(PID_CAR_TRUNK, 0, 0, 920)\n'
    assert.deepEqual(scriptCarTiles(lua), [
        { tile: 18724, elevation: 0 },
        { tile: 21298, elevation: 1 },
    ])
    // worldmap.cc wmMatchAreaContainingMapIdx reads every entrance, on or off
    const city =
        '[Area 02]\narea_name=Den\nentrance_0=On,100,200,Den Entrance,-1,-1,0 ; x\n' +
        'entrance_1=Off,10,20,Den Business,-1,-1,0\n[Area 25]\nentrance_0=Off,1,2,Raiders,-1,-1,0\n'
    assert.deepEqual(cityEntrances(city), [
        { area: 2, map: 'Den Entrance' },
        { area: 2, map: 'Den Business' },
        { area: 25, map: 'Raiders' },
    ])
})

test('party_member.cc _partyMemberSyncPosition: a trunk already parked keeps the map from adding blockers', () => {
    const c = { map: 'rndtinwd', area: 32, fuel: 0, tiles: [{ tile: 18724, elevation: 0 }] }
    const r = {
        loaded: true,
        carArea: 32,
        playerElevation: 0,
        cars: [{ tile: 18724, elevation: 0 }],
        trunk: { tile: 18325, elevation: 0, visible: true },
        blockers: [],
        placedTile: 18724,
        inCar: false,
        worldmapOpen: false,
    }
    // fresh: the two blocking hexes are missing
    assert.deepEqual(
        compare(c, { ...r, trunkBefore: { tile: -1, elevation: 0 } }).map((f) => f.key),
        ['trunk blockers', 'trunk blockers'],
    )
    // the trunk (an item, not moved by the sync) stood at 18325 already: zicrtrnk skips
    assert.deepEqual(compare(c, { ...r, trunkBefore: { tile: 18325, elevation: 0 } }), [])
})
