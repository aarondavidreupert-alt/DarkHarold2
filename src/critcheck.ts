// The critical checker's in-page half (tools/critcheck.mjs): critical hits and critical failures,
// each case on a fresh RNG seed so the reference can draw the same numbers. Per case one of:
//   - hit: Combat.computeCriticalHit (CE combat.cc attackComputeCriticalHit) — a defender (the dude
//     or a proto critter, with or without a weapon in its right hand), a hit location, the
//     attacker's Better Criticals and weapon; reports the multiplier, the flags, the message id;
//   - fail: Combat.computeCriticalFailure (CE combat.cc attackComputeCriticalFailure) — an attacker
//     (the dude or a critter) with a Luck, a weapon (or none), the rounds in the attack, the game
//     day; reports the attacker's flags, the AP left, the rounds, the damage calls it made (HIT_SELF,
//     EXPLODE, RANDOM_HIT: rounds and multiplier) and whether a random target was asked for.
// Facts the reference needs from DH2's data (kill type, proto flags, the weapon's failure type, its
// perk, hidden or not, the stats) are reported with each result. Everything is put back.
import { world } from './state/world.js'
import type { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { Combat } from './combat.js'
import { attackInit, HIT_LOCATIONS } from './combat/Combat.js'
import { ActionPoints } from './combat/actionPoints.js'
import { randomBetween, randomSeedExact } from './random.js'

export type CritCase =
    | {
          kind: 'hit'
          seed: number
          defender: number // pid, -1 the dude
          defWeapon: number // pid in the defender's right hand, -1 none
          location: number // CE hit location
          betterCrit: number // the attacker's STAT_BETTER_CRITICALS bonus
          weapon: number // the attacker's weapon pid, -1 none
      }
    | {
          kind: 'fail'
          seed: number
          attacker: number // pid, -1 the dude
          luck: number
          weapon: number // pid, -1 none
          rounds: number // the rounds of this attack (Attack.ammoQuantity)
          loaded: number // the rounds in the weapon
          day: number
      }

export interface CritResult {
    case: number
    error?: string
    multiplier?: number
    defenderFlags?: number
    attackerFlags?: number
    message?: number
    ap?: number
    rounds?: number
    damage?: { rounds: number; multiplier: number }[]
    randomTarget?: boolean
    facts?: {
        killType: number
        protoFlags: number // the critter proto's flags (CRITTER_INVULNERABLE, CRITTER_NO_DROP)
        stats: Record<string, number>
        weaponPerk: number
        critFail: number // the weapon's proto critFail, -1 none
        attackMode: number // the weapon proto's attackMode (CE extendedFlags), -1 none
        hidden: boolean // the defender's (hit) or attacker's (fail) weapon is a hidden item
        ammo: number // the weapon's rounds loaded
    }
}

const STATS = ['STR', 'PER', 'END', 'CHA', 'INT', 'AGI', 'LUK', 'Better Criticals']

export function critTry(cases: CritCase[]): CritResult[] {
    const p = world.player!
    const keep = { time: world.gameTickTime, AP: p.AP, right: p.rightHand, inv: p.inventory.slice() }
    const keepLuck = p.stats.getBase('LUK')
    const keepBC = p.stats.getBase('Better Criticals')
    const out: CritResult[] = []
    const fake = Object.create(Combat.prototype) as Combat & {
        attackComputeDamage(a: unknown, rounds: number, multiplier: number): void
        aiRandomTarget(a: unknown): Critter | null
    }
    let calls: { rounds: number; multiplier: number }[] = []
    let asked = false
    fake.attackComputeDamage = (_a, rounds, multiplier) => {
        calls.push({ rounds, multiplier })
    }
    fake.aiRandomTarget = () => {
        asked = true
        return null
    }
    const critter = (pid: number): Critter => {
        if (pid < 0) {
            return p
        }
        const c = createObjectWithPID(pid) as Critter
        c.position = { ...p.position }
        c.elevation = p.elevation
        c.inventory = []
        c.leftHand = undefined
        c.rightHand = undefined
        return c
    }
    const weapon = (pid: number, rounds: number): Obj | null => {
        if (pid < 0) {
            return null
        }
        const w = createObjectWithPID(pid) as Obj & { ammoQuantity?: number; ammoTypePid?: number }
        w.ammoQuantity = rounds
        w.ammoTypePid = w.pro?.extra?.ammoPID ?? -1
        return w
    }
    const facts = (c: Critter, w: Obj | null) => ({
        killType: c.killType ?? -1,
        protoFlags: c.pro?.extra?.flags ?? 0,
        stats: Object.fromEntries(STATS.map((s) => [s, c.getStat(s)])),
        weaponPerk: w?.pro?.extra?.perk ?? -1,
        critFail: w ? (w.pro?.extra?.critFail ?? -1) : -1,
        attackMode: w ? (w.pro?.extra?.attackMode ?? 0) : -1,
        hidden: !!w && ((w.pro?.extra?.itemFlags ?? 0) & 0x08) !== 0,
        ammo: (w as { ammoQuantity?: number } | null)?.ammoQuantity ?? 0,
    })
    try {
        cases.forEach((c, i) => {
            try {
                calls = []
                asked = false
                if (c.kind === 'hit') {
                    const d = critter(c.defender)
                    const dw = c.defender >= 0 ? weapon(c.defWeapon, 0) : null
                    if (dw) {
                        d.inventory = [dw]
                        d.rightHand = dw as Critter['rightHand']
                    }
                    const a = critter(0x1000000 | 1)
                    a.stats.setBase('Better Criticals', c.betterCrit)
                    const w = weapon(c.weapon, 1)
                    const at = attackInit(a, d, w, HIT_LOCATIONS[c.location])
                    randomSeedExact(c.seed)
                    randomBetween(0, 100) // tools/combatcheck.mjs seeded(): the draw after a seed
                    const multiplier = fake.computeCriticalHit(at)
                    const f = facts(d, dw)
                    // the attacker's side: its weapon's perk, its Better Criticals
                    f.weaponPerk = w?.pro?.extra?.perk ?? -1
                    f.stats['attacker Better Criticals'] = a.getStat('Better Criticals')
                    out.push({
                        case: i,
                        multiplier,
                        defenderFlags: at.defenderFlags >>> 0,
                        attackerFlags: at.attackerFlags >>> 0,
                        message: at.criticalMessageId,
                        facts: f,
                    })
                } else {
                    world.gameTickTime = c.day * 864000 + 1000
                    const a = critter(c.attacker)
                    a.stats.setBase('LUK', c.luck)
                    const w = weapon(c.weapon, c.loaded)
                    if (w) {
                        a.inventory = [w]
                        a.rightHand = w as Critter['rightHand']
                    }
                    a.AP = new ActionPoints(a)
                    a.AP.combat = 7
                    const d = critter(0x1000000 | 1)
                    const at = attackInit(a, d, w, 'torso')
                    at.ammoQuantity = c.rounds
                    randomSeedExact(c.seed)
                    randomBetween(0, 100)
                    fake.computeCriticalFailure(at)
                    out.push({
                        case: i,
                        attackerFlags: at.attackerFlags >>> 0,
                        ap: a.AP.combat,
                        rounds: at.ammoQuantity,
                        damage: calls,
                        randomTarget: asked,
                        facts: facts(a, w),
                    })
                    if (c.attacker < 0) {
                        p.rightHand = keep.right
                        p.inventory = keep.inv.slice()
                    }
                }
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        world.gameTickTime = keep.time
        p.AP = keep.AP
        p.rightHand = keep.right
        p.inventory = keep.inv
        p.stats.setBase('LUK', keepLuck)
        p.stats.setBase('Better Criticals', keepBC)
    }
    return out
}
