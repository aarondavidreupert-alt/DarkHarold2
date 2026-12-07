// tools/karmacheck.mjs (the karma checker's CE reference) against fallout2-ce character_editor.cc,
// worked out by hand from the CE function named in each test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseKarmavar, parseGenrep, townTier, ceKarmaFolder } from '../tools/karmacheck.mjs'

test('character_editor.cc karmaInit / genericReputationInit: sorted by GVAR, thresholds high to low', () => {
    const kv = parseKarmavar('# x\r\n3, 49, 1001, 1101\r\n0, 48, 1000, 1100\r\n1, 50\r\n')
    assert.deepEqual(
        kv.map((k) => k.gvar),
        [0, 3],
    )
    const gr = parseGenrep('-249, 3004\r\n1000, 3000\r\n-2147483648, 3008\r\n')
    assert.deepEqual(
        gr.map((g) => g.threshold),
        [1000, -249, -2147483648],
    )
})

test('characterEditorDrawKarmaFolder: town tiers at their limits', () => {
    assert.deepEqual(townTier(-31), [150, 2006])
    assert.deepEqual(townTier(-30), [153, 2005])
    assert.deepEqual(townTier(-16), [153, 2005])
    assert.deepEqual(townTier(-15), [153, 2004])
    assert.deepEqual(townTier(0), [141, 2003])
    assert.deepEqual(townTier(14), [137, 2002])
    assert.deepEqual(townTier(15), [137, 2001])
    assert.deepEqual(townTier(30), [135, 2000])
})

test('characterEditorDrawKarmaFolder: karma line, set karmas, known towns, addictions', () => {
    const kv = parseKarmavar('0, 48, 1000, 1100\r\n3, 49, 1001, 1101\r\n2, 51, 1002, 1102\r\n')
    const gr = parseGenrep('1000, 3000\r\n-249, 3004\r\n-500, 3005\r\n')
    const editor = {
        125: 'Karma',
        3004: 'Wanderer',
        3005: 'Betrayer',
        1001: 'Berserker',
        4000: 'Rep',
        2003: 'Neutral',
        4001: 'Add',
        1009: 'Alcohol',
    }
    const msg = { editor, map: { 1502: 'Klamath', 1500: 'Arroyo' } }
    const g = { 0: -300, 3: 1, 2: 0, 48: 0, 47: 5, 26: 1 }
    // Klamath (city 2) known and visited, Arroyo (city 0) known but never visited
    const known = (id) => id === 2
    const lines = ceKarmaFolder(kv, gr, (n) => g[n] ?? 0, known, msg).map((l) => `${l.kind}:${l.text}:${l.frmId}`)
    assert.deepEqual(lines, [
        // -300 >= -249? no; >= -500 yes → Betrayer
        'string:Karma: -300 (Betrayer):48',
        'string:Berserker:49',
        'heading:Rep:48',
        'string:Klamath: Neutral:141',
        // GVAR_ALCOHOL_ADDICT (26) is index 5: editor.msg 1009, art 52
        'heading:Add:53',
        'string:Alcohol:52',
    ])
})
