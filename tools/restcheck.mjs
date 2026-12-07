// npm run restcheck — Pip-Boy rests against fallout2-ce: healing, poison, radiation and withdrawal
// over hours and days. Seeded cases (the clock, SPECIAL, Chem Reliant / Fast Metabolism, Flower
// Child, hit points, poison, radiation and its daily flag, an addiction whose withdrawal is on its
// way, one of the 13 rest options) run through DH2's rest (src/rest.ts) in the page
// (src/restcheck.ts); the expected rest follows CE:
//   - pipboy.cc pipboyRest (the frames: gameTimeSetTime(nextEventTime + 1), queueProcessEvents,
//     then the frame's time; the end-of-rest queue check), _Check4Health / _AddHealth
//     (party_member.cc _partyMemberRestingHeal every 180 minutes), _ClacTime and the options
//     (pipboyHandleAlarmClock), resting until healed (two passes);
//   - queue.cc queueAddEvent / queueProcessEvents / _queue_clear_type, with the midnight event
//     (scripts.cc gameTimeEventProcess, gameTimeScheduleUpdateEvent) and the map update event
//     (mapUpdateEventProcess, every 600 ticks);
//   - critter.cc critterAdjustPoison / poisonEventProcess / critterAdjustHitPoints,
//     _critter_check_rads (statRoll END), radiationEventProcess / _process_rads / _clear_rad_damage;
//   - item.cc withdrawalEventProcess / performWithdrawalStart / performWithdrawalEnd /
//     _insert_withdrawal, perk.cc perkAddEffect / perkRemoveEffect (the perk table);
//   - stat.cc critterGetStat (the limits), critterUpdateDerivedStats (Healing Rate from END),
//     trait.cc traitGetStatModifier (Fast Metabolism).
//
//   node tools/restcheck.mjs [--cases N] [--seed S] [--data DIR] [--ce DIR] [--map NAME] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice, seeded } from './combatcheck.mjs'
import { readCePerks } from './perkcheck.mjs'
import { readCeItems } from './itemcheck.mjs'
import { randomBetween } from '../js/random.js'

const here = path.dirname(fileURLToPath(import.meta.url))

const TICKS_PER_HOUR = 36000
const TICKS_PER_DAY = 864000
const START_TICKS = 302400
const SPECIAL = ['STR', 'PER', 'END', 'CHA', 'INT', 'AGI', 'LUK']
const STAT_HEALING_RATE = 14
const STAT_POISON_RESISTANCE = 32
const STAT_MAX = { [STAT_HEALING_RATE]: 30, [STAT_POISON_RESISTANCE]: 95 } // stat.cc gStatDescriptions
// critter.cc
const RADIATION_ENDURANCE_MODIFIERS = [2, 0, -2, -4, -6, -8]
const RADIATION_EFFECT_STATS = [0, 1, 2, 3, 4, 5, 'hp', STAT_HEALING_RATE]
const RADIATION_EFFECT_PENALTIES = [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [-1, 0, 0, 0, 0, 0, 0, 0],
    [-1, 0, 0, 0, 0, -1, 0, -3],
    [-2, 0, -1, 0, 0, -2, -5, -5],
    [-4, -3, -3, -3, -1, -5, -15, -10],
    [-6, -5, -5, -5, -3, -6, -20, -10],
]
const REST_UNTIL_HEALED = 12

/** One CE dude, his event queue and the clock. */
export class CeRest {
    constructor(c, r, ce) {
        this.c = c
        this.ce = ce
        this.time = c.ticks
        this.queue = [] // queue.cc: sorted by time, equal times first in, first out
        this.hp = r.hp0
        this.maxHp = r.maxHp0
        this.poison = 0
        this.radiation = c.radiation
        this.radiated = c.radiated
        this.dead = false
        this.bonus = {}
        this.gvar = c.addiction ? 1 : 0
        this.restTime = 0
        this.chemReliant = c.traits.includes('Chem Reliant')
        this.fastMetabolism = c.traits.includes('Fast Metabolism')
        this.add(TICKS_PER_DAY * (Math.trunc(c.ticks / TICKS_PER_DAY) + 1) - this.time, 'midnight')
        this.add(c.mapUpdateIn, 'map update')
        if (c.poison > 0) this.adjustPoison(c.poison)
        if (c.addiction) this.add(600 * c.addiction.minutes, 'withdrawal', { start: 1, ...c.addiction })
    }

    // stat.cc critterGetStat for the stats a rest reads
    stat(s) {
        const b = (k) => this.bonus[k] ?? 0
        if (s < 7) return Math.min(10, Math.max(1, this.c.special[s] + b(s)))
        if (s === STAT_HEALING_RATE) {
            const base = Math.max(Math.trunc(this.stat(2) / 3), 1) // critterUpdateDerivedStats
            return Math.min(30, Math.max(0, base + b(s) + (this.fastMetabolism ? 2 : 0)))
        }
        if (s === STAT_POISON_RESISTANCE) {
            const base = 5 * this.stat(2)
            return Math.min(STAT_MAX[s], Math.max(0, base + b(s) - (this.fastMetabolism ? base : 0)))
        }
        throw new Error('stat ' + s)
    }

    add(delay, type, data = {}) {
        const node = { time: this.time + delay, type, data }
        let i = 0
        while (i < this.queue.length && !(node.time < this.queue[i].time)) i++
        this.queue.splice(i, 0, node)
    }
    nextEventTime() {
        return this.queue.length ? this.queue[0].time : 0
    }
    processEvents() {
        let stop = 0
        while (this.queue.length && this.time >= this.queue[0].time && !stop) {
            const node = this.queue.shift()
            stop = this.handle(node)
        }
        return stop !== 0
    }
    handle(node) {
        if (node.type === 'poison') return this.poisonEvent()
        if (node.type === 'radiation') return this.radiationEvent(node.data)
        if (node.type === 'withdrawal') return this.withdrawalEvent(node.data)
        if (node.type === 'midnight') return this.midnightEvent()
        this.add(600, 'map update') // mapUpdateEventProcess
        return 0
    }

    // critter.cc critterAdjustHitPoints
    adjustHp(amount) {
        this.hp += amount
        if (this.maxHp >= this.hp) {
            if (this.hp <= 0 && !this.dead) this.dead = true
        } else this.hp = this.maxHp
    }
    // critter.cc critterAdjustPoison
    adjustPoison(amount) {
        if (amount > 0) amount -= Math.trunc((amount * this.stat(STAT_POISON_RESISTANCE)) / 100)
        else if (this.poison <= 0) return
        const newPoison = this.poison + amount
        if (newPoison > 0) {
            this.poison = newPoison
            this.queue = this.queue.filter((n) => n.type !== 'poison') // _queue_clear_type
            this.add(10 * (505 - 5 * newPoison), 'poison')
        } else this.poison = 0
    }
    // critter.cc poisonEventProcess
    poisonEvent() {
        this.adjustPoison(-2)
        this.adjustHp(-1)
        return this.hp > 5 ? 0 : 1
    }
    // scripts.cc gameTimeEventProcess (no movie, no dialogue) + gameTimeScheduleUpdateEvent
    midnightEvent() {
        this.checkRads()
        this.queue = this.queue.filter((n) => n.type !== 'map update')
        const minutes = Math.trunc(this.time / 600)
        this.add(
            10 * (60 * (60 - (minutes % 60) - 1) + 3600 * (24 - (Math.trunc(minutes / 60) % 24) - 1) + 60),
            'midnight',
        )
        this.add(600, 'map update')
        return 0
    }
    // critter.cc _critter_check_rads
    checkRads() {
        if (!this.radiated) return
        let oldLevel = 0
        for (const n of this.queue) if (n.type === 'radiation') oldLevel = n.data.level // _get_rad_damage_level keeps them
        const r = this.radiation
        let level = r > 999 ? 5 : r > 599 ? 4 : r > 399 ? 3 : r > 199 ? 2 : r > 99 ? 1 : 0
        // stat.cc statRoll: d10 against END + the level's modifier
        if (!(randomBetween(1, 10) <= this.stat(2) + RADIATION_ENDURANCE_MODIFIERS[level])) level++
        if (level > oldLevel) this.add(TICKS_PER_HOUR * randomBetween(4, 18), 'radiation', { level, healing: 0 })
        this.radiated = false
    }
    // critter.cc radiationEventProcess
    radiationEvent(data) {
        if (!data.healing) {
            // _queue_clear_type(EVENT_TYPE_RADIATION, _clear_rad_damage)
            const old = this.queue.filter((n) => n.type === 'radiation')
            this.queue = this.queue.filter((n) => n.type !== 'radiation')
            for (const n of old) if (n.data.healing) this.processRads(n.data.level, true)
            this.add(TICKS_PER_DAY * 7, 'radiation', { level: data.level, healing: 1 })
        }
        this.processRads(data.level, data.healing)
        return 1
    }
    // critter.cc _process_rads
    processRads(level, healing) {
        if (level === 0) return
        const row = RADIATION_EFFECT_PENALTIES[level - 1]
        const modifier = healing ? -1 : 1
        RADIATION_EFFECT_STATS.forEach((s, k) => {
            if (s === 'hp')
                this.adjustHp(modifier * row[k]) // critterSetBonusStat(STAT_CURRENT_HIT_POINTS)
            else this.bonus[s] = (this.bonus[s] ?? 0) + modifier * row[k]
        })
        if (!healing && !this.dead) {
            for (let s = 0; s < 6; s++) {
                if (this.c.special[s] + (this.bonus[s] ?? 0) < 1) {
                    this.dead = true
                    break
                }
            }
        }
    }
    // perk.cc perkAddEffect / perkRemoveEffect
    perkEffect(perk, sign) {
        const d = this.ce.perks.table[perk]
        if (d.stat !== -1) this.bonus[d.stat] = (this.bonus[d.stat] ?? 0) + sign * d.statMod
        d.stats.forEach((v, s) => (this.bonus[s] = (this.bonus[s] ?? 0) + sign * v))
    }
    // item.cc withdrawalEventProcess
    withdrawalEvent(data) {
        if (data.start) {
            this.perkEffect(data.perk, 1) // performWithdrawalStart
            let duration = 10080
            if (this.chemReliant) duration = Math.trunc(duration / 2)
            if (this.c.flowerChild) duration = Math.trunc(duration / 2)
            this.add(600 * duration, 'withdrawal', { ...data, start: 0 })
        } else {
            if (data.perk === this.ce.perks.id.PERK_JET_ADDICTION) return 0
            this.perkEffect(data.perk, -1) // performWithdrawalEnd
            this.gvar = 0 // dudeClearAddiction
        }
        return 1
    }

    // pipboy.cc _Check4Health / _AddHealth
    check4Health(minutes) {
        this.restTime += minutes
        if (this.restTime < 180) return false
        this.restTime = 0
        return true
    }
    addHealth() {
        this.adjustHp(this.stat(STAT_HEALING_RATE)) // _partyMemberRestingHeal(3): the dude alone
    }

    // pipboy.cc pipboyRest
    rest(hours, minutes, duration) {
        if (++this.calls > 2000) throw new Error('rest does not end')
        let rc = false
        if (duration === 0) {
            const hoursInMinutes = hours * 60
            const v1 = hoursInMinutes + minutes
            const v2 = v1 * (1.0 / 1440.0) * 3.5 + 0.25
            const v3 = (minutes / v1) * v2
            if (minutes !== 0) {
                const gameTime = this.time
                const v4 = v3 * 20.0
                for (let v5 = 0; v5 < Math.trunc(v4); v5++) {
                    if (rc) break
                    const v6 = Math.trunc((v5 / v4) * (minutes * 600.0) + gameTime)
                    const nextEventTime = this.nextEventTime()
                    if (v6 >= nextEventTime) {
                        this.time = nextEventTime + 1
                        if (this.processEvents()) {
                            rc = true
                            break
                        }
                    }
                    if (!rc) this.time = v6
                }
                if (!rc) {
                    this.time = gameTime + 600 * minutes
                    if (this.check4Health(minutes)) this.addHealth()
                }
            }
            if (hours !== 0 && !rc) {
                const gameTime = this.time
                const v7 = (v2 - v3) * 20.0
                for (let hour = 0; hour < Math.trunc(v7); hour++) {
                    if (rc) break
                    const v8 = Math.trunc((hour / v7) * (hours * TICKS_PER_HOUR) + gameTime)
                    const nextEventTime = this.nextEventTime()
                    if (!rc && v8 >= nextEventTime) {
                        this.time = nextEventTime + 1
                        if (this.processEvents()) {
                            rc = true
                            break
                        }
                    }
                    if (!rc) {
                        this.time = v8
                        if (this.check4Health(Math.trunc(hoursInMinutes / v7))) this.addHealth()
                    }
                }
                if (!rc) this.time = gameTime + TICKS_PER_HOUR * hours
            }
        } else if (duration === REST_UNTIL_HEALED) {
            if (this.hp === this.maxHp) return false // no one needs healing
            let hoursToHeal = Math.trunc(((this.maxHp - this.hp) / this.stat(STAT_HEALING_RATE)) * 3.0)
            while (!rc && hoursToHeal !== 0) {
                if (hoursToHeal <= 24) {
                    rc = this.rest(hoursToHeal, 0, 0)
                    hoursToHeal = 0
                } else {
                    rc = this.rest(24, 0, 0)
                    hoursToHeal -= 24
                }
            }
            let hpToHeal = this.maxHp - this.hp
            while (!rc && hpToHeal !== 0) {
                hpToHeal = this.maxHp - this.hp
                rc = this.rest(3, 0, 0)
            }
        }
        if (this.time > this.nextEventTime()) {
            if (this.processEvents()) rc = true
        }
        return rc
    }

    // pipboy.cc _ClacTime
    clacTime(wakeUpHour) {
        const minutesTotal = Math.trunc(this.time / 600)
        let hours = Math.trunc(minutesTotal / 60) % 24
        let minutes = minutesTotal % 60
        if (hours !== wakeUpHour || minutes !== 0) {
            hours = wakeUpHour - hours
            if (hours < 0) {
                hours += 24
                if (minutes !== 0) {
                    hours -= 1
                    minutes = 60 - minutes
                }
            } else if (minutes !== 0) {
                hours -= 1
                minutes = 60 - minutes
                if (hours < 0) hours = 23
            }
        } else hours = 24
        return [hours, minutes]
    }

    // pipboy.cc pipboyHandleAlarmClock
    option(o) {
        this.calls = 0
        if (o === 0) return this.rest(0, 10, 0)
        if (o === 1) return this.rest(0, 30, 0)
        if (o <= 7) return this.rest(o - 1, 0, 0)
        if (o <= 11) return this.rest(...this.clacTime([8, 12, 18, 0][o - 8]), 0)
        return this.rest(0, 0, o)
    }

    events() {
        return this.queue
            .filter((n) => n.type === 'poison' || n.type === 'radiation' || n.type === 'withdrawal')
            .map((n) =>
                n.type === 'poison'
                    ? ['poison', n.time, 0, 0]
                    : n.type === 'radiation'
                      ? ['radiation', n.time, n.data.level, n.data.healing]
                      : [n.data.start ? 'withdrawal start' : 'withdrawal end', n.time, n.data.pid, n.data.perk],
            )
    }
}

/** CE's rest for a case, given the page's hit points and Max HP before it. */
export function expect(c, r, ce) {
    const s = new CeRest(c, r, ce)
    // resting until healed with a Healing Rate of 0: CE divides by zero
    if (c.option === REST_UNTIL_HEALED && s.hp !== s.maxHp && s.stat(STAT_HEALING_RATE) <= 0)
        return { skip: 'healing rate 0' }
    seeded(c.seed)
    const rc = s.option(c.option)
    return {
        rc,
        ticks: s.time,
        hp: s.hp,
        poison: s.poison,
        radiation: s.radiation,
        radiated: s.radiated,
        dead: s.dead,
        stats: Object.fromEntries([
            ...SPECIAL.map((n, k) => [n, s.stat(k)]),
            ['Healing Rate', s.stat(STAT_HEALING_RATE)],
        ]),
        gvar: s.gvar,
        events: s.events(),
        mapUpdate: s.queue.find((n) => n.type === 'map update')?.time,
        midnight: s.queue.find((n) => n.type === 'midnight')?.time,
    }
}

export function makeCases(drugs, n, seed) {
    const d = dice(seed)
    const cases = []
    for (let i = 0; i < n; i++) {
        const rads = d.pick([
            0,
            0,
            d.int(1, 99),
            d.int(100, 199),
            d.int(200, 399),
            d.int(400, 599),
            d.int(600, 999),
            d.int(1000, 1500),
        ])
        // no death by radiation sickness (the page would play the death scene): strong enough
        // for a fatal level's penalties
        const strong = rads >= 400
        const special = SPECIAL.map(() => d.int(strong ? 7 : 1, 10))
        const traits = []
        if (d.chance(0.25)) traits.push('Chem Reliant')
        if (d.chance(0.25)) traits.push('Fast Metabolism')
        const drug = d.chance(0.4) ? d.pick(drugs) : null
        cases.push({
            seed: seed * 100000 + i,
            ticks: START_TICKS + d.int(0, 60 * TICKS_PER_DAY), // before the first ARTIMER movie (day 90)
            mapUpdateIn: d.int(1, 600),
            special,
            traits,
            flowerChild: d.chance(0.25),
            hpFrac: strong ? 0.7 + (0.3 * d.int(0, 100)) / 100 : d.int(0, 100) / 100,
            poison: d.pick([0, 0, d.int(1, 20), d.int(20, 60), d.int(60, 100)]),
            radiation: rads,
            radiated: rads > 0 && d.chance(0.7),
            addiction: drug ? { ...drug, minutes: d.pick([d.int(1, 600), d.int(600, 4320), drug.onset]) } : null,
            option: d.int(0, 12),
        })
    }
    return cases
}

const eventKey = (e) => e.join(' ')

export function compare(c, r, ce) {
    if (r.error) return [{ key: 'error', text: r.error.split('\n').slice(0, 2).join(' | ') }]
    const e = expect(c, r, ce)
    if (e.skip) return []
    const out = []
    const who =
        `(option ${c.option} at ${c.ticks}, HP ${r.hp0}/${r.maxHp0}, poison ${c.poison}, rads ${c.radiation}` +
        `${c.radiated ? ' new' : ''}${c.addiction ? `, withdrawal of ${c.addiction.pid} in ${c.addiction.minutes} min` : ''}` +
        `${c.traits.length ? ', ' + c.traits.join(' + ') : ''}${c.flowerChild ? ', Flower Child' : ''})`
    for (const k of ['rc', 'ticks', 'hp', 'poison', 'radiation', 'radiated', 'dead', 'gvar', 'mapUpdate', 'midnight']) {
        if (r[k] !== e[k]) out.push({ key: k, text: `${k}: DH2 ${r[k]}, CE ${e[k]} ${who}` })
    }
    for (const [k, v] of Object.entries(e.stats)) {
        if (r.stats[k] !== v) out.push({ key: `stat ${k}`, text: `${k}: DH2 ${r.stats[k]}, CE ${v} ${who}` })
    }
    const want = e.events.map(eventKey).sort().join(', ')
    const got = r.events.map(eventKey).sort().join(', ')
    if (want !== got) out.push({ key: 'events', text: `events: DH2 [${got}], CE [${want}] ${who}` })
    return out
}

async function play(cases, map) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.RESTCHECK_PORT || 8146)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, map, 'lua')
        const results = []
        for (let i = 0; i < cases.length; i += 50) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.restTry(cs), cases.slice(i, i + 50)),
                180000,
                'restTry',
            )
            for (const x of r) results.push({ ...x, case: x.case + i })
        }
        return { results, pageErrors: session.errors }
    } finally {
        if (session) await close(session.browser)
        server.kill()
    }
}

/** The CE tables: the perk table (withdrawal effects), the addictive drugs (pid, GVAR) with their
 *  withdrawal perk and onset from proto/pro.json. */
export function readCeRest(ceDir, data) {
    const read = (f) => fs.readFileSync(f, 'utf8')
    const perks = readCePerks(read(path.join(ceDir, 'perk.cc')), read(path.join(ceDir, 'perk_defs.h')))
    const items = readCeItems({
        protoTypes: read(path.join(ceDir, 'proto_types.h')),
        itemCc: read(path.join(ceDir, 'item.cc')),
        skillDefs: read(path.join(ceDir, 'skill_defs.h')),
        vault13: read(path.join(data, 'data', 'data', 'vault13.gam')),
    })
    const pro = JSON.parse(read(path.join(data, 'proto', 'pro.json')))
    const protos = new Map(
        Object.values(pro.items)
            .filter((p) => p?.extra)
            .map((p) => [p.pid, p]),
    )
    const drugs = items.drugs
        .map((dr) => ({ dr, x: protos.get(dr.pid)?.extra }))
        .filter(({ x }) => x && x.addictionEffect > 0)
        .map(({ dr, x }) => ({ pid: dr.pid, gvar: dr.gvar, perk: x.addictionEffect, onset: x.addictionOnset }))
    return { perks, drugs }
}

async function main() {
    const args = process.argv.slice(2)
    const opt = (name, def) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : def
    }
    const n = Number(opt('--cases', 1000))
    const seed = Number(opt('--seed', 1))
    const data = opt('--data', dataDir(path.join(here, '..'), undefined))
    const ceDir = opt('--ce', path.join(data, 'raw', 'fallout2-ce', 'src'))
    const ce = readCeRest(ceDir, data)
    const cases = makeCases(ce.drugs, n, seed)
    const t0 = Date.now()
    const { results, pageErrors } = await play(cases, opt('--map', 'artemple'))
    const groups = new Map()
    let count = 0
    let skipped = 0
    for (const r of results) {
        if (!r.error && expect(cases[r.case], r, ce).skip) skipped++
        for (const f of compare(cases[r.case], r, ce)) {
            count++
            if (!groups.has(f.key)) groups.set(f.key, [])
            groups.get(f.key).push(f)
        }
    }
    const keys = [...groups.keys()].sort()
    if (args.includes('--json'))
        console.log(
            JSON.stringify(
                keys.map((k) => groups.get(k)),
                null,
                1,
            ),
        )
    else {
        for (const k of keys) {
            const g = groups.get(k)
            console.log(`${k}: ${g.length}× — ${g[0].text}`)
            if (args.includes('--verbose')) for (const f of g.slice(1, 3)) console.log(`    ${f.text}`)
        }
    }
    if (pageErrors.length) console.log(`page errors: ${pageErrors.slice(0, 5).join(' | ')}`)
    console.log(
        `restcheck: ${results.filter((r) => !r.error).length}/${n} rests (seed ${seed}, ${skipped} skipped) in ` +
            `${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
    )
    if (keys.length) process.exitCode = 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => {
        console.error(e)
        process.exit(2)
    })
}
