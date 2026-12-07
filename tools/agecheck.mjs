// npm run agecheck — a revisited map against fallout2-ce map.cc mapLoadSaved / _map_age_dead_critters.
// Seeded cases (dh2check.ageTry, src/agecheck.ts) put living and dead critters (with items) and
// lockable objects (jammed or not) on the three elevations of an otherwise empty map, set the clock
// and the map's lastVisitTime, and run DH2's mapLoadSavedAging. Expected, as CE:
//   - nothing when the clock is before lastVisitTime;
//   - 24 hours or more away: objectUnjamAll — every lockable on every elevation (objectFindFirst walks
//     the whole object list) loses its jam;
//   - only on a map whose maps.txt dead_bodies_age is not No (wmMapInit: flags 0x3F, then the key) and
//     with at least an hour away: the living critters (not the dude, not the party) stop fleeing and,
//     not robots nor CRITTER_NO_HEAL, heal _critter_heal_hours: below Max HP, + 14 × (hours / 3),
//     clamped to Max HP (critterAdjustHitPoints);
//   - more than 6 × 24 hours: the dead critters (not robots nor CRITTER_NO_HEAL), in objectFindFirst
//     order (tile, then elevation), drop their items (itemDropAll, not for CRITTER_NO_DROP), leave a
//     pile (misc 0x5000004, frame randomBetween(0, 3), + 6 for CRITTER_FLAT, else + 3 but for rats and
//     mantises; a frame past the art's last is refused by objectSetFrame: 0) and are destroyed.
// maps.txt is parsed here as wmMapInit does and compared with DH2's dead_bodies_age for every map.
//
//   node tools/agecheck.mjs [--cases N] [--seed S] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice, seeded } from './combatcheck.mjs'
import { ceEnums } from './critcheck.mjs'
import { randomBetween } from '../js/random.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const ceSrc = (f) => fs.readFileSync(path.join(here, '..', 'raw', 'fallout2-ce', 'src', f), 'utf8')
const TICKS_PER_HOUR = 36000 // game_time.h GAME_TIME_TICKS_PER_HOUR

export function ceNames() {
    return ceEnums([ceSrc('proto_types.h'), ceSrc('obj_types.h'), ceSrc('worldmap.h')])
}

/** worldmap.cc wmMapInit: map_name (lower case) → MAP_DEAD_BODIES_AGE set. */
export function ceMapsTxt(text, names) {
    const out = {}
    let flags = null
    let name = null
    const flush = () => {
        if (name !== null) {
            out[name] = (flags & names.MAP_DEAD_BODIES_AGE) !== 0
        }
    }
    for (const raw of text.replace(/\r\n/g, '\n').split('\n')) {
        const line = raw.replace(/;.*$/, '').trim()
        if (/^\[Map \d+\]$/i.test(line)) {
            flush()
            flags = 0x3f
            name = null
            continue
        }
        const m = /^([^=]+)=(.*)$/.exec(line)
        if (!m || flags === null) {
            continue
        }
        const key = m[1].trim().toLowerCase()
        const value = m[2].trim().toLowerCase()
        if (key === 'map_name') {
            name = value
        } else if (key === 'dead_bodies_age') {
            // strParseStrFromList(wmYesNoStrs = { "no", "yes" }), wmSetFlags
            const num = ['no', 'yes'].indexOf(value)
            if (num === 1) {
                flags |= names.MAP_DEAD_BODIES_AGE
            } else if (num === 0) {
                flags &= ~names.MAP_DEAD_BODIES_AGE
            }
        }
    }
    flush()
    return out
}

/** map.cc mapLoadSaved's aging for one case and DH2's facts. */
export function ceAge(c, r, ages, names) {
    const critters = c.critters.map((d, k) => ({
        present: true,
        hp: r.facts[k].hp,
        flee: d.flee,
        dropped: 0,
    }))
    const locks = c.locks.map((l) => l.jammed)
    const blood = []
    if (c.now < c.last) {
        return { critters, blood, locks }
    }
    const hours = Math.trunc((c.now - c.last) / TICKS_PER_HOUR)
    if (hours >= 24) {
        locks.fill(false)
    }
    if (!ages || hours === 0) {
        return { critters, blood, locks }
    }
    const noHeal = (f) => f.killType === names.KILL_TYPE_ROBOT || (f.flags & names.CRITTER_NO_HEAL) !== 0
    c.critters.forEach((d, k) => {
        if (d.dead) {
            return
        }
        const f = r.facts[k]
        critters[k].flee = false
        if (!noHeal(f) && f.hp < f.maxHp) {
            critters[k].hp = Math.min(f.maxHp, f.hp + 14 * Math.trunc(hours / 3))
        }
    })
    if (hours <= 6 * 24) {
        return { critters, blood, locks }
    }
    const dead = c.critters
        .map((d, k) => ({ d, k }))
        .filter(({ d, k }) => d.dead && !noHeal(r.facts[k]))
        .sort((a, b) => a.d.tile - b.d.tile || a.d.elevation - b.d.elevation)
    seeded(c.seed) // the page seeds right before mapLoadSavedAging
    for (const { d, k } of dead) {
        const f = r.facts[k]
        if ((f.flags & names.CRITTER_NO_DROP) === 0) {
            critters[k].dropped = d.items
        }
        let frame = randomBetween(0, 3)
        if ((f.flags & names.CRITTER_FLAT) !== 0) {
            frame += 6
        } else if (f.killType !== names.KILL_TYPE_RAT && f.killType !== names.KILL_TYPE_MANTIS) {
            frame += 3
        }
        blood.push({ tile: d.tile, elevation: d.elevation, frame: frame < r.bloodFrames ? frame : 0 })
        critters[k].present = false
    }
    return { critters, blood, locks }
}

export function makeCases(maps, pids, lockables, item, n, seed) {
    const d = dice(seed)
    const HOURS = [0, 1, 2, 3, 5, 23, 24, 25, 100, 144, 145, 200, 336, 337, 500, 2000]
    const cases = []
    for (let i = 0; i < n; i++) {
        const now = d.int(10000000, 200000000)
        const late = d.chance(0.05)
        const last = late ? now + d.int(1, 100000) : now - d.pick(HOURS) * TICKS_PER_HOUR - d.int(0, TICKS_PER_HOUR - 1)
        const used = new Set()
        const spot = () => {
            for (;;) {
                const tile = d.int(0, 39999)
                const elevation = d.chance(0.6) ? 0 : d.int(1, 2)
                if (!used.has(`${tile}/${elevation}`)) {
                    used.add(`${tile}/${elevation}`)
                    return { tile, elevation }
                }
            }
        }
        const critters = []
        for (let k = d.int(0, 8); k > 0; k--) {
            critters.push({
                pid: d.pick(pids),
                ...spot(),
                dead: d.chance(0.5),
                hp: d.int(1, 80),
                flee: d.chance(0.3),
                items: d.int(0, 3),
            })
        }
        const locks = []
        for (let k = lockables.length ? d.int(0, 4) : 0; k > 0; k--) {
            locks.push({ pid: d.pick(lockables), ...spot(), jammed: d.chance(0.6) })
        }
        cases.push({ seed: d.int(1, 2 ** 30), map: d.pick(maps), now, last, critters, locks, item })
    }
    return cases
}

export function compare(c, r, ages, names) {
    if (r.error) {
        return [{ key: 'error', text: r.error.split('\n')[0] }]
    }
    const hours = Math.trunc((c.now - c.last) / TICKS_PER_HOUR)
    const label = `${c.map} ${c.now < c.last ? 'before the last visit' : `${hours} h`}, ${c.critters.length} critters, ${c.locks.length} locks`
    const exp = ceAge(c, r, ages[c.map], names)
    const out = []
    const sort = (b) => [...b].sort((x, y) => x.tile - y.tile || x.elevation - y.elevation)
    const pairs = [
        ['critters', r.critters, exp.critters],
        ['blood', sort(r.blood), sort(exp.blood)],
        ['locks', r.locks, exp.locks],
        ['random draws', r.draws, exp.blood.length], // one randomBetween(0, 3) per pile
    ]
    for (const [k, a, b] of pairs) {
        const sa = JSON.stringify(a)
        const sb = JSON.stringify(b)
        if (sa !== sb) {
            out.push({ key: k, text: `${label}: DH2 ${sa.slice(0, 300)}, CE ${sb.slice(0, 300)}` })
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
    const n = Number(opt('--cases', 2000))
    const seed = Number(opt('--seed', 1))
    const root = path.join(here, '..')
    const data = dataDir(root, undefined)
    const names = ceNames()
    const ages = ceMapsTxt(fs.readFileSync(path.join(data, 'data', 'data', 'maps.txt'), 'latin1'), names)
    const maps = Object.keys(ages)
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    const pids = Object.values(pro.critters)
        .filter((p) => p?.extra?.baseStats)
        .map((p) => (0x1000000 | p.pid) >>> 0)
    const t0 = Date.now()
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const port = Number(process.env.AGECHECK_PORT || 8164)
    const server = await startServer(root, data, port)
    let session = null
    let cases
    let results = []
    let dh2Ages
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'arvillag', 'lua')
        const info = await session.page.evaluate((m) => window.dh2check.ageMaps(m), maps)
        dh2Ages = info.ages
        cases = makeCases(maps, pids, info.lockables, 41, n, seed)
        for (let i = 0; i < cases.length; i += 200) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.ageTry(cs), cases.slice(i, i + 200)),
                180000,
                'ageTry',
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
    const add = (f) => {
        count++
        if (!groups.has(f.key)) {
            groups.set(f.key, [])
        }
        groups.get(f.key).push(f)
    }
    for (const m of maps) {
        if (dh2Ages[m] !== ages[m]) {
            add({ key: 'maps.txt dead_bodies_age', text: `${m}: DH2 ${dh2Ages[m]}, CE ${ages[m]}` })
        }
    }
    for (const r of results) {
        for (const f of compare(cases[r.case], r, ages, names)) {
            add(f)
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
        `agecheck: ${maps.length} maps, ${results.filter((r) => !r.error).length}/${n} revisits (seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
