// npm run statuscheck — knock-downs, knock-outs, lost turns and crippled arms against fallout2-ce.
// Seeded cases (--cases N --seed S) go through dh2check.statusTry (src/statuscheck.ts); the expected
// outcome follows CE:
//   - combat.cc _set_new_results: nothing for a CRITTER_INVULNERABLE critter; DAM_DEAD removes every
//     queued event of the critter (queueRemoveEvents), DAM_KNOCKED_OUT replaces its knockout event
//     (the sfall fix) with one in 10 × (35 − 3 × END) ticks; the flags take KNOCKED_OUT, KNOCKED_DOWN,
//     the cripples, DEAD and LOSE_TURN of the new ones;
//   - critter.cc knockoutEventProcess: a dead critter stays; otherwise knocked out → knocked down, and
//     out of combat it stands up at once (animation.cc _dude_standup clears DAM_KNOCKED_DOWN);
//   - combat.cc _combat_standup: 3 AP (1 for the dude with Quick Recovery), never below 0, then up;
//   - combat.cc _combat_turn: KNOCKED_OUT, DEAD or LOSE_TURN skip the turn and LOSE_TURN is used up;
//   - combat.cc _combat_check_bad_shot in its order: a dead defender, both arms crippled (with a
//     weapon), one arm and a two-handed weapon, the AP (the critter's combat AP against the attack's
//     cost), the range, no ammo, the line of fire for ranged and thrown attacks and reach over 1. The
//     cost, range, distance, ammo and line of fire are DH2's (npm run combatcheck / aicheck check them).
//
//   node tools/statuscheck.mjs [--cases N] [--seed S] [--data DIR] [--map NAME] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

// obj_types.h
export const DAM = {
    KNOCKED_OUT: 0x01,
    KNOCKED_DOWN: 0x02,
    CRIP_LEG_LEFT: 0x04,
    CRIP_LEG_RIGHT: 0x08,
    CRIP_ARM_LEFT: 0x10,
    CRIP_ARM_RIGHT: 0x20,
    BLIND: 0x40,
    DEAD: 0x80,
    LOSE_TURN: 0x8000,
}
const DAM_CRIP = DAM.CRIP_LEG_LEFT | DAM.CRIP_LEG_RIGHT | DAM.CRIP_ARM_LEFT | DAM.CRIP_ARM_RIGHT | DAM.BLIND
const DAM_CRIP_ARM_ANY = DAM.CRIP_ARM_LEFT | DAM.CRIP_ARM_RIGHT
const KEPT = DAM.KNOCKED_OUT | DAM.KNOCKED_DOWN | DAM_CRIP | DAM.DEAD | DAM.LOSE_TURN
const CRITTER_INVULNERABLE = 0x400
const WEAPON_TWO_HAND = 0x02

/** combat.cc _set_new_results → {flags, knockout: [ticks], others} */
export function ceSetNewResults(c, end, invulnerable) {
    if (invulnerable) return { flags: c.flags0, knockout: [], others: c.others }
    let knockout = []
    let others = c.others
    if (c.flags & DAM.DEAD) others = 0
    else if (c.flags & DAM.KNOCKED_OUT) knockout = [10 * (35 - 3 * end)]
    return { flags: (c.flags0 | (c.flags & KEPT)) >>> 0, knockout, others }
}

/** critter.cc knockoutEventProcess (+ _dude_standup out of combat) */
export function ceWake(flags0, combat) {
    if (flags0 & DAM.DEAD) return flags0
    let flags = (flags0 & ~(DAM.KNOCKED_OUT | DAM.KNOCKED_DOWN)) | DAM.KNOCKED_DOWN
    if (!combat) flags &= ~DAM.KNOCKED_DOWN
    return flags >>> 0
}

/** combat.cc _combat_standup → {ap, flags} */
export function ceStandup(c) {
    const cost = c.player && c.quickRecovery ? 1 : 3
    return { ap: cost > c.ap ? 0 : c.ap - cost, flags: (c.flags0 & ~DAM.KNOCKED_DOWN) >>> 0 }
}

/** combat.cc _combat_turn's head → {skipped, flags} */
export function ceTurn(flags0) {
    if ((flags0 & (DAM.KNOCKED_OUT | DAM.DEAD | DAM.LOSE_TURN)) === 0) return { skipped: false, flags: flags0 }
    return { skipped: true, flags: (flags0 & ~DAM.LOSE_TURN) >>> 0 }
}

/** combat.cc _combat_check_bad_shot over DH2's facts */
export function ceBadShot(c, f) {
    if (c.dead) return 'dead'
    if (f.real) {
        if (c.flags0 & DAM.CRIP_ARM_LEFT && c.flags0 & DAM.CRIP_ARM_RIGHT) return 'bothArmsCrippled'
        if (c.flags0 & DAM_CRIP_ARM_ANY && f.twoHanded) return 'armCrippled'
    }
    if (f.cost > c.ap) return 'notEnoughAp'
    if (f.range < f.distance) return 'outOfRange'
    if (f.capacity > 0 && f.rounds === 0) return 'noAmmo'
    if ((f.attackType === 'ranged' || f.attackType === 'throw' || f.range > 1) && f.blocked) return 'aimBlocked'
    return 'ok'
}

export function makeCases(items, critters, n, seed) {
    const d = dice(seed)
    const weapons = [...items.values()].filter((p) => p.extra.subType === 3)
    const bipeds = critters.filter((p) => (p.extra.bodyType ?? 0) === 0)
    const pid = (list) => 0x1000000 | (d.pick(list).pid & 0xffffff)
    const flags = () => {
        let f = 0
        for (const [bit, p] of [
            [DAM.KNOCKED_OUT, 0.2],
            [DAM.KNOCKED_DOWN, 0.3],
            [DAM.CRIP_LEG_LEFT, 0.15],
            [DAM.CRIP_LEG_RIGHT, 0.15],
            [DAM.CRIP_ARM_LEFT, 0.25],
            [DAM.CRIP_ARM_RIGHT, 0.25],
            [DAM.BLIND, 0.1],
            [DAM.DEAD, 0.05],
            [DAM.LOSE_TURN, 0.2],
            [0x100, 0.2], // DAM_HIT — not kept
            [0x4000, 0.1], // DAM_DROP — not kept
        ])
            if (d.chance(p)) f |= bit
        return f >>> 0
    }
    const cases = []
    for (let i = 0; i < n; i++) {
        const kind = d.pick(['results', 'results', 'wake', 'standup', 'turn', 'badshot', 'badshot', 'badshot'])
        if (kind === 'results') {
            cases.push({
                kind,
                pid: pid(critters),
                end: d.int(1, 10),
                flags0: flags(),
                flags: flags(),
                others: d.int(0, 3),
            })
        } else if (kind === 'wake') {
            cases.push({ kind, pid: pid(critters), flags0: flags(), combat: d.chance(0.5) })
        } else if (kind === 'standup') {
            cases.push({
                kind,
                player: d.chance(0.5),
                quickRecovery: d.chance(0.5),
                ap: d.pick([0, 1, 2, 3, 4, 8]),
                flags0: flags() | DAM.KNOCKED_DOWN,
            })
        } else if (kind === 'turn') {
            cases.push({ kind, pid: pid(critters), flags0: flags() })
        } else {
            const w = d.chance(0.8) ? d.pick(weapons) : null
            cases.push({
                kind,
                pid: pid(bipeds),
                flags0: flags() & ~(DAM.DEAD | DAM.KNOCKED_OUT),
                weapon: w ? w.pid : -1,
                rounds: w && d.chance(0.8) ? d.int(1, Math.max(1, w.extra.maxAmmo ?? 1)) : 0,
                ap: d.int(0, 10),
                defender: pid(critters),
                dir: d.int(0, 5),
                distance: d.pick([1, 1, 2, 3, 5, 8, 12, 20, 30]),
                dead: d.chance(0.1),
            })
        }
    }
    return cases
}

export function compare(c, r, critters) {
    if (r.error) return [{ key: `${c.kind} error`, text: r.error.split('\n').slice(0, 2).join(' | ') }]
    const out = []
    const hex = (v) => '0x' + (v >>> 0).toString(16)
    const diff = (key, got, want, how) => {
        if (JSON.stringify(got) !== JSON.stringify(want))
            out.push({ key, text: `${how}: DH2 ${JSON.stringify(got)}, CE ${JSON.stringify(want)}` })
    }
    if (c.kind === 'results') {
        const inv = ((critters.get(c.pid)?.extra?.flags ?? 0) & CRITTER_INVULNERABLE) !== 0
        const e = ceSetNewResults(c, r.end, inv)
        const how = `${hex(c.flags0)} + ${hex(c.flags)}, END ${r.end}${inv ? ', invulnerable' : ''}`
        diff('results flags', hex(r.flags), hex(e.flags), how)
        diff('knockout event', r.knockout, e.knockout, how)
        diff('events left', r.others, e.others, how)
    } else if (c.kind === 'wake') {
        diff('wake flags', hex(r.flags), hex(ceWake(c.flags0, c.combat)), `${hex(c.flags0)}, combat ${c.combat}`)
    } else if (c.kind === 'standup') {
        const e = ceStandup(c)
        const how = `${c.player ? 'dude' : 'critter'}${c.quickRecovery ? ' Quick Recovery' : ''}, ${c.ap} AP`
        diff('standup AP', r.ap, e.ap, how)
        diff('standup flags', hex(r.flags), hex(e.flags), how)
    } else if (c.kind === 'turn') {
        const e = ceTurn(c.flags0)
        diff('turn skipped', r.skipped, e.skipped, hex(c.flags0))
        diff('turn flags', hex(r.flags), hex(e.flags), hex(c.flags0))
    } else {
        const e = ceBadShot(c, r.facts)
        if (e !== r.bad) {
            out.push({
                key: 'bad shot',
                text: `weapon ${c.weapon}, ${hex(c.flags0)}, ${c.ap} AP, dead ${c.dead}, facts ${JSON.stringify(r.facts)}: DH2 ${r.bad}, CE ${e}`,
            })
        }
    }
    return out
}

async function play(cases, map) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.STATUSCHECK_PORT || 8157)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, map, 'lua')
        const results = []
        for (let i = 0; i < cases.length; i += 250) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.statusTry(cs), cases.slice(i, i + 250)),
                180000,
                'statusTry',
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
    const data = opt('--data', dataDir(path.join(here, '..'), undefined))
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    const items = new Map(
        Object.values(pro.items)
            .filter((p) => p?.extra)
            .map((p) => [p.pid, p]),
    )
    const critterList = Object.values(pro.critters).filter((p) => p?.extra?.baseStats)
    const critters = new Map(critterList.map((p) => [0x1000000 | (p.pid & 0xffffff), p]))
    const cases = makeCases(items, critterList, n, seed)
    const t0 = Date.now()
    const { results, pageErrors } = await play(cases, opt('--map', 'artemple'))
    const groups = new Map()
    let count = 0
    for (const r of results) {
        for (const f of compare(cases[r.case], r, critters)) {
            count++
            if (!groups.has(f.key)) groups.set(f.key, [])
            groups.get(f.key).push(f)
        }
    }
    const keys = [...groups.keys()].sort()
    if (args.includes('--json'))
        console.log(
            JSON.stringify(
                keys.map((k) => groups.get(k)),
                null,
                1,
            ),
        )
    else {
        for (const k of keys) {
            const g = groups.get(k)
            console.log(`${k}: ${g.length}× — ${g[0].text}`)
            if (args.includes('--verbose')) for (const f of g.slice(1, 6)) console.log(`    ${f.text}`)
        }
    }
    if (pageErrors.length) console.log(`page errors: ${pageErrors.slice(0, 5).join(' | ')}`)
    const kinds = {}
    for (const c of cases) kinds[c.kind] = (kinds[c.kind] ?? 0) + 1
    console.log(
        `statuscheck: ${results.filter((r) => !r.error).length}/${n} cases (${Object.entries(kinds)
            .map(([k, v]) => `${v} ${k}`)
            .join(
                ', ',
            )}; seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
    )
    if (keys.length) process.exitCode = 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => {
        console.error(e)
        process.exit(2)
    })
}
