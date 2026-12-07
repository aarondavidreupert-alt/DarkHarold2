// npm run turncheck — combat turns against fallout2-ce. Seeded fake combats (dh2check.turnTry,
// src/turncheck.ts): the dude and up to three critters, AP spent, injury flags, the dude's HtH Evade /
// Bonus Move and hands, whose turn. Expected, per CE:
//   - combat.cc _combat_set_move_all: every combatant (the dude, a hostile critter) gets
//     STAT_MAXIMUM_ACTION_POINTS at a round's start; _combat_turn: the dude's free move is
//     2 × the Bonus Move rank;
//   - stat.cc critterGetStat(STAT_ARMOR_CLASS): in combat, a critter whose turn it is not adds its
//     AP; the dude with HtH Evade and no weapon (an item whose weaponGetAnimationCode is not
//     WEAPON_ANIMATION_NONE) in either hand adds it twice plus Unarmed / 12;
//   - combat.cc _combat_turn: DAM_KNOCKED_OUT, DAM_DEAD or DAM_LOSE_TURN skip the turn, and
//     DAM_LOSE_TURN is cleared.
//
//   node tools/turncheck.mjs [--cases N] [--seed S] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

export const DAM_KNOCKED_OUT = 0x01
export const DAM_KNOCKED_DOWN = 0x02
export const DAM_DEAD = 0x80
export const DAM_LOSE_TURN = 0x8000

/** stat.cc critterGetStat(STAT_ARMOR_CLASS)'s combat part. `animCode(pid)` a weapon's animation code
 *  (null: not a weapon). */
export function ceApAC({ isDude, ap, whoseTurn, hthEvade, hands, unarmed }, animCode) {
    if (whoseTurn) {
        return 0
    }
    let mult = 1
    let evade = 0
    if (isDude && hthEvade) {
        // critterGetItem2 (the right hand) first, then critterGetItem1
        const armed = (pid) => pid >= 0 && (animCode(pid) ?? 0) !== 0
        if (!armed(hands[1]) && !armed(hands[0])) {
            mult = 2
            evade = Math.trunc(unarmed / 12)
        }
    }
    return evade + ap * mult
}

/** combat.cc _combat_turn's head: [skipped, the flags after]. */
export function ceTurnSkip(results) {
    if ((results & (DAM_KNOCKED_OUT | DAM_DEAD | DAM_LOSE_TURN)) !== 0) {
        return [true, (results & ~DAM_LOSE_TURN) >>> 0]
    }
    return [false, results >>> 0]
}

export function makeCases(critterPids, weaponPids, n, seed) {
    const d = dice(seed)
    const cases = []
    for (let i = 0; i < n; i++) {
        const critters = [{ pid: -1, spent: d.int(0, 12), results: 0, hostile: true }]
        for (let k = d.int(1, 3); k > 0; k--) {
            critters.push({ pid: d.pick(critterPids), spent: d.int(0, 12), results: 0, hostile: d.chance(0.7) })
        }
        for (const c of critters) {
            const r = d.int(0, 5)
            c.results = [0, 0, DAM_KNOCKED_OUT, DAM_KNOCKED_DOWN, DAM_LOSE_TURN, DAM_LOSE_TURN | DAM_KNOCKED_DOWN][r]
        }
        const perks = []
        if (d.chance(0.6)) {
            perks.push('HtH Evade')
        }
        for (let r = d.int(0, 2); r > 0; r--) {
            perks.push('Bonus Move')
        }
        const hand = () => (d.chance(0.4) ? -1 : d.pick(weaponPids))
        cases.push({ critters, perks, hands: [hand(), hand()], whoseTurn: d.int(0, critters.length - 1) })
    }
    return cases
}

export function compare(c, r, animCode) {
    if (r.error) {
        return [{ key: 'error', text: r.error.split('\n')[0] }]
    }
    const out = []
    const desc = (k) => (k === 0 ? 'the dude' : `critter ${k} (${c.critters[k].hostile ? 'hostile' : 'not hostile'})`)
    c.critters.forEach((m, k) => {
        const combatant = k === 0 || m.hostile
        const apRound = combatant ? r.maxAP[k] : 0
        if (r.apAfterRound[k] !== apRound) {
            out.push({ key: 'AP at the round start', text: `${desc(k)}: CE ${apRound}, DH2 ${r.apAfterRound[k]}` })
        }
        const ap = Math.max(0, apRound - m.spent)
        const want = ceApAC(
            {
                isDude: k === 0,
                ap,
                whoseTurn: c.whoseTurn === k,
                hthEvade: k === 0 && c.perks.includes('HtH Evade'),
                hands: c.hands,
                unarmed: r.unarmed,
            },
            animCode,
        )
        if (r.ac[k] !== want) {
            const hands = c.hands.map((p) => (p < 0 ? '-' : `${p} (anim ${animCode(p)})`)).join(', ')
            out.push({
                key: `AC from AP${k === 0 && c.perks.includes('HtH Evade') ? ' (HtH Evade)' : ''}`,
                text: `${desc(k)} ap ${ap}, hands ${hands}, unarmed ${r.unarmed}, turn ${c.whoseTurn}: CE ${want}, DH2 ${r.ac[k]}`,
            })
        }
        const [skip, after] = ceTurnSkip(m.results)
        if (r.skipped[k] !== skip || r.resultsAfter[k] !== after) {
            out.push({
                key: 'turn skipped',
                text: `${desc(k)} results 0x${m.results.toString(16)}: CE ${skip} 0x${after.toString(16)}, DH2 ${r.skipped[k]} 0x${r.resultsAfter[k].toString(16)}`,
            })
        }
    })
    const free = 2 * c.perks.filter((p) => p === 'Bonus Move').length
    if (r.freeMove !== free) {
        out.push({ key: 'free move', text: `Bonus Move ×${free / 2}: CE ${free}, DH2 ${r.freeMove}` })
    }
    return out
}

async function main() {
    const args = process.argv.slice(2)
    const opt = (name, def) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : def
    }
    const n = Number(opt('--cases', 2000))
    const seed = Number(opt('--seed', 1))
    const root = path.join(here, '..')
    const data = dataDir(root, undefined)
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    const weapons = new Map(
        Object.values(pro.items)
            .filter((p) => p?.extra?.subType === 3)
            .map((p) => [p.pid, p.extra.animCode ?? 0]),
    )
    const animCode = (pid) => (weapons.has(pid) ? weapons.get(pid) : null)
    const critterPids = Object.values(pro.critters)
        .filter((p) => p?.extra?.baseStats)
        .map((p) => (0x1000000 | p.pid) >>> 0)
    const weaponPids = [...weapons.keys()]
    const cases = makeCases(critterPids, weaponPids, n, seed)
    const t0 = Date.now()
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const port = Number(process.env.TURNCHECK_PORT || 8176)
    const server = await startServer(root, data, port)
    let session = null
    const results = []
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        for (let i = 0; i < cases.length; i += 500) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.turnTry(cs), cases.slice(i, i + 500)),
                180000,
                'turnTry',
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
        for (const f of compare(cases[r.case], r, animCode)) {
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
        `turncheck: ${results.filter((r) => !r.error).length}/${n} cases (seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
