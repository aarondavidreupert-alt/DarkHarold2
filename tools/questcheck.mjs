// npm run questcheck — plays the ways through each quest headless (DH2 tooling).
//
// tools/questgraph.mjs lists, from quests.txt and the decompiled scripts, every way the scripts move
// a quest's GVAR on (entry procedure, dialogue options, requirements). This plays each one fast:
// the player is put next to the object running the script, the GVARs / LVARs / stats / skills /
// items the way needs are set (src/questcheck.ts), the rolls on the way are forced to the outcome
// it needs, the options are picked, and the GVAR must end at the value the script sets. A way with
// a roll is then played --samples more times with the dice free: the share that gets through must
// match the chance CE's formulas give (src/autocheck/questGraph.ts rollChance, 99 % interval).
//
//   npm run questcheck -- [--locations Arroyo,Klamath] [--quests 183,191] [--samples 30]
//                         [--backend lua|vm] [--data <checkout>] [--json out.json] [--verbose]

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir, startServer, waitForServer, withTimeout, boot, close } from './gameBrowser.mjs'
import { buildQuests } from './questgraph.mjs'
import { rollChance, rollsConsistent } from '../js/autocheck/questGraph.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const port = Number(process.env.QUESTCHECK_PORT || 8129)
const arg = (name) => {
    const i = process.argv.indexOf(name)
    return i >= 0 ? process.argv[i + 1] : undefined
}
const list = (s) => (s ? s.split(',').filter(Boolean) : null)
const backend = arg('--backend') || 'lua'
const samples = Number(arg('--samples') ?? 30)
const verbose = process.argv.includes('--verbose')
const jsonOut = arg('--json')
const BATCH = 150 // ways per browser
const onlyQuests = list(arg('--quests'))?.map(Number)

const data = dataDir(root, arg('--data') || process.env.AUTOCHECK_DATA)
if (!data || !existsSync(join(data, 'data', 'scripts'))) {
    console.error(
        'questcheck: no data/scripts/ with decompiled .lua found. Extract the game data first, or pass --data.',
    )
    process.exit(2)
}

// ─── Requirements → a setup ──────────────────────────────────────────────────

const OPS = {
    '==': (a, b) => a === b,
    '~=': (a, b) => a !== b,
    '<': (a, b) => a < b,
    '<=': (a, b) => a <= b,
    '>': (a, b) => a > b,
    '>=': (a, b) => a >= b,
}

/** A value meeting every constraint within [min, max] — `current` when it does, else the nearest. */
export function solve(constraints, current, min = -Infinity, max = Infinity) {
    const fixed = constraints.filter((c) => c.value !== null)
    const ok = (v) => v >= min && v <= max && fixed.every((c) => OPS[c.op](v, c.value))
    if (current !== undefined && ok(current)) return current
    const cands = [0, 1]
    for (const c of fixed) cands.push(c.value, c.value + 1, c.value - 1)
    const from = current ?? 0
    return cands.filter(ok).sort((a, b) => Math.abs(a - from) - Math.abs(b - from))[0] ?? null
}

/** maps.txt: map number (cur_map_index) → map name. */
function mapNumbers() {
    const text = readFileSync(join(data, 'data', 'data', 'maps.txt'), 'latin1')
    const out = {}
    let n = null
    for (const line of text.split(/\r?\n/)) {
        const h = /^\s*\[Map\s+(\d+)\]/i.exec(line)
        if (h) n = Number(h[1])
        const m = /^\s*map_name\s*=\s*([^;\s]+)/i.exec(line)
        if (m && n !== null) out[n] = m[1].toLowerCase()
    }
    return out
}
const MAP_NUMBERS = mapNumbers()

/** The setup a way needs; `unsure` lists the conditions it cannot set. */
function setupFor(way, names) {
    const by = (kind, key) => {
        const m = new Map()
        for (const r of way.requirements.filter((r) => r.kind === kind)) {
            const k = r[key]
            if (k === null || k === undefined) continue
            if (!m.has(k)) m.set(k, [])
            m.get(k).push(r)
        }
        return m
    }
    const unsure = []
    const conflicts = []
    const gvars = {}
    for (const [num, cs] of by('gvar', 'num')) {
        const v = solve(cs)
        if (v === null) conflicts.push(`${cs[0].name}`)
        else gvars[num] = v
        cs.filter((c) => c.value === null).forEach((c) => unsure.push(`${c.name} ${c.op} ${c.expr}`))
    }
    const lvars = {}
    for (const [num, cs] of by('lvar', 'num')) {
        const v = solve(cs)
        if (v === null) conflicts.push(`${cs[0].name}`)
        else lvars[num] = v
        cs.filter((c) => c.value === null).forEach((c) => unsure.push(`${c.name} ${c.op} ${c.expr}`))
    }
    const mvars = {}
    for (const [num, cs] of by('mvar', 'num')) {
        const v = solve(cs)
        if (v === null) conflicts.push(`${cs[0].name}`)
        else mvars[num] = v
        cs.filter((c) => c.value === null).forEach((c) => unsure.push(`${c.name} ${c.op} ${c.expr}`))
    }
    // SPECIAL 1..10 (CE stat.cc PRIMARY_STAT_MIN / MAX)
    const stats = {}
    for (const [num, cs] of by('stat', 'stat')) {
        const name = names.stats[num]
        const v = solve(cs, names.current.stats[name], 1, 10)
        if (!name || v === null) conflicts.push(cs[0].name)
        else stats[name] = v
    }
    const iqs = way.requirements.filter((r) => r.kind === 'iq')
    if (iqs.length) {
        const v = solve(iqs, names.current.stats.INT, 1, 10)
        if (v === null) conflicts.push('IQ')
        else stats.INT = v
    }
    // skills 0..300 (CE skill.cc SKILL_MAX_VALUE)
    const skills = {}
    for (const [num, cs] of by('skill', 'skill')) {
        const name = names.skills[num]
        const v = solve(cs, names.current.skills[name], 0, 300)
        if (!name || v === null) conflicts.push(cs[0].name)
        else skills[name] = v
    }
    const capsReq = way.requirements.filter((r) => r.kind === 'caps')
    let caps
    if (capsReq.length) {
        caps = solve(capsReq, undefined, 0, 1e6)
        if (caps === null) conflicts.push('caps')
        else if (caps > 0) caps = Math.max(caps, 1000) // enough for what the way buys too
    }
    const mapReq = way.requirements.filter((r) => r.kind === 'map')
    const useItem = solve(
        way.requirements.filter((r) => r.kind === 'useitem'),
        undefined,
        1,
        Infinity,
    )
    const useSkills = way.requirements.filter((r) => r.kind === 'useskill')
    const items = {}
    for (const r of way.requirements.filter((r) => r.kind === 'item')) {
        if (r.pid === null) unsure.push(`item ${r.name}`)
        else if (r.pid in items && items[r.pid] !== r.has) conflicts.push(r.name)
        else items[r.pid] = r.has
    }
    const rolls = []
    for (const r of way.requirements.filter((r) => r.kind === 'roll')) {
        const which = r.type === 'skill' ? names.skills[r.which] : names.stats[r.which]
        if (!which) {
            unsure.push(`roll ${r.name}`)
            continue
        }
        const prior = rolls.find((x) => x.type === r.type && x.which === which)
        if (prior && prior.success !== r.success) conflicts.push(`${r.name} roll`)
        else if (!prior) rolls.push({ type: r.type, which, success: r.success, mod: r.mod })
    }
    for (const r of way.requirements.filter((r) => r.kind === 'other')) unsure.push(r.text)
    // the skill a use_skill_on_p_proc way needs: `action_being_used == SKILL_X`
    let skill
    if (useSkills.length) {
        const n = solve(useSkills, undefined, 0, 17)
        if (n === null) conflicts.push('skill used')
        else skill = names.skills[n]
    }
    if (useItem === null && way.requirements.some((r) => r.kind === 'useitem')) conflicts.push('item used')
    // the maps the way can happen on (cur_map_index tests)
    const maps = mapReq.length
        ? Object.entries(MAP_NUMBERS)
              .filter(([n]) => mapReq.every((r) => OPS[r.op](Number(n), r.value)))
              .map(([, name]) => name)
        : null
    return {
        gvars,
        lvars,
        mvars,
        stats,
        skills,
        items,
        caps,
        rolls,
        unsure,
        conflicts,
        skill,
        useItem: useItem ?? undefined,
        maps,
    }
}

/** "PE > 5, IQ >= 4, carries PID_FLINT, Speech roll −30 succeeds" */
function describe(way) {
    const parts = []
    for (const r of way.requirements) {
        if (r.kind === 'stat') parts.push(`${r.name.replace('STAT_', '').toUpperCase()} ${r.op} ${r.value}`)
        else if (r.kind === 'iq') parts.push(`IQ ${r.op} ${r.value}`)
        else if (r.kind === 'skill') parts.push(`${r.name.replace('SKILL_', '')} ${r.op} ${r.value}`)
        else if (r.kind === 'item') parts.push(`${r.has ? 'carries' : 'no'} ${r.name.replace('PID_', '')}`)
        else if (r.kind === 'roll')
            parts.push(
                `${r.name.replace(/^(SKILL|STAT)_/, '')} roll${r.mod ? ` ${r.mod > 0 ? '+' : ''}${r.mod}` : ''} ${r.success ? 'succeeds' : 'fails'}`,
            )
    }
    return [...new Set(parts)].join(', ') || '—'
}

// ─── Playing a way ────────────────────────────────────────────────────────────

async function playOnce(page, way, target, setup, force) {
    const spec = {
        uid: target.uid,
        gvars: setup.gvars,
        lvars: setup.lvars,
        stats: setup.stats,
        skills: setup.skills,
        items: setup.items,
        mvars: setup.mvars,
        caps: setup.caps,
        rolls: force ? setup.rolls : [],
    }
    const s = await page.evaluate((spec) => window.dh2check.questSetup(spec), spec)
    const trig = await page.evaluate(
        ([uid, entry, skill, item]) => window.dh2check.questTrigger(uid, entry, skill, item),
        [target.uid, way.entry, setup.skill, setup.useItem],
    )
    if (!trig.ok) return { ok: false, reason: `trigger ${way.entry}: ${trig.error}`, setupErrors: s.errors }
    let i = 0
    for (const step of way.steps) {
        i++
        if (step.kind !== 'option') continue
        let r = await page.evaluate(([l, m]) => window.dh2check.questChoose(l, m), [step.list, step.msg])
        // a gsay_message on the way waits for [Done] before the procedure goes on
        for (let d = 0; !r.ok && d < 5 && (await page.evaluate(() => window.dh2check.questDone())); d++) {
            r = await page.evaluate(([l, m]) => window.dh2check.questChoose(l, m), [step.list, step.msg])
        }
        if (!r.ok) {
            const rolls = await page.evaluate(() => window.dh2check.questRolls())
            return {
                ok: false,
                reason: `step ${i} (option ${step.msg} → ${step.to}): ${r.error}`,
                offered: r.offered.map((t) => t.slice(0, 50)),
                rolls,
                setupErrors: s.errors,
            }
        }
    }
    // the last node's gsay_message: [Done] lets the rest of its procedure run
    for (let d = 0; d < 5 && (await page.evaluate(() => window.dh2check.questDone())); d++);
    let value = await page.evaluate((g) => window.dh2check.questGvar(g), way.set.gvar)
    const want = way.set.value
    // a set after gsay_end (talk_p_proc's tail) runs once the dialogue closes
    if (want !== null && value !== want && (await page.evaluate(() => window.dh2check.questCloseDialogue()))) {
        value = await page.evaluate((g) => window.dh2check.questGvar(g), way.set.gvar)
    }
    const rolls = await page.evaluate(() => window.dh2check.questRolls())
    const ok = want === null ? true : value === want
    return {
        ok,
        reason: ok ? '' : `GVAR ${way.set.gvarName} is ${value}, the script sets ${way.set.valueExpr}`,
        value,
        rolls,
        how: trig.how,
        setupErrors: s.errors,
    }
}

async function checkWay(session, way, names) {
    const out = {
        script: way.script,
        entry: way.entry,
        proc: way.proc,
        sets: way.set.valueExpr,
        requires: describe(way),
    }
    const setup = setupFor(way, names)
    out.unsure = setup.unsure.length ? setup.unsure : undefined
    if (setup.conflicts.length) {
        return { ...out, status: 'skip', reason: `contradicting conditions: ${setup.conflicts.join(', ')}` }
    }
    // the maps the script's object is on; those the way's cur_map_index tests allow
    const places = way.places.filter((p) => p.kind !== 'map' && p.kind !== 'spatial')
    if (!places.length) {
        return { ...out, status: 'skip', reason: way.places.length ? 'map or spatial script' : 'script not on any map' }
    }
    const maps = [...new Set(places.map((p) => p.map))].filter((m) => !setup.maps || setup.maps.includes(m))
    if (!maps.length) {
        return { ...out, status: 'skip', reason: `the way needs map ${setup.maps?.join('/')}, the script is elsewhere` }
    }
    maps.sort((a, b) => (a === session.map ? -1 : b === session.map ? 1 : 0))
    const { page } = session
    let target = null
    const tried = []
    for (const map of maps) {
        // the map as loaded already: an earlier way may have killed or removed the object, so a
        // missing target gets one fresh load of the map
        for (let fresh = session.map !== map; ; fresh = true) {
            if (fresh) {
                const ok = await withTimeout(
                    page.evaluate((m) => window.dh2check.enterMap(m, 800), map),
                    120000,
                    `enterMap ${map}`,
                )
                if (!ok) {
                    tried.push(`${map}: could not enter`)
                    break
                }
                session.map = map
            }
            const targets = await page.evaluate((s) => window.dh2check.questFind(s), way.script)
            target = targets.find((t) => !t.dead) ?? null
            if (target || fresh) {
                if (!target) tried.push(`${map}: ${targets.length ? 'dead' : 'not there'}`)
                break
            }
        }
        if (target) break
    }
    if (!target) return { ...out, status: 'skip', reason: `no live ${way.script} (${tried.join(', ')})` }
    out.map = session.map

    await page.evaluate((uid) => window.dh2check.questKeep(uid), target.uid)
    try {
        const first = await withTimeout(playOnce(page, way, target, setup, true), 60000, 'play')
        Object.assign(out, { how: first.how, setupErrors: first.setupErrors?.length ? first.setupErrors : undefined })
        if (!first.ok) {
            if ((first.setupErrors ?? []).some((e) => e.startsWith('no object'))) {
                // the object went away between finding it and playing (a script removed it)
                return { ...out, status: 'skip', reason: `${way.script} left the map before the way ran` }
            }
            // with conditions the checker could not set, a way that stops is not a finding
            const status = setup.unsure.length ? 'blocked' : 'fail'
            return { ...out, status, reason: first.reason, offered: first.offered, rolls: first.rolls }
        }
        out.status = 'ok'
        // the rolls this way needs: is the chance the script asked for the one the dude got?
        const needed = first.rolls.filter((r) => r.forced)
        out.rolls = needed.map((r) => ({ type: r.type, which: r.which, chance: r.chance }))
        if (samples > 0 && needed.length > 0) {
            let p = 1
            for (const r of needed) {
                const f = setup.rolls.find((x) => x.type === r.type && x.which === r.which)
                const c = rollChance(r.type, r.chance)
                p *= f?.success === false ? 1 - c : c
            }
            // two tests: the dice (each needed roll's natural outcome against CE's chance for the
            // chance it was rolled at), and the way (every run whose rolls came out right must get
            // through; one that does not points at the script or the engine, not the dice)
            let k = 0
            let rollsRight = 0
            const dice = new Map() // "type which chance" → {n, k}
            const stuck = []
            let runs = 0
            const runSamples = async (count) => {
                for (let n = 0; n < count; n++) {
                    runs++
                    await page.evaluate(() => window.dh2check.questRestore())
                    const r = await withTimeout(playOnce(page, way, target, setup, false), 60000, 'sample')
                    if (r.ok) k++
                    let right = true
                    for (const need of setup.rolls) {
                        const got = (r.rolls ?? []).filter((x) => x.type === need.type && x.which === need.which)
                        for (const g of got) {
                            const key = `${g.type} ${g.which} ${g.chance}`
                            const d = dice.get(key) ?? { n: 0, k: 0 }
                            d.n++
                            if (g.success) d.k++
                            dice.set(key, d)
                        }
                        if (got.length === 0 || got.some((g) => g.success !== need.success)) right = false
                    }
                    if (right) {
                        rollsRight++
                        if (!r.ok && stuck.length < 3) stuck.push(r.reason)
                    }
                }
            }
            const diceRows = () =>
                [...dice].map(([key, d]) => {
                    const [type, which, chance] = key.split(' ')
                    const pc = rollChance(type, Number(chance))
                    return {
                        type,
                        which,
                        chance: Number(chance),
                        n: d.n,
                        k: d.k,
                        consistent: rollsConsistent(d.k, d.n, pc),
                    }
                })
            await runSamples(samples)
            let diceOut = diceRows()
            if (diceOut.some((d) => !d.consistent)) {
                // with dozens of roll tests at 99 %, one is off now and then by chance: roll 3× as
                // many more and judge them all together before calling it a finding
                await runSamples(samples * 3)
                diceOut = diceRows()
            }
            out.sample = {
                n: runs,
                k,
                expected: Number(p.toFixed(3)),
                rollsRight,
                dice: diceOut,
                consistent: diceOut.every((d) => d.consistent),
            }
            const badDice = diceOut.filter((d) => !d.consistent)
            if (badDice.length) {
                out.status = 'fail'
                out.reason = badDice
                    .map(
                        (d) =>
                            `${d.which} roll at ${d.chance}: ${d.k} of ${d.n} succeeded, CE gives ` +
                            `${Math.round(rollChance(d.type, d.chance) * 100)} %`,
                    )
                    .join('; ')
            } else if (rollsRight > k) {
                out.status = setup.unsure.length ? 'blocked' : 'fail'
                out.reason = `${rollsRight - k} of ${rollsRight} runs with the rolls right did not get through: ${stuck.join(' | ')}`
            }
        }
        return out
    } finally {
        await page.evaluate(() => window.dh2check.questRestore()).catch(() => {})
    }
}

// ─── Main ─────────────────────────────────────────────────────────────────────

const locArg = list(arg('--locations')) ?? ['Arroyo', 'Klamath']
const locations = locArg.includes('all') ? null : locArg
let quests = buildQuests(data, locations)
if (onlyQuests) quests = quests.filter((q) => onlyQuests.includes(q.gvar))

const server = await startServer(root, data, port)
const base = `http://localhost:${port}/`
const started = Date.now()
const report = []
let fails = 0
try {
    await waitForServer(base)
    // group by map, so each map loads once
    const firstMap = quests.flatMap((q) => q.ways.flatMap((w) => w.places.map((p) => p.map)))[0] ?? 'artemple'
    let session = await boot(base, firstMap, backend)
    session.map = firstMap
    const names = await session.page.evaluate(() => {
        const p = window.globalState.player
        const stats = {}
        const skills = {}
        for (let i = 0; i < 7; i++) stats[i] = window.dh2check.statName(i)
        const skillNames = window.dh2check.skillNames()
        skillNames.forEach((s, i) => (skills[i] = s))
        const cur = { stats: {}, skills: {} }
        for (const s of Object.values(stats)) cur.stats[s] = p.getStat(s)
        for (const s of skillNames) cur.skills[s] = p.getSkill(s)
        return { stats, skills, current: cur }
    })
    // quests on one GVAR (two Pip-Boy lines of a quest) share their ways: play them once
    const byGvar = new Map()
    let played = 0
    for (const q of quests) {
        if (byGvar.has(q.gvar)) {
            const results = byGvar.get(q.gvar)
            console.log(`
${q.locationName} — ${q.title} (GVAR ${q.gvar}): the same ways as above`)
            report.push({
                gvar: q.gvar,
                location: q.locationName,
                title: q.title,
                completedThreshold: q.completedThreshold,
                sameAs: q.gvar,
                results: [],
            })
            continue
        }
        const ways = [...q.ways].sort((a, b) => String(a.places[0]?.map).localeCompare(String(b.places[0]?.map)))
        const results = []
        for (const way of ways) {
            // a fresh browser now and then keeps memory down
            if (++played % BATCH === 0) {
                await close(session.browser)
                session = await boot(base, firstMap, backend)
                session.map = firstMap
            }
            let r
            try {
                r = await checkWay(session, { ...way, consts: way.consts }, names)
            } catch (e) {
                r = {
                    script: way.script,
                    entry: way.entry,
                    proc: way.proc,
                    status: 'error',
                    reason: String(e.message ?? e),
                }
                if (/Execution context was destroyed/.test(r.reason)) {
                    // a talk that starts a fight, or a procedure run out of its context (damage, timed event), can turn the town on
                    // the player; their death goes back to the main menu (mainMenuReturn.ts reloads)
                    r.status = 'skip'
                    r.reason = `the page went back to the main menu after ${way.entry} (player killed?)`
                }
                await close(session.browser)
                session = await boot(base, firstMap, backend)
                session.map = firstMap
            }
            if (session.errors.length) {
                r.pageErrors = session.errors.splice(0)
            }
            results.push(r)
            if (r.status === 'fail' || r.status === 'error') fails++
        }
        const count = (s) => results.filter((r) => r.status === s).length
        const head = `${q.locationName} — ${q.title} (GVAR ${q.gvar}, done at ${q.completedThreshold})`
        console.log(
            `\n${head}\n  ${results.length} ways: ${count('ok')} ok, ${count('fail')} fail, ` +
                `${count('blocked')} blocked, ${count('error')} error, ${count('skip')} skipped`,
        )
        for (const r of results) {
            if ((r.status === 'skip' || r.status === 'blocked') && !verbose) continue
            const sample = r.sample
                ? `  through ${r.sample.k}/${r.sample.n} (expected ${Math.round(r.sample.expected * 100)} %); dice ` +
                  r.sample.dice.map((d) => `${d.which}@${d.chance} ${d.k}/${d.n}`).join(', ')
                : ''
            console.log(
                `  ${r.status.toUpperCase().padEnd(7)} ${r.script}:${r.entry}→${r.proc} = ${r.sets}  [${r.requires}]${sample}`,
            )
            if (r.reason) console.log(`          ${r.reason}`)
            if (r.unsure && verbose && r.status !== 'ok')
                console.log(`          not set: ${r.unsure.join(' ; ').slice(0, 300)}`)
            if (r.offered && verbose) console.log(`        offered: ${r.offered.join(' | ')}`)
            if (r.setupErrors && verbose) console.log(`        setup: ${r.setupErrors.join('; ')}`)
            if (r.pageErrors) console.log(`        page errors: ${r.pageErrors.slice(0, 3).join(' | ')}`)
        }
        report.push({
            gvar: q.gvar,
            location: q.locationName,
            title: q.title,
            completedThreshold: q.completedThreshold,
            results,
        })
        byGvar.set(q.gvar, results)
    }
    await close(session.browser)
} finally {
    server.kill()
}
const secs = Math.round((Date.now() - started) / 1000)
const all = report.flatMap((q) => q.results)
const n = (s) => all.filter((r) => r.status === s).length
console.log(
    `\n── questcheck (${backend}, ${secs} s) ──\n  ${report.length} quests, ${all.length} ways: ${n('ok')} ok, ${n('fail')} fail, ` +
        `${n('blocked')} blocked (conditions the checker cannot set), ${n('error')} error, ${n('skip')} skipped`,
)
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(report, null, 1))
console.log(fails ? `questcheck: FAILED (${fails})` : 'questcheck: OK')
process.exit(fails ? 1 : 0)
