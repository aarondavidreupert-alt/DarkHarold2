// npm run importcheck — the browser import (src/import/, compiled to js/import/) against the Python
// pipeline (tools/setup.py) on the same Fallout 2 install: runs every TypeScript stage in Node, in
// memory, and compares each file it writes with the file setup.py wrote. Its job is to catch the two
// implementations drifting apart (wiki/browser_import_plan.md → "importcheck").
//
//   node tools/importcheck.mjs [<install> [<reference>]] [--stages a,b] [--sample N] [--no-audio]
//                              [--maps a,b] [--show N]
//
//   <install>    the folder with master.dat, critter.dat, patch000.dat (default: the Steam install,
//                or DH2_MASTER_DAT's folder, tools/dat2.mjs masterDatPath)
//   <reference>  where tools/setup.py wrote art/, proto/, maps/, lut/, data/, audio/ (default: the
//                repo root)
//   --stages     only these stages (importer.ts REQUIRED_STAGES + export_audio; stitch_worldmap and
//                make_cutouts need export_images in the same run)
//   --sample N   compare only ~N of the export_images sheets (art/imageMap.json is always compared)
//   --no-audio   leave out export_audio (by default it runs when the reference has audio/)
//   --maps       only these maps in export_maps (extras are then not counted)
//   --show N     diffs listed per stage (default 5)
//
// The install is mounted as setup.py extract_dats lays it out: master.dat, critter.dat, then
// patch000..099.dat on top, plus the music (copy_music: fallout2.cfg [sound] music_path1/2,
// sound/music, data/sound/music). The install's loose data/ folder is not read: setup.py does not.
//
// How files compare: JSON parsed and compared deeply (maps/*.images.json as a set), PNG decoded
// (pixels as RGBA, plus the PLTE / tRNS of two palette pictures), everything else (WAV, WOFF, the
// raw copies) byte for byte. Per stage: equal / differs / missing (the TS stage wrote it, the
// reference lacks it) / extra (the reference has it in the stage's output, the TS stage did not
// write it).
//
// Exit code: 0 all equal, 1 any difference, 2 no install or no pipeline output (skipped by
// npm run checks, like the other checks without game data). Local only, like parity: never in CI.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { masterDatPath } from './dat2.mjs'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

// ---------------------------------------------------------------- arguments

const listFlag = (v) =>
    v
        ? v
              .split(',')
              .map((s) => s.trim().toLowerCase())
              .filter(Boolean)
        : null
// set by setup() from the command line; the defaults are what the exported compare helpers see
let install = null
let reference = root
let sample = 0
let show = 5
let onlyMaps = null
let stages = []
let REQUIRED_STAGES, OPTIONAL_STAGES, isRawCopy, mountSources, runImport

async function setup() {
    // npm on Windows runs a `tsc -p . && node …` script through cmd and leaves cmd's escapes in an
    // argument with spaces or parentheses ("^C:\\Program^ Files^ ^(x86^)\\…"): take them out
    const argv = process.argv.slice(2).map((a) => (process.platform === 'win32' ? a.replace(/\^(.?)/g, '$1') : a))
    const positional = []
    const flags = {}
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i]
        if (a === '--no-audio') {
            flags.noAudio = true
        } else if (a.startsWith('--')) {
            flags[a.slice(2)] = argv[++i]
        } else {
            positional.push(a)
        }
    }
    const defaultMaster = masterDatPath()
    install = positional[0] ?? process.env.DH2_INSTALL ?? (defaultMaster ? path.dirname(defaultMaster) : null)
    reference = path.resolve(positional[1] ?? process.env.DH2_REFERENCE ?? root)
    sample = flags.sample ? Number(flags.sample) : 0
    show = flags.show ? Number(flags.show) : 5
    onlyMaps = listFlag(flags.maps)

    if (!install || !fs.existsSync(path.join(install, 'master.dat'))) {
        console.log(`importcheck: no master.dat${install ? ` in ${install}` : ''} — pass the Fallout 2 install folder`)
        process.exit(2)
    }
    for (const dir of ['art', 'proto', 'maps', 'lut', 'data']) {
        if (!fs.existsSync(path.join(reference, dir))) {
            console.log(`importcheck: no ${dir}/ in ${reference} — run tools/setup.py there first (or pass its folder)`)
            process.exit(2)
        }
    }

    ;({ REQUIRED_STAGES, OPTIONAL_STAGES, isRawCopy, mountSources, runImport } = await import(
        pathToFileURL(path.join(root, 'js/import/importer.js')).href
    ))

    const known = [...REQUIRED_STAGES, ...OPTIONAL_STAGES]
    const picked = listFlag(flags.stages)
    if (picked) {
        for (const s of picked) {
            if (!known.includes(s)) {
                console.error(`importcheck: unknown stage ${s} (${known.join(', ')})`)
                process.exit(1)
            }
        }
        // in pipeline order, as runImport expects (stitch_worldmap / make_cutouts after export_images)
        stages = known.filter((s) => picked.includes(s))
    } else {
        stages = [...REQUIRED_STAGES]
        if (!flags.noAudio && fs.existsSync(path.join(reference, 'audio'))) {
            stages.push(...OPTIONAL_STAGES)
        }
    }
}

// ---------------------------------------------------------------- the install, as setup.py reads it

async function blob(file) {
    return fs.openAsBlob(file)
}

/** A file in `dir` by its lower-case name (the install's names are mixed case). */
function findCI(dir, name) {
    try {
        const hit = fs.readdirSync(dir).find((n) => n.toLowerCase() === name)
        return hit ? path.join(dir, hit) : null
    } catch {
        return null
    }
}

/** setup.py install_music_dirs */
function musicDirs() {
    const paths = []
    const cfg = findCI(install, 'fallout2.cfg')
    if (cfg) {
        let section = null
        for (let line of fs.readFileSync(cfg, 'latin1').split(/\r?\n/)) {
            line = line.trim()
            if (line.startsWith('[') && line.endsWith(']')) {
                section = line.slice(1, -1).toLowerCase()
            } else if (section === 'sound' && line.includes('=')) {
                const [key, ...rest] = line.split('=')
                const value = rest.join('=').trim()
                if (['music_path1', 'music_path2'].includes(key.trim().toLowerCase()) && value) {
                    paths.push(value)
                }
            }
        }
    }
    paths.push('sound/music', 'data/sound/music')
    const found = []
    for (const p of paths) {
        const rel = p.replace(/\\/g, '/').replace(/\/+$/, '')
        const full = path.resolve(path.isAbsolute(rel) ? rel : path.join(install, rel))
        if (
            fs.existsSync(full) &&
            fs.statSync(full).isDirectory() &&
            !found.some((f) => f.toLowerCase() === full.toLowerCase())
        ) {
            found.push(full)
        }
    }
    return found
}

async function mountInstall() {
    const archives = []
    for (const name of [
        'master.dat',
        'critter.dat',
        ...Array.from({ length: 100 }, (_, i) => `patch${String(i).padStart(3, '0')}.dat`),
    ]) {
        const file = findCI(install, name)
        if (file) {
            archives.push({ name, blob: await blob(file) })
        }
    }
    const loose = []
    const seen = new Set()
    for (const dir of musicDirs()) {
        for (const n of fs.readdirSync(dir)) {
            const lower = n.toLowerCase()
            if (lower.endsWith('.acm') && !seen.has(lower)) {
                seen.add(lower)
                loose.push({ name: `sound/music/${lower}`, blob: await blob(path.join(dir, n)) })
            }
        }
    }
    return { src: await mountSources(archives, loose), archives: archives.map((a) => a.name), music: loose.length }
}

// ---------------------------------------------------------------- PNG

/** Decodes a PNG (no npm dependency): { width, height, rgba, palette?, trns? }. Non-interlaced,
 *  bit depths 1–16, every colour type: what Pillow and src/import/png.ts write. */
export function decodePNG(buf) {
    const sig = [137, 80, 78, 71, 13, 10, 26, 10]
    for (let i = 0; i < 8; i++) {
        if (buf[i] !== sig[i]) {
            throw new Error('not a PNG')
        }
    }
    let off = 8
    let ihdr = null
    let palette = null
    let trns = null
    const idat = []
    while (off < buf.length) {
        const len = buf.readUInt32BE(off)
        const type = buf.toString('latin1', off + 4, off + 8)
        const data = buf.subarray(off + 8, off + 8 + len)
        off += 12 + len
        if (type === 'IHDR') {
            ihdr = {
                width: data.readUInt32BE(0),
                height: data.readUInt32BE(4),
                depth: data[8],
                color: data[9],
                interlace: data[12],
            }
        } else if (type === 'PLTE') {
            palette = Buffer.from(data)
        } else if (type === 'tRNS') {
            trns = Buffer.from(data)
        } else if (type === 'IDAT') {
            idat.push(data)
        } else if (type === 'IEND') {
            break
        }
    }
    if (!ihdr) {
        throw new Error('no IHDR')
    }
    const { width, height, depth, color, interlace } = ihdr
    if (interlace) {
        throw new Error('interlaced PNG')
    }
    const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color]
    const bitsPP = channels * depth
    const bpp = Math.max(1, bitsPP >> 3) // filter byte distance
    const stride = Math.ceil((width * bitsPP) / 8)
    const raw = zlib.inflateSync(Buffer.concat(idat))
    const lines = Buffer.alloc(stride * height)
    let prev = Buffer.alloc(stride)
    for (let y = 0; y < height; y++) {
        const ft = raw[y * (stride + 1)]
        const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
        const cur = lines.subarray(y * stride, (y + 1) * stride)
        for (let x = 0; x < stride; x++) {
            const a = x >= bpp ? cur[x - bpp] : 0
            const b = prev[x]
            const c = x >= bpp ? prev[x - bpp] : 0
            let v = src[x]
            if (ft === 1) {
                v += a
            } else if (ft === 2) {
                v += b
            } else if (ft === 3) {
                v += (a + b) >> 1
            } else if (ft === 4) {
                const p = a + b - c
                const pa = Math.abs(p - a)
                const pb = Math.abs(p - b)
                const pc = Math.abs(p - c)
                v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
            }
            cur[x] = v & 0xff
        }
        prev = cur
    }
    // one sample of pixel x, channel ch on line y
    const sampleAt = (y, x, ch) => {
        if (depth === 8) {
            return lines[y * stride + x * channels + ch]
        }
        if (depth === 16) {
            return lines[y * stride + (x * channels + ch) * 2] // high byte
        }
        const bit = (x * channels + ch) * depth
        const byte = lines[y * stride + (bit >> 3)]
        return (byte >> (8 - depth - (bit & 7))) & ((1 << depth) - 1)
    }
    const scale = depth < 8 ? 255 / ((1 << depth) - 1) : 1
    const rgba = Buffer.alloc(width * height * 4)
    const indices = color === 3 ? Buffer.alloc(width * height) : null
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const o = (y * width + x) * 4
            if (color === 3) {
                const i = sampleAt(y, x, 0)
                indices[y * width + x] = i
                rgba[o] = palette[i * 3]
                rgba[o + 1] = palette[i * 3 + 1]
                rgba[o + 2] = palette[i * 3 + 2]
                rgba[o + 3] = trns && i < trns.length ? trns[i] : 255
            } else if (color === 0 || color === 4) {
                const g = Math.round(sampleAt(y, x, 0) * scale)
                rgba[o] = rgba[o + 1] = rgba[o + 2] = g
                rgba[o + 3] = color === 4 ? sampleAt(y, x, 1) : 255
            } else {
                rgba[o] = sampleAt(y, x, 0)
                rgba[o + 1] = sampleAt(y, x, 1)
                rgba[o + 2] = sampleAt(y, x, 2)
                rgba[o + 3] = color === 6 ? sampleAt(y, x, 3) : 255
            }
        }
    }
    return { width, height, color, depth, rgba, indices, palette, trns }
}

/** null when the two pictures are equal, else what differs. Pixels are compared as RGBA (a
 *  transparent pixel's colour is ignored); two palette pictures must also share the palette and
 *  the transparency of every index they use. */
export function comparePNG(a, b) {
    const pa = decodePNG(a)
    const pb = decodePNG(b)
    if (pa.width !== pb.width || pa.height !== pb.height) {
        return `size ${pa.width}x${pa.height} vs ${pb.width}x${pb.height}`
    }
    let diffs = 0
    let first = -1
    for (let i = 0; i < pa.rgba.length; i += 4) {
        const ta = pa.rgba[i + 3]
        const tb = pb.rgba[i + 3]
        const same =
            ta === tb &&
            (ta === 0 ||
                (pa.rgba[i] === pb.rgba[i] && pa.rgba[i + 1] === pb.rgba[i + 1] && pa.rgba[i + 2] === pb.rgba[i + 2]))
        if (!same) {
            diffs++
            if (first < 0) {
                first = i / 4
            }
        }
    }
    if (diffs) {
        const x = first % pa.width
        const y = Math.floor(first / pa.width)
        const px = (p) => Array.from(p.rgba.subarray(first * 4, first * 4 + 4)).join(',')
        return `${diffs} pixels differ, first at (${x}, ${y}): ${px(pa)} vs ${px(pb)}`
    }
    if (pa.indices && pb.indices) {
        // the palette entries the picture uses: same colour and same transparency
        const used = new Set(pa.indices)
        for (const i of pb.indices) {
            used.add(i)
        }
        for (const i of used) {
            const ca = pa.palette.subarray(i * 3, i * 3 + 3)
            const cb = pb.palette.subarray(i * 3, i * 3 + 3)
            const aa = pa.trns && i < pa.trns.length ? pa.trns[i] : 255
            const ab = pb.trns && i < pb.trns.length ? pb.trns[i] : 255
            if (!ca.equals(cb) || aa !== ab) {
                return `palette entry ${i}: ${Array.from(ca)},${aa} vs ${Array.from(cb)},${ab}`
            }
        }
        if (!pa.indices.equals(pb.indices)) {
            return 'same colours, different palette indices'
        }
    }
    return null
}

// ---------------------------------------------------------------- JSON

/** The first path where two parsed JSON values differ, or null. */
function jsonDiff(a, b, where = '') {
    if (a === b) {
        return null
    }
    if (
        typeof a !== typeof b ||
        a === null ||
        b === null ||
        typeof a !== 'object' ||
        Array.isArray(a) !== Array.isArray(b)
    ) {
        return `${where || '(root)'}: ${short(a)} vs ${short(b)}`
    }
    if (Array.isArray(a)) {
        if (a.length !== b.length) {
            return `${where || '(root)'}: length ${a.length} vs ${b.length}`
        }
        for (let i = 0; i < a.length; i++) {
            const d = jsonDiff(a[i], b[i], `${where}[${i}]`)
            if (d) {
                return d
            }
        }
        return null
    }
    const ka = Object.keys(a)
    const kb = new Set(Object.keys(b))
    for (const k of ka) {
        if (!kb.has(k)) {
            return `${where}.${k}: only in TS`
        }
    }
    for (const k of kb) {
        if (!(k in a)) {
            return `${where}.${k}: only in the reference`
        }
    }
    for (const k of ka) {
        const d = jsonDiff(a[k], b[k], `${where}.${k}`)
        if (d) {
            return d
        }
    }
    return null
}

function short(v) {
    const s = JSON.stringify(v)
    return s === undefined ? String(v) : s.length > 80 ? s.slice(0, 77) + '...' : s
}

/** maps/<name>.images.json: the list of art a map uses; setup.py fills it from a set, so the
 *  order is not part of the output (wiki/browser_import_plan.md: "set-equal"). */
function asSet(v) {
    return Array.isArray(v) ? [...v].map((x) => JSON.stringify(x)).sort() : v
}

// ---------------------------------------------------------------- WOFF

/** The sfnt tables of a WOFF 1.0 file, uncompressed: Map tag -> bytes. */
function woffTables(buf) {
    if (buf.toString('latin1', 0, 4) !== 'wOFF') {
        throw new Error('not a WOFF')
    }
    const tables = new Map()
    const numTables = buf.readUInt16BE(12)
    for (let i = 0; i < numTables; i++) {
        const d = 44 + i * 20
        const tag = buf.toString('latin1', d, d + 4)
        const offset = buf.readUInt32BE(d + 4)
        const compLength = buf.readUInt32BE(d + 8)
        const origLength = buf.readUInt32BE(d + 12)
        const data = buf.subarray(offset, offset + compLength)
        tables.set(tag, compLength < origLength ? zlib.inflateSync(data) : Buffer.from(data))
    }
    return tables
}

/** COLR v1 as what each glyph paints: glyph id -> the flat list of its PaintSolid / PaintGlyph
 *  leaves, every PaintColrLayers resolved (fontTools buildCOLR shares layer runs between glyphs,
 *  src/import/fonts.ts writes each glyph's own: other bytes, the same picture). */
function colrPaints(t) {
    const version = t.readUInt16BE(0)
    if (version !== 1) {
        return { version, raw: t.toString('hex') }
    }
    const numBase = t.readUInt16BE(2)
    const numLayerRecords = t.readUInt16BE(12)
    const baseList = t.readUInt32BE(14)
    const layerList = t.readUInt32BE(18)
    const clipList = t.readUInt32BE(22)
    const varIdx = t.readUInt32BE(26)
    const varStore = t.readUInt32BE(30)
    const layerOffsets = []
    if (layerList) {
        const n = t.readUInt32BE(layerList)
        for (let i = 0; i < n; i++) {
            layerOffsets.push(layerList + t.readUInt32BE(layerList + 4 + i * 4))
        }
    }
    const paint = (at, depth = 0) => {
        if (depth > 64) {
            throw new Error('COLR paint graph too deep')
        }
        const format = t[at]
        if (format === 1) {
            const n = t[at + 1]
            const first = t.readUInt32BE(at + 2)
            const out = []
            for (let i = 0; i < n; i++) {
                out.push(...paint(layerOffsets[first + i], depth + 1))
            }
            return out
        }
        if (format === 2) {
            return [`solid(${t.readUInt16BE(at + 1)}, ${t.readInt16BE(at + 3)})`]
        }
        if (format === 10) {
            const child = paint(at + t.readUIntBE(at + 1, 3), depth + 1)
            return [`glyph(${t.readUInt16BE(at + 4)}, ${child.join(' ')})`]
        }
        throw new Error(`COLR paint format ${format} not read by importcheck`)
    }
    const glyphs = {}
    if (baseList) {
        const n = t.readUInt32BE(baseList)
        for (let i = 0; i < n; i++) {
            const r = baseList + 4 + i * 6
            glyphs[t.readUInt16BE(r)] = paint(baseList + t.readUInt32BE(r + 2))
        }
    }
    return { version, numBase, numLayerRecords, clipList: clipList !== 0, varIdx, varStore, glyphs }
}

/** cmap as the Unicode mapping it gives: code point -> glyph id, over every Unicode subtable
 *  (platform 0, or 3 with encoding 1 / 10), formats 0, 4, 6 and 12. fontTools picks its own
 *  subtables and formats; a renderer sees only the mapping. */
function cmapMapping(t) {
    const map = {}
    const n = t.readUInt16BE(2)
    for (let i = 0; i < n; i++) {
        const platform = t.readUInt16BE(4 + i * 8)
        const encoding = t.readUInt16BE(6 + i * 8)
        if (!(platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10)))) {
            continue
        }
        const at = t.readUInt32BE(8 + i * 8)
        const format = t.readUInt16BE(at)
        if (format === 0) {
            for (let c = 0; c < 256; c++) {
                map[c] = t[at + 6 + c]
            }
        } else if (format === 4) {
            const segs = t.readUInt16BE(at + 6) / 2
            const ends = at + 14
            const starts = ends + segs * 2 + 2
            const deltas = starts + segs * 2
            const ranges = deltas + segs * 2
            for (let s = 0; s < segs; s++) {
                const end = t.readUInt16BE(ends + s * 2)
                const start = t.readUInt16BE(starts + s * 2)
                const delta = t.readInt16BE(deltas + s * 2)
                const range = t.readUInt16BE(ranges + s * 2)
                for (let c = start; c <= end && c !== 0xffff; c++) {
                    let g
                    if (range === 0) {
                        g = (c + delta) & 0xffff
                    } else {
                        g = t.readUInt16BE(ranges + s * 2 + range + (c - start) * 2)
                        g = g ? (g + delta) & 0xffff : 0
                    }
                    if (g) {
                        map[c] = g
                    }
                }
            }
        } else if (format === 6) {
            const first = t.readUInt16BE(at + 6)
            const count = t.readUInt16BE(at + 8)
            for (let k = 0; k < count; k++) {
                const g = t.readUInt16BE(at + 10 + k * 2)
                if (g) {
                    map[first + k] = g
                }
            }
        } else if (format === 12) {
            const groups = t.readUInt32BE(at + 12)
            for (let k = 0; k < groups; k++) {
                const g = at + 16 + k * 12
                const start = t.readUInt32BE(g)
                const end = t.readUInt32BE(g + 4)
                for (let c = start; c <= end; c++) {
                    map[c] = t.readUInt32BE(g + 8) + (c - start)
                }
            }
        } else {
            throw new Error(`cmap format ${format} not read by importcheck`)
        }
    }
    return map
}

/** glyf as outlines: per glyph its bounding box, contour ends, instructions and absolute points
 *  (x, y, on-curve). The flag / coordinate packing is the writer's choice (fontTools packs repeat
 *  flags and short vectors its own way). Composite glyphs compare as bytes. */
function glyfOutlines(glyf, loca, head, maxp) {
    const longLoca = head.readInt16BE(50) === 1
    const numGlyphs = maxp.readUInt16BE(4)
    const off = (i) => (longLoca ? loca.readUInt32BE(i * 4) : loca.readUInt16BE(i * 2) * 2)
    const out = []
    for (let g = 0; g < numGlyphs; g++) {
        const start = off(g)
        const end = off(g + 1)
        if (end === start) {
            out.push(null)
            continue
        }
        const contours = glyf.readInt16BE(start)
        const bbox = [2, 4, 6, 8].map((k) => glyf.readInt16BE(start + k))
        if (contours < 0) {
            out.push({ bbox, composite: glyf.subarray(start + 10, end).toString('hex') })
            continue
        }
        let p = start + 10
        const ends = []
        for (let c = 0; c < contours; c++) {
            ends.push(glyf.readUInt16BE(p))
            p += 2
        }
        const insLen = glyf.readUInt16BE(p)
        const instructions = glyf.subarray(p + 2, p + 2 + insLen).toString('hex')
        p += 2 + insLen
        const count = contours ? ends[contours - 1] + 1 : 0
        const flags = []
        while (flags.length < count) {
            const f = glyf[p++]
            flags.push(f)
            if (f & 8) {
                for (let r = glyf[p++]; r > 0; r--) {
                    flags.push(f)
                }
            }
        }
        const coords = (shortBit, sameBit) => {
            const v = []
            let cur = 0
            for (const f of flags) {
                if (f & shortBit) {
                    const d = glyf[p++]
                    cur += f & sameBit ? d : -d
                } else if (!(f & sameBit)) {
                    cur += glyf.readInt16BE(p)
                    p += 2
                }
                v.push(cur)
            }
            return v
        }
        const xs = coords(2, 16)
        const ys = coords(4, 32)
        const points = flags.map((f, i) => `${xs[i]},${ys[i]}${f & 1 ? '' : 'q'}`).join(' ')
        out.push({ bbox, ends, instructions, points })
    }
    return out
}

/** head without checkSumAdjustment (8–11, over the whole font) and created / modified (20–35). */
function headFields(t) {
    const c = Buffer.from(t)
    c.fill(0, 8, 12)
    c.fill(0, 20, 36)
    return c.toString('hex')
}

/** Tables compared by content, not bytes: the encoding is the writer's choice. */
const SEMANTIC = {
    COLR: (t) => colrPaints(t),
    cmap: (t) => cmapMapping(t),
    glyf: (t, all) => glyfOutlines(t, all.get('loca'), all.get('head'), all.get('maxp')),
    head: (t) => headFields(t),
}

/** null when both WOFFs hold the same font. The WOFF bytes differ by design: fontTools and
 *  CompressionStream deflate each table at another zlib level (src/import/fonts.ts), so the tables
 *  are compared uncompressed, byte for byte, but for SEMANTIC's: COLR, cmap, glyf (+ loca), head. */
function compareWOFF(a, b) {
    const ta = woffTables(a)
    const tb = woffTables(b)
    const tags = [...new Set([...ta.keys(), ...tb.keys()])].sort()
    const out = []
    for (const tag of tags) {
        const x = ta.get(tag)
        const y = tb.get(tag)
        if (!x || !y) {
            out.push(`table ${tag} only in ${x ? 'TS' : 'the reference'}`)
        } else if (x.equals(y) || tag === 'loca') {
            // loca: where glyf's glyphs start, compared through glyf's outlines
            continue
        } else if (tag in SEMANTIC) {
            const d = jsonDiff(SEMANTIC[tag](x, ta), SEMANTIC[tag](y, tb))
            if (d) {
                out.push(`${tag} ${d}`)
            }
        } else {
            let at = 0
            while (at < x.length && at < y.length && x[at] === y[at]) {
                at++
            }
            out.push(`table ${tag} differs (${x.length} vs ${y.length} bytes, first difference at ${at})`)
        }
    }
    return out.length ? out.join('; ') : null
}

// ---------------------------------------------------------------- comparing what the TS stages write

/** Which stage writes a path (for the stage being run, the sink does not need this: it knows). */
const STAGE_OUTPUT = {
    copy_raw: (p) => p.startsWith('data/') && isRawCopy(p.slice(5)) && !GENERATED_DATA.test(p.slice(5)),
    export_images: (p) =>
        (/^art\/.+\.png$/.test(p) && !/^art\/(worldmap\.png|fonts\/|intrface\/cutout\/)/.test(p)) ||
        p === 'art/imageMap.json',
    stitch_worldmap: (p) => p === 'art/worldmap.png',
    make_cutouts: (p) => /^art\/intrface\/cutout\/[^/]+\.png$/.test(p),
    export_fonts: (p) => /^art\/fonts\/font\d_(aaf|fon)\.(png|json|woff)$/.test(p),
    export_pros: (p) => p === 'proto/pro.json',
    convert_lsts: (p) => /^lut\/lst\/[^/]+\.json$/.test(p),
    convert_gam: (p) => p === 'data/gvars.json' || /^data\/maps\/[^/]+\.mvars\.json$/.test(p),
    convert_endgame: (p) => p === 'lut/endgame.json' || p === 'lut/enddeath.json',
    export_maps: (p) => /^maps\/[^/]+\.json$/.test(p),
    export_audio: (p) => /^audio\/(sfx|music)\/[^/]+\.wav$/.test(p),
}
/** What the pipeline itself writes under data/ (other stages, or not from the DATs at all):
 *  never an extra of copy_raw. */
const GENERATED_DATA =
    /(\.json$|\.lua$|^ddraw\.ini$|^scripts_src\/|^sound\/music\/|^sound\/speech\/|^art\/cuts\/|\.(?:wav|mp3|webm|mp4)$)/

/** Every file under the reference's top folders a stage writes to (lower case, `/`). */
function referenceFiles(stageNames) {
    const tops = new Set()
    for (const s of stageNames) {
        tops.add(
            { copy_raw: 'data', convert_gam: 'data', export_pros: 'proto', export_maps: 'maps', export_audio: 'audio' }[
                s
            ] ?? (s.startsWith('convert_') ? 'lut' : 'art'),
        )
    }
    const out = new Map() // lower-case path -> real path
    const walk = (dir, rel) => {
        let entries
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true })
        } catch {
            return
        }
        for (const e of entries) {
            const r = rel ? `${rel}/${e.name}` : e.name
            if (e.isDirectory()) {
                walk(path.join(dir, e.name), r)
            } else {
                out.set(r.toLowerCase(), path.join(dir, e.name))
            }
        }
    }
    for (const t of tops) {
        walk(path.join(reference, t), t)
    }
    return out
}

/** Per stage, the outcome of every path: equal / differs / missing / extra, plus stale (an
 *  extra the install has no source for: a leftover of an older run in the reference, shown
 *  but not failing) and sampled (left out by --sample). A path written twice counts once, by its
 *  last write (export_images paints egg.png / hilight*.png, then export_mask_frms rewrites them). */
class StageResult {
    constructor(name) {
        this.name = name
        this.outcomes = new Map() // lower-case path -> { kind, line }
    }
    get written() {
        return this.outcomes
    }
    note(kind, p, why) {
        this.outcomes.set(p.toLowerCase(), { kind, line: `${kind.padEnd(7)} ${p}${why ? `: ${why}` : ''}` })
    }
    count(kind) {
        let n = 0
        for (const o of this.outcomes.values()) {
            n += o.kind === kind ? 1 : 0
        }
        return n
    }
    get failed() {
        return this.count('differs') + this.count('missing') + this.count('extra')
    }
}

/** A Sink that compares each file with the reference as it is written (nothing is kept but the
 *  path, so a full run needs no more memory than one stage's largest file). */
class CompareSink {
    constructor(refFiles) {
        this.refFiles = refFiles
        this.stage = null
        this.pngSeen = 0
        this.pngStride = 1
    }
    async write(p, data) {
        const r = this.stage
        const key = p.toLowerCase()
        const bytes =
            typeof data === 'string'
                ? Buffer.from(data, 'utf8')
                : Buffer.from(data.buffer, data.byteOffset, data.length)
        if (
            r.name === 'export_images' &&
            key.endsWith('.png') &&
            this.pngStride > 1 &&
            this.pngSeen++ % this.pngStride !== 0
        ) {
            r.note('sampled', p)
            return
        }
        const refPath = this.refFiles.get(key)
        if (!refPath) {
            r.note('missing', p)
            return
        }
        const ref = fs.readFileSync(refPath)
        let why
        try {
            why = compareFile(key, bytes, ref)
        } catch (e) {
            why = `cannot compare: ${e.message}`
        }
        if (why) {
            r.note('differs', p, why)
        } else {
            r.note('equal', p)
        }
    }
}

/** null when equal, else a one-line reason. */
export function compareFile(key, ts, ref) {
    if (ts.equals(ref)) {
        return null
    }
    if (key.endsWith('.json')) {
        let a = JSON.parse(ts.toString('utf8'))
        let b = JSON.parse(ref.toString('utf8'))
        if (key.endsWith('.images.json')) {
            a = asSet(a)
            b = asSet(b)
        }
        return isDeepStrictEqual(a, b) ? null : (jsonDiff(a, b) ?? 'JSON differs')
    }
    if (key.endsWith('.png')) {
        return comparePNG(ts, ref)
    }
    if (key.endsWith('.woff')) {
        return compareWOFF(ts, ref)
    }
    let at = 0
    while (at < ts.length && at < ref.length && ts[at] === ref[at]) {
        at++
    }
    return `bytes differ (${ts.length} vs ${ref.length} bytes, first difference at ${at})`
}

// ---------------------------------------------------------------- run

async function main() {
    const t0 = performance.now()
    const { src, archives, music } = await mountInstall()
    console.log(
        `install:   ${install} (${archives.join(', ')}${music ? `, ${music} music files` : ''}; ${src.size} files)`,
    )
    console.log(`reference: ${reference}`)
    console.log(`stages:    ${stages.join(', ')}${sample ? ` (export_images: ~${sample} sheets sampled)` : ''}`)

    const refFiles = referenceFiles(stages)
    /** art/<dir>/<name>.png (or the imageMap) has a source in the install: <name>.frm or .fr0 */
    const hasArtSource = (key) =>
        key === 'art/imagemap.json' || ['.frm', '.fr0'].some((e) => src.has(key.slice(4, -4) + e))
    const sink = new CompareSink(refFiles)
    if (sample > 0) {
        const sheets = src.list(/^art\/.+\.(frm|fr0)$/).length
        sink.pngStride = Math.max(1, Math.floor(sheets / sample))
    }
    // one runImport call (export_images hands its sheets to stitch_worldmap and make_cutouts);
    // the writes between two of its log lines belong to one stage
    const results = stages.map((name) => new StageResult(name))
    let current = 0
    sink.stage = results[0]
    let t = performance.now()
    const finish = (line) => {
        const r = results[current]
        const name = r.name
        // extras: what the reference has in this stage's output and the stage did not write
        // (copy_raw: only the kinds of file it copies — the reference's data/ is a working folder,
        // where decompile_scripts' variable_names.tsv or a local experiment may lie too)
        const ext = (k) => k.slice(k.lastIndexOf('.'))
        const copiedKinds = name === 'copy_raw' ? new Set([...r.written].map(ext)) : null
        if (!(name === 'export_maps' && onlyMaps)) {
            for (const key of refFiles.keys()) {
                if (STAGE_OUTPUT[name](key) && !r.written.has(key) && (!copiedKinds || copiedKinds.has(ext(key)))) {
                    r.note(name === 'export_images' && !hasArtSource(key) ? 'stale' : 'extra', key)
                }
            }
        }
        const secs = ((performance.now() - t) / 1000).toFixed(1)
        const note = /\((.*)\)$/.exec(line)?.[1]
        const n = (kind) => String(r.count(kind))
        const extraNotes = [
            r.count('stale') ? `${r.count('stale')} stale in the reference` : '',
            r.count('sampled') ? `${r.count('sampled')} not sampled` : '',
        ].filter(Boolean)
        console.log(
            `${(r.failed ? 'DIFF' : 'ok').padEnd(4)} ${name.padEnd(16)} ${n('equal').padStart(6)} equal  ${n('differs').padStart(4)} differ  ` +
                `${n('missing').padStart(4)} missing  ${n('extra').padStart(4)} extra` +
                `${extraNotes.length ? `  (${extraNotes.join(', ')})` : ''}  ${secs.padStart(6)} s${note ? `  ${note}` : ''}`,
        )
        const listed = [...r.outcomes.values()].filter((o) => o.kind !== 'equal' && o.kind !== 'sampled')
        for (const o of listed.slice(0, show)) {
            console.log(`       ${o.line}`)
        }
        if (listed.length > show) {
            console.log(`       … ${listed.length - show} more (--show N lists more)`)
        }
        current++
        sink.stage = results[current]
        t = performance.now()
    }
    await runImport(src, sink, { stages, maps: onlyMaps ?? undefined, log: finish })
    const bad = results.filter((r) => r.failed)
    const secs = ((performance.now() - t0) / 1000).toFixed(0)
    console.log(
        bad.length
            ? `importcheck: ${bad.length} of ${results.length} stages differ from the Python output (${bad.map((r) => r.name).join(', ')}), ${secs} s`
            : `importcheck: all ${results.length} stages equal to the Python output, ${secs} s`,
    )
    process.exit(bad.length ? 1 : 0)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    await setup()
    await main()
}
