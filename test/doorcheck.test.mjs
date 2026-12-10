// tools/doorcheck.mjs (the door and container checker's CE reference) against fallout2-ce
// proto_instance.cc _obj_use_door / _obj_use_container / objectOpen / objectClose / objectOpenClose /
// _check_door_state. Expected values worked out from that source by hand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceDoor } from '../tools/doorcheck.mjs'

const page = {
    msgs: { 485: 'search %s', 486: 'close %s', 487: 'locked', 597: 'blocked' },
    name: 'Box',
    sfx: { open: 'O', closed: 'C', locked: 'L' },
}
const base = {
    kind: 'door',
    how: 'use',
    open: false,
    locked: false,
    jammed: false,
    script: 'none',
    npc: false,
    blocked: false,
}

test('_obj_use_door: a locked door plays its locked sound and still opens without a script override', () => {
    const e = ceDoor({ ...base, locked: true }, page)
    assert.deepEqual([e.sounds, e.open, e.passable, e.locked, e.log], [['L', 'O'], true, true, true, []])
})

test('_obj_use_door: use_p_proc runs; with scriptOverrides the door stays as it is', () => {
    const e = ceDoor({ ...base, script: 'override', open: true }, page)
    assert.deepEqual([e.scriptRan, e.open, e.sounds], [true, true, []])
    const r = ceDoor({ ...base, script: 'run', open: true }, page)
    assert.deepEqual([r.scriptRan, r.open, r.passable, r.sounds], [true, false, false, ['C']])
})

test('_obj_use_door: closing over a blocked doorway says 597 and stays open; opening ignores it', () => {
    const e = ceDoor({ ...base, open: true, blocked: true }, page)
    assert.deepEqual([e.log, e.open, e.sounds], [['blocked'], true, []])
    assert.equal(ceDoor({ ...base, blocked: true }, page).open, true)
})

test('_obj_use_door: a jammed lock plays no part, and stays jammed', () => {
    const e = ceDoor({ ...base, jammed: true }, page)
    assert.deepEqual([e.open, e.jammed], [true, true])
})

test('_obj_use_container: locked — the sound, 487 for the dude only, no script', () => {
    const e = ceDoor({ ...base, kind: 'container', locked: true, script: 'run' }, page)
    assert.deepEqual([e.sounds, e.log, e.scriptRan, e.open], [['L'], ['locked'], false, false])
    assert.deepEqual(ceDoor({ ...base, kind: 'container', locked: true, npc: true }, page).log, [])
})

test('_obj_use_container: 485 when it was closed, 486 when open; nothing said for a critter', () => {
    const o = ceDoor({ ...base, kind: 'container' }, page)
    assert.deepEqual([o.log, o.sounds, o.open, o.passable], [['search Box'], ['O'], true, undefined])
    const c = ceDoor({ ...base, kind: 'container', open: true }, page)
    assert.deepEqual([c.log, c.sounds, c.open], [['close Box'], ['C'], false])
    assert.deepEqual(ceDoor({ ...base, kind: 'container', npc: true }, page).log, [])
})

test('obj_open / obj_close: from the right frame only, a locked one silently not, the lock unjammed', () => {
    const e = ceDoor({ ...base, how: 'open', jammed: true, script: 'run' }, page)
    assert.deepEqual([e.open, e.jammed, e.sounds, e.scriptRan, e.log], [true, false, ['O'], false, []])
    const l = ceDoor({ ...base, how: 'open', locked: true, jammed: true }, page)
    assert.deepEqual([l.open, l.jammed, l.sounds], [false, true, []])
    // obj_close on a closed door: nothing, the jam stays
    const n = ceDoor({ ...base, how: 'close', jammed: true }, page)
    assert.deepEqual([n.open, n.jammed, n.sounds], [false, true, []])
})
