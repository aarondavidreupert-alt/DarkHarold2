// Browser import: the converted files in the Origin Private File System (OPFS).
//
// Everything lives under one folder, IMPORT_ROOT/<path> (the project path the engine asks
// for: "art/critters/hmjmpsaa.png", "data/scripts/obj_dude.int"), plus IMPORT_ROOT/
// import.json (what was imported, when, from which files). The service worker
// (swServe.ts) answers the engine's requests from here; nothing leaves the browser.
//
// The worker writes with createSyncAccessHandle (dedicated workers only; Chrome 102,
// Firefox 111, Safari 15.2) — the fast path for tens of thousands of files.

import { Sink } from './vfs.js'

export const IMPORT_ROOT = 'dh2import'
export const IMPORT_MANIFEST = 'import.json'

export interface ImportManifest {
    game: string // 'dh2' (Fallout 2); 'dh1' / 'dh1demo' later
    date: string // ISO time of the import: the service worker's Last-Modified
    sources: { name: string; size: number }[]
    stages: { name: string; ms: number; files: number; bytes: number }[]
    files: number
    bytes: number
}

/** The minimal slice of the OPFS API the importer uses (lib.dom of TS 6 has it; kept
 *  local so the worker and the service worker share one shape). */
interface SyncHandle {
    write(buffer: Uint8Array, options?: { at?: number }): number
    truncate(size: number): void
    flush(): void
    close(): void
}

type Dir = FileSystemDirectoryHandle

export async function importRoot(create = true): Promise<Dir | null> {
    const root = await navigator.storage.getDirectory()
    try {
        return await root.getDirectoryHandle(IMPORT_ROOT, { create })
    } catch {
        return null
    }
}

/** Deletes the whole import. */
export async function clearImport(): Promise<void> {
    const root = await navigator.storage.getDirectory()
    try {
        await root.removeEntry(IMPORT_ROOT, { recursive: true })
    } catch {
        // nothing imported
    }
}

export async function readManifest(): Promise<ImportManifest | null> {
    const dir = await importRoot(false)
    if (!dir) {
        return null
    }
    try {
        const file = await (await dir.getFileHandle(IMPORT_MANIFEST)).getFile()
        return JSON.parse(await file.text()) as ImportManifest
    } catch {
        return null
    }
}

const encoder = new TextEncoder()

/** A Sink into OPFS; counts what it writes. */
export class OpfsSink implements Sink {
    files = 0
    bytes = 0
    private dirs = new Map<string, Promise<Dir>>()

    constructor(private root: Dir) {}

    private dir(path: string): Promise<Dir> {
        let d = this.dirs.get(path)
        if (!d) {
            const slash = path.lastIndexOf('/')
            d =
                slash < 0
                    ? this.root.getDirectoryHandle(path, { create: true })
                    : this.dir(path.slice(0, slash)).then((parent) =>
                          parent.getDirectoryHandle(path.slice(slash + 1), { create: true }),
                      )
            this.dirs.set(path, d)
        }
        return d
    }

    async write(path: string, data: Uint8Array | string): Promise<void> {
        // OPFS names are case-sensitive; the engine asks for "art/imageMap.json" and the game
        // for "ART/INTRFACE/…": every name is stored lower case, swServe.ts looks up lower case
        path = path.toLowerCase()
        const bytes = typeof data === 'string' ? encoder.encode(data) : data
        const slash = path.lastIndexOf('/')
        const dir = slash < 0 ? this.root : await this.dir(path.slice(0, slash))
        const handle = await dir.getFileHandle(path.slice(slash + 1), { create: true })
        const create = (handle as unknown as { createSyncAccessHandle?: () => Promise<SyncHandle> })
            .createSyncAccessHandle
        if (create) {
            const access = await create.call(handle)
            try {
                access.truncate(0)
                access.write(bytes, { at: 0 })
                access.flush()
            } finally {
                access.close()
            }
        } else {
            // the page (no sync handles outside a worker)
            const w = await handle.createWritable()
            await w.write(bytes as BlobPart)
            await w.close()
        }
        this.files++
        this.bytes += bytes.length
    }
}
