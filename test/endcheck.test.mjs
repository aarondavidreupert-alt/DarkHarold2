// tools/endcheck.mjs (the endgame checker's CE reference) against fallout2-ce endgame.cc, worked out
// by hand from the CE function named in each test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseEndgame, parseEnddeath, ceSlides, ceDeath } from '../tools/endcheck.mjs'

test('endgame.cc endgameEndingInit: strtok on " \t,", # lines skipped, direction 1 by default', () => {
    const t = parseEndgame(
        '# comment\r\n408, 1, 440, nar_ar1\r\n410, 3, 442, nar_de3         # Den Pic 2: 454\r\n' +
            '  # indented comment\r\n420\t2\t327\tnar_pan\t-1\r\n',
    )
    assert.deepEqual(
        t.map((e) => [e.gvar, e.value, e.artNum, e.voiceOverBaseName, e.direction]),
        [
            [408, 1, 440, 'nar_ar1', 1],
            // an inline comment is a fifth token: atoi("#") = 0
            [410, 3, 442, 'nar_de3', 0],
            [420, 2, 327, 'nar_pan', -1],
        ],
    )
    // endgamePlaySlideshow: every entry whose GVAR equals its value, in order
    assert.deepEqual(
        ceSlides(t, (g) => ({ 408: 1, 410: 3, 420: 1 })[g] ?? 0),
        ['nar_ar1', 'nar_de3'],
    )
})

const row = (gvar, value, known, notKnown, level, pct, name) => ({
    gvar,
    value,
    worldAreaKnown: known,
    worldAreaNotKnown: notKnown,
    minLevel: level,
    percentage: pct,
    voiceOverBaseName: name,
})

test('endgame.cc endgameDeathEndingInit: seven fields, the name losing its newline', () => {
    assert.deepEqual(parseEnddeath('-1, 0, -1, 16, 0, 40, nar_dth3\r\n# x\r\n1, 2, 3\r\n'), [
        row(-1, 0, -1, 16, 0, 40, 'nar_dth3'),
    ])
})

test('endgame.cc endgameSetupDeathEnding: the index counts enabled entries but indexes the whole table', () => {
    // entry 0 needs level 10 (disabled), entry 1 is the only enabled one with 0 %: the total is 0,
    // randomBetween(0, 0) = 0, accum 0 >= 0 breaks at once with selectedEnding still 0 → entry 0
    const table = [row(-1, 0, -1, -1, 10, 20, 'high'), row(-1, 0, -1, -1, 0, 0, 'zero')]
    assert.equal(
        ceDeath(table, () => 0, [], 1, 0),
        'narrator/high',
    )
})

test('endgame.cc endgameDeathEndingValidate / worldmap.cc wmAreaIsKnown: known means state on and visited', () => {
    // entry 1 needs area 22 known; entry 0 is out (level); a 0 % entry 1 enabled would win as above
    const table = [row(-1, 0, -1, -1, 99, 20, 'a'), row(-1, 0, 22, -1, 0, 0, 'b'), row(-1, 0, -1, -1, 0, 5, 'c')]
    // area 22 on but never visited: not known — only entry 2 (5 %) is enabled; chance <= 5, so it is
    // picked at the first enabled entry with the index still 0 → entry 0
    assert.equal(
        ceDeath(table, () => 0, [{ id: 22, state: true, visited: 0 }], 1, 0),
        'narrator/a',
    )
    // GVAR_MODOC_SHITTY_DEATH on a death forces entry 12; on a timeout it does not
    const big = Array.from({ length: 13 }, (_, i) => row(-1, 0, -1, -1, 0, i === 0 ? 1 : 0, `n${i}`))
    assert.equal(
        ceDeath(big, (g) => (g === 491 ? 1 : 0), [], 1, 0),
        'narrator/n12',
    )
    assert.equal(
        ceDeath(big, (g) => (g === 491 ? 1 : 0), [], 1, 2),
        'narrator/n0',
    )
})
