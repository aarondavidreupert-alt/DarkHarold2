// npm run trapcheck — setting an explosive's timer against fallout2-ce. Seeded cases through
// dh2check.trapTry (src/trapcheck.ts): dynamite or plastic explosives (one or a stack) in the player's
// hand or inventory list, maybe already ticking, used from the interface bar or the inventory window,
// the Set Timer window answering 10–180 seconds or Cancel, the Traps roll forced (or Demolition Expert,
// or a party member better at Traps). The expected outcome follows CE:
//   - proto_instance.cc _obj_use_explosive: "The timer is already ticking" (590) for a queued one,
//     else _inven_set_timer; "You set the timer" (589), explosiveActivate (51 → 206, 85 → 209), the
//     roll (none with PERK_DEMOLITION_EXPERT; skill.cc skillRoll at Traps + 0, a party member best at
//     it rolling), EVENT_TYPE_EXPLOSION at 10 × seconds, a failure at half (EXPLOSION_FAILURE), a
//     critical failure at 0 — and it returns 2 whatever happened, Cancel included;
//   - proto_instance.cc _obj_use_item (the interface bar): rc 2 takes it out of the hand
//     (itemRemove + itemReplace: the hand takes an identical one from the list — none for a queued
//     one) and puts it at the owner's feet (_obj_connect, _protinstTestDroppedExplosive);
//   - inventory.cc GAME_MOUSE_ACTION_MENU_ITEM_USE (the inventory window): one taken off the list
//     (itemRemove: one of a stack splits off), used, added back (itemAdd: an identical stack, else the
//     end of the list; a queued one is never identical); one in a hand stays there;
//   - queue.cc explosionFailureEventProcess ("Due to your inept handling…", misc.msg 4000) and
//     _queue_do_explosion_ for the delay-0 failure: the explosive goes off (the damage: dynamite
//     30–50, plastic 40–80, +10 with Demolition Expert — CE looks it up with the armed pid and finds
//     nothing; DH2 uses the explosive's own range, see src/object/Obj.ts explosiveGetDamage).
//
//   npm run trapcheck -- [--cases 300] [--seed 1] [--port 8187] [--json] [--verbose]
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')

const ACTIVE = { 51: 206, 85: 209 }
const DAMAGE = { 51: [30, 50], 85: [40, 80] }

/** CE's outcome. `r` is what the page saw: the roll results it forced (the case's), Traps values. */
export function ceTrap(c, r) {
    const msg = (k) => r.msgs?.[k] ?? ''
    const out = { log: [], rolls: [], exploded: [], places: null, list: null }
    // the list as the page lays it out: a drug, a spare, then the explosive (list)
    const list = []
    if (c.other) {
        list.push({ pid: c.other, n: 1 })
    }
    const ex = { pid: c.armed ? ACTIVE[c.pid] : c.pid, n: c.where === 'hand' ? 1 : c.n, event: null, explosive: true }
    if (c.armed) {
        ex.event = { ticks: 1200, failure: false }
    }
    if (c.spare) {
        list.push({ pid: c.pid, n: 1, event: null, explosive: true })
    }
    let hand = null
    if (c.where === 'hand') {
        hand = ex
    } else {
        list.push(ex)
    }
    let ground = null
    let gone = false
    const identical = (a, b) => a.pid === b.pid && !a.event && !b.event
    const removeOne = (e) => {
        const i = list.indexOf(e)
        if (i < 0) {
            return e
        }
        if (e.n > 1) {
            e.n -= 1
            return { ...e, n: 1 }
        }
        list.splice(i, 1)
        return e
    }
    const add = (e) => {
        const at = list.find((x) => identical(x, e))
        if (at) {
            at.n += e.n
        } else {
            list.push(e)
        }
    }

    // proto_instance.cc _obj_use_explosive on `one`
    const useExplosive = (one) => {
        if (one.event) {
            out.log.push(msg('proto:590'))
            return
        }
        if (c.seconds === -1) {
            return
        }
        out.log.push(msg('proto:589'))
        one.pid = ACTIVE[one.pid]
        let delay = 10 * c.seconds
        let roll = 'S'
        if (!c.demolition) {
            // skill.cc skillRoll(gDude, SKILL_TRAPS, 0): the party member best at Traps, if it is its best
            const helperRolls = c.helper > 0 && r.helperTraps > r.userTraps && r.helperBest === 'Traps'
            out.rolls.push({ chance: helperRolls ? r.helperTraps : r.userTraps, player: !helperRolls })
            roll = c.roll ?? r.freeRoll ?? 'S'
        }
        if (roll === 'X') {
            delay = 0
            one.event = { ticks: 0, failure: true }
        } else if (roll === 'F') {
            delay = Math.trunc(delay / 2)
            one.event = { ticks: delay, failure: true }
        } else {
            one.event = { ticks: delay, failure: false }
        }
    }

    if (c.path === 'hand') {
        // _obj_use_item: rc 2 — out of the hand (itemReplace refills it), at the owner's feet
        useExplosive(ex)
        hand = null
        const spare = list.find((x) => identical(x, ex))
        if (spare) {
            const one = removeOne(spare)
            hand = one
        }
        ground = ex
    } else {
        // inventory.cc ITEM_USE: taken off the list (one of a stack), used, added back
        if (hand === ex) {
            useExplosive(ex)
        } else {
            const one = removeOne(ex)
            useExplosive(one)
            add(one)
        }
    }
    // the delay-0 failure goes off at once (queue.cc explosionFailureEventProcess)
    for (const e of [hand, ground, ...list]) {
        if (e && e.event && e.event.ticks === 0 && e.event.failure) {
            out.log.push(msg('misc:4000'))
            const [min, max] = DAMAGE[e.pid === 206 ? 51 : 85]
            const bonus = c.demolition ? 10 : 0
            out.exploded.push({ pid: e.pid, min: min + bonus, max: max + bonus })
            if (e === hand) {
                hand = null
            } else if (e === ground) {
                ground = null
            } else {
                list.splice(list.indexOf(e), 1)
            }
            gone = true
        }
    }
    const places = []
    const place = (e, at) => {
        const p = { pid: e.pid, n: e.n, at }
        if (e.event) {
            p.event = { ...e.event }
        }
        places.push(p)
    }
    if (hand) {
        place(hand, 'hand')
    }
    list.forEach((e, k) => {
        if (e.explosive) {
            place(e, 'list:' + k)
        }
    })
    if (ground) {
        place(ground, 'ground')
    }
    out.places = places
    out.list = list.map((e) => ({ pid: e.pid, n: e.n }))
    out.gone = gone
    return out
}

export function describe(c) {
    return `${c.path === 'hand' ? 'bar' : 'inventory'}: ${c.armed ? 'ticking ' : ''}${c.pid}${c.n > 1 && c.where === 'list' ? '×' + c.n : ''} in ${c.where}, timer ${c.seconds}, roll ${c.roll ?? '?'}${c.demolition ? ', Demolition Expert' : ''}${c.helper ? `, helper +${c.helper}` : ''}${c.spare ? ', spare' : ''}${c.other ? ', drug' : ''}`
}

export function compare(c, r) {
    const label = describe(c)
    if (r.error) {
        return [{ key: 'error', text: `${label}: ${r.error.split('\n')[0]}` }]
    }
    // a free roll: CE's dice are the page's
    const e = ceTrap(c, { ...r, freeRoll: undefined })
    const out = []
    const diff = (key, want, got) => {
        if (JSON.stringify(want) !== JSON.stringify(got)) {
            out.push({ key, text: `${label}: ${key} CE ${JSON.stringify(want)}, DH2 ${JSON.stringify(got)}` })
        }
    }
    diff('log', e.log, r.log)
    diff('rolls', e.rolls, r.rolls)
    const norm = (ps) =>
        (ps ?? []).map((p) =>
            p.event ? { ...p, event: { failure: p.event.failure, ticks: Math.round(p.event.ticks / 10) } } : p,
        )
    diff('places', norm(e.places), norm(r.places))
    diff('list', e.list, r.list)
    diff('exploded', e.exploded, r.exploded)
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
    const cases = []
    for (let i = 0; i < n; i++) {
        const where = rand() < 0.5 ? 'hand' : 'list'
        const x = rand()
        const armed = rand() < 0.15
        cases.push({
            pid: pick([51, 85]),
            armed,
            n: armed ? 1 : pick([1, 1, 2, 3]), // (queued items never stack: item.cc _item_identical)
            where,
            path: where === 'hand' && rand() < 0.6 ? 'hand' : 'inventory',
            seconds: rand() < 0.1 ? -1 : 10 * (1 + Math.floor(rand() * 18)),
            roll: x < 0.35 ? 'S' : x < 0.65 ? 'F' : x < 0.75 ? 'C' : x < 0.9 ? 'X' : 'S',
            demolition: rand() < 0.15,
            helper: rand() < 0.2 ? pick([5, 40]) : 0,
            spare: where === 'hand' && rand() < 0.5, // (in the list it would be the stack itself)
            other: rand() < 0.4 ? 40 : 0,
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
    const n = Number(arg('--cases', 300))
    const seed = Number(arg('--seed', 1))
    const port = Number(arg('--port', 8187))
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
        for (let i = 0; i < cases.length; i += 100) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.trapTry(cs), cases.slice(i, i + 100)),
                600000,
                'trapTry',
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
        `trapcheck: ${results.filter((r) => !r.error).length}/${n} uses (seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
