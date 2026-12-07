// tools/xpcheck.mjs (the kill experience checker's CE reference) against fallout2-ce combat.cc
// _apply_damage / _damage_object / _combat_give_exps and critter.cc _critter_set_who_hit_me, by hand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseMsg, ceKill, ceGive } from '../tools/xpcheck.mjs'

const f = { xpValue: 50, killType: 3, playerTeam: 0 }
const kill = (o) => ({
    seed: 1,
    victimTeam: 'other',
    int: 5,
    attacker: 'dude',
    prior: 'none',
    accidental: false,
    override: false,
    ...o,
})

test('_apply_damage: another team sets who-hit-me without a roll; _damage_object credits the dude or his team', () => {
    assert.deepEqual(ceKill(kill({}), f), { who: 'dude', exps: 50, kills: 1 })
    assert.deepEqual(ceKill(kill({ attacker: 'ally' }), f), { who: 'ally', exps: 50, kills: 1 })
    assert.deepEqual(ceKill(kill({ attacker: 'enemy', prior: 'dude' }), f), { who: 'enemy', exps: 0, kills: 0 })
    // script_overrides in destroy_p_proc: no experience, no kill counted
    assert.deepEqual(ceKill(kill({ override: true }), f), { who: 'dude', exps: 0, kills: 0 })
})

test('_critter_set_who_hit_me: the same team needs a failed INT roll (randomBetween(1, 10) > INT − 1)', () => {
    // INT 11: INT − 1 = 10, every roll succeeds — who-hit-me stays the dude: still his kill
    assert.deepEqual(ceKill(kill({ attacker: 'buddy', prior: 'dude', int: 11 }), f), {
        who: 'dude',
        exps: 50,
        kills: 1,
    })
    // INT 1: INT − 1 = 0, every roll fails — the victim's teammate becomes who-hit-me: nobody's kill
    assert.deepEqual(ceKill(kill({ attacker: 'buddy', prior: 'dude', int: 1 }), f), { who: 'buddy', exps: 0, kills: 0 })
    // the dude kills his own teammate: same team, INT 11 keeps the earlier who-hit-me (an enemy)
    assert.deepEqual(ceKill(kill({ victimTeam: 'player', prior: 'enemy', int: 11 }), f), {
        who: 'enemy',
        exps: 0,
        kills: 0,
    })
})

test('_combat_give_exps: proto.msg 621 with a 622–626 prefix; nothing at 0 or for a dead dude', () => {
    const msg = parseMsg(
        '{621}{}{%s you earn %d exp. points.}\n{622}{}{A}{623}{}{B}\n{624}{}{C}{625}{}{D}{626}{}{Unhurt,}',
    )
    const line = ceGive({ seed: 3, xp: 10, full: false, dead: false }, 10, msg).line
    assert.ok(['A', 'B', 'C', 'D'].some((p) => line === `${p} you earn 10 exp. points.`))
    assert.equal(ceGive({ seed: 3, xp: 0, full: true, dead: false }, 0, msg).line, null)
    assert.equal(ceGive({ seed: 3, xp: 5, full: true, dead: true }, 5, msg).line, null)
})
