// The explosion checker's in-page half (tools/explcheck.mjs). Per case a few proto critters are put on
// free tiles around a centre tile (one with no other critter within 8 hexes and no blocker on it), then:
//   - combat: Combat.computeExplosionOnExtras (CE combat.cc _compute_explosion_on_extras) for a grenade
//     or a rocket, centred on the defender (a hit), on the attack's tile (a miss) or on the attacker
//     (DAM_EXPLODE), with extras already in the attack; attackComputeDamage / damageAgainst are
//     recorded, not run. Reported: the extras in order, the attacker's flags, the damage calls;
//   - script: Obj.explosionBlast (CE actions.cc actionExplode, not animated) on a fresh RNG seed;
//     reported: the hit points each critter lost. The fight a survivor would start (a timeout) is
//     dropped.
// Facts the reference needs are reported per placed critter: its tile, dead, NO_BLOCK, SHOOT_THRU,
// hidden, explosion DT / DR, and DH2's line of fire from it to the centre (combatIsShotBlocked, checked
// by combatcheck). Everything placed is taken off the map again.
import { world } from './state/world.js'
import type { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { makePID } from './pro.js'
import { Combat } from './combat.js'
import { attackInit } from './combat/Combat.js'
import { DAM_HIT } from './combat/results.js'
import { combatIsShotBlocked } from './combat/lineOfFire.js'
import { hexDistance, Point } from './geometry.js'
import { fromTileNum, toTileNum } from './tile.js'
import { randomBetween, randomSeedExact } from './random.js'

export interface ExplCritter {
    dx: number // offset from the centre in tile columns / rows
    dy: number
    dead: boolean
    noBlock: boolean
    shootThru: boolean
    hidden: boolean
}

export interface ExplCase {
    kind: 'combat' | 'script'
    start: number // where the search for a free centre tile starts (a tile number)
    seed: number
    critters: ExplCritter[]
    grenade: boolean // combat: grenade (radius 2) or rocket (3)
    from: 'defender' | 'tile' | 'attacker' // combat: the explosion's centre
    attacker: number // combat: index into critters of the attacker, -1 one far away
    defender: number // combat (from 'tile'): index of the defender, -1 one far away
    hit: boolean // combat: DAM_HIT in the attacker's flags before
    before: number[] // combat: extras already in the attack (indexes, -1 a critter elsewhere)
    min: number // script: damage range
    max: number
}

export interface ExplFact {
    tile: number
    dead: boolean
    noBlock: boolean
    shootThru: boolean
    hidden: boolean
    blocked: boolean
    dt: number
    dr: number
    multihex: boolean
}

export interface ExplResult {
    case: number
    error?: string
    center?: number
    placed?: (ExplFact | null)[] // null: its tile was not free, not placed
    extras?: number[] // index into critters, -1 for an extra from `before` that is not placed
    attackerFlags?: number
    calls?: { who: number; rounds: number; multiplier: number }[]
    lost?: number[] // script: hit points lost per placed critter (-1 not placed)
}

const NO_BLOCK = 0x10
const SHOOT_THRU = 0x80000000

export function explTry(cases: ExplCase[]): ExplResult[] {
    const gMap = world.gMap!
    const p = world.player!
    const elev = p.elevation
    const out: ExplResult[] = []
    const fake = Object.create(Combat.prototype) as Combat & {
        attackComputeDamage(a: unknown, rounds: number, multiplier: number): void
        damageAgainst(...args: unknown[]): { damage: number; knockback: number }
    }
    let calls: { who: Critter; rounds: number; multiplier: number }[] = []
    fake.attackComputeDamage = (a, rounds, multiplier) => {
        calls.push({ who: (a as { attacker: Critter }).attacker, rounds, multiplier })
    }
    fake.damageAgainst = (_att, _w, c, rounds, multiplier) => {
        calls.push({ who: c as Critter, rounds: rounds as number, multiplier: multiplier as number })
        return { damage: 0, knockback: 0 }
    }
    const added: Obj[] = []
    const make = (): Critter => {
        const c = createObjectWithPID(0x1000000 | 1) as Critter
        c.elevation = elev
        return c
    }
    const place = (c: Critter, tile: number) => {
        c.position = fromTileNum(tile)
        gMap.addObject(c, elev)
        added.push(c)
    }
    const takeOff = () => {
        const objs = gMap.getObjects(elev)
        for (const o of added) {
            const k = objs.indexOf(o)
            if (k >= 0) {
                objs.splice(k, 1)
            }
        }
        added.length = 0
    }
    const free = (tile: number) => tile >= 0 && tile < 40000 && gMap.blockingObjectAt(tile, elev, 0, null) === null
    const findCenter = (start: number): number => {
        const critters = gMap.getObjects(elev).filter((o) => o.type === 'critter' && o.position)
        for (let k = 0; k < 40000; k++) {
            const t = (start + k * 37) % 40000
            const x = t % 200
            const y = Math.trunc(t / 200)
            if (x < 12 || x > 187 || y < 12 || y > 187 || !free(t)) {
                continue
            }
            const at = fromTileNum(t)
            if (critters.some((o) => hexDistance(o.position, at) <= 8)) {
                continue
            }
            return t
        }
        return -1
    }
    const keepTimeout = window.setTimeout
    try {
        cases.forEach((c, i) => {
            try {
                const center = findCenter(c.start)
                if (center < 0) {
                    throw new Error('no free centre tile')
                }
                const cpos = fromTileNum(center)
                const objs: (Critter | null)[] = []
                const used = new Set<number>()
                // combat: the critter on the centre (the defender of a hit, the attacker of DAM_EXPLODE)
                let central: Critter | null = null
                if (c.kind === 'combat' && c.from !== 'tile') {
                    central = make()
                    place(central, center)
                    used.add(center)
                }
                for (const d of c.critters) {
                    const tile = center + d.dx + 200 * d.dy
                    const pos = fromTileNum(tile)
                    if (used.has(tile) || !free(tile) || hexDistance(pos, cpos) > 4) {
                        objs.push(null)
                        continue
                    }
                    const m = make()
                    place(m, tile)
                    used.add(tile)
                    m.dead = d.dead
                    m.flags =
                        (((m.flags ?? 0) & ~NO_BLOCK & ~SHOOT_THRU) |
                            (d.noBlock ? NO_BLOCK : 0) |
                            (d.shootThru ? SHOOT_THRU : 0)) >>>
                        0
                    m.visible = !d.hidden
                    m.stats.setBase('Max HP', 9999)
                    m.stats.setBase('HP', 9999)
                    objs.push(m)
                }
                const facts = objs.map((m) =>
                    m === null
                        ? null
                        : {
                              tile: toTileNum(m.position),
                              dead: !!m.dead,
                              noBlock: ((m.flags ?? 0) & NO_BLOCK) !== 0,
                              shootThru: (((m.flags ?? 0) >>> 0) & SHOOT_THRU) !== 0,
                              hidden: m.visible === false,
                              blocked: combatIsShotBlocked(m, m.position, cpos, null).blocked,
                              dt: m.damageThreshold('Explosive'),
                              dr: m.damageResistance('Explosive'),
                              multihex: ((m.flags ?? 0) & 0x800) !== 0,
                          },
                )
                if (c.kind === 'combat') {
                    const far = (): Critter => {
                        const m = make()
                        m.position = fromTileNum(center + 12) // not on the map
                        return m
                    }
                    const pick = (k: number) => (k >= 0 && objs[k] ? objs[k]! : far())
                    const attacker = c.from === 'attacker' ? central! : pick(c.attacker)
                    const defender = c.from === 'defender' ? central! : pick(c.defender)
                    const a = attackInit(attacker, defender, null, 'torso')
                    a.attackerFlags = c.from === 'defender' || c.hit ? DAM_HIT : 0
                    a.tile = c.from === 'tile' ? { ...cpos } : null
                    for (const k of c.before) {
                        a.extras.push({ critter: pick(k), damage: 0, flags: 0, knockback: 0 })
                    }
                    calls = []
                    fake.computeExplosionOnExtras(a, c.from === 'attacker', c.grenade)
                    const index = (m: Critter) => objs.indexOf(m)
                    out.push({
                        case: i,
                        center,
                        placed: facts,
                        extras: a.extras.map((e) => index(e.critter as Critter)),
                        attackerFlags: a.attackerFlags,
                        calls: calls.map((x) => ({
                            who: x.who === attacker ? -2 : index(x.who),
                            rounds: x.rounds,
                            multiplier: x.multiplier,
                        })),
                    })
                } else {
                    const bomb = createObjectWithPID(makePID(0, 51), -1) // an item, the explosive
                    bomb.position = { ...cpos }
                    bomb.elevation = elev
                    const before = objs.map((m) => (m ? m.stats.getBase('HP') : -1))
                    randomSeedExact(c.seed)
                    randomBetween(0, 100)
                    ;(window as unknown as { setTimeout: (f: () => void, ms?: number) => number }).setTimeout = () => 0
                    try {
                        ;(
                            bomb as Obj & { explosionBlast(k: Obj, c: Point, e: number, a: number, b: number): void }
                        ).explosionBlast(bomb, cpos, elev, c.min, c.max)
                    } finally {
                        window.setTimeout = keepTimeout
                    }
                    out.push({
                        case: i,
                        center,
                        placed: facts,
                        lost: objs.map((m, k) => (m ? before[k] - m.stats.getBase('HP') : -1)),
                    })
                }
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            } finally {
                takeOff()
            }
        })
    } finally {
        window.setTimeout = keepTimeout
        takeOff()
    }
    return out
}
