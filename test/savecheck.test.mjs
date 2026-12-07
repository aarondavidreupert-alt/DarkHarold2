// tools/savecheck.mjs: how its summary groups the differences (the comparison itself is in-page,
// src/savecheck.ts; CE loadsave.cc keeps every field it compares).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { foldPath } from '../tools/savecheck.mjs'

test('foldPath: object uids, list indices and variable numbers fold', () => {
    assert.equal(foldPath('objects.12503.flags'), 'objects.*.flags')
    assert.equal(foldPath('objects.9.inventory.3.ammo'), 'objects.*.inventory.*.ammo')
    assert.equal(foldPath('objects.9.hands.1.pid'), 'objects.*.hands.*.pid')
    assert.equal(foldPath('objects.9.lvars.61'), 'objects.*.lvars.*')
    assert.equal(foldPath('timers.4.ticks'), 'timers.*.ticks')
    assert.equal(foldPath('gvars.512'), 'gvars.*')
    assert.equal(foldPath('mvars.artemple.2'), 'mvars.artemple.*')
    assert.equal(foldPath('player.hands.2.pid'), 'player.hands.*.pid')
})
