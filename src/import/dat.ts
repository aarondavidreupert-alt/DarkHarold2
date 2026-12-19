// Browser import: the game's .dat archives, read in place from the player's File.
//
// DAT2 (Fallout 2: master.dat, critter.dat, patch000.dat): the port of tools/dat2.py
// readDAT / readFile (CE db.cc / dfile.cc dbOpen, dfileOpenInternal: a directory at the
// end of the file, zlib-compressed entries). DAT1 (Fallout 1 and its 1997 demo,
// MASTER.DAT / CRITTER.DAT / Falldemo.dat): fallout1-ce plib/db/db.cc + lzss.cc, big-endian,
// LZSS-compressed entries in blocks.
//
// Only the directory is read up front; an entry's bytes are read and unpacked when a
// converter asks (SourceFS readers), so a 333 MB archive is never held in memory whole.

import { BlobLike, Reader, SourceFS } from './vfs.js'

export interface DatEntry {
    path: string // lower case, forward slashes
    compressed: boolean
    unpackedSize: number
    packedSize: number
    offset: number
}

async function bytesAt(blob: BlobLike, offset: number, length: number): Promise<Uint8Array> {
    return new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer())
}

/** zlib (RFC 1950) inflate through the platform's DecompressionStream. */
export async function inflate(data: Uint8Array, expectedSize?: number): Promise<Uint8Array> {
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'))
    const out = new Uint8Array(await new Response(stream).arrayBuffer())
    if (expectedSize !== undefined && out.length !== expectedSize) {
        throw new Error(`unpacked ${out.length} bytes, the archive says ${expectedSize}`)
    }
    return out
}

// ---- DAT2 ----

/** tools/dat2.py readDAT: the directory of a Fallout 2 archive. */
export async function readDat2(blob: BlobLike): Promise<DatEntry[]> {
    const tail = new DataView((await bytesAt(blob, blob.size - 8, 8)).buffer)
    const dirTreeSize = tail.getInt32(0, true) // numFiles + the tree
    const archiveSize = tail.getInt32(4, true)
    if (archiveSize !== blob.size) {
        throw new Error(`not a DAT2 archive (size field ${archiveSize}, file ${blob.size})`)
    }
    const dataBlockSize = archiveSize - dirTreeSize - 8
    const tree = await bytesAt(blob, dataBlockSize, dirTreeSize)
    const view = new DataView(tree.buffer)
    const numFiles = view.getInt32(0, true)
    const entries: DatEntry[] = []
    let p = 4
    for (let i = 0; i < numFiles; i++) {
        const nameLength = view.getInt32(p, true)
        p += 4
        let name = ''
        for (let j = 0; j < nameLength; j++) {
            name += String.fromCharCode(tree[p + j])
        }
        p += nameLength
        const compressed = tree[p] !== 0
        const unpackedSize = view.getInt32(p + 1, true)
        const packedSize = view.getInt32(p + 5, true)
        const offset = view.getInt32(p + 9, true)
        p += 13
        entries.push({ path: name.toLowerCase().replace(/\\/g, '/'), compressed, unpackedSize, packedSize, offset })
    }
    return entries
}

/** tools/dat2.py readFile */
export async function readDat2Entry(blob: BlobLike, e: DatEntry): Promise<Uint8Array> {
    const data = await bytesAt(blob, e.offset, e.packedSize)
    return e.compressed ? inflate(data, e.unpackedSize) : data
}

// ---- DAT1 ----

/** fallout1-ce db.cc: the directory of a Fallout 1 archive (big-endian). */
export async function readDat1(blob: BlobLike): Promise<DatEntry[]> {
    // the directory is at the start; 64 KiB at a time until it is parsed
    let head = await bytesAt(blob, 0, Math.min(blob.size, 1 << 16))
    for (;;) {
        try {
            return parseDat1Directory(head)
        } catch (e) {
            if (!(e instanceof RangeError) || head.length >= blob.size) {
                throw e
            }
            head = await bytesAt(blob, 0, Math.min(blob.size, head.length * 4))
        }
    }
}

function parseDat1Directory(buf: Uint8Array): DatEntry[] {
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
    let p = 0
    const u32 = () => {
        const v = view.getUint32(p, false)
        p += 4
        return v
    }
    const str = () => {
        const n = view.getUint8(p++)
        if (p + n > buf.length) {
            throw new RangeError('directory past the read window')
        }
        let s = ''
        for (let i = 0; i < n; i++) {
            s += String.fromCharCode(buf[p + i])
        }
        p += n
        return s
    }
    const dirCount = u32()
    p += 12 // unknown fields
    const dirs: string[] = []
    for (let i = 0; i < dirCount; i++) {
        dirs.push(str())
    }
    const entries: DatEntry[] = []
    for (const dir of dirs) {
        const fileCount = u32()
        p += 12
        for (let i = 0; i < fileCount; i++) {
            const name = str()
            const attributes = u32() // 0x20 stored, 0x40 LZSS
            const offset = u32()
            const unpackedSize = u32()
            const packedSize = u32()
            const prefix = dir === '.' ? '' : dir.replace(/\\/g, '/') + '/'
            entries.push({
                path: (prefix + name).toLowerCase(),
                compressed: (attributes & 0x40) !== 0 && packedSize !== 0,
                unpackedSize,
                packedSize: packedSize === 0 ? unpackedSize : packedSize,
                offset,
            })
        }
    }
    return entries
}

export async function readDat1Entry(blob: BlobLike, e: DatEntry): Promise<Uint8Array> {
    const data = await bytesAt(blob, e.offset, e.packedSize)
    return e.compressed ? unLzssBlocks(data, e.unpackedSize) : data
}

/** fallout1-ce lzss.cc lzssDecode over dfile's blocks: a 16-bit big-endian header per
 *  block, the high bit set for a stored block, 0 at the end; the 4 KiB ring buffer starts
 *  as spaces at 4078 for every compressed block. */
export function unLzssBlocks(src: Uint8Array, unpackedSize: number): Uint8Array {
    const out = new Uint8Array(unpackedSize)
    const ring = new Uint8Array(4096)
    let o = 0
    let i = 0
    while (i + 1 < src.length && o < unpackedSize) {
        const header = (src[i] << 8) | src[i + 1]
        i += 2
        if (header === 0) {
            break
        }
        if (header & 0x8000) {
            const n = header & 0x7fff
            out.set(src.subarray(i, i + n), o)
            i += n
            o += n
            continue
        }
        ring.fill(0x20)
        let r = 4078
        const end = i + header
        while (i < end && o < unpackedSize) {
            let flags = src[i++]
            for (let bit = 0; bit < 8 && i < end && o < unpackedSize; bit++, flags >>= 1) {
                if (flags & 1) {
                    const b = src[i++]
                    ring[r] = b
                    r = (r + 1) & 0xfff
                    out[o++] = b
                } else {
                    const low = src[i++]
                    const high = src[i++]
                    const offset = low | ((high & 0xf0) << 4)
                    const count = (high & 0x0f) + 3
                    for (let k = 0; k < count && o < unpackedSize; k++) {
                        const b = ring[(offset + k) & 0xfff]
                        ring[r] = b
                        r = (r + 1) & 0xfff
                        out[o++] = b
                    }
                }
            }
        }
    }
    if (o !== unpackedSize) {
        throw new Error(`LZSS: unpacked ${o} bytes, the archive says ${unpackedSize}`)
    }
    return out
}

// ---- both ----

export type DatKind = 'dat1' | 'dat2'

/** DAT2 has its archive size in its last 4 bytes; a DAT1 file starts with a small
 *  big-endian directory count. */
export async function datKind(blob: BlobLike): Promise<DatKind> {
    const tail = new DataView((await bytesAt(blob, blob.size - 4, 4)).buffer)
    return tail.getInt32(0, true) === blob.size ? 'dat2' : 'dat1'
}

/** Lays an archive over `fs` (a later call wins, as CE's patch order). Returns the entry count. */
export async function mountDat(fs: SourceFS, blob: BlobLike): Promise<number> {
    const kind = await datKind(blob)
    const entries = kind === 'dat2' ? await readDat2(blob) : await readDat1(blob)
    const readEntry = kind === 'dat2' ? readDat2Entry : readDat1Entry
    for (const e of entries) {
        const read: Reader = () => readEntry(blob, e)
        fs.set(e.path, read)
    }
    return entries.length
}
