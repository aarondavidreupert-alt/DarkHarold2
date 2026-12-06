// tools/logcheck.mjs (the combat message checker's CE reference) against fallout2-ce combat.cc
// _combat_display / combatCopyDamageAmountDescription / combatAddDamageFlagsDescription /
// hitLocationGetName and art.cc artInit (_anon_alias). The message texts are stand-ins, numbered as
// in combat.msg.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceDisplay, parseLst, cfmt, DAM_HIT, DAM_CRITICAL, DAM_DEAD } from '../tools/logcheck.mjs'

const msg = {
    107: 'TOO WEAK',
    108: ' and ',
    200: 'ko(you)',
    201: 'down(you)',
    207: 'killed(you)',
    301: 'down(him)',
    306: 'blind(him)',
    307: 'killed(him)',
    407: 'killed(her)',
    506: 'You',
    514: '%s critmissed',
    515: '%s missed',
    523: '%s hit 1',
    527: '%s hit 0',
    534: '%s critmissed and took %d',
    608: 'Oops! %s instead of you!',
    609: 'Oops! %s instead of %s!',
    612: '%s hit in %s for %d',
    613: '%s hit for %d',
    620: '%s crit for %d',
    623: '%s hit for 1',
    711: '%s crit in %s for %d',
    713: '%s(f) hit for %d',
    1110: 'the head',
    5000: ' CRIT TEXT',
}
const alias = [62, 11, 11]
const who = (o) => ({ dude: false, name: 'Rat', female: false, art: 1, dead: false, ...o })
const caseOf = (o) => ({
    attackerFlags: DAM_HIT,
    defenderFlags: 0,
    attackerDamage: 0,
    defenderDamage: 5,
    location: 3,
    critMessage: -1,
    extras: [],
    weapon: -1,
    dudeFemale: false,
    str: 5,
    handling: false,
    brief: false,
    ...o,
})
const actors = (o) => {
    const attacker = who({ dude: true, name: '' })
    const defender = who({})
    return { attacker, defender, oops: defender, extras: [], minST: 0, ...o }
}

test('artInit: _anon_alias is the number after the first comma, else the tribal male', () => {
    const lst = parseLst('reserv\nhapowr,21,1\nhmwarr,11,1\n')
    assert.deepEqual(lst.alias.slice(0, 3), [2, 21, 11])
    assert.equal(lst.names[2], 'hmwarr')
})

test('snprintf %s / %d', () => {
    assert.equal(cfmt('%s hit for %d', 'Rat', 7), 'Rat hit for 7')
})

test('_combat_display: a plain torso hit — combatCopyDamageAmountDescription (613)', () => {
    assert.deepEqual(ceDisplay(caseOf({}), actors({}), msg, alias), ['Rat hit for 5.'])
})

test('an uncalled shot is the torso; a female defender uses 700 + 13', () => {
    const w = actors({ defender: who({ female: true }) })
    w.oops = w.defender
    assert.deepEqual(ceDisplay(caseOf({ location: 8 }), w, msg, alias), ['Rat(f) hit for 5.'])
})

test('aimed: hitLocationGetName 1000 + 10 × alias + location; critical 711 for a female', () => {
    const w = actors({ defender: who({ female: true }) })
    w.oops = w.defender
    const c = caseOf({ location: 0, attackerFlags: DAM_HIT | DAM_CRITICAL })
    assert.deepEqual(ceDisplay(c, w, msg, alias), ['Rat crit in the head for 5.'])
})

test('combatAddDamageFlagsDescription: ", a and b" without HIT / CRITICAL; dead alone', () => {
    const c = caseOf({ defenderFlags: 0x02 | 0x40 | DAM_HIT })
    assert.deepEqual(ceDisplay(c, actors({}), msg, alias), ['Rat hit for 5, down(him) and blind(him).'])
    const d = caseOf({ defenderFlags: DAM_DEAD | 0x02 })
    assert.deepEqual(ceDisplay(d, actors({}), msg, alias), ['Rat hit for 5 and killed(him).'])
})

test('a verbose critical with a message: appended, and on death "<name> was killed" on its own line', () => {
    const c = caseOf({ attackerFlags: DAM_HIT | DAM_CRITICAL, critMessage: 5000, defenderFlags: DAM_DEAD })
    assert.deepEqual(ceDisplay(c, actors({}), msg, alias), ['Rat crit for 5 CRIT TEXT.', 'Rat killed(him).'])
    // brief: the flags instead
    assert.deepEqual(ceDisplay({ ...c, brief: true }, actors({}), msg, alias), ['Rat crit for 5 and killed(him).'])
})

test('a defender already dead gets no line; the dude too weak for his weapon gets 107', () => {
    const w = actors({ defender: who({ dead: true }), minST: 8 })
    w.oops = w.defender
    // 8 − 3 (Weapon Handling) = 5, not above STR 5
    assert.deepEqual(ceDisplay(caseOf({ weapon: 10, handling: true }), w, msg, alias), [])
    assert.deepEqual(ceDisplay(caseOf({ weapon: 10 }), w, msg, alias), ['TOO WEAK'])
})

test('Oops: 608 when the dude was hit instead, else 609 with the oops name; then the defender line', () => {
    const w = actors({
        attacker: who({ name: 'Ant' }),
        oops: { dude: true, name: '', female: false, art: 0, dead: false },
    })
    assert.deepEqual(ceDisplay(caseOf({}), w, msg, alias), ['Oops! Rat instead of you!.', 'Rat hit for 5.'])
    const v = actors({ attacker: who({ name: 'Ant' }), oops: who({ name: 'Bug' }) })
    assert.deepEqual(ceDisplay(caseOf({}), v, msg, alias), ['Oops! Rat instead of Bug!.', 'Rat hit for 5.'])
})

test('a miss: 515; a critical miss with damage 534 plus the attacker flags (the dude: 500 / 200)', () => {
    assert.deepEqual(ceDisplay(caseOf({ attackerFlags: 0 }), actors({}), msg, alias), ['You missed.'])
    const c = caseOf({ attackerFlags: DAM_CRITICAL | 0x01, attackerDamage: 4 })
    assert.deepEqual(ceDisplay(c, actors({}), msg, alias), ['You critmissed and took 4 and ko(you).'])
})

test('a hit that hurts the attacker: its own damage line; extras alive only', () => {
    const w = actors({ extras: [who({ name: 'Ant' }), who({ name: 'Bug', dead: true })] })
    const c = caseOf({
        attackerDamage: 1,
        extras: [
            { damage: 0, flags: 0 },
            { damage: 9, flags: 0 },
        ],
    })
    // the dude's 523 "%s hit 1" with "You"; extra Ant 627 is missing → the buffer keeps the last text
    assert.deepEqual(ceDisplay(c, w, msg, alias), ['Rat hit for 5.', 'You hit 1.', 'You hit 1..'])
})
