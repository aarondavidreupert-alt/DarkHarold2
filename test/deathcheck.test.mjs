// tools/deathcheck.mjs (the death checker's CE reference) against fallout2-ce actions.cc _pick_death /
// _check_death / actionDamage / _show_death, critter.cc critterKill, object.cc _obj_fix_violence_settings
// and art.cc _art_get_code / artAliasFid.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { A, artCode, artExists, cePickDeath, ceCorpse, ceDrop, fixViolence } from '../tools/deathcheck.mjs'

const all = { has: () => true, flags: 0 }
const none = { has: () => false, flags: 0 }
const pick = (o) => ({
    attacker: 'critter',
    pyromaniac: false,
    bloodyMess: false,
    weapon: -1,
    damage: 10,
    damageType: 0,
    attackerAnim: A.FIRE_BURST,
    hitFromFront: true,
    violence: 3,
    ...o,
})

test('_art_get_code: knockdown / death "b?", single frame "r?", weapon animations need a weapon', () => {
    assert.equal(artCode(A.FALL_BACK), 'ba')
    assert.equal(artCode(A.EXPLODED_TO_NOTHING), 'bl')
    assert.equal(artCode(A.FALL_FRONT_BLOOD_SF), 'rp')
    assert.equal(artCode(A.CALLED_SHOT_PIC), 'na')
    assert.equal(artCode(A.FIRE_SINGLE), null)
})

test('artAliasFid: electrified to nothing comes from the alias line; a fall from the own one', () => {
    const lst = { names: ['reserv', 'nfbrlp', 'hfprim'], alias: [0, 2, 2] }
    const files = new Set(['hfprimbk', 'nfbrlpba'])
    assert.equal(artExists(lst, files, 1, A.ELECTRIFIED_TO_NOTHING), true)
    assert.equal(artExists(lst, files, 1, A.FALL_BACK), true)
    assert.equal(artExists(lst, files, 1, A.EXPLODED_TO_NOTHING), false)
})

test('_pick_death: a burst of 10 normal damage is below 15 — a fall, front when hit from behind', () => {
    assert.equal(cePickDeath(pick({}), all, undefined), A.FALL_BACK)
    assert.equal(cePickDeath(pick({ hitFromFront: false }), all, undefined), A.FALL_FRONT)
})

test('_pick_death: 15 → gNormalDeathAnimations, 45 at maximum blood → gMaximumBloodDeathAnimations', () => {
    assert.equal(cePickDeath(pick({ damage: 15, damageType: 4 }), all, undefined), A.ELECTRIFY)
    assert.equal(cePickDeath(pick({ damage: 45, damageType: 4 }), all, undefined), A.ELECTRIFIED_TO_NOTHING)
    // normal violence stops at the normal one
    assert.equal(cePickDeath(pick({ damage: 45, damageType: 4, violence: 2 }), all, undefined), A.ELECTRIFY)
})

test('_pick_death: a single normal shot — a big hole at 45 with maximum blood only', () => {
    const c = pick({ attackerAnim: A.FIRE_SINGLE, damage: 45 })
    assert.equal(cePickDeath(c, all, undefined), A.BIG_HOLE)
    assert.equal(cePickDeath({ ...c, violence: 2 }, all, undefined), A.FALL_BACK)
})

test('_pick_death: the Molotov is fire at 5 / 15; the dude with Pyromaniac 1 / 1; Flameboy / 3', () => {
    assert.equal(cePickDeath(pick({ weapon: 159, damage: 15, damageType: 0 }), all, undefined), A.FIRE_DANCE)
    assert.equal(cePickDeath(pick({ weapon: 159, damage: 5, violence: 2 }), all, undefined), A.CHARRED_BODY)
    const pyro = pick({ attacker: 'dude', pyromaniac: true, damageType: 2, damage: 1 })
    assert.equal(cePickDeath(pyro, all, undefined), A.FIRE_DANCE)
    // 15 / 3 = 5, 45 / 3 = 15
    assert.equal(cePickDeath(pick({ damageType: 2, damage: 15, weapon: 400 }), all, 67), A.FIRE_DANCE)
})

test('_pick_death: melee is a fall but for the dude with Bloody Mess at maximum blood', () => {
    const c = pick({ attackerAnim: A.SWING_ANIM, damage: 99 })
    assert.equal(cePickDeath(c, all, undefined), A.FALL_BACK)
    assert.equal(cePickDeath({ ...c, attacker: 'dude', bloodyMess: true }, all, undefined), A.BIG_HOLE)
})

test('_pick_death: CRITTER_SPECIAL_DEATH explodes from normal violence; _check_death without art falls', () => {
    const special = { has: () => true, flags: 0x1000 }
    assert.equal(cePickDeath(pick({ violence: 2 }), special, undefined), A.EXPLODED_TO_NOTHING)
    assert.equal(cePickDeath(pick({ violence: 1 }), special, undefined), A.FALL_BACK)
    // no art at all, hit from behind: no fall front either → ANIM_FALL_FRONT
    assert.equal(cePickDeath(pick({ hitFromFront: false, damage: 99 }), none, undefined), A.FALL_FRONT)
})

test('_obj_fix_violence_settings: gory single frames become a plain fall below the level that shows them', () => {
    assert.equal(fixViolence(A.SLICED_IN_HALF_SF, 2), A.FALL_FRONT_SF)
    assert.equal(fixViolence(57, 2), 57)
    assert.equal(fixViolence(A.FALL_BACK_BLOOD_SF, 0), A.FALL_BACK_SF)
    assert.equal(fixViolence(A.FALL_BACK_BLOOD_SF, 3), A.FALL_BACK_BLOOD_SF)
})

test('critterKill: lying after a fall keeps it; standing — the death frame, without art the blood fall', () => {
    assert.equal(ceCorpse({ prone: 'back', violence: 3, deathFrame: -1 }, none), A.FALL_BACK_SF)
    assert.equal(ceCorpse({ prone: 'front', violence: 3, deathFrame: -1 }, none), A.FALL_BACK_SF)
    assert.equal(ceCorpse({ prone: 'front', violence: 3, deathFrame: -1 }, all), A.FALL_FRONT_SF)
    assert.equal(ceCorpse({ prone: 'none', violence: 3, deathFrame: -1 }, all), A.FALL_FRONT_BLOOD_SF)
    assert.equal(ceCorpse({ prone: 'none', violence: 3, deathFrame: 99 }, all), A.FALL_FRONT_BLOOD_SF)
    assert.equal(ceCorpse({ prone: 'none', violence: 3, deathFrame: 41 }, all), 41)
    assert.equal(ceCorpse({ prone: 'none', violence: 1, deathFrame: 58 }, none), A.FALL_BACK_BLOOD_SF) // minimal violence ends at ANIM_FIRE_DANCE_SF: 62 stays
})

test('actionDamage / _show_death: electrified or exploded to nothing drops all, unless NO_DROP', () => {
    assert.deepEqual(ceDrop({ damageType: 4, violence: 3, hitFromFront: true }, all), {
        anim: A.ELECTRIFIED_TO_NOTHING,
        drops: true,
    })
    assert.deepEqual(ceDrop({ damageType: 6, violence: 3, hitFromFront: true }, { has: () => true, flags: 0x40 }), {
        anim: A.EXPLODED_TO_NOTHING,
        drops: false,
    })
    assert.deepEqual(ceDrop({ damageType: 6, violence: 2, hitFromFront: true }, all), {
        anim: A.FALL_BACK,
        drops: false,
    })
})
