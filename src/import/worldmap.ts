// Browser import, stage stitch_worldmap: the 20 world map tiles (art/intrface/wrldmp00-19,
// from the install's WRLDMP*.FRM) stitched into art/worldmap.png, 1400x1500. A port of
// tools/stitchWorldmap.py stitch; CE worldmap.cc draws the same tiles, 4 across and 5 down,
// each 350x300.
//
// The tiles come from the palette-index sheets export_images kept in memory
// (exportImages keep → kept), or are read again from the FRM when the caller has none.

import { frmSheet, readPAL, Sheet } from './frm.js'
import { writeRGBAPNG } from './png.js'
import { Sink, SourceFS } from './vfs.js'

export type KeptSheets = Map<string, { sheet: Sheet; palette: Uint8Array }>

export const TILES_ACROSS = 4
export const TILES_DOWN = 5
export const TILE_W = 350
export const TILE_H = 300

/** The worldmap / cutout sources exportImages should keep (its `keep` option). */
export function keepForLaterStages(key: string): boolean {
    return /^art\/intrface\/(wrldmp\d\d|lsgame|pip)$/.test(key)
}

/**
 * The palette-index sheet of one picture ("art/intrface/pip"): the kept one, or the FRM
 * converted again (exportImagesPar: the picture's own .pal when it has one, else color.pal).
 */
export async function sheetOf(
    src: SourceFS,
    kept: KeptSheets | undefined,
    key: string,
): Promise<{ sheet: Sheet; palette: Uint8Array }> {
    const k = kept?.get(key)
    if (k) {
        return k
    }
    const own = await src.tryRead(`${key}.pal`)
    const palette = readPAL(own ?? (await src.read('color.pal')))
    return { sheet: frmSheet(await src.read(`${key}.frm`)).sheet, palette }
}

/**
 * Pillow's convert("RGBA") of the palette PNG export_images writes (transparency=0):
 * index 0 keeps its palette colour with alpha 0, every other index is opaque.
 */
export function sheetRGBA(sheet: Sheet, palette: Uint8Array): Uint8Array {
    const n = sheet.width * sheet.height
    const rgba = new Uint8Array(n * 4)
    for (let i = 0; i < n; i++) {
        const c = sheet.pixels[i]
        rgba[i * 4] = palette[c * 3]
        rgba[i * 4 + 1] = palette[c * 3 + 1]
        rgba[i * 4 + 2] = palette[c * 3 + 2]
        rgba[i * 4 + 3] = c === 0 ? 0 : 255
    }
    return rgba
}

/** stitchWorldmap.stitch: writes art/worldmap.png, returns its size in bytes. */
export async function stitchWorldmap(src: SourceFS, out: Sink, kept?: KeptSheets): Promise<number> {
    const W = TILE_W * TILES_ACROSS
    const H = TILE_H * TILES_DOWN
    const img = new Uint8Array(W * H * 4) // Image.new("RGBA"): (0, 0, 0, 0)
    for (let i = 0; i < TILES_ACROSS * TILES_DOWN; i++) {
        const key = `art/intrface/wrldmp${String(i).padStart(2, '0')}`
        const { sheet, palette } = await sheetOf(src, kept, key)
        const rgba = sheetRGBA(sheet, palette)
        const x0 = (i % TILES_ACROSS) * TILE_W
        const y0 = Math.floor(i / TILES_ACROSS) * TILE_H
        // Image.paste: the whole tile, clipped to the canvas
        const w = Math.min(sheet.width, W - x0)
        for (let y = 0; y < sheet.height && y0 + y < H; y++) {
            img.set(rgba.subarray(y * sheet.width * 4, (y * sheet.width + w) * 4), ((y0 + y) * W + x0) * 4)
        }
    }
    const png = await writeRGBAPNG(W, H, img)
    await out.write('art/worldmap.png', png)
    return png.length
}
