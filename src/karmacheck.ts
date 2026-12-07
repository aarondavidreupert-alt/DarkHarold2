// The karma checker's in-page half (tools/karmacheck.mjs): per case the karma GVARs (karmavar.txt),
// the town reputations, the addiction GVARs and the known / visited state of the towns are set, and the
// character screen's karma folder (uiCharacter/folders.ts karmaFolder, CE character_editor.cc
// characterEditorDrawKarmaFolder) is reported line by line with its card. The messages it may use
// (editor.msg, map.msg) are reported too, so the reference builds CE's lines from the same text.
// Everything is put back.
import { world } from './state/world.js'
import { getGlobalVar, setGlobalVar } from './globalVars.js'
import { karmaFolder } from './uiCharacter/folders.js'
import { setAreaVisible } from './worldmap/Worldmap.js'
import { getMessage } from './util.js'

export interface KarmaCase {
    gvars: Record<number, number>
    areas: { id: number; state: boolean; visited: number }[]
}

export interface KarmaLine {
    kind: string
    text: string
    frmId: number | null
    title: string | null
    description: string | null
}

export interface KarmaResult {
    case: number
    error?: string
    lines?: KarmaLine[]
    fallback?: { frmId: number; title: string; description: string }
}

type AreaRec = { state?: boolean; visitedState?: number }

/** editor.msg and map.msg as DH2 reads them, for the ids the karma folder can use. */
export function karmaMessages(
    editorIds: number[],
    mapIds: number[],
): { editor: Record<number, string>; map: Record<number, string> } {
    const editor: Record<number, string> = {}
    const map: Record<number, string> = {}
    for (const id of editorIds) {
        editor[id] = getMessage('editor', id) ?? ''
    }
    for (const id of mapIds) {
        map[id] = getMessage('map', id) ?? ''
    }
    return { editor, map }
}

export function karmaTry(cases: KarmaCase[]): KarmaResult[] {
    const areas = (world.mapAreas ?? {}) as unknown as Record<number, AreaRec>
    const keep = {
        known: new Set(world.knownAreas),
        areas: Object.entries(areas).map(([k, a]) => [Number(k), a.state, a.visitedState] as const),
    }
    const gvarsKept = new Map<number, number>()
    const out: KarmaResult[] = []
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
                    setAreaVisible(a.id, a.state)
                    if (areas[a.id]) {
                        areas[a.id].visitedState = a.visited
                    }
                }
                const f = karmaFolder()
                out.push({
                    case: i,
                    lines: f.lines.map((l) => ({
                        kind: l.kind,
                        text: l.text,
                        frmId: l.card?.frmId ?? null,
                        title: l.card?.title ?? null,
                        description: l.card?.description ?? null,
                    })),
                    fallback: f.fallback,
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        gvarsKept.forEach((v, g) => setGlobalVar(g, v))
        for (const [k, state, visited] of keep.areas) {
            areas[k].state = state
            areas[k].visitedState = visited
        }
        world.knownAreas = keep.known
    }
    return out
}
