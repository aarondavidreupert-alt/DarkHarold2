// Browser import: the service worker that serves the imported game files.
//
// sw.js (the project root, so its scope covers play.html and every asset path) loads this
// file with importScripts. A same-origin GET / HEAD whose path is in the import
// (OPFS dh2import/<path>, opfs.ts) is answered from there; everything else — the engine's
// own js/, lut/color_*.json, a file the import does not have — goes to the network as
// before. So assetUrl() (src/modAssets.ts), the getFile* helpers (src/util.ts), <img>,
// CSS url() and the synchronous XHRs of fileCache.ts all load unchanged.
//
// A plain script (no import / export): a classic service worker runs in every browser,
// a module one not yet in all. Its own small types, as tsconfig has no WebWorker lib.
;(() => {
    const ROOT = 'dh2import'

    interface FetchEventLike {
        request: Request
        respondWith(r: Promise<Response>): void
        waitUntil(p: Promise<unknown>): void
    }
    interface SwScope {
        registration: { scope: string }
        clients: { claim(): Promise<void> }
        skipWaiting(): Promise<void>
        addEventListener(type: string, listener: (event: FetchEventLike) => void): void
    }
    const sw = self as unknown as SwScope

    const TYPES: Record<string, string> = {
        png: 'image/png',
        json: 'application/json',
        txt: 'text/plain; charset=iso-8859-1',
        msg: 'text/plain; charset=iso-8859-1',
        lst: 'text/plain; charset=iso-8859-1',
        cfg: 'text/plain; charset=iso-8859-1',
        wav: 'audio/wav',
        mp3: 'audio/mpeg',
        webm: 'video/webm',
        woff: 'font/woff',
        lua: 'text/plain; charset=utf-8',
    }

    let rootDir: Promise<FileSystemDirectoryHandle | null> | null = null
    let stamp = ''

    function root(): Promise<FileSystemDirectoryHandle | null> {
        if (!rootDir) {
            rootDir = (async () => {
                try {
                    const opfs = await navigator.storage.getDirectory()
                    const dir = await opfs.getDirectoryHandle(ROOT)
                    const manifest = JSON.parse(await (await (await dir.getFileHandle('import.json')).getFile()).text())
                    stamp = new Date(manifest.date).toUTCString()
                    return dir
                } catch {
                    return null // nothing imported (yet): every request goes to the network
                }
            })()
        }
        return rootDir
    }

    async function lookup(path: string): Promise<File | null> {
        const dir = await root()
        if (!dir || !path || path === 'import.json') {
            return null
        }
        const parts = path.toLowerCase().split('/')
        let d = dir
        try {
            for (const p of parts.slice(0, -1)) {
                d = await d.getDirectoryHandle(p)
            }
            return await (await d.getFileHandle(parts[parts.length - 1])).getFile()
        } catch {
            return null
        }
    }

    async function serve(request: Request, path: string): Promise<Response> {
        const file = await lookup(path)
        if (!file) {
            return fetch(request)
        }
        const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
        const headers = {
            'Content-Type': TYPES[ext] ?? 'application/octet-stream',
            'Content-Length': String(file.size),
            'Last-Modified': stamp,
            'X-DH2-Import': '1',
        }
        return new Response(request.method === 'HEAD' ? null : file, { status: 200, headers })
    }

    sw.addEventListener('install', () => {
        void sw.skipWaiting()
    })
    sw.addEventListener('activate', (event) => {
        event.waitUntil(sw.clients.claim())
    })
    sw.addEventListener('message', () => {
        rootDir = null // the import page finished or cleared an import: look again
    })
    sw.addEventListener('fetch', (event) => {
        const request = event.request
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            return
        }
        const url = new URL(request.url)
        const scope = new URL(sw.registration.scope)
        if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) {
            return
        }
        const path = decodeURIComponent(url.pathname.slice(scope.pathname.length))
        // only the folders the import writes; the engine's code never comes from OPFS
        if (!/^(art|proto|maps|lut|data|audio|fallout2\.cfg)/.test(path)) {
            return
        }
        event.respondWith(serve(request, path))
    })
})()
