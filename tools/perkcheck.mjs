// Perk checker (npm run perkcheck): random characters — raw SPECIAL, two traits, perks taken
// one by one, level, skill points — built in the browser (dh2check.perkTry, src/perkcheck.ts);
// DH2's stats, the perks it offers and a level-up are compared with fallout2-ce:
//   stat.cc critterGetStat (the dude's live Gain perks, clamping), critterUpdateDerivedStats,
//   trait.cc traitGetStatModifier, perk.cc perkCanAdd / perkAddEffect,
//   stat.cc pcAddExperienceWithOptions (HP per level, Swift Learner),
//   character_editor.cc characterEditorUpdateLevel (skill points, the free perk) and the
//   perk dialog's Lifegiver bonus.
// The perk table is read from the CE source itself (raw/fallout2-ce/src/perk.cc
// gPerkDescriptions, perk_defs.h for the ids), not from DH2's copy.
//
// Usage: node tools/perkcheck.mjs [--cases N] [--seed S] [--map M] [--data DIR] [--ce DIR]
//        [--verbose] [--json]
// Needs the extracted game data and the CE source in raw/ (local only).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

// CE skill_defs.h Skill order and stat_defs.h Stat order (DH2's names)
export const CE_SKILLS = [
    'Small Guns',
    'Big Guns',
    'Energy Weapons',
    'Unarmed',
    'Melee Weapons',
    'Throwing',
    'First Aid',
    'Doctor',
    'Sneak',
    'Lockpick',
    'Steal',
    'Traps',
    'Science',
    'Repair',
    'Speech',
    'Barter',
    'Gambling',
    'Outdoorsman',
]
const DMG = ['Normal', 'Laser', 'Fire', 'Plasma', 'Electrical', 'EMP', 'Explosive']
export const CE_STATS = [
    'STR',
    'PER',
    'END',
    'CHA',
    'INT',
    'AGI',
    'LUK',
    'Max HP',
    'AP',
    'AC',
    'Unarmed Damage',
    'Melee',
    'Carry',
    'Sequence',
    'Healing Rate',
    'Critical Chance',
    'Better Criticals',
    ...DMG.map((d) => 'DT ' + d),
    ...DMG.map((d) => 'DR ' + d),
    'DR Radiation',
    'DR Poison',
]
const SPECIAL = CE_STATS.slice(0, 7)
// stat.cc gStatDescriptions min / max of the stats compared
const RANGE = {
    'Max HP': [0, 999],
    AP: [1, 99],
    AC: [0, 999],
    Melee: [0, 500],
    Carry: [0, 999],
    Sequence: [0, 60],
    'Healing Rate': [0, 30],
    'Critical Chance': [0, 100],
    'Better Criticals': [-60, 100],
    'DR Normal': [0, 90],
    'DR Radiation': [0, 95],
    'DR Poison': [0, 95],
}
export const TRAITS = [
    'Fast Metabolism',
    'Bruiser',
    'Small Frame',
    'One Hander',
    'Finesse',
    'Kamikaze',
    'Heavy Handed',
    'Fast Shot',
    'Bloody Mess',
    'Jinxed',
    'Good Natured',
    'Chem Reliant',
    'Chem Resistant',
    'Sex Appeal',
    'Skilled',
    'Gifted',
]

/** perk.cc gPerkDescriptions and the perk_defs.h ids, from the CE source. */
export function readCePerks(perkCc, perkDefsH) {
    const rows = [...perkCc.matchAll(/\{ nullptr, nullptr, ([^}]*)\}/g)].map((m) => m[1].split(',').map(Number))
    const table = rows.map((r) => ({
        maxRank: r[1],
        minLevel: r[2],
        stat: r[3],
        statMod: r[4],
        param1: r[5],
        value1: r[6],
        paramMode: r[7],
        param2: r[8],
        value2: r[9],
        stats: r.slice(10, 17),
    }))
    const body = perkDefsH.slice(perkDefsH.indexOf('PERK_AWARENESS'))
    const names = [...body.matchAll(/^\s*(PERK_[A-Z0-9_]+)\s*,/gm)].map((m) => m[1])
    const id = Object.fromEntries(names.map((n, i) => [n, i]))
    return { table, id }
}

const xpForLevel = (level) => (level >= 99 ? -1 : (1000 * level * (level - 1)) / 2) // stat.cc pcGetExperienceForLevel

/** CE's numbers for a case, given what the page reported (skills, GVARs, perks taken). */
export function expect(c, r, ce) {
    const { table, id } = ce
    const rank = new Array(table.length).fill(0)
    const refused = []
    for (const p of c.perks) {
        // the perk dialog only lists perks below their max rank (perkCanAdd)
        if (rank[p] >= table[p].maxRank) refused.push(p)
        else rank[p]++
    }
    const has = (name) => rank[id[name]] > 0
    const t = (name) => c.traits.includes(name)
    // trait.cc traitGetStatModifier, SPECIAL part
    const traitMod = (s) => {
        let m = t('Gifted') ? 1 : 0
        if (s === 'STR' && t('Bruiser')) m += 2
        if (s === 'AGI' && t('Small Frame')) m += 1
        return m
    }
    // critterSetBonusStat by perkAddEffect (the table's stat) and the perk dialog (Lifegiver)
    const bonus = {}
    table.forEach((d, i) => {
        if (rank[i] && d.stat !== -1) bonus[CE_STATS[d.stat]] = (bonus[CE_STATS[d.stat]] ?? 0) + d.statMod * rank[i]
    })
    bonus['Max HP'] = (bonus['Max HP'] ?? 0) + 4 * rank[id.PERK_LIFEGIVER]
    const baseWT = {}
    const eff = {}
    const GAIN = ['STRENGTH', 'PERCEPTION', 'ENDURANCE', 'CHARISMA', 'INTELLIGENCE', 'AGILITY', 'LUCK']
    SPECIAL.forEach((s, i) => {
        baseWT[s] = c.special[s] + traitMod(s)
        const live = has('PERK_GAIN_' + GAIN[i]) ? 1 : 0 // critterGetStat, critter == gDude
        eff[s] = Math.min(10, Math.max(1, baseWT[s] + (bonus[s] ?? 0) + live))
    })
    // critterUpdateDerivedStats (after the character screen) + traitGetStatModifier + bonus
    const derived = {
        'Max HP': baseWT.STR + 2 * baseWT.END + 15,
        AP: Math.trunc(eff.AGI / 2) + 5 - (t('Bruiser') ? 2 : 0),
        AC: t('Kamikaze') ? 0 : eff.AGI,
        Melee: Math.max(eff.STR - 5, 1) + (t('Heavy Handed') ? 4 : 0),
        Carry: 25 * eff.STR + 25 - (t('Small Frame') ? 10 * c.special.STR : 0),
        Sequence: 2 * eff.PER + (t('Kamikaze') ? 5 : 0),
        'Healing Rate': Math.max(Math.trunc(eff.END / 3), 1) + (t('Fast Metabolism') ? 2 : 0),
        'Critical Chance': eff.LUK + (t('Finesse') ? 10 : 0),
        'Better Criticals': t('Heavy Handed') ? -30 : 0,
        'DR Normal': 0,
        'DR Radiation': t('Fast Metabolism') ? 0 : 2 * eff.END,
        'DR Poison': t('Fast Metabolism') ? 0 : 5 * eff.END,
    }
    const stats = { ...eff }
    for (const [s, v] of Object.entries(derived)) {
        const [lo, hi] = RANGE[s]
        stats[s] = Math.min(hi, Math.max(lo, v + (bonus[s] ?? 0)))
    }
    // critterGetStat(STAT_MAXIMUM_ACTION_POINTS): overloaded, −(excess / 40 + 1) before the clamp
    const free = stats.Carry - (r.weight ?? 0)
    if (free < 0) {
        const ap = derived.AP + (bonus.AP ?? 0) - (Math.trunc(-free / 40) + 1)
        stats.AP = Math.min(99, Math.max(1, ap))
    }

    // perk.cc perkCanAdd for the dude
    const param = (p, v) => {
        const gvar = (p & 0x4000000) !== 0
        const cur = gvar ? (r.gvars[p & ~0x4000000] ?? 0) : r.skills[CE_SKILLS[p]]
        if (v < 0) return gvar ? cur < v : cur < -v
        return cur >= v
    }
    const valid = []
    table.forEach((d, i) => {
        if (d.maxRank === -1 || rank[i] >= d.maxRank || c.level < d.minLevel) return
        const req1 = d.param1 === -1 || param(d.param1, d.value1)
        if (!req1 || d.paramMode === 2) {
            if (d.paramMode === 0) return
            if (!req1 && d.paramMode === 2) return
            if (d.param2 === -1 || !param(d.param2, d.value2)) return
        }
        for (let s = 0; s < 7; s++) {
            const need = d.stats[s]
            if (need < 0 ? eff[SPECIAL[s]] >= -need : eff[SPECIAL[s]] < need) return
        }
        valid.push(i)
    })

    // pcAddExperienceWithOptions, then characterEditorUpdateLevel
    const xp0 = xpForLevel(c.level)
    const xp = xp0 + c.gain + Math.trunc((rank[id.PERK_SWIFT_LEARNER] * 5 * c.gain) / 100)
    let level = c.level
    let hp = 0
    while (level < 99 && xp >= xpForLevel(level + 1)) {
        level++
        hp += Math.trunc(baseWT.END / 2) + 2 + 4 * rank[id.PERK_LIFEGIVER]
    }
    const maxHp = Math.min(999, stats['Max HP'] + hp) - stats['Max HP']
    let sp = 0
    let perk = false
    const distinct = rank.filter((n) => n > 0).length
    for (let next = c.level + 1; next <= level; next++) {
        sp += 5 + 2 * baseWT.INT + 2 * rank[id.PERK_EDUCATED] + (t('Skilled') ? 5 : 0)
        if (t('Gifted')) sp = Math.max(0, sp - 5)
        sp = Math.min(99, sp)
        if (distinct < 37 && next % (t('Skilled') ? 4 : 3) === 0) perk = true
    }
    return { refused, stats, valid, after: { level, maxHp, hp: maxHp, skillPoints: sp, perk } }
}

/** Random cases (src/perkcheck.ts PerkCase). */
export function makeCases(ce, n, seed) {
    const d = dice(seed)
    const { table, id } = ce
    const gvars = new Set()
    for (const p of table) {
        for (const q of [p.param1, p.param2]) if (q !== -1 && (q & 0x4000000) !== 0) gvars.add(q & ~0x4000000)
    }
    // the perks the dialog can offer (maxRank ≥ 1), not Here and Now (it adds XP itself)
    const selectable = table.map((p, i) => i).filter((i) => table[i].maxRank > 0 && i !== id.PERK_HERE_AND_NOW)
    const cases = []
    for (let i = 0; i < n; i++) {
        const special = Object.fromEntries(SPECIAL.map((s) => [s, d.int(1, 10)]))
        const traits = []
        while (traits.length < d.int(0, 2)) {
            const tr = d.pick(TRAITS)
            if (!traits.includes(tr)) traits.push(tr)
        }
        const perks = []
        for (let k = d.int(0, 8); k > 0; k--) {
            const p = d.pick(selectable)
            perks.push(p)
            if (d.chance(0.3)) perks.push(p) // a second rank (or one too many)
        }
        const points = Object.fromEntries(CE_SKILLS.map((s) => [s, d.chance(0.4) ? d.int(0, 160) : 0]))
        const tagged = []
        while (tagged.length < 3) {
            const s = d.pick(CE_SKILLS)
            if (!tagged.includes(s)) tagged.push(s)
        }
        cases.push({
            special,
            traits,
            perks,
            level: d.int(1, 30),
            points,
            tagged,
            gain: d.pick([0, 50, 999, 1000, d.int(0, 30000), d.int(0, 300000)]),
            gvars: [...gvars],
        })
    }
    return cases
}

/** Compare one case: [{ key, text }]. */
export function compare(c, r, ce) {
    if (r.error) return [{ key: `error ${r.error.split('\n')[0]}`, text: r.error }]
    const e = expect(c, r, ce)
    const bad = []
    const add = (key, text) => bad.push({ key, text })
    const who = `SPECIAL ${Object.values(c.special).join('/')} traits [${c.traits}] perks [${c.perks}] level ${c.level}`
    const refused = r.refused.map((x) => x.id)
    if (JSON.stringify(refused) !== JSON.stringify(e.refused))
        add('refused', `refused [${refused}], CE [${e.refused}] — ${r.refused.map((x) => x.error).join('; ')}: ${who}`)
    for (const [s, v] of Object.entries(e.stats)) {
        if (r.stats[s] !== v) add(`stat ${s}`, `${s} ${r.stats[s]}, CE ${v}: ${who}`)
    }
    const extra = r.valid.filter((p) => !e.valid.includes(p))
    const missing = e.valid.filter((p) => !r.valid.includes(p))
    for (const p of extra) add(`offered ${p}`, `perk ${p} offered, CE not: ${who}`)
    for (const p of missing) add(`missing ${p}`, `perk ${p} not offered, CE does: ${who}`)
    for (const [k, v] of Object.entries(e.after)) {
        if (r.after[k] !== v) add(`levelup ${k}`, `level-up ${k} ${r.after[k]}, CE ${v} (gain ${c.gain}): ${who}`)
    }
    return bad
}

async function play(cases, map) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.PERKCHECK_PORT || 8138)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, map, 'lua')
        const results = []
        for (let i = 0; i < cases.length; i += 200) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.perkTry(cs), cases.slice(i, i + 200)),
                120000,
                'perkTry',
            )
            for (const x of r) results.push({ ...x, case: x.case + i })
        }
        return { results, pageErrors: session.errors }
    } finally {
        if (session) await close(session.browser)
        server.kill()
    }
}

async function main() {
    const args = process.argv.slice(2)
    const opt = (name, def) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : def
    }
    const n = Number(opt('--cases', 2000))
    const seed = Number(opt('--seed', 1))
    const data = opt('--data', dataDir(path.join(here, '..'), undefined))
    const ceDir = opt('--ce', path.join(data, 'raw', 'fallout2-ce', 'src'))
    if (!fs.existsSync(path.join(ceDir, 'perk.cc'))) {
        console.error(`perkcheck: no CE source at ${ceDir} (--ce DIR)`)
        process.exit(2)
    }
    const ce = readCePerks(
        fs.readFileSync(path.join(ceDir, 'perk.cc'), 'utf8'),
        fs.readFileSync(path.join(ceDir, 'perk_defs.h'), 'utf8'),
    )
    const cases = makeCases(ce, n, seed)
    const t0 = Date.now()
    const { results, pageErrors } = await play(cases, opt('--map', 'artemple'))
    const groups = new Map()
    let count = 0
    for (const r of results) {
        for (const f of compare(cases[r.case], r, ce)) {
            count++
            if (!groups.has(f.key)) groups.set(f.key, [])
            groups.get(f.key).push(f)
        }
    }
    const keys = [...groups.keys()].sort()
    if (args.includes('--json')) console.log(JSON.stringify(keys.map((k) => groups.get(k)), null, 1))
    else {
        for (const k of keys) {
            const g = groups.get(k)
            console.log(`${k}: ${g.length}× — ${g[0].text}`)
            if (args.includes('--verbose')) for (const f of g.slice(1, 4)) console.log(`    ${f.text}`)
        }
    }
    if (pageErrors.length) console.log(`page errors: ${pageErrors.slice(0, 5).join(' | ')}`)
    console.log(
        `perkcheck: ${results.filter((r) => !r.error).length}/${n} characters (seed ${seed}) in ` +
            `${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
    )
    if (keys.length) process.exitCode = 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => {
        console.error(e)
        process.exit(2)
    })
}
