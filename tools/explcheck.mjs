// npm run explcheck — explosions against fallout2-ce. Seeded cases put critters around a free centre
// tile (dh2check.explTry, src/explcheck.ts) and compare:
//   - combat (grenades, rockets, DAM_EXPLODE): combat.cc _compute_explosion_on_extras — the explosion
//     tile (the defender of a hit, else the attack's tile; the attacker for DAM_EXPLODE), the ring walk
//     (radius 1 up from the tile north-east of the centre, rotation from south-east, one turn every
//     `radius` tiles; to explosionGetMaxTargets 6 extras, radius 2 for a grenade, 3 otherwise),
//     _obj_blocking_at on each ring tile without the centre critter, a live critter that is not
//     SHOOT_THRU and has a line of fire to the centre: the attacker takes a round itself (DAM_HIT
//     cleared, attackComputeDamage(1, 2), then DAM_HIT | DAM_BACKWASH set), any other one not yet an
//     extra becomes one with attackComputeDamage(1, 2) on its own attack;
//   - script (dynamite, plastic explosives): actions.cc actionExplode — the critter on the tile
//     (_obj_blocking_at, dead ones dropped), the ring walk at the rocket radius without damage, then
//     _compute_explosion_damage for each in that order: randomBetween(min, max) − explosion DT, − DR%,
//     not below 0.
// The line of fire is DH2's (combatIsShotBlocked, compared with CE by npm run combatcheck), as are the
// critters' DT / DR (npm run combatcheck); tile.cc tileGetTileInDirection is tools/pathcheck.mjs's port.
//
//   node tools/explcheck.mjs [--cases N] [--seed S] [--map NAME] [--verbose] [--json]
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice, seeded } from './combatcheck.mjs'
import { step } from './pathcheck.mjs'
import { randomBetween } from '../js/random.js'

const here = path.dirname(fileURLToPath(import.meta.url))

const DAM_HIT = 0x100
const DAM_BACKWASH = 0x400000
const MAX_TARGETS = 6 // item.cc explosionGetMaxTargets (gExplosionMaxTargets)
const GRENADE_RADIUS = 2 // item.cc gGrenadeExplosionRadius
const ROCKET_RADIUS = 3 // item.cc gRocketExplosionRadius

/** The tiles combat.cc _compute_explosion_on_extras visits, in order, while `stop()` says go on
 *  (asked before each tile, as CE's `while (attack->extrasLength < maxTargets)`). */
export function* ringTiles(center, radiusMax, stop) {
    let ringTileIdx = 0
    let radius = 0
    let rotation = 0
    let tile = -1
    let ringFirstTile = center
    while (!stop()) {
        if (radius !== 0 && (tile === -1 || (tile = step(tile, rotation)) !== ringFirstTile)) {
            ringTileIdx++
            if (ringTileIdx % radius === 0) {
                rotation += 1
                if (rotation === 6) {
                    rotation = 0 // ROTATION_NE
                }
            }
        } else {
            radius++
            tile = radiusMax >= radius ? step(ringFirstTile, 0) : -1
            ringFirstTile = tile
            rotation = 2 // ROTATION_SE
            ringTileIdx = 0
        }
        if (tile === -1) {
            break
        }
        yield tile
    }
}

/** _obj_blocking_at(exclude, tile) among the placed critters (their tiles hold nothing else). */
const blockingAt = (placed, tile, exclude) =>
    placed.findIndex((f, k) => f && k !== exclude && f.tile === tile && !f.hidden && !f.noBlock)

/** combat.cc _compute_explosion_on_extras. Indexes: placed critters; -2 the attacker (not placed or
 *  at the centre), -3 the central critter. */
export function ceCombat(c, r) {
    const placed = r.placed
    const attackerIdx = c.from === 'attacker' ? -3 : c.attacker >= 0 && placed[c.attacker] ? c.attacker : -2
    let flags = c.from === 'defender' || c.hit ? DAM_HIT : 0
    const extras = c.before.map((k) => (k >= 0 && placed[k] ? k : -1))
    const calls = []
    const radiusMax = c.grenade ? GRENADE_RADIUS : ROCKET_RADIUS
    let extrasLength = extras.length
    for (const tile of ringTiles(r.center, radiusMax, () => extrasLength >= MAX_TARGETS)) {
        // the centre critter is excluded (targetObj) and is not on a ring tile anyway
        const k = blockingAt(placed, tile, -1)
        if (k < 0) {
            continue
        }
        const f = placed[k]
        if (f.dead || f.shootThru || f.blocked) {
            continue
        }
        if (k === attackerIdx) {
            flags &= ~DAM_HIT
            calls.push({ who: -2, rounds: 1, multiplier: 2 })
            flags |= DAM_HIT | DAM_BACKWASH
        } else if (!extras.includes(k)) {
            extras.push(k)
            extrasLength++
            calls.push({ who: k, rounds: 1, multiplier: 2 })
        }
    }
    return { extras, attackerFlags: flags, calls }
}

/** actions.cc actionExplode + _compute_explosion_damage: hit points lost per placed critter. */
export function ceScript(c, r) {
    const placed = r.placed
    let main = blockingAt(placed, r.center, -1)
    if (main >= 0 && placed[main].dead) {
        main = -1
    }
    const extras = []
    for (const tile of ringTiles(r.center, ROCKET_RADIUS, () => extras.length >= MAX_TARGETS)) {
        const k = blockingAt(placed, tile, main)
        if (k < 0) {
            continue
        }
        const f = placed[k]
        if (!f.dead && !f.shootThru && !f.blocked && !extras.includes(k)) {
            extras.push(k)
        }
    }
    seeded(c.seed)
    const lost = placed.map((f) => (f ? 0 : -1))
    for (const k of [...(main >= 0 ? [main] : []), ...extras]) {
        const f = placed[k]
        let damage = randomBetween(c.min, c.max) - f.dt
        if (damage > 0) {
            damage -= Math.trunc((f.dr * damage) / 100)
        }
        lost[k] = Math.max(0, damage)
    }
    return { lost }
}

export function makeCases(n, seed) {
    const d = dice(seed)
    const cases = []
    for (let i = 0; i < n; i++) {
        const count = d.int(0, 12)
        const critters = []
        for (let k = 0; k < count; k++) {
            critters.push({
                dx: d.int(-4, 4),
                dy: d.int(-4, 4),
                dead: d.chance(0.1),
                noBlock: d.chance(0.05),
                shootThru: d.chance(0.05),
                hidden: d.chance(0.05),
            })
        }
        const kind = d.chance(0.6) ? 'combat' : 'script'
        const from = d.pick(['defender', 'defender', 'tile', 'attacker'])
        const index = () => (count && d.chance(0.6) ? d.int(0, count - 1) : -1)
        const before = []
        if (d.chance(0.3)) {
            const m = d.int(1, 6)
            for (let k = 0; k < m; k++) {
                before.push(index())
            }
        }
        const min = d.int(1, 50)
        cases.push({
            kind,
            start: d.int(0, 39999),
            seed: d.int(1, 2 ** 30),
            critters,
            grenade: d.chance(0.5),
            from,
            attacker: index(),
            defender: index(),
            hit: from === 'attacker' && d.chance(0.5), // a miss on the attack's tile has no DAM_HIT
            before,
            min,
            max: min + d.int(0, 60),
        })
    }
    return cases
}

export function compare(c, r) {
    if (r.error) {
        return [{ key: 'error', text: r.error.split('\n')[0] }]
    }
    const placedCount = r.placed.filter(Boolean).length
    const label = `${c.kind}${c.kind === 'combat' ? ` ${c.grenade ? 'grenade' : 'rocket'} from ${c.from}` : ` ${c.min}-${c.max}`} centre ${r.center}, ${placedCount} critters`
    const out = []
    if (c.kind === 'combat') {
        const exp = ceCombat(c, r)
        // the central critter's index in DH2's report is -1 (not in `critters`); the attacker -2
        for (const k of ['extras', 'attackerFlags', 'calls']) {
            const a = JSON.stringify(r[k])
            const b = JSON.stringify(exp[k])
            if (a !== b) {
                out.push({ key: `combat: ${k}`, text: `${label}: DH2 ${a.slice(0, 200)}, CE ${b.slice(0, 200)}` })
            }
        }
    } else {
        const exp = ceScript(c, r)
        const a = JSON.stringify(r.lost)
        const b = JSON.stringify(exp.lost)
        if (a !== b) {
            out.push({ key: 'script: damage', text: `${label}: DH2 ${a}, CE ${b}` })
        }
    }
    return out
}

async function play(cases, map) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.EXPLCHECK_PORT || 8163)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, map, 'lua')
        const results = []
        for (let i = 0; i < cases.length; i += 200) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.explTry(cs), cases.slice(i, i + 200)),
                180000,
                'explTry',
            )
            for (const x of r) {
                results.push({ ...x, case: x.case + i })
            }
        }
        return { results, pageErrors: session.errors }
    } finally {
        if (session) {
            await close(session.browser)
        }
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
    const map = opt('--map', 'artemple')
    const t0 = Date.now()
    const cases = makeCases(n, seed)
    const { results, pageErrors } = await play(cases, map)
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
    if (pageErrors.length) {
        console.log(`page errors: ${pageErrors.slice(0, 5).join(' | ')}`)
    }
    const kinds = (k) => cases.filter((c) => c.kind === k).length
    console.log(
        `explcheck: ${results.filter((r) => !r.error).length}/${n} explosions (${kinds('combat')} combat, ${kinds('script')} scripted; seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
