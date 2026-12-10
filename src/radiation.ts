/*
Copyright 2026 DarkHarold2 contributors

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
*/

// Radiation sickness — port of fallout2-ce critter.cc:
//   critterAdjustRadiation()   (critter.cc:412)  — dose intake (resistance, geiger, messages)
//   _critter_check_rads()      (critter.cc:495)  — nightly check (scripts.cc:424 at midnight)
//   _process_rads()            (critter.cc:639)  — apply / remove stat penalties
//   radiationEventProcess()    (critter.cc:695)  — damage event, schedules 7-day recovery
// Only the player (gDude) accumulates radiation in CE.

import * as Events from './events.js'
import { world } from './state/world.js'
import { dbg } from './logger.js'
import type { Critter, Obj } from './object.js'
import * as Scripting from './scripting.js'
import { critterKill } from './critter/lifecycle.js'
import { updateIndicatorBar } from './hudRefresh.js'
import { uiLog } from './messageLog.js'
import { showAlert } from './uiDialog.js'
import { getMessage, getRandomInt } from './util.js'

const TICKS_PER_HOUR = 36000 // CE GAME_TIME_TICKS_PER_HOUR (10 ticks/s)
const TICKS_PER_DAY = 24 * TICKS_PER_HOUR

const PROTO_ID_GEIGER_COUNTER_I = 52
const PROTO_ID_GEIGER_COUNTER_II = 207

// CE critter.cc:91 gRadiationEnduranceModifiers[RADIATION_LEVEL_COUNT]
const RADIATION_ENDURANCE_MODIFIERS = [2, 0, -2, -4, -6, -8]

// CE critter.cc:107 gRadiationEffectStats — primary stats first (6 of them).
const RADIATION_EFFECT_STATS = ['STR', 'PER', 'END', 'CHA', 'INT', 'AGI', 'HP', 'Healing Rate']
const RADIATION_EFFECT_PRIMARY_STAT_COUNT = 6

// CE critter.cc:125 gRadiationEffectPenalties[level][effect]
const RADIATION_EFFECT_PENALTIES: number[][] = [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [-1, 0, 0, 0, 0, 0, 0, 0],
    [-1, 0, 0, 0, 0, -1, 0, -3],
    [-2, 0, -1, 0, 0, -2, -5, -5],
    [-4, -3, -3, -3, -1, -5, -15, -10],
    [-6, -5, -5, -5, -3, -6, -20, -10],
]

const RADIATION_EVENT_TAG = 'radiation:' // userdata: `radiation:<level>:<isHealing 0|1>`

function miscMsg(id: number): string | null {
    return getMessage('misc', id)
}

function isPlayer(obj: Critter): boolean {
    return obj === world.player
}

// CE critter.cc:412 critterAdjustRadiation
export function critterAdjustRadiation(obj: Critter, amount: number): void {
    if (!isPlayer(obj)) {
        return
    }

    if (amount > 0) {
        const resist = obj.getStat('DR Radiation')
        amount -= Math.trunc((resist * amount) / 100)
    }

    if (amount > 0) {
        obj.radiated = true // CE: proto->critter.data.flags |= CRITTER_RADIATED

        // CE: critterGetItem1 (the left hand), then critterGetItem2 (the right) — the right one wins
        const isGeiger = (it: Obj | undefined | null) =>
            !!it && (it.pid === PROTO_ID_GEIGER_COUNTER_I || it.pid === PROTO_ID_GEIGER_COUNTER_II)
        const geiger = isGeiger(obj.rightHand) ? obj.rightHand : isGeiger(obj.leftHand) ? obj.leftHand : null
        if (geiger && geiger.miscOn === true) {
            // 1009 "The geiger counter is clicking wildly." / 1008 "...is clicking."
            const msg = miscMsg(amount > 5 ? 1009 : 1008)
            if (msg) {
                uiLog(msg)
            }
        }
    }

    if (amount >= 10) {
        const msg = miscMsg(1007) // "You have received a large dose of radiation."
        if (msg) {
            uiLog(msg)
        }
    }

    obj.radiationLevel = Math.max(0, (obj.radiationLevel ?? 0) + amount)
    updateIndicatorBar()
}

function radiationLevelFor(radiation: number): number {
    if (radiation > 999) {
        return 5
    } // FATAL
    if (radiation > 599) {
        return 4
    } // DEADLY
    if (radiation > 399) {
        return 3
    } // CRITICAL
    if (radiation > 199) {
        return 2
    } // ADVANCED
    if (radiation > 99) {
        return 1
    } // MINOR
    return 0
}

function parseRadiationEvent(userdata: any): { level: number; isHealing: boolean } | null {
    if (typeof userdata !== 'string' || !userdata.startsWith(RADIATION_EVENT_TAG)) {
        return null
    }
    const [level, healing] = userdata.slice(RADIATION_EVENT_TAG.length).split(':').map(Number)
    return { level, isHealing: healing === 1 }
}

function scheduleRadiationEvent(obj: Critter, ticks: number, level: number, isHealing: boolean): void {
    const userdata = `${RADIATION_EVENT_TAG}${level}:${isHealing ? 1 : 0}`
    Scripting.timeEventList.push({
        obj,
        ticks,
        userdata,
        fn: () => radiationEventProcess(obj, level, isHealing),
        leaveMap: 'keep',
    })
}

// Re-arm a radiation event read from a save (saveload.ts). Returns false if `userdata`
// isn't a radiation event.
export function restoreRadiationEvent(obj: Critter, ticks: number, userdata: any): boolean {
    const ev = parseRadiationEvent(userdata)
    if (!ev) {
        return false
    }
    scheduleRadiationEvent(obj, ticks, ev.level, ev.isHealing)
    return true
}

// the queued radiation events of `obj` in CE's queue order (by time; a tie keeps the order queued)
function radiationEventsByTime(obj: Critter): typeof Scripting.timeEventList {
    return Scripting.timeEventList
        .filter((e) => e.obj === obj && !e.cancelled && parseRadiationEvent(e.userdata) !== null)
        .sort((a, b) => a.ticks - b.ticks)
}

// CE critter.cc:495 _critter_check_rads — run once per game midnight (scripts.cc:424).
export function checkRads(obj: Critter): void {
    if (!isPlayer(obj) || !obj.radiated) {
        return
    }

    // CE: _queue_clear_type(EVENT_TYPE_RADIATION, _get_rad_damage_level) keeps every
    // queued radiation event and leaves _old_rad_level = the last one's level in the queue's
    // (time) order (known_bugs AG76: DH2 took the last one queued)
    let oldRadLevel = 0
    for (const e of radiationEventsByTime(obj)) {
        oldRadLevel = parseRadiationEvent(e.userdata)!.level
    }

    let level = radiationLevelFor(obj.radiationLevel ?? 0)
    // CE stat.cc:708 statRoll — d10 (PRIMARY_STAT_MIN..MAX) vs END + modifier.
    const roll = getRandomInt(1, 10)
    if (roll > obj.getStat('END') + RADIATION_ENDURANCE_MODIFIERS[level]) {
        level++
    }

    if (level > oldRadLevel) {
        scheduleRadiationEvent(obj, TICKS_PER_HOUR * getRandomInt(4, 18), level, false)
        dbg('script', `[Radiation] level ${level} sickness scheduled (rads=${obj.radiationLevel})`)
    }

    obj.radiated = false
}

// CE critter.cc:639 _process_rads
function processRads(obj: Critter, level: number, isHealing: boolean): void {
    if (level === 0) {
        return
    }
    // CE indexes the penalty table with level - 1 (critter.cc:647), so FATAL (5)
    // uses row 4 and row 5 is only reachable via the END-roll bump (level 6 → row 5).
    const row = RADIATION_EFFECT_PENALTIES[Math.min(level - 1, RADIATION_EFFECT_PENALTIES.length - 1)]
    const modifier = isHealing ? -1 : 1

    if (isPlayer(obj)) {
        // 1000+n: escalating sickness text; SFALL fix: 3003 "You feel better." on recovery.
        const msg = miscMsg(isHealing ? 3003 : 1000 + level - 1)
        if (msg) {
            uiLog(msg)
        }
    }

    for (let i = 0; i < RADIATION_EFFECT_STATS.length; i++) {
        const delta = modifier * row[i]
        if (delta === 0) {
            continue
        }
        if (RADIATION_EFFECT_STATS[i] === 'HP') {
            // CE critterSetBonusStat(STAT_CURRENT_HIT_POINTS) → critterAdjustHitPoints: current HP
            // moves by the delta, capped at Max HP (the death check follows below)
            obj.stats.setBase('HP', Math.min(obj.getStat('Max HP'), obj.getStat('HP') + delta))
        } else {
            obj.stats.modifyBonus(RADIATION_EFFECT_STATS[i], delta) // CE critterSetBonusStat
        }
    }

    // SFALL fix kept by CE: removing the effects can never kill.
    if (!isHealing && !obj.dead) {
        for (let i = 0; i < RADIATION_EFFECT_PRIMARY_STAT_COUNT; i++) {
            // CE: critterGetBaseStatWithTraitModifier + critterGetBonusStat below PRIMARY_STAT_MIN — the
            // raw sum (the traits' SPECIAL parts are in DH2's base). The clamped stat never went below 1
            // (known_bugs AG75).
            const stat = RADIATION_EFFECT_STATS[i]!
            if (obj.stats.getBase(stat) + obj.stats.getBonus(stat) < 1) {
                critterKill(obj, undefined, false)
                break
            }
        }
        if (!obj.dead && obj.getStat('HP') <= 0) {
            critterKill(obj, undefined, false)
        } // CE critterKill: no destroy_p_proc
    }

    if (obj.dead && isPlayer(obj)) {
        // CE critter.cc:620 → game.cc gameShowDeathDialog: misc.msg 1006 "You have died from
        // radiation sickness." in a dialog box, before the death screen
        const msg = miscMsg(1006)
        if (msg) {
            void showAlert(msg)
        }
    }
}

// CE critter.cc:695 radiationEventProcess
function radiationEventProcess(obj: Critter, level: number, isHealing: boolean): void {
    if (!isHealing) {
        // CE: _queue_clear_type(EVENT_TYPE_RADIATION, _clear_rad_damage) — drop every
        // other queued radiation event, undoing pending recoveries first.
        // Neutralised in place rather than spliced: this runs from inside the
        // gameTick timed-event loop, which splices by index after fn() returns.
        // (in the queue's time order; the event being processed is off the list already)
        for (const e of radiationEventsByTime(obj)) {
            const ev = parseRadiationEvent(e.userdata)!
            if (ev.isHealing) {
                processRads(obj, ev.level, true)
            }
            e.userdata = 'radiation-cancelled'
            e.cancelled = true
            e.fn = () => {}
            e.ticks = 1
        }
        scheduleRadiationEvent(obj, TICKS_PER_DAY * 7, level, true)
    }
    processRads(obj, level, isHealing)
    Events.emit('queueBail') // CE returns 1: queueProcessEvents stops (a rest ends)
}
