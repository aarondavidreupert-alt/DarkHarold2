// The kill experience checker's in-page half (tools/xpcheck.mjs). Two kinds of case, each on a fresh
// RNG seed:
//   - kill: a victim (a proto critter on the dude's team or another one, an INT, who hit it before)
//     dies from an attack (by the dude, a teammate of the dude, an enemy of the victim, or the victim's
//     own teammate; the intended target or not; its destroy_p_proc overriding or not): noteHit (CE
//     _apply_damage's who-hit-me), then Combat.perish (CE _damage_object's death). Reported: who hit
//     it now (a role), the fight's experience and the kill counter of its kill type;
//   - give: Combat.giveExps (CE _combat_give_exps) for an amount, with the dude unhurt or not, alive or
//     dead; reported: the experience gained and the message line.
// The dude's experience, hit points and the kill counters are put back.
import { world } from './state/world.js'
import type { Critter } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { Combat } from './combat.js'
import { noteHit } from './combat/whoHitMe.js'
import { killCounts } from './critter.js'
import { randomBetween, randomSeedExact } from './random.js'

export type Role = 'none' | 'dude' | 'ally' | 'enemy' | 'buddy'

export interface XpCase {
    kind: 'kill' | 'give'
    seed: number
    victim: number // pid
    victimTeam: 'player' | 'other'
    int: number // the victim's INT
    attacker: Role // dude, ally (the dude's team), enemy (neither team), buddy (the victim's team)
    prior: Role // who hit the victim before
    accidental: boolean
    override: boolean
    xp: number // give
    full: boolean // give: the dude at full hit points
    dead: boolean // give: the dude dead
}

export interface XpResult {
    case: number
    error?: string
    who?: Role
    exps?: number
    kills?: number // the kill counter of the victim's kill type, added
    facts?: { xpValue: number; killType: number; playerTeam: number }
    gained?: number
    line?: string | null
}

const OTHER_TEAM = 77
const ENEMY_TEAM = 78

export function xpTry(cases: XpCase[]): XpResult[] {
    const p = world.player!
    const keep = {
        xp: p.stats.getBase('Experience'),
        hp: p.stats.getBase('HP'),
        dead: p.dead,
        kills: new Map(killCounts),
    }
    const out: XpResult[] = []
    const log = document.getElementById('displayLog')
    try {
        cases.forEach((c, i) => {
            try {
                if (c.kind === 'kill') {
                    const fake = Object.create(Combat.prototype) as Combat
                    fake.combatExps = 0
                    const critter = (team: number): Critter => {
                        const m = createObjectWithPID(0x1000000 | 1) as Critter
                        m.position = { ...p.position }
                        m.elevation = p.elevation
                        m.teamNum = team
                        return m
                    }
                    const victimTeam = c.victimTeam === 'player' ? p.teamNum : OTHER_TEAM
                    const make = (r: Role): Critter | null =>
                        r === 'none'
                            ? null
                            : r === 'dude'
                              ? p
                              : r === 'ally'
                                ? critter(p.teamNum)
                                : r === 'enemy'
                                  ? critter(ENEMY_TEAM)
                                  : critter(victimTeam)
                    const victim = createObjectWithPID(c.victim) as Critter
                    victim.position = { ...p.position }
                    victim.elevation = p.elevation
                    victim.teamNum = victimTeam
                    victim.stats.setBase('INT', c.int)
                    const prior = make(c.prior)
                    const attacker = make(c.attacker)!
                    victim.whoHitMe = prior
                    victim.dead = true
                    victim._script = c.override
                        ? ({ _didOverride: true } as unknown as typeof victim._script)
                        : undefined
                    const kt = victim.killType ?? 0
                    const k0 = killCounts.get(kt) ?? 0
                    randomSeedExact(c.seed)
                    randomBetween(0, 100)
                    noteHit(victim, attacker, c.accidental)
                    fake.perish(victim, attacker)
                    const w = victim.whoHitMe ?? null
                    const who: Role =
                        w === null ? 'none' : w === prior ? c.prior : w === attacker ? c.attacker : ('?' as Role)
                    out.push({
                        case: i,
                        who,
                        exps: fake.combatExps,
                        kills: (killCounts.get(kt) ?? 0) - k0,
                        facts: { xpValue: victim.pro?.extra?.XPValue ?? 0, killType: kt, playerTeam: p.teamNum },
                    })
                } else {
                    p.dead = c.dead
                    // no level-up: the experience at the start of the level, amounts below 1000
                    const level = p.getStat('Level') || 1
                    p.stats.setBase('Experience', (1000 * level * (level - 1)) / 2)
                    const max = p.getStat('Max HP')
                    p.stats.setBase('HP', c.full ? max : Math.max(1, max - 3))
                    const before = p.stats.get('Experience')
                    const last0 = log?.lastElementChild ?? null
                    randomSeedExact(c.seed)
                    randomBetween(0, 100)
                    Combat.giveExps(c.xp)
                    const last1 = log?.lastElementChild ?? null
                    out.push({
                        case: i,
                        gained: p.stats.get('Experience') - before,
                        line: last1 && last1 !== last0 ? (last1.textContent ?? '').replace(/^•/, '') : null,
                    })
                    p.dead = keep.dead
                }
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        p.stats.setBase('Experience', keep.xp)
        p.stats.setBase('HP', keep.hp)
        p.dead = keep.dead
        killCounts.clear()
        for (const [k, v] of keep.kills) {
            killCounts.set(k, v)
        }
    }
    return out
}
