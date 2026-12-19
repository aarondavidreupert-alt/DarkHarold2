// Browser import, stage make_cutouts: pieces of the interface art DH2 needs as images of
// their own (art/intrface/cutout/<name>.png). A port of tools/makeCutouts.py make_all; the
// CUTOUTS table is the same (keep the two in step). A "round" piece keeps only the circle
// inscribed in its rectangle, as Pillow's ImageDraw.ellipse fills it.

import { writeRGBAPNG } from './png.js'
import { Sink, SourceFS } from './vfs.js'
import { KeptSheets, sheetOf, sheetRGBA } from './worldmap.js'

interface Cutout {
    /** the source picture under art/intrface/, without .png */
    source: string
    rect: [number, number, number, number] // x, y, width, height
    round?: boolean
}

/** makeCutouts.CUTOUTS (what each piece is and who uses it: see the Python table) */
export const CUTOUTS: Record<string, Cutout> = {
    lsgplate: { source: 'lsgame', rect: [379, 345, 99, 24] },
    pipsocket: { source: 'pip', rect: [52, 365, 18, 19], round: true },
}

/**
 * The filled ellipse Pillow draws for ImageDraw.ellipse((0, 0, w - 1, h - 1), fill=…)
 * (libImaging/Draw.c ellipseNew with fill: a quarter-ellipse walk on a half-pixel grid,
 * mirrored into horizontal spans). 1 = inside. Checked against Pillow 11 for every size
 * from 1x1 to 40x40.
 */
export function ellipseMask(w: number, h: number): Uint8Array {
    const mask = new Uint8Array(w * h)
    const a = w - 1
    const b = h - 1
    if (a < 0 || b < 0 || (a === 0 && b === 0)) {
        return mask // Pillow draws nothing for a 1x1 box
    }
    // the quarter walk: from (a, b % 2) to (a % 2, b) in steps of 2, each step the
    // candidate closest to the curve a²y² + b²x² = a²b² (the first one on a tie)
    const a2 = a * a
    const b2 = b * b
    const delta = (x: number, y: number) => Math.abs(a2 * y * y + b2 * x * x - a2 * b2)
    const rowX = new Map<number, number>() // grid y → the x the walk first reaches it at
    let cx = a
    let cy = b % 2
    for (;;) {
        if (!rowX.has(cy)) {
            rowX.set(cy, cx)
        }
        if (cx === a % 2 && cy === b) {
            break
        }
        const cand: [number, number][] = [[cx, cy + 2]]
        if (cx > 1) {
            cand.push([cx - 2, cy + 2], [cx - 2, cy])
        }
        let best: [number, number] | null = null
        let bestD = 0
        for (const c of cand) {
            if (c[1] > b) {
                continue
            }
            const d = delta(c[0], c[1])
            if (best === null || d < bestD) {
                best = c
                bestD = d
            }
        }
        if (!best) {
            break
        }
        ;[cx, cy] = best
    }
    for (const [Y, X] of rowX) {
        for (const yy of [Y, -Y]) {
            const py = Math.trunc((yy + b) / 2)
            const x0 = Math.trunc((a - X) / 2)
            const x1 = Math.trunc((a + X) / 2)
            mask.fill(1, py * w + x0, py * w + x1 + 1)
        }
    }
    return mask
}

/** makeCutouts.make_all: writes every cutout, returns the number written. */
export async function makeCutouts(src: SourceFS, out: Sink, kept?: KeptSheets): Promise<number> {
    let written = 0
    for (const [name, c] of Object.entries(CUTOUTS)) {
        const { sheet, palette } = await sheetOf(src, kept, `art/intrface/${c.source}`)
        const [x, y, w, h] = c.rect
        if (x + w > sheet.width || y + h > sheet.height) {
            throw new Error(
                `${name}: (${x}, ${y}, ${w}, ${h}) is outside ${c.source}.png (${sheet.width}x${sheet.height})`,
            )
        }
        const rgba = sheetRGBA(sheet, palette)
        const piece = new Uint8Array(w * h * 4)
        for (let r = 0; r < h; r++) {
            piece.set(rgba.subarray(((y + r) * sheet.width + x) * 4, ((y + r) * sheet.width + x + w) * 4), r * w * 4)
        }
        if (c.round) {
            // putalpha(composite(A, mask, mask)): the piece's alpha inside, 0 outside
            const mask = ellipseMask(w, h)
            for (let i = 0; i < w * h; i++) {
                if (!mask[i]) {
                    piece[i * 4 + 3] = 0
                }
            }
        }
        await out.write(`art/intrface/cutout/${name}.png`, await writeRGBAPNG(w, h, piece))
        written++
    }
    return written
}
