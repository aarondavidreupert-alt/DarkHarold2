// The data-free parts of `npm run skillcheck` (src/autocheck/skillGraph.ts): the lock ways a
// decompiled door script offers, and CE's skill value. Expected values follow fallout2-ce as cited.
// The script below is made up for the test, in the shape tools/int2lua.py writes (the generic
// door macros: a roll in one procedure, tested in the one it calls).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseLuaScript } from '../js/autocheck/questGraph.js'
import {
    analyseConds,
    ceSkillValue,
    cePerkSkillModifier,
    ceTraitSkillModifier,
    ceDifficultySkillModifier,
    findLockWays,
    findSkillWays,
} from '../js/autocheck/skillGraph.js'

const DOOR = `-- door.lua - made up for the unit test
local LVAR_Locked = 0
local SKILL_LOCKPICK = 9
local SKILL_TRAPS = 11
local PID_LOCKPICKS = 84
local PID_EXP_LOCKPICK_SET = 410
Locks_Roll = 0

function use_skill_on_p_proc()
    caught_tamper = 0
    if caught_tamper ~= 0 then
        float_msg(0, message_str(14, 5400), 2)
    elseif action_being_used == SKILL_LOCKPICK then
        if obj_is_locked(self_obj) ~= 0 then
            if is_success(roll_vs_skill(user_obj, SKILL_LOCKPICK, -20)) ~= 0 then
                obj_unlock(self_obj)
            end
        elseif is_success(roll_vs_skill(user_obj, SKILL_LOCKPICK, -20 + 40)) ~= 0 then
            obj_lock(self_obj)
        end
    end
end

function use_obj_on_p_proc()
    if obj_pid(obj_being_used_with) == PID_LOCKPICKS then
        Lockpick_Lock()
    end
    if 0 ~= 0 then
        obj_unlock(self_obj)
    end
end

function Lockpick_Lock()
    Locks_Roll = roll_vs_skill(source_obj, SKILL_LOCKPICK, 0 + 20)
    Lockpick_Door()
end

function Lockpick_Door()
    if local_var(LVAR_Locked) == 0 then
        if is_success(Locks_Roll) ~= 0 then
            set_local_var(LVAR_Locked, 1)
            obj_unlock(self_obj)
        elseif is_critical(Locks_Roll) ~= 0 then
            jam_lock(self_obj)
        end
    end
end
`

test('findLockWays: Skilldex lock / unlock with the lock state and the modifier', () => {
    const ways = findLockWays(parseLuaScript('door', DOOR))
    const skill = ways.filter((w) => w.entry === 'use_skill_on_p_proc')
    assert.equal(skill.length, 2)
    const unlock = skill.find((w) => w.action === 'unlock')
    assert.equal(unlock.skill, 9) // action_being_used == SKILL_LOCKPICK (CE skill.h)
    assert.equal(unlock.locked, true)
    assert.deepEqual(
        unlock.rolls.map((r) => [r.which, r.mod, r.success]),
        [['SKILL_LOCKPICK', -20, true]],
    )
    assert.deepEqual(unlock.other, []) // caught_tamper == 0 is the macro's own default
    const lock = skill.find((w) => w.action === 'lock')
    assert.equal(lock.locked, false) // the elseif of obj_is_locked
    assert.equal(lock.rolls[0].mod, 20) // `-20 + 40`
})

test('findLockWays: a tool way follows the roll stored in a script variable into the callee', () => {
    const ways = findLockWays(parseLuaScript('door', DOOR)).filter((w) => w.entry === 'use_obj_on_p_proc')
    // `if 0 ~= 0` can never run: no way through it
    assert.equal(ways.length, 1)
    const w = ways[0]
    assert.equal(w.tool, 84)
    assert.equal(w.action, 'unlock')
    assert.deepEqual(w.chain, ['use_obj_on_p_proc', 'Lockpick_Lock', 'Lockpick_Door'])
    assert.deepEqual(
        w.rolls.map((r) => [r.which, r.mod, r.success]),
        [['SKILL_LOCKPICK', 20, true]],
    )
    assert.deepEqual(w.lvars, [{ name: 'LVAR_Locked', num: 0, op: '==', value: 0 }])
})

test('analyseConds: negations, constant tests and unknown conditions', () => {
    const c = { SKILL_LOCKPICK: 9, PID_LOCKPICKS: 84 }
    const a = analyseConds(['not (obj_is_locked(self_obj) ~= 0)', 'global_var(GVAR_X) == 2'], c)
    assert.equal(a.locked, false)
    assert.deepEqual(a.other, ['global_var(GVAR_X) == 2'])
    assert.equal(analyseConds(['0 ~= 0'], c).impossible, true)
    assert.equal(analyseConds(['not (1 == 1)'], c).impossible, true)
    const f = analyseConds(['not (is_success(roll_vs_skill(dude_obj, SKILL_LOCKPICK, -10)) ~= 0)'], c)
    assert.equal(f.rolls[0].success, false)
    assert.equal(f.rolls[0].mod, -10)
})

// CE skill.cc gSkillDescriptions + skillGetValue: defaultValue + statModifier × (stat1 + stat2) +
// points; a tagged skill doubles the points and adds 20 (not for the Tag! perk's slot); the dude
// adds traits, perks and difficulty; capped at 300.
test('ceSkillValue: skill.cc skillGetValue', () => {
    const stats = { STR: 5, PER: 6, END: 5, CHA: 4, INT: 7, AGI: 8, LUK: 3 }
    // Lockpick: 10 + 1 × (PER + AGI) = 24
    assert.equal(ceSkillValue('Lockpick', { stats, points: 0, dude: true }), 24)
    // Small Guns: 5 + 4 × AGI + points = 5 + 32 + 10
    assert.equal(ceSkillValue('Small Guns', { stats, points: 10, dude: true }), 47)
    // tagged: points twice + 20
    assert.equal(ceSkillValue('Lockpick', { stats, points: 10, dude: true, tagged: true }), 24 + 20 + 20)
    assert.equal(ceSkillValue('Lockpick', { stats, points: 10, dude: true, tagged: true, tag4th: true }), 24 + 20)
    // a critter other than the dude: no tag, trait, perk or difficulty bonus
    assert.equal(
        ceSkillValue('Lockpick', {
            stats,
            points: 10,
            dude: false,
            tagged: true,
            perks: ['Thief'],
            difficulty: 'easy',
        }),
        34,
    )
    // the 300 cap
    assert.equal(ceSkillValue('Speech', { stats: { CHA: 10 }, points: 300, dude: true }), 300)
})

test('perk / trait / difficulty modifiers: perk.cc, trait.cc, skill.cc', () => {
    // perk.cc perkGetSkillModifier: Sneak falls through into the thief skills (Thief +10)
    assert.equal(cePerkSkillModifier('Sneak', ['Thief']), 10)
    assert.equal(cePerkSkillModifier('Sneak', ['Ghost'], 50000), 20)
    assert.equal(cePerkSkillModifier('Sneak', ['Ghost'], 45875), 0)
    assert.equal(cePerkSkillModifier('Lockpick', ['Thief', 'Master Thief', 'Harmless']), 25)
    assert.equal(cePerkSkillModifier('Steal', ['Thief', 'Master Thief', 'Harmless']), 45)
    assert.equal(cePerkSkillModifier('Traps', ['Master Thief']), 0)
    // Speech falls through into Barter: Negotiator counts for both, Salesman for Barter only
    assert.equal(cePerkSkillModifier('Speech', ['Speaker', 'Negotiator', 'Salesman']), 30)
    assert.equal(cePerkSkillModifier('Barter', ['Speaker', 'Negotiator', 'Salesman']), 30)
    // trait.cc traitGetSkillModifier
    assert.equal(ceTraitSkillModifier('Lockpick', ['Gifted']), -10)
    assert.equal(ceTraitSkillModifier('Barter', ['Gifted', 'Good Natured']), 5)
    assert.equal(ceTraitSkillModifier('Small Guns', ['Good Natured']), -10)
    // skill.cc skillGetGameDifficultyModifier: non-combat skills only
    assert.equal(ceDifficultySkillModifier('Lockpick', 'easy'), 20)
    assert.equal(ceDifficultySkillModifier('Lockpick', 'hard'), -10)
    assert.equal(ceDifficultySkillModifier('Small Guns', 'hard'), 0)
})

const BRAHMIN = `-- brahmin.lua - made up for the unit test
local GVAR_KARMA_WANDERER = 160
local GVAR_PLAYER_REPUTATION = 155
local LVAR_Examined = 2
local STAT_iq = 4
local SKILL_SCIENCE = 12

function use_skill_on_p_proc()
    if action_being_used == 12 then
        script_overrides()
        if get_critter_stat(dude_obj, STAT_iq) > 3 then
            if is_success(roll_vs_skill(dude_obj, action_being_used, 0)) ~= 0 then
                set_local_var(LVAR_Examined, 1)
                set_global_var(GVAR_KARMA_WANDERER, 0)
                if source_obj == dude_obj then
                    display_msg(message_str(203, 101))
                else
                    display_msg(obj_name(source_obj) + message_str(203, 105))
                end
            else
                display_msg(message_str(203, 102))
            end
        end
    end
end
`

test('findSkillWays: any skill, every effect on one path, the IQ test as a requirement', () => {
    const ways = findSkillWays(parseLuaScript('brahmin', BRAHMIN))
    assert.equal(ways.length, 2) // the roll made, the roll failed
    const won = ways.find((w) => w.rolls[0].success)
    assert.equal(won.skill, 12)
    assert.equal(won.rolls[0].num, 12) // roll_vs_skill(dude_obj, action_being_used, 0): the skill used
    assert.equal(won.action, 'set')
    // the else of `source_obj == dude_obj` never runs; the karma title reset is bookkeeping, not checked
    assert.deepEqual(
        won.effects.map((e) => [e.kind, e.name, e.value]),
        [
            ['local', 'LVAR_Examined', 1],
            ['msg', '203:101', 101],
        ],
    )
    assert.deepEqual(won.reqs, [{ kind: 'iq', op: '>', value: 3 }])
    assert.deepEqual(won.other, [])
    const lost = ways.find((w) => !w.rolls[0].success)
    assert.deepEqual(
        lost.effects.map((e) => e.name),
        ['203:102'],
    )
})
