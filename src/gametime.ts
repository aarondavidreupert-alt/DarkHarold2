/*
Copyright 2014 darkf

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0
*/

// Central game-time module. Fallout 2 stores time as a tick counter where
// one tick is 1/10 second; constants and the start time below come from the
// reference implementation at
// https://github.com/alexbatalov/fallout2-ce (scripts.h / scripts.cc).
//
// Authoritative backing store: globalState.gameTickTime (an existing field).
// This module wraps reads and writes so callers never have to know the tick
// math, and adds a day/night ambient-light curve used by the renderer.

import { world } from './state/world.js'
import { Config } from './config.js'
import { dbg } from './logger.js'
import { isDh1 } from './gameProfile.js'

// --- Tick constants (all match fallout2-ce) ---
export const TICKS_PER_SECOND = 10
export const TICKS_PER_MINUTE = 600 // 60 * 10
export const TICKS_PER_HOUR = 36000 // 60 * 60 * 10
export const TICKS_PER_DAY = 864000 // 24 * 36000
export const TICKS_PER_YEAR = 315360000 // 365 * 864000

// --- Starting date ---
// Fallout 2 starts 302400 ticks in (= 8 hours 24 minutes), on July 25, 2241.
// CE ref: sfall_config.cc:31 gStartMonth = 6 (0-indexed = July).
// DH1 (gameProfile.ts, fixed for the page): fallout1-ce scripts.cc GAME_TIME_START_* —
// December 5, 2161, 7:21 (fallout_game_time = (7 * 3600 + 21 * 60) * 10).
export const START_TICKS = isDh1() ? 264600 : 302400 // 7:21 / 8:24 AM
export const START_DAY = isDh1() ? 5 : 25
export const START_MONTH = isDh1() ? 11 : 6 // 0-indexed (December / July); CE sfall_config.cc:31
export const START_YEAR = isDh1() ? 2161 : 2241

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// --- Light constants (match fallout2-ce light.h) ---
export const LIGHT_INTENSITY_MIN = 65536 / 4 // 16384
export const LIGHT_INTENSITY_MAX = 65536

// Night floor used by the day/night curve: CE's outdoor night. The clock-lit map scripts' Lighting
// macro sets set_light_level(40) at night (and 100 by day, the curve's top), which CE
// interpreter_extra.cc opSetLightLevel maps to MIN + 40 * (MID - MIN) / 100 = 26214. The curve
// between them is DH2's; its floor and top are CE's (known_bugs AG73: the floor was 35 %, darker).
export const LIGHT_CURVE_NIGHT_FLOOR = Math.trunc(
    LIGHT_INTENSITY_MIN + (40 * ((LIGHT_INTENSITY_MIN + LIGHT_INTENSITY_MAX) / 2 - LIGHT_INTENSITY_MIN)) / 100,
)

// Script-controlled override. Scripts (set_light_level opcode) can force
// darkness or full brightness regardless of the time-of-day curve.
// null = no override, use the hour-of-day curve.

// Initialize game time once at startup. Called from init.ts. We preserve
// any pre-existing value (non-zero) in case a save was already loaded.
export function initGameTime(): void {
    if (world.gameTickTime <= 0) {
        world.gameTickTime = START_TICKS
    }
}

// --- Queries ---

export function getTime(): number {
    return world.gameTickTime
}

export function setTime(ticks: number): void {
    const before = world.gameTickTime
    world.gameTickTime = Math.max(1, ticks)
    const delta = world.gameTickTime - before
    if (delta > 0) {
        timeJumpHandler?.(delta)
    }
}

// Total elapsed seconds / minutes / hours / days since Jan 1 of year 1 of
// the game world. These are monotonic; they are not the "hour of day".
export function getTotalSeconds(): number {
    return Math.floor(world.gameTickTime / TICKS_PER_SECOND)
}
export function getTotalMinutes(): number {
    return Math.floor(world.gameTickTime / TICKS_PER_MINUTE)
}
export function getTotalHours(): number {
    return Math.floor(world.gameTickTime / TICKS_PER_HOUR)
}
export function getTotalDays(): number {
    return Math.floor(world.gameTickTime / TICKS_PER_DAY)
}

// Hour of day (0..23).
export function getHour(): number {
    return Math.floor(getTotalMinutes() / 60) % 24
}

// Minute within hour (0..59).
export function getMinute(): number {
    return getTotalMinutes() % 60
}

// Fallout-2-style combined military-format time: 0..2359. "8:24 AM" => 824.
// This matches `gameTimeGetHour()` in the reference implementation, which
// scripts read via the game_time_hour intrinsic.
export function getHourMilitary(): number {
    return 100 * getHour() + getMinute()
}

// In-game day counter, starting at 1 on day one.
export function getDay(): number {
    return getTotalDays() + 1
}

// Full broken-down date. Walks forward from the start date using the
// real-world month-length table. Leap years are ignored (same as the
// original).
export interface GameDate {
    day: number // 1..31
    month: number // 0..11
    year: number
    hours: number // 0..23
    minutes: number // 0..59
}
// `ticks` defaults to the current game time (e.g. a save's gameTickTime).
export function getDate(ticks: number = world.gameTickTime): GameDate {
    const totalDays = Math.floor(ticks / TICKS_PER_DAY)
    const totalMinutes = Math.floor(ticks / TICKS_PER_MINUTE)
    let year = START_YEAR
    let month = START_MONTH
    let day = START_DAY + totalDays
    while (day > DAYS_IN_MONTH[month]) {
        day -= DAYS_IN_MONTH[month]
        month++
        if (month >= 12) {
            month = 0
            year++
        }
    }
    return { day, month, year, hours: Math.floor(totalMinutes / 60) % 24, minutes: totalMinutes % 60 }
}

// CE scripts.cc gameTimeGetTimeString: 24-hour "%d:%02d" ("8:24", "20:05")
export function getTimeString(): string {
    return `${getHour()}:${String(getMinute()).padStart(2, '0')}`
}

// "Aug 25, 2241" style.
export function getDateString(): string {
    const d = getDate()
    return `${MONTH_NAMES[d.month]} ${d.day}, ${d.year}`
}

// --- Time advance ---

// CE's event queue stores absolute due-times, so any clock jump (rest, travel,
// game_time_advance, skill time costs) fires whatever became overdue. DH2's timed
// events count down per tick instead; gameTick.ts registers this hook to drain
// them (and run each crossed midnight) whenever the clock jumps.
let timeJumpHandler: ((deltaTicks: number) => void) | null = null
export function setTimeJumpHandler(fn: (deltaTicks: number) => void): void {
    timeJumpHandler = fn
}

export function advanceTicks(ticks: number): void {
    if (ticks <= 0) {
        return
    }
    world.gameTickTime += ticks
    timeJumpHandler?.(ticks)
}
/** CE interpreter_extra.cc opGameTimeAdvance (game_time_advance): a day at a time
 *  (gameTimeAddTicks + queueProcessEvents), then the rest — the queue runs after it even when the
 *  rest is 0. */
export function advanceTicksByDay(ticks: number): void {
    if (ticks < 0) {
        return
    }
    const days = Math.trunc(ticks / TICKS_PER_DAY)
    for (let day = 0; day < days; day++) {
        world.gameTickTime += TICKS_PER_DAY
        timeJumpHandler?.(TICKS_PER_DAY)
    }
    world.gameTickTime += ticks % TICKS_PER_DAY
    timeJumpHandler?.(ticks % TICKS_PER_DAY)
}
export function advanceSeconds(seconds: number): void {
    advanceTicks(seconds * TICKS_PER_SECOND)
}
export function advanceMinutes(minutes: number): void {
    advanceTicks(minutes * TICKS_PER_MINUTE)
}
export function advanceHours(hours: number): void {
    advanceTicks(hours * TICKS_PER_HOUR)
}

// --- Ambient light ---
//
// CE ref: light.cc gAmbientIntensity / lightSetAmbientIntensity. Fallout 2 has no
// engine day/night cycle: every map load resets ambient to LIGHT_INTENSITY_MAX
// (map.cc:927) and map scripts set darkness / time-of-day lighting themselves via
// set_light_level (their map_update_p_proc "Lighting" macros key off
// game_time_hour). That is the CE mode (Config.engine.dayNightCycle = false).
//
// DH2 option (default, Config.engine.dayNightCycle = true; not in CE): a smooth
// hour-of-day curve between a night floor (CE's outdoor night) and full light, with 4-hour dawn
// and dusk ramps, so the light fades continuously and follows time skips at once.
// The script level then acts as a ceiling — min(curve, script) — so dark interiors
// stay dark and set_light_level(100) leaves the curve in charge.
//
//   00-04 night · 04-08 dawn ramp · 08-18 day · 18-22 dusk ramp · 22-24 night

let ambientIntensity = LIGHT_INTENSITY_MAX
// The curve only on a map whose script sets the light from the clock (set at its first such
// set_light_level, cleared on every map load): underground and interior maps keep the level
// their script sets — or full light — around the clock, as in CE.
let clockLitMap = false
export function markClockLitMap(on = true): void {
    clockLitMap = on
}
// [dh2] day_night_cycle: while the Pip-Boy rests, the map behind it follows the curve alone. The
// script's level (the ceiling) is only set again when the Pip-Boy closes (CE pipboyWindowFree →
// map_update_p_proc), so during the rest the light hardly changed and then jumped (CA139).
let restLight = false
export function setRestLight(on: boolean): void {
    restLight = on
}

const LIGHT_CURVE: { hour: number; intensity: number }[] = [
    { hour: 0, intensity: LIGHT_CURVE_NIGHT_FLOOR },
    { hour: 4, intensity: LIGHT_CURVE_NIGHT_FLOOR },
    { hour: 8, intensity: LIGHT_INTENSITY_MAX },
    { hour: 18, intensity: LIGHT_INTENSITY_MAX },
    { hour: 22, intensity: LIGHT_CURVE_NIGHT_FLOOR },
    { hour: 24, intensity: LIGHT_CURVE_NIGHT_FLOOR },
]

function curveAt(hourFloat: number): number {
    for (let i = 0; i < LIGHT_CURVE.length - 1; i++) {
        const a = LIGHT_CURVE[i]
        const b = LIGHT_CURVE[i + 1]
        if (hourFloat >= a.hour && hourFloat <= b.hour) {
            const t = (hourFloat - a.hour) / (b.hour - a.hour)
            return a.intensity + t * (b.intensity - a.intensity)
        }
    }
    return LIGHT_INTENSITY_MAX
}

function nightVisionBonus(): number {
    const ranks = (world.player?.perks ?? []).filter((p: string) => p === 'Night Vision').length
    return ranks * Math.trunc(65536 / 5) // LIGHT_LEVEL_NIGHT_VISION_BONUS
}

// CE light.cc:48 lightSetAmbientIntensity — adds the Night Vision bonus
// (LIGHT_LEVEL_NIGHT_VISION_BONUS = 65536/5 per rank) and clamps to MIN..MAX.
function setAmbientIntensity(intensity: number): void {
    const adjusted = intensity + nightVisionBonus()
    ambientIntensity = Math.max(LIGHT_INTENSITY_MIN, Math.min(LIGHT_INTENSITY_MAX, adjusted))
}

// Ambient light intensity in Fallout 2's 0..65536 range.
export function getAmbientLight(): number {
    if (!Config.engine.dayNightCycle || !clockLitMap) {
        return ambientIntensity
    }
    const curve = curveAt(getHour() + getMinute() / 60) + nightVisionBonus()
    if (restLight) {
        return Math.min(LIGHT_INTENSITY_MAX, curve)
    }
    return Math.min(Math.min(LIGHT_INTENSITY_MAX, curve), ambientIntensity)
}

// 0..1 for the GL fragment shader: CE's ambient light, darkened linearly by [dh2] light_dim (a DH2
// look, 0 = CE): full light stays 1, the night floor (CE's outdoor night, 40 %) lands light_dim
// percent lower, everything between on the straight line through both. The game logic reads
// getAmbientLight, undimmed.
export function getAmbientLightNormalized(): number {
    const light = getAmbientLight() / LIGHT_INTENSITY_MAX
    const gap = 1 - LIGHT_CURVE_NIGHT_FLOOR / LIGHT_INTENSITY_MAX
    const scale = (gap + (Config.engine.lightDim ?? 0) / 100) / gap
    return Math.max(0, Math.min(1, 1 - (1 - light) * scale))
}

// Called by the scripting intrinsic `set_light_level(level)`. Fallout 2
// passes 0..100; we map that across the min..max intensity range.
// CE ref: interpreter_extra.cc:2233 opSetLightLevel — no outdoor guard in CE.
// Called by the scripting intrinsic `set_light_level(level)`.
// CE ref: interpreter_extra.cc:2233 opSetLightLevel — piecewise mapping over
// intensities = [MIN, (MIN+MAX)/2, MAX] = [16384, 40960, 65536]; no clamp of the
// 0..100 input (lightSetAmbientIntensity clamps the result).
export function setLightLevelOverride(level0to100: number): void {
    const mid = (LIGHT_INTENSITY_MIN + LIGHT_INTENSITY_MAX) / 2 // 40960
    const data = level0to100
    let intensity: number
    if (data === 50) {
        intensity = mid
    } else if (data > 50) {
        intensity = Math.trunc(mid + (data * (LIGHT_INTENSITY_MAX - mid)) / 100)
    } else {
        intensity = Math.trunc(LIGHT_INTENSITY_MIN + (data * (mid - LIGHT_INTENSITY_MIN)) / 100)
    }
    setAmbientIntensity(intensity)
    dbg(
        'script',
        `[lighting] set_light_level(${level0to100}) -> ambient=${(ambientIntensity / LIGHT_INTENSITY_MAX).toFixed(3)}`,
    )
}

// CE ref: map.cc:927 — ambient light resets to maximum on every map load.
export function clearLightLevelOverride(): void {
    clockLitMap = false
    setAmbientIntensity(LIGHT_INTENSITY_MAX)
}
