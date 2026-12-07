// npm run invopcheck — inventory operations against fallout2-ce. Seeded cases (dh2check.invOpTry,
// src/invopcheck.ts) run add_mult_objs_to_inven / rm_mult_objs_from_inven on a fresh critter; the
// expected inventory after every operation follows CE:
//   - interpreter_extra.cc opAddMultipleObjectsToInventory: quantity < 0 → 1, then item.cc itemAdd: the
//     first stack _item_identical with the object, else a new stack at the end. _item_identical: the
//     same pid (and script; these have none), not equipped / queued, not a container, no inventory,
//     and the same item data — an ammo box's and money's own quantity left out (money keeps a pile's
//     amount there), a weapon's rounds and ammo type, a misc item's charges. Joining an ammo stack the
//     top boxes add up: over a box's capacity the stack gets one box more and the rest is the new top
//     box; the stack then gets quantity − 1 boxes more. Anything else: quantity more. The new object
//     takes the stack's place (its rounds, its charges).
//   - opRemoveMultipleObjectsFromInventory: min(the stack's quantity, count), then itemRemove: the
//     whole stack goes, or the stack keeps the rest — an ammo stack's boxes left are full.
//
//   node tools/invopcheck.mjs [--cases N] [--seed S] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

export const PROTO_ID_MONEY = 41 // proto_types.h
const SUBTYPES = ['armor', 'container', 'drug', 'weapon', 'ammo', 'misc', 'key']

/** The item's kind and capacity from its proto (item.cc ammoGetCapacity: a box's quantity, a weapon's
 *  ammoCapacity). */
export function itemInfo(proto) {
    const kind = SUBTYPES[proto.extra.subType] ?? 'misc'
    const capacity =
        kind === 'ammo' ? Math.max(1, proto.extra.quantity ?? 1) : kind === 'weapon' ? (proto.extra.maxAmmo ?? 0) : 0
    return { kind, capacity }
}

/** item.cc _item_identical for two of the checker's objects ({pid, kind, rounds, ammoType, charges}). */
export function ceIdentical(a, b) {
    if (a.pid !== b.pid) {
        return false
    }
    // each object of a proto with a script gets its own (proto_instance.cc _obj_new_sid): sids differ
    if (a.scripted || b.scripted) {
        return false
    }
    if (a.kind === 'container') {
        return false
    }
    if (a.kind === 'ammo' || a.pid === PROTO_ID_MONEY) {
        return true
    }
    if (a.kind === 'weapon') {
        return a.rounds === b.rounds && a.ammoType === b.ammoType
    }
    if (a.kind === 'misc') {
        return a.charges === b.charges
    }
    return true
}

/** opAddMultipleObjectsToInventory → itemAdd; `inv` [{item, quantity}], `cap` the item's capacity. */
export function ceAdd(inv, item, qty, cap) {
    let quantity = qty < 0 ? 1 : Math.min(qty, 99999)
    if (quantity < 1) {
        return
    }
    const index = inv.findIndex((e) => ceIdentical(e.item, item))
    if (index === -1) {
        inv.push({ item, quantity })
        return
    }
    const e = inv[index]
    if (item.kind === 'ammo') {
        let rounds = e.item.rounds + item.rounds
        if (rounds > cap) {
            item.rounds = rounds - cap
            e.quantity++
        } else {
            item.rounds = rounds
        }
        e.quantity += quantity - 1
    } else {
        e.quantity += quantity
    }
    e.item = item
}

/** opRemoveMultipleObjectsFromInventory → itemRemove: the quantity removed. */
export function ceRemove(inv, index, count, cap) {
    const e = inv[index]
    if (!e) {
        return -1
    }
    const quantity = Math.min(e.quantity, count)
    if (quantity === 0) {
        return 0
    }
    if (e.quantity === quantity) {
        inv.splice(index, 1)
    } else {
        e.quantity -= quantity
        if (e.item.kind === 'ammo') {
            e.item = { ...e.item, rounds: cap }
        }
    }
    return quantity
}

/** The CE inventories after each operation, as the page reports them, and the removes' returns. */
export function ceRun(c, protos) {
    const inv = []
    const lists = []
    const returns = []
    for (const op of c.ops) {
        if (op.op === 'add') {
            const proto = protos[op.pid]
            const { kind, capacity } = itemInfo(proto)
            const item = {
                pid: op.pid,
                kind,
                // a new object: a full box, a full weapon (proto.cc _proto_update_init)
                rounds: kind === 'ammo' || kind === 'weapon' ? (op.rounds >= 0 ? op.rounds : capacity) : 0,
                ammoType: kind === 'weapon' ? (proto.extra.ammoPID ?? -1) : -1,
                scripted: (proto.extra.scriptID ?? -1) >= 0,
                charges: op.charges >= 0 ? op.charges : 0,
            }
            ceAdd(inv, item, op.qty, capacity)
        } else {
            const e = inv[op.index]
            returns.push(ceRemove(inv, op.index, op.qty, e ? itemInfo(protos[e.item.pid]).capacity : 0))
        }
        lists.push(inv.map((e) => [e.item.pid, e.quantity, e.item.rounds, e.item.charges]))
    }
    return { lists, returns }
}

/** `pools` {ammo, weapon, misc, drug}: pids; `protos` by pid. */
export function makeCases(pools, owners, protos, n, seed) {
    const d = dice(seed)
    const cases = []
    for (let i = 0; i < n; i++) {
        // two or three pids a case, so stacks meet
        const pids = [d.pick(pools.ammo), d.pick(pools.weapon), d.pick(pools.misc), d.pick(pools.drug), PROTO_ID_MONEY]
        const use = [d.pick(pids), d.pick(pids), d.pick(pids)]
        const ops = []
        let held = 0
        for (let k = d.int(3, 12); k > 0; k--) {
            if (held > 0 && d.chance(0.35)) {
                ops.push({
                    op: 'remove',
                    pid: -1,
                    qty: d.int(0, 6),
                    rounds: -1,
                    charges: -1,
                    index: d.int(0, held - 1),
                })
                continue
            }
            const pid = d.pick(use)
            const { kind, capacity } = itemInfo(protos[pid])
            let rounds = -1
            if (kind === 'ammo' && d.chance(0.6)) {
                rounds = d.int(1, capacity)
            } else if (kind === 'weapon' && d.chance(0.6)) {
                rounds = d.int(0, capacity)
            }
            const charges = (kind === 'misc' || pid === PROTO_ID_MONEY) && d.chance(0.5) ? d.int(0, 3) : -1
            ops.push({ op: 'add', pid, qty: d.pick([-1, 0, 1, 1, 2, 3, 5]), rounds, charges, index: -1 })
            held++
        }
        cases.push({ owner: d.pick(owners), ops })
    }
    return cases
}

export function compare(c, r, protos) {
    if (r.error) {
        return [{ key: 'error', text: r.error.split('\n')[0] }]
    }
    const exp = ceRun(c, protos)
    const fmt = (op) =>
        op.op === 'add'
            ? `add ${op.pid}×${op.qty}${op.rounds >= 0 ? ` rounds ${op.rounds}` : ''}${op.charges >= 0 ? ` charges ${op.charges}` : ''}`
            : `remove [${op.index}]×${op.qty}`
    for (let k = 0; k < c.ops.length; k++) {
        const a = JSON.stringify(r.lists[k])
        const b = JSON.stringify(exp.lists[k])
        if (a !== b) {
            const kind = itemInfo(
                protos[c.ops[k].op === 'add' ? c.ops[k].pid : (exp.lists[k - 1]?.[c.ops[k].index]?.[0] ?? 0)] ?? {
                    extra: {},
                },
            ).kind
            const key =
                c.ops[k].op === 'add' ? `add ${c.ops[k].pid === PROTO_ID_MONEY ? 'money' : kind}` : `remove ${kind}`
            const steps = c.ops
                .slice(0, k + 1)
                .map(fmt)
                .join(', ')
            return [{ key, text: `${steps}: DH2 ${a}, CE ${b}` }]
        }
    }
    const out = []
    if (JSON.stringify(r.returns) !== JSON.stringify(exp.returns)) {
        out.push({
            key: 'rm_mult_objs_from_inven return',
            text: `${c.ops.map(fmt).join(', ')}: DH2 ${r.returns}, CE ${exp.returns}`,
        })
    }
    return out
}

async function main() {
    const args = process.argv.slice(2)
    const opt = (name, def) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : def
    }
    const n = Number(opt('--cases', 3000))
    const seed = Number(opt('--seed', 1))
    const root = path.join(here, '..')
    const data = dataDir(root, undefined)
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    // pro.json's item keys are not always the pid
    const protos = Object.fromEntries(
        Object.values(pro.items)
            .filter((p) => p?.extra)
            .map((p) => [p.pid, p]),
    )
    const of = (sub, keep = () => true) =>
        Object.values(protos)
            .filter((p) => p.extra.subType === sub && p.pid !== PROTO_ID_MONEY && keep(p))
            .map((p) => p.pid)
    const pools = {
        ammo: of(4),
        weapon: of(3, (p) => (p.extra.maxAmmo ?? 0) > 0),
        misc: of(5),
        drug: of(2),
    }
    const owners = Object.values(pro.critters)
        .filter((p) => p?.extra?.baseStats)
        .map((p) => (0x1000000 | p.pid) >>> 0)
    const cases = makeCases(pools, owners, protos, n, seed)
    const t0 = Date.now()
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const port = Number(process.env.INVOPCHECK_PORT || 8173)
    const server = await startServer(root, data, port)
    let session = null
    const results = []
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        for (let i = 0; i < cases.length; i += 300) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.invOpTry(cs), cases.slice(i, i + 300)),
                180000,
                'invOpTry',
            )
            for (const x of r) {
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
        for (const f of compare(cases[r.case], r, protos)) {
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
                for (const f of g.slice(1, 6)) {
                    console.log(`    ${f.text}`)
                }
            }
        }
    }
    if (session?.errors?.length) {
        console.log(`page errors: ${session.errors.slice(0, 5).join(' | ')}`)
    }
    console.log(
        `invopcheck: ${results.filter((r) => !r.error).length}/${n} cases (seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
