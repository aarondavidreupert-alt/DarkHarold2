// Browser import, end of stage export_images: the three "intensity mask" FRMs whose pixel
// bytes are blend weights, not palette colours (egg.frm, hilight1.frm, hilight2.frm; see
// wiki/rendering.md "Egg Transparency Effect" and "Dialogue Talking-Head Screen
// Highlights"), written again as RGBA pictures with the weight in the alpha channel. A port
// of tools/export_mask_frms.py (exportFRMAsMask, FILES; the encodings and their reasons are
// documented there). Run it after exportImages: it replaces that stage's palette versions.

import { readFRM } from './frm.js'
import { writeRGBAPNG } from './png.js'
import { Sink, SourceFS } from './vfs.js'

type MaskMode = 'egg' | 'lighten' | 'darken'

/** export_mask_frms.HIGHLIGHT_STRENGTH */
const HIGHLIGHT_STRENGTH = 1.0
/** export_mask_frms.HILIGHT2_COLOR */
const HILIGHT2_COLOR = [255, 140, 30]

export const MASK_FILES: [string, string, MaskMode][] = [
    ['art/intrface/egg.frm', 'art/intrface/egg.png', 'egg'],
    ['art/intrface/hilight1.frm', 'art/intrface/hilight1.png', 'lighten'],
    ['art/intrface/hilight2.frm', 'art/intrface/hilight2.png', 'darken'],
]

const f32 = Math.fround

/** One raw pixel byte → RGBA (export_mask_frms float32 / uint8 arithmetic). */
function maskPixel(v: number, mode: MaskMode): [number, number, number, number] {
    if (mode === 'egg') {
        // clip(v * (255 / 128), 0, 255) → uint8, then 255 - alpha where alpha > 0
        const alpha = Math.trunc(Math.min(255, f32(v * f32(255 / 128))))
        return [255, 255, 255, alpha > 0 ? 255 - alpha : 0]
    }
    const alpha = v > 0 ? Math.trunc(Math.min(255, Math.max(0, f32((255 - v) * HIGHLIGHT_STRENGTH)))) : 0
    return mode === 'lighten'
        ? [255, 255, 255, alpha]
        : [HILIGHT2_COLOR[0], HILIGHT2_COLOR[1], HILIGHT2_COLOR[2], alpha]
}

/** export_mask_frms.exportFRMAsMask: every frame side by side, maxW apart. */
export async function maskPNG(
    frmBytes: Uint8Array,
    mode: MaskMode,
): Promise<{ png: Uint8Array; w: number; h: number }> {
    const frm = readFRM(frmBytes)
    let maxW = 0
    let maxH = 0
    for (const d of frm.frameOffsets) {
        for (const fo of d) {
            maxW = Math.max(maxW, fo.w)
            maxH = Math.max(maxH, fo.h)
        }
    }
    const totalW = maxW * frm.totalFrames
    const img = new Uint8Array(totalW * maxH * 4) // (0, 0, 0, 0)
    let currentX = 0
    for (let nDir = 0; nDir < frm.numDirections; nDir++) {
        frm.framePixels[nDir].forEach((frame, frameNum) => {
            const { w, h } = frm.frameOffsets[nDir][frameNum]
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    const o = (y * totalW + currentX + x) * 4
                    img.set(maskPixel(frame[y * w + x], mode), o)
                }
            }
            currentX += maxW
        })
    }
    return { png: await writeRGBAPNG(totalW, maxH, img), w: maxW, h: maxH }
}

/** export_mask_frms.main: the masks whose FRM the install has; returns the paths written. */
export async function exportMaskFrms(src: SourceFS, out: Sink): Promise<string[]> {
    const written: string[] = []
    for (const [frmPath, outPath, mode] of MASK_FILES) {
        const bytes = await src.tryRead(frmPath)
        if (!bytes) {
            continue // export_mask_frms: "SKIP (not found)"
        }
        await out.write(outPath, (await maskPNG(bytes, mode)).png)
        written.push(outPath)
    }
    return written
}
