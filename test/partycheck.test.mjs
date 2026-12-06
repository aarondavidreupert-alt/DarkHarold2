// tools/partycheck.mjs (the companion checker's CE reference) against fallout2-ce, worked out by hand
// from the CE function named in each test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readCeParty, readCeOptionKeys, expect } from '../tools/partycheck.mjs'

const keys = readCeOptionKeys(`const char* gDistanceModeKeys[DISTANCE_COUNT] = { "stay_close", "charge", "snipe", };
const char* gDispositionKeys[DISPOSITION_COUNT] = { "none", "custom", "coward", };`)

// member 0 is the dude (never looked up: partyMemberGetDescription starts at 1)
const party = readCeParty(
    `[Party Member 0]
party_member_pid=16777216
[Party Member 1]
party_member_pid=16777300
distance=Stay_Close, snipe, nonsense
disposition=custom
level_minimum=3
level_up_every=1
level_pids=16777400,16777401,16777402
[Party Member 2]
party_member_pid=16777301
level_up_every=1
level_pids=16777410,16777411,16777412,16777413,16777414,16777415
[Party Member 3]
party_member_pid=16777302
level_up_every=2
level_pids=16777420,16777421,16777422
[Party Member 4]
party_member_pid=16777303
level_minimum=0
level_up_every=0
level_pids=-1
`,
    keys,
)

test('partyMembersInit: options through strParseStrFromList, level_pids through strParseInt', () => {
    assert.deepEqual(party[1].options.distance, [true, false, true]) // case ignored, unknown token dropped
    assert.deepEqual(party[1].options.disposition, [false, true, false])
    assert.deepEqual([party[1].levelMinimum, party[1].levelUpEvery, party[1].num], [3, 1, 3])
    // zeroed past level_pids_num
    assert.deepEqual(party[1].pids, [16777400, 16777401, 16777402, 0, 0, 0])
    // a -1 counts like a pid
    assert.deepEqual([party[4].num, party[4].pids[0]], [1, -1])
})

// stage protos: SPECIAL base + bonus (CHR is proto.py's name for charisma), the skill points
const pro = (pid, special, speech) => ({
    pid,
    extra: {
        baseStats: Object.fromEntries(['STR', 'PER', 'END', 'CHR', 'INT', 'AGI', 'LUK'].map((s, i) => [s, special[i]])),
        bonusStats: { CHR: 1 },
        skills: { Speech: speech },
    },
})
const critters = new Map(
    [
        pro(185, [5, 5, 5, 5, 5, 5, 5], 0),
        pro(186, [12, 5, 5, 7, 5, 5, 5], 10),
        ...[195, 196, 197, 198, 199].map((p) => pro(p, [6, 6, 6, 6, 6, 6, 6], 0)),
    ].map((p) => [p.pid, p]),
)
const before = { special: [], skills: [], hp: 20, maxHp: 30 }
const start = { level: 0, numLevelUps: 0, isEarly: 0 }

test('_partyMemberIncLevels: level_pids[level], the last step ends the call (return -1)', () => {
    // member 1 (every PC level, no roll): stages 401, 402, then level_pids[3] = 0 does not load →
    // the call ends; member 2 behind it misses that PC level
    const c = {
        seed: 1,
        pcLevel: 5,
        levelUps: 4,
        members: [
            { pid: 16777300, index: 1, info: { ...start } },
            { pid: 16777301, index: 2, info: { ...start } },
        ],
    }
    const e = expect(c, { before: [before, before] }, party, critters)
    assert.deepEqual(e.members[0].info, { level: 3, numLevelUps: 3, isEarly: 0 })
    assert.deepEqual(e.members[1].info, { level: 3, numLevelUps: 3, isEarly: 0 })
    // the stats of stage 16777402 (proto 186): STR 12 → 10 (critterGetStat clamps), CHA 7 + 1 = 8
    const m = e.members[0]
    assert.deepEqual(m.special, [10, 5, 5, 8, 5, 5, 5])
    // skill.cc skillGetValue: Speech 0 + 5 × CHA 8 + 10 points
    assert.equal(m.skills[14], 50)
    // _partyMemberCopyLevelInfo: Max HP not copied, HP set to it
    assert.deepEqual([m.hp, m.maxHp], [30, 30])
})

test('level_minimum, and an early level-up waits for the cycle (isEarly)', () => {
    const one = (info, pcLevel, levelUps, pid = 16777300) => ({
        seed: 1,
        pcLevel,
        levelUps,
        members: [{ pid, index: 0, info }],
    })
    // PC level 2 < level_minimum 3: nothing
    assert.deepEqual(expect(one({ ...start }, 1, 1), { before: [before] }, party, critters).members[0].info, start)
    // every 2, early last time: PC level-up 1 (levelMod 1) skipped, 2 (levelMod 0) clears isEarly
    const e = expect(one({ ...start, isEarly: 1 }, 1, 2, 16777302), { before: [before] }, party, critters)
    assert.deepEqual(e.members[0].info, { level: 0, numLevelUps: 2, isEarly: 0 })
    // level_up_every 0: never
    const z = expect(one({ ...start }, 1, 5, 16777303), { before: [before] }, party, critters)
    assert.deepEqual(z.members[0].info, start)
})
