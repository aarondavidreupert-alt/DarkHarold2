// The rest checker's in-page half (tools/restcheck.mjs): a Pip-Boy rest (src/rest.ts, CE pipboy.cc
// pipboyRest and the rest options) run at once, with the dude's SPECIAL, Chem Reliant / Fast
// Metabolism, Flower Child, hit points, poison (critterAdjustPoison), radiation and its daily
// flag, and an addiction whose withdrawal is on its way set first. The rest moves the clock and
// CE's queue: the poison events, the midnight radiation check and its sickness and recovery
// events, the withdrawal start and end, the map update and midnight events. The random generator
// is seeded per case; map_update_p_proc does not run (the map's scripts would draw from it).
// The CE reference is in tools/restcheck.mjs; everything is put back.
import { world } from './state/world.js'
import type { Critter } from './object.js'
import { getGlobalVars, setGlobalVar } from './globalVars.js'
import { randomBetween, randomSeedExact } from './random.js'
import * as Scripting from './scripting.js'
import { addictForCheck } from './drugs.js'
import { queueClocks, setQueueClocks } from './gameTick.js'
import { resetRestTime, restOptionSteps } from './rest.js'

export interface RestCase {
    seed: number
    ticks: number // the clock at the start
    mapUpdateIn: number // the map update event's ticks from the start (1..600)
    special: number[] // STR .. LUK base
    traits: string[] // 'Chem Reliant', 'Fast Metabolism'
    flowerChild: boolean
    hpFrac: number // hit points: this share of Max HP, at least 6 (poison cannot kill a rest)
    poison: number // critterAdjustPoison(dude, poison) at the start
    radiation: number
    radiated: boolean // CRITTER_RADIATED: radiation taken since the last midnight check
    addiction: { pid: number; perk: number; gvar: number; minutes: number } | null
    option: number // pipboy.msg 302 + option
}

export interface RestResult {
    case: number
    error?: string
    rc?: boolean
    ticks?: number // the clock at the end
    hp?: number
    maxHp?: number
    maxHp0?: number // before the rest
    hp0?: number
    poison?: number
    radiation?: number
    radiated?: boolean
    dead?: boolean
    stats?: Record<string, number> // STR .. LUK, Healing Rate (getStat)
    gvar?: number // the addiction's GVAR
    events?: [string, number, number, number][] // the dude's queued events: kind, time, two values
    mapUpdate?: number
    midnight?: number
}

const SPECIAL = ['STR', 'PER', 'END', 'CHA', 'INT', 'AGI', 'LUK']

function eventsOf(p: Critter): [string, number, number, number][] {
    const now = world.gameTickTime
    const out: [string, number, number, number][] = []
    for (const e of Scripting.timeEventList) {
        if (e.cancelled || e.obj !== p || typeof e.userdata !== 'string') {
            continue
        }
        const [kind, a, b, c] = e.userdata.split(':')
        if (kind === 'poison') {
            out.push(['poison', now + e.ticks, 0, 0])
        } else if (kind === 'radiation') {
            out.push(['radiation', now + e.ticks, Number(a), Number(b)]) // level, isHealing
        } else if (kind === 'withdrawal') {
            out.push([Number(a) ? 'withdrawal start' : 'withdrawal end', now + e.ticks, Number(b), Number(c)]) // pid, perk
        }
    }
    return out.sort((x, y) => x[1] - y[1])
}

export function restTry(cases: RestCase[]): RestResult[] {
    const p = world.player!
    const map = world.gMap!
    const keep = {
        base: { ...p.stats.baseStats },
        bonus: { ...p.stats.bonusStats },
        perks: p.perks.slice(),
        traits: (p.traits ?? []).slice(),
        poison: p.poisonLevel,
        radiation: p.radiationLevel,
        radiated: p.radiated,
        addicted: p.addictedState,
        time: world.gameTickTime,
        gvars: { ...(getGlobalVars() as Record<number, number>) },
        events: Scripting.timeEventList.slice(),
        clocks: queueClocks(),
        updateMap: map.updateMap,
    }
    const out: RestResult[] = []
    map.updateMap = () => {} // map_update_p_proc would draw from the seeded generator
    try {
        cases.forEach((c, i) => {
            try {
                p.stats.baseStats = { ...keep.base }
                p.stats.bonusStats = {}
                SPECIAL.forEach((s, k) => p.stats.setBase(s, c.special[k]))
                p.traits = c.traits.slice()
                p.perks = c.flowerChild ? ['Flower Child'] : []
                const maxHp0 = p.getStat('Max HP')
                const hp0 = Math.min(maxHp0, Math.max(6, Math.round(c.hpFrac * maxHp0)))
                p.stats.setBase('HP', hp0)
                Scripting.timeEventList.length = 0
                world.gameTickTime = c.ticks
                setQueueClocks(c.ticks + c.mapUpdateIn, 0)
                p.poisonLevel = 0
                p.radiationLevel = c.radiation
                p.radiated = c.radiated
                p.addictedState = false
                for (const [g, v] of Object.entries(keep.gvars)) {
                    setGlobalVar(Number(g), v)
                }
                if (c.poison > 0) {
                    Scripting.adjustPoison(p, c.poison)
                }
                if (c.addiction) {
                    addictForCheck(p, c.addiction.pid, c.addiction.perk, c.addiction.minutes)
                }
                resetRestTime() // CE pipboyOpen
                randomSeedExact(c.seed)
                randomBetween(0, 100)
                const steps = restOptionSteps(c.option, () => false)
                let r = steps.next()
                while (!r.done) {
                    r = steps.next()
                }
                const clocks = queueClocks()
                out.push({
                    case: i,
                    rc: r.value,
                    ticks: world.gameTickTime,
                    hp: p.getStat('HP'),
                    maxHp: p.getStat('Max HP'),
                    maxHp0,
                    hp0,
                    poison: p.poisonLevel,
                    radiation: p.radiationLevel,
                    radiated: p.radiated,
                    dead: !!p.dead,
                    stats: Object.fromEntries([...SPECIAL, 'Healing Rate'].map((s) => [s, p.getStat(s)])),
                    gvar: c.addiction ? Number((getGlobalVars() as Record<number, number>)[c.addiction.gvar] ?? 0) : 0,
                    events: eventsOf(p),
                    mapUpdate: clocks.mapUpdate,
                    midnight: clocks.midnight,
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        map.updateMap = keep.updateMap
        p.stats.baseStats = keep.base
        p.stats.bonusStats = keep.bonus
        p.perks = keep.perks
        p.traits = keep.traits
        p.poisonLevel = keep.poison
        p.radiationLevel = keep.radiation
        p.radiated = keep.radiated
        p.addictedState = keep.addicted
        world.gameTickTime = keep.time
        Scripting.timeEventList.length = 0
        Scripting.timeEventList.push(...keep.events)
        const now = getGlobalVars() as Record<number, number>
        for (const [g, v] of Object.entries(keep.gvars)) {
            if (now[Number(g)] !== v) {
                setGlobalVar(Number(g), v)
            }
        }
        setQueueClocks(keep.clocks.mapUpdate, keep.clocks.drift, keep.clocks.lastMidnightDay)
    }
    return out
}
