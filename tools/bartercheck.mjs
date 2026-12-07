// npm run bartercheck — barter prices against fallout2-ce. Seeded merchant tables (any item of
// proto/pro.json: ammo stacks with a partial top box, weapons loaded with ammo of their caliber,
// containers with contents, caps) with the merchant's and the dude's Barter, Master Trader, the
// script's gdialog_set_barter_mod and the merchant's reaction go through DH2's barterQuote in the
// page (src/bartercheck.ts); the expected price follows CE:
//   - item.cc itemGetCost (container + contents, weapon + its rounds' share of a box, ammo by its
//     rounds left), objectGetCost (an ammo stack: full boxes plus the top box), itemGetTotalCaps;
//   - inventory.cc _barter_compute_value: (160 + npc Barter) / (160 + party Barter) × 2 × the cost
//     without caps × (_barter_mod + 100 − 25 for Master Trader) / 100, the multiplier only replaced
//     below 0, plus the caps; inventoryOpenTrade's _barter_mod = the script's + the reaction's
//     (reaction.cc reactionTranslateValue: good −15, neutral 0, bad +25).
// The Barter values are getSkill's (npm run skillcheck checks those against CE).
//
//   node tools/bartercheck.mjs [--cases N] [--seed S] [--data DIR] [--map NAME] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const PROTO_ID_MONEY = 41
const CONTAINER = 1
const WEAPON = 3
const AMMO = 4

/** item.cc itemGetCost */
export function itemGetCost(it, items) {
    const pro = items.get(it.pid)
    let cost = pro.extra.cost
    const type = pro.extra.subType
    if (type === CONTAINER) {
        cost += objectGetCost(it.contents ?? [], items)
    } else if (type === WEAPON) {
        const rounds = it.rounds ?? 0
        if (rounds > 0 && (it.ammoPid ?? -1) !== -1) {
            const ammo = items.get(it.ammoPid)
            cost += Math.trunc((rounds * ammo.extra.cost) / ammo.extra.quantity)
        }
    } else if (type === AMMO) {
        cost = Math.trunc((cost * (it.rounds ?? pro.extra.quantity)) / pro.extra.quantity)
    }
    return cost
}

/** item.cc objectGetCost for one inventory entry */
export function entryCost(it, items) {
    const pro = items.get(it.pid)
    if (pro.extra.subType === AMMO) return pro.extra.cost * (it.amount - 1) + itemGetCost(it, items)
    return itemGetCost(it, items) * it.amount
}

/** item.cc objectGetCost (an item list: the table holds no worn or wielded items) */
export function objectGetCost(list, items) {
    return list.reduce((sum, it) => sum + entryCost(it, items), 0)
}

/** item.cc itemGetTotalCaps */
export function itemGetTotalCaps(list, items) {
    let amount = 0
    for (const it of list) {
        if (it.pid === PROTO_ID_MONEY) amount += it.amount
        else if (items.get(it.pid).extra.subType === CONTAINER) amount += itemGetTotalCaps(it.contents ?? [], items)
    }
    return amount
}

/** reaction.cc reactionTranslateValue → inventoryOpenTrade's modifier (no script: reactionGetValue −1) */
export function reactionModifier(reaction) {
    const v = reaction === null ? -1 : reaction
    return v > 10 ? -15 : v > -10 ? 0 : 25
}

/** inventory.cc _barter_compute_value; `r` gives the merchant's and the party's Barter (getSkill). */
export function expect(c, r, items) {
    const cost = objectGetCost(c.items, items)
    const caps = itemGetTotalCaps(c.items, items)
    const costWithoutCaps = cost - caps
    const perkBonus = c.masterTrader ? 25.0 : 0.0
    const barterMod = c.scriptMod + reactionModifier(c.reaction)
    let barterModMult = (barterMod + 100.0 - perkBonus) * 0.01
    const balancedCost = ((160.0 + r.npcBarter) / (160.0 + r.partyBarter)) * (costWithoutCaps * 2.0)
    if (barterModMult < 0) barterModMult = 0.0099999998
    return { quote: Math.trunc(barterModMult * balancedCost + caps), costs: c.items.map((it) => entryCost(it, items)) }
}

export function makeCases(items, merchants, n, seed) {
    const d = dice(seed)
    const all = [...items.values()]
    const of = (t) => all.filter((p) => p.extra.subType === t)
    const ammo = of(AMMO).filter((p) => p.extra.quantity > 0)
    const weapons = of(WEAPON)
    const containers = of(CONTAINER)
    const plain = all.filter((p) => ![CONTAINER, WEAPON, AMMO].includes(p.extra.subType) && p.pid !== PROTO_ID_MONEY)
    const item = (depth) => {
        const kind = d.pick(['plain', 'plain', 'ammo', 'weapon', 'money', ...(depth === 0 ? ['container'] : [])])
        if (kind === 'ammo') {
            const p = d.pick(ammo)
            return { pid: p.pid, amount: d.int(1, 5), rounds: d.int(1, p.extra.quantity) }
        }
        if (kind === 'weapon') {
            const p = d.pick(weapons)
            const fits = ammo.filter((a) => a.extra.caliber === p.extra.caliber && p.extra.caliber > 0)
            const max = p.extra.maxAmmo ?? 0
            const loaded = fits.length && max > 0 && d.chance(0.7)
            return {
                pid: p.pid,
                amount: d.int(1, 2),
                rounds: loaded ? d.int(0, max) : 0,
                ammoPid: loaded ? d.pick(fits).pid : -1,
            }
        }
        if (kind === 'money') return { pid: PROTO_ID_MONEY, amount: d.int(1, 600) }
        if (kind === 'container') {
            const contents = []
            for (let k = d.int(0, 3); k > 0; k--) contents.push(item(1))
            return { pid: d.pick(containers).pid, amount: 1, contents }
        }
        return { pid: d.pick(plain).pid, amount: d.int(1, 4) }
    }
    const cases = []
    for (let i = 0; i < n; i++) {
        const table = []
        for (let k = d.int(1, 6); k > 0; k--) table.push(item(0))
        cases.push({
            merchant: d.pick(merchants),
            items: table,
            npcBarter: d.int(0, 150),
            playerBarter: d.int(0, 200),
            masterTrader: d.chance(0.3),
            // the multiplier reaches 0 with −75 + Master Trader, or −60 − 15 (good reaction) − 25
            scriptMod: d.pick([-100, -85, -75, -60, -50, -25, 0, 0, 0, 10, 25, 50]),
            reaction: d.chance(0.2) ? null : d.pick([-100, -26, -25, -10, -9, 0, 10, 11, 50]),
        })
    }
    return cases
}

export function compare(c, r, items) {
    if (r.error) return [{ key: 'error', text: r.error.split('\n').slice(0, 2).join(' | ') }]
    const e = expect(c, r, items)
    const out = []
    const who = `(Barter ${r.npcBarter} vs ${r.partyBarter}, mod ${c.scriptMod}, reaction ${c.reaction}, MT ${c.masterTrader})`
    e.costs.forEach((v, k) => {
        if (v !== r.costs[k]) {
            out.push({ key: 'cost', text: `cost of ${JSON.stringify(c.items[k])}: DH2 ${r.costs[k]}, CE ${v}` })
        }
    })
    if (e.quote !== r.quote) {
        const key = e.costs.every((v, k) => v === r.costs[k]) ? 'quote' : 'quote (item cost)'
        out.push({ key, text: `price: DH2 ${r.quote}, CE ${e.quote} ${who}` })
    }
    return out
}

async function play(cases, map) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.BARTERCHECK_PORT || 8144)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, map, 'lua')
        const results = []
        for (let i = 0; i < cases.length; i += 250) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.barterTry(cs), cases.slice(i, i + 250)),
                180000,
                'barterTry',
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
    const n = Number(opt('--cases', 5000))
    const seed = Number(opt('--seed', 1))
    const data = opt('--data', dataDir(path.join(here, '..'), undefined))
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    const items = new Map(
        Object.values(pro.items)
            .filter((p) => p?.extra)
            .map((p) => [p.pid, p]),
    )
    // merchants: biped critters (any; the price reads only their Barter and reaction)
    const merchants = Object.values(pro.critters)
        .filter((p) => p?.extra && (p.extra.bodyType ?? 0) === 0)
        .slice(0, 40)
        .map((p) => 0x1000000 | (p.pid & 0xffffff))
    const cases = makeCases(items, merchants, n, seed)
    const t0 = Date.now()
    const { results, pageErrors } = await play(cases, opt('--map', 'artemple'))
    const groups = new Map()
    let count = 0
    for (const r of results) {
        for (const f of compare(cases[r.case], r, items)) {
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
        `bartercheck: ${results.filter((r) => !r.error).length}/${n} tables (seed ${seed}) in ` +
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
