// Fetch what loading a map reads synchronously — its JSON, image list, map variables and the
// scripts of the map, its spatials and its objects, with their dialog .msg files — before
// GameMap.loadMap runs, so the load finds them in memory (fileCache.ts) instead of blocking on
// one request per file (wiki/code_quality.md Q13). loadMap itself is unchanged and still works without it.

import { Config } from '../config.js'
import { lookupScriptName } from '../data.js'
import { prefetched } from '../fileCache.js'
import { dbg } from '../logger.js'
import { loadPRO } from '../pro.js'
import { getFileJSON, prefetchAssets } from '../util.js'

/** The parts of a map JSON object (tools/fomap.py) that name its script. */
interface MapObjectJSON {
    pid: number
    pidID: number
    script?: string
    inventory?: MapObjectJSON[]
}
interface MapJSON {
    levels?: { objects?: MapObjectJSON[]; spatials?: { script?: string }[] }[]
}

/** The file a script's name loads from on the running backend (scripting.ts loadScript /
 *  loadLuaScript). */
function scriptFile(name: string): string {
    return `data/scripts/${name.toLowerCase()}.${Config.scripting.backend === 'lua' ? 'lua' : 'int'}`
}

/** The script of a map object as Obj.loadScript finds it: its own, else its proto's. */
function objectScriptName(mobj: MapObjectJSON): string | null {
    if (mobj.script) {
        return mobj.script
    }
    const pro = loadPRO(mobj.pid, mobj.pidID)
    const sid = pro?.extra?.scriptPID ?? pro?.extra?.scriptID ?? -1
    if (sid < 0) {
        return null
    }
    try {
        return lookupScriptName((sid & 0xffff) + 1)
    } catch {
        return null
    }
}

/** The scripts a .int gives the objects it creates: create_object_sid (op 0x80b7, vmBridge.ts) with a
 *  constant sid pushed last (op 0xc001 + a big-endian int32) — the car and its trunk a town's map
 *  script creates (create_object_sid PID_DRIVABLE_CAR, …, 304), which Obj.loadScript then loads
 *  synchronously. A byte scan, not a decode: a false match only prefetches a file more; a sid that
 *  is computed, or -1 (the proto's script), is not found. */
function createdScriptNames(bytes: Uint8Array): string[] {
    const names: string[] = []
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    for (let i = 6; i + 2 <= bytes.length; i++) {
        if (bytes[i] !== 0x80 || bytes[i + 1] !== 0xb7 || data.getUint16(i - 6) !== 0xc001) {
            continue
        }
        const sid = data.getInt32(i - 4)
        try {
            names.push(lookupScriptName(sid)) // Obj.loadScript(sid): the 1-based scripts.lst number
        } catch {
            // not a script number
        }
    }
    return names
}

export async function prefetchMap(mapName: string): Promise<void> {
    const started = performance.now()
    await prefetchAssets([
        'maps/' + mapName + '.json',
        'maps/' + mapName + '.images.json',
        'data/maps/' + mapName.toLowerCase() + '.mvars.json',
        scriptFile(mapName),
    ])
    let map: MapJSON
    try {
        map = getFileJSON('maps/' + mapName + '.json')
    } catch {
        return // loadMap reports it
    }
    const names = new Set<string>()
    const visit = (mobj: MapObjectJSON) => {
        const name = objectScriptName(mobj)
        if (name) {
            names.add(name)
        }
        for (const item of mobj.inventory ?? []) {
            visit(item)
        }
    }
    for (const level of map.levels ?? []) {
        for (const mobj of level.objects ?? []) {
            visit(mobj)
        }
        for (const spatial of level.spatials ?? []) {
            if (spatial.script) {
                names.add(spatial.script)
            }
        }
    }
    // each script's messages (scripting.ts loadMessageFile, on its first message_str / float /
    // dialogue): a script without a .msg costs one 404 here, a synchronous request otherwise — which
    // the browser import's service worker would not answer (wiki/browser_import_plan.md)
    names.add(mapName)
    const msgFile = (n: string) => `data/text/english/dialog/${n.toLowerCase()}.msg`
    await prefetchAssets([...[...names].map(scriptFile), ...[...names].map(msgFile)])
    // the scripts of the objects these scripts create while the map runs (the .int backend; the
    // .lua one is not scanned), else one synchronous request each
    if (Config.scripting.backend !== 'lua') {
        const created = new Set<string>()
        for (const name of names) {
            const file = prefetched(scriptFile(name))
            if (file?.status === 200) {
                for (const n of createdScriptNames(file.bytes)) {
                    if (!names.has(n)) {
                        created.add(n)
                    }
                }
            }
        }
        await prefetchAssets([...[...created].map(scriptFile), ...[...created].map(msgFile)])
        created.forEach((n) => names.add(n))
    }
    dbg('map', `[prefetch] ${mapName}: ${names.size} scripts in ${Math.round(performance.now() - started)} ms`)
}
