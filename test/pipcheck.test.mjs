// tools/pipcheck.mjs (the Pip-Boy checker's CE reference) against fallout2-ce pipboy.cc questInit /
// holodiskInit and pipboyWindowHandleStatus, worked out by hand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceTable, ceQuests, cePage } from '../tools/pipcheck.mjs'

test('pipboy.cc questInit: blanks, # lines, short lines, atoi, sorted by location', () => {
    const text = '# comment\n  1500, 101, 10, 1, 2\n1500 102 11\n   # also a comment\n1400\t103\t12\t1\t3\n'
    assert.deepEqual(ceTable(text, 5), [
        [1500, 101, 10, 1, 2],
        [1400, 103, 12, 1, 3],
    ])
    assert.deepEqual(
        ceQuests(text).map((q) => q.location),
        [1400, 1500],
    )
    assert.deepEqual(ceTable('7x, 8\n', 2), [[7, 8]]) // atoi stops at the first non-digit
})

const t = {
    quests: [
        { location: 1, description: 10, gvar: 100, display: 1, completed: 3 },
        { location: 1, description: 11, gvar: 101, display: 2, completed: 2 },
        { location: 2, description: 20, gvar: 102, display: 1, completed: 5 },
    ],
    holodisks: [
        { gvar: 200, name: 50 },
        { gvar: 201, name: 51 },
    ],
    map: { 1: 'Here', 2: 'There' },
    quest: { 10: 'a', 11: 'b', 20: 'c' },
    pipboy: { 50: 'Disk A', 51: 'Disk B' },
}

test('pipboyWindowRenderQuestLocationList / pipboyWindowHandleStatus: shown, numbered, struck', () => {
    // GVAR 100 = 3: quest a shown and done; 101 = 1 below its display threshold; 102 = 0: There hidden
    assert.deepEqual(cePage(t, { 100: 3, 101: 1, 201: -1 }), {
        locations: ['Here'],
        disks: ['Disk B'], // any GVAR but 0
        quests: [{ location: 'Here', lines: [{ text: '1. a', strike: true }] }],
    })
    // only the second quest of Here shown: still numbered 1
    assert.deepEqual(cePage(t, { 101: 2, 102: 1 }).quests, [
        { location: 'Here', lines: [{ text: '1. b', strike: true }] },
        { location: 'There', lines: [{ text: '1. c', strike: false }] },
    ])
    assert.deepEqual(cePage(t, {}), { locations: [], disks: [], quests: [] })
})
