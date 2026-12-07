// The burst checker's in-page half (tools/burstcheck.mjs): Combat.computeSpray (CE combat.cc
// _compute_spray) for a burst or a flamer's continuous fire, each case on its own RNG seed. The hit
// chance and the two helpers that look at the map are stubbed so the case decides them:
//   - getHitChance → the case's accuracy and critical chance (CE: the attack's attackDetermineToHit
//     and STAT_CRITICAL_CHANCE);
//   - checkRangedMiss (CE _check_ranged_miss) → the case's answer, recorded;
//   - shootAlongPath (CE _shoot_along_path) → per call, the end tile and the rounds DH2 sends down
//     the line are recorded; it answers with the case's rounds on the main target (never more than it
//     was sent) and, when the case says so, one more critter hit.
// The reference works out the rolls, the split of the rounds, the three lines' end tiles from CE
// tile.cc and the final roll. Everything is put back.
import { world } from './state/world.js'
import type { Critter } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { Combat } from './combat.js'
import { randomBetween, randomSeedExact } from './random.js'
import { fromTileNum, toTileNum } from './tile.js'
import type { Point } from './geometry.js'

export interface BurstCase {
    seed: number
    accuracy: number
    crit: number
    rounds: number // the rounds of the burst (CE: min(loaded, burst rounds))
    continuous: boolean
    from: number // the attacker's tile
    to: number // the defender's tile
    range: number
    day: number // criticals only after the first day (random.cc randomTranslateRoll)
    miss: boolean // what checkRangedMiss answers
    hits: number[] // per line (centre, left, right): rounds on the main target
    extra: boolean[] // per line: one more critter hit
}

export interface BurstResult {
    case: number
    error?: string
    roll?: string
    mainHits?: number
    extras?: number
    missAsked?: boolean
    lines?: { end: number; rounds: number }[]
}

export function burstTry(cases: BurstCase[]): BurstResult[] {
    const p = world.player!
    const keepTime = world.gameTickTime
    const out: BurstResult[] = []
    try {
        cases.forEach((c, i) => {
            try {
                world.gameTickTime = c.day * 864000 + 1000
                const a = createObjectWithPID(0x1000000 | 1) as Critter
                const d = createObjectWithPID(0x1000000 | 1) as Critter
                a.position = fromTileNum(c.from)
                d.position = fromTileNum(c.to)
                a.elevation = d.elevation = p.elevation
                const lines: { end: number; rounds: number }[] = []
                let missAsked = false
                const fake = Object.create(Combat.prototype) as Combat
                const stub = fake as unknown as {
                    getHitChance(): { hit: number; crit: number }
                    checkRangedMiss(): boolean
                    shootAlongPath(
                        o: Critter,
                        t: Critter,
                        end: Point,
                        rounds: number,
                        extras: Map<Critter, number>,
                    ): number
                }
                stub.getHitChance = () => ({ hit: c.accuracy, crit: c.crit })
                stub.checkRangedMiss = () => {
                    missAsked = true
                    return c.miss
                }
                stub.shootAlongPath = (_o, _t, end, rounds, extras) => {
                    const k = lines.length
                    lines.push({ end: toTileNum(end), rounds })
                    if (c.extra[k]) {
                        extras.set(createObjectWithPID(0x1000000 | 1) as Critter, 1)
                    }
                    return c.continuous ? 0 : Math.max(0, Math.min(c.hits[k], rounds))
                }
                randomSeedExact(c.seed)
                randomBetween(0, 100) // tools/combatcheck.mjs seeded(): the draw after a seed
                const r = fake.computeSpray(a, d, c.rounds, c.range, c.continuous)
                out.push({
                    case: i,
                    roll: ['CriticalFailure', 'Failure', 'Success', 'CriticalSuccess'][r.roll] ?? String(r.roll),
                    mainHits: r.mainHits,
                    extras: r.extras.size,
                    missAsked,
                    lines,
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        world.gameTickTime = keepTime
    }
    return out
}
