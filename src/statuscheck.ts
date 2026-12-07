// The status effects checker's in-page half (tools/statuscheck.mjs): what knock-downs, knock-outs,
// lost turns and crippled arms do. Per case one of:
//   - results: combat/results.ts setNewResults (CE combat.cc _set_new_results) on a critter with old
//     flags, END and some queued events — the flags kept, the knockout event's ticks, the events left;
//   - wake: knockoutEventProcess (CE critter.cc knockoutEventProcess), in combat or not;
//   - standup: combatStandup (CE combat.cc _combat_standup) — the AP left, Quick Recovery for the dude;
//   - turn: Combat.turnSkipped (CE combat.cc _combat_turn's head) — skipped, the flags after;
//   - badshot: Combat.checkBadShot (CE combat.cc _combat_check_bad_shot) for an attacker with crippled
//     arms or not, a weapon (two-handed or not, loaded or not) or none, some AP, and a defender at a
//     distance, dead or not; the facts it reads (cost, range, distance, the line of fire) are reported
//     so the reference applies CE's order to them.
// Everything is put back.
import { world } from './state/world.js'
import type { Critter } from './object.js'
import type { WeaponObj } from './object/items.js'
import { createObjectWithPID } from './object/factories.js'
import { Combat } from './combat.js'
import { attackTypeOf } from './combat/Combat.js'
import { ActionPoints } from './combat/actionPoints.js'
import { hexInDirectionDistance } from './geometry/hexGrid.js'
import { combatIsShotBlocked } from './combat/lineOfFire.js'
import { combatStandup, knockoutEventProcess, setNewResults } from './combat/results.js'
import { objectDistance } from './combat/hitChance.js'
import { currentUnarmed, unarmedAPCost } from './unarmed.js'
import { ammoGetCapacity, ammoGetQuantity } from './weaponAmmo.js'
import * as Scripting from './scripting.js'

export type StatusCase =
    | { kind: 'results'; pid: number; end: number; flags0: number; flags: number; others: number }
    | { kind: 'wake'; pid: number; flags0: number; combat: boolean }
    | { kind: 'standup'; player: boolean; quickRecovery: boolean; ap: number; flags0: number }
    | { kind: 'turn'; pid: number; flags0: number }
    | {
          kind: 'badshot'
          pid: number
          flags0: number
          weapon: number // pid, -1 none
          rounds: number
          ap: number
          defender: number
          dir: number
          distance: number
          dead: boolean
      }

export interface StatusResult {
    case: number
    error?: string
    flags?: number
    knockout?: number[] // results: the knockout events' ticks
    others?: number // results: the other events left
    end?: number // results: getStat('END')
    ap?: number // standup: the combat AP left
    skipped?: boolean // turn
    bad?: string // badshot: checkBadShot's answer
    facts?: {
        real: boolean
        twoHanded: boolean
        cost: number
        available: number
        range: number
        distance: number
        capacity: number
        rounds: number
        attackType: string
        blocked: boolean
    }
}

const PERK_KEEP = 'Quick Recovery'

export function statusTry(cases: StatusCase[]): StatusResult[] {
    const p = world.player!
    const keep = {
        combat: world.combat,
        inCombat: world.inCombat,
        events: Scripting.timeEventList.slice(),
        perks: p.perks.slice(),
        flags: p.injuryFlags,
        AP: p.AP,
    }
    const out: StatusResult[] = []
    const fake = Object.create(Combat.prototype) as Combat
    const critter = (pid: number, flags0: number): Critter => {
        const c = createObjectWithPID(pid) as Critter
        c.position = { ...p.position }
        c.elevation = p.elevation
        c.injuryFlags = flags0 >>> 0
        return c
    }
    try {
        cases.forEach((c, i) => {
            try {
                Scripting.timeEventList.length = 0
                if (c.kind === 'results') {
                    const t = critter(c.pid, c.flags0)
                    t.stats.setBase('END', c.end)
                    for (let k = 0; k < c.others; k++) {
                        Scripting.timeEventList.push({ obj: t, ticks: 100 + k, userdata: 'other', fn: () => {} })
                    }
                    setNewResults(t, c.flags)
                    const mine = Scripting.timeEventList.filter((e) => e.obj === t)
                    out.push({
                        case: i,
                        flags: t.injuryFlags,
                        knockout: mine.filter((e) => e.userdata === 'knockout').map((e) => e.ticks),
                        others: mine.filter((e) => e.userdata !== 'knockout').length,
                        end: t.getStat('END'),
                    })
                } else if (c.kind === 'wake') {
                    const t = critter(c.pid, c.flags0)
                    world.inCombat = c.combat
                    knockoutEventProcess(t)
                    out.push({ case: i, flags: t.injuryFlags })
                } else if (c.kind === 'standup') {
                    const t = c.player ? p : critter(0x1000000 | 1, 0)
                    if (c.player) {
                        p.perks = [
                            ...keep.perks.filter((x) => x !== PERK_KEEP),
                            ...(c.quickRecovery ? [PERK_KEEP] : []),
                        ]
                    }
                    t.injuryFlags = c.flags0 >>> 0
                    t.AP = new ActionPoints(t)
                    t.AP.combat = c.ap
                    combatStandup(t)
                    out.push({ case: i, flags: t.injuryFlags, ap: t.AP.combat })
                } else if (c.kind === 'turn') {
                    const t = critter(c.pid, c.flags0)
                    const skipped = (fake as unknown as { turnSkipped(c: Critter): boolean }).turnSkipped(t)
                    out.push({ case: i, skipped, flags: t.injuryFlags })
                } else {
                    const a = critter(c.pid, c.flags0)
                    a.inventory = []
                    a.leftHand = undefined
                    a.rightHand = undefined
                    if (c.weapon >= 0) {
                        const w = createObjectWithPID(c.weapon) as WeaponObj
                        w.ammoQuantity = c.rounds
                        w.ammoTypePid = w.pro?.extra?.ammoPID ?? -1
                        w.flags = ((w.flags ?? 0) | 0x2000000) >>> 0 // OBJECT_IN_RIGHT_HAND
                        a.inventory = [w]
                        a.rightHand = w
                    }
                    a.activeHand = 'rightHand'
                    a.AP = new ActionPoints(a)
                    a.AP.combat = c.ap
                    const d = critter(c.defender, 0)
                    d.position = hexInDirectionDistance(a.position, c.dir, c.distance)
                    d.teamNum = a.teamNum + 2
                    if (c.dead) {
                        d.dead = true
                        d.injuryFlags = (d.injuryFlags | 0x80) >>> 0 // DAM_DEAD
                    }
                    const bad = fake.checkBadShot(a, d, false)
                    const wObj = a.equippedWeapon
                    const real = !!wObj && wObj.pid !== undefined
                    const range = fake.attackRange(a, wObj)
                    const at = attackTypeOf(wObj)
                    out.push({
                        case: i,
                        bad,
                        facts: {
                            real,
                            twoHanded: real && ((wObj!.pro?.extra?.weaponFlags ?? 0) & 0x02) !== 0,
                            cost: !wObj
                                ? unarmedAPCost(a, currentUnarmed(a).mode, false)
                                : wObj.weapon!.getAttackAPCost(a, undefined, false),
                            available: a.AP.getAvailableCombatAP(),
                            range,
                            distance: objectDistance(a, a.position, d),
                            capacity: real ? ammoGetCapacity(wObj!) : 0,
                            rounds: real ? ammoGetQuantity(wObj!) : 0,
                            attackType: String(at),
                            blocked: combatIsShotBlocked(a, a.position, d.position, d).blocked,
                        },
                    })
                }
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        world.combat = keep.combat
        world.inCombat = keep.inCombat
        Scripting.timeEventList.length = 0
        Scripting.timeEventList.push(...keep.events)
        p.perks = keep.perks
        p.injuryFlags = keep.flags
        p.AP = keep.AP
    }
    return out
}
