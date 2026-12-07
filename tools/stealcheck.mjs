// npm run stealcheck — stealing and planting against fallout2-ce. Seeded cases through
// dh2check.stealTry (src/stealcheck.ts → skillUse.ts performSteal): the dude or a critter steals or
// plants a proto item from / on a proto critter, with the steal count, both rotations, knocked-down /
// out flags, Pickpocket, a party-member target, criticals allowed or not, and a seeded d100 stream.
// Expected, per CE skill.cc skillsPerformStealing (with actions.cc _is_hit_from_front, item.cc
// itemGetSize and random.cc randomRoll / randomTranslateRoll): caught or not.
//
//   node tools/stealcheck.mjs [--cases N] [--seed S] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

export const DAM_KNOCKED_OUT = 0x01
export const DAM_KNOCKED_DOWN = 0x02
const ROLL_CRITICAL_FAILURE = 0
const ROLL_FAILURE = 1
const ROLL_SUCCESS = 2
const ROLL_CRITICAL_SUCCESS = 3

/** actions.cc _is_hit_from_front. */
export function ceFromFront(thiefRot, targetRot) {
    const diff = Math.abs(thiefRot - targetRot)
    return diff !== 0 && diff !== 1 && diff !== 5
}

/** random.cc randomRoll + randomTranslateRoll, the d100 values taken from `draw()`. */
export function ceRoll(difficulty, critMod, criticals, draw) {
    const delta = difficulty - draw()
    if (delta < 0) {
        return criticals && draw() <= Math.trunc(-delta / 10) ? ROLL_CRITICAL_FAILURE : ROLL_FAILURE
    }
    return criticals && draw() <= Math.trunc(delta / 10) + critMod ? ROLL_CRITICAL_SUCCESS : ROLL_SUCCESS
}

/** skill.cc skillsPerformStealing: caught or not. `f` the facts: isDude, pickpocket, size, thiefRot,
 *  targetRot, results, count, thiefSteal, targetSteal, crit, party, criticals, dice. */
export function ceSteal(f) {
    let mod = -f.count + 1
    if (!f.isDude || !f.pickpocket) {
        mod -= 4 * f.size
        if (ceFromFront(f.thiefRot, f.targetRot)) {
            mod -= 25
        }
    }
    if ((f.results & (DAM_KNOCKED_OUT | DAM_KNOCKED_DOWN)) !== 0) {
        mod += 20
    }
    const chance = Math.min(95, mod + f.thiefSteal)
    let n = 0
    const draw = () => f.dice[n++]
    const steal = f.isDude && f.party ? ROLL_CRITICAL_SUCCESS : ceRoll(chance, f.crit, f.criticals, draw)
    let catchRoll
    if (steal === ROLL_CRITICAL_SUCCESS) {
        catchRoll = ROLL_CRITICAL_FAILURE
    } else if (steal === ROLL_CRITICAL_FAILURE) {
        catchRoll = ROLL_SUCCESS
    } else {
        // the target is always a critter here (inventory.cc inventoryOpenStealing: _gIsSteal)
        catchRoll = ceRoll(f.targetSteal - mod, 0, f.criticals, draw)
    }
    return catchRoll === ROLL_SUCCESS || catchRoll === ROLL_CRITICAL_SUCCESS
}

export function makeCases(critterPids, itemPids, n, seed) {
    const d = dice(seed)
    const cases = []
    for (let i = 0; i < n; i++) {
        const dude = d.chance(0.8)
        cases.push({
            thief: dude ? -1 : d.pick(critterPids),
            target: d.pick(critterPids),
            item: d.pick(itemPids),
            count: d.int(1, 12),
            thiefRot: d.int(0, 5),
            targetRot: d.int(0, 5),
            results: d.pick([0, 0, 0, DAM_KNOCKED_DOWN, DAM_KNOCKED_OUT]),
            pickpocket: d.chance(0.3),
            party: d.chance(0.15),
            day: d.chance(0.7),
            planting: d.chance(0.3),
            seed: d.int(1, 0x7ffffffe),
        })
    }
    return cases
}

export function compare(c, r, sizeOf) {
    if (r.error) {
        return [{ key: 'error', text: r.error.split('\n')[0] }]
    }
    const out = []
    const size = sizeOf(c.item)
    if (r.size !== size) {
        out.push({ key: 'item size', text: `item ${c.item}: proto ${size}, DH2 ${r.size}` })
    }
    const f = {
        isDude: c.thief === -1,
        pickpocket: c.pickpocket,
        size,
        thiefRot: c.thiefRot,
        targetRot: c.targetRot,
        results: c.results,
        count: c.count,
        thiefSteal: r.thiefSteal,
        targetSteal: r.targetSteal,
        crit: r.crit,
        party: c.party,
        criticals: c.day,
        dice: r.dice,
    }
    const want = ceSteal(f)
    if (r.caught !== want) {
        const who = c.thief === -1 ? `the dude${c.pickpocket ? ' (Pickpocket)' : ''}` : `critter ${c.thief}`
        out.push({
            key: `caught ${c.planting ? 'planting' : 'stealing'}`,
            text: `${who} → ${c.target}${c.party ? ' (party)' : ''}, item ${c.item} size ${size}, count ${c.count}, rot ${c.thiefRot}/${c.targetRot}, results ${c.results}, steal ${r.thiefSteal}/${r.targetSteal}, crit ${r.crit}, day ${c.day}, dice ${r.dice}: CE ${want}, DH2 ${r.caught}`,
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
    const sizes = new Map(
        Object.values(pro.items)
            .filter(Boolean)
            .map((p) => [p.pid, p.extra?.size ?? 0]),
    )
    const sizeOf = (pid) => sizes.get(pid & 0xffffff) ?? 0
    const itemPids = [...sizes.keys()]
    const critterPids = Object.values(pro.critters)
        .filter((p) => p?.extra?.baseStats && p.pid !== 0)
        .map((p) => (0x1000000 | p.pid) >>> 0)
    const cases = makeCases(critterPids, itemPids, n, seed)
    const t0 = Date.now()
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const port = Number(process.env.STEALCHECK_PORT || 8177)
    const server = await startServer(root, data, port)
    let session = null
    const results = []
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        for (let i = 0; i < cases.length; i += 500) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.stealTry(cs), cases.slice(i, i + 500)),
                180000,
                'stealTry',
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
    let caught = 0
    for (const r of results) {
        caught += r.caught ? 1 : 0
        for (const f of compare(cases[r.case], r, sizeOf)) {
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
        `stealcheck: ${results.filter((r) => !r.error).length}/${n} cases (seed ${seed}, ${caught} caught) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
