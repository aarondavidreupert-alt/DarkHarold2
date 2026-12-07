// tools/aicheck.mjs (the combat AI checker's CE reference) against fallout2-ce, worked out by
// hand from the CE function named in each test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CeAi, artCode } from '../tools/aicheck.mjs'

// proto stand-ins: attackMode low nibble primary, high nibble secondary (item.cc _attack_anim)
const weapon = (pid, extra) => ({
    pid,
    extra: {
        subType: 3,
        attackMode: 6,
        animCode: 5,
        APCost1: 5,
        APCost2: 6,
        minDmg: 5,
        maxDmg: 12,
        cost: 100,
        perk: -1,
        dmgType: 0,
        maxRange1: 20,
        maxRange2: 15,
        caliber: 0,
        weaponFlags: 0,
        itemFlags: 0,
        minST: 1,
        ammoPID: -1,
        ...extra,
    },
})
const ammo = (pid, caliber) => ({ pid, extra: { subType: 4, caliber } })
const items = {
    1: weapon(1, { attackMode: 6, animCode: 5, caliber: 2 }), // pistol: hj
    2: weapon(2, { attackMode: 0x54, animCode: 4, maxRange1: 2, maxRange2: 8, APCost1: 4 }), // spear: thrust gf, throw gm
    3: weapon(3, { attackMode: 3, animCode: 1, minDmg: 10, maxDmg: 20, cost: 50, APCost1: 3, maxRange1: 1 }), // knife: swing dg
    4: weapon(4, { attackMode: 3, animCode: 1, minDmg: 12, maxDmg: 20, cost: 300, APCost1: 3, maxRange1: 1 }), // knife within 5 of #3
    5: ammo(5, 2),
    6: ammo(6, 9),
    383: weapon(383, { attackMode: 0x43, animCode: 1 }), // the Shiv
}
const critters = { 1: { pid: 1, extra: { bodyType: 0, flags: 0, damageType: 0 } } }
const skills = {
    'Small Guns': 80,
    'Big Guns': 20,
    'Energy Weapons': 20,
    Unarmed: 60,
    'Melee Weapons': 70,
    Throwing: 50,
}
const page = (over = {}) => ({
    skills,
    stats: { INT: 6, STR: 6, PER: 6 },
    art: ['aa', 'aq', 'ar', 'as', 'hj', 'gf', 'gm', 'dg', 'dm'],
    defenderAC: 10,
    lof: 0,
    ambient: 65536,
    ...over,
})
const npc = (over = {}, r = page()) =>
    new CeAi(
        {
            attackerPid: 0x1000001,
            int: 6,
            str: 6,
            ap: 10,
            crippled: 0,
            bestWeapon: 'no_pref',
            areaAttackMode: 'always',
            secondaryFreq: 1,
            calledFreq: 1,
            minToHit: 0,
            inventory: [],
            hand: -1,
            defenderPid: 0x1000001,
            distance: 5,
            dir: 0,
            multihex: false,
            difficulty: 100,
            calledSecondary: false,
            seed: 1,
            ...over,
        },
        r,
        items,
        critters,
    )

test('art.cc _art_get_code: attack art letters by weapon code and animation', () => {
    assert.equal(artCode(45, 5), 'hj') // ANIM_FIRE_SINGLE, pistol code 5: 'd' + 4, 'c' + 7
    assert.equal(artCode(42, 1), 'dg') // ANIM_SWING_ANIM with a knife
    assert.equal(artCode(18, 4), 'gm') // ANIM_THROW_ANIM: the spear's own throw
    assert.equal(artCode(18, 0), 'as') // any other throw
    assert.equal(artCode(16, 3), 'aq') // ANIM_THROW_PUNCH ignores the weapon
    assert.equal(artCode(45, 0), null) // weapon animations need a weapon
})

test('combat_ai.cc _ai_search_inven_weap / _ai_best_weapon: preference order, then damage within 5, then cost', () => {
    // ranged first with no_pref: the pistol (loaded) beats both knives
    const a = npc({
        inventory: [
            { pid: 3, ammo: 0 },
            { pid: 1, ammo: 3 },
            { pid: 4, ammo: 0 },
        ],
    })
    assert.equal(a.search(true), 1)
    // melee only: knife #3 avg 15, #4 avg 16 — within 5, so the dearer one (#4)
    assert.equal(
        npc({
            bestWeapon: 'melee',
            inventory: [
                { pid: 3, ammo: 0 },
                { pid: 4, ammo: 0 },
            ],
        }).search(true),
        1,
    )
    // the AP check uses the primary cost: 5 > 4 AP leaves the pistol out
    assert.equal(
        npc({
            ap: 4,
            inventory: [
                { pid: 1, ammo: 3 },
                { pid: 3, ammo: 0 },
            ],
        }).search(true),
        1,
    )
    // item.cc itemGetType: the Shiv is ITEM_TYPE_MISC, never found as a weapon
    assert.equal(npc({ inventory: [{ pid: 383, ammo: 0 }] }).search(true), -1)
})

test('combat_ai.cc aiHaveAmmo: an empty gun needs fitting ammo; a misfit unwields a short-range hand', () => {
    const fits = npc({
        inventory: [
            { pid: 1, ammo: 0 },
            { pid: 5, ammo: 10 },
        ],
    })
    assert.equal(fits.search(true), 0)
    // ammo of another caliber, a knife (range 1 < 3) in the right hand: _inven_unwield
    const misfit = npc({
        inventory: [
            { pid: 3, ammo: 0 },
            { pid: 1, ammo: 0 },
            { pid: 6, ammo: 10 },
        ],
        hand: 0,
    })
    assert.equal(misfit.search(true), -1)
    assert.equal(misfit.unwielded, true)
})

test('combat_ai.cc _ai_can_use_weapon: the secondary hit mode checks the PRIMARY attack type', () => {
    // a spear (primary thrust = melee) with unarmed_over_throw: the throw is preferred, but
    // the primary's type is not, so _ai_pick_hit_mode keeps the primary
    const s = npc({ bestWeapon: 'unarmed_over_throw', inventory: [{ pid: 2, ammo: 0 }], hand: 0, distance: 3 })
    assert.equal(s.pickHitMode(), 'primary')
    // with no_pref the throw is used (always; range 8, 6 AP; another weapon or a failed INT roll
    // — here nothing else to fall back on, and INT 6 against randomBetween(1, 10))
    const t = npc({
        inventory: [
            { pid: 2, ammo: 0 },
            { pid: 3, ammo: 0 },
        ],
        hand: 0,
        distance: 3,
    })
    assert.equal(t.pickHitMode(), 'secondary')
    // both arms crippled: no weapon at all
    assert.equal(npc({ crippled: 3, inventory: [{ pid: 3, ammo: 0 }] }).search(true), -1)
})

test('combat_ai.cc _ai_called_shot: the location drawn is the hit mode of the chance tested', () => {
    // _determine_to_hit(attacker, defender, hitMode, hitLocation) with its parameters swapped: a
    // pistol (hit mode 2) tests the chance at location 2 (right arm, −30 ranged), in the hit mode
    // numbered like the location drawn — 4 / 5 / 8 unarmed: Unarmed 60 − AC 10 − 30 / 2 = 35
    const c = npc({ inventory: [{ pid: 1, ammo: 3 }], hand: 0 })
    const unarmed = c.toHit(null, false, 'rightArm', true)
    assert.equal(unarmed, 35)
    // the pistol's own chance there (hit mode 2): distance term 5 − 2 × PER 6 = −7 (not below
    // −2 × 6), × −4 = +28 → 80 + 28 − AC 10 − 30 = 68
    assert.equal(c.toHit(items[1], false, 'rightArm'), 68)
    // a hit mode without an attack (3: the pistol's secondary): skill −5, not ranged → −5 − 10 − 15
    assert.equal(c.toHit(items[1], true, 'rightArm'), -30)
})
