// tools/critcheck.mjs (the critical checker's CE reference) against fallout2-ce combat.cc, worked out by
// hand from the CE function named in each test (flag values: obj_types.h Dam). Rolls are pushed past the bands (Better Criticals
// +200, Luck far off) so no seed decides the outcome.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ceNames, ceCriticalData, ceCriticalHit, ceCriticalFailure } from '../tools/critcheck.mjs'

const src = (f) =>
    fs
        .readFileSync(fileURLToPath(new URL(`../raw/fallout2-ce/src/${f}`, import.meta.url)), 'utf8')
        .replace(/\r\n/g, '\n')
const names = ceNames()
const data = ceCriticalData(src('combat.cc'), src('item.cc'), names)

test('combat.cc gCriticalHitTables / criticalsInit / _cf_table, item.cc _attack_subtype', () => {
    assert.equal(names.DAM_DEAD, 0x80)
    assert.equal(names.SFALL_KILL_TYPE_COUNT, 38)
    assert.deepEqual(data.tables[0][0][0], [4, 0, -1, 0, 0, 5001, 5000]) // MAN, head, effect 0
    // criticalsInit mode 2: MAN uncalled effect 2 → DAM_KNOCKED_DOWN | DAM_BYPASS, message 5019
    assert.equal(data.tables[0][8][2][1], 0x02 | 0x800)
    assert.equal(data.tables[0][8][2][5], 5019)
    // _cf_table row 0 (unarmed): 0, LOSE_TURN, LOSE_TURN, HURT_SELF | KNOCKED_DOWN, CRIP_RANDOM
    assert.deepEqual(data.cf[0], [0, 0x8000, 0x8000, 0x80000 | 0x02, 0x200000])
    assert.deepEqual(data.subtype, [0, 1, 1, 2, 2, 3, 4, 4, 4])
})

const stats = (o) => ({ STR: 5, PER: 5, END: 5, CHA: 5, INT: 5, AGI: 5, LUK: 5, ...o })

test('combat.cc attackComputeCriticalHit: effect 5, invulnerable, Enhanced Knockout', () => {
    const f = {
        killType: 0,
        protoFlags: 0,
        stats: stats({ 'attacker Better Criticals': 200 }),
        weaponPerk: -1,
        hidden: false,
    }
    const c = { seed: 7, defender: 0x1000001, location: 0 }
    // MAN head effect 5: { 6, DAM_DEAD, -1, 0, 0, 5007, 5000 }
    assert.deepEqual(ceCriticalHit(c, f, data, names), {
        multiplier: 6,
        defenderFlags: 0x80,
        attackerFlags: 0x200, // DAM_CRITICAL
        message: 5007,
    })
    assert.equal(ceCriticalHit(c, { ...f, protoFlags: 0x400 }, data, names).multiplier, 2)
    const ko = ceCriticalHit(c, { ...f, weaponPerk: names.PERK_WEAPON_ENHANCED_KNOCKOUT }, data, names)
    assert.equal(ko.defenderFlags, 0x80 | 0x01)
})

test('combat.cc attackComputeCriticalFailure: day 6, the bands, LOSE_TURN, HIT_SELF', () => {
    const f = { protoFlags: 0, stats: stats({ LUK: 30 }), critFail: 3, attackMode: 6, hidden: false, ammo: 9 }
    const c = { seed: 3, attacker: -1, weapon: 9, rounds: 4, day: 5 }
    const none = { attackerFlags: 0, ap: 7, rounds: 4, damage: [], randomTarget: false }
    assert.deepEqual(ceCriticalFailure(c, f, data, names), none) // the dude before day 6
    // LK 30: d100 − 125 ≤ 20 → effect 0; energy row 3 → DAM_LOSE_TURN, AP 0
    assert.deepEqual(ceCriticalFailure({ ...c, day: 6 }, f, data, names), {
        ...none,
        attackerFlags: 0x200 | 0x8000,
        ap: 0,
    })
    // LK −20: d100 + 125 > 95 → effect 4; melee row 1 → DAM_HIT_SELF, one round (not ranged)
    const self = ceCriticalFailure(
        { ...c, day: 6 },
        { ...f, stats: stats({ LUK: -20 }), critFail: 1, attackMode: 3 },
        data,
        names,
    )
    assert.equal(self.attackerFlags, 0x200 | 0x10000)
    assert.deepEqual(self.damage, [{ rounds: 1, multiplier: 2 }])
})
