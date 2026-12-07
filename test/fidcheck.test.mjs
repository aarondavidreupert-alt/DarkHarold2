// tools/fidcheck.mjs (the art fid checker's CE reference) against fallout2-ce art.cc buildFid,
// interpreter_extra.cc opGetFidAnim and inventory.cc objectGetCarriedQuantityByPid / _adjust_fid.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceCritterFid, ceArtAnim, ceDudeFid, ceCarried, ANIM_RUNNING, ceFidRotation } from '../tools/fidcheck.mjs'

test('buildFid for a critter: type 1, animation bits 16–23, weapon code 12–15, the art line', () => {
    // a spear (code 4) on line 0x40, standing: 0x01004040 (the Arroyo warrior's map fid)
    assert.equal(ceCritterFid(0x40, 0, 4), 0x01004040)
    assert.equal(ceCritterFid(0x40, ANIM_RUNNING, 4), 0x01134040)
})

test('opGetFidAnim: (fid & 0xFF0000) >> 16', () => {
    assert.equal(ceArtAnim(0x01134040), 19)
    assert.equal(ceArtAnim(0x01004040), 0)
})

test('_adjust_fid: the armor art for the gender, else the unarmored line; the walk sets the animation', () => {
    const r = { armorFid: 0x0100000e, weaponCode: 0, baseIndex: 2, moving: 'run' }
    assert.equal(ceDudeFid({ stance: 'run' }, r), 0x0113000e)
    assert.equal(ceDudeFid({ stance: 'walk' }, { ...r, moving: 'walk', weaponCode: 5 }), 0x0101500e)
    // no armor (−1): the unarmored line; standing
    assert.equal(ceDudeFid({ stance: 'stand' }, { ...r, armorFid: -1 }), 0x01000002)
    // a walk that did not begin: standing
    assert.equal(ceDudeFid({ stance: 'run' }, { ...r, moving: '' }), 0x0100000e)
})

test('objectGetCarriedQuantityByPid: every stack, bags included', () => {
    const inv = [
        { pid: 41, amount: 30 },
        { pid: 46, inventory: [{ pid: 41, amount: 12 }, { pid: 8 }] },
        { pid: 8, amount: 2 },
    ]
    assert.equal(ceCarried(inv, 41), 42)
    assert.equal(ceCarried(inv, 8), 3)
    assert.equal(ceCarried(inv, 46), 1)
    assert.equal(ceCarried(inv, 99), 0)
})

test('death FRM rotation: art.cc buildFid, as actions.cc passes obj->rotation + 1', () => {
    const all = () => true
    const none = () => false
    // a split FRM (all six files): the rotation asked
    assert.equal(ceFidRotation(20, 1, all), 1)
    assert.equal(ceFidRotation(35, 6, all), 6)
    // ANIM_FIRE_DANCE and anims outside 20–35 always NE
    assert.equal(ceFidRotation(33, 4, all), 0)
    assert.equal(ceFidRotation(19, 4, all), 0)
    assert.equal(ceFidRotation(36, 4, all), 0)
    // the file missing: ROTATION_E (1) when that exists, else NE
    assert.equal(ceFidRotation(21, 4, (r) => r === 1), 1)
    assert.equal(ceFidRotation(21, 4, none), 0)
    assert.equal(ceFidRotation(21, 1, none), 0)
})
