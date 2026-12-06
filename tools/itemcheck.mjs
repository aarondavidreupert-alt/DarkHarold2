// Item checker (npm run itemcheck): drugs taken one to four times in a row, the skill books,
// flares and power cells on the car, used in the browser as the inventory does
// (dh2check.itemTry, src/itemcheck.ts) and compared with fallout2-ce:
//   item.cc _item_d_take_drug / _perform_drug_effect / _drug_effect_allowed /
//   _insert_drug_effect (stacking limit, Chem Reliant / Resistant, Flower Child),
//   critter.cc critterAdjustHitPoints / critterAdjustPoison / critterAdjustRadiation,
//   proto_instance.cc _obj_use_book / _obj_use_flare / _obj_use_power_on_car,
//   worldmap.cc wmCarFillGas.
// The drug, book and proto id tables are read from the CE source (raw/fallout2-ce/src), the
// addiction GVAR numbers from data/data/vault13.gam, the drug data from proto/pro.json.
//
// Usage: node tools/itemcheck.mjs [--cases N] [--seed S] [--map M] [--data DIR] [--ce DIR]
//        [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'
import { CE_SKILLS } from './perkcheck.mjs'
import { randomSeedExact, randomBetween } from '../js/random.js'

const here = path.dirname(fileURLToPath(import.meta.url))

/** The CE tables: proto ids, the drug descriptions (pid, GVAR, max doses) and the books. */
export function readCeItems(src) {
    const protoId = {}
    for (const m of src.protoTypes.matchAll(/\b(PROTO_ID_[A-Z0-9_]+)\s*=\s*(\d+)/g)) protoId[m[1]] = Number(m[2])
    const gvar = {}
    for (const m of src.vault13.matchAll(/^(GVAR_[A-Z0-9_]+)\s*:=[^/]*\/\/\s*\((\d+)\)/gm)) gvar[m[1]] = Number(m[2])
    const table = src.itemCc.slice(src.itemCc.indexOf('gDrugDescriptions[ADDICTION_COUNT] = {'))
    const drugs = [...table.slice(0, table.indexOf('};')).matchAll(/\{ (PROTO_ID_\w+), (GVAR_\w+), (\d+) \}/g)].map(
        (m) => ({ pid: protoId[m[1]], gvar: gvar[m[2]], maxDoses: Number(m[3]) }),
    )
    const skillBody = src.skillDefs.slice(src.skillDefs.indexOf('SKILL_SMALL_GUNS'))
    const skillIds = [...skillBody.matchAll(/^\s*(SKILL_[A-Z_]+)\s*,/gm)].map((m) => m[1])
    const books = [...src.itemCc.matchAll(/booksAdd\((PROTO_ID_\w+), (\d+), (SKILL_\w+)\);/g)].map((m) => ({
        pid: protoId[m[1]],
        messageId: Number(m[2]),
        skill: CE_SKILLS[skillIds.indexOf(m[3])],
    }))
    return { protoId, drugs, books }
}

/** CE's result of a drug case, given the page's starting values. */
export function expectDrug(c, r, pro, ce) {
    const ex = pro.extra
    const stats = [ex.stat0, ex.stat1, ex.stat2]
    const imm = [ex.amount0, ex.amount1, ex.amount2]
    const zero = { duration: 0, amount0: 0, amount1: 0, amount2: 0 }
    const delayed = [ex.firstDelayed ?? zero, ex.secondDelayed ?? zero]
    const desc = ce.drugs.find((d) => d.pid === c.pid)
    const t = (n) => (c.traits ?? []).includes(n)
    const bonus = {} // the bonus each stat gained
    const stat = (id) => (r.statsBefore[id] ?? 0) + (bonus[id] ?? 0)
    let hp = c.hp
    let poison = c.poison
    let rads = c.rads
    const events = [] // drug effect delays
    let withdrawals = 0
    const addicted = new Set() // GVARs set
    randomSeedExact(c.seed)
    for (let d = 0; d < c.doses; d++) {
        const queued = events.length // all of this case's drug events are this pid's
        if (!desc || desc.maxDoses === 0 || queued < desc.maxDoses) {
            // _perform_drug_effect, isImmediate
            let firstIsMin = stats[0] === -2
            for (let i = firstIsMin ? 1 : 0; i < 3; i++) {
                const s = stats[i]
                if (s === -1) continue
                let amount
                if (firstIsMin) {
                    amount = randomBetween(imm[i - 1], imm[i])
                    firstIsMin = false
                } else amount = imm[i]
                if (s === 35) {
                    // critterAdjustHitPoints: never above STAT_MAXIMUM_HIT_POINTS
                    hp = Math.min(Math.min(999, Math.max(0, stat(7))), hp + amount)
                } else if (s === 36) {
                    // critterAdjustPoison: poison resistance against a rise; no fall below 0
                    if (amount > 0) amount -= Math.trunc((amount * Math.min(95, Math.max(0, stat(32)))) / 100)
                    else if (poison <= 0) continue
                    poison = Math.max(0, poison + amount)
                } else if (s === 37) {
                    // critterAdjustRadiation: radiation resistance against a rise
                    if (amount > 0) amount -= Math.trunc((Math.min(95, Math.max(0, stat(31))) * amount) / 100)
                    rads = Math.max(0, rads + amount)
                } else bonus[s] = (bonus[s] ?? 0) + amount
            }
            for (const dl of delayed) {
                // _insert_drug_effect: none when every modifier is 0; 600 × minutes, ½ Chem Resistant
                if (dl.amount0 === 0 && dl.amount1 === 0 && dl.amount2 === 0) continue
                let delay = 600 * dl.duration
                if (t('Chem Resistant')) delay = Math.trunc(delay / 2)
                events.push(delay)
            }
        }
        // dudeIsAddicted(pid): the GVAR of its description
        if (!(desc && addicted.has(desc.gvar))) {
            let chance = ex.addictionRate ?? 0
            if (t('Chem Reliant')) chance *= 2
            if (t('Chem Resistant')) chance = Math.trunc(chance / 2)
            if ((c.perks ?? []).includes('Flower Child')) chance = Math.trunc(chance / 2)
            if (randomBetween(1, 100) <= chance) {
                withdrawals++
                if (desc) addicted.add(desc.gvar)
            }
        }
    }
    const out = { hp, poison, rads, events: events.sort((a, b) => a - b), withdrawals, gvars: {} }
    for (const g of addicted) out.gvars[g] = 1
    out.stats = {}
    for (const id of Object.keys(r.statsBefore)) {
        if (bonus[id] === undefined) continue
        out.stats[id] = { change: bonus[id] }
    }
    return out
}

/** Random cases (src/itemcheck.ts ItemCase). */
export function makeCases(pro, ce, n, seed) {
    const d = dice(seed)
    const items = Object.values(pro.items).filter(Boolean)
    const drugs = items.filter((p) => p.extra?.subType === 2)
    const cells = [ce.protoId.PROTO_ID_SMALL_ENERGY_CELL, ce.protoId.PROTO_ID_MICRO_FUSION_CELL]
    const cases = []
    for (let i = 0; i < n; i++) {
        const kind = d.pick(['drug', 'drug', 'drug', 'book', 'flare', 'cell'])
        const c = { kind, seed: d.int(1, 2 ** 30) }
        if (kind === 'drug') {
            Object.assign(c, {
                pid: d.pick(drugs).pid,
                doses: d.int(1, 4),
                traits: ['Chem Reliant', 'Chem Resistant'].filter(() => d.chance(0.3)),
                perks: d.chance(0.2) ? ['Flower Child'] : [],
                hp: d.int(5, 30),
                poison: d.chance(0.5) ? 0 : d.int(1, 60),
                rads: d.chance(0.5) ? 0 : d.int(1, 400),
            })
        } else if (kind === 'book') {
            const b = d.pick(ce.books)
            Object.assign(c, {
                pid: b.pid,
                skill: b.skill,
                points: d.int(0, 120),
                tagged: d.chance(0.3),
                int: d.int(1, 10),
                perks: d.chance(0.3) ? ['Comprehension'] : [],
            })
        } else if (kind === 'flare') {
            Object.assign(c, { pid: ce.protoId.PROTO_ID_FLARE, lit: d.chance(0.5) })
        } else {
            const pid = d.pick(cells)
            const cap = pro.items[pid]?.extra?.quantity ?? 1
            Object.assign(c, { pid, charge: d.int(1, cap), fuel: d.chance(0.2) ? 80000 : d.int(0, 80000) })
        }
        cases.push(c)
    }
    return cases
}

/** Compare one case: [{ key, text }]. */
export function compare(c, r, protos, ce) {
    if (r.error) return [{ key: `error ${r.error.split('\n')[0]}`, text: r.error }]
    const bad = []
    const add = (key, dh2, want) => {
        if (JSON.stringify(dh2) !== JSON.stringify(want))
            bad.push({ key, text: `${key}: ${JSON.stringify(dh2)}, CE ${JSON.stringify(want)} — ${JSON.stringify(c)}` })
    }
    if (c.kind === 'drug') {
        const e = expectDrug(c, r, protos[c.pid], ce)
        const k = `drug ${c.pid}`
        add(`${k} hp`, r.hp, e.hp)
        add(`${k} poison`, r.poison, e.poison)
        add(`${k} rads`, r.rads, e.rads)
        const drugEvents = r.events
            .filter((x) => x.tag.startsWith('drug:'))
            .map((x) => x.ticks)
            .sort((a, b) => a - b)
        add(`${k} effects`, drugEvents, e.events)
        add(`${k} withdrawal`, r.events.filter((x) => x.tag.startsWith('withdrawal:')).length, e.withdrawals)
        const addictGvars = new Set(ce.drugs.map((x) => x.gvar))
        const gv = Object.fromEntries(Object.entries(r.gvars).filter(([g]) => addictGvars.has(Number(g))))
        add(`${k} addiction`, gv, e.gvars)
        for (const [id, s] of Object.entries(e.stats)) {
            // critterGetStat clamps; compare where the stat moved inside its range
            const want = r.statsBefore[id] + s.change
            if (id >= 7 && r.stats[id] !== want && want >= 0 && want <= 90)
                add(`${k} stat ${id}`, r.stats[id], want)
        }
    } else if (c.kind === 'book') {
        const b = ce.books.find((x) => x.pid === c.pid)
        let inc = Math.trunc((100 - r.skillBefore) / 10)
        if (inc > 0 && (c.perks ?? []).includes('Comprehension')) inc = Math.trunc((150 * inc) / 100)
        add(`book ${b.skill} points`, r.points, c.points + Math.max(0, inc))
        add(`book ticks`, r.ticks, 10 * 3600 * (11 - c.int)) // gameTimeAddSeconds
        add(`book consumed`, r.consumed, true)
    } else if (c.kind === 'flare') {
        add('flare pid', r.pid, ce.protoId.PROTO_ID_LIT_FLARE)
        add('flare light', r.light, [8, 0x10000])
        add(
            'flare events',
            r.events.map((x) => x.ticks),
            [72000],
        )
    } else {
        const density = c.pid === ce.protoId.PROTO_ID_SMALL_ENERGY_CELL ? 16000 : 40000
        const cap = protos[c.pid]?.extra?.quantity ?? 1
        const want = c.fuel < 80000 ? Math.min(80000, c.fuel + Math.trunc((c.charge * density) / cap)) : c.fuel
        add(`cell ${c.pid} fuel`, r.fuel, want)
        add(`cell ${c.pid} used up`, r.consumed, c.fuel < 80000)
    }
    return bad
}

async function play(cases, map) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.ITEMCHECK_PORT || 8139)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, map, 'lua')
        const results = []
        for (let i = 0; i < cases.length; i += 100) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.itemTry(cs), cases.slice(i, i + 100)),
                180000,
                'itemTry',
            )
            for (const x of r) results.push({ ...x, case: x.case + i })
        }
        return { results, pageErrors: session.errors }
    } finally {
        if (session) await close(session.browser)
        server.kill()
    }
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
    const read = (f) => fs.readFileSync(f, 'utf8')
    const ce = readCeItems({
        protoTypes: read(path.join(ceDir, 'proto_types.h')),
        itemCc: read(path.join(ceDir, 'item.cc')),
        skillDefs: read(path.join(ceDir, 'skill_defs.h')),
        vault13: read(path.join(data, 'data', 'data', 'vault13.gam')),
    })
    const pro = JSON.parse(read(path.join(data, 'proto', 'pro.json')))
    const protos = Object.fromEntries(Object.values(pro.items).filter(Boolean).map((p) => [p.pid, p]))
    const cases = makeCases({ items: protos }, ce, n, seed)
    const t0 = Date.now()
    const { results, pageErrors } = await play(cases, opt('--map', 'artemple'))
    const groups = new Map()
    let count = 0
    for (const r of results) {
        for (const f of compare(cases[r.case], r, protos, ce)) {
            count++
            if (!groups.has(f.key)) groups.set(f.key, [])
            groups.get(f.key).push(f)
        }
    }
    const keys = [...groups.keys()].sort()
    if (args.includes('--json')) console.log(JSON.stringify(keys.map((k) => groups.get(k)), null, 1))
    else {
        for (const k of keys) {
            const g = groups.get(k)
            console.log(`${k}: ${g.length}× — ${g[0].text}`)
            if (args.includes('--verbose')) for (const f of g.slice(1, 3)) console.log(`    ${f.text}`)
        }
    }
    if (pageErrors.length) console.log(`page errors: ${pageErrors.slice(0, 5).join(' | ')}`)
    console.log(
        `itemcheck: ${results.filter((r) => !r.error).length}/${n} uses (seed ${seed}) in ` +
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
