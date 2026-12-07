// npm run burstcheck — bursts and continuous fire (combat.cc _compute_spray) against fallout2-ce.
// Seeded cases (--cases N --seed S) go through dh2check.burstTry (src/burstcheck.ts), each on its own
// RNG seed; the hit chance, _check_ranged_miss and _shoot_along_path answer as the case says (they
// look at the map: npm run combatcheck / aicheck cover them), so what is compared is _compute_spray
// itself:
//   - randomRoll(accuracy, STAT_CRITICAL_CHANCE) (random.cc: d100, then the critical d100 from day 1);
//     a critical failure ends it, a critical success adds 20 to the accuracy;
//   - the split: a burst gives the centre rounds / 3 (at least 1), the left rounds / 3, the right
//     the rest, the main target centre / 2 (0 → 1, taken from the centre); continuous fire 1 each
//     (sfall's burst mod is off by default: ddraw.ini ComputeSprayMod);
//   - one randomRoll(accuracy, 0) per main target round, _check_ranged_miss only if none hit;
//   - the three lines: _tile_num_beyond(attacker, defender, range) with centre − hits rounds; the
//     centre tile (3 hexes beyond the defender when it is 3 or closer); left and right one hex
//     off it at rotation + 1 / + 5 of tileGetRotationTo(centre, attacker), to the weapon's range;
//   - the final roll: a failure with hits becomes a success, a success with none a failure.
// tile.cc's screen geometry (tileToScreenXY, tileFromScreenXY with _tile_mask, tileIsEdge,
// tileGetRotationTo, _tile_num_beyond, tileGetTileInDirection) is ported below.
//
//   node tools/burstcheck.mjs [--cases N] [--seed S] [--map NAME] [--verbose] [--json]
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'
import { step } from './pathcheck.mjs'
import { randomSeedExact, randomBetween } from '../js/random.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const W = 200
const H = 200
const cdiv = (a, b) => Math.trunc(a / b)

// tile.cc tileSetCenter around tile 20101 with the window offsets left out (they cancel)
const TILE_X = 98 // W − 1 − 100, made even as tileSetCenter does
const TILE_Y = 100

/** tile.cc tileToScreenXY. */
export function tileToScreenXY(tile) {
    const v3 = W - 1 - (tile % W)
    const v4 = Math.trunc(tile / W)
    let x = 48 * cdiv(v3 - TILE_X, 2)
    let y = 12 * cdiv(v3 - TILE_X, -2)
    if (v3 & 1) {
        if (v3 <= TILE_X) {
            x -= 16
            y += 12
        } else {
            x += 32
        }
    }
    x += 16 * (v4 - TILE_Y)
    y += 12 * (v4 - TILE_Y)
    return [x, y]
}

// tile.cc tileInit: _tile_mask
const MASK = (() => {
    const m = []
    for (let v11 = 0; v11 !== 64; v11 += 16) {
        for (let v13 = 64; v13; v13 -= 4) {
            m.push(v13 > v11 ? 1 : 0)
        }
        for (let v13 = 0; v13 !== 64; v13 += 4) {
            m.push(v13 > v11 ? 2 : 0)
        }
    }
    for (let k = 0; k < 8 * 32; k++) {
        m.push(0)
    }
    for (let v11 = 0; v11 !== 64; v11 += 16) {
        for (let v13 = 0; v13 !== 64; v13 += 4) {
            m.push(v13 > v11 ? 0 : 3)
        }
        for (let v13 = 64; v13; v13 -= 4) {
            m.push(v13 > v11 ? 0 : 4)
        }
    }
    return m
})()

/** tile.cc tileFromScreenXY (-1 off the grid). */
export function tileFromScreenXY(sx, sy) {
    const v2 = sy
    const v3 = v2 >= 0 ? cdiv(v2, 12) : cdiv(v2 + 1, 12) - 1
    const v4 = sx - 16 * v3
    const v5 = v2 - 12 * v3
    const v6 = v4 >= 0 ? cdiv(v4, 64) : cdiv(v4 + 1, 64) - 1
    const v7 = v6 + v3
    let v8 = v4 - v6 * 64
    let v9 = 2 * v6
    if (v8 >= 32) {
        v8 -= 32
        v9++
    }
    let v10 = TILE_Y + v7
    let v11 = TILE_X + v9
    switch (MASK[32 * v5 + v8]) {
        case 2:
            v11++
            if (v11 & 1) {
                v10--
            }
            break
        case 1:
            v10--
            break
        case 3:
            v11--
            if (!(v11 & 1)) {
                v10++
            }
            break
        case 4:
            v10++
            break
    }
    const v12 = W - 1 - v11
    return v12 >= 0 && v12 < W && v10 >= 0 && v10 < H ? W * v10 + v12 : -1
}

/** tile.cc tileIsEdge. */
export function tileIsEdge(t) {
    if (t < 0 || t >= W * H) {
        return false
    }
    return t < W || t >= W * H - W || t % W === 0 || t % W === W - 1
}

/** tile.cc tileGetRotationTo. */
export function tileGetRotationTo(t1, t2) {
    const [x1, y1] = tileToScreenXY(t1)
    const [x2a, y2a] = tileToScreenXY(t2)
    const dy = y2a - y1
    const x2 = x2a - x1
    if (x2 !== 0) {
        const v6 = Math.trunc(Math.atan2(-dy, x2) * 180.0 * 0.3183098862851122)
        let v7 = 360 - (v6 + 180) - 90
        if (v7 < 0) {
            v7 += 360
        }
        v7 = cdiv(v7, 60)
        return v7 >= 6 ? 5 : v7
    }
    return dy < 0 ? 0 : 2
}

/** tile.cc _tile_num_beyond. */
export function tileNumBeyond(from, to, distance) {
    if (distance <= 0 || from === to) {
        return from
    }
    let [fromX, fromY] = tileToScreenXY(from)
    fromX += 16
    fromY += 8
    let [toX, toY] = tileToScreenXY(to)
    toX += 16
    toY += 8
    const dX = toX - fromX
    const dY = toY - fromY
    const v27 = 2 * Math.abs(dX)
    const stepX = Math.sign(dX)
    const v26 = 2 * Math.abs(dY)
    const stepY = Math.sign(dY)
    let v28 = from
    let x = fromX
    let y = fromY
    let v6 = 0
    const xMajor = v27 > v26
    let middle = xMajor ? v26 - cdiv(v27, 2) : v27 - cdiv(v26, 2)
    for (let guard = 0; guard < 100000; guard++) {
        const tile = tileFromScreenXY(x, y)
        if (tile !== v28) {
            v6 += 1
            if (v6 === distance || tileIsEdge(tile)) {
                return tile
            }
            v28 = tile
        }
        if (xMajor) {
            if (middle >= 0) {
                middle -= v27
                y += stepY
            }
            middle += v26
            x += stepX
        } else {
            if (middle >= 0) {
                middle -= v26
                x += stepX
            }
            middle += v27
            y += stepY
        }
    }
    throw new Error('tileNumBeyond: no end')
}

/** tile.cc tileDistanceBetween (objectGetDistanceBetween for two one-hex critters); CE steps with
 *  _dir_tile without the edge stop of tileGetTileInDirection — the cases stay off the edges. */
export function tileDistance(t1, t2) {
    const [x1, y1] = tileToScreenXY(t2)
    let v2 = t1
    let i = 0
    for (; v2 !== t2; i++) {
        const [x2, y2] = tileToScreenXY(v2)
        const dx = x1 - x2
        const dy = y1 - y2
        let dir
        if (x1 === x2) {
            dir = dy < 0 ? 0 : 2
        } else {
            const angle = Math.trunc(Math.atan2(-dy, dx) * 180.0 * 0.3183098862851122)
            let v8 = 360 - (angle + 180) - 90
            if (v8 < 0) {
                v8 += 360
            }
            dir = Math.min(cdiv(v8, 60), 5)
        }
        v2 = step(v2, dir)
    }
    return i
}

/** random.cc randomRoll / randomTranslateRoll (criticals from day 1). */
function randomRoll(difficulty, critMod, day) {
    const delta = difficulty - randomBetween(1, 100)
    if (delta < 0) {
        return day >= 1 && randomBetween(1, 100) <= cdiv(-delta, 10) ? 'CriticalFailure' : 'Failure'
    }
    return day >= 1 && randomBetween(1, 100) <= cdiv(delta, 10) + critMod ? 'CriticalSuccess' : 'Success'
}
const success = (r) => r === 'Success' || r === 'CriticalSuccess'

/** combat.cc _compute_spray with the case's answers for the map helpers. */
export function ceSpray(c) {
    randomSeedExact(c.seed)
    randomBetween(0, 100)
    let accuracy = c.accuracy
    let roll = randomRoll(accuracy, c.crit, c.day)
    const out = { roll, mainHits: 0, extras: 0, missAsked: false, lines: [] }
    if (roll === 'CriticalFailure') {
        return out
    }
    if (roll === 'CriticalSuccess') {
        accuracy += 20
    }
    let center = 1
    let left = 1
    let right = 1
    let main = 1
    if (!c.continuous) {
        center = cdiv(c.rounds, 3) || 1
        left = cdiv(c.rounds, 3)
        right = c.rounds - center - left
        main = cdiv(center, 2)
        if (main === 0) {
            main = 1
            center -= 1
        }
    }
    let hits = 0
    for (let k = 0; k < main; k++) {
        if (success(randomRoll(accuracy, 0, c.day))) {
            hits++
        }
    }
    if (hits === 0) {
        out.missAsked = true
        if (c.miss) {
            hits = 1
        }
    }
    const line = (end, rounds) => {
        const k = out.lines.length
        out.lines.push({ end, rounds })
        if (c.extra[k]) {
            out.extras++
        }
        return c.continuous ? 0 : Math.max(0, Math.min(c.hits[k], rounds))
    }
    hits += line(tileNumBeyond(c.from, c.to, c.range), center - hits)
    const centerTile = tileDistance(c.from, c.to) <= 3 ? tileNumBeyond(c.from, c.to, 3) : c.to
    const rotation = tileGetRotationTo(centerTile, c.from)
    hits += line(tileNumBeyond(c.from, step(centerTile, (rotation + 1) % 6), c.range), left)
    hits += line(tileNumBeyond(c.from, step(centerTile, (rotation + 5) % 6), c.range), right)
    if (roll !== 'Failure' || (hits <= 0 && out.extras <= 0)) {
        if (success(roll) && hits === 0 && out.extras === 0) {
            roll = 'Failure'
        }
    } else {
        roll = 'Success'
    }
    return { ...out, roll, mainHits: hits }
}

export function makeCases(n, seed) {
    const d = dice(seed)
    const cases = []
    for (let i = 0; i < n; i++) {
        const from = d.int(10, 189) + W * d.int(10, 189)
        // a defender 1–25 hexes away along a random walk
        let to = from
        const dist = d.int(1, 25)
        while (to === from || tileDistance(from, to) < dist) {
            const t = step(to, d.int(0, 5))
            if (tileIsEdge(t)) {
                break
            }
            to = t
        }
        const continuous = d.chance(0.15)
        cases.push({
            seed: d.int(1, 0x7fffffff),
            accuracy: d.int(-20, 120),
            crit: d.int(0, 30),
            rounds: d.int(1, 40),
            continuous,
            from,
            to,
            range: d.int(Math.max(1, tileDistance(from, to)), 50),
            day: d.pick([0, 1, 5]),
            miss: d.chance(0.3),
            hits: [d.int(0, 6), d.int(0, 3), d.int(0, 3)],
            extra: [d.chance(0.2), d.chance(0.2), d.chance(0.2)],
        })
    }
    return cases
}

export function compare(c, r) {
    const label = `acc ${c.accuracy} crit ${c.crit} rounds ${c.rounds}${c.continuous ? ' cont' : ''} ${c.from}→${c.to} range ${c.range} day ${c.day} seed ${c.seed}`
    if (r.error) {
        return [{ key: 'error', text: `${label}: ${r.error.split('\n')[0]}` }]
    }
    const exp = ceSpray(c)
    const out = []
    for (const k of ['roll', 'mainHits', 'extras', 'missAsked', 'lines']) {
        const a = JSON.stringify(r[k])
        const b = JSON.stringify(exp[k])
        if (a !== b) {
            out.push({ key: k, text: `${label}: DH2 ${a}, CE ${b}` })
        }
    }
    return out
}

async function play(cases, map) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.BURSTCHECK_PORT || 8160)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, map, 'lua')
        const results = []
        for (let i = 0; i < cases.length; i += 500) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.burstTry(cs), cases.slice(i, i + 500)),
                180000,
                'burstTry',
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
    const cases = makeCases(n, seed)
    const t0 = Date.now()
    const { results, pageErrors } = await play(cases, opt('--map', 'artemple'))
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
    console.log(
        `burstcheck: ${results.filter((r) => !r.error).length}/${n} cases (seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
