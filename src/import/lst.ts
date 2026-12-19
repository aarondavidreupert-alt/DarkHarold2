// Browser import, stage convert_lsts: every .lst under data/ → lut/lst/<name>.json.
// A port of tools/convertLST.py convert_lsts (default arguments: data/ → lut/lst/), with
// its post-processors (_post_art_critters, _post_art_heads, _post_art_name) and the
// sound/sfx/sndlist.lst lookup (_build_sfx_lookup).
//
// Also home of the small Python-compatibility helpers the text converters share
// (gam.ts, endgame.ts): str.strip(), int(), text-mode newline handling.

import { json, latin1, Sink, SourceFS } from './vfs.js'

// ---- Python compatibility ----

/** Python's str.isspace() set (str.strip() / re \s), latin-1 and the Unicode spaces. */
const PY_WS = '\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000'
export const PY_WS_CLASS = `[${PY_WS}]`
const STRIP_RE = new RegExp(`^${PY_WS_CLASS}+|${PY_WS_CLASS}+$`, 'g')

/** Python str.strip() with no argument. */
export function pyStrip(s: string): string {
    return s.replace(STRIP_RE, '')
}

/** Python int(str): optional whitespace and sign, ASCII digits with single '_' between; throws like ValueError. */
export function pyInt(s: string): number {
    const t = pyStrip(s)
    if (!/^[+-]?\d+(?:_\d+)*$/.test(t)) {
        throw new Error(`invalid literal for int() with base 10: '${s}'`)
    }
    return parseInt(t.replace(/_/g, ''), 10)
}

/** A text-mode read (newline=None): \r\n and lone \r become \n. */
export function universalNewlines(s: string): string {
    return s.replace(/\r\n?/g, '\n')
}

/** Iterating a text-mode file: its lines without the '\n' (no empty line after a final '\n'). */
export function textLines(s: string): string[] {
    const lines = universalNewlines(s).split('\n')
    if (lines[lines.length - 1] === '') {
        lines.pop()
    }
    return lines
}

/** ntpath.splitext: the extension is the last '.' after the last '\' or '/', leading dots excluded. */
export function splitext(p: string): [string, string] {
    const sep = Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/'))
    const dot = p.lastIndexOf('.')
    if (dot > sep) {
        for (let i = sep + 1; i < dot; i++) {
            if (p[i] !== '.') {
                return [p.slice(0, dot), p.slice(dot)]
            }
        }
    }
    return [p, '']
}

// ---- convertLST.py ----

/** lst_path_to_json_name: consecutive duplicate path parts collapsed, joined with '_'. */
export function lstJsonName(relNoExt: string): string {
    const deduped: string[] = []
    for (const part of relNoExt.replace(/\\/g, '/').split('/')) {
        if (deduped.length === 0 || deduped[deduped.length - 1] !== part) {
            deduped.push(part)
        }
    }
    return deduped.join('_')
}

/** _is_trailing: the final "" that split('\n') gives a newline-terminated file. */
function isTrailing(i: number, lines: string[]): boolean {
    return i === lines.length - 1 && lines[i] === ''
}

/** Python list index: IndexError past the end. */
function at<T>(a: T[], i: number): T {
    if (i >= a.length) {
        throw new Error('list index out of range')
    }
    return a[i]
}

function postArtCritters(lines: string[]): unknown[] {
    const out: unknown[] = []
    lines.forEach((raw, i) => {
        if (isTrailing(i, lines)) {
            out.push(raw)
            return
        }
        if (i === 0) {
            out.push(null) // "reserv"
            return
        }
        const entry = pyStrip(raw)
        if (!entry) {
            out.push(null)
            return
        }
        const fields = entry.split(',').map(pyStrip)
        const obj: Record<string, unknown> = { frm: fields[0], walk: pyInt(at(fields, 1)) }
        if (fields.length > 2) {
            obj.run = pyInt(fields[2])
        }
        out.push(obj)
    })
    return out
}

function postArtHeads(lines: string[]): unknown[] {
    const out: unknown[] = []
    lines.forEach((raw, i) => {
        if (isTrailing(i, lines)) {
            out.push(raw)
            return
        }
        const entry = pyStrip(raw)
        if (!entry) {
            out.push(null)
            return
        }
        const fields = entry.split(',').map(pyStrip)
        if (fields.length < 4) {
            out.push(null)
            return
        }
        out.push({ frm: fields[0], fp: pyInt(fields[1]), pp: pyInt(fields[2]), rp: pyInt(fields[3]) })
    })
    return out
}

function postArtName(lines: string[]): unknown[] {
    const out: unknown[] = []
    lines.forEach((raw, i) => {
        if (isTrailing(i, lines)) {
            out.push(raw)
            return
        }
        let stem = raw.split('.')[0]
        const semi = stem.indexOf(';')
        if (semi !== -1) {
            stem = stem.slice(0, semi)
        }
        stem = pyStrip(stem)
        out.push(stem ? stem : null)
    })
    return out
}

const POST_PROCESSORS: Record<string, (lines: string[]) => unknown[]> = {
    art_critters: postArtCritters,
    art_heads: postArtHeads,
    art_intrface: postArtName,
    art_inven: postArtName,
    art_items: postArtName,
    art_scenery: postArtName,
    art_walls: postArtName,
    art_tiles: postArtName,
    art_misc: postArtName,
    art_backgrnd: postArtName,
    art_skilldex: postArtName,
}

/** pathlib (Windows) Path(name).stem: the last part, without its last suffix. */
function pathStem(p: string): string {
    const parts = p.split(/[\\/]/)
    const name = parts[parts.length - 1]
    const dot = name.lastIndexOf('.')
    return dot > 0 && dot < name.length - 1 ? name.slice(0, dot) : name
}

/** _build_sfx_lookup: {STEM: {file, filesize, samples}} from groups of 4 lines after the count. */
function buildSfxLookup(lines: string[]): Record<string, unknown> {
    let entries = lines.slice(1)
    if (entries.length && entries[entries.length - 1] === '') {
        entries = entries.slice(0, -1)
    }
    const lookup: Record<string, unknown> = {}
    for (let i = 0; i < entries.length; i += 4) {
        const filename = entries[i]
        lookup[pathStem(filename).toUpperCase()] = {
            file: filename,
            filesize: pyInt(at(entries, i + 1)),
            samples: pyInt(at(entries, i + 2)),
        }
    }
    return lookup
}

/** convert_lsts(): every *.lst in the game files → lut/lst/<json name>.json. Returns the count. */
export async function convertLsts(src: SourceFS, out: Sink): Promise<number> {
    let converted = 0
    for (const path of src.list(/\.lst$/i)) {
        const name = lstJsonName(path.slice(0, -'.lst'.length))
        // Path.read_text: latin-1, text mode (universal newlines); then split on '\n' exactly,
        // so a final newline leaves a trailing "" (the index contract with getLstId()).
        const lines = universalNewlines(latin1(await src.read(path)))
            .split('\n')
            .map((l) => l.replace(/\r+$/, ''))
        let output: unknown
        if (name === 'sound_sfx_sndlist') {
            output = buildSfxLookup(lines)
        } else if (name in POST_PROCESSORS) {
            output = POST_PROCESSORS[name](lines)
        } else {
            output = lines
        }
        await out.write(`lut/lst/${name}.json`, json(output))
        converted++
    }
    return converted
}
