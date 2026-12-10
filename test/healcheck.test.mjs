// tools/healcheck.mjs (the healing checker's CE reference) against fallout2-ce skill.cc skillUse /
// skillRoll / skillGetFreeUsageSlot / skillUpdateLastUse / _show_skill_use_messages, party_member.cc
// partyMemberGetBestInSkill / partyMemberGetBestSkill and proto_instance.cc _protinst_use_item_on.
// Expected values worked out from that source by hand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceHeal } from '../tools/healcheck.mjs'

const msgs = {}
for (const n of [500, 501, 502, 503, 505, 512, 513, 514, 520, 521, 525, 526, 551, 552, 553, 590, 591, 592, 1101]) {
    msgs['skill:' + n] =
        {
            500: 'heal %d',
            502: '%s healthy',
            505: 'xp %d',
            520: 'your %s',
            521: 'the %s',
            525: 'fail your %s',
            526: 'fail the %s',
        }[n] ?? 'm' + n
}
;['eye', 'larm', 'rarm', 'rleg', 'lleg'].forEach((t, i) => (msgs['skill:' + (530 + i)] = t))
for (const n of [582, 900, 901, 902, 910, 911]) {
    msgs['proto:' + n] = 'p' + n
}
const base = {
    skill: 'First Aid',
    kit: 0,
    target: 'self',
    npcPid: 1,
    hpLoss: 10,
    flags: [],
    dead: false,
    healer: 0,
    slots: [null, null, null],
    helper: 0,
    helperBest: true,
    rolls: [],
    combat: false,
}
const page = (rolls, more = {}) => ({
    rolls: rolls.map((result) => ({ result })),
    userSkill: 40,
    userSkillSeeing: 40,
    userCrit: 5,
    hpBefore: 20,
    hpMax: 30,
    targetName: 'Bob',
    msgs,
    ...more,
})

test('First Aid success: skillRoll at skill + crit, heal 1–5 (Healer 0), slot, 30 min, 25 XP', () => {
    const e = ceHeal({ ...base }, page(['S']))
    assert.deepEqual(e.rolls, [{ chance: 45, critChance: 5, player: true }])
    assert.deepEqual(e.heal, [1, 5])
    assert.equal(e.seconds, 1800)
    assert.equal(e.xp, 25)
    assert.deepEqual(e.slots, [0, null, null])
    assert.deepEqual(e.lines, [{ heal: true }, 'xp 25'])
    assert.equal(e.rc, 0)
})

test('First Aid with Healer 2 caps the heal at the HP missing', () => {
    // randomBetween(4·2 + 1, 10·2 + 5) = 9–25, capped at 30 − 20 = 10
    const e = ceHeal({ ...base, healer: 2 }, page(['C']))
    assert.deepEqual(e.heal, [9, 10])
})

test('First Aid on a robot fails without a roll, but takes the time', () => {
    const e = ceHeal({ ...base, target: 'robot' }, page([]))
    assert.deepEqual(e.rolls, [])
    assert.deepEqual(e.lines, ['m503'])
    assert.equal(e.seconds, 1800)
    assert.equal(e.xp, 0)
})

test('three uses in the last 24 hours: too tired, rc −1, no time', () => {
    // skillGetFreeUsageSlot: no free slot, (now − oldest) / hour = 24 (24.5 floored) ≤ 24
    const e = ceHeal({ ...base, slots: [24.5, 10, 1] }, page([]))
    assert.equal(e.rc, -1)
    assert.equal(e.seconds, 0)
    assert.deepEqual(e.lines, [{ any: ['m590', 'm591', 'm592'] }])
    // 25 hours: the last slot, the others shift down (skillUpdateLastUse)
    const f = ceHeal({ ...base, slots: [25, 10, 1] }, page(['S']))
    assert.deepEqual(f.slots, [-10 * 36000, -1 * 36000, 0])
})

test('Doctor on a blind, crippled dude: a roll per flag, sight back for the next, then the HP roll', () => {
    // flags eye + left leg: skillRoll at skill + crit (40 + 5, then seeing 47 + 5), HP: randomRoll(47, crit 5)
    const e = ceHeal(
        { ...base, skill: 'Doctor', flags: [0, 4] },
        page(['S', 'F', 'S'], { userSkill: 40, userSkillSeeing: 47 }),
    )
    assert.deepEqual(e.rolls, [
        { chance: 45, critChance: 5, player: true },
        { chance: 52, critChance: 5, player: true },
        { chance: 47, critChance: 5, player: true },
    ])
    assert.deepEqual(e.flags, [4])
    // 1 hour per attempt: 1 + 2 flags
    assert.equal(e.seconds, 3 * 3600)
    // XP after the eye (success), again after the failed leg (successCount stays 1), and for the HP
    assert.equal(e.xp, 150)
    assert.deepEqual(e.lines, ['your eye', 'xp 50', 'fail your lleg', 'xp 50', { heal: true }, 'xp 50'])
    assert.deepEqual(e.heal, [4, 10])
    // one slot only: the HP success adds none after a flag success
    assert.deepEqual(e.slots, [0, null, null])
})

test('Doctor on a robot: the flags skipped, the HP roll fails without dice', () => {
    const e = ceHeal({ ...base, skill: 'Doctor', target: 'robot', flags: [1] }, page([]))
    assert.deepEqual(e.rolls, [])
    assert.deepEqual(e.flags, [1])
    assert.equal(e.seconds, 3600)
    assert.deepEqual(e.lines, ['m503'])
})

test('Repair: only robots; Healer does not count; no XP', () => {
    assert.deepEqual(ceHeal({ ...base, skill: 'Repair', target: 'npc' }, page([])).lines, ['m553'])
    const e = ceHeal({ ...base, skill: 'Repair', target: 'robot', healer: 2, flags: [2] }, page(['S', 'S']))
    assert.deepEqual(e.heal, [4, 10])
    assert.equal(e.xp, 0)
    assert.equal(e.seconds, 2 * 1800)
    assert.deepEqual(e.lines, ['the rarm', { heal: true }])
})

test('the dead: Doctor 512–514, Repair 1101, First Aid silent — CE breaks out before the time', () => {
    assert.equal(ceHeal({ ...base, target: 'npc', dead: true }, page([])).seconds, 0)
    assert.deepEqual(ceHeal({ ...base, target: 'npc', dead: true }, page([])).lines, [])
    const d = ceHeal({ ...base, skill: 'Doctor', target: 'npc', dead: true }, page([]))
    assert.deepEqual(d.lines, [{ any: ['m512', 'm513', 'm514'] }])
    assert.equal(d.seconds, 0)
    assert.deepEqual(ceHeal({ ...base, skill: 'Repair', target: 'robot', dead: true }, page([])).lines, ['m1101'])
})

test('a party member best at the skill rolls for the dude, if it is its own best skill', () => {
    const r = page(['S'], { helperSkill: 70, helperCrit: 3, helperBestSkill: 'First Aid' })
    const e = ceHeal({ ...base, helper: 30 }, r)
    assert.deepEqual(e.rolls, [{ chance: 75, critChance: 3, player: false }])
    // its best skill is another: the dude rolls
    const f = ceHeal({ ...base, helper: 30 }, { ...r, helperBestSkill: 'Small Guns' })
    assert.deepEqual(f.rolls, [{ chance: 45, critChance: 5, player: true }])
})

test('kits: the modifier on the roll and the crit; combat refuses; used up only after rc 0', () => {
    // Paramedic's Bag: Doctor, +40 — the HP roll at the bare skill with crit 5 + 40
    const e = ceHeal({ ...base, kit: 409, skill: 'Doctor' }, page(['S']))
    assert.deepEqual(e.rolls, [{ chance: 40, critChance: 45, player: true }])
    assert.equal(e.kit, 'maybe')
    assert.equal(e.kitMsg, 'p910')
    // First Aid Kit: skillRoll at 40 + (5 + 20)
    assert.deepEqual(ceHeal({ ...base, kit: 47 }, page(['F'])).rolls, [{ chance: 65, critChance: 5, player: true }])
    const c = ceHeal({ ...base, kit: 47, combat: true }, page([]))
    assert.deepEqual([c.rc, c.lines, c.seconds], [-1, ['p902'], 0])
    // too tired: skillUse −1, the kit kept, rc 0
    const t = ceHeal({ ...base, kit: 47, slots: [2, 1, 1] }, page([]))
    assert.deepEqual([t.rc, t.kit], [0, 'kept'])
})

test('healthy: 501 for the dude, 502 with the name for others; no XP, the time spent', () => {
    const e = ceHeal({ ...base, hpLoss: 0 }, page([], { hpBefore: 30 }))
    assert.deepEqual([e.lines, e.xp, e.seconds], [['m501'], 0, 1800])
    assert.deepEqual(ceHeal({ ...base, hpLoss: 0, target: 'npc' }, page([], { hpBefore: 30 })).lines, ['Bob healthy'])
})
