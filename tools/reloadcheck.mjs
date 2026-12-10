// npm run reloadcheck — reloading and unloading weapons against fallout2-ce. Seeded cases through
// dh2check.reloadTry (src/reloadcheck.ts): an inventory of ammo stacks (boxes and a part-used top box),
// other items and weapons, and a weapon reloaded from the HUD (in combat with some AP or out of it),
// reloaded by dropping an ammo stack on it (the Move Items window answering a number of boxes), or
// unloaded from the item menu — the weapon in the hand or in the list, alone or in a stack of the same
// weapon. The expected outcome follows CE:
//   - item.cc weaponAttemptReload (a box of the loaded ammo type first, else any that fits; an
//     emptied box is destroyed: itemRemove(…, 1), the stack's next box full), weaponCanBeReloadedWith
//     (caliber; a loaded weapon only takes its own type), weaponReload, weaponCanBeUnloaded,
//     weaponUnload (a box at a time), itemAdd (identical items stack: _item_identical compares the
//     weapon's rounds and ammo type; ammo top boxes combine), itemRemove (one of a stack splits off);
//   - interface.cc _intface_item_reload (weaponAttemptReload until it fails, the READY sound) and
//     _intface_use_item (in combat only with the AP, which go when something loaded: 2, 1 for a
//     PERK_WEAPON_FAST_RELOAD weapon — item.cc weaponGetActionPointCost);
//   - inventory.cc _drop_ammo_into_weapon (the weapon taken out of the list and added back, boxes
//     loaded until one is left part-used, the READY sound) and the UNLOAD action (likewise taken out
//     and added back, the boxes added to the owner).
//
//   npm run reloadcheck -- [--cases 400] [--seed 1] [--port 8186] [--json] [--verbose]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')

const PERK_WEAPON_FAST_RELOAD = 65 // perk_defs.h
const PROTO_ID_SOLAR_SCORCHER = 390

const copy = (e) => ({ ...e })

/**
 * CE's outcome of one case. `protos` maps a pid to its item proto ({ extra: { maxAmmo, caliber, quantity,
 * perk, soundID }, subtype }). Returns { hand, items, ap, sounds, log }.
 */
export function ceReload(c, protos) {
    const pro = (pid) => protos[pid]
    const isAmmo = (e) => pro(e.pid)?.kind === 'ammo'
    const isWeapon = (e) => pro(e.pid)?.kind === 'weapon'
    const capacity = (e) => (isWeapon(e) ? (pro(e.pid).extra.maxAmmo ?? 0) : (pro(e.pid).extra.quantity ?? 0))
    const items = c.items.map(copy)
    const w = copy(c.weapon)
    let hand = null
    if (c.where === 'hand') {
        w.n = 1
        hand = w
    } else {
        items.splice(c.where, 0, w)
    }
    const out = { hand: null, items: null, ap: c.combat ? c.ap : null, sounds: [], log: [] }

    // item.cc weaponCanBeReloadedWith
    const canReload = (weapon, ammo) => {
        if (!ammo || !isWeapon(weapon) || !isAmmo(ammo)) {
            return false
        }
        if (pro(weapon.pid).extra.caliber !== pro(ammo.pid).extra.caliber) {
            return false
        }
        return !(weapon.q !== 0 && weapon.t !== ammo.pid)
    }
    // item.cc weaponReload: the rounds left in the top box
    const reload = (weapon, ammo) => {
        if (!canReload(weapon, ammo)) {
            return -1
        }
        const quantity = weapon.q
        const cap = capacity(weapon)
        let left = ammo.q
        if (quantity < cap) {
            let loaded
            if (quantity + ammo.q > cap) {
                left = ammo.q - (cap - quantity)
                loaded = cap
            } else {
                left = 0
                loaded = quantity + ammo.q
            }
            weapon.t = ammo.pid
            ammo.q = left
            weapon.q = loaded
        }
        return left
    }
    // item.cc itemRemove(owner, item, 1): one of a stack splits off (the stack's ammo top box full)
    const removeOne = (e) => {
        const i = items.indexOf(e)
        if (i < 0) {
            return null
        }
        if (e.n > 1) {
            const one = { ...e, n: 1 }
            e.n -= 1
            if (isAmmo(e)) {
                e.q = capacity(e)
            }
            items[i] = e
            return one
        }
        items.splice(i, 1)
        return e
    }
    // item.cc _item_identical (weapons: rounds and ammo type; ammo: any top box) and itemAdd
    const identical = (a, b) => a.pid === b.pid && (isAmmo(a) || !isWeapon(a) || (a.q === b.q && a.t === b.t))
    const add = (e) => {
        const at = items.find((x) => identical(x, e))
        if (!at) {
            items.push(e)
            return
        }
        if (isAmmo(e)) {
            const sum = at.q + e.q
            const cap = capacity(e)
            if (sum > cap) {
                at.q = sum - cap
                at.n += 1
            } else {
                at.q = sum
            }
            at.n += e.n - 1
        } else {
            at.n += e.n
        }
    }
    // item.cc weaponAttemptReload
    const attemptReload = (weapon) => {
        if (weapon.q === capacity(weapon)) {
            return -1
        }
        const tryAmmo = (ammo) => {
            const rc = reload(weapon, ammo)
            if (rc === 0) {
                removeOne(ammo) // _obj_destroy
            }
            return rc === -1 ? -1 : 0
        }
        for (const ammo of items.filter(isAmmo)) {
            if (weapon.t === ammo.pid && canReload(weapon, ammo)) {
                return tryAmmo(ammo)
            }
        }
        for (const ammo of items.filter(isAmmo)) {
            if (canReload(weapon, ammo)) {
                return tryAmmo(ammo)
            }
        }
        return -1 // weaponReload(weapon, NULL)
    }
    const ready = (weapon) => out.sounds.push(`weapon:${String.fromCharCode(pro(weapon.pid).extra.soundID)}:reload`)

    if (c.path === 'hud') {
        // interface.cc _intface_use_item (RELOAD) → _intface_item_reload
        const reloadLoop = () => {
            let loaded = false
            while (attemptReload(w) !== -1) {
                loaded = true
            }
            if (loaded) {
                ready(w)
            }
            return loaded
        }
        if (c.combat) {
            const ex = pro(w.pid).extra
            const cost = w.pid === PROTO_ID_SOLAR_SCORCHER ? 0 : ex.perk === PERK_WEAPON_FAST_RELOAD ? 1 : 2
            if (cost <= c.ap && reloadLoop()) {
                out.ap = Math.max(0, c.ap - cost)
            }
        } else {
            reloadLoop()
        }
    } else if (c.path === 'drag') {
        // inventory.cc _drop_ammo_into_weapon
        let ammo = items.find((x) => x.pid === c.items[c.stack].pid && x !== w)
        if (canReload(w, ammo)) {
            const toMove = ammo.n > 1 ? c.boxes : 1
            const removed = c.where === 'hand' ? null : removeOne(w)
            const weapon = removed ?? w
            let reloaded = false
            for (let k = 0; k < toMove; k++) {
                const rc = reload(weapon, ammo)
                if (rc === 0) {
                    const last = ammo.n <= 1
                    removeOne(ammo)
                    reloaded = true
                    if (last) {
                        break
                    }
                }
                if (rc !== -1) {
                    reloaded = true
                }
                if (rc !== 0) {
                    break
                }
            }
            if (removed) {
                add(removed)
            }
            if (reloaded) {
                ready(weapon)
            }
        }
    } else {
        // inventory.cc GAME_MOUSE_ACTION_MENU_ITEM_UNLOAD
        const removed = c.where === 'hand' ? null : removeOne(w)
        const weapon = removed ?? w
        // item.cc weaponUnload, until it gives nothing (weaponCanBeUnloaded)
        while (weapon.q > 0 && capacity(weapon) > 0 && weapon.t !== -1 && weapon.pid !== PROTO_ID_SOLAR_SCORCHER) {
            const cap = capacity({ pid: weapon.t })
            const box = { pid: weapon.t, n: 1, q: Math.min(weapon.q, cap) }
            weapon.q = weapon.q <= cap ? 0 : weapon.q - cap
            add(box)
        }
        if (removed) {
            add(removed)
        }
    }
    out.hand = hand ? copy(hand) : null
    out.items = items.map(copy)
    return out
}

/** A page entry with CE's defaults: an ammo stack's top box full when not set. */
function normal(e, protos) {
    if (!e) {
        return e
    }
    const p = protos[e.pid]
    const x = { pid: e.pid, n: e.n ?? 1 }
    if (p?.kind === 'ammo') {
        x.q = e.q ?? p.extra.quantity
    } else if (p?.kind === 'weapon') {
        x.q = e.q ?? 0
        x.t = e.t ?? -1
    }
    return x
}

export function describe(c) {
    const e = (x) =>
        `${x.pid}${x.n > 1 ? '×' + x.n : ''}${x.q !== undefined ? `(${x.q}${x.t !== undefined ? ' of ' + x.t : ''})` : ''}`
    return `${c.path} ${e(c.weapon)} in ${c.where === 'hand' ? 'hand' : 'list@' + c.where}, list [${c.items.map(e).join(' ')}]${c.path === 'drag' ? `, drop ${c.items[c.stack].pid} ×${c.boxes}` : ''}${c.combat ? `, combat ${c.ap} AP` : ''}`
}

export function compare(c, r, protos) {
    const label = describe(c)
    if (r.error) {
        return [{ key: 'error', text: `${label}: ${r.error.split('\n')[0]}` }]
    }
    const e = ceReload(c, protos)
    const out = []
    const diff = (key, want, got) => {
        if (JSON.stringify(want) !== JSON.stringify(got)) {
            out.push({ key, text: `${label}: ${key} CE ${JSON.stringify(want)}, DH2 ${JSON.stringify(got)}` })
        }
    }
    diff('hand', normal(e.hand, protos), normal(r.hand, protos))
    diff(
        'inventory',
        e.items.map((x) => normal(x, protos)),
        r.items.map((x) => normal(x, protos)),
    )
    diff('ap', e.ap, r.ap)
    diff('sounds', e.sounds, r.sounds)
    diff('log', e.log, r.log)
    return out
}

// a small seeded generator: the same cases every run
function rng(seed) {
    let s = seed >>> 0
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0
        return s / 2 ** 32
    }
}

/** `weapons`, `ammo`: proto lists; `misc`: pids of other items. */
export function makeCases(n, seed, weapons, ammo, misc) {
    const rand = rng(seed)
    const pick = (a) => a[Math.floor(rand() * a.length)]
    const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1))
    const cases = []
    while (cases.length < n) {
        const wp = pick(weapons)
        const cap = wp.extra.maxAmmo
        const fits = ammo.filter((a) => a.extra.caliber === wp.extra.caliber)
        if (fits.length === 0) {
            continue
        }
        const others = ammo.filter((a) => a.extra.caliber !== wp.extra.caliber)
        const u = rand()
        const path = u < 0.45 ? 'hud' : u < 0.75 ? 'drag' : 'unload'
        const qPick = rand()
        const q = qPick < 0.35 ? 0 : qPick < 0.8 ? int(1, Math.max(1, cap - 1)) : cap
        const t = q === 0 && rand() < 0.3 ? pick([wp.extra.ammoPID ?? -1, ...fits.map((a) => a.pid)]) : pick(fits).pid
        if (path === 'unload' && q === 0) {
            continue // CE offers Unload only for a weapon with rounds (inventory.cc: weaponCanBeUnloaded)
        }
        const items = []
        const used = new Set()
        const box = (a) => {
            used.add(a.pid)
            items.push({ pid: a.pid, n: pick([1, 1, 2, 3, 5]), q: int(1, Math.max(1, a.extra.quantity)) })
        }
        for (let k = int(path === 'drag' ? 1 : 0, 2); k > 0; k--) {
            const a = pick(fits)
            if (!used.has(a.pid)) {
                box(a)
            }
        }
        if (others.length && rand() < 0.5) {
            const a = pick(others)
            if (!used.has(a.pid)) {
                box(a)
            }
        }
        if (rand() < 0.5) {
            items.push({ pid: pick(misc), n: int(1, 3) })
        }
        if (rand() < 0.3) {
            const ow = pick(weapons)
            if (ow.pid !== wp.pid) {
                items.push({ pid: ow.pid, n: 1, q: 0, t: ow.extra.ammoPID ?? -1 })
            }
        }
        // shuffle
        for (let k = items.length - 1; k > 0; k--) {
            const j = Math.floor(rand() * (k + 1))
            ;[items[k], items[j]] = [items[j], items[k]]
        }
        const ammoAt = items.map((x, k) => (fits.some((a) => a.pid === x.pid) ? k : -1)).filter((k) => k >= 0)
        if (path === 'drag' && ammoAt.length === 0) {
            continue
        }
        const inList = path !== 'hud' && rand() < 0.6
        const weapon = { pid: wp.pid, n: inList && rand() < 0.35 ? 2 : 1, q, t }
        // another one of the weapon: empty (the unloaded one joins it, item.cc _item_identical) or
        // with other rounds than this one has (it doesn't stack with it)
        if (path !== 'hud' && rand() < 0.4) {
            const tq = path === 'unload' && rand() < 0.6 ? 0 : int(0, cap)
            if (tq !== q) {
                items.push({ pid: wp.pid, n: 1, q: tq, t })
            }
        }
        const stack = path === 'drag' ? pick(ammoAt) : -1
        cases.push({
            path,
            weapon,
            where: inList ? int(0, items.length) : 'hand',
            items,
            stack,
            boxes: path === 'drag' ? int(1, items[stack].n) : 0,
            combat: path === 'hud' && rand() < 0.5,
            ap: int(0, 4),
        })
    }
    return cases
}

export function loadProtos(data) {
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    const items = Object.values(pro.items).filter((p) => p && p.extra)
    const protos = {}
    const weapons = []
    const ammo = []
    const misc = []
    for (const p of items) {
        // proto.h ITEM_TYPE_WEAPON 3, ITEM_TYPE_AMMO 4, ITEM_TYPE_DRUG 2
        if (p.extra.subType === 3) {
            protos[p.pid] = { kind: 'weapon', extra: p.extra }
            if (p.extra.maxAmmo > 0 && p.pid !== PROTO_ID_SOLAR_SCORCHER) {
                weapons.push(p)
            }
        } else if (p.extra.subType === 4) {
            protos[p.pid] = { kind: 'ammo', extra: p.extra }
            ammo.push(p)
        } else {
            protos[p.pid] = { kind: 'other', extra: p.extra }
            if (p.extra.subType === 2) {
                misc.push(p.pid)
            }
        }
    }
    return { protos, weapons, ammo, misc }
}

async function main() {
    const args = process.argv.slice(2)
    const arg = (name, d) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : d
    }
    const n = Number(arg('--cases', 400))
    const seed = Number(arg('--seed', 1))
    const port = Number(arg('--port', 8186))
    const { dataDir, startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const data = dataDir(root, arg('--data', process.env.AUTOCHECK_DATA))
    const { protos, weapons, ammo, misc } = loadProtos(data)
    const cases = makeCases(n, seed, weapons, ammo, misc.slice(0, 12))
    const t0 = Date.now()
    const server = await startServer(root, data, port)
    let session = null
    const results = []
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        for (let i = 0; i < cases.length; i += 100) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.reloadTry(cs), cases.slice(i, i + 100)),
                600000,
                'reloadTry',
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
                for (const f of g.slice(1, 8)) {
                    console.log(`    ${f.text}`)
                }
            }
        }
    }
    if (session?.errors?.length) {
        console.log(`page errors: ${session.errors.slice(0, 5).join(' | ')}`)
    }
    const by = (p) => cases.filter((c) => c.path === p).length
    console.log(
        `reloadcheck: ${results.filter((r) => !r.error).length}/${n} (${by('hud')} HUD, ${by('drag')} drag, ${by('unload')} unload; seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
