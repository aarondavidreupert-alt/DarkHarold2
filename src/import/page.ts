// Browser import page (import.html): the player drops their own game files, a worker
// converts them into the browser's private storage (OPFS), and play.html then loads them
// through the service worker (sw.js → swServe.ts). Nothing is uploaded.
// wiki/browser_import_plan.md.

import { clearImport, readManifest, ImportManifest } from './opfs.js'
import type { StartMessage, WorkerMessage } from './worker.js'

interface Picked {
    archives: File[]
    loose: { name: string; file: File }[]
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const picked: Picked = { archives: [], loose: [] }

function log(line: string): void {
    const el = $('log')
    el.textContent += line + '\n'
    el.scrollTop = el.scrollHeight
}

/** CE game.cc gameInit / sfall LoadOrder: master.dat, critter.dat, then patch000.dat …
 *  (a later one wins); the F1 demo has Falldemo.dat alone. */
function archiveRank(name: string): number {
    const n = name.toLowerCase()
    if (n === 'master.dat' || n === 'falldemo.dat') {
        return 0
    }
    if (n === 'critter.dat') {
        return 1
    }
    const patch = /^patch(\d{3})\.dat$/.exec(n)
    return patch ? 2 + Number(patch[1]) : 1000
}

/** A dropped file at `path` (relative to what was dropped) → an archive, a loose data file,
 *  or nothing. The install's data/ folder lies over the archives (CE: the data folder is
 *  searched first); its sound/music folder is copied as setup.py copy_music does, and sfall's
 *  ddraw.ini (the install folder's, not one in data/ or mods/) into data/ as setup.py
 *  extract_dats does (sfallIni.ts reads data/ddraw.ini). */
function classify(path: string, file: File): void {
    const p = path.replace(/\\/g, '/').toLowerCase()
    const base = p.slice(p.lastIndexOf('/') + 1)
    if (/\.dat$/.test(base) && !p.includes('/data/') && !p.startsWith('data/') && !p.includes('/mods/')) {
        if (base === 'f2_res.dat' || base === 'sfall.dat') {
            return // SKIPPED_MOD_ARCHIVES in tools/setup.py
        }
        if (!picked.archives.some((a) => a.name.toLowerCase() === base)) {
            picked.archives.push(file)
        }
        return
    }
    if (base === 'ddraw.ini' && !/(?:^|\/)(?:data|mods)\//.test(p)) {
        picked.loose = picked.loose.filter((l) => l.name !== 'ddraw.ini')
        picked.loose.push({ name: 'ddraw.ini', file })
        return
    }
    const music = /(?:^|\/)sound\/music\/([^/]+\.acm)$/.exec(p)
    if (music && !/(?:^|\/)data\//.test(p)) {
        picked.loose.push({ name: `sound/music/${music[1]}`, file })
        return
    }
    const data = /(?:^|\/)data\/(.+)$/.exec(p)
    if (data && !/\.(sav|bak|lnk|dat)$/.test(base)) {
        picked.loose.push({ name: data[1], file })
    }
}

async function walk(entry: FileSystemEntry, prefix: string): Promise<void> {
    if (entry.isFile) {
        const file = await new Promise<File>((ok, fail) => (entry as FileSystemFileEntry).file(ok, fail))
        classify(prefix + entry.name, file)
        return
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((ok, fail) => reader.readEntries(ok, fail))
        if (batch.length === 0) {
            break
        }
        for (const e of batch) {
            await walk(e, prefix + entry.name + '/')
        }
    }
}

function showPicked(): void {
    picked.archives.sort((a, b) => archiveRank(a.name) - archiveRank(b.name))
    const mb = (n: number) => (n / 1e6).toFixed(1) + ' MB'
    const lines = picked.archives.map((f) => `${f.name} (${mb(f.size)})`)
    if (picked.loose.length) {
        lines.push(`${picked.loose.length} loose files (${mb(picked.loose.reduce((n, l) => n + l.file.size, 0))})`)
    }
    $('picked').textContent = lines.length ? lines.join('\n') : 'nothing yet'
    const ready = picked.archives.some((a) => /^(master|falldemo)\.dat$/i.test(a.name))
    $<HTMLButtonElement>('start').disabled = !ready
}

function showManifest(m: ImportManifest | null): void {
    const el = $('state')
    if (!m) {
        el.textContent = 'No game imported in this browser.'
        $<HTMLAnchorElement>('play').hidden = true
        return
    }
    el.textContent = `Imported ${new Date(m.date).toLocaleString()}: ${m.files} files, ${(m.bytes / 1e6).toFixed(0)} MB from ${m.sources
        .filter((s) => /\.dat$/i.test(s.name))
        .map((s) => s.name)
        .join(', ')}`
    $<HTMLAnchorElement>('play').hidden = false
}

async function showStorage(): Promise<void> {
    const est = await navigator.storage.estimate()
    const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false
    $('storage').textContent =
        `Browser storage: ${((est.usage ?? 0) / 1e6).toFixed(0)} MB used of ${((est.quota ?? 0) / 1e9).toFixed(1)} GB${persisted ? ' (persistent)' : ''}`
}

async function notifyServiceWorker(): Promise<void> {
    const reg = await navigator.serviceWorker.ready
    reg.active?.postMessage('reload')
}

function start(): void {
    const worker = new Worker('js/import/worker.js', { type: 'module' })
    const maps = $<HTMLInputElement>('maps').value.trim()
    const msg: StartMessage = {
        type: 'start',
        game: 'dh2',
        archives: picked.archives,
        loose: picked.loose,
        audio: $<HTMLInputElement>('audio').checked,
        maps: maps ? maps.split(/[\s,]+/) : undefined,
    }
    $<HTMLButtonElement>('start').disabled = true
    const t0 = performance.now()
    worker.onmessage = async (e: MessageEvent<WorkerMessage>) => {
        const m = e.data
        if (m.type === 'progress') {
            $('progress').textContent = `${m.stage}: ${m.done} / ${m.total} ${m.label}`
            $<HTMLProgressElement>('bar').value = m.total ? m.done / m.total : 0
        } else if (m.type === 'log') {
            log(m.line)
        } else if (m.type === 'done') {
            log(`done in ${((performance.now() - t0) / 1000).toFixed(1)} s (page clock)`)
            $('progress').textContent = 'done'
            worker.terminate()
            showManifest(m.manifest)
            await notifyServiceWorker()
            await showStorage()
            ;(window as unknown as { dh2ImportResult: ImportManifest }).dh2ImportResult = m.manifest
        } else {
            log('ERROR ' + m.message)
            worker.terminate()
            $<HTMLButtonElement>('start').disabled = false
        }
    }
    worker.postMessage(msg)
}

async function init(): Promise<void> {
    if (!('serviceWorker' in navigator) || !navigator.storage?.getDirectory) {
        $('state').textContent =
            'This browser has no service workers or no private file system (OPFS): the import needs both.'
        return
    }
    await navigator.serviceWorker.register('sw.js')
    if (navigator.storage.persist) {
        void navigator.storage.persist() // ask that the browser does not evict the import
    }
    showManifest(await readManifest())
    await showStorage()
    showPicked()

    const drop = $('drop')
    drop.addEventListener('dragover', (e) => {
        e.preventDefault()
        drop.classList.add('over')
    })
    drop.addEventListener('dragleave', () => drop.classList.remove('over'))
    drop.addEventListener('drop', async (e) => {
        e.preventDefault()
        drop.classList.remove('over')
        const entries = Array.from(e.dataTransfer?.items ?? [])
            .map((i) => i.webkitGetAsEntry())
            .filter((x): x is FileSystemEntry => x !== null)
        for (const entry of entries) {
            await walk(entry, '')
        }
        showPicked()
    })
    const fromInput = (input: HTMLInputElement) => {
        for (const f of Array.from(input.files ?? [])) {
            classify(f.webkitRelativePath || f.name, f)
        }
        showPicked()
    }
    $<HTMLInputElement>('files').addEventListener('change', (e) => fromInput(e.target as HTMLInputElement))
    $<HTMLInputElement>('folder').addEventListener('change', (e) => fromInput(e.target as HTMLInputElement))
    // test aid (the automated browser cannot drop files): import.html#src=a/master.dat,a/critter.dat
    // fetches same-origin files and treats them as dropped; #autostart begins the import
    const srcList = /src=([^&]*)/.exec(location.hash)
    if (srcList) {
        for (const url of decodeURIComponent(srcList[1]).split(',')) {
            const blob = await (await fetch(url)).blob()
            classify(url, new File([blob], url.slice(url.lastIndexOf('/') + 1)))
        }
        showPicked()
    }
    $('start').addEventListener('click', start)
    if (srcList && location.hash.includes('autostart')) {
        start()
    }
    $('clear').addEventListener('click', async () => {
        await clearImport()
        await notifyServiceWorker()
        picked.archives = []
        picked.loose = []
        showPicked()
        showManifest(null)
        await showStorage()
        log('import deleted')
    })
}

void init()
