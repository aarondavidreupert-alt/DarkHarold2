// npm run healcheck — First Aid, Doctor, Repair (and Traps / Science without a script) and the medical
// kits against fallout2-ce. Seeded cases through dh2check.healTry (src/healcheck.ts): the player uses the
// skill or a kit on himself, an NPC or a robot — hurt, crippled, blinded, dead or healthy — with Healer
// ranks, the day's three usage slots filled at given ages, maybe a party member better at the skill, the
// rolls forced. The expected outcome follows CE:
//   - skill.cc skillUse: the daily limit (skillGetFreeUsageSlot: 590–592, rc −1), the dead (512–514, CE's
//     First Aid only debugPrints them; Repair 1101), First Aid's roll (skillRoll at skill + critical
//     chance; robots fail without a roll), heal randomBetween(4·Healer + 1, 10·Healer + 5), 30 minutes;
//     Doctor's roll per damage flag (gHealableDamageFlags: 520/521, 525/526 + 530–534; robots skip them),
//     then the HP roll (randomRoll at the bare skill, critical chance + the modifier), heal
//     randomBetween(4·Healer + 4, 10·Healer + 10), an hour per attempt; Repair only on robots (553),
//     its flags and HP roll as Doctor's without Healer, 30 minutes per attempt; "looks healthy"
//     (501/502); Traps 551, Science 552 (rc −1);
//   - skill.cc skillRoll: the dude's roll is the party member's best in the skill if it is also that
//     member's own best skill (party_member.cc partyMemberGetBestInSkill / partyMemberGetBestSkill);
//   - skill.cc skillUpdateLastUse (the slots), _show_skill_use_messages (505, gSkillDescriptions
//     experience: First Aid 25, Doctor 50; every flag roll after a success gives it again);
//   - proto_instance.cc _protinst_use_item_on: the kits' skill and critical modifier (First Aid Kit
//     +20, Field Medic +40, Doctor's Bag +20, Paramedic's Bag +40), 902 in combat, a kit used up one
//     time in ten after skillUse returned 0 (900 / 901 / 910 / 911).
//
//   npm run healcheck -- [--cases 400] [--seed 1] [--port 8185] [--json] [--verbose]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')

export const KITS = {
    47: { skill: 'First Aid', mod: 20, msg: 901 }, // PROTO_ID_FIRST_AID_KIT
    408: { skill: 'First Aid', mod: 40, msg: 911 }, // PROTO_ID_FIELD_MEDIC_FIRST_AID_KIT
    91: { skill: 'Doctor', mod: 20, msg: 900 }, // PROTO_ID_DOCTORS_BAG
    409: { skill: 'Doctor', mod: 40, msg: 910 }, // PROTO_ID_PARAMEDICS_BAG
}
// skill.cc gSkillDescriptions .experience (field_28 is 0 for both)
const EXPERIENCE = { 'First Aid': 25, Doctor: 50 }
const TICKS_PER_HOUR = 36000

const success = (r) => r === 'S' || r === 'C'

/**
 * CE's outcome of one case. `r` is what the page saw: the rolls' results in order (CE's dice are
 * the page's), the skills and critical chances, HP before and the maximum. Returns the expected rolls
 * (chance, critical chance, who), damage flags, seconds, XP, slots, rc, log lines (strings, or
 * { any: [...] } for a random pick, or { heal: true } for 500 with the HP the page healed), the HP
 * range healed ([0, 0] none) and whether the kit may be used up.
 */
export function ceHeal(c, r) {
    const msg = (k) => r.msgs[k] ?? ''
    const e = {
        rc: 0,
        rolls: [],
        flags: [...c.flags].sort((a, b) => a - b),
        seconds: 0,
        xp: 0,
        slots: c.slots.map((h) => (h === null ? null : -Math.round(h * TICKS_PER_HOUR))),
        lines: [],
        heal: [0, 0],
        kit: 'kept',
    }
    const self = c.target === 'self'
    const robot = c.target === 'robot'
    let ri = 0
    // the rolls as the page made them: CE's dice
    const roll = (chance, critChance, player) => {
        e.rolls.push({ chance, critChance, player })
        return success(r.rolls?.[ri++]?.result)
    }
    // the player's skill now: a blind dude (self) heals his eye first, and sees again (stat.cc −5 PER)
    const dudeSkill = () => (self && e.flags.includes(0) ? r.userSkill : r.userSkillSeeing)

    // proto_instance.cc _protinst_use_item_on
    let mod = 0
    const kit = c.kit ? KITS[c.kit] : null
    if (kit) {
        mod = kit.mod
        if (c.combat) {
            e.lines.push(msg('proto:902'))
            e.rc = -1
            return e
        }
    }
    const rc = skillUse(c.skill, mod)
    if (kit) {
        // skillUse != 0: the kit kept (rc 0); else one time in ten used up (rc 1 → objUseItemOn 0)
        e.rc = 0
        if (rc === 0) {
            e.kit = 'maybe'
            e.kitMsg = msg('proto:' + kit.msg)
        }
    } else {
        e.rc = rc
    }
    return e

    // skill.cc skillUse
    function skillUse(skill, criticalChanceModifier) {
        let giveExp = true
        const currentHp = r.hpBefore
        const maximumHp = r.hpMax
        let minimumHpToHeal = 0
        let maximumHpToHeal = 0
        if (skill === 'First Aid' || skill === 'Doctor') {
            minimumHpToHeal = 4 * c.healer
            maximumHpToHeal = 10 * c.healer
        }
        const criticalChance = r.userCrit + criticalChanceModifier
        let damageHealingAttempts = 1
        let successCount = 0
        let skillUseSlotAdded = false
        const crippled = () => e.flags.length > 0
        const dead = c.dead

        // skill.cc skillGetFreeUsageSlot — the clock is at the start (time is added at the end)
        const freeSlot = () => {
            for (let s = 0; s < 3; s++) {
                if (e.slots[s] === null) {
                    return s
                }
            }
            const hours = Math.floor((0 - e.slots[0]) / TICKS_PER_HOUR)
            return hours <= 24 ? -1 : 2
        }
        const updateLastUse = () => {
            const slot = freeSlot()
            if (slot === -1) {
                return
            }
            if (e.slots[slot] !== null) {
                for (let i = 0; i < slot; i++) {
                    e.slots[i] = e.slots[i + 1]
                }
            }
            e.slots[slot] = 0
        }
        // skill.cc skillRoll
        const skillRoll = (modifier) => {
            let best = null
            let bestValue = 0
            for (const m of [
                { who: 'dude', v: dudeSkill() },
                ...(c.helper > 0 ? [{ who: 'helper', v: r.helperSkill }] : []),
            ]) {
                if (m.v > bestValue) {
                    bestValue = m.v
                    best = m.who
                }
            }
            if (best === 'helper' && r.helperBestSkill === skill) {
                return roll(r.helperSkill + modifier, r.helperCrit, false)
            }
            return roll(dudeSkill() + modifier, r.userCrit, true)
        }
        // _show_skill_use_messages
        const showSkillUse = (count) => {
            const base = EXPERIENCE[skill] ?? 0
            if (count <= 0 || base === 0) {
                return
            }
            e.xp += count * base
            e.lines.push(msg('skill:505').replace('%d', String(count * base)))
        }
        const tooTired = () => {
            e.lines.push({ any: [590, 591, 592].map((n) => msg('skill:' + n)) })
            return -1
        }
        const healthy = (always502) => {
            e.lines.push(
                self && !always502
                    ? msg('skill:501')
                    : msg(self ? 'skill:501' : 'skill:502').replace('%s', r.targetName),
            )
            giveExp = false
        }
        // Doctor / Repair: one roll per damage flag
        const healFlags = () => {
            for (let index = 0; index < 5; index++) {
                if (!e.flags.includes(index)) {
                    continue
                }
                damageHealingAttempts++
                const ok = skillRoll(criticalChance)
                let prefix
                if (ok) {
                    e.flags = e.flags.filter((f) => f !== index)
                    prefix = self ? 520 : 521
                    updateLastUse()
                    successCount = 1
                    skillUseSlotAdded = true
                } else {
                    prefix = self ? 525 : 526
                }
                e.lines.push(msg('skill:' + prefix).replace('%s', msg('skill:' + (530 + index))))
                showSkillUse(successCount)
                giveExp = false
            }
        }
        const healHpRoll = (lo, hi, robotFails) => {
            const ok = robotFails && robot ? false : roll(dudeSkill(), criticalChance, true)
            if (ok) {
                const cap = maximumHp - currentHp
                e.heal = [Math.min(lo, cap), Math.min(hi, cap)]
                e.lines.push({ heal: true })
                if (!skillUseSlotAdded) {
                    updateLastUse()
                }
                successCount = 1
                showSkillUse(successCount)
                giveExp = false
            } else {
                e.lines.push(msg('skill:503'))
            }
        }

        switch (skill) {
            case 'First Aid':
                if (freeSlot() === -1) {
                    return tooTired()
                }
                if (dead) {
                    // 512–514: debugPrint only; CE's break leaves the switch: no time
                    break
                }
                if (currentHp < maximumHp) {
                    const ok = robot ? false : skillRoll(criticalChance)
                    if (ok) {
                        const cap = maximumHp - currentHp
                        e.heal = [Math.min(minimumHpToHeal + 1, cap), Math.min(maximumHpToHeal + 5, cap)]
                        e.lines.push({ heal: true })
                        updateLastUse()
                        successCount = 1
                    } else {
                        e.lines.push(msg('skill:503'))
                    }
                } else {
                    healthy(false)
                }
                e.seconds += 1800
                break
            case 'Doctor':
                if (freeSlot() === -1) {
                    return tooTired()
                }
                if (dead) {
                    e.lines.push({ any: [512, 513, 514].map((n) => msg('skill:' + n)) })
                    break // (no time)
                }
                if (currentHp < maximumHp || crippled()) {
                    if (!robot && crippled()) {
                        healFlags()
                    }
                    healHpRoll(minimumHpToHeal + 4, maximumHpToHeal + 10, true)
                } else {
                    healthy(false)
                }
                e.seconds += 3600 * damageHealingAttempts
                break
            case 'Traps':
                e.lines.push(msg('skill:551'))
                return -1
            case 'Science':
                e.lines.push(msg('skill:552'))
                return -1
            case 'Repair':
                if (!robot) {
                    e.lines.push(msg('skill:553'))
                    return -1
                }
                if (freeSlot() === -1) {
                    return tooTired()
                }
                if (dead) {
                    e.lines.push(msg('skill:1101'))
                    break // (no time)
                }
                if (currentHp < maximumHp || crippled()) {
                    healFlags()
                    healHpRoll(4, 10, false)
                } else {
                    healthy(true)
                }
                e.seconds += 1800 * damageHealingAttempts
                break
        }
        if (giveExp) {
            showSkillUse(successCount)
        }
        return 0
    }
}

/** The differences between CE's outcome and the page's, as { key, text }. */
export function compare(c, r) {
    const out = []
    const label = describe(c)
    if (r.error) {
        return [{ key: 'error', text: `${label}: ${r.error.split('\n')[0]}` }]
    }
    const e = ceHeal(c, r)
    const diff = (key, want, got) => {
        if (JSON.stringify(want) !== JSON.stringify(got)) {
            out.push({ key, text: `${label}: ${key} CE ${JSON.stringify(want)}, DH2 ${JSON.stringify(got)}` })
        }
    }
    diff('rc', e.rc, r.rc)
    diff(
        'rolls',
        e.rolls,
        r.rolls.map((x) => ({ chance: x.chance, critChance: x.critChance, player: x.player })),
    )
    diff(
        'flags',
        e.flags,
        [...r.flagsAfter].sort((a, b) => a - b),
    )
    diff('seconds', e.seconds, r.seconds)
    diff('xp', e.xp, r.xp)
    diff('slots', e.slots, r.slotsAfter)
    const gain = r.hpAfter - r.hpBefore
    if (gain < e.heal[0] || gain > e.heal[1]) {
        out.push({ key: 'heal', text: `${label}: healed ${gain}, CE ${e.heal[0]}–${e.heal[1]}` })
    }
    // the log: the kit's run-out line last when it was used up
    const lines = r.log.slice()
    if (r.kitUsed) {
        if (e.kit !== 'maybe') {
            out.push({ key: 'kit', text: `${label}: the kit used up, CE keeps it` })
        } else if (lines[lines.length - 1] === e.kitMsg) {
            lines.pop()
        } else {
            out.push({ key: 'kit message', text: `${label}: kit used up without "${e.kitMsg}"` })
        }
    }
    const want = e.lines.map((l) =>
        typeof l === 'string'
            ? l
            : l.heal
              ? r.msgs['skill:500'].replace('%d', String(gain))
              : l.any.includes(lines[e.lines.indexOf(l)])
                ? lines[e.lines.indexOf(l)]
                : l.any.join(' | '),
    )
    diff('log', want, lines)
    return out
}

export function describe(c) {
    const via = c.kit ? `kit ${c.kit}` : c.skill
    return `${via} on ${c.target}${c.target !== 'self' ? ' ' + c.npcPid : ''} (hp −${c.hpLoss}, flags [${c.flags}]${c.dead ? ', dead' : ''}, Healer ${c.healer}, slots [${c.slots.map((s) => s ?? '-')}]${c.helper ? `, helper +${c.helper}${c.helperBest ? '' : ' not best'}` : ''}${c.combat ? ', combat' : ''}, rolls ${c.rolls.map((x) => x ?? '?').join('')})`
}

// a small seeded generator: the same cases every run
function rng(seed) {
    let s = seed >>> 0
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0
        return s / 2 ** 32
    }
}

export function makeCases(n, seed, humans, robots) {
    const rand = rng(seed)
    const pick = (a) => a[Math.floor(rand() * a.length)]
    const cases = []
    for (let i = 0; i < n; i++) {
        const u = rand()
        const skill = u < 0.36 ? 'First Aid' : u < 0.72 ? 'Doctor' : u < 0.9 ? 'Repair' : u < 0.95 ? 'Traps' : 'Science'
        let kit = 0
        if ((skill === 'First Aid' || skill === 'Doctor') && rand() < 0.3) {
            kit = skill === 'First Aid' ? pick([47, 408]) : pick([91, 409])
        }
        const t = rand()
        const target =
            skill === 'Repair'
                ? t < 0.8
                    ? 'robot'
                    : t < 0.9
                      ? 'npc'
                      : 'self'
                : t < 0.5
                  ? 'self'
                  : t < 0.8
                    ? 'npc'
                    : 'robot'
        const flags = rand() < 0.45 ? [] : [0, 1, 2, 3, 4].filter(() => rand() < 0.35)
        const ages = [1, 10, 23, 24.5, 25, 30, 48]
        const used = pick([0, 0, 1, 2, 3, 3])
        const hours = Array.from({ length: used }, () => pick(ages)).sort((a, b) => b - a)
        const slots = [0, 1, 2].map((k) => (k < used ? hours[k] : null))
        const helper = rand() < 0.25 ? pick([5, 30, 150]) : 0
        const rolls = Array.from({ length: 7 }, () => {
            const x = rand()
            return x < 0.45 ? 'S' : x < 0.8 ? 'F' : x < 0.85 ? 'C' : x < 0.9 ? 'X' : null
        })
        cases.push({
            skill,
            kit,
            target,
            npcPid: target === 'robot' ? pick(robots) : pick(humans),
            hpLoss: rand() < 0.2 ? 0 : pick([1, 3, 8, 15, 25, 60]),
            flags,
            dead: target !== 'self' && rand() < 0.1, // (a dead dude ends the game)
            healer: pick([0, 0, 1, 2]),
            slots,
            helper,
            helperBest: rand() < 0.7,
            rolls,
            combat: kit !== 0 && rand() < 0.15,
        })
    }
    return cases
}

async function main() {
    const args = process.argv.slice(2)
    const arg = (name, d) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : d
    }
    const n = Number(arg('--cases', 400))
    const seed = Number(arg('--seed', 1))
    const port = Number(arg('--port', 8185))
    const { dataDir, startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const data = dataDir(root, arg('--data', process.env.AUTOCHECK_DATA))
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    const critters = Object.values(pro.critters).filter((p) => p && p.extra?.baseStats)
    // CE proto.h BODY_TYPE_ROBOTIC 2
    const robots = critters.filter((p) => p.extra.bodyType === 2).map((p) => p.pid)
    const humans = critters.filter((p) => p.extra.bodyType === 0).map((p) => p.pid)
    const cases = makeCases(n, seed, humans, robots)
    const t0 = Date.now()
    const server = await startServer(root, data, port)
    let session = null
    const results = []
    let msgs = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        for (let i = 0; i < cases.length; i += 100) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.healTry(cs), cases.slice(i, i + 100)),
                600000,
                'healTry',
            )
            for (const x of r) {
                msgs = x.msgs ?? msgs
                results.push({ ...x, case: x.case + i })
            }
        }
    } finally {
        if (session) {
            await close(session.browser)
        }
        server.kill()
    }
    const groups = new Map()
    let count = 0
    for (const r of results) {
        for (const f of compare(cases[r.case], { ...r, msgs })) {
            count++
            if (!groups.has(f.key)) {
                groups.set(f.key, [])
            }
            groups.get(f.key).push(f)
        }
    }
    const keys = [...groups.keys()].sort()
    if (args.includes('--json')) {
        console.log(
            JSON.stringify(
                keys.map((k) => groups.get(k)),
                null,
                1,
            ),
        )
    } else {
        for (const k of keys) {
            const g = groups.get(k)
            console.log(`${k}: ${g.length}× — ${g[0].text}`)
            if (args.includes('--verbose')) {
                for (const f of g.slice(1, 8)) {
                    console.log(`    ${f.text}`)
                }
            }
        }
    }
    if (session?.errors?.length) {
        console.log(`page errors: ${session.errors.slice(0, 5).join(' | ')}`)
    }
    const kits = cases.filter((c) => c.kit).length
    console.log(
        `healcheck: ${results.filter((r) => !r.error).length}/${n} uses (${kits} with a kit; seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
    )
    if (keys.length) {
        process.exitCode = 1
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => {
        console.error(e)
        process.exit(2)
    })
}
