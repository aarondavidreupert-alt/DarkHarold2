// tools/charcheck.mjs (the character creation checker's CE reference) against fallout2-ce
// critter.cc gcdLoad, proto.cc _ResetPlayer, stat.cc critterUpdateDerivedStats / critterGetStat /
// gStatDescriptions and trait.cc traitGetStatModifier. Expected values worked out from that source
// by hand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceChar, readGcd } from '../tools/charcheck.mjs'

const base = { kind: 'build', file: 'blank', traits: [], tagged: ['Speech', 'Barter', 'Science'], name: 'X' }
const build = (extra) => ({ ...base, special: [5, 5, 5, 5, 5, 5, 5], age: 25, sex: 'Male', ...extra })

// a premade file: protoCritterDataRead's 4 + 35 + 35 + 18 + 4 ints, a 32-byte name, 4 tags, 2 traits,
// the character points (big-endian)
function gcd({ base: b, bonus = [], name, tags, traits }) {
    const buf = Buffer.alloc(432)
    const ints = [0, ...b, ...Array.from({ length: 35 }, (_, k) => bonus[k] ?? 0), ...new Array(22).fill(0)]
    ints.forEach((x, k) => buf.writeInt32BE(x, 4 * k))
    buf.write(name, 93 * 4, 'latin1')
    ;[...tags, ...traits, 0].forEach((x, k) => buf.writeInt32BE(x, 93 * 4 + 32 + 4 * k))
    return buf
}

test('_proto_dude_init(gcd): Narg — Gifted and Heavy Handed on ST 8, EN 9; full HP; DR EMP 100', () => {
    const special = [8, 5, 9, 3, 4, 7, 4]
    const file = gcd({
        base: [...special, ...new Array(26).fill(0), 21, 0],
        name: 'Narg',
        tags: [4, 0, 5, -1],
        traits: [6, 15],
    })
    const e = ceChar({ kind: 'gcd', file: 'combat' }, readGcd(file), 0)
    // Gifted +1 each: 9/6/10/4/5/8/5; max HP 9 + 2 × 10 + 15 = 44; AP 8 / 2 + 5 = 9; melee
    // max(9 − 5, 1) + 4 = 8; carry 25 × 9 + 25 = 250; better criticals −30; DR rad 20, poison 50
    assert.deepEqual(
        [0, 1, 2, 3, 4, 5, 6].map((s) => e.stats[s]),
        [9, 6, 10, 4, 5, 8, 5],
    )
    assert.deepEqual([e.stats[7], e.stats[35], e.stats[8], e.stats[11], e.stats[12]], [44, 44, 9, 8, 250])
    assert.deepEqual([e.stats[16], e.stats[29], e.stats[31], e.stats[32], e.stats[33]], [-30, 100, 20, 50, 21])
    assert.deepEqual(
        [e.name, e.gender, e.tagged, e.traits],
        ['Narg', 'male', ['Melee Weapons', 'Small Guns', 'Throwing'], ['Heavy Handed', 'Gifted']],
    )
})

test('gcdLoad: the bonus stats of the file count; the age gets the game time years', () => {
    const file = gcd({
        base: [...new Array(7).fill(5), ...new Array(26).fill(0), 30, 1],
        bonus: { 9: 3 },
        name: 'A',
        tags: [-1, -1, -1, -1],
        traits: [-1, -1],
    })
    const e = ceChar({ kind: 'gcd', file: 'blank' }, readGcd(file), 2 * 315360000 + 5)
    assert.deepEqual([e.stats[9], e.stats[33], e.stats[34], e.gender, e.tagged], [8, 32, 1, 'female', []])
})

test('critterUpdateDerivedStats: max HP from the trait-modified base, the rest from critterGetStat', () => {
    // Bruiser: ST 5 + 2 = 7 → HP 7 + 10 + 15 = 32, AP 5 / 2 + 5 − 2 = 5, carry 200
    const e = ceChar(build({ traits: ['Bruiser'] }), null, 0)
    assert.deepEqual([e.stats[0], e.stats[7], e.stats[8], e.stats[12]], [7, 32, 5, 200])
})

test('traitGetStatModifier: Small Frame takes 10 × the raw base ST; Kamikaze the AC, +5 sequence', () => {
    // Gifted + Small Frame on ST 4: ST 5, carry 25 × 5 + 25 − 40 = 110; AG 5 + 2 = 7
    const sf = ceChar(build({ special: [4, 5, 5, 5, 5, 5, 6], traits: ['Gifted', 'Small Frame'] }), null, 0)
    assert.deepEqual([sf.stats[0], sf.stats[5], sf.stats[12]], [5, 7, 110])
    const k = ceChar(build({ traits: ['Kamikaze'] }), null, 0)
    assert.deepEqual([k.stats[9], k.stats[13]], [0, 15])
})

test('traitGetStatModifier: Fast Metabolism — radiation and poison resistance 0, healing +2', () => {
    const e = ceChar(build({ special: [5, 5, 9, 5, 5, 5, 1], traits: ['Fast Metabolism'] }), null, 0)
    // healing max(9 / 3, 1) + 2 = 5
    assert.deepEqual([e.stats[14], e.stats[31], e.stats[32]], [5, 0, 0])
})

test('the creator: a female character — gender 1 (AG78); level 1, nothing else carried over', () => {
    const e = ceChar(build({ sex: 'Female', age: 18 }), null, 0)
    assert.deepEqual([e.stats[34], e.gender, e.stats[33]], [1, 'female', 18])
    assert.deepEqual([e.level, e.experience, e.karma, e.skillPoints, e.perks], [1, 0, 0, 0, 0])
})
