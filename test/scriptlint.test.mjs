// npm run scriptlint helpers (tools/scriptlint.mjs). Expected values from CE:
// scripts.cc scriptsGetFileName / _scr_get_msg_str_speech (message list n is scripts.lst row n-1, blank
// rows count), _scr_find_str_run_info (local_vars= of the row), interpreter_extra.cc opGetMessageString
// and giq_option's argument order (_op_giq_option: iq, list, message, procedure, reaction).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readScriptsLst, scriptConstants, messageRefs, lvarRefs } from '../tools/scriptlint.mjs'

test('scripts.lst rows keep blank lines (message list n = row n-1) and read local_vars', () => {
    const rows = readScriptsLst('Test0.int ; x # local_vars=3\n\nSIMbox.int ; box # local_vars=9\nMap.int ; map\n')
    assert.equal(rows[0].name, 'test0')
    assert.equal(rows[0].localVars, 3)
    assert.equal(rows[1].name, '') // a blank row still takes a number
    assert.equal(rows[2].name, 'simbox')
    assert.equal(rows[2].localVars, 9)
    assert.equal(rows[3].localVars, null)
})

test('message references: constant list and number, giq_option list second', () => {
    const src = [
        'local NAME = 228',
        'local LVAR_Locked = 0',
        'function x()',
        '    display_msg(message_str(NAME, 195))',
        '    gsay_reply(228, 101)',
        '    giq_option(4, 228, 102, Node002, 50)',
        '    float_msg(self_obj, message_str(228, 103 + random(0, 2)), 0)',
        'end',
    ].join('\n')
    const refs = messageRefs(src, scriptConstants(src)).map((r) => `${r.fn} ${r.list}:${r.num}`)
    assert.deepEqual(refs.sort(), ['giq_option 228:102', 'gsay_reply 228:101', 'message_str 228:195'])
})

test('LVAR references: reads and writes through constants', () => {
    const src = 'local LVAR_A = 2\nfunction x()\n    if local_var(LVAR_A) == 0 then set_local_var(5, 1) end\nend\n'
    const r = lvarRefs(src, scriptConstants(src))
    assert.deepEqual([...r.reads], [2])
    assert.deepEqual([...r.writes], [5])
})
