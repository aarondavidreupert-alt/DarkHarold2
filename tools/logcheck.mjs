// npm run logcheck — the combat messages against fallout2-ce combat.cc _combat_display. Seeded cases
// (dh2check.logTry, src/logcheck.ts) build an Attack — attacker and defender each the dude or a proto
// critter of either gender, alive or dead before the attack; the critter hit instead (oops); both sides'
// flags and damage; the hit location; the critical message; up to three extras; the attacker's weapon —
// with the dude's gender, STR, Weapon Handling and the combat message preference set; DH2's log lines
// are compared with CE's:
//   - 107 when the dude's weapon needs more strength (weaponGetMinStrengthRequired, − 3 with Weapon
//     Handling) than he has;
//   - the "Oops!" line (base + 8 the dude was hit instead, else base + 9 with the oops's name);
//   - the defender's line when hit and not dead: torso (an uncalled shot is the torso after
//     attackCompute) critical 520/524/528, else combatCopyDamageAmountDescription; other locations
//     511/521/525 critical, 512/522/526, with hitLocationGetName (1000 + 10 × _art_alias_num + loc);
//     then, verbose and critical with a critical message, that message (and on death a line of its own
//     plus "<name> was killed"), else combatAddDamageFlagsDescription;
//   - the attacker's line when alive: a miss (515, critical 514/533/534 with its flags) and the damage
//     the attacker took;
//   - each extra still alive: its damage and flags.
// CE keeps one text buffer through the function; a missing message leaves it as it was (kept here).
//
//   node tools/logcheck.mjs [--cases N] [--seed S] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'
import { parseMsg } from './xpcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

// obj_types.h
export const DAM_DEAD = 0x80
export const DAM_HIT = 0x100
export const DAM_CRITICAL = 0x200
const HIT_LOCATION_TORSO = 3 // combat_defs.h
const HIT_LOCATION_UNCALLED = 8

/** art.cc artInit: the file names and _anon_alias — the number after a line's first comma, else the tribal male's index. */
export function parseLst(text) {
    const lines = text.split(/\r?\n/)
    const names = lines.map((l) => l.split(/[,\s]/)[0].toLowerCase())
    const vaultGuy = Math.max(0, names.indexOf('hmwarr'))
    const alias = lines.map((l) => {
        const i = l.indexOf(',')
        return i >= 0 ? parseInt(l.slice(i + 1), 10) || 0 : vaultGuy
    })
    return { alias, names }
}

/** snprintf with %s and %d. */
export function cfmt(s, ...args) {
    let i = 0
    return s.replace(/%[sd]/g, () => String(args[i++] ?? ''))
}

/**
 * _combat_display: the lines. `w` holds the actors {dude, name, female, art, dead}: attacker, defender,
 * oops, extras (art: the critters.lst index of its fid); `msg` combat.msg; `alias` the art aliases.
 */
export function ceDisplay(c, w, msg, alias) {
    const lines = []
    const get = (num) => (Object.hasOwn(msg, num) ? msg[num] : null)
    const male = (o) => !o.female
    const dudeMale = !c.dudeFemale
    const { attacker, defender, oops } = w
    if (attacker.dude && c.weapon >= 0) {
        const st = w.minST - (c.handling ? 3 : 0)
        if (st > c.str && get(107) !== null) {
            lines.push(get(107))
        }
    }
    const hit = (c.attackerFlags & DAM_HIT) !== 0
    const critical = (c.attackerFlags & DAM_CRITICAL) !== 0
    const main = hit ? defender : attacker
    const you = get(dudeMale ? 506 : 556) ?? ''
    let mainName
    let base
    if (main.dude) {
        mainName = you
        base = dudeMale ? 500 : 550
    } else {
        mainName = main.name
        base = male(main) ? 600 : 700
    }
    let text = ''
    const printf = (num, ...args) => {
        const t = get(num)
        if (t !== null) {
            text = cfmt(t, ...args)
        }
    }
    // combatCopyDamageAmountDescription
    const amount = (o, damage) => {
        let id = o.dude ? (dudeMale ? 500 : 550) : male(o) ? 600 : 700
        const name = o.dude ? (get(id + 6) ?? '') : o.name
        id += damage === 0 ? 27 : damage === 1 ? 23 : 13
        if (damage <= 1) {
            printf(id, name)
        } else {
            printf(id, name, damage)
        }
    }
    // combatAddDamageFlagsDescription
    const flagsText = (flags, o) => {
        const num = o.dude ? (dudeMale ? 200 : 250) : male(o) ? 300 : 400
        const cat = (id) => {
            const t = get(id)
            if (t !== null) {
                text += t
            }
        }
        if (flags === 0) {
            return
        }
        if ((flags & DAM_DEAD) !== 0) {
            cat(108)
            cat(num + 7)
            return
        }
        const bits = []
        for (let i = 0; i < 32; i++) {
            const bit = 2 ** i
            if (bit !== DAM_CRITICAL && bit !== DAM_HIT && Math.floor(flags / bit) % 2 === 1) {
                bits.push(i)
            }
        }
        if (bits.length !== 0) {
            for (let i = 0; i < bits.length - 1; i++) {
                text += ', '
                cat(num + bits[i])
            }
            cat(108)
            cat(num + bits[bits.length - 1])
        }
    }
    if (oops !== defender && hit) {
        // every defender here is a critter
        if (oops.dude) {
            printf(base + 8, mainName)
        } else {
            printf(base + 9, mainName, oops.name)
        }
        text += '.'
        lines.push(text)
    }
    if (hit && !defender.dead) {
        text = ''
        const loc = c.location === HIT_LOCATION_UNCALLED ? HIT_LOCATION_TORSO : c.location
        const dmg = c.defenderDamage
        if (loc === HIT_LOCATION_TORSO) {
            if (critical) {
                const id = dmg === 0 ? base + 28 : dmg === 1 ? base + 24 : base + 20
                if (dmg <= 1) {
                    printf(id, mainName)
                } else {
                    printf(id, mainName, dmg)
                }
            } else {
                amount(defender, dmg)
            }
        } else {
            const locName = get(1000 + 10 * (alias[defender.art] ?? 0) + loc)
            if (locName !== null) {
                const id = critical
                    ? dmg === 0
                        ? base + 25
                        : dmg === 1
                          ? base + 21
                          : base + 11
                    : dmg === 0
                      ? base + 26
                      : dmg === 1
                        ? base + 22
                        : base + 12
                if (dmg <= 1) {
                    printf(id, mainName, locName)
                } else {
                    printf(id, mainName, locName, dmg)
                }
            }
        }
        if (!c.brief && critical && c.critMessage !== -1) {
            const t = get(c.critMessage)
            if (t !== null) {
                text += t
            }
            if ((c.defenderFlags & DAM_DEAD) !== 0) {
                text += '.'
                lines.push(text)
                const killed = defender.dude ? (male(defender) ? 207 : 257) : male(defender) ? 307 : 407
                const k = get(killed)
                if (k !== null) {
                    text = `${mainName} ${k}`
                }
            }
        } else {
            flagsText(c.defenderFlags, defender)
        }
        text += '.'
        lines.push(text)
    }
    if (!attacker.dead) {
        if (!hit) {
            const d = c.attackerDamage
            const id = critical ? (d === 0 ? base + 14 : d === 1 ? base + 33 : base + 34) : base + 15
            if (d <= 1) {
                printf(id, mainName)
            } else {
                printf(id, mainName, d)
            }
            flagsText(c.attackerFlags, attacker)
            text += '.'
            lines.push(text)
        }
        if ((hit || !critical) && c.attackerDamage > 0) {
            amount(attacker, c.attackerDamage)
            flagsText(c.attackerFlags, attacker)
            text += '.'
            lines.push(text)
        }
    }
    c.extras.forEach((x, k) => {
        const o = w.extras[k]
        if (!o.dead) {
            amount(o, x.damage)
            flagsText(x.flags, o)
            text += '.'
            lines.push(text)
        }
    })
    return lines
}

/**
 * The actors as CE sees them: genders and deaths the case's, names DH2's, art the critter's fid (its
 * proto's) — the dude's fid is his art's line in critters.lst.
 */
export function actors(c, r, names) {
    const f = r.facts
    const who = (spec, fact) => ({
        dude: spec.who === 'dude',
        name: fact.name,
        female: spec.who === 'dude' ? c.dudeFemale : spec.female,
        art: spec.who === 'dude' ? Math.max(0, names.indexOf(fact.artName)) : fact.art,
        dead: spec.dead,
    })
    const attacker = who(c.attacker, f.attacker)
    const defender = who(c.defender, f.defender)
    const oops =
        c.oops === 'defender'
            ? defender
            : c.oops === 'dude'
              ? { dude: true, name: '', female: c.dudeFemale, art: 0, dead: false }
              : { dude: false, name: f.oops.name, female: false, art: f.oops.art, dead: false }
    const extras = c.extras.map((x, k) => ({
        dude: false,
        name: f.extras[k].name,
        female: x.female,
        art: f.extras[k].art,
        dead: x.dead,
    }))
    return { attacker, defender, oops, extras, minST: f.minST }
}

const OTHER_FLAGS = [0x1, 0x2, 0x4, 0x8, 0x10, 0x20, 0x40, 0x80, 0x400, 0x800, 0x1000, 0x4000, 0x8000, 0x20000, 0x80000]

export function makeCases(pids, weapons, critMessages, n, seed) {
    const d = dice(seed)
    const flags = (p) => {
        let f = 0
        for (const b of OTHER_FLAGS) {
            if (d.chance(p)) {
                f |= b
            }
        }
        return f >>> 0
    }
    const damage = () => d.pick([0, 1, d.int(2, 99)])
    const cases = []
    for (let i = 0; i < n; i++) {
        const critter = () => ({ who: 'critter', pid: d.pick(pids), female: d.chance(0.4), dead: d.chance(0.1) })
        const dude = () => ({ who: 'dude', pid: 0, female: false, dead: d.chance(0.1) })
        const roles = d.int(0, 2) // 0 neither, 1 the dude attacks, 2 the dude is attacked
        const attacker = roles === 1 ? dude() : critter()
        const defender = roles === 2 ? dude() : critter()
        const oops = d.chance(0.6) ? 'defender' : roles === 0 && d.chance(0.4) ? 'dude' : 'other'
        const extras = []
        const ne = d.pick([0, 0, 0, 1, 2, 3])
        for (let k = 0; k < ne; k++) {
            extras.push({
                pid: d.pick(pids),
                female: d.chance(0.4),
                dead: d.chance(0.15),
                damage: damage(),
                flags: flags(0.08),
            })
        }
        cases.push({
            attacker,
            defender,
            oops,
            attackerFlags: ((d.chance(0.6) ? DAM_HIT : 0) | (d.chance(0.35) ? DAM_CRITICAL : 0) | flags(0.05)) >>> 0,
            defenderFlags: flags(0.12),
            attackerDamage: d.chance(0.6) ? 0 : damage(),
            defenderDamage: damage(),
            location: d.int(0, 8),
            critMessage: d.chance(0.25) ? -1 : d.pick(critMessages),
            extras,
            weapon: d.chance(0.25) ? -1 : d.pick(weapons),
            dudeFemale: d.chance(0.5),
            str: d.int(1, 10),
            handling: d.chance(0.3),
            brief: d.chance(0.3),
        })
    }
    return cases
}

export function compare(c, r, msg, lst) {
    if (r.error) {
        return [{ key: 'error', text: r.error.split('\n')[0] }]
    }
    const w = actors(c, r, lst.names)
    const exp = ceDisplay(c, w, msg, lst.alias)
    const out = []
    const label = `${c.attacker.who} → ${c.defender.who} flags ${c.attackerFlags.toString(16)}/${c.defenderFlags.toString(16)} loc ${c.location}${c.brief ? ' brief' : ''}`
    const facts = [w.attacker, w.defender, w.oops, ...w.extras]
    for (const o of facts) {
        if (!o.dude && o.name === '') {
            out.push({ key: 'fact: unnamed critter', text: label })
            break
        }
    }
    const n = Math.max(exp.length, r.lines.length)
    for (let i = 0; i < n; i++) {
        if (exp[i] !== r.lines[i]) {
            const kind = exp.length !== r.lines.length ? `line count ${r.lines.length} vs ${exp.length}` : `line ${i}`
            out.push({
                key: `lines: ${exp.length !== r.lines.length ? 'count' : 'text'}`,
                text: `${label}: ${kind}: DH2 ${JSON.stringify(r.lines)}, CE ${JSON.stringify(exp)}`,
            })
            break
        }
    }
    return out
}

export function loadData(data) {
    const game = path.join(data, 'data', 'text', 'english', 'game')
    const msg = parseMsg(fs.readFileSync(path.join(game, 'combat.msg'), 'latin1'))
    const lst = parseLst(fs.readFileSync(path.join(data, 'data', 'art', 'critters', 'critters.lst'), 'latin1'))
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    return { msg, lst, pro }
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
    const { msg, lst, pro } = loadData(dataDir(root, undefined))
    const pids = Object.values(pro.critters)
        .filter((p) => p?.extra?.baseStats)
        .map((p) => (0x1000000 | p.pid) >>> 0)
    const weapons = Object.values(pro.items)
        .filter((p) => p?.extra?.minST !== undefined)
        .map((p) => p.pid)
    const critMessages = Object.keys(msg)
        .map(Number)
        .filter((k) => k >= 5000 && k < 7200)
    const cases = makeCases(pids, weapons, critMessages, n, seed)
    const t0 = Date.now()
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const port = Number(process.env.LOGCHECK_PORT || 8167)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    const results = []
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        for (let i = 0; i < cases.length; i += 300) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.logTry(cs), cases.slice(i, i + 300)),
                180000,
                'logTry',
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
        for (const f of compare(cases[r.case], r, msg, lst)) {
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
        `logcheck: ${results.filter((r) => !r.error).length}/${n} attacks (seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
