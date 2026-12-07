// npm run xpcheck — experience for kills against fallout2-ce. Seeded cases (dh2check.xpTry,
// src/xpcheck.ts):
//   - kill: combat.cc _apply_damage for a defender that died: _critter_set_who_hit_me(defender,
//     attacker) (for the intended target, or any defender but the dude) — set when the teams differ,
//     else only when statRoll(defender, STAT_INTELLIGENCE, -1) fails (randomBetween(1, 10) above
//     INT − 1) and not both are party members; then _damage_object: unless the destroy_p_proc
//     overrode it, a who-hit-me that is the dude or on the dude's team adds critterGetExp (the proto's
//     experience) to _combat_exps and counts the kill (killsIncByType);
//   - give: _combat_give_exps — nothing at 0 or below or with the dude dead; pcAddExperience (the gain
//     is DH2's: npm run perkcheck compares it); proto.msg 621 "%s … %d …" with the prefix 622 +
//     randomBetween(0, 3), or 626 when the dude is unhurt and randomBetween(0, 100) > 65.
// proto.msg is read from the game data as message.cc does ({num}{}{text}).
//
//   node tools/xpcheck.mjs [--cases N] [--seed S] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice, seeded } from './combatcheck.mjs'
import { randomBetween } from '../js/random.js'

const here = path.dirname(fileURLToPath(import.meta.url))

/** message.cc messageListLoad: {num}{audio}{text} entries (text may span lines). */
export function parseMsg(text) {
    const out = {}
    for (const m of text.matchAll(/\{(\d+)\}\{[^}]*\}\{([^}]*)\}/g)) {
        out[Number(m[1])] = m[2].replace(/\r?\n/g, '')
    }
    return out
}

/** _apply_damage's who-hit-me and _damage_object's experience for one kill. */
export function ceKill(c, f) {
    seeded(c.seed)
    const team = {
        dude: f.playerTeam,
        ally: f.playerTeam,
        enemy: 'enemy',
        buddy: c.victimTeam === 'player' ? f.playerTeam : 'other',
    }
    const victimTeam = c.victimTeam === 'player' ? f.playerTeam : 'other'
    let who = c.prior
    // the defender is never the dude here, so `!v5 || defender != gDude` holds
    if (victimTeam !== team[c.attacker]) {
        who = c.attacker
    } else {
        const chance = randomBetween(1, 10) // statRoll: PRIMARY_STAT_MIN..MAX
        const failed = !(chance <= c.int - 1)
        // `!objectIsPartyMember(defender) || …`: the victim is no party member, so a failed roll sets it
        if (failed) {
            who = c.attacker
        }
    }
    const credited = !c.override && (who === 'dude' || (who !== 'none' && team[who] === f.playerTeam))
    return { who, exps: credited ? f.xpValue : 0, kills: credited ? 1 : 0 }
}

/** _combat_give_exps. */
export function ceGive(c, gained, msg) {
    if (c.xp <= 0 || c.dead) {
        return { line: null }
    }
    seeded(c.seed)
    let prefix = randomBetween(0, 3) + 622
    if (c.full && randomBetween(0, 100) > 65) {
        prefix = 626
    }
    return { line: msg[621].replace('%s', msg[prefix]).replace('%d', String(gained)) }
}

export function makeCases(pids, n, seed) {
    const d = dice(seed)
    const roles = ['dude', 'ally', 'enemy', 'buddy']
    const cases = []
    for (let i = 0; i < n; i++) {
        cases.push({
            kind: d.chance(0.75) ? 'kill' : 'give',
            seed: d.int(1, 2 ** 30),
            victim: d.pick(pids),
            victimTeam: d.chance(0.25) ? 'player' : 'other',
            int: d.int(1, 10),
            attacker: d.pick(roles),
            prior: d.pick(['none', ...roles]),
            accidental: d.chance(0.3),
            override: d.chance(0.15),
            xp: d.chance(0.05) ? d.int(-5, 0) : d.int(1, 999),
            full: d.chance(0.5),
            dead: d.chance(0.05),
        })
    }
    return cases
}

export function compare(c, r, msg) {
    if (r.error) {
        return [{ key: 'error', text: r.error.split('\n')[0] }]
    }
    const out = []
    if (c.kind === 'kill') {
        const exp = ceKill(c, r.facts)
        const label = `victim on the ${c.victimTeam} team (INT ${c.int}), hit before by ${c.prior}, killed by ${c.attacker}${c.accidental ? ' (accidental)' : ''}${c.override ? ', override' : ''}`
        for (const k of ['who', 'exps', 'kills']) {
            if (r[k] !== exp[k]) {
                out.push({ key: `kill: ${k}`, text: `${label}: DH2 ${r[k]}, CE ${exp[k]}` })
            }
        }
    } else {
        const exp = ceGive(c, r.gained, msg)
        if (r.line !== exp.line) {
            out.push({
                key: 'give: message',
                text: `${c.xp} XP${c.full ? ', unhurt' : ''}${c.dead ? ', dead' : ''}: DH2 ${JSON.stringify(r.line)}, CE ${JSON.stringify(exp.line)}`,
            })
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
    const n = Number(opt('--cases', 3000))
    const seed = Number(opt('--seed', 1))
    const root = path.join(here, '..')
    const data = dataDir(root, undefined)
    const msg = parseMsg(fs.readFileSync(path.join(data, 'data', 'text', 'english', 'game', 'proto.msg'), 'latin1'))
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    const pids = Object.values(pro.critters)
        .filter((p) => p?.extra?.baseStats)
        .map((p) => (0x1000000 | p.pid) >>> 0)
    const cases = makeCases(pids, n, seed)
    const t0 = Date.now()
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const port = Number(process.env.XPCHECK_PORT || 8165)
    const server = await startServer(root, data, port)
    let session = null
    const results = []
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        for (let i = 0; i < cases.length; i += 300) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.xpTry(cs), cases.slice(i, i + 300)),
                180000,
                'xpTry',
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
        for (const f of compare(cases[r.case], r, msg)) {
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
        `xpcheck: ${results.filter((r) => !r.error).length}/${n} cases (${kinds('kill')} kills, ${kinds('give')} awards; seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
