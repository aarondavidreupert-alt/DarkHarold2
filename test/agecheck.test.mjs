// tools/agecheck.mjs (the map aging checker's CE reference) against fallout2-ce map.cc mapLoadSaved /
// _map_age_dead_critters, critter.cc _critter_heal_hours / critterAdjustHitPoints and worldmap.cc
// wmMapInit, worked out by hand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceMapsTxt, ceAge } from '../tools/agecheck.mjs'

const names = {
    MAP_DEAD_BODIES_AGE: 2,
    KILL_TYPE_ROBOT: 10,
    KILL_TYPE_RAT: 7,
    KILL_TYPE_MANTIS: 12,
    CRITTER_NO_DROP: 0x40,
    CRITTER_NO_HEAL: 0x200,
    CRITTER_FLAT: 0x800,
}

test('wmMapInit: flags start at 0x3F, dead_bodies_age=No clears the bit, comments after ;', () => {
    const txt =
        '[Map 000]\nmap_name=Desert1\ndead_bodies_age=No ; random maps\n[Map 001]\nmap_name=town\n[Map 002]\nmap_name=b\ndead_bodies_age=YES\n'
    assert.deepEqual(ceMapsTxt(txt, names), { desert1: false, town: true, b: true })
})

const H = 36000
const facts = (hp, maxHp, extra = {}) => ({ killType: 0, flags: 0, hp, maxHp, ...extra })

test('_map_age_dead_critters: heal 14 per 3 hours to Max HP, not robots; unjam after 24 hours', () => {
    const c = {
        now: 100 * H,
        last: 100 * H - 7 * H, // 7 hours: 14 × 2 = 28
        critters: [
            { dead: false, flee: true, tile: 1, elevation: 0, items: 0 },
            { dead: false, flee: true, tile: 2, elevation: 0, items: 0 },
            { dead: false, flee: false, tile: 3, elevation: 0, items: 0 },
        ],
        locks: [{ jammed: true }],
    }
    const r = { facts: [facts(10, 100), facts(90, 100), facts(5, 50, { killType: 10 })], bloodFrames: 9 }
    const e = ceAge(c, r, true, names)
    assert.deepEqual(
        e.critters.map((x) => [x.hp, x.flee]),
        [
            [38, false],
            [100, false], // 90 + 28 clamped to Max HP
            [5, false], // a robot stops fleeing but does not heal
        ],
    )
    assert.deepEqual(e.locks, [true]) // 7 hours: still jammed
    assert.deepEqual(ceAge({ ...c, last: c.now - 24 * H }, r, true, names).locks, [false])
    // a map whose bodies do not age: no healing, but the locks still unjam
    const off = ceAge({ ...c, last: c.now - 24 * H }, r, false, names)
    assert.deepEqual([off.critters[0].hp, off.locks[0]], [10, false])
    // back in time: nothing at all
    assert.deepEqual(ceAge({ ...c, last: c.now + 1 }, r, true, names).locks, [true])
})

test('_map_age_dead_critters: after 6 days the dead leave piles and their items; NO_DROP keeps them', () => {
    const c = {
        seed: 7,
        now: 1000 * H,
        last: 1000 * H - 145 * H,
        critters: [
            { dead: true, flee: false, tile: 50, elevation: 0, items: 2 },
            { dead: true, flee: false, tile: 40, elevation: 1, items: 3 },
            { dead: true, flee: false, tile: 60, elevation: 0, items: 1 },
        ],
        locks: [],
    }
    const r = { facts: [facts(0, 30), facts(0, 30, { flags: 0x40 }), facts(0, 30, { killType: 10 })], bloodFrames: 9 }
    const e = ceAge(c, r, true, names)
    assert.deepEqual(
        e.critters.map((x) => [x.present, x.dropped]),
        [
            [false, 2],
            [false, 0], // CRITTER_NO_DROP: gone, items with it
            [true, 0], // a robot stays
        ],
    )
    // piles in tile order (40 then 50), each 3..6 (randomBetween(0, 3) + 3)
    assert.deepEqual(
        e.blood.map((b) => b.tile),
        [40, 50],
    )
    assert.ok(e.blood.every((b) => b.frame >= 3 && b.frame <= 6))
    // exactly 144 hours: not more than 6 days, nothing removed
    assert.deepEqual(ceAge({ ...c, last: c.now - 144 * H }, r, true, names).blood, [])
})
