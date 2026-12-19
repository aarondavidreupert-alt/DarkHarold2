// Browser import: FRM / FR0-5 pictures → sprite sheets + art/imageMap.json entries.
// A port of tools/frmpixels.py (readFRMInfo, exportFRM, exportFRMs, gridLayout,
// cellOrigin) and tools/pal.py readPAL; the sheet layout and the image map entry are the
// same, so the engine (src/images.ts) reads them unchanged. CE art.cc artRead /
// ArtFrame is the file format.

/** frmpixels.ATLAS_MAX_WIDTH */
export const ATLAS_MAX_WIDTH = 8192

/** tools/pal.py readPAL (flattened r,g,b × 256): 6-bit values × 4, out-of-range entries black */
export function readPAL(bytes: Uint8Array): Uint8Array {
    const out = new Uint8Array(768)
    for (let i = 0; i < 256; i++) {
        const r = bytes[i * 3]
        const g = bytes[i * 3 + 1]
        const b = bytes[i * 3 + 2]
        if (r <= 63 && g <= 63 && b <= 63) {
            out[i * 3] = r * 4
            out[i * 3 + 1] = g * 4
            out[i * 3 + 2] = b * 4
        }
    }
    return out
}

export function gridLayout(frameW: number, numFrames: number, numDirections: number) {
    const columns = Math.max(1, Math.min(numFrames, Math.floor(ATLAS_MAX_WIDTH / Math.max(1, frameW))))
    const rowsPerDir = Math.floor((numFrames + columns - 1) / columns)
    return { columns, rowsPerDir, rows: rowsPerDir * numDirections }
}

export function cellOrigin(
    nDir: number,
    frameNum: number,
    frameW: number,
    frameH: number,
    columns: number,
    rowsPerDir: number,
): [number, number] {
    return [(frameNum % columns) * frameW, (nDir * rowsPerDir + Math.floor(frameNum / columns)) * frameH]
}

export interface FrameOffset {
    x: number
    y: number
    w: number
    h: number
    sx?: number
    sy?: number
    ox?: number
    oy?: number
}

interface FrmData {
    numFrames: number
    fps: number
    actionFrame: number
    numDirections: number
    totalFrames: number
    directionOffsets: { x: number; y: number }[]
    frameOffsets: FrameOffset[][]
    framePixels: Uint8Array[][]
}

/** frmpixels.readFRMInfo (big-endian, as the original) */
export function readFRM(buf: Uint8Array): FrmData {
    const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
    const fps = v.getInt16(4)
    const actionFrame = v.getInt16(6)
    const numFrames = v.getInt16(8)
    const dOffsetX: number[] = []
    const dOffsetY: number[] = []
    const directionPtrs: number[] = []
    for (let i = 0; i < 6; i++) {
        dOffsetX.push(v.getInt16(10 + i * 2))
        dOffsetY.push(v.getInt16(22 + i * 2))
        directionPtrs.push(v.getInt32(34 + i * 4))
    }
    // const framesBufSize = v.getInt32(58)
    const base = 62
    const nDirTotal = 1 + directionPtrs.filter((x) => x !== 0).length
    const frameOffsets: FrameOffset[][] = []
    const framePixels: Uint8Array[][] = []
    for (let nDir = 0; nDir < nDirTotal; nDir++) {
        let ptr = directionPtrs[nDir]
        frameOffsets.push([])
        framePixels.push([])
        for (let f = 0; f < numFrames; f++) {
            const w = v.getInt16(base + ptr)
            const h = v.getInt16(base + ptr + 2)
            const size = v.getInt32(base + ptr + 4)
            frameOffsets[nDir].push({ x: v.getInt16(base + ptr + 8), y: v.getInt16(base + ptr + 10), w, h })
            framePixels[nDir].push(buf.subarray(base + ptr + 12, base + ptr + 12 + size))
            ptr += 12 + size
        }
    }
    return {
        numFrames,
        fps,
        actionFrame,
        numDirections: nDirTotal,
        totalFrames: numFrames * nDirTotal,
        directionOffsets: dOffsetX.map((x, i) => ({ x, y: dOffsetY[i] })),
        frameOffsets,
        framePixels,
    }
}

export interface Sheet {
    width: number
    height: number
    pixels: Uint8Array // palette indices, 0 = transparent
}

function paste(sheet: Sheet, frame: Uint8Array, w: number, h: number, x0: number, y0: number): void {
    for (let y = 0; y < h; y++) {
        sheet.pixels.set(frame.subarray(y * w, (y + 1) * w), (y0 + y) * sheet.width + x0)
    }
}

function runningOffsets(
    direction: FrameOffset[],
    nDir: number,
    maxW: number,
    maxH: number,
    columns: number,
    rpd: number,
) {
    let ox = 0
    let oy = 0
    direction.forEach((frame, frameNum) => {
        ox += frame.x
        oy += frame.y
        ;[frame.sx, frame.sy] = cellOrigin(nDir, frameNum, maxW, maxH, columns, rpd)
        frame.ox = ox
        frame.oy = oy
    })
}

/** frmpixels.exportFRM: one .frm → (image map entry, sheet). */
export function frmSheet(buf: Uint8Array): { info: Record<string, unknown>; sheet: Sheet } {
    const frm = readFRM(buf)
    let maxW = 0
    let maxH = 0
    let numFrames = 0
    for (const d of frm.frameOffsets) {
        for (const fo of d) {
            maxW = Math.max(maxW, fo.w)
            maxH = Math.max(maxH, fo.h)
        }
        numFrames = Math.max(numFrames, d.length)
    }
    const { columns, rowsPerDir, rows } = gridLayout(maxW, numFrames, frm.numDirections)
    const sheet: Sheet = {
        width: columns * maxW,
        height: rows * maxH,
        pixels: new Uint8Array(columns * maxW * rows * maxH),
    }
    for (let nDir = 0; nDir < frm.numDirections; nDir++) {
        frm.framePixels[nDir].forEach((frame, frameNum) => {
            const o = frm.frameOffsets[nDir][frameNum]
            const [x, y] = cellOrigin(nDir, frameNum, maxW, maxH, columns, rowsPerDir)
            paste(sheet, frame, o.w, o.h, x, y)
        })
    }
    frm.frameOffsets.forEach((d, nDir) => runningOffsets(d, nDir, maxW, maxH, columns, rowsPerDir))
    // the key order of the Python dict (readFRMInfo, then exportFRM's additions)
    const info = {
        numFrames: frm.numFrames,
        fps: frm.fps,
        actionFrame: frm.actionFrame,
        numDirections: frm.numDirections,
        totalFrames: frm.totalFrames,
        directionOffsets: frm.directionOffsets,
        frameOffsets: frm.frameOffsets,
        frameWidth: maxW,
        frameHeight: maxH,
        columns,
        rows,
    }
    return { info, sheet }
}

/** frmpixels.exportFRMs: .fr0 … .fr5 (one direction each) → one sheet. */
export function frxSheet(bufs: Uint8Array[]): { info: Record<string, unknown>; sheet: Sheet } {
    const frms = bufs.map(readFRM)
    let maxW = 0
    let maxH = 0
    for (const f of frms) {
        for (const d of f.frameOffsets) {
            for (const fo of d) {
                maxW = Math.max(maxW, fo.w)
                maxH = Math.max(maxH, fo.h)
            }
        }
    }
    const totalFrames = frms.reduce((n, f) => n + f.totalFrames, 0)
    const { columns, rowsPerDir, rows } = gridLayout(maxW, Math.max(...frms.map((f) => f.numFrames)), frms.length)
    let fps = frms[0].fps
    const numFrames = frms[0].numFrames
    if (fps === 0) {
        fps = frms.find((f) => f.fps !== 0)?.fps ?? 10
    }
    for (const f of frms) {
        if (f.numFrames !== numFrames) {
            throw new Error('number of frames do not match')
        } else if (f.fps !== fps && f.fps !== 0) {
            throw new Error(`FPS does not match (${fps} vs ${f.fps})`)
        } else if (f.frameOffsets.length !== 1) {
            throw new Error('frameOffsets is not 1 (more than one direction?)')
        }
    }
    const sheet: Sheet = {
        width: columns * maxW,
        height: rows * maxH,
        pixels: new Uint8Array(columns * maxW * rows * maxH),
    }
    frms.forEach((f, fileDir) => {
        for (let nDir = 0; nDir < f.numDirections; nDir++) {
            f.framePixels[nDir].forEach((frame, frameNum) => {
                const o = f.frameOffsets[nDir][frameNum]
                const [x, y] = cellOrigin(fileDir, frameNum, maxW, maxH, columns, rowsPerDir)
                paste(sheet, frame, o.w, o.h, x, y)
            })
        }
        for (const d of f.frameOffsets) {
            runningOffsets(d, fileDir, maxW, maxH, columns, rowsPerDir)
        }
    })
    const dOffsets: unknown[] = [[], [], [], [], [], []]
    frms.forEach((f, i) => (dOffsets[i] = f.directionOffsets[0]))
    const info = {
        numFrames,
        totalFrames,
        frameWidth: maxW,
        frameHeight: maxH,
        columns,
        rows,
        fps,
        actionFrame: frms.map((f) => f.actionFrame),
        numDirections: bufs.length,
        directionOffsets: dOffsets,
        frameOffsets: frms.flatMap((f) => f.frameOffsets),
    }
    return { info, sheet }
}
