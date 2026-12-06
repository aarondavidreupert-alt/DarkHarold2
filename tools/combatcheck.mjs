// Combat checker (npm run combatcheck): random attacks — every weapon of proto/pro.json with
// its ammo, the player or a critter as attacker, random target critters, armor, distance,
// light, hit location, perks, traits, blindness, knock-down, difficulty — set up in the
// browser (dh2check.combatTry, src/combatcheck.ts), and DH2's hit chance, critical chance,
// damage and knockback compared with the CE formulas of tools/ceCombat.mjs (combat.cc
// attackDetermineToHit / attackCompute / attackComputeDamage, item.cc weaponGetDamage).
//
// Usage: node tools/combatcheck.mjs [--cases N] [--seed S] [--map M] [--data DIR]
//        [--baseline FILE] [--update] [--json] [--verbose]
// Needs the extracted game data (local only, like npm run smoke).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import * as ce from './ceCombat.mjs'
import { randomSeedExact, randomBetween } from '../js/random.js'

const here = path.dirname(fileURLToPath(import.meta.url))

// mulberry32: the case generator's own seeded dice (the cases repeat for a seed)
/** randomSeedExact(seed) and one discarded draw: right after a seed, CE random.cc randomBetween
 *  always returns a value in the bottom tenth (the game seeds once and draws 100000 times in
 *  randomValidatePrerandom). Every checker seeds its cases through this, here and in the page. */
export function seeded(seed) {
    randomSeedExact(seed)
    randomBetween(0, 100)
}

export function dice(seed) {
    let a = seed >>> 0
    const next = () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    const int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1))
    const pick = (list) => list[Math.floor(next() * list.length)]
    return { next, int, pick, chance: (p) => next() < p }
}

const REGIONS = Object.keys(ce.HIT_LOCATION_PENALTY).filter((r) => r !== 'uncalled')
const PERKS = ['Sharpshooter', 'Weapon Handling', 'Bonus Ranged Damage', 'Bonus HtH Damage', 'Living Anatomy', 'Pyromaniac']
const TRAITS = ['One Hander', 'Finesse']
const LIGHTS = [0, 13107, 26214, 26215, 39321, 39322, 52428, 52429, 65536]

/** The weapons, ammo, armor and critters cases are built from. */
export function protoPools(pro) {
    const items = Object.values(pro.items).filter(Boolean)
    const weapons = items.filter((p) => p.extra?.subType === 3 && (p.extra.attackMode & 0xf) !== 0)
    const ammo = items.filter((p) => p.extra?.subType === 4)
    const armor = items.filter((p) => p.extra?.subType === 0)
    const critters = Object.values(pro.critters).filter((p) => p && p.extra?.baseStats && p.pid !== 0x1000000)
    return { weapons, ammo, armor, critters }
}

/** Random cases (src/combatcheck.ts CombatCase). */
export function makeCases(pools, n, seed) {
    const d = dice(seed)
    const cases = []
    for (let i = 0; i < n; i++) {
        const weapon = d.chance(0.08) ? null : d.pick(pools.weapons)
        const fits = weapon ? pools.ammo.filter((a) => a.extra.caliber === weapon.extra.caliber) : []
        const ammo = weapon && weapon.extra.caliber && fits.length ? d.pick(fits) : null
        const second = weapon ? (weapon.extra.attackMode >> 4) & 0xf : 0
        const player = d.chance(0.6)
        const perks = []
        if (player) {
            for (const p of PERKS) if (d.chance(0.25)) perks.push(p)
            if (perks.includes('Sharpshooter') && d.chance(0.5)) perks.push('Sharpshooter')
        }
        cases.push({
            attackerPid: player ? null : 0x1000000 | d.pick(pools.critters).pid,
            weaponPid: weapon ? weapon.pid : null,
            ammoPid: ammo ? ammo.pid : null,
            secondary: second !== 0 && d.chance(0.4),
            stats: player
                ? { PER: d.int(1, 10), STR: d.int(1, 10), LUK: d.int(1, 10), AGI: d.int(1, 10) }
                : undefined,
            perks,
            traits: player ? TRAITS.filter(() => d.chance(0.25)) : [],
            blind: d.chance(0.1),
            targetPid: 0x1000000 | d.pick(pools.critters).pid, // pro.json keeps the pid without its type byte
            armorPid: d.chance(0.6) ? d.pick(pools.armor).pid : null,
            knocked: d.chance(0.1),
            multihex: d.chance(0.1),
            distance: d.int(1, 45),
            dir: d.int(0, 5),
            region: d.chance(0.5) ? 'torso' : d.pick(REGIONS),
            light: d.pick(LIGHTS),
            difficulty: d.pick([75, 100, 100, 125]),
            sameTeam: d.chance(0.2),
            seed: d.int(1, 2 ** 30),
            critMult: d.pick([2, 2, 2, 3, 4, 5, 6]),
            bypass: d.chance(0.1),
        })
    }
    return cases
}

/** CE's numbers for a case and what the page reported for it. */
export function expect(c, r, protos) {
    const weapon = c.weaponPid === null ? null : protos.items[c.weaponPid]
    const ammo = c.ammoPid === null ? null : protos.items[c.ammoPid]
    const armor = c.armorPid === null ? null : protos.items[c.armorPid]
    const target = protos.critters[c.targetPid & 0xffffff]
    const attackerPro = c.attackerPid === null ? null : protos.critters[c.attackerPid & 0xffffff]
    const isPlayer = c.attackerPid === null
    const rank = (p) => (c.perks ?? []).filter((x) => x === p).length
    const traits = c.traits ?? []
    // objectGetDistanceBetweenTiles: one less per multi-hex object
    let distance = c.distance
    if (attackerPro && (((attackerPro.flags ?? 0) >>> 0) & 0x800) !== 0) distance--
    if (c.multihex) distance--
    distance = Math.max(0, distance)
    const a = {
        isPlayer,
        weapon,
        secondary: c.secondary,
        ammo,
        skills: r.skills,
        PER: r.stats.PER,
        STR: r.stats.STR,
        sharpshooter: rank('Sharpshooter'),
        weaponHandling: rank('Weapon Handling') > 0,
        oneHander: traits.includes('One Hander'),
        blind: !!c.blind,
        distance,
        lof: r.lof,
        targetAC: ce.critterStat(target, 'AC', armor),
        targetMultihex: !!c.multihex,
        knocked: !!c.knocked,
        light: c.light,
        ambient: r.ambient,
        region: c.region,
        difficulty: c.difficulty,
        sameTeam: isPlayer || !!c.sameTeam,
    }
    const out = { hit: ce.toHit(a), crit: ce.critChance(r.stats['Critical Chance'], c.region) }
    // critterGetStat for the attacker's PER (blindness −5, never below 1) and STR
    const base = (s) => (isPlayer ? (c.stats?.[s] ?? 5) : ce.critterStat(attackerPro, s))
    out.PER = Math.max(1, Math.min(10, base('PER') - (c.blind ? 5 : 0)))
    out.STR = Math.max(1, Math.min(10, base('STR')))
    if (weapon) {
        const [lo, hi] = ce.damageRange(weapon, c.secondary, r.stats.Melee, isPlayer, rank('Bonus HtH Damage'))
        seeded(c.seed)
        const type = ce.DAMAGE_TYPES[weapon.extra.dmgType ?? 0]
        const dm = ce.damage({
            isPlayer,
            weapon,
            secondary: c.secondary,
            ammo,
            rd: randomBetween(lo, hi),
            critMult: c.critMult,
            bypass: !!c.bypass,
            DT: ce.critterStat(target, 'DT ' + type, armor),
            DR: ce.critterStat(target, 'DR ' + type, armor),
            finesse: traits.includes('Finesse'),
            bonusRanged: rank('Bonus Ranged Damage'),
            livingAnatomy: rank('Living Anatomy') > 0,
            pyromaniac: rank('Pyromaniac') > 0,
            killType: target.extra.killType,
            targetMultihex: !!c.multihex,
            noKnockback: ((target.extra.flags ?? 0) & 0x4000) !== 0, // CRITTER_NO_KNOCKBACK
            difficulty: c.difficulty,
            sameTeam: isPlayer || !!c.sameTeam,
        })
        out.damage = dm.damage
        out.knockback = dm.knockback
    }
    return out
}

function describe(c, protos) {
    const name = (pid) => (pid === null ? '-' : String(pid))
    const w = c.weaponPid === null ? 'punch' : `weapon ${c.weaponPid}${c.secondary ? ' (2nd)' : ''}`
    const who = c.attackerPid === null ? 'player' : `critter ${name(c.attackerPid & 0xffffff)}`
    void protos
    return `${who} ${w} ammo ${name(c.ammoPid)} → critter ${c.targetPid & 0xffffff} armor ${name(c.armorPid)} d${c.distance} ${c.region}`
}

/** Compare one case: [{ key, field, dh2, ce, text }]. */
export function compare(c, r, protos) {
    if (r.error) return [{ key: `error ${r.error.split('\n')[0]}`, field: 'error', text: r.error }]
    if (!r.gridOk) return []
    const e = expect(c, r, protos)
    const bad = []
    const add = (field, dh2, want, group) => {
        if (dh2 === want) return
        bad.push({ key: `${field} ${group}`, field, dh2, ce: want, text: `${field} ${dh2}, CE ${want}: ${describe(c)}` })
    }
    const wkey = c.weaponPid === null ? 'punch' : `weapon ${c.weaponPid}${c.secondary ? '/2' : ''}`
    add('PER', r.stats.PER, e.PER, c.attackerPid === null ? 'player' : 'critter')
    add('STR', r.stats.STR, e.STR, c.attackerPid === null ? 'player' : 'critter')
    add('hit', r.hit, e.hit, wkey)
    add('crit', r.crit, e.crit, c.region)
    if (e.damage !== undefined) {
        add('damage', r.damage, e.damage, wkey)
        add('knockback', r.knockback, e.knockback, wkey)
    }
    return bad
}

async function play(cases, map) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.COMBATCHECK_PORT || 8137)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, map, 'lua')
        const results = []
        for (let i = 0; i < cases.length; i += 200) {
            const part = cases.slice(i, i + 200)
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.combatTry(cs), part),
                120000,
                'combatTry',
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
    const n = Number(opt('--cases', 3000))
    const seed = Number(opt('--seed', 1))
    const map = opt('--map', 'artemple')
    const data = opt('--data', dataDir(path.join(here, '..'), undefined))
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    const protos = {
        items: Object.fromEntries(Object.values(pro.items).filter(Boolean).map((p) => [p.pid & 0xffffff, p])),
        critters: Object.fromEntries(Object.values(pro.critters).filter(Boolean).map((p) => [p.pid & 0xffffff, p])),
    }
    const cases = makeCases(protoPools(pro), n, seed)
    const t0 = Date.now()
    const { results, pageErrors } = await play(cases, map)
    const findings = []
    const groups = new Map()
    for (const r of results) {
        for (const f of compare(cases[r.case], r, protos)) {
            findings.push(f)
            if (!groups.has(f.key)) groups.set(f.key, [])
            groups.get(f.key).push(f)
        }
    }
    const keys = [...groups.keys()].sort()
    const baselineFile = opt('--baseline', null)
    let known = []
    if (baselineFile && fs.existsSync(baselineFile) && !args.includes('--update')) {
        known = JSON.parse(fs.readFileSync(baselineFile, 'utf8')).keys ?? []
    }
    const fresh = keys.filter((k) => !known.includes(k))
    if (args.includes('--json')) {
        console.log(JSON.stringify({ cases: n, seed, findings: keys.map((k) => groups.get(k)) }, null, 1))
    } else {
        for (const k of args.includes('--verbose') ? keys : fresh) {
            const g = groups.get(k)
            console.log(`${k}: ${g.length}× — ${g[0].text}`)
        }
    }
    if (pageErrors.length) console.log(`page errors: ${pageErrors.slice(0, 5).join(' | ')}`)
    const checked = results.filter((r) => r.gridOk && !r.error).length
    console.log(
        `combatcheck: ${checked}/${n} cases (seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ` +
            `${findings.length} mismatches in ${keys.length} groups${baselineFile ? `, ${fresh.length} new` : ''}`,
    )
    if (args.includes('--update') && baselineFile) {
        fs.writeFileSync(baselineFile, JSON.stringify({ seed, cases: n, keys }, null, 1) + '\n')
        console.log(`baseline written: ${keys.length} groups`)
    } else if (baselineFile ? fresh.length : keys.length) {
        process.exitCode = 1
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => {
        console.error(e)
        process.exit(2)
    })
}
