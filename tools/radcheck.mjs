// npm run radcheck — radiation and poison against fallout2-ce. Seeded cases through dh2check.radTry
// (src/radcheck.ts): a stand-in for the player with SPECIAL, earlier sickness (the bonus layer), HP,
// radiation and poison levels, the resistances, CRITTER_RADIATED, Geiger counters in its hands, queued
// radiation events and its poison event; then one action. The RNG is seeded on both sides
// (random.cc randomSeedExact and one draw). The expected outcome follows CE critter.cc:
//   - critterAdjustRadiation: a positive amount less Radiation Resistance %; still positive —
//     CRITTER_RADIATED and the Geiger counter's click (item2, else item1: the right hand wins; on:
//     1009 above 5, else 1008); 10 or more — 1007; the level never below 0;
//   - critterAdjustPoison: a positive amount less Poison Resistance %; lowering at 0 — nothing;
//     above 0 — the poison event again (_queue_clear_type, then 10 × (505 − 5 × poison) ticks) and
//     3000 / 3002 (a decrease); else poison 0 and 3003;
//   - poisonEventProcess: critterAdjustPoison(−2), critterAdjustHitPoints(−1) (killed at 0), 3001;
//   - _critter_check_rads: only when radiated; _old_rad_level — the last queued radiation event's
//     level in queue (time) order; the level by the radiation (> 99 / 199 / 399 / 599 / 999); a
//     failed statRoll (d10 against EN + gRadiationEnduranceModifiers) adds one; above the old level
//     a sickness event in 1 h × randomBetween(4, 18); the flag off;
//   - radiationEventProcess: a sickness — every queued radiation event goes (_clear_rad_damage:
//     the recoveries undone, in time order), a recovery in 7 days; then _process_rads: the message
//     (1000 + level − 1, or 3003 for a recovery), the penalties (gRadiationEffectPenalties[level −
//     1] on the bonus layer, HP through critterAdjustHitPoints), and for a sickness death when a
//     primary stat's base + bonus is below 1.
//
//   npm run radcheck -- [--cases 1000] [--seed 1] [--port 8191] [--json] [--verbose]
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomSeedExact, randomBetween } from '../js/random.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')

// critter.cc gRadiationEnduranceModifiers, gRadiationEffectPenalties (ST PE EN CH IN AG, HP, Healing Rate)
const EN_MODIFIERS = [2, 0, -2, -4, -6, -8]
const PENALTIES = [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [-1, 0, 0, 0, 0, 0, 0, 0],
    [-1, 0, 0, 0, 0, -1, 0, -3],
    [-2, 0, -1, 0, 0, -2, -5, -5],
    [-4, -3, -3, -3, -1, -5, -15, -10],
    [-6, -5, -5, -5, -3, -6, -20, -10],
]
const TICKS_PER_HOUR = 36000
const TICKS_PER_DAY = 864000

export function ceRad(c, r) {
    const msg = (n) => r.msgs?.[n] ?? ''
    const s = {
        log: [],
        rads: c.rads,
        poison: c.poison,
        radiated: c.radiated,
        radEvents: c.events.map((e) => ({ ...e })),
        poisonEvents: c.poison > 0 ? [10 * (505 - 5 * c.poison)] : [],
        bonus: [0, 0, 0, 0, 0, 0, 0],
        hp: c.hp,
        dead: false,
    }
    const byTime = (es) => es.slice().sort((a, b) => a.ticks - b.ticks)
    const adjustHp = (d) => {
        // critterAdjustHitPoints
        s.hp += d
        if (s.hp > r.maxHp) {
            s.hp = r.maxHp
        } else if (s.hp <= 0 && !s.dead) {
            s.dead = true
        }
    }
    const adjustPoison = (amount) => {
        if (amount > 0) {
            amount -= Math.trunc((amount * r.drPoisonStat) / 100)
        } else if (s.poison <= 0) {
            return
        }
        const p = s.poison + amount
        if (p > 0) {
            s.poison = p
            s.poisonEvents = [10 * (505 - 5 * p)]
            s.log.push(msg(amount < 0 ? 3002 : 3000))
        } else {
            s.poison = 0
            s.log.push(msg(3003))
        }
    }
    const processRads = (level, healing) => {
        if (level === 0) {
            return
        }
        const row = PENALTIES[level - 1]
        const m = healing ? -1 : 1
        s.log.push(msg(healing ? 3003 : 1000 + level - 1))
        for (let k = 0; k < 8; k++) {
            const d = m * row[k]
            if (k === 6) {
                adjustHp(d)
            } else {
                s.bonus[k < 6 ? k : 6] += d
            }
        }
        if (!healing && !s.dead) {
            for (let k = 0; k < 6; k++) {
                if (c.special[k] + c.bonus[k] + s.bonus[k] < 1) {
                    s.dead = true
                    break
                }
            }
        }
    }
    switch (c.action) {
        case 'rad': {
            let amount = c.amount
            if (amount > 0) {
                amount -= Math.trunc((r.drRadStat * amount) / 100)
            }
            if (amount > 0) {
                s.radiated = true
                const g = c.right !== 'none' ? c.right : c.left
                if (g === 'on') {
                    s.log.push(msg(amount > 5 ? 1009 : 1008))
                }
            }
            if (amount >= 10) {
                s.log.push(msg(1007))
            }
            s.rads = Math.max(0, s.rads + amount)
            break
        }
        case 'poison':
            adjustPoison(c.amount)
            break
        case 'poisonTick':
            s.poisonEvents = []
            adjustPoison(-2)
            adjustHp(-1)
            s.log.push(msg(3001))
            break
        case 'check': {
            if (!c.radiated) {
                break
            }
            let old = 0
            for (const e of byTime(s.radEvents)) {
                old = e.level
            }
            const x = s.rads
            let level = x > 999 ? 5 : x > 599 ? 4 : x > 399 ? 3 : x > 199 ? 2 : x > 99 ? 1 : 0
            // stat.cc statRoll: randomBetween(1, 10) against critterGetStat(EN) + modifier
            if (randomBetween(1, 10) > r.endStat + EN_MODIFIERS[level]) {
                level++
            }
            if (level > old) {
                s.radEvents.push({ level, healing: false, ticks: TICKS_PER_HOUR * randomBetween(4, 18) })
            }
            s.radiated = false
            break
        }
        case 'radEvent': {
            const e = byTime(s.radEvents)[0]
            if (!e) {
                break
            }
            s.radEvents.splice(s.radEvents.indexOf(e), 1)
            if (!e.healing) {
                for (const o of byTime(s.radEvents)) {
                    if (o.healing) {
                        processRads(o.level, true)
                    }
                }
                s.radEvents = [{ level: e.level, healing: true, ticks: TICKS_PER_DAY * 7 }]
            }
            processRads(e.level, e.healing)
            break
        }
    }
    return s
}

export function describe(c) {
    const ev = c.events.map((e) => `${e.healing ? 'recovery' : 'sickness'} ${e.level} @${e.ticks}`).join(' / ')
    return `${c.action}${c.action === 'rad' || c.action === 'poison' ? ` ${c.amount}` : ''}: SPECIAL ${c.special.join('')}, bonus ${c.bonus.join(',')}, HP ${c.hp}, rads ${c.rads}, poison ${c.poison}, DR rad +${c.drRad}, DR poison +${c.drPoison}${c.radiated ? ', radiated' : ''}${c.left !== 'none' ? `, Geiger L ${c.left}` : ''}${c.right !== 'none' ? `, Geiger R ${c.right}` : ''}${ev ? `, events ${ev}` : ''}, seed ${c.seed}`
}

export function compare(c, r) {
    const label = describe(c)
    if (r.error) {
        return [{ key: 'error', text: `${label}: ${r.error.split('\n')[0]}` }]
    }
    randomSeedExact(c.seed)
    randomBetween(0, 100)
    const e = ceRad(c, r)
    const out = []
    const diff = (key, want, got) => {
        if (JSON.stringify(want) !== JSON.stringify(got)) {
            out.push({ key, text: `${label}: ${key} CE ${JSON.stringify(want)}, DH2 ${JSON.stringify(got)}` })
        }
    }
    const sortEv = (es) => (es ?? []).slice().sort((a, b) => a.ticks - b.ticks || a.level - b.level)
    diff('log', e.log, r.log)
    diff('rads', e.rads, r.rads)
    diff('poison', e.poison, r.poison)
    diff('radiated', e.radiated, r.radiated)
    diff('radEvents', sortEv(e.radEvents), sortEv(r.radEvents))
    diff('poisonEvents', e.poisonEvents, r.poisonEvents)
    diff('bonus', e.bonus, r.bonus)
    // (CE lets HP go below 0; DH2's critterKill sets 0 — compared as dead / alive)
    diff('hp', e.dead ? 'dead' : e.hp, r.dead ? 'dead' : r.hp)
    diff('dead', e.dead, r.dead)
    return out
}

function rng(seed) {
    let s = seed >>> 0
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0
        return s / 2 ** 32
    }
}

export function makeCases(n, seed) {
    const rand = rng(seed)
    const pick = (a) => a[Math.floor(rand() * a.length)]
    const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1))
    const cases = []
    for (let i = 0; i < n; i++) {
        const action = pick(['rad', 'rad', 'poison', 'poison', 'poisonTick', 'check', 'check', 'radEvent', 'radEvent'])
        const events = []
        const ne = rand() < 0.4 ? 0 : int(1, 3)
        const used = new Set()
        for (let k = 0; k < ne; k++) {
            let ticks
            do {
                ticks = int(1, 300) * 1000
            } while (used.has(ticks))
            used.add(ticks)
            events.push({ level: int(1, 6), healing: rand() < 0.4, ticks })
        }
        cases.push({
            action,
            amount: pick([-50, -10, -2, -1, 0, 1, 3, 5, 6, 9, 10, 11, 40, 150]),
            // low values too: a sickness may push a primary stat below 1
            special: Array.from({ length: 7 }, () => (rand() < 0.3 ? int(1, 3) : int(4, 10))),
            bonus: Array.from({ length: 7 }, () => (rand() < 0.6 ? 0 : -int(0, 4))),
            hp: rand() < 0.3 ? int(1, 6) : int(7, 75),
            rads: pick([0, 0, 50, 99, 100, 199, 200, 399, 400, 599, 600, 999, 1000, 1500]),
            poison: rand() < 0.4 ? 0 : pick([1, 2, 3, 10, 40, 100]),
            drRad: rand() < 0.5 ? 0 : int(1, 100),
            drPoison: rand() < 0.5 ? 0 : int(1, 100),
            radiated: rand() < 0.7,
            left: pick(['none', 'none', 'on', 'off']),
            right: pick(['none', 'none', 'on', 'off']),
            events,
            seed: 1 + Math.floor(rand() * 1e6),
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
    const n = Number(arg('--cases', 1000))
    const seed = Number(arg('--seed', 1))
    const port = Number(arg('--port', 8191))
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
        for (let i = 0; i < cases.length; i += 250) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.radTry(cs), cases.slice(i, i + 250)),
                600000,
                'radTry',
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
        `radcheck: ${results.filter((r) => !r.error).length}/${n} cases (seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
