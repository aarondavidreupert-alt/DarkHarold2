// CE pipboy.cc pipboyRest, _Check4Health, _AddHealth, _ClacTime and the rest options: the clock
// and the event queue as a Pip-Boy rest moves them. A rest runs as a generator that yields once
// per frame of CE's loop (the Pip-Boy animates it, src/uiPipBoy/shell.ts; tools/restcheck.mjs
// runs it at once, src/restcheck.ts). At each frame CE fires the queue only up to its head's
// time + 1 (gameTimeSetTime(nextEventTime + 1); queueProcessEvents) before it sets the frame's
// time, so the events catch up with the clock only at the end of each pipboyRest call.
import { world } from './state/world.js'
import * as GameTime from './gametime.js'
import { moveClock, queueNextEventTime, queueProcessEvents } from './gameTick.js'
import { drawHP, updateIndicatorBar } from './hudRefresh.js'

// CE pipboy.h PIPBOY_REST_DURATION_*: 0-11 fixed / until an hour, 12 until healed,
// 13 until the party is healed.
export const REST_UNTIL_HEALED = 12
export const REST_UNTIL_PARTY_HEALED = 13

// CE pipboy.cc _rest_time — minutes rested since the last heal (reset when the Pip-Boy opens)
let restTime = 0
export function resetRestTime(): void {
    restTime = 0
}

/** The rest's frames: a frame yields, a true return is a rest cut short (an event's
 *  queueProcessEvents returned 1, or `interrupted` said so: ESC in the Pip-Boy). */
export type RestSteps = Generator<void, boolean, void>

// CE party_member.cc partyIsAnyoneCanBeHealedByRest / partyGetMaxWoundToHealByRest:
// living, visible, non-robot party members (the dude excluded).
const KILL_TYPE_ROBOT = 10 // CE critter.h KILL_TYPE_ROBOT
export function restHealableParty(): import('./object.js').Critter[] {
    return (world.gParty?.getPartyMembers() ?? []).filter(
        (c) => c.type === 'critter' && !c.dead && c.visible !== false && c.killType !== KILL_TYPE_ROBOT,
    )
}
function partyMaxWound(): number {
    let max = 0
    for (const c of restHealableParty()) {
        max = Math.max(max, c.getStat('Max HP') - c.getStat('HP'))
    }
    return max
}

// CE pipboy.cc _Check4Health: every 180 minutes rested
function check4Health(minutes: number): boolean {
    restTime += minutes
    if (restTime < 180) {
        return false
    }
    restTime = 0
    return true
}

// CE _AddHealth → party_member.cc _partyMemberRestingHeal(3): the dude and each party member
// heal their Healing Rate (critterAdjustHitPoints, capped at Max HP).
function addHealth(): void {
    for (const c of world.gParty?.getPartyMembersAndPlayer() ?? [world.player]) {
        if (!c || c.type !== 'critter' || c.dead) {
            continue
        }
        const hp = Math.min(c.getStat('HP') + c.getStat('Healing Rate'), c.getStat('Max HP'))
        c.stats.setBase('HP', hp)
    }
    // CE critterAdjustHp → interfaceRenderHitPoints: the HUD counter follows each heal
    if (world.player) {
        drawHP(world.player.getStat('HP'))
    }
    updateIndicatorBar()
}

/** CE pipboyRest(hours, minutes, duration) */
export function* pipboyRestSteps(
    hours: number,
    minutes: number,
    duration: number,
    interrupted: () => boolean,
): RestSteps {
    let rc = false
    if (duration === 0) {
        const hoursInMinutes = hours * 60
        const v1 = hoursInMinutes + minutes
        const v2 = (v1 / 1440) * 3.5 + 0.25
        const v3 = (minutes / v1) * v2
        if (minutes !== 0) {
            const gameTime = GameTime.getTime()
            const v4 = v3 * 20
            for (let v5 = 0; v5 < Math.trunc(v4); v5++) {
                if (rc) {
                    break
                }
                const v6 = Math.trunc((v5 / v4) * (minutes * 600) + gameTime)
                const nextEventTime = queueNextEventTime()
                if (v6 >= nextEventTime) {
                    moveClock(nextEventTime + 1)
                    if (queueProcessEvents()) {
                        rc = true
                        break
                    }
                }
                if (!rc) {
                    moveClock(v6)
                    if (interrupted()) {
                        rc = true
                    }
                    yield
                }
            }
            if (!rc) {
                moveClock(gameTime + 600 * minutes)
                if (check4Health(minutes)) {
                    addHealth()
                }
            }
        }
        if (hours !== 0 && !rc) {
            const gameTime = GameTime.getTime()
            const v7 = (v2 - v3) * 20
            for (let hour = 0; hour < Math.trunc(v7); hour++) {
                if (rc) {
                    break
                }
                if (interrupted()) {
                    rc = true
                }
                const v8 = Math.trunc((hour / v7) * (hours * GameTime.TICKS_PER_HOUR) + gameTime)
                const nextEventTime = queueNextEventTime()
                if (!rc && v8 >= nextEventTime) {
                    moveClock(nextEventTime + 1)
                    if (queueProcessEvents()) {
                        rc = true
                        break
                    }
                }
                if (!rc) {
                    moveClock(v8)
                    if (check4Health(Math.trunc(hoursInMinutes / v7))) {
                        addHealth()
                    }
                    yield
                }
            }
            if (!rc) {
                moveClock(gameTime + GameTime.TICKS_PER_HOUR * hours)
            }
        }
    } else if (duration === REST_UNTIL_HEALED || duration === REST_UNTIL_PARTY_HEALED) {
        const player = world.player!
        const wound = () => player.getStat('Max HP') - player.getStat('HP')
        if (wound() === 0 && !(duration === REST_UNTIL_PARTY_HEALED && partyMaxWound() > 0)) {
            return false // CE: no one needs healing (no queue check either)
        }
        // first pass: the dude
        let hoursToHeal = Math.trunc((wound() / Math.max(1, player.getStat('Healing Rate'))) * 3)
        while (!rc && hoursToHeal !== 0) {
            if (hoursToHeal <= 24) {
                rc = yield* pipboyRestSteps(hoursToHeal, 0, 0, interrupted)
                hoursToHeal = 0
            } else {
                rc = yield* pipboyRestSteps(24, 0, 0, interrupted)
                hoursToHeal -= 24
            }
        }
        // second pass: what's left (poison, radiation; the party), 3 hours at a time. CE tests
        // the wound measured before the last block, so it rests one more block after the last heal.
        const left = () => Math.max(wound(), duration === REST_UNTIL_PARTY_HEALED ? partyMaxWound() : 0)
        let toHeal = left()
        while (!rc && toHeal !== 0) {
            toHeal = left()
            rc = yield* pipboyRestSteps(3, 0, 0, interrupted)
        }
    }
    if (GameTime.getTime() > queueNextEventTime()) {
        if (queueProcessEvents()) {
            rc = true
        }
    }
    return rc
}

/** CE pipboy.cc _ClacTime: the hours and minutes until `wakeUpHour` o'clock (24 at it). */
export function calcTimeUntilHour(wakeUpHour: number): { hours: number; minutes: number } {
    let hours = GameTime.getHour()
    let minutes = GameTime.getMinute()
    if (hours === wakeUpHour && minutes === 0) {
        return { hours: 24, minutes: 0 }
    }
    hours = wakeUpHour - hours
    if (hours < 0) {
        hours += 24
        if (minutes !== 0) {
            hours -= 1
            minutes = 60 - minutes
        }
    } else if (minutes !== 0) {
        hours -= 1
        minutes = 60 - minutes
        if (hours < 0) {
            hours = 23
        }
    }
    return { hours, minutes }
}

/** CE pipboyHandleAlarmClock: rest option `option` (pipboy.msg 302 + option). */
export function* restOptionSteps(option: number, interrupted: () => boolean): RestSteps {
    if (option === 0) {
        return yield* pipboyRestSteps(0, 10, 0, interrupted)
    }
    if (option === 1) {
        return yield* pipboyRestSteps(0, 30, 0, interrupted)
    }
    if (option <= 7) {
        return yield* pipboyRestSteps(option - 1, 0, 0, interrupted)
    }
    if (option <= 11) {
        const t = calcTimeUntilHour([8, 12, 18, 0][option - 8])
        return yield* pipboyRestSteps(t.hours, t.minutes, 0, interrupted)
    }
    return yield* pipboyRestSteps(0, 0, option, interrupted)
}
