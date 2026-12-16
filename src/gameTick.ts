// Copyright 2022 darkf
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import { syncHudHP } from './hudRefresh.js'
import { frameDue, gameNow } from './frameClock.js'
import { returnToMainMenu } from './mainMenuReturn.js'
import * as Events from './events.js'
import { DAM_KNOCKED_OUT } from './combat/results.js'
import * as Worldmap from './worldmap.js'
import {
    gameMoviePlay,
    GAME_MOVIE_FADE_IN,
    GAME_MOVIE_FADE_OUT,
    GAME_MOVIE_PAUSE_MUSIC,
    GAME_MOVIE_STOP_MUSIC,
    MOVIE_TIMEOUT,
    F1_MOVIE_BOIL1,
    F1_MOVIE_BOIL2,
    F1_MOVIE_BOIL3,
} from './gameMovie.js'
import { checkRads } from './radiation.js'
import { heart } from './heart.js'
import { deleteAllTempArrays } from './sfallArrays.js'
import globalState from './globalState.js'
import { world } from './state/world.js'
import { uiState } from './state/uiState.js'
import { view } from './state/view.js'
import { services } from './state/services.js'
import { assets } from './state/assets.js'
import { dbg } from './logger.js'
import { Critter, Obj, explosionRunning, objectUnjamAll, resetFidgetSchedule } from './object.js'
import { changeCursor } from './playerUse.js'
import { clampCameraPosition, ceMapScroll, getObjectUnderCursor, SCREEN_HEIGHT, SCREEN_WIDTH } from './renderer.js'
import * as Scripting from './scripting.js'

import { uiPort } from './uiPort.js'
import { UIMode } from './uiMode.js'
import * as Endgame from './endgame.js'
import * as GameTime from './gametime.js'
import { notifyMapReady } from './actionLog.js'
import { Config } from './config.js'
import { pollGameMode } from './sfallHooks.js'
import { isDh1 } from './gameProfile.js'
import { F1_GVAR_FIND_WATER_CHIP, F1_GVAR_VAULT_WATER, f1WaterMidnight } from './fo1/pipboy.js'
import {
    globalScriptsProcessInput,
    globalScriptsProcessMain,
    globalScriptsProcessWorldmap,
} from './sfallGlobalScripts.js'

// Next gameTickTime at which map_update_p_proc should fire across all map
// scripts. Fallout 2 schedules this via a 600-tick queue event, so we mirror
// the cadence here and reschedule from a local counter rather than a
// persisted field (map entry resets the cadence anyway).
let nextMapUpdateTick = 600
// CE map.cc mapLoad → gameTimeScheduleUpdateEvent: the next map update comes 600 ticks after
// the map loads (a game time far past the old schedule doesn't fire it at once)
Events.on('loadMapPost', () => {
    nextMapUpdateTick = world.gameTickTime + 600
})
// CE scripts.cc _script_chk_timed_events: map_update_p_proc also every 30 s of real time
let lastRealTimeMapUpdate = -1
let critterScriptCursor = -1 // CE scripts.cc _count_
// CE runs _script_chk_critters from _doBkProcesses, i.e. once per main-loop pass
// (CE's frame limiter: 60 fps) — not once per 10 Hz game tick.
const CE_LOOP_MS = 1000 / 60
let critterLoopLast = -1
let lastScrollTime = -1 // the smooth edge scroll's last frame
let gameEndingTriggered = false

// Tracks the last elapsed-day count for midnight event detection (GTC5)
let lastMidnightDay = -1

/** Debug (the action recorder and its replay, src/autocrawler/replay.ts; no CE equivalent):
 *  restart the loop's own schedule — the round-robin critter cursor, the critter-loop and
 *  real-time map-update clocks, the next map update, the 10 Hz tick — as at a map load, so a
 *  recording and its replay start from the same schedule (none of it is in a save). */
export function resetLoopSchedule(): void {
    critterScriptCursor = -1
    critterLoopLast = -1
    lastRealTimeMapUpdate = -1
    nextMapUpdateTick = world.gameTickTime + 600
    globalState.lastGameTick = gameNow()
    resetFidgetSchedule(gameNow()) // the fidget ticker and the dude's idle timer
}

// The clock jumped forward by `delta` ticks outside the per-tick loop (GameTime.advanceTicks: a
// book, First Aid / Doctor, a combat round, world map travel, game_time_advance a day at a time):
// as CE's gameTimeAddTicks followed by queue.cc queueProcessEvents — the queue's events whose time
// has come (the midnight and map update events among them) run in time order, at the new time,
// events they add included, until one stops the processing (AG54; tools/queuecheck.mjs). The
// timed events count down, so they first move by the jump (moveClock's half).
export function processTimeJump(delta: number): void {
    for (const e of Scripting.timeEventList) {
        e.ticks -= delta
    }
    queueProcessEvents()
}
GameTime.setTimeJumpHandler(processTimeJump)

// CE queue.cc as a rest walks it (pipboy.cc pipboyRest; src/rest.ts): the clock set without
// firing anything (gameTimeSetTime), the time of the queue's head (queueGetNextEventTime) and
// queueProcessEvents. Besides the timed events CE's queue holds the midnight event — queued by
// scripts.cc gameTimeScheduleUpdateEvent at the next midnight plus the ticks past the minute
// when it ran — and the map update event, 600 ticks after the last one ran.
let midnightDrift = 0
let queueSeq = 0
const queueStamp = new WeakMap<object, number>() // insertion order: equal times run first in, first out
let mapUpdateStamp = 0
let midnightStamp = 0

type QueueHead = { time: number; seq: number; run: () => void; event?: Scripting.TimedEvent }

function stamp(e: object): number {
    let s = queueStamp.get(e)
    if (s === undefined) {
        s = ++queueSeq
        queueStamp.set(e, s)
    }
    return s
}

function queueHead(): QueueHead | null {
    const now = world.gameTickTime
    if (lastMidnightDay === -1) {
        lastMidnightDay = GameTime.getTotalDays()
    }
    let head: QueueHead | null = {
        time: (lastMidnightDay + 1) * GameTime.TICKS_PER_DAY + midnightDrift,
        seq: midnightStamp,
        run: queueMidnight,
    }
    const earlier = (time: number, seq: number) => !head || time < head.time || (time === head.time && seq < head.seq)
    if (world.gMap && earlier(nextMapUpdateTick, mapUpdateStamp)) {
        head = { time: nextMapUpdateTick, seq: mapUpdateStamp, run: queueMapUpdate }
    }
    if (Config.engine.doTimedEvents) {
        for (const e of Scripting.timeEventList) {
            if (e.cancelled) {
                continue
            }
            const s = stamp(e)
            if (earlier(now + e.ticks, s)) {
                head = { time: now + e.ticks, seq: s, run: e.fn, event: e }
            }
        }
    }
    return head
}

// CE scripts.cc gameTimeEventProcess (processMidnightForDay), then gameTimeScheduleUpdateEvent:
// the next midnight and the next map update counted from now
function queueMidnight(): void {
    const now = world.gameTickTime
    processMidnightForDay(GameTime.getTotalDays())
    midnightDrift = now % 600
    midnightStamp = ++queueSeq
    // fallout1-ce scripts.cc gtime_q_add: a map update only while a map is loaded (not on the
    // world map, map_data.name cleared — DH1's leaveMapForWorldmap)
    nextMapUpdateTick = mapLeftForWorldmap ? Infinity : now + 600
    mapUpdateStamp = ++queueSeq
}

// CE scripts.cc mapUpdateEventProcess: map_update_p_proc, the next one in 600 ticks
function queueMapUpdate(): void {
    nextMapUpdateTick = mapLeftForWorldmap ? Infinity : world.gameTickTime + 600
    mapUpdateStamp = ++queueSeq
    world.gMap?.updateMap()
}

// DH1: the map was left for Fallout 1's world map. fallout1-ce worldmap.cc world_map calls
// map.cc map_save_in_game(true): queue_leaving_map drops the map's events (its scripts' timers, the
// map update, the drugs of critters not in the party), gtime_q_add queues a map update again 600
// ticks ahead (map_data.name is still set), then map_data.name is cleared — so scripts.cc
// scr_map_q_process runs that one update during the travel and queues no next one. Without this
// the left map kept running on the world map: the Glow's map script added radiation on every
// update, and a script timer due every second held the queue (one event time per travel step,
// world_map) so RadAway, radiation and midnight never came. The next map load (loadMapPost)
// restarts the schedule.
let mapLeftForWorldmap = false
Events.on('loadMapPost', () => {
    mapLeftForWorldmap = false
})

/** DH1: fallout1-ce map.cc map_save_in_game(true) at world map entry, for the map update event. */
export function leaveMapForWorldmap(): void {
    if (mapLeftForWorldmap) {
        return
    }
    mapLeftForWorldmap = true
    Scripting.queueLeavingMap()
    nextMapUpdateTick = world.gameTickTime + 600
    mapUpdateStamp = ++queueSeq
}

/** CE gameTimeSetTime during a rest: the clock moves (back too), nothing fires. */
export function moveClock(ticks: number): void {
    const delta = ticks - world.gameTickTime
    world.gameTickTime = ticks
    for (const e of Scripting.timeEventList) {
        e.ticks -= delta
    }
}

/** CE queueGetNextEventTime: the time of the queue's first event. */
export function queueNextEventTime(): number {
    return queueHead()?.time ?? 0
}

/** CE queueProcessEvents: the events due now, earliest first (new ones that are due too), until
 *  one returns 1 (`queueBail`: poison at 5 HP or less, radiation, withdrawal, a midnight movie). */
export function queueProcessEvents(): boolean {
    let stop = false
    const bail = () => {
        stop = true
    }
    Events.on('queueBail', bail)
    try {
        while (!stop) {
            const head = queueHead()
            if (!head || head.time > world.gameTickTime) {
                break
            }
            if (head.event) {
                Scripting.timeEventList.splice(Scripting.timeEventList.indexOf(head.event), 1)
                const obj = head.event.obj
                if (obj && obj instanceof Critter && obj.dead) {
                    continue
                }
            }
            head.run()
        }
    } finally {
        Events.off('queueBail', bail)
    }
    return stop
}

/** tools/restcheck.mjs (src/restcheck.ts): the queue's map update and midnight events as at a
 *  case's start, and their times for the report. */
export function setQueueClocks(mapUpdateTick: number, drift: number, day = GameTime.getTotalDays()): void {
    nextMapUpdateTick = mapUpdateTick
    midnightDrift = drift
    lastMidnightDay = day
    midnightStamp = ++queueSeq
    mapUpdateStamp = ++queueSeq
}
export function queueClocks(): { mapUpdate: number; midnight: number; drift: number; lastMidnightDay: number } {
    return {
        mapUpdate: nextMapUpdateTick,
        midnight: (lastMidnightDay + 1) * GameTime.TICKS_PER_DAY + midnightDrift,
        drift: midnightDrift,
        lastMidnightDay,
    }
}

/** The story crawler sets the clock back for every map: midnight then fires again
 *  when its time pass crosses it (DH2 test tooling). */
export function setLastMidnightDay(day: number): void {
    lastMidnightDay = day
}

export function processMidnightForDay(day: number): void {
    if (lastMidnightDay === -1 || day <= lastMidnightDay) {
        return
    }
    lastMidnightDay = day
    dbg('map', 'QUEUE PROCESS: Midnight!')
    objectUnjamAll()
    // CE gameTimeEventProcess: not while a dialogue is up (no movie plays here: it pauses the tick)
    if (!Scripting.dialogueActive()) {
        scriptsCheckGameEvents(day)
    }
    // CE ref: scripts.cc:424 gameTimeEventProcess → critter.cc:495 _critter_check_rads(gDude)
    const player = world.player as Critter | null
    if (player && !player.dead) {
        checkRads(player)
    }
}

/** End a map load once its assets are in: clear isLoading and run the loaded
 *  callback (map_enter_p_proc & co.). False while assets are still loading.
 *  Also called by the story crawler, which loads maps with the frame loop paused. */
export function finishLoadingIfReady(): boolean {
    if (!globalState.isLoading) {
        return true
    }
    if (assets.loadingAssetsLoaded !== assets.loadingAssetsTotal) {
        return false
    }
    globalState.isLoading = false
    notifyMapReady() // the action recorder names the map's objects (before map_enter_p_proc)
    if (assets.loadingLoadedCallback) {
        assets.loadingLoadedCallback()
    }
    return true
}

// CE combat.cc _combat_input: the player's turn ends by itself once the AP and the free
// move points are spent (`ap <= 0 && _combat_free_move <= 0`). CE checks between inputs,
// after the action's animations have run (they block there); DH2 waits until the player
// stands still, no explosion runs and no window is open (tickGame returns early for a
// window), and for the other combatants' animations at most 2 s, then a short settle time
// (an attack's callbacks run just after its animation ends).
let noApSince = -1
let othersBusySince = -1
function endTurnWithoutAP(time: number): void {
    const combat = world.combat
    const ap = world.player?.AP
    const player = world.player
    const out =
        world.inCombat &&
        !!combat?.inPlayerTurn &&
        uiState.uiMode === UIMode.none &&
        !!ap &&
        !!player &&
        ap.combat <= 0 &&
        ap.move <= 0 &&
        !explosionRunning() &&
        !player.inAnim()
    if (!out) {
        noApSince = -1
        othersBusySince = -1
        return
    }
    // The other combatants' animations (the defender's hit or death) are waited for, at most
    // 2 s: CE's actions block until they end, but a critter whose walk or animation never
    // finishes must not hold the turn forever (the spore plant fight)
    const busy = combat.combatants.find((c) => c !== player && c.inAnim())
    if (busy) {
        if (othersBusySince < 0) {
            othersBusySince = time
        }
        if (time - othersBusySince < 2000) {
            noApSince = -1
            return
        }
        dbg('combat', `out of AP: not waiting longer for ${busy.name}'s animation`)
    }
    if (noApSince < 0) {
        noApSince = time
    } else if (time - noApSince >= 250) {
        noApSince = -1
        othersBusySince = -1
        dbg('combat', 'out of AP: the turn ends (combat.cc _combat_input)')
        combat.nextTurn()
    }
}

export function tickGame(): void {
    if (globalState.isInitializing) {
        return
    } else if (globalState.isLoading && !finishLoadingIfReady()) {
        return
    }
    // DH2 safety net: the HUD's hit points follow the player's every frame, also in windows
    // (a dialogue heal) and for any path that missed its drawHP (hudRefresh.syncHudHP)
    syncHudHP()

    // CE game loop: a script's load_map transition, then game state 4 (a script's
    // dialogue_system_enter) opening the dialogue
    if (Scripting.processMapTransition(true)) {
        return
    }
    Scripting.processScriptRequests()
    Scripting.doProgramEvents()
    Scripting.processDialogueRequest()
    Scripting.processEndgameRequest()

    // sfall: HOOK_GAMEMODECHANGE when the game mode changed; the global scripts of type 1
    // run every frame wherever the game is (CE's input ticker), type 2 / 3 on the world map
    pollGameMode()
    globalScriptsProcessInput()
    if (uiState.uiMode === UIMode.worldMap) {
        globalScriptsProcessWorldmap()
    }

    // FO2-CE ref: Skill targeting mode keeps the game loop running so the
    // player can scroll the map and see hover feedback while picking a target.
    // All other UI modes (dialogue, inventory, etc.) pause the loop.
    if (uiState.uiMode !== UIMode.none && uiState.uiMode !== UIMode.useSkill) {
        return
    }
    // CE scripts.cc scriptsHandleRequests, at the end of each game-loop pass: free the
    // sfall temporary arrays (a dialogue runs inside gsay_end in CE, so they live through it)
    deleteAllTempArrays()
    globalScriptsProcessMain() // CE main.cc mainLoop: sfall_gl_scr_process_main
    const time = gameNow() // the frame's time (frameClock.ts)
    endTurnWithoutAP(time)

    const $fps = services.$fpsOverlay
    if ($fps) {
        $fps.style.display = Config.ui.showFPS ? '' : 'none'
    }
    if (Config.ui.showFPS && time - globalState.lastFPSTime >= 500) {
        services.$fpsOverlay!.textContent = 'fps: ' + heart.timer.getFPS()
        globalState.lastFPSTime = time

        if (globalState.lastUpdateTime != undefined) {
            services.$fpsOverlay!.textContent += ' update: ' + globalState.lastUpdateTime + 'ms'
        }

        if (globalState.lastDrawTime) {
            services.$fpsOverlay!.textContent += ' draw: ' + globalState.lastDrawTime + 'ms'
        }
    }

    if (uiState.gameHasFocus) {
        const mousePos = heart.mouse.getPosition()
        // Screen-edge scrolling in world units per tick. Dividing the
        // base step by zoom keeps the *on-screen* scroll rate constant
        // regardless of how zoomed in or out the player is: zoomed in,
        // a 15-px-world step would fly across half the screen; zoomed
        // out, it would barely register.
        // 15 px a 30 Hz frame, whatever the frame rate: scaled by the time since the last frame
        const sinceScroll = lastScrollTime < 0 ? 1000 / 30 : Math.min(100, Math.max(0, time - lastScrollTime))
        lastScrollTime = time
        const scrollStep = ((15 / (view.cameraZoom || 1.0)) * sinceScroll) / (1000 / 30)
        if (Config.ui.scrollMode === 'ce') {
            // CE game_mouse.cc gameMouseHandleScrolling → mapScroll: whole 32 × 24 px steps
            const pad = Config.ui.scrollPadding
            const dx = mousePos[0] <= pad ? -1 : mousePos[0] >= SCREEN_WIDTH - pad ? 1 : 0
            const dy = mousePos[1] <= pad ? -1 : mousePos[1] >= SCREEN_HEIGHT - pad ? 1 : 0
            ceMapScroll(dx, dy)
        } else {
            if (mousePos[0] <= Config.ui.scrollPadding) {
                view.cameraPosition.x -= scrollStep
            }
            if (mousePos[0] >= SCREEN_WIDTH - Config.ui.scrollPadding) {
                view.cameraPosition.x += scrollStep
            }
            if (mousePos[1] <= Config.ui.scrollPadding) {
                view.cameraPosition.y -= scrollStep
            }
            if (mousePos[1] >= SCREEN_HEIGHT - Config.ui.scrollPadding) {
                view.cameraPosition.y += scrollStep
            }
        }
        // Clamp to map bounds so we never scroll past the world edge.
        // CE ref: tile.cc:537 gTileBorderMin/MaxX/Y.
        clampCameraPosition()

        if (time >= uiState.lastMousePickTime + 750) {
            // every .75 seconds, check the object under the cursor
            uiState.lastMousePickTime = time

            const obj = getObjectUnderCursor((obj) => obj.isSelectable)
            if (obj !== null) {
                changeCursor('pointer')
                // CE game_mouse.cc:745 — the to-hit readout follows the attack cursor.
                if (world.inCombat && uiState.cursorMode === 'attack') {
                    uiPort.uiShowCombatHover(obj, uiState.cursorPos.x, uiState.cursorPos.y)
                } else {
                    uiPort.uiHideCombatHover()
                }
            } else {
                changeCursor('auto')
                uiPort.uiHideCombatHover()
            }
        }
    }

    // Expire old float messages regardless of focus state.
    // CE ref: text_object.cc:337 — delay = gTextObjectsLineDelay * linesCount + gTextObjectsBaseDelay
    // lineDelay derived from baseDelay per preferences.cc:548: (baseDelay - 1.0) * 0.4 (seconds)
    for (let i = 0; i < uiState.floatMessages.length; i++) {
        const fm = uiState.floatMessages[i]
        const baseDelay = Config.ui.textBaseDelay
        const lineDelay = Config.ui.textLineDelay ?? (baseDelay - 1.0) * 0.4
        const lineCount = fm.lines ?? (fm.msg.match(/\n/g)?.length ?? 0) + 1 // CE linesCount after word wrap
        const expiryMs = (baseDelay + lineDelay * lineCount) * 1000
        if (time >= fm.startTime + expiryMs) {
            uiState.floatMessages.splice(i--, 1)
            continue
        }
    }

    // CE scripts.cc _script_chk_timed_events: every 30000 ms of real time,
    // scriptsExecMapUpdateScripts(MAP_UPDATE), in combat too — not while a dialogue runs
    // (GAME_STATE_4), which the uiMode gate above already ensures
    if (lastRealTimeMapUpdate < 0) {
        lastRealTimeMapUpdate = time
    }
    if (world.gMap && time - lastRealTimeMapUpdate >= 30000) {
        lastRealTimeMapUpdate = time
        world.gMap.updateMap()
    }

    const didTick = frameDue(time, globalState.lastGameTick, 1000 / 10) // 10 Hz game tick
    // CE ref: scripts.cc:368 gameTimeAddTicks — after 13 years endgameSetupDeathEnding(
    // TIMEOUT), which plays MOVIE_TIMEOUT (fade in / out, music paused), and
    // _game_user_wants_to_quit = 2: back to the main menu (no death scene). Checked every
    // frame, so a jump (rest, world-map travel) is caught at once too. DH1: Fallout 1 has no time
    // limit (fallout1-ce scripts.cc inc_game_time only adds).
    if (world.gameTickTime >= 13 * GameTime.TICKS_PER_YEAR && !gameEndingTriggered && !isDh1()) {
        gameEndingTriggered = true
        Endgame.setupDeathEnding(Endgame.DEATH_REASON_TIMEOUT)
        void gameMoviePlay(MOVIE_TIMEOUT, GAME_MOVIE_FADE_IN | GAME_MOVIE_FADE_OUT | GAME_MOVIE_PAUSE_MUSIC).then(() =>
            returnToMainMenu(),
        )
    }

    if (didTick) {
        globalState.lastGameTick = time
        // CE scripts.cc _script_chk_timed_events: the clock advances only out of combat;
        // combat time is the 5 s per round (combat.cc gameTimeAddSeconds)
        if (!world.inCombat) {
            world.gameTickTime++
        }

        // CE main.cc mainLoop: the dude dead or knocked out outside combat ends the game.
        // (Death goes through critterKill's death animation → dudeDeathScene.)
        const dude = world.player
        if (dude && !world.inCombat && !dude.dead && ((dude.injuryFlags ?? 0) & DAM_KNOCKED_OUT) !== 0) {
            Endgame.dudeDeathScene()
        }

        // CE ref: scripts.cc:405 gameTimeEventProcess — midnight queue event.
        // Fires once per in-game day: unjams all doors and checks story-movie triggers.
        const currentDay = GameTime.getTotalDays()
        if (lastMidnightDay === -1) {
            lastMidnightDay = currentDay // initialize on first tick
        } else {
            processMidnightForDay(currentDay)
        }

        if (Config.engine.doTimedEvents && !world.inCombat) {
            // check and update timed events
            const timedEvents = Scripting.timeEventList
            let numEvents = timedEvents.length
            for (let i = 0; i < numEvents; i++) {
                const event = timedEvents[i]
                const obj = event.obj

                // remove events for dead objects
                if (obj && obj instanceof Critter && obj.dead) {
                    dbg('timer', '[Events] removing timed event for dead object')
                    timedEvents.splice(i--, 1)
                    numEvents--
                    continue
                }

                event.ticks--
                if (event.ticks <= 0) {
                    Scripting.info('timed event triggered', 'timer')
                    // off the list before it runs (as processTimeJump does): an event that
                    // throws must not fire again every tick
                    timedEvents.splice(i--, 1)
                    numEvents--
                    event.fn()
                }
            }
        }

        // Fallout 2 fires map_update_p_proc for every script on the map
        // every 600 ticks (60 game seconds) via an EVENT_TYPE_MAP_UPDATE_EVENT
        // queued by mapUpdateEventProcess. Mirror that cadence here so
        // scripts can check `game_time_hour` and drive NPC behavior (shop
        // hours, sleep schedules, etc.) without any engine-level gates.
        if (world.gMap) {
            // CE ref: scripts.cc:507 mapUpdateEventProcess (the queue runs in combat too) — a queue event whose time
            // has passed fires once on the next queueProcessEvents, also after a time
            // jump (rest, load), then re-queues itself 600 ticks ahead.
            if (world.gameTickTime >= nextMapUpdateTick) {
                nextMapUpdateTick = world.gameTickTime + 600
                world.gMap.updateMap()

                // Poison decay is now handled by a CE-faithful timed event queue in scripting.ts.
                // CE ref: critter.cc poisonEventProcess — the event is scheduled by poison()
                // at 10*(505-5*level) ticks, fires in the timed-event loop above.
            }
        }

        services.audioEngine.tick()
    }

    // CE ref: scripts.cc:704 _script_chk_critters — outside combat and dialogue, ONE
    // critter script's critter_p_proc runs per background-loop iteration, round-robin
    // over the critter script list. (DH2 used to run every critter's script every tick,
    // multiplying the rate of anything random a script does by the critter count.)
    // NPC day/night schedules and companion follow/formation are implemented by those
    // scripts (game_time_hour checks; party.h follow macros using tile_distance_objs /
    // rotation_to_tile / animate_move_obj_to_tile) — CE has no engine-side schedule,
    // wander or follow logic, so the DH2 inventions for those were removed 2026-10-06.
    if (critterLoopLast < 0 || world.inCombat) {
        critterLoopLast = time
    }
    if (Config.engine.doUpdateCritters && !world.inCombat) {
        // As many CE loop passes as have elapsed since the last frame (capped, so a
        // stalled tab doesn't burst).
        const passes = Math.min(8, Math.floor((time - critterLoopLast) / CE_LOOP_MS))
        critterLoopLast += passes * CE_LOOP_MS
        if (passes > 0) {
            // CE's critter script list holds the whole map's critters, every elevation: Smiley's
            // critter_p_proc (kcsmiley) follows the dude up a ladder from the level he was left on
            const map = world.gMap!
            const scripted: Obj[] = []
            for (let level = 0; level < map.numLevels; level++) {
                for (const o of map.getObjects(level)) {
                    if (o.type === 'critter' && o._script && !(o as Critter).dead) {
                        scripted.push(o)
                    }
                }
            }
            for (let i = 0; i < passes && scripted.length > 0; i++) {
                critterScriptCursor = (critterScriptCursor + 1) % scripted.length
                const critter = scripted[critterScriptCursor] as Critter
                Scripting.updateCritter(critter._script!, critter)
            }
        }
        if (time - critterLoopLast > 8 * CE_LOOP_MS) {
            critterLoopLast = time
        }
    }

    for (const obj of world.gMap!.getObjects()) {
        obj.updateAnim()
    }

    world.gMap?.drainRemovalQueue()

    globalState.lastUpdateTime = Math.floor(window.performance.now() - time)
}

// CE ref: scripts.cc:438 _scriptsCheckGameEvents
// Fires daily ARTIMER story-movie events. Each ARTIMER triggers once (via seenMovies)
// and decrements GVAR_TOWN_REP_ARROYO by 15.  ARTIMER4 also hides Arroyo and
// reveals Destroyed Arroyo on the worldmap.  GVAR_ENEMY_ARROYO triggers the
// AFAILED death ending (Arroyo destroyed by the Enclave).
//
// Default day thresholds from sfall_config.cc:56-59:
//   artimer1=90, artimer2=180, artimer3=270, artimer4=360
// Movie IDs from game_movie.h (MOVIE_AFAILED=4, MOVIE_ARTIMER1-4=12-15)
// GVAR indices (0-based, game_vars.h): ENEMY_ARROYO=7, TOWN_REP_ARROYO=47, FALLOUT_2=494
// City indices (worldmap.h City enum): CITY_ARROYO=0, CITY_DESTROYED_ARROYO=22
export function scriptsCheckGameEvents(day: number): void {
    if (isDh1()) {
        f1WaterEvents()
        return
    }
    const gvars = Scripting.getGlobalVars()
    const MOVIE_AFAILED = 4
    const ARTIMER_MOVIE_BASE = 12 // MOVIE_ARTIMER1
    const ARTIMER_DAYS = [90, 180, 270, 360]

    if (gvars[7]) {
        // GVAR_ENEMY_ARROYO non-zero → Arroyo destroyed by the Enclave. CE plays
        // MOVIE_AFAILED (FADE_IN | STOP_MUSIC) once and sets _game_user_wants_to_quit = 2:
        // the game ends straight back to the main menu (no slides).
        if (gameEndingTriggered) {
            return
        }
        gameEndingTriggered = true
        const seen = world.seenMovies.has(MOVIE_AFAILED)
        dbg('map', 'ARTIMER: AFAILED — Arroyo destroyed, game over')
        ;(seen ? Promise.resolve() : gameMoviePlay(MOVIE_AFAILED, GAME_MOVIE_FADE_IN | GAME_MOVIE_STOP_MUSIC)).then(
            () => returnToMainMenu(),
        )
        return
    }

    const fallout2 = gvars[494] ?? 0 // GVAR_FALLOUT_2

    // Find highest applicable ARTIMER (CE picks the highest crossed threshold, not all of them)
    let movieIdx = -1
    for (let i = 3; i >= 0; i--) {
        const crossedThreshold = day >= ARTIMER_DAYS[i]
        // CE scripts.cc:453-466: ARTIMER4 when day >= t4 || FALLOUT_2 >= 3; 1-3 need FALLOUT_2 != 3.
        const eligible = i === 3 ? crossedThreshold || fallout2 >= 3 : crossedThreshold && fallout2 !== 3
        if (eligible) {
            movieIdx = i
            break
        }
    }
    if (movieIdx === -1) {
        return
    }

    const movieId = ARTIMER_MOVIE_BASE + movieIdx
    if (world.seenMovies.has(movieId)) {
        return
    } // already fired

    dbg('map', `ARTIMER: ARTIMER${movieIdx + 1} triggered (day ${day})`)
    // CE: gameMoviePlay(movie, FADE_IN | FADE_OUT | PAUSE_MUSIC) — marks it seen.
    world.seenMovies.add(movieId)
    Events.emit('queueBail') // CE gameTimeEventProcess: a movie stops queueProcessEvents
    void gameMoviePlay(movieId, GAME_MOVIE_FADE_IN | GAME_MOVIE_FADE_OUT | GAME_MOVIE_PAUSE_MUSIC)

    // CE ref: scripts.cc:487 — adjustRep: GVAR_TOWN_REP_ARROYO -= 15
    const repIdx = 47
    gvars[repIdx] = (gvars[repIdx] ?? 0) - 15
    Scripting.setGlobalVars(gvars)

    if (movieIdx === 3) {
        // ARTIMER4: hide Arroyo (id=0), reveal Destroyed Arroyo (id=22)
        Worldmap.setAreaVisible(0, false)
        Worldmap.setAreaVisible(22, true)
        dbg('map', 'ARTIMER4: Arroyo → Destroyed Arroyo on worldmap')
    }
}

// DH1: fallout1-ce scripts.cc gtime_q_process — Fallout 1's midnight has no ARTIMER, only the Vault 13
// water: a day less (src/fo1/pipboy.ts f1WaterMidnight), the boiling-vault movies at 100 and 50 days,
// and at 0 BOIL3 and back to the main menu (game_user_wants_to_quit = 2). Called outside dialogue.
function f1WaterEvents(): void {
    const gvars = Scripting.getGlobalVars()
    const r = f1WaterMidnight(
        Number(gvars[F1_GVAR_VAULT_WATER] ?? 0),
        Number(gvars[F1_GVAR_FIND_WATER_CHIP] ?? 0),
        false,
        world.seenMovies.has(F1_MOVIE_BOIL1),
        world.seenMovies.has(F1_MOVIE_BOIL2),
    )
    gvars[F1_GVAR_VAULT_WATER] = r.water
    Scripting.setGlobalVars(gvars)
    if (!r.movie) {
        return
    }
    const movie = r.movie === 'boil1' ? F1_MOVIE_BOIL1 : r.movie === 'boil2' ? F1_MOVIE_BOIL2 : F1_MOVIE_BOIL3
    if (movie === F1_MOVIE_BOIL3) {
        Events.emit('queueBail') // a movie stops queue processing (gtime_q_process returns 1)
        void f1WaterDeath(GAME_MOVIE_FADE_IN | GAME_MOVIE_STOP_MUSIC)
        return
    }
    if (world.seenMovies.has(movie)) {
        return
    }
    dbg('map', `VAULT WATER: ${r.water} days left, movie ${r.movie}`)
    Events.emit('queueBail') // a movie stops queue processing (gtime_q_process returns 1)
    void gameMoviePlay(movie, GAME_MOVIE_FADE_IN | GAME_MOVIE_FADE_OUT | GAME_MOVIE_STOP_MUSIC)
}

/** DH1: the vault's water ran out — BOIL3, then the main menu (game_user_wants_to_quit), once:
 *  the midnight event (scripts.cc script_chk_timed_events) and the world map's CheckEvents
 *  (worldmap.cc, with its own movie flags) both end the game this way. */
export async function f1WaterDeath(flags: number): Promise<void> {
    if (gameEndingTriggered) {
        return
    }
    gameEndingTriggered = true
    dbg('map', 'VAULT WATER: the water ran out')
    await gameMoviePlay(F1_MOVIE_BOIL3, flags)
    returnToMainMenu()
}

// FO2-CE ref: radiation.cc radiationGetLevel
