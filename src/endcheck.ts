// The endgame checker's in-page half (tools/endcheck.mjs). Per case: GVARs, the known / visited
// state of world map areas and the player's level are set, then reported
//   - the slides the victory slideshow plays (endgame.ts slideshowEntries, CE endgame.cc
//     endgamePlaySlideshow: every endgame.txt entry whose GVAR equals its value, in order);
//   - the death ending picked (endgame/deathEndings.ts setupDeathEnding, CE endgameSetupDeathEnding /
//     endgameDeathEndingValidate) from a seeded random generator, for the case's reason;
// and the tables DH2 reads (lut/endgame.json, lut/enddeath.json), the areas' state as DH2 holds it
// and the level as DH2 reads it — the reference parses data/data/*.txt as CE does and works the
// answers out itself. Everything is put back.
import { world } from './state/world.js'
import { getGlobalVar, setGlobalVar } from './globalVars.js'
import { slideshowEntries } from './endgame.js'
import { getDeathEndingFileName, setupDeathEnding } from './endgame/deathEndings.js'
import { setAreaVisible } from './worldmap/Worldmap.js'
import { getFileJSON } from './util.js'
import { randomBetween, randomSeedExact } from './random.js'

export interface EndCase {
    gvars: Record<number, number>
    areas: { id: number; state: boolean; visited: number }[]
    level: number
    reason: number // 0 death, 2 timeout (endgame.h ENDGAME_DEATH_ENDING_REASON_*)
    seed: number
}

export interface EndResult {
    case: number
    error?: string
    slides?: string[] // voice-over names, in order
    death?: string // the death ending's file (narrator/<name>)
    level?: number
    areas?: { id: number; state: boolean; visited: number }[]
}

type AreaRec = { state?: boolean; visitedState?: number }

export function endTables(): { endgame: unknown; enddeath: unknown } {
    const read = (p: string): unknown => {
        try {
            return getFileJSON(p)
        } catch (_e) {
            return null
        }
    }
    return { endgame: read('lut/endgame.json'), enddeath: read('lut/enddeath.json') }
}

export function endTry(cases: EndCase[]): EndResult[] {
    const p = world.player!
    const areas = (world.mapAreas ?? {}) as unknown as Record<number, AreaRec>
    const keep = {
        level: p.stats.getBase('Level'),
        known: new Set(world.knownAreas),
        areas: Object.entries(areas).map(([k, a]) => [Number(k), a.state, a.visitedState] as const),
    }
    const gvarsKept = new Map<number, number>()
    const out: EndResult[] = []
    try {
        cases.forEach((c, i) => {
            try {
                for (const [g, v] of Object.entries(c.gvars)) {
                    const n = Number(g)
                    if (!gvarsKept.has(n)) {
                        gvarsKept.set(n, getGlobalVar(n))
                    }
                    setGlobalVar(n, v)
                }
                for (const a of c.areas) {
                    // mark_area_known's half (wmAreaSetVisibleState) and the raw visited state, as
                    // city.txt's start_state leaves it (0) or a visit / mark_area_known sets it
                    setAreaVisible(a.id, a.state)
                    if (areas[a.id]) {
                        areas[a.id].visitedState = a.visited
                    }
                }
                p.stats.setBase('Level', c.level)
                const slides = (slideshowEntries() ?? []).map((e) => e.voiceOverBaseName)
                randomSeedExact(c.seed)
                randomBetween(0, 100) // tools/combatcheck.mjs seeded
                setupDeathEnding(c.reason)
                out.push({
                    case: i,
                    slides,
                    death: getDeathEndingFileName(),
                    level: p.getStat('Level'),
                    areas: c.areas.map((a) => ({
                        id: a.id,
                        state: areas[a.id]?.state === true,
                        visited: areas[a.id]?.visitedState ?? 0,
                    })),
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        gvarsKept.forEach((v, g) => setGlobalVar(g, v))
        p.stats.setBase('Level', keep.level)
        for (const [k, state, visited] of keep.areas) {
            areas[k].state = state
            areas[k].visitedState = visited
        }
        world.knownAreas = keep.known
    }
    return out
}
