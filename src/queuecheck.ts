// The event queue checker's in-page half (tools/queuecheck.mjs). Per case: timed events on four owner
// critters put on Scripting.timeEventList, the clock moved in steps — by game_time_advance
// (GameTime.advanceTicksByDay), by any other clock jump (GameTime.advanceTicks: gameTick.ts
// processTimeJump) or by a rest's moveClock + queueProcessEvents — and each event, when it runs, may take its owner's events off the
// queue (CE queueRemoveEvents), add events, or stop the processing (CE: its handler returns 1;
// DH2's 'queueBail'). The midnight and map update events are moved out of the way. Reported, for
// CE queue.cc queueAddEvent / queueProcessEvents and interpreter_extra.cc opGameTimeAdvance to
// check: which events ran, in what order, at what game time, and which are left with their times.
import { world } from './state/world.js'
import type { Critter } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import * as Scripting from './scripting.js'
import * as GameTime from './gametime.js'
import { Config } from './config.js'
import * as Events from './events.js'
import { moveClock, queueClocks, queueProcessEvents, setQueueClocks } from './gameTick.js'

export interface QueueEvent {
    id: number
    owner: number // 0..3
    delay: number
}

export interface QueueAction {
    removeOwner?: number // first: the owner's events off the queue
    add?: QueueEvent[] // then: new events, `delay` from the time it runs
    bail?: boolean // last: the processing stops
}

export interface QueueCase {
    mode: 'advance' | 'jump' | 'rest'
    start: number // the clock at the case's start
    events: QueueEvent[] // queued at the start, in order
    actions: Record<number, QueueAction>
    steps: number[] // ticks the clock moves, one processing each
}

export interface QueueResult {
    case: number
    error?: string
    ran?: { id: number; time: number }[]
    left?: { id: number; time: number }[]
}

const FAR = 2 ** 40

export function queueTry(cases: QueueCase[], critterPid: number): QueueResult[] {
    const keep = {
        list: Scripting.timeEventList.slice(),
        time: world.gameTickTime,
        clocks: queueClocks(),
        timed: Config.engine.doTimedEvents,
    }
    const out: QueueResult[] = []
    const owners = [0, 1, 2, 3].map(() => createObjectWithPID(critterPid) as Critter)
    try {
        Config.engine.doTimedEvents = true
        cases.forEach((c, i) => {
            try {
                Scripting.timeEventList.length = 0
                world.gameTickTime = c.start
                setQueueClocks(FAR, 0, FAR)
                const ran: { id: number; time: number }[] = []
                const add = (e: QueueEvent) => {
                    Scripting.timeEventList.push({
                        obj: owners[e.owner],
                        ticks: e.delay,
                        userdata: `queuecheck ${e.id}`,
                        fn: () => {
                            ran.push({ id: e.id, time: world.gameTickTime })
                            const a = c.actions[e.id]
                            if (!a) {
                                return
                            }
                            if (a.removeOwner !== undefined) {
                                const o = owners[a.removeOwner]
                                for (let k = Scripting.timeEventList.length - 1; k >= 0; k--) {
                                    if (Scripting.timeEventList[k].obj === o) {
                                        Scripting.timeEventList.splice(k, 1)
                                    }
                                }
                            }
                            for (const n of a.add ?? []) {
                                add(n)
                            }
                            if (a.bail) {
                                Events.emit('queueBail')
                            }
                        },
                    })
                }
                c.events.forEach(add)
                for (const step of c.steps) {
                    if (c.mode === 'advance') {
                        GameTime.advanceTicksByDay(step)
                    } else if (c.mode === 'jump') {
                        GameTime.advanceTicks(step)
                    } else {
                        moveClock(world.gameTickTime + step)
                        queueProcessEvents()
                    }
                }
                const left = Scripting.timeEventList.map((e) => ({
                    id: Number(String(e.userdata).split(' ')[1]),
                    time: world.gameTickTime + e.ticks,
                }))
                out.push({ case: i, ran, left })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        Scripting.timeEventList.length = 0
        Scripting.timeEventList.push(...keep.list)
        world.gameTickTime = keep.time
        setQueueClocks(keep.clocks.mapUpdate, keep.clocks.drift, keep.clocks.lastMidnightDay)
        Config.engine.doTimedEvents = keep.timed
    }
    return out
}
