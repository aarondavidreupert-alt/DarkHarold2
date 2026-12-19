// Browser import (wiki/browser_import_plan.md): the files the converters read and write.
//
// SourceFS is the merged view of the player's own game files, as tools/setup.py
// extract_dats lays them out in data/: master.dat, then critter.dat, then patch000.dat …
// on top (a later archive wins, CE game.cc gameInit / db.cc), plus loose files the player
// dropped (data/sound/music/*.acm). Paths are lower case with forward slashes, relative to
// data/ ("art/critters/hmjmpsaa.frm", "scripts/obj_dude.int").
//
// Sink takes the converter output under its project path ("art/critters/hmjmpsaa.png",
// "proto/pro.json", "data/scripts/obj_dude.int"): OPFS in the browser (opfs.ts), a folder
// or a memory map in the Node checks.
//
// Nothing here imports game or DOM code: the converters run in a worker, the page and Node.

/** A byte source a DAT reader can slice: a browser File / Blob, Node's fs.openAsBlob. */
export interface BlobLike {
    readonly size: number
    slice(start?: number, end?: number): { arrayBuffer(): Promise<ArrayBuffer> }
}

export type Reader = () => Promise<Uint8Array>

export function normalizePath(path: string): string {
    return path
        .replace(/\\/g, '/')
        .replace(/^\.?\//, '')
        .toLowerCase()
}

export class SourceFS {
    private files = new Map<string, Reader>()

    /** Adds or replaces a file (a later layer wins). */
    set(path: string, read: Reader): void {
        this.files.set(normalizePath(path), read)
    }

    has(path: string): boolean {
        return this.files.has(normalizePath(path))
    }

    async read(path: string): Promise<Uint8Array> {
        const r = this.files.get(normalizePath(path))
        if (!r) {
            throw new Error(`not in the game files: ${path}`)
        }
        return r()
    }

    /** read(), or null when the file is missing. */
    async tryRead(path: string): Promise<Uint8Array | null> {
        const r = this.files.get(normalizePath(path))
        return r ? r() : null
    }

    /** latin-1 text (the game's .msg, .txt, .lst, .gam files). */
    async readText(path: string): Promise<string> {
        return latin1(await this.read(path))
    }

    /** Every path matching `pattern`, sorted. */
    list(pattern: RegExp): string[] {
        return Array.from(this.files.keys())
            .filter((p) => pattern.test(p))
            .sort()
    }

    get size(): number {
        return this.files.size
    }
}

export interface Sink {
    write(path: string, data: Uint8Array | string): Promise<void>
}

/** A Sink that keeps everything in memory (tests, the Node check). */
export class MemorySink implements Sink {
    readonly files = new Map<string, Uint8Array | string>()
    async write(path: string, data: Uint8Array | string): Promise<void> {
        this.files.set(path, data)
    }
}

export function latin1(bytes: Uint8Array): string {
    let s = ''
    for (let i = 0; i < bytes.length; i += 8192) {
        s += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 8192)))
    }
    return s
}

/** Python's json.dump(..., separators default) spacing is not needed: the engine parses JSON. */
export function json(value: unknown): string {
    return JSON.stringify(value)
}
