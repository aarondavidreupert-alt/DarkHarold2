// DH1's Fallout 1 Pip-Boy tables, water clock and "Tell me about" (src/fo1/pipboy.ts, src/fo1/tellMeAbout.ts).
// Expected values come from fallout1-ce (the vendored raw/fallout1-ce/src/game/), each test names the
// file and function.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
    F1_GVAR_FIND_WATER_CHIP,
    F1_GVAR_VAULT_WATER,
    F1_HOLODISK_GVARS,
    f1HolodiskRows,
    f1QuestRows,
    f1WaterMidnight,
} from '../js/fo1/pipboy.js'
import { f1AboutReply } from '../js/fo1/tellMeAbout.js'

test('pipboy.cc sthreads: 33 quests in 12 locations, texts from pipboy.msg 700 + 10 × location', () => {
    const rows = f1QuestRows()
    assert.equal(rows.length, 33)
    // Junktown (location 3): GVAR_SAUL_QUEST 144 first, its text 701 + 30 + 0
    const junk = rows.filter((r) => r.locationId === 3)
    assert.deepEqual(
        junk.map((r) => r.gvarIndex),
        [144, 105, 143, 145, 104, 555],
    )
    assert.equal(junk[0].nameMsgId, 730)
    assert.equal(junk[0].descMsgId, 731)
    assert.equal(junk[5].descMsgId, 736)
    // PipStatus: shown above 0, struck through from 2; GVAR_FIND_WATER_CHIP always shown
    assert.equal(junk[0].displayThreshold, 1)
    assert.equal(junk[0].completedThreshold, 2)
    const chip = rows.find((r) => r.gvarIndex === F1_GVAR_FIND_WATER_CHIP)
    assert.equal(chip.locationId, 0)
    assert.ok(0 >= chip.displayThreshold)
})

test('pipboy.cc holodisks / ShowHoloDisk: 18 disks, title 400 + index, text from 1000 × index + 1000', () => {
    const rows = f1HolodiskRows()
    assert.equal(rows.length, 18)
    assert.deepEqual(rows[0], { gvar: 162, name: 400, description: 1000 }) // GVAR_FEV_DISK
    assert.deepEqual(rows[13], { gvar: 258, name: 413, description: 14000 }) // GVAR_WATER_CHIP_1
    assert.equal(F1_HOLODISK_GVARS[17], 311) // GVAR_DESTROY_MASTER_7
    assert.equal(F1_GVAR_VAULT_WATER, 10) // game_vars.h, vault13.gam "(10)"
})

test('scripts.cc gtime_q_process: a day of water less, BOIL1 ≤ 100, BOIL2 ≤ 50, BOIL3 at 0', () => {
    assert.deepEqual(f1WaterMidnight(150, 0, false, false, false), { water: 149, movie: null })
    assert.deepEqual(f1WaterMidnight(101, 0, false, false, false), { water: 100, movie: 'boil1' })
    // water_movie_play_flag 0x2 set: BOIL1 once only
    assert.deepEqual(f1WaterMidnight(100, 0, false, true, false), { water: 99, movie: null })
    assert.deepEqual(f1WaterMidnight(51, 0, false, true, false), { water: 50, movie: 'boil2' })
    // days lost while BOIL1 had not played: BOIL1 comes first
    assert.deepEqual(f1WaterMidnight(40, 0, false, false, false), { water: 39, movie: 'boil1' })
    assert.deepEqual(f1WaterMidnight(1, 0, false, true, true), { water: 0, movie: 'boil3' })
    // in dialogue: the day counts, no movie
    assert.deepEqual(f1WaterMidnight(101, 0, true, false, false), { water: 100, movie: null })
    // GVAR_FIND_WATER_CHIP 2: the clock stops; at 0 it stays
    assert.deepEqual(f1WaterMidnight(80, 2, false, false, false), { water: 80, movie: null })
    assert.deepEqual(f1WaterMidnight(0, 0, false, true, true), { water: 0, movie: null })
})

function sources(target, dude, extra = {}) {
    const lookup = (table) => (id) => table[id]
    return {
        target: target ? lookup(target) : null,
        dude: lookup(dude),
        mapIndex: 2,
        targetName: 'Ian',
        roll: () => 1,
        ...extra,
    }
}

test('gdialog.cc about_lookup_word: the target first (1000–1099), then obj_dude.msg 600 × map + 1000, reply +100', () => {
    const target = { 1003: 'Vault' }
    const dude = { 2205: 'water', 2210: 'vault' }
    // case ignored, split on space / tab / . / ,
    assert.deepEqual(f1AboutReply('the,VAULT.', sources(target, dude)), { list: 'target', id: 1103 })
    assert.deepEqual(f1AboutReply('Water', sources(target, dude)), { list: 'dude', id: 2305 })
    // no script: the map's words still answer
    assert.deepEqual(f1AboutReply('water', sources(null, dude)), { list: 'dude', id: 2305 })
})

test("gdialog.cc about_lookup_name / about_process_string: the speaker's own name, else a random 980–999", () => {
    const target = { 971: 'Me?', 975: 'Error', 990: 'Huh?', 995: 'What?' }
    assert.deepEqual(f1AboutReply('ian', sources(target, {})), { list: 'target', id: 971 })
    // roll_random(1, 2) = 2: the second usable message ("Error" does not count)
    assert.deepEqual(f1AboutReply('xyzzy', sources(target, {}, { roll: () => 2 })), { list: 'target', id: 995 })
    // the target has none: obj_dude.msg's
    assert.deepEqual(f1AboutReply('xyzzy', sources({}, { 985: 'Hmm.' })), { list: 'dude', id: 985 })
    // only delimiters: no word, still a random reply; an empty input: nothing
    assert.deepEqual(f1AboutReply(' ., ', sources(target, {})), { list: 'target', id: 990 })
    assert.equal(f1AboutReply('', sources(target, {})), null)
    // no script and no word: nothing
    assert.equal(f1AboutReply('xyzzy', sources(null, { 985: 'Hmm.' })), null)
})
