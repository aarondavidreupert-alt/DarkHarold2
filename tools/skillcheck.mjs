// npm run skillcheck — skill checks headless (DH2 tooling). Pilot: Lockpick.
//
// - locks: tools/skillgraph.mjs lists, from the decompiled scripts, every way a door / container
//   script locks or unlocks its object (Skilldex Lockpick, lockpicks, electronic lockpicks …, with
//   the roll modifier the script passes). Each way is played on one object running the script
//   (src/skillcheck.ts): lock state and LVARs set, the roll forced to succeed, the tool used through
//   the engine — the object must end locked / unlocked, and the roll must be at the player's skill
//   plus the script's modifier. The same with the roll forced to fail: nothing may change. Then the
//   object is used (a click): a locked door must stay shut, an unlocked one open. A few ways are
//   played --samples more times with the dice free, and the share of successes must fit CE's chance.
// - values: Critter.getSkill against CE's skill.cc skillGetValue for random stats, skill points,
//   tagged skills, traits, perks, difficulty and blindness.
// - drugs: every drug in the protos taken, the clock moved past its delayed effects: the SPECIAL
//   stats must move as the proto says and the skills must follow them.
//
//   npm run skillcheck -- [--checks locks,values,drugs] [--scripts zilocker,cidocwch] [--per-script 1]
//                         [--samples 20] [--skill 50] [--backend lua|vm] [--data <checkout>]
//                         [--json out.json] [--verbose]

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir, startServer, waitForServer, withTimeout, boot, close } from './gameBrowser.mjs'
import { buildLocks, toolName, wayText } from './skillgraph.mjs'
import { rollChance, rollsConsistent } from '../js/autocheck/questGraph.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const port = Number(process.env.SKILLCHECK_PORT || 8130)
const arg = (name) => {
    const i = process.argv.indexOf(name)
    return i >= 0 ? process.argv[i + 1] : undefined
}
const list = (s) => (s ? s.split(',').filter(Boolean) : null)
const backend = arg('--backend') || 'lua'
const samples = Number(arg('--samples') ?? 20)
const sampleWays = Number(arg('--sample-ways') ?? 2) // ways per (tool, modifier) sampled with free dice
const perScript = Number(arg('--per-script') ?? 1)
const skillValue = Number(arg('--skill') ?? 50)
const verbose = process.argv.includes('--verbose')
const jsonOut = arg('--json')
const checks = list(arg('--checks')) ?? ['values', 'drugs', 'engine', 'ways']
const onlySkills = list(arg('--skills'))?.map((s) => s.toLowerCase())
const onlyScripts = list(arg('--scripts'))?.map((s) => s.toLowerCase())
const BATCH = 200 // ways per browser

const data = dataDir(root, arg('--data') || process.env.AUTOCHECK_DATA)
if (!data || !existsSync(join(data, 'data', 'scripts'))) {
    console.error(
        'skillcheck: no data/scripts/ with decompiled .lua found. Extract the game data first, or pass --data.',
    )
    process.exit(2)
}

// a small seeded generator: the same cases every run
function rng(seed) {
    let s = seed >>> 0
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0
        return s / 2 ** 32
    }
}

// ─── values ───────────────────────────────────────────────────────────────────

const SKILLS = [
    'Small Guns',
    'Big Guns',
    'Energy Weapons',
    'Unarmed',
    'Melee Weapons',
    'Throwing',
    'First Aid',
    'Doctor',
    'Sneak',
    'Lockpick',
    'Steal',
    'Traps',
    'Science',
    'Repair',
    'Speech',
    'Barter',
    'Gambling',
    'Outdoorsman',
]
const SKILL_PERKS = [
    'Medic',
    'Vault City Training',
    'Living Anatomy',
    'Thief',
    'Master Thief',
    'Harmless',
    'Mr. Fixit',
    'Speaker',
    'Expert Excrement Expeditor',
    'Negotiator',
    'Salesman',
    'Gambler',
    'Ranger',
    'Survivalist',
]

function valueCases(n = 80) {
    const r = rng(1997)
    const pick = (a) => a[Math.floor(r() * a.length)]
    const cases = []
    for (let i = 0; i < n; i++) {
        const stats = {}
        for (const s of ['STR', 'PER', 'END', 'CHA', 'INT', 'AGI', 'LUK']) stats[s] = 1 + Math.floor(r() * 10)
        const points = {}
        for (const s of SKILLS) if (r() < 0.4) points[s] = Math.floor(r() * 120)
        const tagged = []
        while (tagged.length < 3) {
            const s = pick(SKILLS)
            if (!tagged.includes(s)) tagged.push(s)
        }
        const traits = ['Gifted', 'Good Natured'].filter(() => r() < 0.3)
        const perks = SKILL_PERKS.filter(() => r() < 0.25)
        cases.push({
            stats,
            points,
            tagged,
            traits,
            perks,
            difficulty: pick(['easy', 'normal', 'normal', 'hard']),
            blind: r() < 0.15,
        })
    }
    // the corners: every stat 1 and 10, the 300 cap
    cases.push({ stats: Object.fromEntries(['STR', 'PER', 'END', 'CHA', 'INT', 'AGI', 'LUK'].map((s) => [s, 1])) })
    cases.push({
        stats: Object.fromEntries(['STR', 'PER', 'END', 'CHA', 'INT', 'AGI', 'LUK'].map((s) => [s, 10])),
        points: Object.fromEntries(SKILLS.map((s) => [s, 200])),
        tagged: ['Lockpick', 'Steal', 'Traps'],
        perks: SKILL_PERKS,
        difficulty: 'easy',
    })
    return cases
}

async function checkValues(page) {
    const cases = valueCases()
    const res = await page.evaluate((c) => window.dh2check.skillValues(c), cases)
    const bad = res.filter((r) => r.mismatches.length)
    // group the mismatches by what the cases have in common
    const bySkill = new Map()
    for (const r of bad) {
        for (const m of r.mismatches) {
            const e = bySkill.get(m.skill) ?? { n: 0, examples: [] }
            e.n++
            if (e.examples.length < 3) e.examples.push({ case: cases[r.case], game: m.game, ce: m.ce })
            bySkill.set(m.skill, e)
        }
    }
    console.log(`\nSkill values — ${cases.length} cases × 18 skills against CE skill.cc skillGetValue`)
    if (bad.length === 0) console.log('  OK')
    for (const [skill, e] of bySkill) {
        console.log(`  FAIL    ${skill}: ${e.n} of ${cases.length} cases differ`)
        for (const x of e.examples) {
            const c = x.case
            const why = [
                c.blind ? 'blind' : '',
                c.difficulty && c.difficulty !== 'normal' ? c.difficulty : '',
                (c.traits ?? []).join('+'),
                (c.perks ?? []).length ? `perks ${(c.perks ?? []).length}` : '',
                (c.tagged ?? []).includes(skill) ? 'tagged' : '',
            ]
                .filter(Boolean)
                .join(', ')
            console.log(`          game ${x.game}, CE ${x.ce}  (${why || 'plain'}; stats ${JSON.stringify(c.stats)})`)
        }
    }
    return { cases: cases.length, failing: bad.length, bySkill: Object.fromEntries(bySkill) }
}

// ─── drugs ────────────────────────────────────────────────────────────────────

function drugPids() {
    const pro = JSON.parse(readFileSync(join(data, 'proto', 'pro.json'), 'utf8'))
    const items = Object.values(pro.items ?? {})
    // proto subType 2 = ITEM_TYPE_DRUG (CE proto_types.h)
    return items
        .filter((p) => p?.extra?.subType === 2 && p.extra.stat0 !== undefined)
        .map((p) => p.pid)
        .sort((a, b) => a - b)
}

async function checkDrugs(page) {
    const pids = drugPids()
    console.log(`\nDrugs — ${pids.length} drugs: SPECIAL after taking and after each delayed effect, skills following`)
    const out = []
    let failing = 0
    for (const pid of pids) {
        await page.evaluate(() => window.dh2check.questKeep(-1))
        let r
        try {
            r = await withTimeout(
                page.evaluate((p) => window.dh2check.skillDrug(p), pid),
                30000,
                `drug ${pid}`,
            )
        } finally {
            await page.evaluate(() => window.dh2check.questRestore()).catch(() => {})
        }
        const bad = r.steps.filter((s) => Object.values(s.stats).some((v) => v.game !== v.ce) || s.skills.length)
        const status = r.error ? 'skip' : bad.length ? 'fail' : 'ok'
        if (status === 'fail') failing++
        const moved = r.steps
            .map(
                (s) =>
                    `${s.at}: ` +
                    (Object.entries(s.stats)
                        .map(([k, v]) => (v.game === v.ce ? `${k} ${v.game}` : `${k} ${v.game}≠${v.ce}`))
                        .join(' ') || 'no change'),
            )
            .join(' | ')
        if (status !== 'ok' || verbose) {
            console.log(`  ${status.toUpperCase().padEnd(7)} ${r.name} (${pid})  ${r.error ?? moved}`)
            for (const s of bad)
                for (const m of s.skills.slice(0, 4))
                    console.log(`          ${s.at}: ${m.skill} game ${m.game}, CE ${m.ce}`)
        }
        out.push({ pid, ...r, status })
    }
    console.log(
        `  ${pids.length} drugs: ${out.filter((x) => x.status === 'ok').length} ok, ${failing} fail, ${out.filter((x) => x.status === 'skip').length} skipped`,
    )
    return { drugs: out, failing }
}

// ─── ways: skills and tools used on objects ──────────────────────────────────

const SKILL_BY_NUM = SKILLS // CE skill.h order
const LOCK_KINDS = ['lock', 'unlock']

/** Does the state after a play show the effect? */
function shows(effect, st, msgText) {
    // a write during the play counts even when the var is gone or changed again by the read
    if (st.writes?.some((w) => w.kind === effect.kind && w.num === effect.num && w.value === effect.value)) return true
    switch (effect.kind) {
        case 'lock':
            return st.lock.locked === true
        case 'unlock':
            return st.lock.locked === false
        case 'local':
            return st.vars.lvars[effect.num] === effect.value
        case 'global':
            return st.vars.gvars[effect.num] === effect.value
        case 'map':
            return st.vars.mvars[effect.num] === effect.value
        case 'msg':
            return !!msgText && st.log.some((l) => l.includes(msgText))
    }
    return false
}

/** A value meeting `op value` (the nearest one). */
function meet(op, v) {
    return { '==': v, '~=': v === 0 ? 1 : 0, '<': v - 1, '<=': v, '>': v + 1, '>=': v }[op] ?? v
}
const STAT_NAMES = ['STR', 'PER', 'END', 'CHA', 'INT', 'AGI', 'LUK']

/** Play a way once: set up, force the rolls (or `flip` them, or leave them free), use, read back. */
async function playWay(page, way, target, mode) {
    // the LVAR tests on the way together: an `==` sets it, a `~=` only rules a value out
    const lvars = {}
    const not = {}
    for (const v of way.lvars) {
        if (v.num === null) continue
        if (v.op === '==') lvars[v.num] = v.value
        else (not[v.num] ??= []).push(v.value)
    }
    for (const [n, vals] of Object.entries(not)) {
        if (n in lvars) continue
        let x = 0
        while (vals.includes(x)) x++
        lvars[n] = x
    }
    // a var the way sets starts elsewhere, so the write shows (unless the way tests it)
    const gvars = {}
    const mvars = {}
    for (const e of way.effects) {
        if (e.num === null) continue
        const other = e.value === 0 ? 1 : 0
        if (e.kind === 'local' && !(e.num in lvars)) lvars[e.num] = other
        if (e.kind === 'global') gvars[e.num] = other
        if (e.kind === 'map') mvars[e.num] = other
    }
    const rolls =
        mode === 'free'
            ? []
            : way.rolls
                  .filter((r) => r.num !== null)
                  .map((r) => ({
                      type: r.type,
                      which: r.type === 'skill' ? SKILL_BY_NUM[r.num] : null,
                      stat: r.num,
                      success: mode === 'flip' ? !r.success : r.success,
                      critical: mode === 'flip' ? false : r.critical === true,
                  }))
    const skills = { Lockpick: skillValue }
    for (const r of way.rolls) if (r.type === 'skill' && r.num !== null) skills[SKILL_BY_NUM[r.num]] = skillValue
    if (way.guarded) skills.Sneak = 100
    // the stat / IQ / skill / GVAR tests on the way
    const stats = { STR: 6 } // a crowbar's do_check(STR) has a chance to show
    for (const r of way.reqs ?? []) {
        if (r.kind === 'stat' && STAT_NAMES[r.stat])
            stats[STAT_NAMES[r.stat]] = Math.max(1, Math.min(10, meet(r.op, r.value)))
        if (r.kind === 'iq') stats.INT = Math.max(1, Math.min(10, meet(r.op, r.value)))
        if (r.kind === 'skill' && SKILL_BY_NUM[r.skill])
            skills[SKILL_BY_NUM[r.skill]] = Math.max(skills[SKILL_BY_NUM[r.skill]] ?? 0, meet(r.op, r.value))
        if (r.kind === 'gvar') gvars[r.num] = meet(r.op, r.value)
    }
    const skillName = way.entry === 'use_skill_on_p_proc' ? SKILL_BY_NUM[way.skill] : null
    const lockWay = LOCK_KINDS.includes(way.action)
    return page.evaluate(
        async ({ way, uid, lvars, gvars, mvars, rolls, skills, stats, skillName, lockWay }) => {
            const c = window.dh2check
            const statRolls = rolls.filter((r) => r.type === 'stat').map((r) => ({ ...r, which: c.statName(r.stat) }))
            const setup = c.questSetup({
                uid,
                lvars,
                gvars,
                mvars,
                skills,
                stats,
                rolls: [...rolls.filter((r) => r.type === 'skill'), ...statRolls],
            })
            if (lockWay || way.locked !== null) {
                c.skillLockPrepare(uid, way.action === 'unlock' ? true : way.action === 'lock' ? false : way.locked)
            }
            const gnums = way.effects.filter((e) => e.kind === 'global').map((e) => e.num)
            const mnums = way.effects.filter((e) => e.kind === 'map').map((e) => e.num)
            const before = { lock: c.skillLockState(uid), vars: c.skillVars(uid, gnums, mnums) }
            const mark = c.skillLogSince(-1).seq
            const p = window.globalState.player
            const sneaking = p.isSneaking
            if (way.guarded) p.isSneaking = true // using_skill(dude_obj, SKILL_SNEAK)
            let t
            try {
                c.skillWritesStart()
                t = skillName
                    ? c.skillUseOn(uid, skillName)
                    : await c.questTrigger(uid, way.entry, undefined, way.tool ?? undefined)
                await new Promise((r) => setTimeout(r, 30))
            } finally {
                p.isSneaking = sneaking
            }
            const skillsNow = {}
            for (const s of Object.keys(skills)) skillsNow[s] = p.getSkill(s)
            return {
                setupErrors: setup.errors,
                trigger: t,
                before,
                after: {
                    lock: c.skillLockState(uid),
                    vars: c.skillVars(uid, gnums, mnums),
                    log: c.skillLogSince(mark).lines,
                    writes: c.skillWritesTake(uid),
                },
                rolls: c.questRolls(),
                skills: skillsNow,
                messages: Object.fromEntries(
                    way.effects.filter((e) => e.kind === 'msg').map((e) => [e.name, c.skillMessage(e.num, e.value)]),
                ),
            }
        },
        { way, uid: target.uid, lvars, gvars, mvars, rolls, skills, stats, skillName, lockWay },
    )
}

const effectText = (e) =>
    e.kind === 'msg' ? `message ${e.name}` : LOCK_KINDS.includes(e.kind) ? e.kind : `${e.name} = ${e.value}`

/** The effects a flipped play may show anyway: those of the script's ways with the flipped rolls. */
function flippedEffects(way, siblings) {
    const sameBut = (w) =>
        w !== way &&
        w.entry === way.entry &&
        w.tool === way.tool &&
        w.skill === way.skill &&
        w.rolls.length === way.rolls.length &&
        w.rolls.every((r, i) => r.which === way.rolls[i].which && r.success === !way.rolls[i].success)
    return new Set(siblings.filter(sameBut).flatMap((w) => w.effects.map((e) => JSON.stringify(e))))
}

async function findTarget(session, way, places) {
    const { page } = session
    for (const map of [...new Set(places.map((p) => p.map))].slice(0, perScript + 1)) {
        if (session.map !== map) {
            const ok = await withTimeout(
                page.evaluate((m) => window.dh2check.enterMap(m, 800), map),
                120000,
                `enterMap ${map}`,
            )
            if (!ok) continue
            session.map = map
        }
        const targets = await page.evaluate((s) => window.dh2check.questFind(s), way.script)
        const t = targets.find((x) => !x.dead) ?? null
        if (t) return t
    }
    return null
}

async function checkWay(session, way, places, siblings) {
    const out = { script: way.script, way: wayText(way), tool: toolName(way.tool), action: way.action }
    if (!places.length) return { ...out, status: 'skip', reason: 'script not on any map' }
    if (way.rolls.some((r) => r.mod === null))
        out.unsure = [`modifier ${way.rolls.find((r) => r.mod === null).modExpr}`]
    if (way.other.length) out.unsure = [...(out.unsure ?? []), ...way.other]
    const target = await findTarget(session, way, places)
    if (!target) return { ...out, status: 'skip', reason: `no live ${way.script} object on ${places[0].map}` }
    out.map = session.map
    const { page } = session
    await page.evaluate((uid) => window.dh2check.questKeep(uid), target.uid)
    const problems = []
    try {
        // 1. the rolls as the way needs them: every effect shows
        const ok = await withTimeout(playWay(page, way, target, 'way'), 30000, 'way')
        if (!ok.trigger?.ok) return { ...out, status: 'error', reason: ok.trigger?.error ?? 'trigger failed' }
        const rolled = ok.rolls.filter((r) => r.forced)
        out.chances = rolled.map((r) => `${r.which} ${r.chance}`)
        out.log = ok.after.log
        const st = { lock: ok.after.lock, vars: ok.after.vars, log: ok.after.log, writes: ok.after.writes }
        const missing = way.effects.filter((e) => !shows(e, st, ok.messages[e.name]))
        if (missing.length) {
            const notRolled = rolled.length < way.rolls.filter((r) => r.num !== null).length
            if (way.guarded && notRolled) {
                return { ...out, status: 'blocked', reason: 'a watcher sees the player even sneaking (caught_tamper)' }
            }
            problems.push(
                `missing: ${missing.map(effectText).join(', ')}` +
                    (notRolled ? ' (a roll on the way was not rolled)' : ''),
            )
        }
        // the chance: the player's skill plus the script's modifier (CE skill.cc skillRoll)
        for (const r of way.rolls) {
            if (r.type !== 'skill' || r.mod === null || r.num === null) continue
            const name = SKILL_BY_NUM[r.num]
            const got = rolled.find((x) => x.type === 'skill' && x.which === name)
            if (got && got.chance !== ok.skills[name] + r.mod) {
                problems.push(
                    `${name} rolled at ${got.chance}, CE: skill ${ok.skills[name]} + modifier ${r.mod} = ${ok.skills[name] + r.mod}`,
                )
            }
        }
        // 2. the rolls flipped: no effect of this way shows, unless a way with those rolls has it too
        const plain = way.rolls.filter((r) => r.num !== null)
        if (plain.length && !way.rolls.some((r) => r.critical === true)) {
            await page.evaluate(() => window.dh2check.questRestore())
            const bad = await withTimeout(playWay(page, way, target, 'flip'), 30000, 'flip')
            const allowed = flippedEffects(way, siblings)
            const bst = { lock: bad.after.lock, vars: bad.after.vars, log: bad.after.log, writes: bad.after.writes }
            const leaked = way.effects.filter(
                (e) =>
                    !allowed.has(JSON.stringify(e)) &&
                    // a line the .msg lacks is "Error" on every way (sishelf1 196): not told apart
                    !(e.kind === 'msg' && bad.messages[e.name] === 'Error') &&
                    // generic.msg's "experience points." follows any kill too (raiders2 fights);
                    // the way's XP flag LVAR is the check
                    !(e.kind === 'msg' && e.num === 14) &&
                    shows(e, bst, bad.messages[e.name]) &&
                    !shows(e, { lock: bad.before.lock, vars: bad.before.vars, log: [] }, null),
            )
            if (leaked.length) problems.push(`with the rolls failed it still did: ${leaked.map(effectText).join(', ')}`)
            out.failLog = bad.after.log
        }
        // 3. a lock: the engine honours the state on use (a locked door stays shut)
        if (!problems.length && LOCK_KINDS.includes(way.action) && target.type !== 'critter') {
            const locked = way.action === 'lock'
            // the LVARs the way left too: many doors set their lock from an LVAR in map_update_p_proc
            // (siclsdor: LVAR_Locked), so the flag alone would be undone at the next update
            await page.evaluate(
                ({ uid, locked, lvars }) => {
                    window.dh2check.questSetup({ uid, lvars })
                    window.dh2check.skillLockPrepare(uid, locked)
                },
                { uid: target.uid, locked, lvars: ok.after.vars.lvars },
            )
            const used = await withTimeout(
                page.evaluate(
                    async ({ uid, guarded }) => {
                        const p = window.globalState.player
                        const sneaking = p.isSneaking
                        if (guarded) p.isSneaking = true // the use_p_proc guard macro too
                        try {
                            return await window.dh2check.skillOpenTry(uid)
                        } finally {
                            p.isSneaking = sneaking
                        }
                    },
                    { uid: target.uid, guarded: way.guarded },
                ),
                20000,
                'open try',
            )
            out.use = used
            // a container: the engine refuses (CE _obj_use_container); a door: only its script does
            const door = target.type === 'scenery'
            if (locked && used.open && (!door || way.useChecksLock))
                problems.push('the object is locked but opened on use')
            else if (locked && used.open)
                out.useNote =
                    'locked, opened on use: its use_p_proc does not test the lock (CE: no engine lock on doors)'
            if (!locked && !used.open) out.useNote = `unlocked, use left it shut (${used.mode})`
        }
    } finally {
        await page.evaluate(() => window.dh2check.questRestore()).catch(() => {})
    }
    if (problems.length) return { ...out, status: out.unsure ? 'blocked' : 'fail', reason: problems.join('; '), target }
    return { ...out, status: 'ok', target }
}

/** Free dice on a way: the share of successes of its skill roll must fit CE's chance (random.cc randomRoll). */
async function sampleWay(session, way, target, skill, count = samples) {
    const { page } = session
    const dice = { n: 0, k: 0, chance: null, skill }
    await page.evaluate((uid) => window.dh2check.questKeep(uid), target.uid)
    try {
        for (let i = 0; i < count; i++) {
            await page.evaluate(() => window.dh2check.questRestore())
            const r = await withTimeout(playWay(page, way, target, 'free'), 30000, 'sample')
            const roll = r.rolls.find((x) => x.type === 'skill' && x.which === skill)
            if (!roll) continue
            dice.n++
            dice.chance = roll.chance
            if (roll.success) dice.k++
        }
    } finally {
        await page.evaluate(() => window.dh2check.questRestore()).catch(() => {})
    }
    dice.consistent = dice.n === 0 || rollsConsistent(dice.k, dice.n, rollChance('skill', dice.chance))
    return dice
}

async function checkWays(base, firstMap) {
    let scripts = buildLocks(data)
    if (onlyScripts) scripts = scripts.filter((s) => onlyScripts.includes(s.script.toLowerCase()))
    const ways = scripts.flatMap((s) => s.ways.map((w) => ({ way: w, places: s.places, siblings: s.ways })))
    if (onlySkills) {
        const keep = (w) =>
            onlySkills.includes(w.entry === 'use_skill_on_p_proc' ? SKILL_BY_NUM[w.skill]?.toLowerCase() : 'tools')
        for (let i = ways.length - 1; i >= 0; i--) if (!keep(ways[i].way)) ways.splice(i, 1)
    }
    ways.sort((a, b) => String(a.places[0]?.map).localeCompare(String(b.places[0]?.map)))
    console.log(
        `\nSkills on objects — ${scripts.length} scripts, ${ways.length} ways (skill ${skillValue}, rolls forced, flipped, then free)`,
    )
    let session = await boot(base, firstMap, backend)
    session.map = firstMap
    const results = []
    const sampled = new Map() // "skill tool mod" → ways sampled
    let played = 0
    try {
        for (const { way, places, siblings } of ways) {
            if (++played % BATCH === 0) {
                await close(session.browser)
                session = await boot(base, firstMap, backend)
                session.map = firstMap
            }
            let r
            try {
                r = await checkWay(session, way, places, siblings)
                const roll = way.rolls.find((x) => x.type === 'skill' && x.num !== null && x.mod !== null)
                const key = `${roll?.num} ${way.tool} ${roll?.mod}`
                if (r.status === 'ok' && samples > 0 && roll && (sampled.get(key) ?? 0) < sampleWays) {
                    sampled.set(key, (sampled.get(key) ?? 0) + 1)
                    const skill = SKILL_BY_NUM[roll.num]
                    r.dice = await sampleWay(session, way, r.target, skill)
                    if (!r.dice.consistent) {
                        // one test in dozens is off by chance at 99 %: 3× as many more, judged together
                        const more = await sampleWay(session, way, r.target, skill, samples * 3)
                        const n = r.dice.n + more.n
                        const k = r.dice.k + more.k
                        r.dice = {
                            ...r.dice,
                            n,
                            k,
                            consistent: rollsConsistent(k, n, rollChance('skill', r.dice.chance)),
                        }
                    }
                    if (!r.dice.consistent) {
                        r.status = 'fail'
                        r.reason = `${skill} at ${r.dice.chance}: ${r.dice.k} of ${r.dice.n} succeeded, CE gives ${Math.round(rollChance('skill', r.dice.chance) * 100)} %`
                    }
                }
            } catch (e) {
                r = { script: way.script, way: wayText(way), status: 'error', reason: String(e.message ?? e) }
                if (/Execution context was destroyed/.test(r.reason)) {
                    r.status = 'skip'
                    r.reason = 'the page went back to the main menu (player killed?)'
                }
                await close(session.browser)
                session = await boot(base, firstMap, backend)
                session.map = firstMap
            }
            r.skill = way.entry === 'use_skill_on_p_proc' ? SKILL_BY_NUM[way.skill] : `tool: ${toolName(way.tool)}`
            delete r.target
            if (session.errors.length) r.pageErrors = session.errors.splice(0)
            results.push(r)
            if (r.status !== 'ok' || verbose) {
                if ((r.status === 'skip' || r.status === 'blocked') && !verbose) continue
                const dice = r.dice ? `  dice ${r.dice.k}/${r.dice.n} at ${r.dice.chance}` : ''
                const ch = r.chances?.length ? `  rolled ${r.chances.join(', ')}` : ''
                console.log(`  ${r.status.toUpperCase().padEnd(7)} ${r.script}: ${r.way}${ch}${dice}`)
                if (r.reason) console.log(`          ${r.reason}`)
                if (verbose && r.useNote) console.log(`          ${r.useNote}`)
                if (verbose && r.log?.length) console.log(`          log: ${r.log.join(' / ').slice(0, 200)}`)
                if (r.unsure && verbose && r.status !== 'ok')
                    console.log(`          not set: ${r.unsure.join(' ; ').slice(0, 300)}`)
                if (r.pageErrors) console.log(`          page errors: ${r.pageErrors.slice(0, 3).join(' | ')}`)
            }
        }
    } finally {
        await close(session.browser)
    }
    // per skill / tool
    const bySkill = new Map()
    for (const r of results) {
        const e = bySkill.get(r.skill) ?? { ok: 0, fail: 0, blocked: 0, error: 0, skip: 0, rolls: 0 }
        e[r.status]++
        e.rolls += r.dice?.n ?? 0
        bySkill.set(r.skill, e)
    }
    console.log('  per skill / tool (ok / fail / blocked / error / skipped; sampled rolls):')
    for (const [k, e] of [...bySkill].sort((a, b) => b[1].ok + b[1].fail - (a[1].ok + a[1].fail)))
        console.log(
            `    ${String(k).padEnd(38)} ${e.ok} / ${e.fail} / ${e.blocked} / ${e.error} / ${e.skip}; ${e.rolls}`,
        )
    // the modifiers the scripts give each tool for Lockpick
    const mods = new Map()
    for (const { way } of ways) {
        const roll = way.rolls.find((x) => x.type === 'skill' && x.which === 'SKILL_LOCKPICK')
        if (!roll || roll.mod === null || !LOCK_KINDS.includes(way.action)) continue
        const k = `${toolName(way.tool)} (${way.action})`
        const m = mods.get(k) ?? new Map()
        m.set(roll.mod, (m.get(roll.mod) ?? 0) + 1)
        mods.set(k, m)
    }
    console.log('  Lockpick modifiers the scripts give (modifier × ways):')
    for (const [k, m] of mods)
        console.log(
            `    ${k.padEnd(40)} ${[...m]
                .sort((a, b) => b[0] - a[0])
                .map(([v, c]) => `${v > 0 ? '+' : ''}${v}×${c}`)
                .join('  ')}`,
        )
    const n = (s) => results.filter((r) => r.status === s).length
    const dice = results.filter((r) => r.dice)
    console.log(
        `  ${results.length} ways: ${n('ok')} ok, ${n('fail')} fail, ${n('blocked')} blocked, ${n('error')} error, ${n('skip')} skipped; ` +
            `${dice.length} sampled (${dice.reduce((a, r) => a + r.dice.n, 0)} rolls), ${dice.filter((r) => !r.dice.consistent).length} off; ` +
            `${results.filter((r) => r.useNote?.startsWith('unlocked')).length} unlocked but stayed shut on use, ${results.filter((r) => r.useNote?.startsWith('locked')).length} locked doors opened (no lock test in use_p_proc)`,
    )
    return { results, failing: n('fail') + n('error') }
}

// ─── engine skills ────────────────────────────────────────────────────────────

/** CE skill.cc skillUse on the player: First Aid, Doctor, and the skills that do nothing without a script. */
async function checkEngine(page) {
    console.log('\nEngine skills — skill.cc skillUse on the player')
    const rows = []
    const run = (t) => page.evaluate((x) => window.dh2check.skillHeal(x), t)
    const check = (name, ok, detail) => {
        rows.push({ name, ok, detail })
        if (!ok || verbose) console.log(`  ${ok ? 'OK     ' : 'FAIL   '} ${name}${detail ? `  (${detail})` : ''}`)
    }
    for (const healer of [0, 1, 2]) {
        // First Aid: roll at skill + critical chance (CE passes criticalChance as skillRoll's modifier),
        // heal randomBetween(4h + 1, 10h + 5), 30 minutes
        for (let i = 0; i < 4; i++) {
            const r = await run({ skill: 'First Aid', target: 'self', hpLoss: 25, healer, force: 'success' })
            const gain = r.hpAfter - r.hpBefore
            const lo = 4 * healer + 1
            const hi = 10 * healer + 5
            check(
                `First Aid, Healer ${healer}: heals ${lo}-${hi}`,
                gain >= Math.min(lo, 25) &&
                    gain <= Math.min(hi, 25) &&
                    r.rolls[0]?.chance === r.skill + r.crit &&
                    r.seconds === 1800,
                `healed ${gain}, rolled at ${r.rolls[0]?.chance} (skill ${r.skill} + crit ${r.crit}), ${r.seconds} s`,
            )
        }
        // Doctor: one roll per crippled limb at skill + crit, then an HP roll at the bare skill
        // (randomRoll), heal randomBetween(4h + 4, 10h + 10), 1 hour per attempt
        const d = await run({
            skill: 'Doctor',
            target: 'self',
            hpLoss: 40,
            healer,
            crippled: ['crippledLeftArm', 'crippledRightLeg'], // not the eye: blindness lowers PER, so Doctor, for its own roll
            force: 'success',
        })
        const dgain = d.hpAfter - d.hpBefore
        check(
            `Doctor, Healer ${healer}: limbs healed, heals ${4 * healer + 4}-${10 * healer + 10}`,
            d.flagsAfter.length === 0 &&
                dgain >= 4 * healer + 4 &&
                dgain <= 10 * healer + 10 &&
                d.rolls.length === 3 &&
                d.rolls[0].chance === d.skill + d.crit &&
                d.rolls[2].chance === d.skill &&
                d.seconds === 3600 * 3,
            `healed ${dgain}, left ${d.flagsAfter.join(',') || 'none'}, rolls ${d.rolls.map((x) => x.chance).join('/')} (skill ${d.skill}, crit ${d.crit}), ${d.seconds} s`,
        )
    }
    const fail = await run({ skill: 'First Aid', target: 'self', hpLoss: 10, force: 'fail' })
    check(
        'First Aid failed: no healing, 30 minutes',
        fail.hpAfter === fail.hpBefore && fail.seconds === 1800,
        `${fail.log.join(' / ')}`,
    )
    const healthy = await run({ skill: 'First Aid', target: 'self', hpLoss: 0, force: 'success' })
    check(
        'First Aid at full HP: no roll, "look healthy"',
        healthy.rolls.length === 0 && healthy.seconds === 1800,
        healthy.log.join(' / '),
    )
    // three successful uses a day (skill.cc skillGetFreeUsageSlot), then refused without time passing
    const tired = await run({ skill: 'First Aid', target: 'self', hpLoss: 10, uses: 3, force: 'success' })
    check(
        'First Aid a 4th time in a day: refused',
        tired.rc === -1 && tired.rolls.length === 0 && tired.seconds === 0,
        tired.log.join(' / '),
    )
    const two = await run({ skill: 'First Aid', target: 'self', hpLoss: 10, uses: 2, force: 'success' })
    check('First Aid a 3rd time in a day: allowed', two.rc === 0 && two.rolls.length === 1, two.log.join(' / '))
    for (const [skill, msg] of [
        ['Traps', 'traps'],
        ['Science', 'learn'],
        ['Repair', 'repair'],
    ]) {
        const r = await run({ skill, target: 'self', hpLoss: 0 })
        check(
            `${skill} with no script: nothing, rc -1`,
            r.rc === -1 && r.log.some((l) => l.toLowerCase().includes(msg)),
            r.log.join(' / '),
        )
    }
    // free dice: First Aid's success share against CE's chance
    let k = 0
    let chance = 0
    const n = Math.max(samples * 2, 20)
    for (let i = 0; i < n; i++) {
        const r = await run({ skill: 'First Aid', target: 'self', hpLoss: 25, force: null })
        chance = r.rolls[0]?.chance ?? chance
        if (r.rolls[0]?.success) k++
    }
    const consistent = rollsConsistent(k, n, rollChance('skill', chance))
    check(`First Aid dice at ${chance}: ${k}/${n}`, consistent, `CE ${Math.round(rollChance('skill', chance) * 100)} %`)
    const bad = rows.filter((r) => !r.ok)
    console.log(`  ${rows.length} checks: ${rows.length - bad.length} ok, ${bad.length} fail`)
    return { rows, failing: bad.length }
}

// ─── Main ─────────────────────────────────────────────────────────────────────

const server = await startServer(root, data, port)
const base = `http://localhost:${port}/`
const started = Date.now()
const report = {}
let fails = 0
const firstMap = 'artemple'
try {
    await waitForServer(base)
    if (checks.includes('values') || checks.includes('drugs') || checks.includes('engine')) {
        const session = await boot(base, firstMap, backend)
        try {
            if (checks.includes('values')) {
                report.values = await checkValues(session.page)
                fails += report.values.failing
            }
            if (checks.includes('drugs')) {
                report.drugs = await checkDrugs(session.page)
                fails += report.drugs.failing
            }
            if (checks.includes('engine')) {
                report.engine = await checkEngine(session.page)
                fails += report.engine.failing
            }
            if (session.errors.length) console.log(`  page errors: ${session.errors.slice(0, 3).join(' | ')}`)
        } finally {
            await close(session.browser)
        }
    }
    if (checks.includes('ways') || checks.includes('locks')) {
        report.ways = await checkWays(base, firstMap)
        fails += report.ways.failing
    }
} finally {
    server.kill()
}
const secs = Math.round((Date.now() - started) / 1000)
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(report, null, 1))
console.log(`\n── skillcheck (${backend}, ${secs} s) ──`)
console.log(fails ? `skillcheck: FAILED (${fails})` : 'skillcheck: OK')
process.exit(fails ? 1 : 0)
