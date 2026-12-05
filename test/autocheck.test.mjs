// The data-free parts of `npm run autocheck` (src/autocheck/): the save / load snapshot diff, item
// counting, and the GVAR invariant rules. Expected values follow fallout2-ce as cited per test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { countItems, diffRecords, diffSnapshots } from '../js/autocheck/snapshot.js'
import {
    GvarWatch,
    checkGvarWrite,
    isCounterName,
    parseGvarDefines,
    parseGvarNames,
} from '../js/autocheck/gvarRules.js'

function snap(over = {}) {
    return {
        map: 'denbus1',
        elevation: 0,
        player: { pos: [100, 90], orientation: 2, hp: 30, items: { 41: 120 } },
        gvars: { 0: 5, 454: 9 },
        mvars: { denbus1: { 0: 1 } },
        objects: { 7: { pid: 16777216, pos: [80, 80], elevation: 0, dead: false } },
        ...over,
    }
}

test('item.cc itemGetTotalCaps: amounts add up into containers', () => {
    // CE item.cc itemGetTotalCaps walks into ITEM_TYPE_CONTAINER items; a stack counts its quantity
    const bag = {
        pid: 46,
        inventory: [
            { pid: 41, amount: 30 },
            { pid: 40, amount: 2 },
        ],
    }
    assert.deepEqual(countItems([{ pid: 41, amount: 100 }, bag, null, { pid: 40 }]), { 41: 130, 46: 1, 40: 3 })
})

test('game.cc gameGetGlobalVar: an unset var reads 0, so 0 and missing are the same', () => {
    // CE gGameGlobalVars is filled from vault13.gam for every index; DH2 may leave a 0 unset
    assert.deepEqual(diffRecords({ 1: 0, 2: 3 }, { 2: 3 }), [])
    assert.deepEqual(diffRecords({ 2: 3 }, { 2: 4, 10: 1 }), ['2', '10'])
})

test('a round trip that restores everything has no mismatch', () => {
    assert.deepEqual(diffSnapshots(snap(), snap()), [])
})

test('loadsave.cc _obj_load_dude: the dude tile and rotation must come back (known_bugs AG9)', () => {
    // CE restores the saved tile and rotation after _SlotMap2Game ran map_enter_p_proc
    const after = snap({ player: { ...snap().player, pos: [120, 101], orientation: 0 } })
    const m = diffSnapshots(snap(), after)
    assert.deepEqual(
        m.map((x) => [x.what, x.severity]),
        [
            ['player tile', 'fail'],
            ['player rotation', 'fail'],
        ],
    )
})

test('map vars and object moves are warnings: map_enter_p_proc runs on a load (_SlotMap2Game)', () => {
    const after = snap({
        gvars: { 0: 5, 454: 10 },
        objects: { 7: { pid: 16777216, pos: [81, 80], elevation: 0, dead: false } },
    })
    assert.deepEqual(
        diffSnapshots(snap(), after).map((x) => [x.what, x.severity]),
        [
            ['GVAR 454', 'warn'],
            ['object 7 (pid 16777216) position', 'warn'],
        ],
    )
})

test('a stack that changes size, a dead critter that lives, a lost object are fails', () => {
    const after = snap({
        player: { ...snap().player, items: { 41: 120, 29: 1 } },
        objects: { 8: { pid: 1, pos: [0, 0], elevation: 0 } },
    })
    const m = diffSnapshots(snap({ player: { ...snap().player, items: { 41: 120, 29: 10 } } }), after)
    assert.deepEqual(
        m.map((x) => x.what),
        ['player item pid 29', 'object 7 missing after load', 'object 8 new after load'],
    )
    assert.ok(m.every((x) => x.severity === 'fail'))
})

test('game.cc globalVarsRead: every non-blank, non-comment line after the section is the next var', () => {
    const gam = [
        ' // Comments',
        '//MAP_GLOBAL_VARS:',
        'GAME_GLOBAL_VARS:',
        '//GLOBAL        NUMBER',
        '',
        'GVAR_PLAYER_REPUTATION   :=0;    //  (0)',
        'GVAR_QUEST_A             :=0;    //  (1)',
        'GVAR_QUEST_B             :=0;    //  (1)', // a repeated comment number: the line counts
        'GVAR_DEN_GANG_1_COUNT    :=0;    //  (3)',
    ].join('\r\n')
    assert.deepEqual(parseGvarNames(gam), {
        0: 'GVAR_PLAYER_REPUTATION',
        1: 'GVAR_QUEST_A',
        2: 'GVAR_QUEST_B',
        3: 'GVAR_DEN_GANG_1_COUNT',
    })
})

test('global.h: the numbers the compiled scripts pass to op_set_global_var', () => {
    // CE interpreter_extra.cc opSetGlobalVar takes the script's number as the index; the defines
    // are where the script sources got it
    const h = [
        '#define GVAR_BUST_SKEEVE                    (103)',
        '#define GVAR_DUDE_STOMACH                   (104)',
        '   #define GVAR_DEN_GANG_1_COUNT  (467) // a comment',
        '#define gang_1 (GVAR_DEN_GANG_1_COUNT)',
    ].join('\n')
    assert.deepEqual(parseGvarDefines(h), {
        103: 'GVAR_BUST_SKEEVE',
        104: 'GVAR_DUDE_STOMACH',
        467: 'GVAR_DEN_GANG_1_COUNT',
    })
})

test('counters: the …_COUNT names of vault13.gam', () => {
    assert.ok(isCounterName('GVAR_DEN_GANG_1_COUNT'))
    assert.ok(isCounterName('GVAR_BISHOP_FAMILY_COUNTER'))
    assert.ok(!isCounterName('GVAR_DEN_METZGER_GANG_KILL_TIMER'))
    assert.ok(!isCounterName('GVAR_ENCLAVE_COUNTDOWN'))
})

test('den.h dec_gang_counter below 0, then set_gang_1_dead in the same destroy_p_proc (known_bugs AG8)', () => {
    // CE den.h dec_gang_counter: dec_global_var(gang_1); if (global_var(gang_1) <= 0) set_gang_1_dead,
    // which sets GVAR_DEN_GANGWAR (dcg1grd.ssl destroy_p_proc → dest_gang_member). A count of
    // members never goes below 0 when every guard's destroy_p_proc runs once.
    const w = new GvarWatch()
    const by = { script: 'dcg1grd', proc: 'destroy_p_proc', instance: 3, tick: 1000 }
    // the last guard: 1 → 0 and the war state, fine
    assert.deepEqual(w.note({ gvar: 467, name: 'GVAR_DEN_GANG_1_COUNT', old: 1, value: 0, ...by }), [])
    w.note({ gvar: 454, name: 'GVAR_DEN_GANGWAR', old: 9, value: 9, ...by })
    // a second run of a destroy proc: 0 → −1
    const bad = { ...by, instance: 4, tick: 1001 }
    const f1 = w.note({ gvar: 467, name: 'GVAR_DEN_GANG_1_COUNT', old: 0, value: -1, ...bad })
    assert.deepEqual(
        f1.map((f) => [f.rule, f.severity]),
        [['counter-negative', 'fail']],
    )
    assert.match(f1[0].detail, /dcg1grd:destroy_p_proc/)
    const f2 = w.note({ gvar: 454, name: 'GVAR_DEN_GANGWAR', old: 9, value: 11, ...bad })
    assert.deepEqual(
        f2.map((f) => f.rule),
        ['quest-skip', 'after-invalid'],
    )
    // another guard, another tick: not tied to the bad write
    assert.deepEqual(w.note({ gvar: 454, name: 'GVAR_DEN_GANGWAR', old: 11, value: 11, ...by, tick: 2000 }), [])
    // a count that is already negative is reported once, when it crosses 0
    assert.deepEqual(checkGvarWrite({ gvar: 467, name: 'GVAR_DEN_GANG_1_COUNT', old: -1, value: -2 }), [])
    assert.equal(w.flags.length, 3)
})

test('story states: going back is a warning, a reset to 0 is not', () => {
    assert.deepEqual(
        checkGvarWrite({ gvar: 13, name: 'GVAR_DEN_MOM_STATUS', old: 3, value: 2 }).map((f) => f.rule),
        ['quest-regress'],
    )
    assert.deepEqual(checkGvarWrite({ gvar: 13, name: 'GVAR_DEN_MOM_STATUS', old: 3, value: 0 }), [])
    // from 0 a quest may start at any state
    assert.deepEqual(checkGvarWrite({ gvar: 92, name: 'GVAR_QUEST_PLOW_PROBLEM', old: 0, value: 2 }), [])
})
