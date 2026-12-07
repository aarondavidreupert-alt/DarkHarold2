// npm run apcheck — attack and reload action points against fallout2-ce item.cc
// weaponGetActionPointCost. Seeded cases (dh2check.apTry, src/apcheck.ts):
//   - weapon: the proto's APCost1 / APCost2 by the hit mode (weaponGetPrimaryActionPointCost /
//     weaponGetSecondaryActionPointCost); for the dude − 1 with Fast Shot when weaponGetRange is above 2
//     (a thrown weapon's range is at most 3 × ST, which is never 2 or less), − 1 with Bonus HtH Attacks
//     for a melee or unarmed attack, − 1 with Bonus Rate of Fire for a ranged one
//     (weaponGetAttackTypeForHitMode, _attack_subtype); + 1 aimed; at least 1. The reload
//     (HIT_MODE_*_WEAPON_RELOAD): 1 with PERK_WEAPON_FAST_RELOAD, 0 for the Solar Scorcher, else 2;
//   - unarmed: unarmedGetActionPointCost (combat.cc unarmedInitVanilla's table), then the dude's Bonus
//     HtH Attacks (an unarmed attack), + 1 aimed, at least 1.
//
//   node tools/apcheck.mjs [--cases N] [--seed S] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

const PERK_WEAPON_FAST_RELOAD = 65 // perk_defs.h
const PROTO_ID_SOLAR_SCORCHER = 390 // proto_types.h
// item.cc _attack_subtype
const ATTACK_SUBTYPE = ['none', 'unarmed', 'unarmed', 'melee', 'melee', 'throw', 'ranged', 'ranged', 'ranged']
// combat.cc unarmedInitVanilla: actionPointCost by hit mode
export const UNARMED_AP = {
    4: 3,
    5: 3,
    8: 3,
    9: 3,
    10: 3,
    11: 3,
    12: 6,
    13: 8,
    14: 4,
    15: 4,
    16: 4,
    17: 7,
    18: 7,
    19: 9,
}
// src/unarmed.ts's order of the moves: punch, kick, the advanced punches, the advanced kicks
export const MOVE_HIT_MODES = [4, 5, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]

/** weaponGetActionPointCost for a weapon's primary (slot 1) or secondary (slot 2) attack. */
export function ceWeaponAttack(c, proto) {
    const e = proto.extra
    let ap = c.slot === 1 ? e.APCost1 : e.APCost2
    if (c.dude) {
        const range = c.slot === 1 ? e.maxRange1 : e.maxRange2
        if (c.fastShot && range > 2) {
            ap--
        }
        const mode = c.slot === 1 ? e.attackMode & 0xf : (e.attackMode >> 4) & 0xf
        const type = ATTACK_SUBTYPE[mode]
        if (c.bonusHth && (type === 'melee' || type === 'unarmed')) {
            ap -= 1
        }
        if (c.bonusRof && type === 'ranged') {
            ap -= 1
        }
    }
    if (c.aiming) {
        ap += 1
    }
    return Math.max(1, ap)
}

/** weaponGetActionPointCost for HIT_MODE_*_WEAPON_RELOAD. */
export function ceReload(c, proto) {
    if (proto.extra.perk === PERK_WEAPON_FAST_RELOAD) {
        return 1
    }
    if (c.weapon === PROTO_ID_SOLAR_SCORCHER) {
        return 0
    }
    return 2
}

/** weaponGetActionPointCost for an unarmed hit mode. */
export function ceUnarmed(c) {
    let ap = UNARMED_AP[MOVE_HIT_MODES[c.move]]
    if (c.dude && c.bonusHth) {
        ap -= 1
    }
    if (c.aiming) {
        ap += 1
    }
    return Math.max(1, ap)
}

export function makeCases(weapons, n, seed) {
    const d = dice(seed)
    const cases = []
    for (let i = 0; i < n; i++) {
        const w = d.pick(weapons)
        cases.push({
            kind: d.chance(0.7) ? 'weapon' : 'unarmed',
            dude: d.chance(0.6),
            fastShot: d.chance(0.4),
            bonusHth: d.chance(0.4),
            bonusRof: d.chance(0.4),
            weapon: w.pid,
            slot: w.extra.APCost2 > 0 && d.chance(0.5) ? 2 : 1,
            aiming: d.chance(0.4),
            move: d.int(0, MOVE_HIT_MODES.length - 1),
        })
    }
    return cases
}

/** `items` the item protos by pid. */
export function compare(c, r, items) {
    if (r.error) {
        return [{ key: 'error', text: r.error.split('\n')[0] }]
    }
    const out = []
    const who = `${c.dude ? 'dude' : 'critter'}${c.fastShot && c.dude ? ' fast shot' : ''}${c.bonusHth && c.dude ? ' bonus HtH' : ''}${c.bonusRof && c.dude ? ' bonus ROF' : ''}${c.aiming ? ' aimed' : ''}`
    if (c.kind === 'unarmed') {
        if (r.hitMode !== MOVE_HIT_MODES[c.move]) {
            out.push({
                key: 'unarmed: hit mode',
                text: `move ${c.move}: DH2 ${r.hitMode}, CE ${MOVE_HIT_MODES[c.move]}`,
            })
        }
        const exp = ceUnarmed(c)
        if (r.attack !== exp) {
            out.push({
                key: 'unarmed: attack',
                text: `hit mode ${MOVE_HIT_MODES[c.move]} ${who}: DH2 ${r.attack}, CE ${exp}`,
            })
        }
        return out
    }
    const proto = items[c.weapon]
    const label = `weapon ${c.weapon} slot ${c.slot} (mode ${proto.extra.attackMode.toString(16)}, AP ${proto.extra.APCost1}/${proto.extra.APCost2}, range ${proto.extra.maxRange1}/${proto.extra.maxRange2}) ${who}`
    const exp = ceWeaponAttack(c, proto)
    if (r.attack !== exp) {
        out.push({ key: 'weapon: attack', text: `${label}: DH2 ${r.attack}, CE ${exp}` })
    }
    const reload = ceReload(c, proto)
    if (r.reload !== reload) {
        out.push({
            key: 'weapon: reload',
            text: `weapon ${c.weapon} (perk ${proto.extra.perk}): DH2 ${r.reload}, CE ${reload}`,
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
    const weapons = Object.values(pro.items).filter((p) => p?.extra?.minST !== undefined)
    // pro.json's item keys are not always the pid
    const byPid = Object.fromEntries(
        Object.values(pro.items)
            .filter((p) => p)
            .map((p) => [p.pid, p]),
    )
    const cases = makeCases(weapons, n, seed)
    const t0 = Date.now()
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const port = Number(process.env.APCHECK_PORT || 8170)
    const server = await startServer(root, data, port)
    let session = null
    const results = []
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        for (let i = 0; i < cases.length; i += 500) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.apTry(cs), cases.slice(i, i + 500)),
                180000,
                'apTry',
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
        for (const f of compare(cases[r.case], r, byPid)) {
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
    const kinds = (k) => cases.filter((c) => c.kind === k).length
    console.log(
        `apcheck: ${results.filter((r) => !r.error).length}/${n} cases (${kinds('weapon')} weapons, ${kinds('unarmed')} unarmed; seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
