// The radiation and poison checker's in-page half (tools/radcheck.mjs, npm run radcheck). DH2 test
// tooling, no CE counterpart; installed with dh2check (src/autocheck.ts).
//
// Every case runs on a stand-in for the player (a fresh critter set as world.player for the case:
// the radiation and poison functions act on the dude only, and one may die here without the real
// player's death scene). Its SPECIAL, their bonus layer (earlier sickness), HP, radiation and poison
// levels, Radiation / Poison Resistance, the CRITTER_RADIATED flag, Geiger counters in its hands
// (on or off), queued radiation events (sickness or recovery) and the poison event are set, the RNG
// is seeded, then one action:
//   - rad: critterAdjustRadiation (CE critter.cc critterAdjustRadiation);
//   - poison: adjustPoison (CE critterAdjustPoison);
//   - poisonTick: the poison event fires (CE poisonEventProcess);
//   - check: the midnight check (CE _critter_check_rads);
//   - radEvent: the earliest radiation event fires (CE radiationEventProcess / _process_rads).
// Reported: the messages, the levels, the flag, the queued radiation and poison events, the bonus
// layer's changes, HP and death.
import { world } from './state/world.js'
import type { Critter, WeaponObj } from './object.js'
import type { Player } from './player.js'
import { createObjectWithPID } from './object/factories.js'
import * as Scripting from './scripting.js'
import { adjustPoison, poisonDecayEvent } from './scripting.js'
import { critterAdjustRadiation, checkRads, restoreRadiationEvent } from './radiation.js'
import { randomSeedExact, randomBetween } from './random.js'
import { skillLogSince } from './skillcheck.js'
import { getMessage } from './util.js'

export interface RadCase {
    action: 'rad' | 'poison' | 'poisonTick' | 'check' | 'radEvent'
    amount: number // rad / poison
    special: number[] // the seven base values
    bonus: number[] // the bonus layer of ST..AG and Healing Rate (the radiation effect stats but HP)
    hp: number
    rads: number
    poison: number
    drRad: number // Radiation Resistance bonus
    drPoison: number
    radiated: boolean
    left: 'none' | 'on' | 'off' // a Geiger counter in the left hand, on or off
    right: 'none' | 'on' | 'off'
    events: { level: number; healing: boolean; ticks: number }[] // queued radiation events
    seed: number
}

export interface RadResult {
    case: number
    error?: string
    log?: string[]
    rads?: number
    poison?: number
    radiated?: boolean
    radEvents?: { level: number; healing: boolean; ticks: number }[]
    poisonEvents?: number[]
    bonus?: number[] // the change of those 7 bonus values
    hp?: number
    maxHp?: number
    dead?: boolean
    drRadStat?: number // critterGetStat(Radiation Resistance) before
    drPoisonStat?: number
    endStat?: number // critterGetStat(EN) before
    msgs?: Record<string, string>
}

export const RAD_STATS = ['STR', 'PER', 'END', 'CHA', 'INT', 'AGI', 'Healing Rate']
const SPECIAL = ['STR', 'PER', 'END', 'CHA', 'INT', 'AGI', 'LUK']
const MAX_HP = 100

export function radTry(cases: RadCase[]): RadResult[] {
    const real = world.player
    const out: RadResult[] = []
    const msgs: Record<string, string> = {}
    for (const n of [1000, 1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009, 3000, 3001, 3002, 3003]) {
        msgs[n] = getMessage('misc', n) ?? ''
    }
    try {
        for (let i = 0; i < cases.length; i++) {
            const c = cases[i]!
            const dude = createObjectWithPID(0x1000000 | 9) as Critter
            try {
                world.player = dude as unknown as Player
                for (let s = 0; s < 7; s++) {
                    dude.stats.setBase(SPECIAL[s]!, c.special[s]!)
                }
                RAD_STATS.forEach((s, k) => dude.stats.setBonus(s, c.bonus[k]!))
                dude.stats.setBase('Max HP', MAX_HP)
                dude.stats.setBase('HP', c.hp)
                dude.stats.setBonus('DR Radiation', c.drRad)
                dude.stats.setBonus('DR Poison', c.drPoison)
                dude.radiationLevel = c.rads
                dude.poisonLevel = c.poison
                dude.radiated = c.radiated
                const geiger = (h: RadCase['left'], pid: number): WeaponObj | undefined => {
                    if (h === 'none') {
                        return undefined
                    }
                    const g = createObjectWithPID(pid) as WeaponObj
                    g.miscOn = h === 'on'
                    return g
                }
                dude.leftHand = geiger(c.left, 52)
                dude.rightHand = geiger(c.right, 207)
                for (const e of c.events) {
                    restoreRadiationEvent(dude, e.ticks, `radiation:${e.level}:${e.healing ? 1 : 0}`)
                }
                if (c.poison > 0) {
                    Scripting.timeEventList.push({
                        obj: dude,
                        ticks: 10 * (505 - 5 * c.poison),
                        userdata: 'poison',
                        fn: () => poisonDecayEvent(dude),
                        leaveMap: 'keep',
                    })
                }
                const before = RAD_STATS.map((s) => dude.stats.getBonus(s))
                const r: RadResult = {
                    case: i,
                    drRadStat: dude.getStat('DR Radiation'),
                    drPoisonStat: dude.getStat('DR Poison'),
                    endStat: dude.getStat('END'),
                    maxHp: dude.getStat('Max HP'),
                }
                const mark = skillLogSince(-1).seq
                randomSeedExact(c.seed)
                randomBetween(0, 100)
                const own = (tag: string) =>
                    Scripting.timeEventList.filter(
                        (e) =>
                            e.obj === dude &&
                            !e.cancelled &&
                            typeof e.userdata === 'string' &&
                            e.userdata.startsWith(tag),
                    )
                switch (c.action) {
                    case 'rad':
                        critterAdjustRadiation(dude, c.amount)
                        break
                    case 'poison':
                        adjustPoison(dude, c.amount)
                        break
                    case 'poisonTick': {
                        const e = own('poison')[0]
                        if (e) {
                            Scripting.timeEventList.splice(Scripting.timeEventList.indexOf(e), 1)
                        }
                        poisonDecayEvent(dude)
                        break
                    }
                    case 'check':
                        checkRads(dude)
                        break
                    case 'radEvent': {
                        // the earliest, as the tick loop takes it: off the queue, then its proc
                        const e = own('radiation:').sort((a, b) => a.ticks - b.ticks)[0]
                        if (e) {
                            Scripting.timeEventList.splice(Scripting.timeEventList.indexOf(e), 1)
                            e.fn()
                        }
                        break
                    }
                }
                r.log = skillLogSince(mark).lines
                r.rads = dude.radiationLevel ?? 0
                r.poison = dude.poisonLevel ?? 0
                r.radiated = !!dude.radiated
                r.radEvents = own('radiation:').map((e) => {
                    const [level, healing] = (e.userdata as string).slice('radiation:'.length).split(':').map(Number)
                    return { level: level!, healing: healing === 1, ticks: e.ticks }
                })
                r.poisonEvents = own('poison').map((e) => e.ticks)
                r.bonus = RAD_STATS.map((s, k) => dude.stats.getBonus(s) - before[k]!)
                r.hp = dude.getStat('HP')
                r.dead = !!dude.dead
                r.msgs = i === 0 ? msgs : undefined
                out.push(r)
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            } finally {
                world.player = real
                for (let k = Scripting.timeEventList.length - 1; k >= 0; k--) {
                    if (Scripting.timeEventList[k]!.obj === dude) {
                        Scripting.timeEventList.splice(k, 1)
                    }
                }
            }
        }
    } finally {
        world.player = real
        // (the radiation deaths' dialogs, gameShowDeathDialog: closed again — they close on Escape)
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    }
    return out
}
