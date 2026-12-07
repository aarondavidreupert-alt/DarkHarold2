// The data-free parts of `npm run questcheck` (src/autocheck/questGraph.ts): reading a decompiled
// script into procedures, options and GVAR writes, conditions into requirements, the paths to a
// quest step, quests.txt, and the roll statistics. Expected values follow fallout2-ce as cited.
// The script below is made up for the test, in the shape tools/int2lua.py writes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
    constValue,
    findPaths,
    parseCondition,
    parseLuaScript,
    parseQuestsTxt,
    rollChance,
    rollsConsistent,
    stripComment,
    wilson,
} from '../js/autocheck/questGraph.js'

const SCRIPT = `-- test.lua - made up for the unit test
local GVAR_TEST_QUEST = 700
local LVAR_Met = 3
local STAT_pe = 1
local SKILL_SPEECH = 14
local PID_KEY = 85
local MVAR_Count = 2

function talk_p_proc()
    if local_var(LVAR_Met) == 0 then
        Node001()
    else
        Node010()
    end
end

function Node001()
    gsay_reply(10, 100)  -- "a reply -- with dashes"
    giq_option(4, 10, 101, Node002, 50)
    if get_critter_stat(dude_obj, STAT_pe) > 5 then
        giq_option(4, 10, 102, Node003, 50)
    end
    giq_option(-3, 10, 103, Node999, 50)
end

function Node002()
    LVar0 = roll_vs_skill(dude_obj, SKILL_SPEECH, -20)
    if is_success(LVar0) ~= 0 then
        set_global_var(GVAR_TEST_QUEST, 2)
    elseif obj_is_carrying_obj_pid(dude_obj, PID_KEY) ~= 0 then
        set_global_var(GVAR_TEST_QUEST, 3)
    else
        set_global_var(GVAR_TEST_QUEST, 1)
    end
end

function Node003()
    set_global_var(GVAR_TEST_QUEST, 4)
    give_exp_points(100)
end

function Node010()
    gsay_reply(10, 110)
    giq_option(4, 10, 111, Node999, 50)
end

function destroy_p_proc()
    set_map_var(MVAR_Count, map_var(MVAR_Count) + 1)
    if map_var(MVAR_Count) == 2 then
        set_global_var(GVAR_TEST_QUEST, 9)
    end
end
`

test('stripComment keeps "--" inside strings', () => {
    assert.equal(stripComment('x = "a -- b"  -- note'), 'x = "a -- b"')
    assert.equal(stripComment('    foo()  -- "text"'), '    foo()')
})

test('constValue: literals, constants and integer arithmetic', () => {
    assert.equal(constValue('-3', {}), -3)
    assert.equal(constValue('STAT_pe', { STAT_pe: 1 }), 1)
    assert.equal(constValue('0 - -3', {}), 3)
    assert.equal(constValue('10 * 60 * (2 + 1)', {}), 1800)
    assert.equal(constValue('game_time', {}), null)
})

test('parseLuaScript: options, calls and GVAR writes with their conditions', () => {
    const g = parseLuaScript('test', SCRIPT)
    assert.equal(g.consts.GVAR_TEST_QUEST, 700)
    const n1 = g.procs.Node001
    assert.deepEqual(
        n1.options.map((o) => [o.msg, o.target, o.iq]),
        [
            ['101', 'Node002', 4],
            ['102', 'Node003', 4],
            ['103', 'Node999', -3],
        ],
    )
    assert.deepEqual(n1.options[1].conds, ['get_critter_stat(dude_obj, STAT_pe) > 5'])
    assert.deepEqual(
        g.procs.talk_p_proc.calls.map((c) => [c.target, c.conds]),
        [
            ['Node001', ['local_var(LVAR_Met) == 0']],
            ['Node010', ['not (local_var(LVAR_Met) == 0)']],
        ],
    )
    const sets = g.procs.Node002.sets
    assert.deepEqual(
        sets.map((s) => [s.value, s.conds.length]),
        [
            [2, 1],
            [3, 2],
            [1, 2],
        ],
    )
    // the roll kept in a local is read back into the condition
    assert.equal(sets[0].conds[0], 'is_success(roll_vs_skill(dude_obj, SKILL_SPEECH, -20)) ~= 0')
    assert.deepEqual(g.procs.Node003.xp, [100])
})

test('parseCondition: requirements', () => {
    const c = { STAT_pe: 1, STAT_iq: 4, SKILL_SPEECH: 14, PID_KEY: 85, GVAR_X: 5 }
    assert.deepEqual(parseCondition('get_critter_stat(dude_obj, STAT_pe) > 5', c), [
        { kind: 'stat', stat: 1, name: 'STAT_pe', op: '>', value: 5 },
    ])
    // an else branch flips the comparison
    assert.deepEqual(parseCondition('get_critter_stat(dude_obj, STAT_iq) <= 0 - -3', c, true), [
        { kind: 'iq', op: '>', value: 3 },
    ])
    assert.deepEqual(parseCondition('obj_is_carrying_obj_pid(dude_obj, PID_KEY) == 0', c), [
        { kind: 'item', pid: 85, name: 'PID_KEY', has: false },
    ])
    assert.deepEqual(parseCondition('not (is_success(roll_vs_skill(dude_obj, SKILL_SPEECH, -20)) ~= 0)', c), [
        { kind: 'roll', type: 'skill', which: 14, name: 'SKILL_SPEECH', mod: -20, success: false },
    ])
    assert.deepEqual(
        parseCondition('global_var(GVAR_X) == 2 and cur_map_index == 14', c).map((r) => r.kind),
        ['gvar', 'map'],
    )
    // not (a and b) cannot be split
    assert.equal(parseCondition('global_var(GVAR_X) == 2 and cur_map_index == 14', c, true)[0].kind, 'other')
    // a var moved before the test: (map_var(M) + 1) == 2 → map_var(M) == 1
    assert.deepEqual(parseCondition('(map_var(MVAR_C) + 1) == 2', { MVAR_C: 2 }), [
        { kind: 'mvar', name: 'MVAR_C', num: 2, op: '==', value: 1, expr: '1' },
    ])
})

test('findPaths: entry → options → set_global_var, with requirements', () => {
    const g = parseLuaScript('test', SCRIPT)
    const paths = findPaths(g, 700)
    const by = (v) => paths.filter((p) => p.set.value === v)
    // Node003 = 4: talk → Node001 → option 102 (PE > 5)
    const p4 = by(4)[0]
    assert.equal(p4.entry, 'talk_p_proc')
    assert.deepEqual(
        p4.steps.map((s) => (s.kind === 'option' ? `opt ${s.msg}` : `call ${s.to}`)),
        ['call Node001', 'opt 102'],
    )
    const kinds = p4.requirements.map((r) => `${r.kind}${r.op ?? ''}${r.value ?? ''}`)
    assert.ok(kinds.includes('lvar==0'))
    assert.ok(kinds.includes('stat>5'))
    // CE interpreter_extra.cc _op_giq_option: IQ 4 needs intelligence >= 4
    assert.ok(kinds.includes('iq>=4'))
    // the roll's two ways: success → 2, failure without the key → 1
    assert.equal(by(2)[0].requirements.find((r) => r.kind === 'roll').success, true)
    const p1 = by(1)[0].requirements
    assert.equal(p1.find((r) => r.kind === 'roll').success, false)
    assert.equal(p1.find((r) => r.kind === 'item').has, false)
    // destroy_p_proc: the MVAR the procedure raises by 1 before testing it for 2 must be 1
    const p9 = by(9)[0]
    assert.equal(p9.entry, 'destroy_p_proc')
    assert.deepEqual(
        p9.requirements.find((r) => r.kind === 'mvar'),
        { kind: 'mvar', name: 'MVAR_Count', num: 2, op: '==', value: 1, expr: '1' },
    )
    // Node999 ends the dialogue: never a step
    assert.ok(paths.every((p) => p.steps.every((s) => s.to !== 'Node999')))
})

test('parseQuestsTxt reads quests.txt as CE pipboy.cc questInit does', () => {
    const q = parseQuestsTxt('# comment\n1500, 100, 9, 2, 6\n\n1501,204 , 371, 1, 2   # trailing\nbad line\n')
    assert.deepEqual(q, [
        { location: 1500, description: 100, gvar: 9, displayThreshold: 2, completedThreshold: 6 },
        { location: 1501, description: 204, gvar: 371, displayThreshold: 1, completedThreshold: 2 },
    ])
})

test('rollChance follows CE random.cc randomRoll and stat.cc statRoll', () => {
    // randomRoll: success when difficulty - randomBetween(1, 100) >= 0
    assert.equal(rollChance('skill', 40), 0.4)
    assert.equal(rollChance('skill', 0), 0)
    assert.equal(rollChance('skill', -15), 0)
    assert.equal(rollChance('skill', 130), 1)
    // statRoll: success when randomBetween(PRIMARY_STAT_MIN 1, PRIMARY_STAT_MAX 10) <= stat + modifier
    assert.equal(rollChance('stat', 6), 0.6)
    assert.equal(rollChance('stat', 12), 1)
    assert.equal(rollChance('stat', 0), 0)
})

test('rollsConsistent: 99 % Wilson interval', () => {
    const [lo, hi] = wilson(15, 30)
    assert.ok(lo > 0.25 && lo < 0.3 && hi > 0.7 && hi < 0.75)
    assert.equal(rollsConsistent(12, 30, 0.4), true)
    assert.equal(rollsConsistent(28, 30, 0.4), false) // a check far easier than its chance
    assert.equal(rollsConsistent(0, 30, 0.4), false)
    assert.equal(rollsConsistent(0, 30, 0), true)
    assert.equal(rollsConsistent(30, 30, 1), true)
})
