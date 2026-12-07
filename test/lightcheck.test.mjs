// tools/lightcheck.mjs (the lighting checker's CE reference) against fallout2-ce object.cc and tile.cc,
// worked out by hand from the CE function named in each test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { tileInDirection, lightOffsets, ceLightCode, ceRebuildLight, ceObjectLight } from '../tools/lightcheck.mjs'

const objectCc = fs
    .readFileSync(fileURLToPath(new URL('../raw/fallout2-ce/src/object.cc', import.meta.url)), 'utf8')
    .replace(/\r\n/g, '\n')
const code = ceLightCode(objectCc)
const offsets = lightOffsets()

test('tile.cc tileGetTileInDirection / object.cc _obj_light_table_init', () => {
    assert.equal(tileInDirection(20100, 2, 3), 20700) // SE on an even column: +200 a step
    assert.equal(tileInDirection(199, 2, 3), 199) // an edge tile does not move
    // _dir_tile: NE from an even column −1, from an odd one −201
    assert.equal(offsets[0][0][0], -1)
    assert.equal(offsets[0][0][1], -202)
    assert.equal(offsets[0][0].length, 36)
})

test('object.cc _obj_adjust_light: _light_distance and v28 as CE has them', () => {
    assert.deepEqual(code.lightDistance.slice(0, 9), [1, 2, 3, 4, 5, 6, 7, 8, 2])
    assert.equal(code.lightDistance.length, 36)
    // radius 8, full light: v7 = (65536 − 655) / 9 = 7209
    const v28 = code.cone({ lightIntensity: 65536 }, 7209)
    assert.equal(v28[0], 58327)
    assert.equal(v28[7], 65536 - 8 * 7209)
    const none = Array.from({ length: 6 }, () => new Array(36).fill(0))
    assert.equal(code.blocked(none, 0, 1, 0), 0)
    const all = Array.from({ length: 6 }, () => new Array(36).fill(1))
    assert.equal(code.blocked(all, 0, 1, 8), 1)
})

const obj = (tile, over) => ({
    tile,
    type: 'scenery',
    flags: 0,
    hidden: false,
    lightRadius: 0,
    lightIntensity: 0,
    wallFlags: 0,
    pro: true,
    player: false,
    ...over,
})
const lit = (o) => (o.flags & 0x20) !== 0

test('object.cc _obj_rebuild_all_light: a light, its blockers, OBJECT_LIGHTING, distance 0', () => {
    // radius 1, full light at 20100: the tile +65 536, the ring v28[0] = 65 536 − 32 440
    const lamp = obj(20100, { flags: 0x20, lightRadius: 1, lightIntensity: 65536 })
    const t = ceRebuildLight([lamp], code, offsets, lit)
    assert.equal(t[20100], 655 + 65536)
    assert.equal(t[20099], 655 + 33096) // NE
    assert.equal(t[20300], 655 + 33096) // SE
    // a default wall stops the SE arm; an opaque object the E arm (+199), not the W arm (+1)
    const wall = obj(20300, { type: 'wall' })
    const rock = obj(20299, {})
    const rock2 = obj(20101, {})
    const b = ceRebuildLight(
        [lamp, wall, rock, rock2].map((o) => ({ ...o })),
        code,
        offsets,
        lit,
    )
    assert.equal(b[20300], 655)
    assert.equal(b[20299], 655)
    assert.equal(b[20101], 655 + 33096)
    // OBJECT_LIGHT_THRU lets it through
    const glass = obj(20299, { flags: 0x20000000 })
    assert.equal(ceRebuildLight([{ ...lamp }, glass], code, offsets, lit)[20299], 655 + 33096)
    // no OBJECT_LIGHTING: no light; distance 0: the tile alone
    assert.equal(
        ceRebuildLight([obj(20100, { lightRadius: 1, lightIntensity: 65536 })], code, offsets, lit)[20100],
        655,
    )
    const spot = ceRebuildLight([obj(20100, { flags: 0x20, lightIntensity: 49152 })], code, offsets, lit)
    assert.equal(spot[20100], 655 + 49152)
    assert.equal(spot[20099], 655)
})

test('object.cc objectGetLightIntensity: the dude without his own light, ambient to 65 536', () => {
    const t = new Int32Array(40000).fill(655)
    t[100] = 80000
    assert.equal(ceObjectLight(t, { tile: 100, player: false }, 16384), 65536)
    assert.equal(ceObjectLight(t, { tile: 100, player: true, lightIntensity: 65536 }, 16384), 16384)
    assert.equal(ceObjectLight(t, { tile: 100, player: true, lightIntensity: 50000 }, 16384), 30000)
})
