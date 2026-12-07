// npm run invcheck — inventory weight, carry weight and taking an item against fallout2-ce. Seeded
// cases give a carrier (the dude with raw STR 1–10, Small Frame or not and a Carry bonus as Strong
// Back gives it, or a critter of proto/pro.json — bipeds, and non-bipeds with and without
// CRITTER_BARTER) an inventory of any item (ammo stacks with a partial top box, weapons loaded with
// ammo of their caliber or empty, containers with contents, the power armors, hidden items) and maybe
// a wielded / worn item outside the list; then an item is offered to the carrier or to a bag in the
// dude's inventory. dh2check.invTry (src/invcheck.ts) reports what DH2 works out; the reference follows CE:
//   - item.cc itemGetWeight: the proto weight, 0 for a hidden item (extendedFlags ITEM_HIDDEN — DH2's
//     proto JSON keeps the flags' top byte as itemFlags, ITEM_HIDDEN 0x08000000 = 0x08 there), half for
//     PROTO_ID_POWER_ARMOR / HARDENED / ADVANCED / ADVANCED_MK_II, a container plus its contents, a
//     loaded weapon plus ammo weight × ((rounds − 1) / box quantity + 1);
//   - item.cc objectGetInventoryWeight: weight × quantity per entry. CE keeps wielded and worn items in
//     the list (flagged OBJECT_IN_*_HAND / OBJECT_WORN), DH2 in slots outside it: a slot is such an
//     entry, its whole stack counted (the extra itemGetWeight for unflagged hand items never applies);
//   - stat.cc critterUpdateDerivedStats (STAT_CARRY_WEIGHT = 25 × ST + 25; a proto critter keeps its
//     proto's), trait.cc traitGetStatModifier (Small Frame −10 × the dude's base ST), the bonus, the
//     stat's range 0–999; critterGetStat's overload penalty on the AP: −(−remaining / 40 + 1);
//   - item.cc itemAttemptAdd: a non-biped critter without CRITTER_BARTER takes nothing (-5, the sfall
//     fix), a critter nothing past its carry weight (-6); a bag nothing that makes its size reach the
//     proto's maxSize (-6), nor what makes the critter owning it too heavy (-6).
//
//   node tools/invcheck.mjs [--cases N] [--seed S] [--data DIR] [--map NAME] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const ARMOR = 0
const CONTAINER = 1
const WEAPON = 3
const AMMO = 4
const POWER_ARMORS = [3, 232, 348, 349]
const ITEM_HIDDEN = 0x08 // the top byte of extendedFlags
const CRITTER_BARTER = 0x02
const STAT_CARRY_RANGE = [0, 999] // stat.cc gStatDescriptions[STAT_CARRY_WEIGHT]

/** item.cc itemGetWeight */
export function itemGetWeight(it, items) {
    const pro = items.get(it.pid)
    let weight = pro.extra.weight ?? 0
    if ((pro.extra.itemFlags ?? 0) & ITEM_HIDDEN) weight = 0
    const type = pro.extra.subType
    if (type === ARMOR) {
        if (POWER_ARMORS.includes(it.pid)) weight = Math.trunc(weight / 2)
    } else if (type === CONTAINER) {
        weight += listWeight(it.contents ?? [], items)
    } else if (type === WEAPON) {
        const rounds = it.rounds ?? 0
        if (rounds > 0 && (it.ammoPid ?? -1) !== -1) {
            const ammo = items.get(it.ammoPid)
            weight += ammo.extra.weight * (Math.trunc((rounds - 1) / ammo.extra.quantity) + 1)
        }
    }
    return weight
}

/** item.cc objectGetInventoryWeight over an inventory list */
export function listWeight(list, items) {
    return list.reduce((sum, it) => sum + itemGetWeight(it, items) * it.amount, 0)
}

/** item.cc objectGetInventoryWeight for a critter: the list, the wielded / worn entries included */
export function inventoryWeight(c, items) {
    return listWeight([...c.items, ...[c.left, c.right, c.armor].filter((s) => s)], items)
}

/** stat.cc critterGetStat(STAT_CARRY_WEIGHT); `r` gives the ST DH2 read (critterUpdateDerivedStats). */
export function carryWeight(c, r, critters) {
    let value
    if (c.carrier === null) {
        value = 25 * r.strength + 25 + c.carryBonus
        if (c.smallFrame) value -= 10 * r.strengthBase
    } else {
        const pro = critters.get(c.carrier)
        value = pro.extra.baseStats.Carry + (pro.extra.bonusStats?.Carry ?? 0)
    }
    return Math.min(Math.max(value, STAT_CARRY_RANGE[0]), STAT_CARRY_RANGE[1])
}

/** stat.cc critterGetStat(STAT_MAXIMUM_ACTION_POINTS): the AP without the load, then the penalty. */
export function overloadedAp(apEmpty, carry, weight) {
    const remaining = carry - weight
    return remaining < 0 ? Math.max(1, apEmpty - (Math.trunc(-remaining / 40) + 1)) : apEmpty
}

/** item.cc itemAttemptAdd → true when it would add (0) */
export function attemptAdd(c, carry, items, critters) {
    const weight = inventoryWeight(c, items)
    const addWeight = itemGetWeight(c.add, items) * c.addCount
    if (c.toBag >= 0) {
        const bag = c.items[c.toBag]
        const size = (bag.contents ?? []).reduce((s, it) => s + (items.get(it.pid).extra.size ?? 0) * it.amount, 0)
        const maxSize = items.get(bag.pid).extra.maxSize ?? 0
        if (size + (items.get(c.add.pid).extra.size ?? 0) * c.addCount >= maxSize) return false
        // objectGetOwner(bag) is the carrier
        return weight + addWeight <= carry
    }
    if (c.carrier !== null) {
        const pro = critters.get(c.carrier)
        if ((pro.extra.bodyType ?? 0) !== 0 && ((pro.extra.flags ?? 0) & CRITTER_BARTER) === 0) return false
    }
    return weight + addWeight <= carry
}

export function expect(c, r, items, critters) {
    const carry = carryWeight(c, r, critters)
    const weight = inventoryWeight(c, items)
    return {
        weights: c.items.map((it) => itemGetWeight(it, items) * it.amount),
        slotWeights: [c.left, c.right, c.armor].map((s) => (s ? itemGetWeight(s, items) : null)),
        addWeight: itemGetWeight(c.add, items),
        inventoryWeight: weight,
        carry,
        ap: overloadedAp(r.apEmpty, carry, weight),
        canCarry: attemptAdd(c, carry, items, critters),
    }
}

export function makeCases(items, critters, n, seed) {
    const d = dice(seed)
    const all = [...items.values()]
    const of = (t) => all.filter((p) => p.extra.subType === t)
    const ammo = of(AMMO).filter((p) => p.extra.quantity > 0)
    const weapons = of(WEAPON)
    const containers = of(CONTAINER).filter((p) => (p.extra.maxSize ?? 0) > 0)
    const armors = of(ARMOR)
    const hidden = all.filter((p) => (p.extra.itemFlags ?? 0) & ITEM_HIDDEN)
    const plain = all.filter((p) => ![CONTAINER, WEAPON, AMMO].includes(p.extra.subType))
    const power = POWER_ARMORS.filter((pid) => items.has(pid))
    const bipeds = critters.filter((p) => (p.extra.bodyType ?? 0) === 0)
    const others = critters.filter((p) => (p.extra.bodyType ?? 0) !== 0)
    const barter = others.filter((p) => (p.extra.flags ?? 0) & CRITTER_BARTER)
    const item = (depth) => {
        const kind = d.pick([
            'plain',
            'plain',
            'ammo',
            'weapon',
            'armor',
            ...(power.length ? ['power'] : []),
            ...(hidden.length ? ['hidden'] : []),
            ...(depth === 0 ? ['container'] : []),
        ])
        if (kind === 'ammo') {
            const p = d.pick(ammo)
            return { pid: p.pid, amount: d.int(1, 8), rounds: d.int(1, p.extra.quantity) }
        }
        // a weapon object starts loaded (proto rounds): the case always says what it holds
        const weapon = (p) => {
            const fits = ammo.filter((a) => a.extra.caliber === p.extra.caliber && p.extra.caliber > 0)
            const max = p.extra.maxAmmo ?? 0
            const loaded = fits.length && max > 0 && d.chance(0.7)
            return {
                pid: p.pid,
                amount: d.int(1, 3),
                rounds: loaded ? d.int(0, max) : 0,
                ammoPid: loaded ? d.pick(fits).pid : -1,
            }
        }
        if (kind === 'weapon') return weapon(d.pick(weapons))
        if (kind === 'armor') return { pid: d.pick(armors).pid, amount: d.int(1, 2) }
        if (kind === 'power') return { pid: d.pick(power), amount: 1 }
        if (kind === 'hidden') {
            const p = d.pick(hidden)
            return p.extra.subType === WEAPON ? weapon(p) : { pid: p.pid, amount: d.int(1, 3) }
        }
        if (kind === 'container') {
            const contents = []
            for (let k = d.int(0, 4); k > 0; k--) contents.push(item(1))
            return { pid: d.pick(containers).pid, amount: 1, contents }
        }
        return { pid: d.pick(plain).pid, amount: d.int(1, 10) }
    }
    const cases = []
    for (let i = 0; i < n; i++) {
        const roll = d.next()
        const carrier =
            roll < 0.7
                ? null
                : roll < 0.85
                  ? 0x1000000 | d.pick(bipeds).pid
                  : 0x1000000 | d.pick(d.chance(0.5) && barter.length ? barter : others).pid
        const list = []
        for (let k = d.int(0, 7); k > 0; k--) list.push(item(0))
        const bags = list.map((it, k) => (items.get(it.pid).extra.subType === CONTAINER ? k : -1)).filter((k) => k >= 0)
        const slot = (p, make) => (d.chance(p) ? make() : null)
        cases.push({
            carrier,
            str: d.int(1, 10),
            smallFrame: d.chance(0.3),
            carryBonus: d.pick([0, 0, 0, 50, 100, 150]),
            items: list,
            left: slot(0.3, () => item(1)),
            right: slot(0.3, () => item(1)),
            armor: slot(0.3, () => ({ pid: d.pick([...armors.map((p) => p.pid), ...power]), amount: 1 })),
            add: item(1),
            addCount: d.pick([1, 1, 1, 2, 5, 20]),
            toBag: carrier === null && bags.length && d.chance(0.4) ? d.pick(bags) : -1,
        })
    }
    return cases
}

export function compare(c, r, items, critters) {
    if (r.error) return [{ key: 'error', text: r.error.split('\n').slice(0, 2).join(' | ') }]
    const e = expect(c, r, items, critters)
    const out = []
    const who = c.carrier === null ? `dude ST ${c.str}${c.smallFrame ? ' Small Frame' : ''}` : `critter ${c.carrier}`
    e.weights.forEach((v, k) => {
        if (v !== r.weights[k]) {
            out.push({ key: 'item weight', text: `${JSON.stringify(c.items[k])}: DH2 ${r.weights[k]}, CE ${v}` })
        }
    })
    e.slotWeights.forEach((v, k) => {
        if (v !== r.slotWeights[k]) {
            const s = [c.left, c.right, c.armor][k]
            out.push({ key: 'slot weight', text: `${JSON.stringify(s)}: DH2 ${r.slotWeights[k]}, CE ${v}` })
        }
    })
    if (e.addWeight !== r.addWeight) {
        out.push({ key: 'item weight', text: `${JSON.stringify(c.add)}: DH2 ${r.addWeight}, CE ${e.addWeight}` })
    }
    if (e.inventoryWeight !== r.inventoryWeight) {
        out.push({ key: 'inventory weight', text: `${who}: DH2 ${r.inventoryWeight}, CE ${e.inventoryWeight}` })
    }
    if (e.carry !== r.carry) out.push({ key: 'carry weight', text: `${who}: DH2 ${r.carry}, CE ${e.carry}` })
    // the load and the limit as DH2 has them: the AP and the add follow from them
    const same = e.inventoryWeight === r.inventoryWeight && e.carry === r.carry
    if (e.ap !== r.ap) {
        out.push({
            key: same ? 'overload AP' : 'overload AP (weight)',
            text: `${who}, ${r.inventoryWeight}/${r.carry} lbs: DH2 ${r.ap}, CE ${e.ap} (unloaded ${r.apEmpty})`,
        })
    }
    if (e.canCarry !== r.canCarry) {
        const where = c.toBag >= 0 ? `bag ${c.items[c.toBag].pid}` : who
        out.push({
            key: same ? 'take item' : 'take item (weight)',
            text:
                `${where} offered ${c.addCount}× ${JSON.stringify(c.add)} at ${r.inventoryWeight}/${r.carry} lbs: ` +
                `DH2 ${r.canCarry}, CE ${e.canCarry}`,
        })
    }
    return out
}

async function play(cases, map) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.INVCHECK_PORT || 8155)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, map, 'lua')
        const results = []
        for (let i = 0; i < cases.length; i += 250) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.invTry(cs), cases.slice(i, i + 250)),
                180000,
                'invTry',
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
    const n = Number(opt('--cases', 3000))
    const seed = Number(opt('--seed', 1))
    const data = opt('--data', dataDir(path.join(here, '..'), undefined))
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    const items = new Map(
        Object.values(pro.items)
            .filter((p) => p?.extra)
            .map((p) => [p.pid, p]),
    )
    const critterList = Object.values(pro.critters).filter((p) => p?.extra?.baseStats)
    const critters = new Map(critterList.map((p) => [0x1000000 | (p.pid & 0xffffff), p]))
    const cases = makeCases(items, critterList, n, seed)
    const t0 = Date.now()
    const { results, pageErrors } = await play(cases, opt('--map', 'artemple'))
    const groups = new Map()
    let count = 0
    for (const r of results) {
        for (const f of compare(cases[r.case], r, items, critters)) {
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
            if (args.includes('--verbose')) for (const f of g.slice(1, 6)) console.log(`    ${f.text}`)
        }
    }
    if (pageErrors.length) console.log(`page errors: ${pageErrors.slice(0, 5).join(' | ')}`)
    console.log(
        `invcheck: ${results.filter((r) => !r.error).length}/${n} cases (seed ${seed}) in ` +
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
