// npm run drugcheck — drugs, addiction and withdrawal against fallout2-ce. Seeded cases through
// dh2check.drugTry (src/drugcheck.ts): the player or another critter, a drug of the protos, doses of
// it still queued, the player addicted or not, a withdrawal (of it or of another drug) pending or
// running, Chem Reliant / Chem Resistant / Flower Child, then one action. The RNG is seeded on both
// sides (random.cc randomSeedExact and one draw, as tools/combatcheck.mjs seeded()). The expected
// outcome follows CE item.cc:
//   - _item_d_take_drug: dead or robotic — nothing; the Jet antidote while addicted to Jet —
//     performWithdrawalEnd(PERK_JET_ADDICTION), dudeClearAddiction, nothing more (the withdrawal
//     events stay queued); _queue_clear_type(EVENT_TYPE_WITHDRAWAL, _item_wd_clear_all) — the first
//     withdrawal of the same addiction GVAR ends (performWithdrawalEnd if running) and starts over
//     after the drug's onset; _drug_effect_allowed (gDrugDescriptions' dose limit against the queued
//     doses) — _perform_drug_effect and two _insert_drug_effect, else "That didn't seem to do that
//     much." (50) for the dude; unless dudeIsAddicted(pid): the addiction roll randomBetween(1, 100)
//     against the rate (dude: Chem Reliant × 2, Chem Resistant / 2, Flower Child / 2) —
//     _insert_withdrawal(1, onset, effect) and dudeSetAddiction for the dude;
//   - _perform_drug_effect: stat0 -2 — a random amount (randomBetween(amount0, amount1)) for stat1;
//     the bonus layer (critterSetBonusStat; HP through critterAdjustHitPoints: capped at the maximum,
//     killed at 0 or less); an NPC brought to 0 HP "succumbs" (600); the dude "gained" / "lost" (1 / 2,
//     stat.msg names) when critterGetStat changed, else "Nothing happens." (10) when immediate;
//   - _insert_drug_effect: nothing when all three amounts are 0; 600 × duration ticks, halved for a
//     Chem Resistant dude;
//   - withdrawalEventProcess / performWithdrawalStart / performWithdrawalEnd: perkAddEffect /
//     perkRemoveEffect (perk.cc gPerkDescriptions, read from the CE source: the stat and its modifier,
//     the primary stats for maxRank -1), the perk description (perk.msg 1101 + perk) and "You feel
//     better." (3) for the dude; a week (10080 min), halved by Chem Reliant and Flower Child for the
//     dude; Jet's withdrawal never ends; the end clears the dude's addiction (dudeIsAddicted(-1)
//     looks at the first GVAR only);
//   - queue.cc _queue_leaving_map: off the party, doses wear off (_item_d_clear) and withdrawals end
//     (_item_wd_clear).
// Poison and radiation drugs only appear in withdrawal and leave cases (their levels: radcheck).
//
//   npm run drugcheck -- [--cases 800] [--seed 1] [--port 8190] [--json] [--verbose]
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { randomSeedExact, randomBetween } from '../js/random.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')

// item.cc gDrugDescriptions: { pid, gvar, max doses }
export const DRUGS = [
    [106, 21, 0],
    [87, 22, 4],
    [53, 23, 4],
    [110, 24, 4],
    [48, 25, 0],
    [124, 26, 0],
    [125, 26, 0],
    [259, 296, 4],
    [304, 295, 0],
]
const gvarOf = (pid) => DRUGS.find((d) => d[0] === pid)?.[1] ?? -1
const PERK_JET_ADDICTION = 70
const HP = 35

// stat.cc gStatDescriptions min / max (the stats a drug or a withdrawal perk touches)
const RANGE = { 8: [1, 99], 24: [0, 90], 31: [0, 95] }
const range = (s) => (s < 7 ? [1, 10] : (RANGE[s] ?? [-1e9, 1e9]))

let perkTable = null
/** perk.cc gPerkDescriptions rows: [frmId, maxRank, minLevel, stat, statModifier, ..., 7 primary stats] */
export function cePerks(src) {
    if (perkTable) {
        return perkTable
    }
    const text = src ?? readFileSync(path.join(root, 'raw/fallout2-ce/src/perk.cc'), 'utf8')
    const body = text.slice(text.indexOf('gPerkDescriptions[PERK_COUNT]'))
    const rows = [...body.slice(0, body.indexOf('};')).matchAll(/\{ nullptr, nullptr, ([^}]*)\}/g)]
    perkTable = rows.map((m) => {
        const n = m[1].split(',').map((x) => Number(x.trim()))
        return { maxRank: n[1], stat: n[3], mod: n[4], stats: n.slice(10, 17) }
    })
    return perkTable
}

export function ceDrug(c, r) {
    const msg = (k) => r.msgs?.[k] ?? ''
    const dude = c.user === 'dude'
    const perks = cePerks()
    const s = {
        log: [],
        bonus: {},
        hp: r.hpBefore,
        dead: false,
        events: [],
        gvars: {},
        addicted: c.addicted && gvarOf(c.pid) !== -1,
    }
    for (const [, g] of DRUGS) {
        s.gvars[g] = 0
    }
    if (s.addicted) {
        s.gvars[gvarOf(c.pid)] = 1
    }
    if (c.jet) {
        s.gvars[296] = 1
        s.addicted = true
    }
    // the raw values (critterGetStat before its limits), shown clamped
    const values = { ...r.raw }
    const proto = r.proto
    const addBonus = (stat, d) => {
        if (values[stat] !== undefined) {
            values[stat] += d
        }
        if (d !== 0 && stat < HP) {
            s.bonus[stat] = (s.bonus[stat] ?? 0) + d
            if (s.bonus[stat] === 0) {
                delete s.bonus[stat]
            }
        }
    }
    const adjustHp = (d) => {
        // critter.cc critterAdjustHitPoints
        s.hp += d
        if (s.hp > r.maxHp) {
            s.hp = r.maxHp
        } else if (s.hp <= 0) {
            s.dead = true
        }
    }
    const perkAdd = (perk, sign) => {
        const p = perks[perk]
        if (!p) {
            return
        }
        if (p.stat !== -1) {
            addBonus(p.stat, sign * p.mod)
        }
        if (p.maxRank === -1) {
            p.stats.forEach((v, i) => addBonus(i, sign * v))
        }
    }
    for (let k = 0; k < c.doses; k++) {
        s.events.push({ kind: 'dose', pid: c.pid, ticks: 3000 + 100 * k, mods: proto.d1.mods })
    }
    if (c.wd === 'pending') {
        s.events.push({ kind: 'wdStart', pid: c.wdPid, perk: r.wdPerk, ticks: 9000 })
    } else if (c.wd === 'active') {
        s.events.push({ kind: 'wdEnd', pid: c.wdPid, perk: r.wdPerk, ticks: 600 * wdWeek() })
    }
    function wdWeek() {
        let d = 10080
        if (dude) {
            if (c.reliant) {
                d = Math.trunc(d / 2)
            }
            if (c.flower) {
                d = Math.trunc(d / 2)
            }
        }
        return d
    }
    const isAddicted = (pid) => {
        for (const [p, g] of DRUGS) {
            if (pid === -1 || pid === p) {
                return s.gvars[g] !== 0
            }
        }
        return false
    }
    const clearAddiction = (pid) => {
        if (gvarOf(pid) !== -1) {
            s.gvars[gvarOf(pid)] = 0
        }
        if (!isAddicted(-1)) {
            s.addicted = false
        }
    }
    const take = (e) => s.events.splice(s.events.indexOf(e), 1)
    const firstOf = (kind) => s.events.filter((e) => e.kind === kind).sort((a, b) => a.ticks - b.ticks)[0] ?? null
    const wdEnd = (perk) => {
        perkAdd(perk, -1)
        if (dude) {
            s.log.push(msg('item3'))
        }
    }
    const wdStart = (perk, pid) => {
        perkAdd(perk, 1)
        if (dude && msg(`perk${perk}`)) {
            s.log.push(msg(`perk${perk}`))
        }
        s.events.push({ kind: 'wdEnd', pid, perk, ticks: 600 * wdWeek() })
    }
    const effect = (stats, mods, immediate) => {
        let changed = false
        let start = 0
        let firstMin = false
        if (stats[0] === -2) {
            start = 1
            firstMin = true
        }
        for (let i = start; i < 3; i++) {
            const stat = stats[i]
            if (stat === -1) {
                continue
            }
            const before = stat === HP ? s.hp : (values[stat] ?? 0)
            let d
            if (firstMin) {
                d = randomBetween(mods[i - 1], mods[i])
                firstMin = false
            } else {
                d = mods[i]
            }
            let after
            if (stat === HP) {
                if (s.hp + d <= 0 && !dude && !s.dead) {
                    s.log.push(msg('item600').replace('%s', r.name ?? ''))
                    s.dead = true
                }
                adjustHp(d)
                after = s.hp
            } else {
                // (poison and radiation levels are not followed)
                addBonus(stat, d)
                const [lo, hi] = range(stat)
                after = Math.max(lo, Math.min(hi, values[stat]))
                const shown = Math.max(lo, Math.min(hi, before))
                if (dude && after !== shown) {
                    const fmt = msg(after < shown ? 'item2' : 'item1')
                    s.log.push(fmt.replace('%d', String(Math.abs(after - shown))).replace('%s', msg(`stat${stat}`)))
                    changed = true
                }
                continue
            }
            if (dude && after !== before) {
                const fmt = msg(after < before ? 'item2' : 'item1')
                s.log.push(fmt.replace('%d', String(Math.abs(after - before))).replace('%s', msg(`stat${stat}`)))
                changed = true
            }
        }
        if (s.hp > 0 && dude && !changed && immediate) {
            s.log.push(msg('item10'))
        }
    }
    const insertDose = (d) => {
        if (d.mods.every((m) => m === 0)) {
            return
        }
        let delay = 600 * d.duration
        if (dude && c.resistant) {
            delay = Math.trunc(delay / 2)
        }
        s.events.push({ kind: 'dose', pid: c.pid, ticks: delay, mods: d.mods })
    }

    switch (c.action) {
        case 'take': {
            if (c.pid === 260 && isAddicted(259)) {
                wdEnd(PERK_JET_ADDICTION)
                if (dude) {
                    clearAddiction(259)
                }
                break
            }
            // _item_wd_clear_all: the first withdrawal (queue order: time) of the same GVAR
            const wds = s.events
                .filter((e) => e.kind !== 'dose' && gvarOf(e.pid) === gvarOf(c.pid))
                .sort((a, b) => a.ticks - b.ticks)
            if (wds.length) {
                const e = wds[0]
                if (e.kind === 'wdEnd') {
                    wdEnd(e.perk)
                }
                take(e)
                s.events.push({ kind: 'wdStart', pid: e.pid, perk: e.perk, ticks: 600 * proto.onset })
            }
            const limit = DRUGS.find((d) => d[0] === c.pid)?.[2] ?? 0
            const queued = s.events.filter((e) => e.kind === 'dose' && e.pid === c.pid).length
            if (limit === 0 || queued < limit) {
                effect(proto.stats, proto.amount, true)
                insertDose(proto.d1)
                insertDose(proto.d2)
            } else if (dude) {
                s.log.push(msg('item50'))
            }
            if (!isAddicted(c.pid)) {
                let chance = proto.rate
                if (dude) {
                    if (c.reliant) {
                        chance *= 2
                    }
                    if (c.resistant) {
                        chance = Math.trunc(chance / 2)
                    }
                    if (c.flower) {
                        chance = Math.trunc(chance / 2)
                    }
                }
                if (randomBetween(1, 100) <= chance) {
                    s.events.push({ kind: 'wdStart', pid: c.pid, perk: proto.effect, ticks: 600 * proto.onset })
                    if (dude) {
                        if (gvarOf(c.pid) !== -1) {
                            s.gvars[gvarOf(c.pid)] = 1
                        }
                        s.addicted = true
                    }
                }
            }
            break
        }
        case 'dose': {
            const e = firstOf('dose')
            if (e) {
                take(e)
                effect(proto.stats, e.mods, false)
            }
            break
        }
        case 'wdStart': {
            const e = firstOf('wdStart')
            if (e) {
                take(e)
                wdStart(e.perk, e.pid)
            }
            break
        }
        case 'wdEnd': {
            const e = firstOf('wdEnd')
            if (e) {
                take(e)
                if (e.perk !== PERK_JET_ADDICTION) {
                    wdEnd(e.perk)
                    if (dude) {
                        clearAddiction(e.pid)
                    }
                }
            }
            break
        }
        case 'leave':
            // the dude is in the party: nothing; another critter: EVENT_TYPE_DRUG, then WITHDRAWAL
            if (!dude) {
                for (const e of s.events.filter((x) => x.kind === 'dose').sort((a, b) => a.ticks - b.ticks)) {
                    take(e)
                    effect(proto.stats, e.mods, false)
                }
                for (const e of s.events.filter((x) => x.kind !== 'dose').sort((a, b) => a.ticks - b.ticks)) {
                    take(e)
                    if (e.kind === 'wdEnd') {
                        wdEnd(e.perk)
                    }
                }
            }
            break
    }
    return s
}

const sortEvents = (es) =>
    (es ?? [])
        .map((e) => ({ kind: e.kind, pid: e.pid, ticks: e.ticks, perk: e.perk, mods: e.mods }))
        .sort((a, b) => (a.kind + a.pid + a.ticks).localeCompare(b.kind + b.pid + b.ticks))

export function describe(c) {
    return `${c.action} ${c.pid} by ${c.user}${c.doses ? `, ${c.doses} doses queued` : ''}${c.addicted ? ', addicted' : ''}${c.wd !== 'none' ? `, withdrawal ${c.wd} (${c.wdPid})` : ''}${c.reliant ? ', Chem Reliant' : ''}${c.resistant ? ', Chem Resistant' : ''}${c.flower ? ', Flower Child' : ''}${c.hp ? `, HP ${c.hp}` : ''}${c.jet ? ', addicted to Jet' : ''}, seed ${c.seed}`
}

export function compare(c, r) {
    const label = describe(c)
    if (r.error) {
        return [{ key: 'error', text: `${label}: ${r.error.split('\n')[0]}` }]
    }
    randomSeedExact(c.seed)
    randomBetween(0, 100)
    const e = ceDrug(c, r)
    const out = []
    const diff = (key, want, got) => {
        if (JSON.stringify(want) !== JSON.stringify(got)) {
            out.push({ key, text: `${label}: ${key} CE ${JSON.stringify(want)}, DH2 ${JSON.stringify(got)}` })
        }
    }
    const sortKeys = (o) => Object.fromEntries(Object.entries(o ?? {}).sort((a, b) => a[0] - b[0]))
    diff('log', e.log, r.log)
    diff('bonus', sortKeys(e.bonus), sortKeys(r.bonus))
    // (CE lets HP go below 0; DH2's HP stops at 0 — compared as dead / alive below)
    diff('hp', Math.max(0, e.hp), Math.max(0, r.hp))
    diff('dead', e.dead, r.dead)
    diff('events', sortEvents(e.events), sortEvents(r.events))
    diff('gvars', sortKeys(e.gvars), sortKeys(r.gvars))
    diff('addicted', e.addicted, r.addicted)
    return out
}

function rng(seed) {
    let s = seed >>> 0
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0
        return s / 2 ** 32
    }
}

// drugs whose stats the page can follow (no poison / radiation level): taken and dosed
const TAKEN = [40, 53, 87, 106, 109, 110, 124, 125, 144, 259, 260, 273, 311, 378, 424, 480]
// the addictions (withdrawal perks), RadAway's included
const ADDICTIVE = [48, 53, 87, 106, 110, 259]

export function makeCases(n, seed) {
    const rand = rng(seed)
    const pick = (a) => a[Math.floor(rand() * a.length)]
    const cases = []
    for (let i = 0; i < n; i++) {
        const action = pick(['take', 'take', 'take', 'take', 'dose', 'wdStart', 'wdEnd', 'leave'])
        const pid = action === 'take' || action === 'dose' ? pick(TAKEN) : pick([...TAKEN, 48, 48])
        const user = rand() < 0.25 ? 'npc' : 'dude'
        const wd = pick(['none', 'none', 'pending', 'active'])
        cases.push({
            pid,
            user,
            action,
            doses: rand() < 0.5 ? 0 : Math.floor(rand() * 6),
            addicted: rand() < 0.3,
            wd,
            wdPid: rand() < 0.6 && ADDICTIVE.includes(pid) ? pid : pick(ADDICTIVE),
            reliant: rand() < 0.25,
            resistant: rand() < 0.25,
            flower: rand() < 0.25,
            hp: user === 'npc' && rand() < 0.3 ? 1 + Math.floor(rand() * 4) : 0,
            seed: 1 + Math.floor(rand() * 1e6),
        })
        if (action === 'take' && rand() < 0.15) {
            // the Jet antidote while (maybe) addicted to Jet
            Object.assign(cases[i], { pid: 260, addicted: false, wdPid: 259 })
            if (rand() < 0.7) {
                cases[i].jet = true
            }
        }
    }
    return cases
}

async function main() {
    const args = process.argv.slice(2)
    const arg = (name, d) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : d
    }
    const n = Number(arg('--cases', 800))
    const seed = Number(arg('--seed', 1))
    const port = Number(arg('--port', 8190))
    const { dataDir, startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const data = dataDir(root, arg('--data', process.env.AUTOCHECK_DATA))
    const cases = makeCases(n, seed)
    const t0 = Date.now()
    const server = await startServer(root, data, port)
    let session = null
    const results = []
    let msgs = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        for (let i = 0; i < cases.length; i += 200) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.drugTry(cs), cases.slice(i, i + 200)),
                600000,
                'drugTry',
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
    console.log(
        `drugcheck: ${results.filter((r) => !r.error).length}/${n} cases (seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
