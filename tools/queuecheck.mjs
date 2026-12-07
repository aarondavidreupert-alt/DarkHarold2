// npm run queuecheck — the timed event queue against fallout2-ce. Seeded cases through
// dh2check.queueTry (src/queuecheck.ts): events on four owners, the clock moved in steps by
// game_time_advance, by another clock jump (a book, First Aid, travel: gameTick.ts processTimeJump) or
// by a rest (moveClock + queueProcessEvents); an
// event that runs may take its owner's events off the queue, add events or stop the processing.
// Expected, per CE:
//   - queue.cc queueAddEvent: the event's time is now + delay, queued after every event of the same or
//     an earlier time;
//   - queue.cc queueProcessEvents: the head runs while its time has come, events added meanwhile
//     included, until a handler returns 1; queueRemoveEvents takes all the owner's events off;
//   - interpreter_extra.cc opGameTimeAdvance: a day at a time (gameTimeAddTicks + queueProcessEvents),
//     then the rest; another jump (proto_instance.cc's book, skill.cc's First Aid, combat.cc's round,
//     worldmap.cc wmGameTimeIncrement) and pipboy.cc's rest: the clock moved, then queueProcessEvents.
//
//   node tools/queuecheck.mjs [--cases N] [--seed S] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

export const TICKS_PER_DAY = 864000

/** queue.cc as a case drives it: which events run (id, game time) and which are left. */
export function ceQueue(c) {
    let time = c.start
    let list = [] // { time, id, owner }, kept as queueAddEvent keeps it
    const ran = []
    const add = (e) => {
        const node = { time: time + e.delay, id: e.id, owner: e.owner }
        let k = 0
        while (k < list.length && !(node.time < list[k].time)) {
            k++
        }
        list.splice(k, 0, node)
    }
    const process = () => {
        let stop = false
        while (list.length && !(time < list[0].time) && !stop) {
            const node = list.shift()
            ran.push({ id: node.id, time })
            const a = c.actions[node.id]
            if (!a) {
                continue
            }
            if (a.removeOwner !== undefined) {
                list = list.filter((n) => n.owner !== a.removeOwner)
            }
            for (const n of a.add ?? []) {
                add(n)
            }
            stop = !!a.bail
        }
    }
    c.events.forEach(add)
    for (const step of c.steps) {
        if (c.mode === 'advance') {
            const days = Math.trunc(step / TICKS_PER_DAY)
            for (let d = 0; d < days; d++) {
                time += TICKS_PER_DAY
                process()
            }
            time += step % TICKS_PER_DAY
        } else {
            time += step
        }
        process()
    }
    return { ran, left: list.map((n) => ({ id: n.id, time: n.time })) }
}

export function makeCases(n, seed) {
    const d = dice(seed)
    const cases = []
    for (let i = 0; i < n; i++) {
        let next = 0
        const ev = (maxDelay) => ({ id: next++, owner: d.int(0, 3), delay: d.pick([0, d.int(0, 10), d.int(0, maxDelay)]) })
        const events = []
        for (let k = d.int(1, 8); k > 0; k--) {
            events.push(ev(d.pick([600, 6000, 2 * TICKS_PER_DAY])))
        }
        const actions = {}
        const total = events.length
        for (let id = 0; id < total + 12; id++) {
            if (!d.chance(0.4)) {
                continue
            }
            const a = {}
            if (d.chance(0.2)) {
                a.removeOwner = d.int(0, 3)
            }
            if (d.chance(0.6) && next < 40) {
                a.add = []
                for (let k = d.int(1, 2); k > 0; k--) {
                    a.add.push(ev(d.pick([50, 1200, TICKS_PER_DAY])))
                }
            }
            if (d.chance(0.15)) {
                a.bail = true
            }
            actions[id] = a
        }
        const steps = []
        for (let k = d.int(1, 4); k > 0; k--) {
            steps.push(d.pick([1, d.int(1, 50), d.int(1, 3000), d.int(1, 3) * TICKS_PER_DAY + d.int(0, 5000)]))
        }
        cases.push({
            mode: d.pick(['advance', 'jump', 'rest']),
            start: d.int(1, 40) * TICKS_PER_DAY + d.int(0, TICKS_PER_DAY - 1),
            events,
            actions,
            steps,
        })
    }
    return cases
}

const fmt = (l) => l.map((x) => `${x.id}@${x.time}`).join(' ')

export function compare(c, r) {
    if (r.error) {
        return [{ key: 'error', text: r.error.split('\n')[0] }]
    }
    const want = ceQueue(c)
    const out = []
    const ids = (l) => l.map((x) => x.id).join(' ')
    const head = `${c.mode} from ${c.start}, steps ${c.steps.join(' ')}`
    if (ids(want.ran) !== ids(r.ran)) {
        out.push({ key: `${c.mode}: events run`, text: `${head}: CE ${fmt(want.ran)}, DH2 ${fmt(r.ran)}` })
    } else if (fmt(want.ran) !== fmt(r.ran)) {
        out.push({ key: `${c.mode}: game time an event runs at`, text: `${head}: CE ${fmt(want.ran)}, DH2 ${fmt(r.ran)}` })
    }
    const sorted = (l) => fmt([...l].sort((a, b) => a.time - b.time || a.id - b.id))
    if (sorted(want.left) !== sorted(r.left)) {
        out.push({ key: `${c.mode}: events left`, text: `${head}: CE ${sorted(want.left)}, DH2 ${sorted(r.left)}` })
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
    const critter = Object.values(pro.critters).find((p) => p?.extra?.baseStats && p.pid !== 0)
    const cases = makeCases(n, seed)
    const t0 = Date.now()
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const port = Number(process.env.QUEUECHECK_PORT || 8178)
    const server = await startServer(root, data, port)
    let session = null
    const results = []
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        for (let i = 0; i < cases.length; i += 500) {
            const r = await withTimeout(
                session.page.evaluate(([cs, pid]) => window.dh2check.queueTry(cs, pid), [
                    cases.slice(i, i + 500),
                    (0x1000000 | critter.pid) >>> 0,
                ]),
                180000,
                'queueTry',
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
        for (const f of compare(cases[r.case], r)) {
            count++
            if (!groups.has(f.key)) {
                groups.set(f.key, [])
            }
            groups.get(f.key).push(f.text)
        }
    }
    const keys = [...groups.keys()].sort()
    if (args.includes('--json')) {
        console.log(JSON.stringify(Object.fromEntries(keys.map((k) => [k, groups.get(k)])), null, 1))
    } else {
        for (const k of keys) {
            const g = groups.get(k)
            console.log(`${k}: ${g.length}× — ${g[0]}`)
            if (args.includes('--verbose')) {
                for (const x of g.slice(1, 6)) {
                    console.log(`    ${x}`)
                }
            }
        }
    }
    console.log(
        `queuecheck: ${results.filter((r) => !r.error).length}/${n} cases (seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
