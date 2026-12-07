// tools/ceCombat.mjs (the combat checker's CE reference) against fallout2-ce, worked out by hand
// from the CE function named in each test, with C integer division.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toHit, critChance, damage, critterStat, weaponSkill, damageRange } from '../tools/ceCombat.mjs'
import { makeCases, protoPools } from '../tools/combatcheck.mjs'

// A long-range two-handed rifle (attack mode 6 single, PERK_WEAPON_LONG_RANGE 58, min ST 5)
const rifle = { pid: 1, extra: { attackMode: 6, perk: 58, minST: 5, weaponFlags: 2, dmgType: 0, minDmg: 8, maxDmg: 20 } }
const full = { light: 65536, ambient: 65536, lof: 0, region: 'torso', difficulty: 100, sameTeam: true }

test('toHit: ranged distance and perception (combat.cc attackDetermineToHit)', () => {
    // skill 80; distanceMod = 20 − 4 × (PER 8 − 2) = −4 (dude: perception − 2), not below −2 × 8;
    // negative → × −4 = +16 → 96; min ST 5 − 6 < 0; AC 10 → 86; torso 0; full light
    const a = { ...full, isPlayer: true, weapon: rifle, skills: { 'Small Guns': 80 }, PER: 8, STR: 6 }
    assert.equal(toHit({ ...a, distance: 20, targetAC: 10 }), 86)
    // One Hander with a two-handed weapon −40; min ST 5 − STR 3 = 2 → −40
    assert.equal(toHit({ ...a, distance: 20, targetAC: 10, oneHander: true, STR: 3 }), 6)
    // 95 cap
    assert.equal(toHit({ ...a, distance: 1, targetAC: 0 }), 95)
})

test('toHit: unarmed, half location penalty, blind, knocked down, difficulty', () => {
    // Unarmed 60 − AC 5 = 55; head −40 / 2 = −20 → 35; blind −25 → 10; knocked +40 → 50;
    // an NPC not on the dude's team at combat difficulty hard (+20) → 70; no darkness for NPCs
    const a = { ...full, isPlayer: false, weapon: null, skills: { Unarmed: 60 }, targetAC: 5, region: 'head' }
    assert.equal(toHit({ ...a, blind: true, knocked: true, sameTeam: false, difficulty: 125, light: 0 }), 70)
})

test('toHit: darkness tiers for the dude (combat.cc attackDetermineToHit, object.cc objectGetLightIntensity)', () => {
    const a = { ...full, isPlayer: true, weapon: null, skills: { Unarmed: 90 }, targetAC: 0, ambient: 0 }
    assert.equal(toHit({ ...a, light: 26214 }), 50) // ≤ 26214: −40
    assert.equal(toHit({ ...a, light: 39321 }), 65) // ≤ 39321: −25
    assert.equal(toHit({ ...a, light: 52428 }), 80) // ≤ 52428: −10
    assert.equal(toHit({ ...a, light: 0, ambient: 52429 }), 90) // the ambient light is the floor
})

test('critChance and weaponSkill (combat.cc attackCompute, item.cc weaponGetSkillForHitMode)', () => {
    assert.equal(critChance(5, 'eyes'), 65) // 5 − (−60)
    assert.equal(weaponSkill({ extra: { attackMode: 6, dmgType: 1 } }, false), 'Energy Weapons') // laser
    assert.equal(weaponSkill({ extra: { attackMode: 7, weaponFlags: 1 } }, false), 'Big Guns') // BigGun 0x100
    assert.equal(weaponSkill({ extra: { attackMode: 0x53 } }, true), 'Throwing') // a spear's throw
})

test('damage: vanilla formula, one round (combat.cc attackComputeDamage)', () => {
    // roll 15 × 2 (normal hit) = 30, ammo 1/1, / 2 = 15, × 100 / 100, − DT 4 = 11, − 11 × 30 / 100 = 3 → 8
    const d = { isPlayer: false, weapon: rifle, ammo: null, rd: 15, critMult: 2, DT: 4, DR: 30, difficulty: 100 }
    assert.deepEqual(damage(d), { damage: 8, knockback: 0 })
    // DAM_BYPASS: DT 20 × 4 / 100 = 0, DR 20 × 30 / 100 = 6 → 15 − 15 × 6 / 100 = 15 − 0 = 15
    assert.equal(damage({ ...d, bypass: true }).damage, 15)
    // ammo DR modifier −25 → DR 5; ammo divisor 2: 30 / 2 = 15 / 2 = 7 − 4 = 3 − 0 = 3
    const ammo = { extra: { damMult: 1, damDiv: 2, 'DR modifier': -25 } }
    assert.equal(damage({ ...d, ammo }).damage, 3)
})

test('critterStat: armor in the bonus, clamped to gStatDescriptions (stat.cc critterGetStat)', () => {
    const critter = { extra: { baseStats: { 'DR Laser': 0, AC: 5 }, bonusStats: { 'DR Laser': 80, AC: 0 } } }
    const armor = { extra: { AC: 20, stats: { 'DR Laser': 20 } } }
    assert.equal(critterStat(critter, 'DR Laser', armor), 90) // 100 → DR max 90
    assert.equal(critterStat(critter, 'AC', armor), 25)
})

test('damageRange: melee damage and Bonus HtH Damage (item.cc weaponGetDamage)', () => {
    const club = { extra: { attackMode: 3, minDmg: 1, maxDmg: 6 } }
    assert.deepEqual(damageRange(club, false, 3, true, 1), [3, 9])
    assert.deepEqual(damageRange(rifle, false, 3, true, 1), [8, 20])
})

test('makeCases: repeatable for a seed', () => {
    const pro = {
        items: { 1: rifle, 2: { pid: 2, extra: { subType: 0, AC: 5 } } },
        critters: { 1: { pid: 5, extra: { baseStats: {} } } },
    }
    rifle.extra.subType = 3
    const a = makeCases(protoPools(pro), 20, 3)
    assert.deepEqual(a, makeCases(protoPools(pro), 20, 3))
    assert.ok(a.every((c) => c.targetPid === 0x1000005))
})
