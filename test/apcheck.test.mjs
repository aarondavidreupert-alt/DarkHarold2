// tools/apcheck.mjs (the action point checker's CE reference) against fallout2-ce item.cc
// weaponGetActionPointCost / weaponGetAttackTypeForHitMode (_attack_subtype) and combat.cc
// unarmedInitVanilla / unarmedGetActionPointCost.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceWeaponAttack, ceReload, ceUnarmed, MOVE_HIT_MODES } from '../tools/apcheck.mjs'

// a rifle: single (6) primary, burst (7) secondary; a knife: swing (3) / throw (5)
const rifle = { extra: { attackMode: 0x76, APCost1: 5, APCost2: 6, maxRange1: 25, maxRange2: 20, perk: -1 } }
const knife = { extra: { attackMode: 0x53, APCost1: 3, APCost2: 4, maxRange1: 1, maxRange2: 12, perk: -1 } }
const c = (o) => ({ dude: true, fastShot: false, bonusHth: false, bonusRof: false, slot: 1, aiming: false, ...o })

test('the proto cost by slot; aimed + 1', () => {
    assert.equal(ceWeaponAttack(c({}), rifle), 5)
    assert.equal(ceWeaponAttack(c({ slot: 2 }), rifle), 6)
    assert.equal(ceWeaponAttack(c({ aiming: true }), rifle), 6)
})

test('the dude: Fast Shot − 1 above range 2; Bonus Rate of Fire − 1 for ranged attacks', () => {
    assert.equal(ceWeaponAttack(c({ fastShot: true, bonusRof: true }), rifle), 3)
    // the knife's swing: range 1, melee → Bonus HtH only
    assert.equal(ceWeaponAttack(c({ fastShot: true, bonusRof: true, bonusHth: true }), knife), 2)
    // its throw: range 12, a throw is neither melee nor ranged
    assert.equal(ceWeaponAttack(c({ slot: 2, fastShot: true, bonusRof: true, bonusHth: true }), knife), 3)
})

test('a critter gets none of the dude’s cuts; never below 1', () => {
    assert.equal(ceWeaponAttack(c({ dude: false, fastShot: true, bonusRof: true }), rifle), 5)
    const cheap = { extra: { ...rifle.extra, APCost1: 1 } }
    assert.equal(ceWeaponAttack(c({ fastShot: true, bonusRof: true }), cheap), 1)
})

test('reload: 1 with PERK_WEAPON_FAST_RELOAD, 0 for the Solar Scorcher, else 2', () => {
    assert.equal(ceReload({ weapon: 398 }, { extra: { perk: 65 } }), 1)
    assert.equal(ceReload({ weapon: 390 }, { extra: { perk: -1 } }), 0)
    assert.equal(ceReload({ weapon: 4 }, rifle), 2)
})

test('unarmed: the table (Palm Strike 6, Piercing Kick 9), Bonus HtH − 1 for the dude, aimed + 1', () => {
    const palm = MOVE_HIT_MODES.indexOf(12)
    const piercingKick = MOVE_HIT_MODES.indexOf(19)
    assert.equal(ceUnarmed(c({ move: palm })), 6)
    assert.equal(ceUnarmed(c({ move: piercingKick, bonusHth: true, aiming: true })), 9)
    assert.equal(ceUnarmed(c({ move: 0, dude: false, bonusHth: true })), 3)
})
