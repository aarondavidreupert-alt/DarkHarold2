// A Fallout 2 DAT2 archive reader for the checkers (read only; the pipeline's own reader is
// tools/dat2.py). DAT2, as CE dfile.cc dbaseOpen reads it: the last 8 bytes are the directory size
// and the archive size (little-endian); the directory holds the file count, then per file the name
// length, the name, a compressed byte, the unpacked size, the packed size and the offset. A
// compressed entry is a zlib stream (dfile.cc dfileReadCompressed: inflate).
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

/** The default master.dat of a Steam install (DH2_MASTER_DAT overrides). */
export function masterDatPath() {
    const env = process.env.DH2_MASTER_DAT
    if (env) {
        return env
    }
    for (const dir of [
        'C:/Program Files (x86)/Steam/steamapps/common/Fallout 2',
        'C:/Program Files/Steam/steamapps/common/Fallout 2',
        path.join(process.env.HOME ?? '', '.steam/steam/steamapps/common/Fallout 2'),
    ]) {
        const p = path.join(dir, 'master.dat')
        if (fs.existsSync(p)) {
            return p
        }
    }
    return null
}

/** Open a DAT2 archive: `{ names, has(name), read(name) }`, names lower case with `/`. */
export function openDat(file) {
    const fd = fs.openSync(file, 'r')
    const size = fs.fstatSync(fd).size
    const tail = Buffer.alloc(8)
    fs.readSync(fd, tail, 0, 8, size - 8)
    const treeSize = tail.readInt32LE(0)
    const archiveSize = tail.readInt32LE(4)
    const tree = Buffer.alloc(treeSize)
    fs.readSync(fd, tree, 0, treeSize, archiveSize - treeSize - 8)
    const count = tree.readInt32LE(0)
    const entries = new Map()
    let at = 4
    for (let i = 0; i < count; i++) {
        const len = tree.readInt32LE(at)
        at += 4
        const name = tree
            .toString('latin1', at, at + len)
            .replace(/\\/g, '/')
            .toLowerCase()
        at += len
        const compressed = tree[at] !== 0
        const unpacked = tree.readInt32LE(at + 1)
        const packed = tree.readInt32LE(at + 5)
        const offset = tree.readInt32LE(at + 9)
        at += 13
        entries.set(name, { compressed, unpacked, packed, offset })
    }
    return {
        names: [...entries.keys()],
        has: (name) => entries.has(name.toLowerCase()),
        read(name) {
            const e = entries.get(name.toLowerCase())
            if (!e) {
                return null
            }
            const buf = Buffer.alloc(e.compressed ? e.packed : e.unpacked)
            fs.readSync(fd, buf, 0, buf.length, e.offset)
            return e.compressed ? zlib.inflateSync(buf) : buf
        },
        close: () => fs.closeSync(fd),
    }
}

/** A .msg file's entries: id → text (CE message.cc messageListLoad: {id}{sound}{text}). */
export function parseMsg(buf) {
    const out = new Map()
    const text = buf.toString('latin1')
    for (const m of text.matchAll(/\{(\d+)\}\s*\{[^}]*\}\s*\{([^}]*)\}/g)) {
        out.set(Number(m[1]), m[2])
    }
    return out
}
