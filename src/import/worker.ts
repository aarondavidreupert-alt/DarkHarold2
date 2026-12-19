// Browser import: the dedicated worker that converts the dropped game files into OPFS
// (import.html → page.ts posts the Files; the page stays responsive meanwhile).

import { runImport, mountSources } from './importer.js'
import { clearImport, IMPORT_MANIFEST, ImportManifest, importRoot, OpfsSink } from './opfs.js'

export interface StartMessage {
    type: 'start'
    game: string
    archives: File[] // in load order: master.dat, critter.dat, patch000.dat …
    loose: { name: string; file: File }[] // sound/music/*.acm …
    audio: boolean
    maps?: string[]
}

export type WorkerMessage =
    | { type: 'progress'; stage: string; done: number; total: number; label: string }
    | { type: 'log'; line: string }
    | { type: 'done'; manifest: ImportManifest }
    | { type: 'error'; message: string }

const post = (m: WorkerMessage) => (self as unknown as Worker).postMessage(m)

self.onmessage = async (event: MessageEvent<StartMessage>) => {
    const msg = event.data
    if (msg.type !== 'start') {
        return
    }
    try {
        const t0 = performance.now()
        await clearImport()
        const root = (await importRoot(true))!
        const sink = new OpfsSink(root)
        const tMount = performance.now()
        const src = await mountSources(
            msg.archives.map((f) => ({ name: f.name, blob: f })),
            msg.loose.map((l) => ({ name: l.name, blob: l.file })),
        )
        post({
            type: 'log',
            line: `read the archive directories: ${src.size} files, ${Math.round(performance.now() - tMount)} ms`,
        })
        let lastPost = 0
        const stages = await runImport(src, sink, {
            audio: msg.audio,
            maps: msg.maps,
            log: (line) => post({ type: 'log', line }),
            progress: (stage, done, total, label) => {
                const now = performance.now()
                if (now - lastPost > 100 || done === total) {
                    lastPost = now
                    post({ type: 'progress', stage, done, total, label })
                }
            },
        })
        const manifest: ImportManifest = {
            game: msg.game,
            date: new Date().toISOString(),
            sources: [...msg.archives, ...msg.loose.map((l) => l.file)].map((f) => ({ name: f.name, size: f.size })),
            stages,
            files: sink.files,
            bytes: sink.bytes,
        }
        // last: the service worker serves the import only once its manifest is there
        await sink.write(IMPORT_MANIFEST, JSON.stringify(manifest, null, 1))
        post({ type: 'log', line: `total ${((performance.now() - t0) / 1000).toFixed(1)} s` })
        post({ type: 'done', manifest })
    } catch (e) {
        post({ type: 'error', message: e instanceof Error ? `${e.message}\n${e.stack}` : String(e) })
    }
}
