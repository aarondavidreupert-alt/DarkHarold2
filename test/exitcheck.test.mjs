// npm run exitcheck helpers (tools/exitcheck.mjs). Expected values from the data formats CE reads:
// worldmap.cc wmMapInit (maps.txt: [Map NNN], map_name, random_start_point_N=elev:E, tile_num:T) and
// wmAreaInit (city.txt entrance_N=state, x, y, map lookup name, elevation, tile, orientation).
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseMapsTxt, parseCityEntrances } from '../tools/exitcheck.mjs'

test('maps.txt: number, lookup and file name, random start points', () => {
    const maps = parseMapsTxt(
        '[Map 000]\nlookup_name=Desert Encounter 1\nmap_name=Desert1\nrandom_start_point_0=elev:0, tile_num:19086\n' +
            'random_start_point_1=elev:1, tile_num:20100  ; second\n[Map 001]\nlookup_name=X\nmap_name=x2\n',
    )
    assert.equal(maps[0].file, 'desert1')
    assert.equal(maps[0].lookup, 'Desert Encounter 1')
    assert.deepEqual(maps[0].starts, [
        { elev: 0, tile: 19086 },
        { elev: 1, tile: 20100 },
    ])
    assert.equal(maps[1].file, 'x2')
})

test('city.txt: switched-on entrances only, with elevation and tile', () => {
    const e = parseCityEntrances(
        '[Area 00]\nentrance_0=On,350,275,Arroyo Bridge,-1,-1,3  ; Etc.\n;entrance_2=Off,-1,-1,Arroyo Caves,-1,-1,0\n' +
            'entrance_1=Off,1,2,Arroyo Village,-1,-1,0\n[Area 22]\nentrance_0=On,345,230,Destroyed Arroyo Bridge,-1,26719,0\n',
    )
    assert.deepEqual(e, [
        { area: '00', map: 'Arroyo Bridge', elev: -1, tile: -1 },
        { area: '22', map: 'Destroyed Arroyo Bridge', elev: -1, tile: 26719 },
    ])
})
