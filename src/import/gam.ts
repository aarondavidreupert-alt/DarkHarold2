// Browser import, stage convert_gam: data/vault13.gam → data/gvars.json and
// maps/*.gam → data/maps/<map>.mvars.json (a "{}" for every maps/*.map without a .gam).
// A port of tools/parse_gam.py convert_gam("data") (CE game.cc globalVarsRead). The
// Sink paths are project paths, so the output lands under "data/", as the Python writes
// it into the project's data/ folder.

import { latin1, json, Sink, SourceFS } from './vfs.js'
import { PY_WS_CLASS, splitext, textLines } from './lst.js'

/** parse_gam_binary: a BE int32 count and that many values, else the whole file as BE int32s. */
function parseGamBinary(data: Uint8Array): number[] {
    if (data.length < 4) {
        return []
    }
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
    let count = view.getInt32(0, false)
    if (count > 0 && count <= 2000 && 4 + count * 4 <= data.length) {
        const values: number[] = []
        for (let i = 0; i < count; i++) {
            values.push(view.getInt32(4 + i * 4, false))
        }
        return values
    }
    if (data.length % 4 === 0) {
        count = data.length / 4
        const values: number[] = []
        for (let i = 0; i < count; i++) {
            values.push(view.getInt32(i * 4, false))
        }
        return values
    }
    return []
}

const INT_RE = new RegExp(`^${PY_WS_CLASS}*([-+]?[0-9]+)`)

/**
 * parse_gam_text: skip to the line starting with the section (16 chars, CE strncmp), then
 * every line that is not empty and not a "//" comment is the next variable: the integer
 * after '=' (cut at ';'), else 0.
 */
function parseGamText(text: string, section: string): number[] {
    const lines = textLines(text)
    let i = 0
    const head = section.slice(0, 16)
    while (i < lines.length && !lines[i].startsWith(head)) {
        i++
    }
    i++
    const values: number[] = []
    for (let line of lines.slice(i)) {
        if (line === '' || line.startsWith('//')) {
            continue
        }
        const semi = line.indexOf(';')
        if (semi !== -1) {
            line = line.slice(0, semi)
        }
        let value = 0
        const eq = line.indexOf('=')
        if (eq !== -1) {
            const m = INT_RE.exec(line.slice(eq + 1))
            if (m) {
                value = parseInt(m[1], 10)
            }
        }
        values.push(value)
    }
    return values
}

/** parse_gam_file: binary when the first 512 bytes hold a NUL. */
function parseGamFile(data: Uint8Array, section: string): number[] {
    if (data.subarray(0, 512).includes(0)) {
        return parseGamBinary(data)
    }
    return parseGamText(latin1(data), section)
}

/** {"0": v0, "1": v1, …} */
function varsJson(values: number[]): string {
    const o: Record<string, number> = {}
    values.forEach((v, i) => (o[String(i)] = v))
    return json(o)
}

export interface GamResult {
    gvars: number | null // null: no vault13.gam
    maps: number // map .gam files converted
    emptyMaps: number // "{}" files for maps without a .gam
}

/** parse_gam.convert_gam("data") */
export async function convertGam(src: SourceFS, out: Sink): Promise<GamResult> {
    const result: GamResult = { gvars: null, maps: 0, emptyMaps: 0 }

    // data/data/vault13.gam (CE gameInit "data\vault13.gam"), else data/vault13.gam
    const vault13 = (await src.tryRead('data/vault13.gam')) ?? (await src.tryRead('vault13.gam'))
    if (vault13) {
        const gvars = parseGamFile(vault13, 'GAME_GLOBAL_VARS:')
        await out.write('data/gvars.json', varsJson(gvars))
        result.gvars = gvars.length
    }

    const inMaps = src.list(/^maps\/[^/]+$/).map((p) => p.slice('maps/'.length))
    if (inMaps.length === 0) {
        return result // "No maps/ directory found"
    }
    const gamFiles = inMaps.filter((f) => f.toLowerCase().endsWith('.gam')).sort()
    for (const gamFile of gamFiles) {
        const mapName = splitext(gamFile)[0].toLowerCase()
        const mvars = parseGamFile(await src.read(`maps/${gamFile}`), 'MAP_GLOBAL_VARS:')
        await out.write(`data/maps/${mapName}.mvars.json`, varsJson(mvars))
        result.maps++
    }
    // maps without a .gam have no map vars (CE globalVarsRead fails, count 0)
    const gamNames = new Set(gamFiles.map((f) => splitext(f)[0].toLowerCase()))
    for (const mapFile of inMaps.slice().sort()) {
        const [mapName, ext] = splitext(mapFile)
        if (ext.toLowerCase() !== '.map' || gamNames.has(mapName.toLowerCase())) {
            continue
        }
        await out.write(`data/maps/${mapName.toLowerCase()}.mvars.json`, json({}))
        result.emptyMaps++
    }
    return result
}
