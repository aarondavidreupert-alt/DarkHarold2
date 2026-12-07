// The Pip-Boy checker's in-page half (tools/pipcheck.mjs): the STATUS page for a set of GVARs. Per
// case the GVARs are set, the page is rendered into a detached screen (renderStatusTab) and read back:
// the quest locations (left column), the holodisk titles (right column), and for each location the
// quest list its click opens (number, text, struck through or not). The message texts the reference
// needs (map.msg, quests.msg, pipboy.msg titles) are DH2's own, reported once by pipTexts. The GVARs
// are put back.
import { getGlobalVars, setGlobalVar } from './globalVars.js'
import { getHolodiskDefs, getQuestDefs } from './questData.js'
import { getMessage } from './util.js'
import { renderStatusTab } from './uiPipBoy/tabs/status.js'

export interface PipResult {
    case: number
    error?: string
    locations?: string[]
    disks?: string[]
    quests?: { location: string; lines: { text: string; strike: boolean }[] }[]
}

/** The quest and holodisk tables as DH2 read them, with the texts for every id they use. */
export function pipTexts(): {
    quests: { location: number; description: number; gvar: number; display: number; completed: number }[]
    holodisks: { gvar: number; name: number }[]
    map: Record<number, string>
    quest: Record<number, string>
    pipboy: Record<number, string>
} {
    const map: Record<number, string> = {}
    const quest: Record<number, string> = {}
    const pipboy: Record<number, string> = {}
    for (const q of getQuestDefs()) {
        map[q.locationId] = getMessage('map', q.locationId) ?? ''
        quest[q.descMsgId] = getMessage('quests', q.descMsgId) ?? ''
    }
    for (const h of getHolodiskDefs()) {
        pipboy[h.name] = getMessage('pipboy', h.name) ?? ''
    }
    for (const id of [202, 203, 210, 211]) {
        pipboy[id] = getMessage('pipboy', id) ?? ''
    }
    return {
        quests: getQuestDefs().map((q) => ({
            location: q.locationId,
            description: q.descMsgId,
            gvar: q.gvarIndex,
            display: q.displayThreshold,
            completed: q.completedThreshold,
        })),
        holodisks: getHolodiskDefs().map((h) => ({ gvar: h.gvar, name: h.name })),
        map,
        quest,
        pipboy,
    }
}

const lines = (el: Element): HTMLDivElement[] =>
    [...el.querySelectorAll('div')].filter((d) => d.children.length === 0) as HTMLDivElement[]

export function pipTry(cases: [number, number][][]): PipResult[] {
    const gvars = getGlobalVars()
    // every quest and holodisk GVAR starts each case at 0, then the case's values
    const touched = new Set([
        ...cases.flat().map(([g]) => g),
        ...getQuestDefs().map((q) => q.gvarIndex),
        ...getHolodiskDefs().map((h) => h.gvar),
    ])
    const keep = new Map([...touched].map((g) => [g, gvars[g]]))
    const out: PipResult[] = []
    try {
        cases.forEach((set, i) => {
            try {
                for (const g of touched) {
                    setGlobalVar(g, 0)
                }
                for (const [g, v] of set) {
                    setGlobalVar(g, v)
                }
                const screen = document.createElement('div')
                renderStatusTab(screen)
                const cols = screen.querySelector('div[style*="display: flex"]')!
                const [left, right] = [...cols.children]
                const clickable = (el: Element) => lines(el).filter((d) => d.onclick !== null)
                const locations = clickable(left).map((d) => d.textContent ?? '')
                const disks = clickable(right).map((d) => d.textContent ?? '')
                const quests: { location: string; lines: { text: string; strike: boolean }[] }[] = []
                for (let k = 0; k < locations.length; k++) {
                    renderStatusTab(screen)
                    const c = screen.querySelector('div[style*="display: flex"]')!
                    clickable(c.children[0])[k].click()
                    const body = lines(screen).filter((d) => d.onclick === null && (d.textContent ?? '') !== '')
                    quests.push({
                        location: locations[k],
                        lines: body
                            .filter((d) => /^\d+\. /.test(d.textContent ?? ''))
                            .map((d) => ({
                                text: d.textContent ?? '',
                                strike: d.style.textDecoration.includes('line-through'),
                            })),
                    })
                }
                out.push({ case: i, locations, disks, quests })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        for (const [g, v] of keep) {
            setGlobalVar(g, v ?? 0)
        }
    }
    return out
}
