// Browser import: a PNG writer for the converted art.
//
// tools/frmpixels.py saves each sprite sheet with Pillow as a palette image ("P" mode,
// putpalette, transparency=0): colour type 3, a PLTE chunk and a tRNS chunk that makes
// index 0 transparent. writeIndexedPNG writes the same picture (the bytes differ: another
// zlib level). writeRGBAPNG is for the few outputs that are not palette pictures (the egg /
// dialogue-highlight alpha masks, tools/export_mask_frms.py). zlib comes from the
// platform's CompressionStream, so this runs in a worker, the page and Node alike.

const CRC_TABLE = (() => {
    const t = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
        let c = n
        for (let k = 0; k < 8; k++) {
            c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
        }
        t[n] = c >>> 0
    }
    return t
})()

function crc32(bytes: Uint8Array, start: number, end: number): number {
    let c = 0xffffffff
    for (let i = start; i < end; i++) {
        c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
    }
    return (c ^ 0xffffffff) >>> 0
}

export async function deflate(data: Uint8Array): Promise<Uint8Array> {
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'))
    return new Uint8Array(await new Response(stream).arrayBuffer())
}

function chunk(type: string, data: Uint8Array): Uint8Array {
    const out = new Uint8Array(12 + data.length)
    const view = new DataView(out.buffer)
    view.setUint32(0, data.length)
    for (let i = 0; i < 4; i++) {
        out[4 + i] = type.charCodeAt(i)
    }
    out.set(data, 8)
    view.setUint32(8 + data.length, crc32(out, 4, 8 + data.length))
    return out
}

function concat(parts: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
    let o = 0
    for (const p of parts) {
        out.set(p, o)
        o += p.length
    }
    return out
}

const SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])

function header(width: number, height: number, bitDepth: number, colorType: number): Uint8Array {
    const ihdr = new Uint8Array(13)
    const v = new DataView(ihdr.buffer)
    v.setUint32(0, width)
    v.setUint32(4, height)
    ihdr[8] = bitDepth
    ihdr[9] = colorType
    return chunk('IHDR', ihdr) // compression, filter, interlace 0
}

/** Rows with filter byte 0 in front of each. */
function filtered(pixels: Uint8Array, rowBytes: number, height: number): Uint8Array {
    const raw = new Uint8Array((rowBytes + 1) * height)
    for (let y = 0; y < height; y++) {
        raw.set(pixels.subarray(y * rowBytes, (y + 1) * rowBytes), y * (rowBytes + 1) + 1)
    }
    return raw
}

/** An 8-bit palette PNG; `palette` is 256 × RGB, index 0 transparent (Pillow transparency=0)
 *  unless `opaque` (frmpixels.exportFRM opaque: saved without transparency, no tRNS chunk). */
export async function writeIndexedPNG(
    width: number,
    height: number,
    pixels: Uint8Array,
    palette: Uint8Array,
    opaque = false,
): Promise<Uint8Array> {
    const trns = new Uint8Array([0]) // index 0 alpha 0, every other index opaque
    return concat([
        SIGNATURE,
        header(width, height, 8, 3),
        chunk('PLTE', palette),
        ...(opaque ? [] : [chunk('tRNS', trns)]),
        chunk('IDAT', await deflate(filtered(pixels, width, height))),
        chunk('IEND', new Uint8Array(0)),
    ])
}

/** An 8-bit RGBA PNG. */
export async function writeRGBAPNG(width: number, height: number, rgba: Uint8Array): Promise<Uint8Array> {
    return concat([
        SIGNATURE,
        header(width, height, 8, 6),
        chunk('IDAT', await deflate(filtered(rgba, width * 4, height))),
        chunk('IEND', new Uint8Array(0)),
    ])
}
