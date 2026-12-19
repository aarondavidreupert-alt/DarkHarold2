// Browser import: the stages of tools/setup.py that a playable start needs, in TypeScript,
// over the player's own .dat files (wiki/browser_import_plan.md). The output is the same
// project layout the Python pipeline writes (art/, proto/, maps/, lut/lst/, data/,
// audio/), so the engine loads it unchanged through the service worker (swServe.ts).
//
// Not here, as in the plan: crit_table (CE's tables are compiled in), export_movies and
// export_speech (need ffmpeg: WebCodecs later), decompile_scripts (the VM backend runs the
// .int files; main.ts falls back to it when data/scripts/obj_dude.lua is missing),
// build_mods, write_config (fallout2.cfg missing = CE defaults), compile_ts.

import { mountDat } from './dat.js'
import { convertEndgame } from './endgame.js'
import { convertGam } from './gam.js'
import { exportImages, Progress } from './images.js'
import { convertLsts } from './lst.js'
import { exportMaps } from './maps.js'
import { exportProtos } from './protos.js'
import { convertAudio } from './audio.js'
import { makeCutouts } from './cutouts.js'
import { exportFonts } from './fonts.js'
import { exportMaskFrms } from './masks.js'
import { keepForLaterStages, KeptSheets, stitchWorldmap } from './worldmap.js'
import { BlobLike, Sink, SourceFS } from './vfs.js'

export interface NamedBlob {
    name: string // "master.dat", or a loose file's path under data/ ("sound/music/07desert.acm")
    blob: BlobLike
}

export interface StageReport {
    name: string
    ms: number
    files: number
    bytes: number
    note?: string
}

export interface ImportOptions {
    /** stages to run (default: every required one, plus export_audio when audio is set) */
    stages?: string[]
    audio?: boolean
    /** only these maps (the prototype's one-map import); default all */
    maps?: string[]
    progress?: (stage: string, done: number, total: number, label: string) => void
    log?: (line: string) => void
}

/** A Sink that counts per stage. */
class CountingSink implements Sink {
    files = 0
    bytes = 0
    constructor(private inner: Sink) {}
    async write(path: string, data: Uint8Array | string): Promise<void> {
        this.files++
        this.bytes += typeof data === 'string' ? data.length : data.length
        await this.inner.write(path, data)
    }
}

/** Source files the engine reads as they are, under data/ (what tools/setup.py
 *  --delete-originals keeps: scripts, message texts, data/*.txt tables, premade characters,
 *  map masks, lip files …). Converted kinds and movies are left out. */
export function isRawCopy(path: string): boolean {
    if (/\.(frm|fr[0-5]|pro|map|acm|mve|pal|gam|lst)$/.test(path)) {
        // .lst: the engine reads lut/lst/*.json, except art/inven/inven.lst (main.ts bootFiles)
        return path === 'art/inven/inven.lst'
    }
    return true
}

/** The required stages in pipeline order (tools/setup.py STAGES); stage names as there. */
export const REQUIRED_STAGES = [
    'copy_raw',
    'export_images',
    'stitch_worldmap',
    'make_cutouts',
    'export_fonts',
    'export_pros',
    'convert_lsts',
    'convert_gam',
    'convert_endgame',
    'export_maps',
]
export const OPTIONAL_STAGES = ['export_audio']

/** Mounts the archives in the given order (later wins: master, critter, patch000 …) and the
 *  loose files on top. */
export async function mountSources(archives: NamedBlob[], loose: NamedBlob[] = []): Promise<SourceFS> {
    const fs = new SourceFS()
    for (const a of archives) {
        await mountDat(fs, a.blob)
    }
    for (const f of loose) {
        const blob = f.blob
        fs.set(f.name, async () => new Uint8Array(await blob.slice(0, blob.size).arrayBuffer()))
    }
    return fs
}

export async function runImport(src: SourceFS, out: Sink, opts: ImportOptions = {}): Promise<StageReport[]> {
    const stages = opts.stages ?? [...REQUIRED_STAGES, ...(opts.audio ? OPTIONAL_STAGES : [])]
    const reports: StageReport[] = []
    const log = opts.log ?? (() => {})
    let kept: KeptSheets | undefined // export_images → stitch_worldmap, make_cutouts
    for (const name of stages) {
        const sink = new CountingSink(out)
        const progress: Progress = (done, total, label) => opts.progress?.(name, done, total, label)
        const t0 = performance.now()
        let note: string | undefined
        switch (name) {
            case 'copy_raw': {
                const paths = src.list(/./).filter(isRawCopy)
                for (let i = 0; i < paths.length; i++) {
                    progress(i, paths.length, paths[i])
                    await sink.write(`data/${paths[i]}`, await src.read(paths[i]))
                }
                break
            }
            case 'export_images': {
                const r = await exportImages(src, sink, { progress, keep: keepForLaterStages })
                kept = r.kept
                // setup.py export_images: egg / hilight masks over their palette pictures
                await exportMaskFrms(src, sink)
                note = `${Object.keys(r.imageMap).length} images`
                break
            }
            case 'stitch_worldmap':
                await stitchWorldmap(src, sink, kept)
                break
            case 'make_cutouts':
                note = `${await makeCutouts(src, sink, kept)} cutouts`
                kept = undefined
                break
            case 'export_fonts':
                note = `${await exportFonts(src, sink)} fonts`
                break
            case 'export_pros': {
                const r = await exportProtos(src, sink, progress)
                note = `${r.count} protos${r.errors.length ? `, ${r.errors.length} unreadable` : ''}`
                break
            }
            case 'convert_lsts':
                note = `${await convertLsts(src, sink)} lists`
                break
            case 'convert_gam': {
                const r = await convertGam(src, sink)
                note = `${r.maps} map variable files`
                break
            }
            case 'convert_endgame':
                await convertEndgame(src, sink)
                break
            case 'export_maps': {
                const r = await exportMaps(src, sink, { only: opts.maps, progress })
                note = `${r.converted.length} maps${r.failed.length ? `, failed: ${r.failed.join(' ')}` : ''}`
                break
            }
            case 'export_audio': {
                const r = await convertAudio(src, sink, { progress })
                note = `${r.files} sounds`
                break
            }
            default:
                throw new Error(`unknown stage ${name}`)
        }
        const report = { name, ms: Math.round(performance.now() - t0), files: sink.files, bytes: sink.bytes, note }
        reports.push(report)
        log(
            `${name}: ${(report.ms / 1000).toFixed(1)} s, ${report.files} files, ${(report.bytes / 1e6).toFixed(1)} MB${note ? ` (${note})` : ''}`,
        )
    }
    return reports
}
