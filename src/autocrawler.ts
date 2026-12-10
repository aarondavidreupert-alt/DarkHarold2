// AutoCrawler — automated dialogue and combat test harness.
//
// Usage from browser DevTools:
//   autoCrawler.runDialogueCrawler()           // crawl current map
//   autoCrawler.runDialogueCrawler('artemple') // load map then crawl
//   autoCrawler.runCombatCrawler()
//   autoCrawler.runStoryCrawler()             // story maps, every dialogue path, VM-vs-Lua trace
//   autoCrawler.runReplay(recording)           // replay an action recording (startRecording())
//   autoCrawler.downloadReport()               // download lastReport (no arg needed)
//   autoCrawler.downloadReport(report)         // download a specific report
//   autoCrawler.lastReport                     // access last completed report
//
// Design: see wiki/autocrawler.md.
//
// This file is a BARREL — the implementation lives in `autocrawler/`:
//   types.ts    — DialogueStatus, CombatStatus, MapStatus, result interfaces
//   shared.ts   — constants, lastReport binding, engine/DOM/dialogue helpers
//   dialogue.ts — runDialogueCrawler + crawlOneNpc
//   combat.ts   — runCombatCrawler + crawlOneCritter
//   maps.ts     — runMapCrawler + discoverMapNames + crawlOneMap
//   story.ts    — runStoryCrawler: deterministic dialogue-path crawl, VM-vs-Lua comparison
//   recording.ts — the action recording format (devConsole/recorder.ts records it)
//   replay.ts   — runReplay: replays a recording, reports where it diverges
//   report.ts   — buildReport, printSummary, downloadReport

import { Config } from './config.js'
import globalState from './globalState.js'
import { world } from './state/world.js'
import { runCombatCrawler } from './autocrawler/combat.js'
import { runDialogueCrawler } from './autocrawler/dialogue.js'
import { runMapCrawler } from './autocrawler/maps.js'
import { runStoryCrawler } from './autocrawler/story.js'
import { getLastReplayReport, runReplay } from './autocrawler/replay.js'
import { downloadReport } from './autocrawler/report.js'
import { getLastReport, listHostileCritters, listTalkableNPCs, waitFor } from './autocrawler/shared.js'

// Public surface re-exports.
export { runDialogueCrawler } from './autocrawler/dialogue.js'
export { runCombatCrawler } from './autocrawler/combat.js'
export { runMapCrawler } from './autocrawler/maps.js'
export { runStoryCrawler, STORY_MAPS } from './autocrawler/story.js'
export type { StoryReport, StoryMapResult, StoryOptions } from './autocrawler/story.js'
export { downloadReport } from './autocrawler/report.js'
export { getLastReplayReport, loadSnapshot, runReplay } from './autocrawler/replay.js'
export type { ReplayDivergence, ReplayOptions, ReplayReport } from './autocrawler/replay.js'
export { listTalkableNPCs, listHostileCritters } from './autocrawler/shared.js'
export type {
    DialogueStatus,
    CombatStatus,
    MapStatus,
    MapResult,
    DialogueNpcResult,
    CombatCritterResult,
    CrawlerSummary,
    CrawlerReport,
} from './autocrawler/types.js'

import type { CrawlerReport } from './autocrawler/types.js'
import type { StoryReport } from './autocrawler/story.js'

// ─── Window exposure ──────────────────────────────────────────────────────────

if (typeof window !== 'undefined' && Config.engine.debug) {
    window.autoCrawler = {
        runDialogueCrawler,
        runCombatCrawler,
        runMapCrawler,
        runStoryCrawler,
        runReplay,
        getLastReplayReport,
        listTalkableNPCs,
        listHostileCritters,
        downloadReport,
        get lastReport(): CrawlerReport | StoryReport | null {
            return getLastReport()
        },
    }

    // URL auto-start: play.html?crawl=maps  |  ?crawl=dialogue  |  ?crawl=combat
    //   |  ?crawl=story[&maps=a,b] (with #script_backend=vm / =lua)
    // init.ts skips the map-from-query load when ?crawl= is present, so the
    // default map (artemple) loads normally. We wait for it to finish then run.
    const _crawlParam = new URLSearchParams(location.search).get('crawl')
    if (_crawlParam === 'maps' || _crawlParam === 'dialogue' || _crawlParam === 'combat' || _crawlParam === 'story') {
        waitFor(() => world.gMap !== null && world.player !== null && !globalState.isLoading, 30000).then((ready) => {
            if (!ready) {
                console.error('[AutoCrawler] Timed out waiting for game to initialise')
                return
            }
            if (_crawlParam === 'maps') {
                runMapCrawler()
            } else if (_crawlParam === 'dialogue') {
                runDialogueCrawler()
            } else if (_crawlParam === 'combat') {
                runCombatCrawler()
            } else if (_crawlParam === 'story') {
                const q = new URLSearchParams(location.search)
                const maps = q.get('maps')
                runStoryCrawler({
                    ...(maps ? { maps: maps.split(',') } : {}),
                    traceDrawsFor: q.get('draws') ?? undefined,
                })
            }
        })
    }
}
