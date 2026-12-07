// tools/proccheck.mjs (the proc dispatch checker's CE reference) against fallout2-ce's
// scriptSetObjects call sites: proto_instance.cc _obj_use / _obj_pickup / _obj_drop /
// _protinst_use_item_on, scripts.cc scriptsCheckSpatials, combat.cc _damage_object, object.cc objectDestroy.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CE_PROCS, compare, STALE_FIXED } from '../tools/proccheck.mjs'

const seen = (proc, on, source, target, fixed = STALE_FIXED) => ({ proc, on, self: on, source, target, fixed })

test('use: the user as source, the object itself as target (_obj_use: scriptSetObjects(sid, user, obj))', () => {
    assert.deepEqual(CE_PROCS['use scenery'], [['use_p_proc', 'scenery', 'dude', 'scenery', STALE_FIXED]])
    assert.deepEqual(compare({ action: 'use scenery', seen: [seen('use_p_proc', 'scenery', 'dude', 'scenery')] }), [])
    // a target left as it was is CE's only where nothing is set
    assert.equal(compare({ action: 'use scenery', seen: [seen('use_p_proc', 'scenery', 'dude', 'stale target')] }).length, 1)
})

test('use item on: the item first (user, target), then the target (user, item)', () => {
    assert.deepEqual(
        CE_PROCS['use item on scenery'].map((x) => [x[1], x[3]]),
        [
            ['item', 'scenery'],
            ['scenery', 'item'],
        ],
    )
})

test('a spatial and the owner’s is_dropping have no target; destroy_object sets nothing', () => {
    assert.equal(CE_PROCS.spatial[0][3], 'none')
    assert.deepEqual(CE_PROCS['critter drops item'][0].slice(2, 4), ['held item', 'none'])
    assert.deepEqual(CE_PROCS.destroy_object[0].slice(2, 5), ['stale source', 'stale target', STALE_FIXED])
})

test('critter_dmg: the hidden attacker, no weapon, the damage; kill_critter runs no proc', () => {
    assert.deepEqual(CE_PROCS.critter_dmg[0].slice(2, 5), ['another object', 'none', 1])
    assert.deepEqual(CE_PROCS.kill_critter, [])
    assert.equal(compare({ action: 'kill_critter', seen: [seen('destroy_p_proc', 'critter 2', 'dude', 'none')] }).length, 1)
})

test('self_obj is always the script’s own object', () => {
    const bad = { ...seen('use_p_proc', 'scenery', 'dude', 'scenery'), self: 'dude' }
    assert.ok(compare({ action: 'use scenery', seen: [bad] }).some((f) => f.key.endsWith('self_obj')))
})
