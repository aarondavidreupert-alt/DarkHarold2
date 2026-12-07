// npm run critcheck — critical hits and critical failures against fallout2-ce.
// Seeded cases (--cases N --seed S) go through dh2check.critTry (src/critcheck.ts); every case starts
// on its own RNG seed (random.cc randomSeedExact and the one draw tools/combatcheck.mjs seeded() makes),
// so the reference draws the same numbers. The expected outcome follows CE combat.cc:
//   - attackComputeCriticalHit: 2 for a CRITTER_INVULNERABLE defender; d100 + Better Criticals picks
//     the effect (20/45/70/90/100, then 5); gPlayerCriticalHitTable for the dude, else
//     gCriticalHitTables[kill type]; its flags and message, the massive flags and message when
//     statRoll (stat.cc: d10 against stat + modifier) fails; DAM_CRIP_RANDOM → _do_random_cripple
//     (d4); an Enhanced Knockout weapon adds DAM_KNOCKED_OUT; _attackFindInvalidFlags drops DAM_DROP
//     for a CRITTER_NO_DROP defender or a hidden item in its right hand;
//   - attackComputeCriticalFailure: DAM_HIT off; nothing more for an invulnerable attacker or the dude
//     before day 6; d100 − 5 × (LK − 5) picks the _cf_table effect (20/50/75/95) of the weapon's
//     critical failure type (−1 → 0); DAM_CRITICAL and the flags, _attackFindInvalidFlags;
//     HIT_SELF / EXPLODE damage, LOSE_TURN (AP 0), LOSE_AMMO (the rounds loaded, ranged only),
//     CRIP_RANDOM, RANDOM_HIT (no target here: the defender stays the one aimed at).
// The tables, _cf_table, criticalsInit's sfall fixes (mode 2, the default) and _attack_subtype are read
// from raw/fallout2-ce/src itself, not from DH2's copies.
//
//   node tools/critcheck.mjs [--cases N] [--seed S] [--data DIR] [--map NAME] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'
import { randomSeedExact, randomBetween } from '../js/random.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const ceSrc = (f) =>
    fs.readFileSync(path.join(here, '..', 'raw', 'fallout2-ce', 'src', f), 'utf8').replace(/\r\n/g, '\n')

/** The names of every `enum { ... }` in some C headers, numbered as C does. */
export function ceEnums(texts) {
    const names = {}
    const value = (expr) => {
        const js = expr.replace(/\b[A-Z_][A-Z0-9_]*\b/g, (n) => (n in names ? String(names[n]) : n))
        return Function(`"use strict"; return (${js})`)()
    }
    for (const text of texts) {
        const clean = text.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')
        for (const m of clean.matchAll(/enum\b[^{;]*\{([^}]*)\}/g)) {
            let next = 0
            for (const part of m[1].split(',')) {
                const [name, expr] = part.split('=').map((s) => s.trim())
                if (!/^[A-Za-z_]\w*$/.test(name ?? '')) {
                    continue
                }
                try {
                    next = expr !== undefined ? value(expr) : next
                } catch {
                    continue
                }
                names[name] = next
                next++
            }
        }
    }
    return names
}

/** A C initializer (`{ { 4, DAM_BYPASS, ... }, ... }`) as nested arrays. */
function initializer(body, names) {
    const js = body
        .replace(/\/\/[^\n]*/g, '')
        .replace(/\{/g, '[')
        .replace(/\}/g, ']')
        .replace(/\b[A-Z_][A-Z0-9_]*\b/g, (n) => {
            if (!(n in names)) {
                throw new Error(`critcheck: unknown name ${n}`)
            }
            return String(names[n])
        })
    return Function(`"use strict"; return ${js}`)()
}

/** combat.cc's critical tables after criticalsInit (mode 2), _cf_table; item.cc _attack_subtype. */
export function ceCriticalData(combatCc, itemCc, names) {
    const block = (text, decl) => {
        const i = text.indexOf(decl)
        if (i < 0) {
            throw new Error(`critcheck: ${decl} not found`)
        }
        const start = text.indexOf('{', i)
        let depth = 0
        for (let k = start; k < text.length; k++) {
            if (text[k] === '{') {
                depth++
            } else if (text[k] === '}' && --depth === 0) {
                return text.slice(start, k + 1)
            }
        }
        throw new Error(`critcheck: ${decl} not closed`)
    }
    const tables = initializer(block(combatCc, 'gCriticalHitTables[SFALL_KILL_TYPE_COUNT]'), names)
    const player = initializer(block(combatCc, 'gPlayerCriticalHitTable[HIT_LOCATION_COUNT]'), names)
    const cf = initializer(block(combatCc, '_cf_table[WEAPON_CRITICAL_FAILURE_TYPE_COUNT]'), names)
    const subtype = initializer(block(itemCc, '_attack_subtype[9]'), names)
    // criticalsInit: the mode 2 / 3 block of criticalsSetValue calls
    const init = block(combatCc, 'static void criticalsInit()\n{')
    const fixes = block(init, 'if (mode == 2 || mode == 3)')
    for (const m of fixes.matchAll(/criticalsSetValue\(([^;]*)\);/g)) {
        const [kt, loc, eff, member, v] = initializer(`{${m[1]}}`, names)
        const t = kt === names.SFALL_KILL_TYPE_COUNT ? player : tables[kt]
        t[loc][eff][member] = v
    }
    return { tables, player, cf, subtype }
}

/** The RNG as the page has it at the start of a case. */
function seeded(seed) {
    randomSeedExact(seed)
    randomBetween(0, 100)
}

const STATS = ['STR', 'PER', 'END', 'CHA', 'INT', 'AGI', 'LUK']

export function ceCriticalHit(c, f, data, names) {
    seeded(c.seed)
    if (f.protoFlags & names.CRITTER_INVULNERABLE && c.defender >= 0) {
        return { multiplier: 2, defenderFlags: 0, attackerFlags: 0 }
    }
    const chance = randomBetween(1, 100) + f.stats['attacker Better Criticals']
    const effect = chance <= 20 ? 0 : chance <= 45 ? 1 : chance <= 70 ? 2 : chance <= 90 ? 3 : chance <= 100 ? 4 : 5
    const d = c.defender < 0 ? data.player[c.location][effect] : data.tables[f.killType][c.location][effect]
    let flags = d[1]
    let message = d[5]
    if (d[2] !== -1) {
        const value = f.stats[STATS[d[2]]] + d[3]
        if (!(randomBetween(1, 10) <= value)) {
            flags |= d[4]
            message = d[6]
        }
    }
    if (flags & names.DAM_CRIP_RANDOM) {
        flags = ceRandomCripple(flags, names)
    }
    if (f.weaponPerk === names.PERK_WEAPON_ENHANCED_KNOCKOUT) {
        flags |= names.DAM_KNOCKED_OUT
    }
    const noDrop = (c.defender >= 0 && f.protoFlags & names.CRITTER_NO_DROP) || f.hidden
    if (noDrop) {
        flags &= ~names.DAM_DROP
    }
    return { multiplier: d[0], defenderFlags: flags >>> 0, attackerFlags: names.DAM_CRITICAL, message }
}

function ceRandomCripple(flags, names) {
    flags &= ~names.DAM_CRIP_RANDOM
    return (
        flags |
        [names.DAM_CRIP_LEG_LEFT, names.DAM_CRIP_LEG_RIGHT, names.DAM_CRIP_ARM_LEFT, names.DAM_CRIP_ARM_RIGHT][
            randomBetween(0, 3)
        ]
    )
}

export function ceCriticalFailure(c, f, data, names) {
    seeded(c.seed)
    // attackInit: DAM_HIT is not set yet; attackComputeCriticalFailure takes it off anyway
    let flags = 0
    const out = { attackerFlags: 0, ap: 7, rounds: c.rounds, damage: [], randomTarget: false }
    if (c.attacker >= 0 && f.protoFlags & names.CRITTER_INVULNERABLE) {
        return out
    }
    if (c.attacker < 0 && c.day < 6) {
        return out
    }
    const attackType = c.weapon < 0 ? names.ATTACK_TYPE_UNARMED : data.subtype[f.attackMode & 0xf]
    const index = f.critFail === -1 ? 0 : f.critFail
    const chance = randomBetween(1, 100) - 5 * (f.stats.LUK - 5)
    const effect = chance <= 20 ? 0 : chance <= 50 ? 1 : chance <= 75 ? 2 : chance <= 95 ? 3 : 4
    const cf = data.cf[index][effect]
    if (cf === 0) {
        return out
    }
    flags |= names.DAM_CRITICAL | cf
    const noDrop = (c.attacker >= 0 && f.protoFlags & names.CRITTER_NO_DROP) || f.hidden
    if (noDrop) {
        flags &= ~names.DAM_DROP
    }
    const ranged = attackType === names.ATTACK_TYPE_RANGED
    if (flags & names.DAM_HIT_SELF) {
        out.damage.push({ rounds: ranged ? out.rounds : 1, multiplier: 2 })
    } else if (flags & names.DAM_EXPLODE) {
        out.damage.push({ rounds: 1, multiplier: 2 })
    }
    if (flags & names.DAM_LOSE_TURN) {
        out.ap = 0
    }
    if (flags & names.DAM_LOSE_AMMO) {
        if (ranged) {
            out.rounds = f.ammo
        } else {
            flags &= ~names.DAM_LOSE_AMMO
        }
    }
    // the page stubs attackComputeDamage (no draws), so the cripple roll comes next as in CE
    if (flags & names.DAM_CRIP_RANDOM) {
        flags = ceRandomCripple(flags, names)
    }
    if (flags & names.DAM_RANDOM_HIT) {
        out.randomTarget = true // _combat_ai_random_target: none here, attack->oops stays
    }
    out.attackerFlags = flags >>> 0
    return out
}

export function makeCases(items, critters, n, seed) {
    const d = dice(seed)
    const weapons = [...items.values()].filter((p) => p.extra.subType === 3)
    const pid = (list) => 0x1000000 | (d.pick(list).pid & 0xffffff)
    const cases = []
    for (let i = 0; i < n; i++) {
        const s = d.int(1, 0x7fffffff)
        if (d.chance(0.5)) {
            cases.push({
                kind: 'hit',
                seed: s,
                defender: d.chance(0.2) ? -1 : pid(critters),
                defWeapon: d.chance(0.4) ? d.pick(weapons).pid : -1,
                location: d.int(0, 8),
                betterCrit: d.pick([0, 0, 0, 20, 40, 60]),
                weapon: d.chance(0.8) ? d.pick(weapons).pid : -1,
            })
        } else {
            const w = d.chance(0.85) ? d.pick(weapons) : null
            cases.push({
                kind: 'fail',
                seed: s,
                attacker: d.chance(0.4) ? -1 : pid(critters),
                luck: d.int(1, 10),
                weapon: w ? w.pid : -1,
                rounds: d.int(1, 15),
                loaded: d.int(0, w?.extra?.maxAmmo ?? 0),
                day: d.pick([0, 3, 5, 6, 7, 30]),
            })
        }
    }
    return cases
}

export function compare(c, r, data, names) {
    const out = []
    const label =
        c.kind === 'hit'
            ? `hit ${c.defender < 0 ? 'dude' : c.defender & 0xffffff} loc ${c.location} BC+${c.betterCrit} w ${c.weapon} dw ${c.defWeapon} seed ${c.seed}`
            : `fail ${c.attacker < 0 ? 'dude' : c.attacker & 0xffffff} LK ${c.luck} w ${c.weapon} day ${c.day} seed ${c.seed}`
    if (r.error) {
        return [{ key: `${c.kind}: error`, text: `${label}: ${r.error.split('\n')[0]}` }]
    }
    const exp = c.kind === 'hit' ? ceCriticalHit(c, r.facts, data, names) : ceCriticalFailure(c, r.facts, data, names)
    for (const k of Object.keys(exp)) {
        const a = JSON.stringify(r[k])
        const b = JSON.stringify(exp[k])
        if (a !== b) {
            out.push({ key: `${c.kind}: ${k}`, text: `${label}: DH2 ${a}, CE ${b}` })
        }
    }
    return out
}

async function play(cases, map) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.CRITCHECK_PORT || 8159)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, map, 'lua')
        const results = []
        for (let i = 0; i < cases.length; i += 250) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.critTry(cs), cases.slice(i, i + 250)),
                180000,
                'critTry',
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

export function ceNames() {
    return ceEnums(['obj_types.h', 'proto_types.h', 'stat_defs.h', 'combat_defs.h', 'perk_defs.h', 'item.h'].map(ceSrc))
}

async function main() {
    const args = process.argv.slice(2)
    const opt = (name, def) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : def
    }
    const n = Number(opt('--cases', 3000))
    const seed = Number(opt('--seed', 1))
    const data = opt('--data', dataDir(path.join(here, '..'), undefined))
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    const items = new Map(
        Object.values(pro.items)
            .filter((p) => p?.extra)
            .map((p) => [p.pid, p]),
    )
    const critterList = Object.values(pro.critters).filter((p) => p?.extra?.baseStats)
    const names = ceNames()
    const ce = ceCriticalData(ceSrc('combat.cc'), ceSrc('item.cc'), names)
    const cases = makeCases(items, critterList, n, seed)
    const t0 = Date.now()
    const { results, pageErrors } = await play(cases, opt('--map', 'artemple'))
    const groups = new Map()
    let count = 0
    for (const r of results) {
        for (const f of compare(cases[r.case], r, ce, names)) {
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
    const hits = cases.filter((c) => c.kind === 'hit').length
    console.log(
        `critcheck: ${results.filter((r) => !r.error).length}/${n} cases (${hits} hits, ${n - hits} failures; seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
