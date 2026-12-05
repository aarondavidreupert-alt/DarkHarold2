// src/errorLog.ts: errors and warnings folded by kind, kept in the saves. A DH2 addition with no CE
// counterpart, so the expected values here are the rules the module documents, not CE's.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ErrorLog, errorKey, errorLogTable, gameErrorLog, noteDbgWarn } from '../js/errorLog.js'

test('one bug that repeats with other numbers or names is one kind', () => {
    assert.equal(
        errorKey('error', 'object 3208 has no tile 120.5 "Gruthar"'),
        errorKey('error', 'object 17 has no tile 4 "Matt"'),
    )
    // the top stack frame tells two call sites apart, its line numbers do not
    const a = errorKey('error', 'x', 'Error\n    at foo (http://h/js/a.js:10:5)')
    const b = errorKey('error', 'x', 'Error\n    at foo (http://h/js/a.js:99:1)')
    const c = errorKey('error', 'x', 'Error\n    at bar (http://h/js/a.js:10:5)')
    assert.equal(a, b)
    assert.notEqual(a, c)
    assert.notEqual(errorKey('warn', 'x'), errorKey('error', 'x'))
})

test('counts, ticks and maps of a kind', () => {
    const log = new ErrorLog()
    log.note('warn', 'stuck at 5', { map: 'denbus1', tick: 100 }, undefined, undefined, 1)
    log.note('warn', 'stuck at 6', { map: 'denbus2', tick: 250 }, undefined, undefined, 2)
    const [e] = log.entries.values()
    assert.equal(log.entries.size, 1)
    assert.deepEqual(
        { count: e.count, text: e.text, maps: e.maps, firstTick: e.firstTick, lastTick: e.lastTick },
        { count: 2, text: 'stuck at 5', maps: ['denbus1', 'denbus2'], firstTick: 100, lastTick: 250 },
    )
})

test('a full log counts the kinds it no longer keeps', () => {
    const log = new ErrorLog()
    // (digits would be blanked by the grouping: spell the number in letters)
    for (let i = 0; i < 305; i++) log.note('error', `kind ${String(i).replace(/\d/g, (d) => 'abcdefghij'[d])}`)
    assert.equal(log.entries.size, 300)
    assert.equal(log.dropped, 5)
})

test('a save round trip: restore replaces, merge adds up', () => {
    const a = new ErrorLog()
    a.note('error', 'boom', { map: 'arvillag' })
    const saved = JSON.parse(JSON.stringify(a))
    const b = new ErrorLog()
    b.note('warn', 'from a thrown-away timeline')
    b.restore(saved)
    assert.deepEqual(
        [...b.entries.values()].map((e) => [e.text, e.count]),
        [['boom', 1]],
    )
    b.merge(saved)
    assert.deepEqual(
        [...b.entries.values()].map((e) => e.count),
        [2],
    )
    // a save from before the error log
    b.restore(undefined)
    assert.equal(b.entries.size, 0)
})

test('the table lists errors before warnings, then by count; expected notices last', () => {
    const log = new ErrorLog()
    log.note('dbgwarn', 'often', {}, undefined, 'script')
    log.note('dbgwarn', 'often', {}, undefined, 'script')
    log.note('warn', 'obj_x has no use_p_proc: CE (scripts.cc scriptExecProc) would run its procedure #1')
    log.note('error', 'rare')
    log.note('uncaught', 'crash')
    assert.deepEqual(
        errorLogTable(log.toJSON()).map((r) => [r.level, r.count]),
        [
            ['uncaught', 1],
            ['error', 1],
            ['dbgwarn:script', 2],
            ['warn (expected)', 1],
        ],
    )
})

test('dbgWarn is noted while its category is off, and not twice while it is on', () => {
    gameErrorLog.clear()
    let printed = 0
    noteDbgWarn('combat', ['no target at %d', 7], () => printed++)
    noteDbgWarn('combat', ['no target at %d', 8], () => printed++)
    assert.equal(printed, 2)
    const rows = errorLogTable(gameErrorLog.toJSON())
    assert.deepEqual(
        rows.map((r) => [r.level, r.count, r.text]),
        [['dbgwarn:combat', 2, 'no target at %d']],
    )
})
