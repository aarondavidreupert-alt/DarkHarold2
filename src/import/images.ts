// Browser import, stage export_images: every FRM / FR0-5 under the art folders the engine
// reads → art/<subdir>/<name>.png + art/imageMap.json. A port of
// tools/exportImagesPar.py convertAll (SUBDIRS, ownPalettes, getFRXTasks, getFRMTasks).

import { frmSheet, frxSheet, readPAL, Sheet } from './frm.js'
import { writeIndexedPNG } from './png.js'
import { json, Sink, SourceFS } from './vfs.js'

export const SUBDIRS = [
    'inven',
    'tiles',
    'critters',
    'items',
    'scenery',
    'walls',
    'misc',
    'intrface',
    'skilldex',
    'heads',
    'backgrnd',
]

export type Progress = (done: number, total: number, label: string) => void

export interface ImageOptions {
    /** only the images whose key ("art/critters/hmjmpsaa") passes (the prototype's one-map import) */
    filter?: (key: string) => boolean
    progress?: Progress
    /** keep the sheets in memory for the cutout / world map stages */
    keep?: (key: string) => boolean
}

export interface ImageResult {
    imageMap: Record<string, unknown>
    kept: Map<string, { sheet: Sheet; palette: Uint8Array }>
    bytesWritten: number
}

export async function exportImages(src: SourceFS, out: Sink, opts: ImageOptions = {}): Promise<ImageResult> {
    const palette = readPAL(await src.read('color.pal'))
    const imageMap: Record<string, unknown> = {}
    const kept = new Map<string, { sheet: Sheet; palette: Uint8Array }>()
    let bytesWritten = 0
    const tasks: { key: string; subdir: string; base: string; frx: boolean }[] = []
    for (const subdir of SUBDIRS) {
        // FR0-5 first, then FRM (exportImagesPar convertAll order: a .frm wins over .fr0-5)
        for (const p of src.list(new RegExp(`^art/${subdir}/[^/]+\\.fr0$`))) {
            const base = p.slice(`art/${subdir}/`.length, -4)
            tasks.push({ key: `art/${subdir}/${base}`, subdir, base, frx: true })
        }
    }
    for (const subdir of SUBDIRS) {
        for (const p of src.list(new RegExp(`^art/${subdir}/[^/]+\\.frm$`))) {
            const base = p.slice(`art/${subdir}/`.length, -4)
            tasks.push({ key: `art/${subdir}/${base}`, subdir, base, frx: false })
        }
    }
    const todo = opts.filter ? tasks.filter((t) => opts.filter!(t.key)) : tasks
    const ownPalettes = new Map<string, Uint8Array>()
    for (const p of src.list(/^art\/[^/]+\/[^/]+\.pal$/)) {
        ownPalettes.set(p.slice(4, -4), readPAL(await src.read(p)))
    }
    for (let i = 0; i < todo.length; i++) {
        const t = todo[i]
        opts.progress?.(i, todo.length, t.key)
        let result
        let pal = palette
        let opaque = false // exportImagesPar getFRMTasks: a picture with its own palette (CA252)
        try {
            if (t.frx) {
                const bufs: Uint8Array[] = []
                for (let n = 0; n <= 5; n++) {
                    const b = await src.tryRead(`art/${t.subdir}/${t.base}.fr${n}`)
                    if (b) {
                        bufs.push(b)
                    }
                }
                result = frxSheet(bufs) // exportImagesPar: the FR0-5 use color.pal
            } else {
                result = frmSheet(await src.read(`art/${t.subdir}/${t.base}.frm`))
                const own = ownPalettes.get(`${t.subdir}/${t.base}`)
                pal = own ?? palette
                opaque = own !== undefined
            }
        } catch (e) {
            // exportImagesPar would stop the pool; one broken picture should not end the import
            console.warn(`${t.key}: ${e}`)
            continue
        }
        imageMap[t.key] = result.info
        const png = await writeIndexedPNG(result.sheet.width, result.sheet.height, result.sheet.pixels, pal, opaque)
        bytesWritten += png.length
        await out.write(`${t.key}.png`, png)
        if (opts.keep?.(t.key)) {
            kept.set(t.key, { sheet: result.sheet, palette: pal })
        }
    }
    opts.progress?.(todo.length, todo.length, 'art/imageMap.json')
    await out.write('art/imageMap.json', json(imageMap))
    return { imageMap, kept, bytesWritten }
}
