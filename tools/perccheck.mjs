// npm run perccheck — perception against fallout2-ce. Seeded cases (dh2check.percTry, src/perccheck.ts)
// put an observer and a target (the dude or a critter) near the dude:
//   - combat_ai.cc isWithinPerception: the distance is object.cc objectGetDistanceBetween (the tile
//     distance, one less for each OBJECT_MULTIHEX object, not below 0); facing the target
//     (actions.cc _can_see: |rotation − tileGetRotationTo| is 0, 1 or 5) it sees PER × 5, halved for
//     OBJECT_TRANS_GLASS (an active Stealth Boy), for the dude sneaking with Sneak working (dudeIsSneaking)
//     a quarter and one less above 120 Sneak, sneaking without (DUDE_STATE_SNEAKING) two thirds; else it
//     hears PER × 2 in combat, PER outside, with the same sneaking cuts (no Stealth Boy);
//   - interpreter_extra.cc opObjectCanHearObject: the same elevation, then isWithinPerception.
// PER and Sneak are DH2's (npm run perkcheck / skillcheck check them).
//
//   node tools/perccheck.mjs [--cases N] [--seed S] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'
import { tileDistance, tileGetRotationTo } from './burstcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

/** object.cc objectGetDistanceBetween. */
export function objectDistance(c) {
    let d = tileDistance(c.observerTile, c.targetTile)
    if (c.observerMultihex) {
        d -= 1
    }
    if (c.targetMultihex) {
        d -= 1
    }
    return Math.max(0, d)
}

/** actions.cc _can_see. */
export function canSee(rotation, from, to) {
    const diff = Math.abs(rotation - tileGetRotationTo(from, to))
    return diff === 0 || diff === 1 || diff === 5
}

/** combat_ai.cc isWithinPerception; `f` the facts {per, sneak}. */
export function ceWithin(c, f) {
    const distance = objectDistance(c)
    const dude = c.target === 'dude'
    const sneakCut = (max) => {
        if (!dude) {
            return max
        }
        if (c.sneaking && c.sneakWorking) {
            max = Math.trunc(max / 4)
            if (f.sneak > 120) {
                max -= 1
            }
        } else if (c.sneaking) {
            max = Math.trunc((max * 2) / 3)
        }
        return max
    }
    if (canSee(c.rotation, c.observerTile, c.targetTile)) {
        let max = f.per * 5
        if (c.stealth) {
            max = Math.trunc(max / 2)
        }
        if (distance <= sneakCut(max)) {
            return true
        }
    }
    return distance <= sneakCut(c.inCombat ? f.per * 2 : f.per)
}

/** opObjectCanHearObject. */
export function ceHear(c, f) {
    return !c.otherElevation && ceWithin(c, f) ? 1 : 0
}

export function makeCases(pids, center, n, seed) {
    const d = dice(seed)
    const near = (r) => {
        const x = (center % 200) + d.int(-r, r)
        const y = Math.trunc(center / 200) + d.int(-r, r)
        return Math.min(199, Math.max(0, y)) * 200 + Math.min(199, Math.max(0, x))
    }
    const cases = []
    for (let i = 0; i < n; i++) {
        const observerTile = near(20)
        const r = d.pick([3, 8, 15, 30])
        let targetTile = near(r)
        if (targetTile === observerTile) {
            targetTile = observerTile + 1
        }
        cases.push({
            observer: d.pick(pids),
            observerTile,
            rotation: d.int(0, 5),
            per: d.int(1, 10),
            observerMultihex: d.chance(0.15),
            target: d.chance(0.6) ? 'dude' : d.pick(pids),
            targetTile,
            targetMultihex: d.chance(0.15),
            otherElevation: d.chance(0.1),
            stealth: d.chance(0.2),
            sneaking: d.chance(0.4),
            sneakWorking: d.chance(0.5),
            sneak: d.pick([d.int(0, 60), d.int(100, 160)]),
            inCombat: d.chance(0.4),
        })
    }
    return cases
}

export function compare(c, r) {
    if (r.error) {
        return [{ key: 'error', text: r.error.split('\n')[0] }]
    }
    const out = []
    const label = `${c.target === 'dude' ? 'dude' : 'critter'} at ${c.targetTile} from ${c.observerTile} (rot ${c.rotation}, PER ${r.facts.per}, distance ${objectDistance(c)}${c.observerMultihex ? ', observer multihex' : ''}${c.targetMultihex ? ', target multihex' : ''}${c.stealth ? ', stealth' : ''}${c.sneaking ? (c.sneakWorking ? ', sneaking' : ', sneak failing') : ''}${c.inCombat ? ', combat' : ''})`
    const within = ceWithin(c, r.facts)
    if (r.within !== within) {
        out.push({ key: 'isWithinPerception', text: `${label}: DH2 ${r.within}, CE ${within}` })
    }
    const hear = ceHear(c, r.facts)
    if (r.hear !== hear) {
        out.push({
            key: 'obj_can_hear_obj',
            text: `${label}${c.otherElevation ? ' elevation +1' : ''}: DH2 ${r.hear}, CE ${hear}`,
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
    const pids = Object.values(pro.critters)
        .filter((p) => p?.extra?.baseStats)
        .map((p) => (0x1000000 | p.pid) >>> 0)
    const t0 = Date.now()
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const port = Number(process.env.PERCCHECK_PORT || 8169)
    const server = await startServer(root, data, port)
    let session = null
    const results = []
    let cases = []
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        const p = await session.page.evaluate(() => window.globalState.player.position)
        cases = makeCases(pids, p.y * 200 + p.x, n, seed)
        for (let i = 0; i < cases.length; i += 300) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.percTry(cs), cases.slice(i, i + 300)),
                180000,
                'percTry',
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
    console.log(
        `perccheck: ${results.filter((r) => !r.error).length}/${n} cases (seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
