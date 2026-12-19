// Browser import, stage convert_endgame: data/endgame.txt → lut/endgame.json,
// data/enddeath.txt → lut/enddeath.json. A port of tools/convertEndgame.py
// convert_endgame("data", "lut") (CE endgame.cc endgameEndingInit, endgameDeathEndingInit).
//
// The Python opens the files in text mode with the locale's encoding and errors='replace'
// (cp1252 on Windows); decodeCp1252 does the same, so the output matches a Windows run.

import { json, Sink, SourceFS } from './vfs.js'
import { PY_WS_CLASS, pyInt, pyStrip, splitext, textLines } from './lst.js'

// cp1252 0x80-0x9f (Python's codec; 0x81, 0x8d, 0x8f, 0x90, 0x9d are undefined → U+FFFD)
const CP1252_HIGH = '€�‚ƒ„…†‡ˆ‰Š‹Œ�Ž�' + '�‘’“”•–—˜™š›œ�žŸ'

export function decodeCp1252(bytes: Uint8Array): string {
    let s = ''
    for (let i = 0; i < bytes.length; i++) {
        const b = bytes[i]
        s += b >= 0x80 && b < 0xa0 ? CP1252_HIGH[b - 0x80] : String.fromCharCode(b)
    }
    return s
}

async function readTextFile(src: SourceFS, path: string): Promise<string[]> {
    return textLines(decodeCp1252(await src.read(path)))
}

/** read_lst: the non-empty lines' names, without the extension, lower case. */
async function readLst(src: SourceFS, path: string): Promise<string[]> {
    if (!src.has(path)) {
        return []
    }
    const entries: string[] = []
    for (const line of await readTextFile(src, path)) {
        const name = pyStrip(line)
        if (name) {
            entries.push(splitext(name)[0].toLowerCase())
        }
    }
    return entries
}

const SPLIT_RE = new RegExp(`(?:${PY_WS_CLASS}|,)+`)

/** tokenize: cut at '#', strip, split on runs of whitespace and commas. */
function tokenize(line: string): string[] {
    const idx = line.indexOf('#')
    if (idx !== -1) {
        line = line.slice(0, idx)
    }
    return pyStrip(line).split(SPLIT_RE)
}

function parseEndgame(lines: string[], intrfaceLst: string[]): unknown[] {
    const endings: unknown[] = []
    for (const raw of lines) {
        const parts = tokenize(raw)
        if (parts.length < 4 || parts[0] === '') {
            continue
        }
        let gvar: number, value: number, artNum: number, direction: number
        try {
            gvar = pyInt(parts[0])
            value = pyInt(parts[1])
            artNum = pyInt(parts[2])
            direction = parts.length > 4 ? pyInt(parts[4]) : 1
        } catch {
            continue
        }
        const imagePath =
            artNum >= 0 && artNum < intrfaceLst.length ? 'art/intrface/' + intrfaceLst[artNum] + '.png' : null
        endings.push({ gvar, value, artNum, imagePath, voiceOverBaseName: parts[3], direction })
    }
    return endings
}

function parseEnddeath(lines: string[]): unknown[] {
    const endings: unknown[] = []
    for (const raw of lines) {
        const parts = tokenize(raw)
        if (parts.length < 7 || parts[0] === '') {
            continue
        }
        try {
            endings.push({
                gvar: pyInt(parts[0]),
                value: pyInt(parts[1]),
                worldAreaKnown: pyInt(parts[2]),
                worldAreaNotKnown: pyInt(parts[3]),
                minLevel: pyInt(parts[4]),
                percentage: pyInt(parts[5]),
                voiceOverBaseName: parts[6],
            })
        } catch {
            continue
        }
    }
    return endings
}

export interface EndgameResult {
    endgame: number | null // entries; null: no endgame.txt
    enddeath: number | null
}

/** convertEndgame.convert_endgame("data", "lut") */
export async function convertEndgame(src: SourceFS, out: Sink): Promise<EndgameResult> {
    const intrfaceLst = await readLst(src, 'art/intrface/intrface.lst')
    // the DATs keep them in data\ (CE endgame.cc "data\endgame.txt"), else the data/ root
    const dataTxt = (name: string): string => (src.has(`data/${name}`) ? `data/${name}` : name)
    const result: EndgameResult = { endgame: null, enddeath: null }

    const endgamePath = dataTxt('endgame.txt')
    if (src.has(endgamePath)) {
        const endings = parseEndgame(await readTextFile(src, endgamePath), intrfaceLst)
        await out.write('lut/endgame.json', json(endings))
        result.endgame = endings.length
    }
    const enddeathPath = dataTxt('enddeath.txt')
    if (src.has(enddeathPath)) {
        const endings = parseEnddeath(await readTextFile(src, enddeathPath))
        await out.write('lut/enddeath.json', json(endings))
        result.enddeath = endings.length
    }
    return result
}
