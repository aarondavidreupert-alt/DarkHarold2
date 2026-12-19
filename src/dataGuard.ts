// play.html guard: is there game data to boot with? (wiki/browser_import_plan.md §3)
//
// The data comes from the Python pipeline (tools/setup.py writes art/imageMap.json into the
// project) or from the browser import (import.html → OPFS dh2import/, served by the service
// worker sw.js → import/swServe.ts). The worker serves only a page it controls: the first
// visit after an import may not be controlled yet, and a hard reload (Ctrl+Shift+R) bypasses
// it for that load. Then the page reloads once, under the worker. With no data at all, the
// page says where to get it instead of booting into a stream of 404s.
//
// Cost with the pipeline's data: one HEAD request (and, on a page the worker does not
// control, one OPFS look-up beside it).

import { IMPORT_MANIFEST, IMPORT_ROOT } from './import/opfs.js'
import { dbg, dbgWarn } from './logger.js'
import { assetUrl } from './modAssets.js'

/** tools/setup.py always writes it (export_images); the import too (import/images.ts). */
const PROBE = 'art/imageMap.json'
/** sessionStorage: this page already reloaded once to come under the service worker. */
const RELOAD_FLAG = 'dh2.importReload'

async function probe(): Promise<boolean> {
    try {
        const r = await fetch(assetUrl(PROBE), { method: 'HEAD', cache: 'no-cache' })
        return r.ok
    } catch {
        return false
    }
}

/** Whether the browser import finished (its manifest is written last, import/opfs.ts). */
async function importExists(): Promise<boolean> {
    try {
        const root = await navigator.storage.getDirectory()
        const dir = await root.getDirectoryHandle(IMPORT_ROOT)
        await dir.getFileHandle(IMPORT_MANIFEST)
        return true
    } catch {
        return false // no OPFS, or nothing imported
    }
}

/** The page comes under the service worker on its next load: register it (import.html did,
 *  unless the registration is gone) and wait until it is active. */
async function awaitServiceWorker(): Promise<boolean> {
    try {
        await navigator.serviceWorker.register('sw.js')
        await Promise.race([
            navigator.serviceWorker.ready,
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 10000)),
        ])
        return true
    } catch (e) {
        dbgWarn('load', `the service worker for the browser import did not start (${e})`)
        return false
    }
}

function showNoData(reason: string): void {
    const box = document.createElement('div')
    box.id = 'noGameData'
    box.style.cssText =
        'position:fixed;inset:0;z-index:1000;background:#111;color:#3cf800;font:14px/1.5 monospace;' +
        'padding:3em;overflow:auto'
    box.innerHTML =
        '<h2>No game data</h2>' +
        `<p>${reason}</p>` +
        '<p>DarkHarold2 needs the files of your own Fallout 2 install.</p>' +
        '<ul>' +
        '<li><a href="import.html" style="color:#fff">Import them in this browser</a>: drop master.dat, ' +
        'critter.dat and patch000.dat on import.html. Nothing is uploaded.</li>' +
        '<li>Or run the Python pipeline: <code>pipenv run python tools/setup.py /path/to/Fallout2/</code> ' +
        '(see README.md).</li>' +
        '</ul>'
    document.body.appendChild(box)
}

/** True: boot. False: the page reloads, or shows how to get game data; do not boot. */
export async function checkGameData(): Promise<boolean> {
    const sw = 'serviceWorker' in navigator ? navigator.serviceWorker : null
    const controlled = !!sw?.controller
    if (controlled) {
        sessionStorage.removeItem(RELOAD_FLAG)
        // the worker answers the probe from the import, else the network does
        if (await probe()) {
            return true
        }
        showNoData('Neither the browser import nor the pipeline has the game files (art/imageMap.json).')
        return false
    }
    const [pipeline, imported] = await Promise.all([probe(), sw ? importExists() : Promise.resolve(false)])
    if (imported && sw) {
        if (!sessionStorage.getItem(RELOAD_FLAG)) {
            // first visit after the import, or a hard reload: load again, under the worker
            dbg('load', 'browser import present but the page is not under its service worker: reloading')
            if (await awaitServiceWorker()) {
                sessionStorage.setItem(RELOAD_FLAG, '1')
                location.reload()
                return false
            }
        } else {
            sessionStorage.removeItem(RELOAD_FLAG)
            dbgWarn('load', 'reloaded for the browser import, still not under its service worker')
        }
    }
    if (pipeline) {
        return true
    }
    showNoData(
        imported
            ? 'A browser import exists, but its service worker does not serve this page. Reload, or import again.'
            : 'No game files were found: neither a browser import nor the files of the Python pipeline.',
    )
    return false
}
