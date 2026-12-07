// npm run seqcheck — the combat sequence against fallout2-ce combat.cc. Seeded cases (dh2check.seqTry,
// src/seqcheck.ts) build a combat list of the dude and proto critters:
//   - round: _combat_sequence — the dead leave the combatants, then the knocked-out and disengaging
//     ones (never the dude), the rest is sorted by _compare_faster (STAT_SEQUENCE, then STAT_LUCK,
//     highest first) and the clock goes on 5 seconds (50 ticks). CE's qsort leaves the order of
//     critters with the same Sequence and Luck to the C library, so the sorted keys are compared, and
//     the set of critters that still act;
//   - init: _combat_sequence_init — the attacker swapped to the front, then the defender, then the
//     dude unless he is one of them; then _critter_set_who_hit_me(attacker, defender) when there is an
//     attacker (to nobody when there is no defender) and _critter_set_who_hit_me(defender, attacker)
//     when there is a defender: set when the second is nobody or on another team, else only when
//     statRoll(first, STAT_INTELLIGENCE, -1) fails (randomBetween(1, 10) above INT − 1) and not both
//     are party members (only the dude is here).
// Sequence and Luck are DH2's (the derived stat is npm run perkcheck's).
//
//   node tools/seqcheck.mjs [--cases N] [--seed S] [--verbose] [--json]
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice, seeded } from './combatcheck.mjs'
import { randomBetween } from '../js/random.js'

const here = path.dirname(fileURLToPath(import.meta.url))

/** _combat_sequence: the keys [Sequence, Luck] of the critters that act next round, sorted, and the set. */
export function ceRound(c, r) {
    const key = (k) => (k === -1 ? [r.dude.seq, r.dude.luk] : [r.facts[k].seq, r.facts[k].luk])
    const acting = c.order.filter((k) => {
        if (k === -1) {
            return true
        }
        const d = c.critters[k]
        return !d.dead && !d.ko && !d.disengaging
    })
    const sorted = acting.map((k) => key(k)).sort((a, b) => b[0] - a[0] || b[1] - a[1])
    return { set: [...acting].sort((a, b) => a - b), keys: sorted, ticks: 50 }
}

/** _combat_sequence_init: the list and both who-hit-me's. */
export function ceInit(c, r) {
    const list = [...c.order]
    let next = 0
    const place = (who) => {
        const i = list.indexOf(who)
        if (i < 0) {
            return
        }
        list[i] = list[next]
        list[next] = who
        next++
    }
    if (c.attacker !== -2) {
        place(c.attacker)
    }
    if (c.defender !== -2) {
        place(c.defender)
    }
    if (c.attacker !== -1 && c.defender !== -1) {
        place(-1)
    }
    const who = {}
    for (const k of c.critters.keys()) {
        who[k] = c.critters[k].prior
    }
    who[-1] = -2 // the page clears the dude's
    const team = (k) => (k === -1 ? r.dude.team : r.facts[k].team)
    const int = (k) => (k === -1 ? r.dude.int : c.critters[k].int)
    seeded(c.seed)
    const setWho = (a1, a2) => {
        if (a2 === -2 || team(a1) !== team(a2)) {
            who[a1] = a2
            return
        }
        const failed = !(randomBetween(1, 10) <= int(a1) - 1)
        // `!objectIsPartyMember(a1) || !objectIsPartyMember(a2)`: only the dude is a party member
        if (failed && !(a1 === -1 && a2 === -1)) {
            who[a1] = a2
        }
    }
    if (c.attacker !== -2) {
        setWho(c.attacker, c.defender)
    }
    if (c.defender !== -2) {
        setWho(c.defender, c.attacker)
    }
    return {
        order: list,
        whoAttacker: c.attacker === -2 ? null : who[c.attacker],
        whoDefender: c.defender === -2 ? null : who[c.defender],
    }
}

export function makeCases(n, seed) {
    const d = dice(seed)
    const cases = []
    for (let i = 0; i < n; i++) {
        const kind = d.chance(0.5) ? 'round' : 'init'
        const count = d.int(1, 9)
        const critters = []
        for (let k = 0; k < count; k++) {
            critters.push({
                per: d.int(1, 10),
                seq: d.int(1, 12),
                luk: d.int(1, 10),
                int: d.int(1, 10),
                team: d.int(0, 3),
                dead: kind === 'round' && d.chance(0.15),
                ko: kind === 'round' && d.chance(0.15),
                disengaging: kind === 'round' && d.chance(0.1),
                prior: d.pick([-2, -2, -1, d.int(0, count - 1)]),
            })
        }
        const order = [-1, ...critters.keys()]
        for (let k = order.length - 1; k > 0; k--) {
            const j = d.int(0, k)
            ;[order[k], order[j]] = [order[j], order[k]]
        }
        const role = () => d.pick([-2, -1, d.int(0, count - 1), d.int(0, count - 1)])
        let attacker = role()
        let defender = role()
        if (attacker === defender && attacker !== -2) {
            defender = -2
        }
        cases.push({ kind, seed: d.int(1, 2 ** 30), critters, order, attacker, defender })
    }
    return cases
}

export function compare(c, r) {
    if (r.error) {
        return [{ key: 'error', text: r.error.split('\n')[0] }]
    }
    const out = []
    if (c.kind === 'round') {
        const exp = ceRound(c, r)
        const key = (k) => (k === -1 ? [r.dude.seq, r.dude.luk] : [r.facts[k].seq, r.facts[k].luk])
        const set = [...r.order].sort((a, b) => a - b)
        const label = `round of ${c.order.length}`
        if (JSON.stringify(set) !== JSON.stringify(exp.set)) {
            out.push({
                key: 'round: who acts',
                text: `${label}: DH2 ${JSON.stringify(set)}, CE ${JSON.stringify(exp.set)}`,
            })
        }
        const keys = r.order.map(key)
        if (JSON.stringify(keys) !== JSON.stringify(exp.keys)) {
            out.push({
                key: 'round: order',
                text: `${label}: DH2 ${JSON.stringify(keys)}, CE ${JSON.stringify(exp.keys)}`,
            })
        }
        if (r.ticks !== exp.ticks) {
            out.push({ key: 'round: clock', text: `${label}: DH2 +${r.ticks}, CE +${exp.ticks}` })
        }
    } else {
        const exp = ceInit(c, r)
        const label = `init attacker ${c.attacker} defender ${c.defender} of ${JSON.stringify(c.order)}`
        for (const k of ['order', 'whoAttacker', 'whoDefender']) {
            const a = JSON.stringify(r[k])
            const b = JSON.stringify(exp[k])
            if (a !== b) {
                out.push({ key: `init: ${k}`, text: `${label}: DH2 ${a}, CE ${b}` })
            }
        }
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
    const cases = makeCases(n, seed)
    const t0 = Date.now()
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const port = Number(process.env.SEQCHECK_PORT || 8166)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    const results = []
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        for (let i = 0; i < cases.length; i += 300) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.seqTry(cs), cases.slice(i, i + 300)),
                180000,
                'seqTry',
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
    const kinds = (k) => cases.filter((c) => c.kind === k).length
    console.log(
        `seqcheck: ${results.filter((r) => !r.error).length}/${n} cases (${kinds('round')} rounds, ${kinds('init')} first rounds; seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
