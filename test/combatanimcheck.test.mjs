// tools/combatanimcheck.mjs (the combat animation checker's CE reference) against fallout2-ce
// art.cc _art_get_code, game_sound.cc sfxBuildCharName and actions.cc _action_melee / _action_ranged /
// _show_damage / _show_damage_to_object / _pick_fall / _action_blood / actionKnockdown / _show_death.
// Expected values worked out from that source by hand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceArtCode, critterArt, charSound, ceCombatAnim, soundKind, ANIM, DAM } from '../tools/combatanimcheck.mjs'

// one art line, 'hmtest', with the files listed (its own alias)
const art = (codes, wt = 0) =>
    critterArt({ names: ['', 'hmtest'], alias: [0, 1] }, new Set(codes.map((c) => 'hmtest' + c)), 1, wt)
const ALL = ['aa', 'an', 'ao', 'ap', 'aq', 'ar', 'ba', 'bb', 'bd', 'be', 'bj', 'bk', 'bm', 'bn', 'bo', 'bp', 'ch', 'cj']
const PISTOL = ['ha', 'hh', 'hj', 'hi', 'ao']
const pistol = { pid: 8, extra: { dmgType: 0, attackMode: 6, animCode: 5, perk: -1 } }
const plasma = { pid: 24, extra: { dmgType: 3, attackMode: 6, animCode: 5, perk: -1 } }

/** A case and the facts with defaults: an unarmed punch hit, the defender facing the attacker. */
function run(c, f = {}) {
    const frames = f.frames ?? {}
    return ceCombatAnim(
        {
            weapon: -1,
            facing: 'toward',
            hit: true,
            critical: false,
            defenderFlags: 0,
            damage: 10,
            knockback: 0,
            violence: 3,
            ...c,
        },
        {
            atk: art(ALL),
            def: art(ALL),
            weapon: null,
            weaponCode: 0,
            attackAnim: ANIM.PUNCH,
            projectile: false,
            defFlags: 0,
            ahead: [false, false],
            behind: [false, false],
            kbBlocked: 0,
            actionFrame: (a, anim) => frames[anim] ?? 0,
            attackerRotation: 0,
            defenderRotation: 3,
            ...f,
        },
    )
}

test('art.cc _art_get_code: the file code of an animation for a weapon type', () => {
    assert.equal(ceArtCode(16, 0), 'aq') // ANIM_THROW_PUNCH: 'a' + ('a' + 16)
    assert.equal(ceArtCode(0, 5), 'ha') // stand with a pistol: 'd' + 4, 'a'
    assert.equal(ceArtCode(43, 5), 'hh') // ANIM_POINT: 'c' + 5
    assert.equal(ceArtCode(44, 5), 'hi')
    assert.equal(ceArtCode(45, 5), 'hj')
    assert.equal(ceArtCode(41, 0), null) // a weapon animation unarmed: no file
    assert.equal(ceArtCode(13, 0), 'an') // ANIM_DODGE_ANIM unarmed
    assert.equal(ceArtCode(13, 3), 'fe') // … with a weapon: 'd' + 2, 'e'
    assert.equal(ceArtCode(14, 5), 'ao') // the hit animations have no weapon form
    assert.equal(ceArtCode(18, 4), 'gm') // a spear thrown
    assert.equal(ceArtCode(18, 1), 'dm') // a knife thrown
    assert.equal(ceArtCode(18, 0), 'as') // anything else thrown
    assert.equal(ceArtCode(20, 5), 'ba') // the knockdown and death animations: 'b' + …
    assert.equal(ceArtCode(34, 0), 'bo') // ANIM_FALL_BACK_BLOOD
    assert.equal(ceArtCode(36, 0), 'ch') // ANIM_PRONE_TO_STANDING
    assert.equal(ceArtCode(37, 0), 'cj') // ANIM_BACK_TO_STANDING
    assert.equal(ceArtCode(49, 0), 'rb') // ANIM_FALL_FRONT_SF
})

test('game_sound.cc sfxBuildCharName: falls dying / passing out, unarmed contact', () => {
    const a = art(ALL)
    assert.equal(charSound(a, ANIM.FALL_BACK, 4), 'HMTESTZA') // CHARACTER_SOUND_EFFECT_DIE
    assert.equal(charSound(a, ANIM.FALL_FRONT, 3), 'HMTESTYB') // PASS_OUT
    assert.equal(charSound(a, ANIM.FALL_BACK, 1), 'HMTESTBA') // KNOCKDOWN keeps the code
    assert.equal(charSound(a, ANIM.PUNCH, 5), 'HMTESTZQ') // CONTACT
    assert.equal(charSound(a, 23, 4), 'HMTESTBD') // DIE only marks a fall
    assert.equal(soundKind('WH1XXXX1'), 'WH')
})

test('_action_melee hit → _show_damage_to_object: the hit animation of the side hit, with its sound', () => {
    const front = run({})
    assert.deepEqual(front.attacker, ['aq'])
    assert.deepEqual(front.defender, ['ao'])
    assert.deepEqual(front.sounds, ['HMTESTAQ', 'HMTESTZQ', 'HMTESTAO'])
    // from behind: ANIM_HIT_FROM_BACK when the art exists, else from the front
    assert.deepEqual(run({ facing: 'away' }).defender, ['ap'])
    assert.deepEqual(run({ facing: 'away' }, { def: art(ALL.filter((c) => c !== 'ap')) }).defender, ['ao'])
})

test('_action_melee miss: the dodge timed so that the two action frames meet', () => {
    // attack action frame 6, dodge 1: the dodge starts on the attacker's frame 5
    const early = run({ hit: false }, { frames: { [ANIM.PUNCH]: 6, [ANIM.DODGE]: 1 } })
    assert.deepEqual(early.defender, ['an'])
    assert.deepEqual(early.dodge, { attackerFrame: 5, dodgeFrame: null })
    assert.deepEqual(early.sounds, ['HMTESTAQ', 'HMTESTAN'])
    // dodge action frame 7 > 6: the dodge first, the attack on its frame 1
    const late = run({ hit: false }, { frames: { [ANIM.PUNCH]: 6, [ANIM.DODGE]: 7 } })
    assert.deepEqual(late.dodge, { attackerFrame: -1, dodgeFrame: 1 })
})

test('_action_melee critical miss: the hit branch (0x300) — no dodge, the HIT sound, the attacker flinches', () => {
    const r = run({ hit: false, critical: true })
    assert.deepEqual(r.defender, [])
    assert.equal(r.dodge, null)
    assert.deepEqual(r.attacker, ['aq', 'ao'])
    assert.deepEqual(r.sounds, ['HMTESTAQ', 'HMTESTZQ', 'HMTESTAO'])
})

test('_action_ranged without a projectile: point, attack, unpoint; a miss dodges silently, a hit is silent', () => {
    const f = { atk: art(PISTOL, 5), weapon: pistol, weaponCode: 5, attackAnim: ANIM.FIRE_SINGLE, frames: { 45: 4 } }
    const miss = run({ weapon: 8, hit: false }, f)
    assert.deepEqual(miss.attacker, ['hh', 'hj', 'hi'])
    assert.deepEqual(miss.defender, ['an'])
    assert.deepEqual(miss.dodge, { attackerFrame: 4, dodgeFrame: null })
    assert.deepEqual(miss.sounds, ['WA'])
    const hit = run({ weapon: 8 }, f)
    assert.deepEqual(hit.sounds, ['WA', 'HMTESTAO'])
    // a critical miss: no dodge; the attacker's own damage before ANIM_UNPOINT
    const crit = run({ weapon: 8, hit: false, critical: true }, f)
    assert.deepEqual(crit.defender, [])
    assert.deepEqual(crit.attacker, ['hh', 'hj', 'ao', 'hi'])
})

test('_action_ranged with a projectile: its flying and HIT sounds, on a miss too; no dodge', () => {
    const f = { atk: art(PISTOL, 5), weapon: plasma, weaponCode: 5, attackAnim: ANIM.FIRE_SINGLE, projectile: true }
    const miss = run({ weapon: 24, hit: false }, f)
    assert.deepEqual(miss.defender, [])
    assert.deepEqual(miss.sounds, ['WA', 'WF', 'WH'])
})

test('_show_damage_to_object death: _pick_death’s normal and maximum blood animations', () => {
    const shot = { atk: art(PISTOL, 5), weaponCode: 5, attackAnim: ANIM.FIRE_SINGLE }
    // a single shot of normal damage at maximum blood, 45 and more: ANIM_BIG_HOLE, its DIE sound
    const big = run({ weapon: 8, defenderFlags: DAM.DEAD, damage: 60 }, { ...shot, weapon: pistol })
    assert.deepEqual(big.defender, ['bd'])
    assert.deepEqual(big.sounds, ['WA', 'HMTESTBD'])
    assert.equal(big.dead, true)
    assert.equal(big.flat, true)
    // plasma, 45 and more at maximum blood: melted to nothing (gMaximumBloodDeathAnimations[3])
    const melt = run({ weapon: 24, defenderFlags: DAM.DEAD, damage: 50 }, { ...shot, weapon: plasma })
    assert.deepEqual(melt.defender, ['bm'])
    // … without that art the normal table's charred body; at normal violence the normal one too
    assert.deepEqual(
        run(
            { weapon: 24, defenderFlags: DAM.DEAD, damage: 50 },
            { ...shot, weapon: plasma, def: art(ALL.filter((c) => c !== 'bm')) },
        ).defender,
        ['be'],
    )
    assert.deepEqual(
        run({ weapon: 24, defenderFlags: DAM.DEAD, damage: 50, violence: 2 }, { ...shot, weapon: plasma }).defender,
        ['be'],
    )
    // electrical at maximum blood: electrified to nothing — _show_death drops what it carried
    const elec = { pid: 16, extra: { dmgType: 4, attackMode: 6, animCode: 5, perk: -1 } }
    const zap = run({ weapon: 16, defenderFlags: DAM.DEAD, damage: 50 }, { ...shot, weapon: elec })
    assert.deepEqual(zap.defender, ['bk'])
    assert.equal(zap.dropped, 1)
    assert.equal(
        run({ weapon: 16, defenderFlags: DAM.DEAD, damage: 50 }, { ...shot, weapon: elec, defFlags: 0x40 }).dropped,
        0,
    )
    // CRITTER_FLAT: the corpse is not made flat
    assert.equal(run({ defenderFlags: DAM.DEAD }, { defFlags: 0x800 }).flat, false)
})

test('_show_damage_to_object death: a fall — DIE sound, _pick_fall, _action_blood; the knockback slide', () => {
    // minimal violence (1): no table, a fall back hit from the front; DIE sound, then the blood pool
    const fall = run({ defenderFlags: DAM.DEAD, violence: 1 })
    assert.deepEqual(fall.defender, ['ba', 'bo'])
    assert.ok(fall.sounds.includes('HMTESTZA'))
    // hit from behind: a fall front; a blocker 1–2 hexes ahead turns it into a fall back
    assert.deepEqual(run({ defenderFlags: DAM.DEAD, violence: 0, facing: 'away' }).defender, ['bb'])
    const turned = run({ defenderFlags: DAM.DEAD, violence: 0, facing: 'away' }, { ahead: [false, true] })
    assert.deepEqual(turned.defender, ['ba'])
    assert.ok(turned.sounds.includes('HMTESTZB')) // (the sound of the fall picked first)
    // knocked back while dying: actionKnockdown (KNOCKDOWN sound, no DIE), then the blood pool
    const kb = run({ defenderFlags: DAM.DEAD, violence: 1, knockback: 3 })
    assert.deepEqual(kb.defender, ['ba', 'bo'])
    assert.equal(kb.slid, 3)
    assert.ok(kb.sounds.includes('HMTESTBA') && !kb.sounds.includes('HMTESTZA'))
    // the first blocked hex 2 away: distance 2 − 1, less CE's extra step: none
    assert.equal(run({ defenderFlags: DAM.DEAD, violence: 1, knockback: 3 }, { kbBlocked: 2 }).slid, 0)
    assert.equal(run({ defenderFlags: DAM.DEAD, violence: 1, knockback: 5 }, { kbBlocked: 4 }).slid, 2)
    // blocked only beyond the distance: the whole of it
    assert.equal(run({ defenderFlags: DAM.DEAD, violence: 1, knockback: 3 }, { kbBlocked: 4 }).slid, 3)
    // CRITTER_NO_KNOCKBACK: no slide, the DIE path
    assert.equal(run({ defenderFlags: DAM.DEAD, violence: 1, knockback: 3 }, { defFlags: 0x4000 }).slid, 0)
})

test('_show_damage_to_object death by fire at maximum blood: the fire dance, then burned to nothing', () => {
    // (a single shot: a swing of fire damage would only fall — _pick_death's melee branch)
    const fire = { pid: 9, extra: { dmgType: 2, attackMode: 6, animCode: 5, perk: -1 } }
    const r = run(
        { weapon: 9, defenderFlags: DAM.DEAD, damage: 50 },
        { weapon: fire, weaponCode: 5, attackAnim: ANIM.FIRE_SINGLE, atk: art(PISTOL, 5) },
    )
    assert.deepEqual(r.defender, ['bn', 'bj'])
    assert.equal(r.slid, null) // (a random run)
})

test('_show_damage_to_object alive: knocked down, on fire, knocked back', () => {
    // knocked down from the front: a fall back, its sound UNUSED; from behind against a blocker behind
    const down = run({ defenderFlags: DAM.KNOCKED_DOWN })
    assert.deepEqual(down.defender, ['ba'])
    assert.ok(down.sounds.includes('HMTESTBA'))
    assert.deepEqual(run({ defenderFlags: DAM.KNOCKED_DOWN }, { behind: [true, false] }).defender, ['bb'])
    // knocked down and back: the slide's KNOCKDOWN sound as well
    const downKb = run({ defenderFlags: DAM.KNOCKED_DOWN, knockback: 2 })
    assert.deepEqual(downKb.sounds.filter((s) => s === 'HMTESTBA').length, 2)
    assert.equal(downKb.slid, 2)
    // on fire: the fire dance
    assert.deepEqual(run({ defenderFlags: DAM.ON_FIRE }).defender, ['bn'])
    // knocked back only: the knockdown, then back to standing / prone to standing
    assert.deepEqual(run({ knockback: 1 }).defender, ['ba', 'cj'])
    assert.deepEqual(run({ knockback: 1, facing: 'away' }).defender, ['bb', 'ch'])
    // a fall front without its art falls back
    assert.deepEqual(run({ knockback: 1, facing: 'away' }, { def: art(ALL.filter((c) => c !== 'bb')) }).defender, [
        'ba',
        'cj',
    ])
})
