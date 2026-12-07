// tools/flagcheck.mjs (the flag checker's CE reference) against fallout2-ce obj_types.h (OBJECT_*,
// CONTAINER_FLAG_LOCKED / DOOR_FLAG_LOCKED), combat_defs.h (DAM_*), interpreter_extra.cc
// opGetObjectType / opGetItemType / opGetCritterState and proto_instance.cc objectIsOpen / objectIsLocked.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceConstants, dh2Constants, compareConstants, evalConst, ceFlags } from '../tools/flagcheck.mjs'

test('CE constants: #define and enum members, implicit ones counting on', () => {
    const ce = ceConstants(
        [
            '#define OBJECT_HIDDEN 0x01',
            '#define OBJECT_IN_LEFT_HAND 0x1000000',
            'typedef enum CritterState {',
            '    CRITTER_STATE_NORMAL = 0x00,',
            '    CRITTER_STATE_DEAD,',
            '    CRITTER_STATE_PRONE,',
            '} CritterState;',
            '#define DAM_CRIP (DAM_CRIP_LEG_LEFT | DAM_CRIP_LEG_RIGHT)',
            '#define DAM_CRIP_LEG_LEFT 0x04',
        ].join('\n'),
    )
    assert.equal(ce.get('OBJECT_HIDDEN'), 1)
    assert.equal(ce.get('OBJECT_IN_LEFT_HAND'), 0x1000000)
    assert.equal(ce.get('CRITTER_STATE_DEAD'), 1)
    assert.equal(ce.get('CRITTER_STATE_PRONE'), 2)
    assert.equal(ce.has('DAM_CRIP'), false) // (built from names not yet defined)
    assert.equal(evalConst('(1 << 3) | 0x10', new Map()), 0x18)
})

test('RV12: OBJECT_HIDDEN as 0x01000000 in src is a mismatch', () => {
    const ce = new Map([['OBJECT_HIDDEN', 1]])
    const found = dh2Constants('export const OBJECT_HIDDEN = 0x01000000 // hidden', 'src/x.ts', new Set(ce.keys()))
    assert.deepEqual(found, [['OBJECT_HIDDEN', '0x01000000 // hidden', 'src/x.ts:1']])
    assert.equal(compareConstants(ce, found, ce).length, 1)
    assert.equal(compareConstants(ce, [['OBJECT_HIDDEN', '0x01', 'src/x.ts:1']], ce).length, 0)
})

test('the intrinsics: fid type, item type, frame, lock flags, critter state', () => {
    const base = { fid: 0x05000001, pidType: 5, protoSubtype: -1, frame: 0, lockFlags: null }
    // obj_type is the fid's type, obj_item_subtype −1 for a non-item, obj_is_open frame != 0
    assert.deepEqual(ceFlags(base), { type: 5, subtype: -1, open: 0 })
    assert.equal(ceFlags({ ...base, frame: 3 }).open, 1)
    // a door: DOOR_FLAG_LOCKED 0x02000000 in its open flags
    assert.equal(ceFlags({ ...base, fid: 0x02000010, pidType: 2, lockFlags: 0x02000001 }).locked, 1)
    // an item: its proto's type
    assert.equal(ceFlags({ ...base, fid: 0x10, pidType: 0, protoSubtype: 3 }).subtype, 3)
    // critters: dead 1; knocked out PRONE; a single-frame fall PRONE; | DAM_CRIP (0x04–0x40)
    const c = { ...base, fid: 0x01000040, pidType: 1, dead: false, results: 0, knockdown: false }
    assert.equal(ceFlags({ ...c, dead: true }).state, 1)
    assert.equal(ceFlags({ ...c, results: 0x01 }).state, 2)
    assert.equal(ceFlags({ ...c, knockdown: true, results: 0x10 }).state, 0x12)
    assert.equal(ceFlags({ ...c, results: 0x80 }).state, 0) // DAM_CRIP is 0x04–0x40 (DAM_BLIND included)
})
