// tools/sightcheck.mjs (the sight checker's CE reference) against fallout2-ce object.cc _obj_blocking_at,
// animation.cc _make_straight_path_func and interpreter_extra.cc opObjectCanSeeObject.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
    blockingAt,
    straightObstacle,
    OBJECT_HIDDEN,
    OBJECT_NO_BLOCK,
    OBJECT_MULTIHEX,
    OBJECT_SHOOT_THRU,
    OBJECT_LIGHT_THRU,
} from '../tools/sightcheck.mjs'

const obj = (tile, kind, flags = 0, id = 0) => ({ tile, kind, flags: flags >>> 0, id })

test('_obj_blocking_at: critters, scenery and walls; not items, hidden or no-block objects', () => {
    assert.equal(blockingAt([obj(20100, 'critter')], 20100), 0)
    assert.equal(blockingAt([obj(20100, 'scenery')], 20100), 0)
    assert.equal(blockingAt([obj(20100, 'wall')], 20100), 0)
    assert.equal(blockingAt([obj(20100, 'item')], 20100), null)
    assert.equal(blockingAt([obj(20100, 'wall', OBJECT_HIDDEN)], 20100), null)
    assert.equal(blockingAt([obj(20100, 'wall', OBJECT_NO_BLOCK)], 20100), null)
    // shoot-through and light-through do not matter here
    assert.equal(blockingAt([obj(20100, 'scenery', OBJECT_SHOOT_THRU | OBJECT_LIGHT_THRU)], 20100), 0)
})

test('_obj_blocking_at: a multihex object on a neighbour blocks, another one does not', () => {
    // tile 20100 is column 100 (even): rotation 4 is + 1
    assert.equal(blockingAt([obj(20101, 'scenery', OBJECT_MULTIHEX)], 20100), 0)
    assert.equal(blockingAt([obj(20101, 'scenery')], 20100), null)
    // the tile's own object comes before a neighbour's
    assert.equal(blockingAt([obj(20101, 'wall', OBJECT_MULTIHEX, 1), obj(20100, 'critter', 0, 2)], 20100), 2)
})

// one column: each tile is (16, 12) pixels on from the last, the line runs through their centres
test('_make_straight_path: the first blocker on the line, else the target', () => {
    const target = obj(21100, 'critter', 0, -2)
    assert.equal(straightObstacle([target], 20100, 21100), -2)
    assert.equal(straightObstacle([target, obj(20500, 'wall', 0, 0)], 20100, 21100), 0)
    assert.equal(straightObstacle([target, obj(20300, 'wall', 0, 0), obj(20700, 'wall', 0, 1)], 20100, 21100), 0)
    // behind the target, or an item on the way: the target
    assert.equal(straightObstacle([target, obj(21300, 'wall', 0, 0)], 20100, 21100), -2)
    assert.equal(straightObstacle([target, obj(20500, 'item', 0, 0)], 20100, 21100), -2)
})

test('_make_straight_path: the observer’s own tile is tested first', () => {
    const target = obj(21100, 'critter', 0, -2)
    // a multihex object next to the observer, off the line
    assert.equal(straightObstacle([target, obj(20101, 'scenery', OBJECT_MULTIHEX, 0)], 20100, 21100), 0)
})
