// Browser import, stage export_fonts: the game's fonts → sprite atlas + symbol map for
// src/ui/fontCore.ts, and the AAF fonts as web fonts. A port of tools/exportFonts.py
// (export_aaf, export_fon, build_aaf_webfont, convert_all):
//
//   art/fonts/font<N>_aaf.png/.json  interface fonts (FONT 100+N), from font<N>.aaf
//   art/fonts/font<N>_fon.png/.json  text fonts, from font<N>.fon
//   art/fonts/font<N>_aaf.woff       the AAF font as a WOFF web font ([dh2] pixel_font, src/main.ts)
//
// The atlas layout, the JSON and the reasons for them (CE font_manager.cc
// interfaceFontLoad / interfaceFontDrawImpl, text_font.cc) are documented in the Python.
//
// The web font: exportFonts.py builds it with fontTools (FontBuilder, TTGlyphPen,
// buildCOLR / buildCPAL). aafWebFont writes the same font directly: a TrueType font of
// pixel squares (glyf / loca / cmap format 4 / hmtx / hhea / head / maxp / OS/2 v3 /
// name / post format 2) with a COLRv1 + CPAL colour layer per AAF intensity level, in a
// WOFF 1.0 wrapper. The values are those fontTools writes (its FontBuilder defaults and
// recalculated fields); the table bytes may be ordered or shared differently.

import { deflate, writeRGBAPNG } from './png.js'
import { json, Sink, SourceFS } from './vfs.js'

const AAF_INTENSITY_MAX = 7

interface GlyphCell {
    x: number
    y: number
    w: number
    h: number
}

export interface FontAtlas {
    width: number
    height: number
    rgba: Uint8Array
    info: Record<string, GlyphCell | Record<string, number>>
}

function gridSize(widths: number[], height: number): [number, number] {
    const rows = Math.ceil(widths.length / 16)
    let maxW = 1
    for (let r = 0; r < rows; r++) {
        maxW = Math.max(
            maxW,
            widths.slice(r * 16, (r + 1) * 16).reduce((s, w) => s + w, 0),
        )
    }
    return [maxW, rows * height]
}

interface AafFont {
    maxHeight: number
    letterSpacing: number
    wordSpacing: number
    lineSpacing: number
    glyphs: { w: number; h: number; offset: number }[]
    pixelBase: number
}

function parseAAF(data: Uint8Array): AafFont {
    if (String.fromCharCode(data[0], data[1], data[2], data[3]) !== 'AAFF') {
        throw new Error('not an AAF font')
    }
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength)
    const glyphs = []
    for (let i = 0; i < 256; i++) {
        glyphs.push({ w: v.getUint16(12 + i * 8), h: v.getUint16(14 + i * 8), offset: v.getUint32(16 + i * 8) })
    }
    return {
        maxHeight: v.getUint16(4),
        letterSpacing: v.getUint16(6),
        wordSpacing: v.getUint16(8),
        lineSpacing: v.getUint16(10),
        glyphs,
        pixelBase: 12 + 256 * 8,
    }
}

/** exportFonts.export_aaf */
export function exportAAF(data: Uint8Array): FontAtlas {
    const f = parseAAF(data)
    const [width, height] = gridSize(
        f.glyphs.map((g) => g.w),
        f.maxHeight,
    )
    const rgba = new Uint8Array(width * height * 4)
    const info: FontAtlas['info'] = {}
    let x = 0
    f.glyphs.forEach(({ w, h, offset }, code) => {
        if (code % 16 === 0) {
            x = 0
        }
        const y = Math.floor(code / 16) * f.maxHeight
        info[String(code)] = { x, y, w: code === 32 ? f.wordSpacing : w, h: f.maxHeight }
        const top = y + f.maxHeight - h // bottom-aligned, as CE draws it
        for (let py = 0; py < h; py++) {
            const row = f.pixelBase + offset + py * w
            for (let px = 0; px < w; px++) {
                const v = data[row + px]
                if (v > 0) {
                    // white with the intensity as alpha (fontCore tints with a CSS filter)
                    const a = Math.trunc((Math.min(v, AAF_INTENSITY_MAX) / AAF_INTENSITY_MAX) * 255)
                    rgba.fill(a, ((top + py) * width + x + px) * 4, ((top + py) * width + x + px + 1) * 4)
                }
            }
        }
        x += w
    })
    info.meta = {
        maxHeight: f.maxHeight,
        letterSpacing: f.letterSpacing,
        wordSpacing: f.wordSpacing,
        lineSpacing: f.lineSpacing,
    }
    return { width, height, rgba, info }
}

/** exportFonts.export_fon */
export function exportFON(data: Uint8Array): FontAtlas {
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength)
    const nChars = v.getInt32(0, true)
    const height = v.getInt32(4, true)
    const gapSize = v.getInt32(8, true)
    const entries: [number, number][] = []
    for (let i = 0; i < nChars; i++) {
        entries.push([v.getInt32(20 + i * 8, true), v.getInt32(24 + i * 8, true)])
    }
    const fontData = data.subarray(20 + nChars * 8)
    const [width, h] = gridSize(
        entries.map((e) => e[0]),
        height,
    )
    const rgba = new Uint8Array(width * h * 4)
    const info: FontAtlas['info'] = {}
    let x = 0
    entries.forEach(([w, offset], code) => {
        if (code % 16 === 0) {
            x = 0
        }
        const y = Math.floor(code / 16) * height
        info[String(code)] = { x, y, w, h: height }
        const bytesPerLine = (w + 7) >> 3
        for (let py = 0; py < height; py++) {
            for (let px = 0; px < w; px++) {
                const o = offset + py * bytesPerLine + (px >> 3)
                if (o < fontData.length && fontData[o] & (1 << (7 - (px % 8)))) {
                    rgba.fill(255, ((y + py) * width + x + px) * 4, ((y + py) * width + x + px + 1) * 4)
                }
            }
        }
        x += w
    })
    info.meta = { maxHeight: height, letterSpacing: gapSize, wordSpacing: 0, lineSpacing: 0 }
    return { width, height: h, rgba, info }
}

// ── Web font ─────────────────────────────────────────────────────────────────────────
// exportFonts.py "Web font" explains the metrics: 1 AAF pixel = UNIT font units,
// unitsPerEm = maxHeight pixels, advance = width + letterSpacing, baseline above the
// empty bottom rows of 'x', one COLRv1 layer per intensity level painted in the text
// colour with alpha level/7, the levels >= 4 as the plain outline.

const UNIT = 64
const FALLBACK_LEVEL = 4

/** The cp1252 code points of 0x80-0x9F (Python's codec: 0x81, 0x8D, 0x8F, 0x90, 0x9D undefined). */
const CP1252_HIGH = [
    0x20ac, -1, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, -1, 0x017d, -1,
    -1, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, -1, 0x017e,
    0x0178,
]

function cp1252(code: number): number {
    return code >= 0x80 && code < 0xa0 ? CP1252_HIGH[code - 0x80] : code
}

/** The OS/2 ulUnicodeRange blocks a cp1252 cmap can touch (fontTools OS2_UNICODE_RANGES). */
const UNICODE_RANGES: [number, number, number][] = [
    [0, 0x0000, 0x007f],
    [1, 0x0080, 0x00ff],
    [2, 0x0100, 0x017f],
    [3, 0x0180, 0x024f],
    [5, 0x02b0, 0x02ff],
    [31, 0x2000, 0x206f],
    [33, 0x20a0, 0x20cf],
    [35, 0x2100, 0x214f],
]

type Point = [number, number]
interface Outline {
    contours: Point[][]
    xMin: number
    yMin: number
    xMax: number
    yMax: number
}

class Bytes {
    private buf = new Uint8Array(256)
    private view = new DataView(this.buf.buffer)
    length = 0
    private grow(n: number): number {
        if (this.length + n > this.buf.length) {
            const b = new Uint8Array(Math.max(this.buf.length * 2, this.length + n))
            b.set(this.buf)
            this.buf = b
            this.view = new DataView(b.buffer)
        }
        const at = this.length
        this.length += n
        return at
    }
    u8(v: number): this {
        const at = this.grow(1)
        this.view.setUint8(at, v)
        return this
    }
    u16(v: number): this {
        const at = this.grow(2)
        this.view.setUint16(at, v & 0xffff)
        return this
    }
    i16(v: number): this {
        const at = this.grow(2)
        this.view.setInt16(at, v)
        return this
    }
    u24(v: number): this {
        const at = this.grow(3)
        this.view.setUint8(at, (v >>> 16) & 0xff)
        this.view.setUint16(at + 1, v & 0xffff)
        return this
    }
    u32(v: number): this {
        const at = this.grow(4)
        this.view.setUint32(at, v >>> 0)
        return this
    }
    bytes(b: Uint8Array): this {
        const at = this.grow(b.length)
        this.buf.set(b, at)
        return this
    }
    tag(t: string): this {
        for (let i = 0; i < 4; i++) {
            this.u8(t.charCodeAt(i))
        }
        return this
    }
    pad(n: number): this {
        while (this.length % n) {
            this.u8(0)
        }
        return this
    }
    setU32(at: number, v: number): void {
        this.view.setUint32(at, v >>> 0)
    }
    done(): Uint8Array {
        return this.buf.slice(0, this.length)
    }
}

/** exportFonts._draw_pixels: one square contour per run of kept pixels in a row. */
function pixelOutline(rows: Uint8Array[], maxHeight: number, ascent: number, keep: (v: number) => boolean): Outline {
    const contours: Point[][] = []
    const h = rows.length
    rows.forEach((row, r) => {
        const cellRow = maxHeight - h + r // bottom-aligned, as CE draws it
        const top = (ascent - cellRow) * UNIT
        const bottom = top - UNIT
        let start = -1
        for (let x = 0; x <= row.length; x++) {
            const k = x < row.length && keep(row[x])
            if (k && start < 0) {
                start = x
            } else if (!k && start >= 0) {
                contours.push([
                    [start * UNIT, bottom],
                    [start * UNIT, top],
                    [x * UNIT, top],
                    [x * UNIT, bottom],
                ])
                start = -1
            }
        }
    })
    let xMin = 0
    let yMin = 0
    let xMax = 0
    let yMax = 0
    if (contours.length) {
        const pts = contours.flat()
        xMin = Math.min(...pts.map((p) => p[0]))
        yMin = Math.min(...pts.map((p) => p[1]))
        xMax = Math.max(...pts.map((p) => p[0]))
        yMax = Math.max(...pts.map((p) => p[1]))
    }
    return { contours, xMin, yMin, xMax, yMax }
}

/** A simple glyf entry (no instructions, on-curve points only). */
function compileGlyph(g: Outline): Uint8Array {
    if (!g.contours.length) {
        return new Uint8Array(0)
    }
    const b = new Bytes().i16(g.contours.length).i16(g.xMin).i16(g.yMin).i16(g.xMax).i16(g.yMax)
    let end = -1
    for (const c of g.contours) {
        end += c.length
        b.u16(end)
    }
    b.u16(0) // instructionLength
    const flags: number[] = []
    const xs = new Bytes()
    const ys = new Bytes()
    let px = 0
    let py = 0
    for (const [x, y] of g.contours.flat()) {
        const dx = x - px
        const dy = y - py
        let f = 1 // ON_CURVE
        if (dx === 0) {
            f |= 0x10 // X same
        } else if (Math.abs(dx) <= 255) {
            f |= 0x02 | (dx > 0 ? 0x10 : 0)
            xs.u8(Math.abs(dx))
        } else {
            xs.i16(dx)
        }
        if (dy === 0) {
            f |= 0x20
        } else if (Math.abs(dy) <= 255) {
            f |= 0x04 | (dy > 0 ? 0x20 : 0)
            ys.u8(Math.abs(dy))
        } else {
            ys.i16(dy)
        }
        flags.push(f)
        px = x
        py = y
    }
    for (const f of flags) {
        b.u8(f)
    }
    return b.bytes(xs.done()).bytes(ys.done()).pad(2).done()
}

function cmapFormat4(map: [number, number][]): Uint8Array {
    const segs: { start: number; end: number; delta: number }[] = []
    for (const [code, gid] of map) {
        const last = segs[segs.length - 1]
        if (last && code === last.end + 1 && gid - code === last.delta) {
            last.end = code
        } else {
            segs.push({ start: code, end: code, delta: gid - code })
        }
    }
    segs.push({ start: 0xffff, end: 0xffff, delta: 1 })
    const n = segs.length
    const es = Math.floor(Math.log2(n))
    const searchRange = 2 * 2 ** es
    const b = new Bytes()
        .u16(4)
        .u16(16 + 8 * n)
        .u16(0)
        .u16(n * 2)
        .u16(searchRange)
        .u16(es)
        .u16(n * 2 - searchRange)
    segs.forEach((s) => b.u16(s.end))
    b.u16(0)
    segs.forEach((s) => b.u16(s.start))
    segs.forEach((s) => b.u16(s.delta & 0xffff))
    segs.forEach(() => b.u16(0))
    return b.done()
}

function nameTable(family: string, style: string): Uint8Array {
    const recs: [number, number, number, number, Uint8Array][] = []
    const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
    const utf16 = (s: string) => {
        const o = new Bytes()
        for (let i = 0; i < s.length; i++) {
            o.u16(s.charCodeAt(i))
        }
        return o.done()
    }
    // FontBuilder.setupNameTable: a Mac Roman and a Windows English record per name
    recs.push([1, 0, 0, 1, ascii(family)], [1, 0, 0, 2, ascii(style)])
    recs.push([3, 1, 0x409, 1, utf16(family)], [3, 1, 0x409, 2, utf16(style)])
    const b = new Bytes()
        .u16(0)
        .u16(recs.length)
        .u16(6 + 12 * recs.length)
    let off = 0
    for (const [p, e, l, id, s] of recs) {
        b.u16(p).u16(e).u16(l).u16(id).u16(s.length).u16(off)
        off += s.length
    }
    recs.forEach((r) => b.bytes(r[4]))
    return b.done()
}

function postTable(names: string[]): Uint8Array {
    const b = new Bytes().u32(0x00020000).u32(0).i16(0).i16(0).u32(0).u32(0).u32(0).u32(0).u32(0)
    b.u16(names.length)
    const extra: string[] = []
    for (const n of names) {
        if (n === '.notdef') {
            b.u16(0) // the standard Macintosh name 0
        } else {
            b.u16(258 + extra.length)
            extra.push(n)
        }
    }
    for (const n of extra) {
        b.u8(n.length)
        for (let i = 0; i < n.length; i++) {
            b.u8(n.charCodeAt(i))
        }
    }
    return b.done()
}

function tableChecksum(data: Uint8Array): number {
    let sum = 0
    for (let i = 0; i < data.length; i += 4) {
        sum =
            (sum +
                (((data[i] << 24) | ((data[i + 1] ?? 0) << 16) | ((data[i + 2] ?? 0) << 8) | (data[i + 3] ?? 0)) >>>
                    0)) >>>
            0
    }
    return sum
}

/** The sfnt (with head.checkSumAdjustment) wrapped as WOFF 1.0, zlib per table. */
async function woff(tables: Map<string, Uint8Array>): Promise<Uint8Array> {
    const tags = Array.from(tables.keys()).sort()
    const n = tags.length
    const es = Math.floor(Math.log2(n))
    // head.checkSumAdjustment: 0xB1B0AFBA minus the checksum of the whole sfnt
    const dir = new Bytes()
        .u32(0x00010000)
        .u16(n)
        .u16(16 * 2 ** es)
        .u16(es)
        .u16(n * 16 - 16 * 2 ** es)
    let offset = 12 + 16 * n
    for (const t of tags) {
        const d = tables.get(t)!
        dir.tag(t).u32(tableChecksum(d)).u32(offset).u32(d.length)
        offset += (d.length + 3) & ~3
    }
    let total = tableChecksum(dir.done())
    for (const t of tags) {
        total = (total + tableChecksum(tables.get(t)!)) >>> 0
    }
    const head = tables.get('head')!.slice()
    new DataView(head.buffer).setUint32(8, (0xb1b0afba - total) >>> 0)
    const totalSfntSize = offset
    const out = new Bytes()
    out.tag('wOFF').u32(0x00010000).u32(0).u16(n).u16(0).u32(totalSfntSize).u16(1).u16(0)
    out.u32(0).u32(0).u32(0).u32(0).u32(0)
    const dirAt = out.length
    for (let i = 0; i < n; i++) {
        out.u32(0).u32(0).u32(0).u32(0).u32(0)
    }
    for (let i = 0; i < n; i++) {
        const t = tags[i]
        const orig = t === 'head' ? head : tables.get(t)!
        const z = await deflate(orig)
        const stored = z.length < orig.length ? z : orig
        const at = out.length
        out.bytes(stored).pad(4)
        const e = dirAt + i * 20
        out.setU32(e, (t.charCodeAt(0) << 24) | (t.charCodeAt(1) << 16) | (t.charCodeAt(2) << 8) | t.charCodeAt(3))
        out.setU32(e + 4, at)
        out.setU32(e + 8, stored.length)
        out.setU32(e + 12, orig.length)
        out.setU32(e + 16, tableChecksum(tables.get(t)!))
    }
    out.setU32(8, out.length)
    return out.done()
}

/** exportFonts.build_aaf_webfont: the AAF font as a WOFF (TrueType outlines + COLRv1 layers). */
export async function aafWebFont(data: Uint8Array, family: string): Promise<Uint8Array> {
    const f = parseAAF(data)
    const rowsOf = (code: number): Uint8Array[] => {
        const { w, h, offset } = f.glyphs[code]
        const rows = []
        for (let r = 0; r < h; r++) {
            const at = f.pixelBase + offset + r * w
            rows.push(data.subarray(at, at + w))
        }
        return rows
    }
    let descent = 0
    for (const row of rowsOf(0x78).reverse()) {
        if (row.some((v) => v)) {
            break
        }
        descent++
    }
    const ascent = f.maxHeight - descent

    const names = ['.notdef']
    const outlines: Outline[] = [{ contours: [], xMin: 0, yMin: 0, xMax: 0, yMax: 0 }]
    const advances = [f.wordSpacing * UNIT]
    const cmap = new Map<number, number>()
    const colorGlyphs: { gid: number; layers: { gid: number; level: number }[] }[] = []
    for (let code = 32; code < 256; code++) {
        const ch = cp1252(code)
        if (ch < 0) {
            continue
        }
        const rows = rowsOf(code)
        const name = `g${String(code).padStart(3, '0')}`
        const gid = names.length
        names.push(name)
        if (!cmap.has(ch)) {
            cmap.set(ch, gid)
        }
        if (code === 0xa0 && !cmap.has(0x20)) {
            cmap.set(0x20, gid)
        }
        const advance = ((code === 32 ? f.wordSpacing : f.glyphs[code].w) + f.letterSpacing) * UNIT
        outlines.push(pixelOutline(rows, f.maxHeight, ascent, (v) => v >= FALLBACK_LEVEL))
        advances.push(advance)
        const layers = []
        for (let level = 1; level <= AAF_INTENSITY_MAX; level++) {
            if (!rows.some((row) => row.includes(level))) {
                continue
            }
            layers.push({ gid: names.length, level })
            names.push(`${name}.l${level}`)
            outlines.push(pixelOutline(rows, f.maxHeight, ascent, (v) => v === level))
            advances.push(advance)
        }
        if (layers.length) {
            colorGlyphs.push({ gid, layers })
        }
    }
    const numGlyphs = names.length
    const lsb = outlines.map((o) => (o.contours.length ? o.xMin : 0))
    // hmtx: the trailing glyphs that share the last advance keep only their lsb (fontTools hmtx compile)
    let numberOfHMetrics = numGlyphs
    while (numberOfHMetrics > 1 && advances[numberOfHMetrics - 2] === advances[numGlyphs - 1]) {
        numberOfHMetrics--
    }

    // glyf / loca
    const glyf = new Bytes()
    const offsets = [0]
    for (const o of outlines) {
        glyf.bytes(compileGlyph(o))
        offsets.push(glyf.length)
    }
    const shortLoca = glyf.length < 0x20000
    const loca = new Bytes()
    offsets.forEach((o) => (shortLoca ? loca.u16(o / 2) : loca.u32(o)))

    // the recalculated bounds and metrics (fontTools head / hhea / maxp recalc)
    const inked = outlines.map((o, i) => ({ o, i })).filter(({ o }) => o.contours.length)
    const bbox = inked.length
        ? [
              Math.min(...inked.map(({ o }) => o.xMin)),
              Math.min(...inked.map(({ o }) => o.yMin)),
              Math.max(...inked.map(({ o }) => o.xMax)),
              Math.max(...inked.map(({ o }) => o.yMax)),
          ]
        : [0, 0, 0, 0]
    const unitsPerEm = f.maxHeight * UNIT
    const now = Math.floor(Date.now() / 1000) + 2082844800 // seconds since 1904
    const head = new Bytes()
        .u32(0x00010000)
        .u32(0x00010000)
        .u32(0) // checkSumAdjustment, set by woff()
        .u32(0x5f0f3cf5)
        .u16(0x0003)
        .u16(unitsPerEm)
    for (let k = 0; k < 2; k++) {
        head.u32(Math.floor(now / 2 ** 32)).u32(now % 2 ** 32) // created, modified
    }
    head.i16(bbox[0]).i16(bbox[1]).i16(bbox[2]).i16(bbox[3])
    head.u16(0)
        .u16(3)
        .i16(2)
        .i16(shortLoca ? 0 : 1)
        .i16(0)

    const hhea = new Bytes()
        .u32(0x00010000)
        .i16(ascent * UNIT)
        .i16(-descent * UNIT)
        .i16(f.lineSpacing * UNIT)
        .u16(Math.max(...advances))
        .i16(inked.length ? Math.min(...inked.map(({ i }) => lsb[i])) : 0)
        .i16(inked.length ? Math.min(...inked.map(({ o, i }) => advances[i] - lsb[i] - (o.xMax - o.xMin))) : 0)
        .i16(inked.length ? Math.max(...inked.map(({ o, i }) => lsb[i] + (o.xMax - o.xMin))) : 0)
        .i16(1)
        .i16(0)
        .i16(0)
        .i16(0)
        .i16(0)
        .i16(0)
        .i16(0)
        .i16(0)
        .u16(numberOfHMetrics)
    const hmtx = new Bytes()
    advances.forEach((a, i) => (i < numberOfHMetrics ? hmtx.u16(a).i16(lsb[i]) : hmtx.i16(lsb[i])))

    const maxp = new Bytes()
        .u32(0x00010000)
        .u16(numGlyphs)
        .u16(Math.max(0, ...outlines.map((o) => o.contours.reduce((n, c) => n + c.length, 0))))
        .u16(Math.max(0, ...outlines.map((o) => o.contours.length)))
        .u16(0)
        .u16(0)
        .u16(2) // maxZones; then maxTwilightPoints … maxComponentDepth
    for (let k = 0; k < 8; k++) {
        maxp.u16(0)
    }

    const cmapEntries = Array.from(cmap.entries()).sort((a, b) => a[0] - b[0])
    const sub = cmapFormat4(cmapEntries)
    const cmapT = new Bytes().u16(0).u16(2).u16(0).u16(3).u32(20).u16(3).u16(1).u32(20).bytes(sub)

    const widths = advances.filter((a) => a > 0)
    const xAvg = widths.length ? Math.floor(widths.reduce((s, a) => s + a, 0) / widths.length + 0.5) : 0
    const ranges = [0, 0, 0, 0]
    for (const [bit, lo, hi] of UNICODE_RANGES) {
        if (cmapEntries.some(([c]) => c >= lo && c <= hi)) {
            ranges[bit >> 5] |= 1 << (bit & 31)
        }
    }
    const os2 = new Bytes().u16(3).i16(xAvg).u16(400).u16(5).u16(0x0004)
    for (let k = 0; k < 11; k++) {
        os2.i16(0) // subscript / superscript / strikeout, sFamilyClass
    }
    for (let k = 0; k < 10; k++) {
        os2.u8(0) // panose
    }
    ranges.forEach((r) => os2.u32(r))
    os2.tag('????').u16(0x80) // fsSelection USE_TYPO_METRICS
    os2.u16(Math.min(0xffff, cmapEntries[0][0])).u16(Math.min(0xffff, cmapEntries[cmapEntries.length - 1][0]))
    os2.i16(ascent * UNIT)
        .i16(-descent * UNIT)
        .i16(f.lineSpacing * UNIT)
        .u16(ascent * UNIT)
        .u16(descent * UNIT)
    os2.u32(0).u32(0).i16(0).i16(0).u16(0).u16(32).u16(0)

    // COLRv1: a PaintGlyph(PaintSolid(foreground, level/7)) per level; a glyph with one
    // level paints it directly, more go through PaintColrLayers (buildCOLR does the same)
    const solid = (b: Bytes, level: number) =>
        b
            .u8(2)
            .u16(0xffff)
            .i16(Math.floor((level / AAF_INTENSITY_MAX) * 16384 + 0.5))
    const paintGlyph = (b: Bytes, gid: number, level: number) => solid(b.u8(10).u24(6).u16(gid), level)
    const layerList: { gid: number; level: number }[] = []
    const baseList = new Bytes().u32(colorGlyphs.length)
    const basePaints = new Bytes()
    const baseHeader = 4 + 6 * colorGlyphs.length
    for (const c of colorGlyphs) {
        baseList.u16(c.gid).u32(baseHeader + basePaints.length)
        if (c.layers.length === 1) {
            paintGlyph(basePaints, c.layers[0].gid, c.layers[0].level)
        } else {
            basePaints.u8(1).u8(c.layers.length).u32(layerList.length)
            layerList.push(...c.layers)
        }
    }
    baseList.bytes(basePaints.done())
    const layers = new Bytes().u32(layerList.length)
    layerList.forEach((l, i) => layers.u32(4 + 4 * layerList.length + 11 * i))
    layerList.forEach((l) => paintGlyph(layers, l.gid, l.level))
    const colr = new Bytes().u16(1).u16(0).u32(0).u32(0).u16(0)
    colr.u32(34)
        .u32(layerList.length ? 34 + baseList.length : 0)
        .u32(0)
        .u32(0)
        .u32(0)
    colr.bytes(baseList.done()).bytes(layers.done())
    const cpal = new Bytes().u16(0).u16(1).u16(1).u16(1).u32(14).u16(0).u8(255).u8(255).u8(255).u8(255)

    return woff(
        new Map([
            ['COLR', colr.done()],
            ['CPAL', cpal.done()],
            ['OS/2', os2.done()],
            ['cmap', cmapT.done()],
            ['glyf', glyf.done()],
            ['head', head.done()],
            ['hhea', hhea.done()],
            ['hmtx', hmtx.done()],
            ['loca', loca.done()],
            ['maxp', maxp.done()],
            ['name', nameTable(family, 'Regular')],
            ['post', postTable(names)],
        ]),
    )
}

export interface FontOptions {
    /** write font<N>_aaf.woff too (default true) */
    webFonts?: boolean
}

/** exportFonts.convert_all: font0-9 .aaf / .fon from the game's data root; returns the count. */
export async function exportFonts(src: SourceFS, out: Sink, opts: FontOptions = {}): Promise<number> {
    let count = 0
    for (let i = 0; i < 10; i++) {
        for (const ext of ['aaf', 'fon'] as const) {
            const data = await src.tryRead(`font${i}.${ext}`)
            if (!data) {
                continue
            }
            const atlas = ext === 'aaf' ? exportAAF(data) : exportFON(data)
            const base = `art/fonts/font${i}_${ext}`
            await out.write(`${base}.png`, await writeRGBAPNG(atlas.width, atlas.height, atlas.rgba))
            await out.write(`${base}.json`, json(atlas.info))
            count++
            if (ext === 'aaf' && opts.webFonts !== false) {
                await out.write(`${base}.woff`, await aafWebFont(data, `Fallout Font ${i}`))
            }
        }
    }
    return count
}
