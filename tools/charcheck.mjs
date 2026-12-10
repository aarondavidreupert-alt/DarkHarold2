// Character creation checker (npm run charcheck): new characters made in the browser
// (dh2check.charTry, src/charcheck.ts) — every premade/*.gcd as the character selector loads it,
// and random characters as the creator's DONE hands them over — compared stat by stat with
// fallout2-ce:
//   proto.cc _ResetPlayer (pcStatsReset, protoCritterDataResetStats, the sfall EMP DR fix,
//   perksReset, traitsReset) and _proto_dude_init; critter.cc gcdLoad / protoCritterDataRead (the
//   .gcd file: proto data, name, tagged skills, traits); character_editor.cc characterEditorShow
//   (creation mode: tags, traits, critterAdjustHitPoints); stat.cc critterUpdateDerivedStats,
//   critterGetStat, critterGetBaseStatWithTraitModifier, gStatDescriptions; trait.cc
//   traitGetStatModifier.
//
// Usage: node tools/charcheck.mjs [--cases N] [--seed S] [--data DIR] [--verbose] [--json]
// Needs the extracted game data (local only).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CE_SKILLS, TRAITS } from './perkcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')

export const GCD_FILES = ['blank', 'combat', 'stealth', 'diplomat', 'player', 'demo']
const SAVEABLE_STAT_COUNT = 35
const TICKS_PER_YEAR = 315360000 // game_time.h GAME_TIME_TICKS_PER_YEAR
// stat.cc gStatDescriptions: minimum, maximum, default of stats 0..34
const STAT_RANGE = [
    ...Array.from({ length: 7 }, () => [1, 10, 5]),
    [0, 999, 0], // 7 max HP
    [1, 99, 0], // 8 AP
    [0, 999, 0], // 9 AC
    [0, 2 ** 31 - 1, 0], // 10 unarmed damage
    [0, 500, 0], // 11 melee damage
    [0, 999, 0], // 12 carry weight
    [0, 60, 0], // 13 sequence
    [0, 30, 0], // 14 healing rate
    [0, 100, 0], // 15 critical chance
    [-60, 100, 0], // 16 better criticals
    ...Array.from({ length: 7 }, () => [0, 100, 0]), // 17–23 DT
    [0, 90, 0],
    [0, 90, 0],
    [0, 90, 0],
    [0, 90, 0],
    [0, 90, 0],
    [0, 100, 0], // 29 DR EMP
    [0, 90, 0], // 24–30 DR
    [0, 95, 0], // 31 radiation resistance
    [0, 95, 0], // 32 poison resistance
    [16, 101, 25], // 33 age
    [0, 1, 0], // 34 gender
]

/** critter.cc gcdLoad: protoCritterDataRead (flags, base and bonus stats, skills, body type,
 *  experience, kill type, damage type), the name, skillsLoad (4 tagged), traitsLoad (2),
 *  the unspent character points. Big-endian. */
export function readGcd(buf) {
    const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
    let o = 0
    const i32 = () => {
        const x = v.getInt32(o, false)
        o += 4
        return x
    }
    const flags = i32()
    const base = Array.from({ length: SAVEABLE_STAT_COUNT }, i32)
    const bonus = Array.from({ length: SAVEABLE_STAT_COUNT }, i32)
    const skills = Array.from({ length: 18 }, i32)
    o += 16
    let name = ''
    for (let k = 0; k < 32 && buf[o + k]; k++) {
        name += String.fromCharCode(buf[o + k])
    }
    o += 32
    const tagged = Array.from({ length: 4 }, i32)
    const traits = Array.from({ length: 2 }, i32)
    const points = i32()
    return { flags, base, bonus, skills, name, tagged, traits, points }
}

/** The new dude as CE has it after _proto_dude_init(gcd) or the creator's DONE. */
export function ceChar(c, gcd, ticks) {
    const base = new Array(SAVEABLE_STAT_COUNT)
    const bonus = new Array(SAVEABLE_STAT_COUNT).fill(0)
    let name
    let tagged
    let traits
    if (c.kind === 'gcd') {
        // _proto_dude_init → gcdLoad: the file's proto data replaces the reset one
        gcd.base.forEach((x, s) => (base[s] = x))
        gcd.bonus.forEach((x, s) => (bonus[s] = x))
        name = gcd.name
        tagged = gcd.tagged.filter((t) => t >= 0).map((t) => CE_SKILLS[t])
        traits = gcd.traits.filter((t) => t >= 0).map((t) => TRAITS[t])
    } else {
        // _ResetPlayer → protoCritterDataResetStats: the defaults; then the creator's edits
        STAT_RANGE.forEach(([, , d], s) => (base[s] = d))
        c.special.forEach((x, s) => (base[s] = x))
        base[33] = c.age
        base[34] = c.sex === 'Female' ? 1 : 0
        name = c.name
        tagged = c.tagged.slice()
        traits = c.traits.slice()
    }
    base[29] = 100 // STAT_DAMAGE_RESISTANCE_EMP (gcdLoad; _ResetPlayer's sfall fix)
    const t = (n) => traits.includes(n)
    // trait.cc traitGetStatModifier
    const traitMod = (s) => {
        switch (s) {
            case 0:
                return (t('Gifted') ? 1 : 0) + (t('Bruiser') ? 2 : 0)
            case 5:
                return (t('Gifted') ? 1 : 0) + (t('Small Frame') ? 1 : 0)
            case 1:
            case 2:
            case 3:
            case 4:
            case 6:
                return t('Gifted') ? 1 : 0
            case 8:
                return t('Bruiser') ? -2 : 0
            case 9:
                return t('Kamikaze') ? -base[9] : 0
            case 11:
                return t('Heavy Handed') ? 4 : 0
            case 12:
                return t('Small Frame') ? -10 * base[0] : 0
            case 13:
                return t('Kamikaze') ? 5 : 0
            case 14:
                return t('Fast Metabolism') ? 2 : 0
            case 15:
                return t('Finesse') ? 10 : 0
            case 16:
                return t('Heavy Handed') ? -30 : 0
            case 31:
            case 32:
                return t('Fast Metabolism') ? -base[s] : 0
        }
        return 0
    }
    const withTrait = (s) => base[s] + traitMod(s) // critterGetBaseStatWithTraitModifier
    // critterGetStat (no perks, an empty inventory, out of combat, not blind)
    const get = (s) => {
        let v = withTrait(s) + bonus[s]
        if (s === 33) {
            v += Math.trunc(ticks / TICKS_PER_YEAR)
        }
        const [lo, hi] = STAT_RANGE[s]
        return Math.min(hi, Math.max(lo, v))
    }
    // critterUpdateDerivedStats
    const [st, pe, en, , , ag, lk] = [0, 1, 2, 3, 4, 5, 6].map(get)
    base[7] = withTrait(0) + 2 * withTrait(2) + 15
    base[8] = Math.trunc(ag / 2) + 5
    base[9] = ag
    base[11] = Math.max(st - 5, 1)
    base[12] = 25 * st + 25
    base[13] = 2 * pe
    base[14] = Math.max(Math.trunc(en / 3), 1)
    base[15] = lk
    base[16] = 0
    base[31] = 2 * en
    base[32] = 5 * en
    const stats = {}
    for (let s = 0; s < SAVEABLE_STAT_COUNT; s++) {
        if (s !== 10) {
            stats[s] = get(s)
        }
    }
    stats[35] = stats[7] // critterAdjustHitPoints(gDude, 10000 / 1000): full
    return {
        stats,
        level: 1, // pcStatsReset
        experience: 0,
        karma: 0,
        skillPoints: 0,
        perks: 0, // perksReset
        name,
        gender: base[34] === 1 ? 'female' : 'male',
        tagged,
        traits,
    }
}

const STAT_LABEL = {
    7: 'Max HP',
    8: 'AP',
    9: 'AC',
    11: 'Melee',
    12: 'Carry',
    13: 'Sequence',
    14: 'Healing Rate',
    15: 'Critical Chance',
    16: 'Better Criticals',
    29: 'DR EMP',
    31: 'DR Radiation',
    32: 'DR Poison',
    33: 'Age',
    34: 'Gender',
    35: 'HP',
}
const label = (s) => STAT_LABEL[s] ?? ['STR', 'PER', 'END', 'CHA', 'INT', 'AGI', 'LUK'][s] ?? `stat ${s}`

function describe(c) {
    if (c.kind === 'gcd') {
        return `${c.file}.gcd`
    }
    return `build ${c.special.join('/')} ${c.sex} ${c.age} [${c.traits.join(', ')}]`
}

/** Mismatches of one case: { key, text }. gcds: the parsed premade files by name. */
export function compare(c, r, gcds) {
    const where = describe(c)
    if (r.error) {
        return [{ key: 'error', text: `${where}: ${r.error.split('\n')[0]}` }]
    }
    const e = ceChar(c, gcds[c.file], r.ticks)
    const out = []
    const diff = (key, want, got) => {
        if (JSON.stringify(want) !== JSON.stringify(got)) {
            out.push({ key, text: `${where}: ${key} CE ${JSON.stringify(want)}, DH2 ${JSON.stringify(got)}` })
        }
    }
    for (const [s, v] of Object.entries(e.stats)) {
        diff(label(Number(s)), v, r.stats[s])
    }
    for (const k of ['level', 'experience', 'karma', 'skillPoints', 'perks', 'name', 'gender', 'tagged', 'traits']) {
        diff(k, e[k], r[k])
    }
    return out
}

function rng(seed) {
    let s = seed >>> 0
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0
        return s / 2 ** 32
    }
}

/** Every gcd, then random creator results that pass its DONE checks (src/charcheck.ts CharCase). */
export function makeCases(n, seed) {
    const rand = rng(seed)
    const pick = (a) => a[Math.floor(rand() * a.length)]
    const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1))
    const cases = GCD_FILES.map((file) => ({ kind: 'gcd', file }))
    while (cases.length < n) {
        const traits = []
        const nt = pick([0, 1, 2, 2])
        while (traits.length < nt) {
            const x = pick(TRAITS)
            if (!traits.includes(x)) {
                traits.push(x)
            }
        }
        const mod = (s) =>
            (traits.includes('Gifted') ? 1 : 0) +
            (s === 0 && traits.includes('Bruiser') ? 2 : 0) +
            (s === 5 && traits.includes('Small Frame') ? 1 : 0)
        // 35 points over 7 stats (5 each and 5 to spend), every base 1..10 and with its trait
        // modifier at most 10 (characterEditorAdjustPrimaryStat / _is_supper_bonus)
        const special = [5, 5, 5, 5, 5, 5, 5]
        for (let k = 0; k < 40; k++) {
            const from = int(0, 6)
            const to = int(0, 6)
            if (special[from] > 1 && special[to] + mod(to) < 10) {
                special[from]--
                special[to]++
            }
        }
        if (special.some((x, s) => x + mod(s) > 10)) {
            continue
        }
        const tagged = []
        while (tagged.length < 3) {
            const x = pick(CE_SKILLS)
            if (!tagged.includes(x)) {
                tagged.push(x)
            }
        }
        cases.push({
            kind: 'build',
            file: 'blank',
            special,
            traits,
            tagged,
            name: pick(['None', 'Harold', 'Ayla', 'X']),
            age: int(16, 35),
            sex: pick(['Male', 'Female']),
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
    const port = Number(arg('--port', 8192))
    const { dataDir, startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const data = dataDir(root, arg('--data', process.env.AUTOCHECK_DATA))
    const gcds = {}
    for (const f of GCD_FILES) {
        gcds[f] = readGcd(fs.readFileSync(path.join(data, 'data', 'premade', `${f}.gcd`)))
    }
    const cases = makeCases(n, seed)
    const t0 = Date.now()
    const server = await startServer(root, data, port)
    let session = null
    let results = []
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        results = await withTimeout(
            session.page.evaluate((cs) => window.dh2check.charTry(cs), cases),
            600000,
            'charTry',
        )
    } finally {
        if (session) {
            await close(session.browser)
        }
        server.kill()
    }
    const groups = new Map()
    let count = 0
    for (const r of results) {
        for (const f of compare(cases[r.case], r, gcds)) {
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
        `charcheck: ${results.filter((r) => !r.error).length}/${cases.length} cases (seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
