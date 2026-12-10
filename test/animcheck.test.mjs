// tools/animcheck.mjs (the animation checker's CE reference) against fallout2-ce art.cc artReadHeader /
// artReadFrameData / artGetFramesPerSecond and the sequences actions.cc registers (actionPickUp,
// _action_use_an_item_on_object, actionUseSkill) and animation.cc _anim_set_end cuts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseFrm, ceArt, compareArt, ceSequence, normalizeTokens, ceOffsetTrack } from '../tools/animcheck.mjs'

// A FRM as art.cc artRead reads it (big-endian): version, fps, action frame, frame count, the six
// x / y offsets and data offsets, the data size, then per frame w, h, size, x, y and the pixels.
function frm({ fps, action, frames, xOff = [0, 0, 0, 0, 0, 0], yOff = [0, 0, 0, 0, 0, 0] }) {
    const frameBytes = frames.map((f) => 12 + f.w * f.h)
    const perRot = frameBytes.reduce((a, b) => a + b, 0)
    const buf = Buffer.alloc(62 + perRot)
    buf.writeInt32BE(4, 0)
    buf.writeInt16BE(fps, 4)
    buf.writeInt16BE(action, 6)
    buf.writeInt16BE(frames.length, 8)
    for (let r = 0; r < 6; r++) {
        buf.writeInt16BE(xOff[r], 10 + 2 * r)
        buf.writeInt16BE(yOff[r], 22 + 2 * r)
        buf.writeInt32BE(0, 34 + 4 * r) // (all rotations share the one set of frames)
    }
    buf.writeInt32BE(perRot, 58)
    let at = 62
    for (const f of frames) {
        buf.writeInt16BE(f.w, at)
        buf.writeInt16BE(f.h, at + 2)
        buf.writeInt32BE(f.w * f.h, at + 4)
        buf.writeInt16BE(f.x, at + 8)
        buf.writeInt16BE(f.y, at + 10)
        at += 12 + f.w * f.h
    }
    return buf
}

test('artReadHeader / artReadFrameData: header fields and each frame’s size and shift', () => {
    const a = parseFrm(
        frm({
            fps: 12,
            action: 3,
            frames: [
                { w: 2, h: 3, x: -1, y: 4 },
                { w: 1, h: 1, x: 2, y: -5 },
            ],
            xOff: [5, 0, 0, 0, 0, -7],
        }),
    )
    assert.equal(a.fps, 12)
    assert.equal(a.actionFrame, 3)
    assert.equal(a.frameCount, 2)
    assert.equal(a.xOffsets[0], 5)
    assert.equal(a.xOffsets[5], -7)
    assert.deepEqual(a.rotations[4][1], { w: 1, h: 1, x: 2, y: -5 })
})

test('artGetFramesPerSecond: a FRM with fps 0 runs at 10 — not a difference', () => {
    const ce = ceArt([frm({ fps: 0, action: 0, frames: [{ w: 1, h: 1, x: 0, y: 0 }] })])
    const dh2 = { ...ce, fps: 10 }
    assert.deepEqual(compareArt('x', ce, dh2), [])
    assert.equal(compareArt('x', ce, { ...ce, fps: 8 }).length, 1)
})

test('split FRM (.fr0 – .fr5): rotation r reads its own file', () => {
    const files = [0, 1, 2, 3, 4, 5].map((r) =>
        frm({ fps: 10, action: r, frames: [{ w: 1, h: 1, x: r, y: 0 }], xOff: [r, r, r, r, r, r] }),
    )
    const ce = ceArt(files)
    assert.deepEqual(ce.actionFrames, [0, 1, 2, 3, 4, 5])
    assert.equal(ce.offsets[3].x, 3)
    assert.equal(ce.frames[2][0].x, 2)
})

test('actionPickUp: run from 5 hexes (objectGetDistanceBetween >= 5), MAGIC_HANDS_GROUND, _obj_pickup on its action frame, no weapon put away', () => {
    assert.deepEqual(ceSequence({ action: 'pickup', distance: 5, abort: 'none' }, 4), [
        'run',
        'anim:pickUp',
        'proc:pickup_p_proc@during',
        'idle',
    ])
    assert.deepEqual(ceSequence({ action: 'pickup', distance: 4, abort: 'none' }, 0), [
        'walk',
        'anim:pickUp',
        'proc:pickup_p_proc@during',
        'idle',
    ])
})

test('_action_use_an_item_on_object: PUT_AWAY, MAGIC_HANDS_MIDDLE, then _obj_use (delay −1), TAKE_OUT', () => {
    assert.deepEqual(ceSequence({ action: 'use', distance: 1, abort: 'none' }, 4), [
        'anim:weapon-holster',
        'anim:use',
        'proc:use_p_proc@after',
        'anim:weapon-draw',
        'idle',
    ])
    // scenery with extendedFlags 0x01: MAGIC_HANDS_GROUND
    assert.deepEqual(ceSequence({ action: 'use', distance: 1, abort: 'none' }, 0, true), [
        'anim:pickUp',
        'proc:use_p_proc@after',
        'idle',
    ])
    // with an item: no magic hands, _obj_use_item_on
    assert.deepEqual(ceSequence({ action: 'useOn', distance: 4, abort: 'none' }, 0), [
        'walk',
        'proc:use_obj_on_p_proc@after',
        'idle',
    ])
})

test('actionUseSkill: no weapon put away; MAGIC_HANDS_MIDDLE then _obj_use_skill_on', () => {
    assert.deepEqual(ceSequence({ action: 'skill', distance: 1, abort: 'none' }, 4), [
        'anim:use',
        'proc:use_skill_on_p_proc@after',
        'idle',
    ])
})

test('_anim_set_end: steps not reached do not run (only the forced _is_next_to), the dude stands', () => {
    assert.deepEqual(ceSequence({ action: 'use', distance: 5, abort: 'walk' }, 4), ['run', 'abort', 'idle'])
    // cut in the first static animation: the PUT_AWAY — no use, no TAKE_OUT
    assert.deepEqual(ceSequence({ action: 'use', distance: 1, abort: 'anim' }, 4), [
        'anim:weapon-holster',
        'abort',
        'idle',
    ])
    // cut in MAGIC_HANDS_GROUND before its action frame: no _obj_pickup
    assert.deepEqual(ceSequence({ action: 'pickup', distance: 1, abort: 'anim' }, 0), ['anim:pickUp', 'abort', 'idle'])
})

test('normalizeTokens: the leading stand and an animation playing on after a proc inside it', () => {
    assert.deepEqual(
        normalizeTokens(['idle', 'walk', 'anim:pickUp', 'proc:pickup_p_proc@during', 'anim:pickUp', 'idle']),
        ['walk', 'anim:pickUp', 'proc:pickup_p_proc@during', 'idle'],
    )
})

test('opUseObject: a critter script makes target_obj do _action_use_an_object; an item as target_obj does nothing; a scenery script uses at once', () => {
    assert.deepEqual(ceSequence({ action: 'useObj', distance: 5, abort: 'none' }, 4), [
        'run',
        'anim:weapon-holster',
        'anim:use',
        'proc:use_p_proc@after',
        'anim:weapon-draw',
        'idle',
    ])
    assert.deepEqual(ceSequence({ action: 'useObjItemTarget', distance: 4, abort: 'none' }, 0), ['idle'])
    assert.deepEqual(ceSequence({ action: 'useObjFromScenery', distance: 4, abort: 'none' }, 0), [
        'proc:use_p_proc@after',
        'idle',
    ])
    assert.deepEqual(normalizeTokens(['idle']), ['idle'])
})

// A two-rotation-free image map: rotation 0 only. Deltas per frame (artGetFrameOffsets) and the
// rotation offset (artGetRotationOffsets).
const art = (dir, deltas) => ({ directionOffsets: { 0: dir }, frameOffsets: { 0: deltas.map(([x, y]) => ({ x, y })) } })
const IMG = {
    'art/critters/xxaa': art({ x: 1, y: 2 }, [[0, 0]]), // stand
    'art/critters/xxal': art({ x: 3, y: 0 }, [
        [5, 1],
        [2, 0],
        [-1, 1],
    ]), // magic hands
    'art/critters/xxab': art({ x: 7, y: 7 }, [
        [4, 0],
        [4, 0],
    ]), // walk
    'art/critters/xxgc': art({ x: 0, y: 0 }, [
        [1, 0],
        [2, 0],
    ]), // spear take out
    'art/critters/xxga': art({ x: 0, y: 0 }, [[0, 0]]), // spear stand
}
const snap = (art, frame, ceOff, extra = {}) => ({
    art: 'art/critters/' + art,
    frame,
    orientation: 0,
    anim: 'use',
    walking: false,
    ceOff,
    ...extra,
})

test('_object_animate: a new fid adds the old art’s rotation offset and the start frame’s delta, each frame its delta', () => {
    // stand (0,0) → xxal f0: + stand rotation (1,2) + delta f0 (5,1) = (6,3); f1: + (2,0) = (8,3)
    const ok = [
        snap('xxaa', 0, { x: 0, y: 0 }, { anim: 'idle' }),
        snap('xxal', 0, { x: 6, y: 3 }),
        snap('xxal', 1, { x: 8, y: 3 }),
    ]
    assert.equal(ceOffsetTrack(ok, IMG), null)
    const bad = [ok[0], snap('xxal', 0, { x: 5, y: 1 })] // (the stand's rotation offset left out)
    assert.match(ceOffsetTrack(bad, IMG), /CE 6,3 — DH2 5,1/)
})

test('a walk ends on the hex centre (objectSetLocation): the next art starts from 0 + the walk art’s rotation offset', () => {
    const s = [snap('xxab', 1, { x: 0, y: 0 }, { anim: 'walk', walking: true }), snap('xxal', 0, { x: 12, y: 8 })]
    assert.equal(ceOffsetTrack(s, IMG), null) // 0 + (7,7) + (5,1)
    // DH2 before AG63: a stand between the walk and the animation — the stand art's rotation offset
    assert.match(ceOffsetTrack([s[0], snap('xxal', 0, { x: 6, y: 3 })], IMG), /CE 12,8 — DH2 6,3/)
})

test('_dude_stand: x = 0, with a weapon code the summed take-out deltas plus the unarmed stand rotation offset', () => {
    // (after an animation: the first state seen is a placed critter, objectSetLocation — taken as it is)
    const before = snap('xxal', 1, { x: 9, y: 9 })
    assert.equal(ceOffsetTrack([before, snap('xxga', 0, { x: 4, y: 2 }, { anim: 'idle' })], IMG), null) // (1+2+1, 0+0+2)
    assert.match(ceOffsetTrack([before, snap('xxga', 0, { x: 0, y: 0 }, { anim: 'idle' })], IMG), /CE 4,2/)
    assert.equal(ceOffsetTrack([snap('xxga', 0, { x: 0, y: 0 }, { anim: 'idle' })], IMG), null)
})
