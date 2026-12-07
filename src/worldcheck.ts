// The world map checker's in-page half (tools/worldcheck.mjs): one random-encounter roll per case
// through rndEncounterOccurred (CE worldmap.cc wmRndEncounterOccurred → wmRndEncounterPick),
// with the time of day, the difficulty, the dude's luck / level / perks / Outdoorsman, a motion
// sensor, the car, the GVARs of the table conditions and spent counters set first. The random
// generator is seeded per case; the CE reference (its own worldmap.txt parse) is in
// tools/worldcheck.mjs. The roll timer is passed through `[dh2] encounter_interval` (one game
// hour back), Horrigan is marked met unless a case asks for him; everything is put back.
import { Config } from './config.js'
import { world } from './state/world.js'
import { createObjectWithPID } from './object/factories.js'
import { getGlobalVars, setGlobalVar } from './globalVars.js'
import { randomBetween, randomSeedExact } from './random.js'
import { getWorldmap, positionToSquare, withinArea } from './worldmap/Worldmap.js'
import {
    deserializeEncounters,
    resetEncounters,
    resetEncounterTimer,
    rndEncounterOccurred,
    serializeEncounters,
} from './worldmap/encounters.js'

export interface WorldCase {
    seed: number
    x: number
    y: number
    ticks: number // game time
    difficulty: 0 | 1 | 2 // easy / normal / hard
    luk: number
    level: number
    perks: string[]
    outdoorsman: number // the skill's base points
    sensor: boolean
    car: boolean
    gvars: Record<number, number>
    spent: [number, number][] // table / entry counters set to 0
    horrigan: boolean // not met yet
}

export interface WorldResult {
    case: number
    error?: string
    inArea?: boolean
    outdoorsman?: number // getSkill, the value the detection roll uses
    luk?: number
    level?: number
    mapId?: number | null
    blink?: string | null
    detected?: boolean
    xp?: number
    counters?: [number, number, number][] // entries whose counter changed
}

const DIFFICULTY_MODIFIER: (typeof Config.combat.gameDifficultyModifier)[] = [75, 100, 125] // Config.combat.gameDifficultyModifier: easy / normal / hard
const PROTO_ID_MOTION_SENSOR = 59

export function worldTry(cases: WorldCase[]): WorldResult[] {
    const p = world.player!
    const tables = getWorldmap().encounters.tables
    const areas = Object.values(world.mapAreas ?? {}) as unknown as {
        worldPosition?: { x: number; y: number }
        state?: unknown
    }[]
    const savedEncounters = serializeEncounters()
    const keep = {
        base: { ...p.stats.baseStats },
        skills: { ...p.skills.baseSkills },
        perks: p.perks.slice(),
        inventory: p.inventory.slice(),
        time: world.gameTickTime,
        gvars: { ...(getGlobalVars() as Record<number, number>) },
        counters: tables.map((t) => t.entries.map((e) => e.counter)),
        areas: areas.map((a) => ({ pos: a?.worldPosition ? { ...a.worldPosition } : undefined, state: a?.state })),
        known: new Set(world.knownAreas),
        difficulty: Config.combat.gameDifficultyModifier,
        rate: Config.engine.encounterRate,
        interval: Config.engine.encounterInterval,
    }
    const reset = () => {
        p.stats.baseStats = { ...keep.base }
        p.skills.baseSkills = { ...keep.skills }
        p.perks = keep.perks.slice()
        p.inventory = keep.inventory.slice()
        world.gameTickTime = keep.time
        const now = getGlobalVars() as Record<number, number>
        for (const [g, v] of Object.entries(keep.gvars)) {
            if (now[Number(g)] !== v) {
                setGlobalVar(Number(g), v)
            }
        }
        tables.forEach((t, ti) => t.entries.forEach((e, ei) => (e.counter = keep.counters[ti][ei])))
        areas.forEach((a, i) => {
            if (!a) {
                return
            }
            if (keep.areas[i].pos) {
                a.worldPosition = { ...keep.areas[i].pos! }
            }
            a.state = keep.areas[i].state
        })
        world.knownAreas.clear()
        keep.known.forEach((k) => world.knownAreas.add(k))
        Config.combat.gameDifficultyModifier = keep.difficulty
        Config.engine.encounterRate = keep.rate
        Config.engine.encounterInterval = keep.interval
    }
    const out: WorldResult[] = []
    try {
        cases.forEach((c, i) => {
            try {
                reset()
                Config.combat.gameDifficultyModifier = DIFFICULTY_MODIFIER[c.difficulty]
                Config.engine.encounterRate = 100
                Config.engine.encounterInterval = 1
                p.stats.setBase('LUK', c.luk)
                p.stats.setBase('Level', c.level)
                p.perks = c.perks.slice()
                p.skills.baseSkills['Outdoorsman'] = c.outdoorsman
                p.inventory = c.sensor ? [createObjectWithPID(PROTO_ID_MOTION_SENSOR)] : []
                for (const [g, v] of Object.entries(c.gvars)) {
                    setGlobalVar(Number(g), v)
                }
                for (const [ti, ei] of c.spent) {
                    tables[ti].entries[ei].counter = 0
                }
                const before = tables.map((t) => t.entries.map((e) => e.counter))
                resetEncounters() // the old position 0,0
                deserializeEncounters({ horrigan: !c.horrigan, counters: [] })
                // past the roll timer: one game hour (encounter_interval=1) since the last roll
                world.gameTickTime = c.ticks - 36000
                resetEncounterTimer()
                world.gameTickTime = c.ticks
                const pos = { x: c.x, y: c.y }
                const sq = positionToSquare(pos)
                const square = getWorldmap().squares[sq.x][sq.y]
                const r: WorldResult = {
                    case: i,
                    inArea: !!withinArea(pos),
                    outdoorsman: p.getSkill('Outdoorsman'),
                    luk: p.getStat('LUK'),
                    level: p.getStat('Level'),
                }
                const xp = p.getStat('Experience')
                randomSeedExact(c.seed)
                randomBetween(0, 100) // the first draw after a seed is always 0..9: discarded (tools/combatcheck.mjs seeded)
                const roll = rndEncounterOccurred(pos, r.inArea!, square, c.car)
                r.mapId = roll ? roll.mapId : null
                r.blink = roll ? roll.blink : null
                r.detected = roll ? roll.ask !== null : false
                r.xp = p.getStat('Experience') - xp
                r.counters = []
                tables.forEach((t, ti) =>
                    t.entries.forEach((e, ei) => {
                        if (e.counter !== before[ti][ei]) {
                            r.counters!.push([ti, ei, e.counter])
                        }
                    }),
                )
                out.push(r)
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        reset()
        resetEncounters()
        deserializeEncounters(savedEncounters)
    }
    return out
}
