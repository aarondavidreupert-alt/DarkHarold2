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
    script?: string | null // the map script (mapLoader.ts: undefined = the map's own name)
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

/** What a .int reads by script number with constant arguments (a push is op 0xc001 + a big-endian
 *  int32), which the engine then loads synchronously:
 *  - `scripts`: create_object_sid (op 0x80b7, vmBridge.ts) with a constant sid pushed last — the car
 *    and its trunk a town's map script creates (create_object_sid PID_DRIVABLE_CAR, …, 304);
 *  - `messages`: message_str (op 0x8105) with a constant list and number — another script's .msg
 *    (g_mstr: SCRIPT_GENERIC; the door and container scripts' texts).
 *  A byte scan, not a decode: a false match only prefetches a file more; a computed number, or sid -1
 *  (the proto's script), is not found. */
function scannedScriptNames(bytes: Uint8Array): { scripts: string[]; messages: string[] } {
    const scripts: string[] = []
    const messages: string[] = []
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const name = (n: number, into: string[]) => {
        try {
            into.push(lookupScriptName(n)) // the 1-based scripts.lst number (Obj.loadScript, getScriptMessage)
        } catch {
            // not a script number
        }
    }
    for (let i = 12; i + 2 <= bytes.length; i++) {
        if (bytes[i] === 0x80 && bytes[i + 1] === 0xb7 && data.getUint16(i - 6) === 0xc001) {
            name(data.getInt32(i - 4), scripts)
        } else if (
            bytes[i] === 0x81 &&
            bytes[i + 1] === 0x05 &&
            data.getUint16(i - 6) === 0xc001 &&
            data.getUint16(i - 12) === 0xc001
        ) {
            name(data.getInt32(i - 10), messages)
        }
    }
    return { scripts, messages }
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
    // the map script as mapLoader.ts loads it: the random desert maps run rnddsrt, not desert1
    const mapScript = map.script === undefined ? mapName : map.script
    if (mapScript) {
        names.add(mapScript)
        await prefetchAssets([scriptFile(mapScript)])
    }
    const msgFile = (n: string) => `data/text/english/dialog/${n.toLowerCase()}.msg`
    await prefetchAssets([...[...names].map(scriptFile), ...[...names].map(msgFile)])
    // the scripts of the objects these scripts create while the map runs and the other scripts'
    // messages they show (the .int backend; the .lua one is not scanned), else one synchronous
    // request each
    if (Config.scripting.backend !== 'lua') {
        const created = new Set<string>()
        const messages = new Set<string>()
        const scan = (list: Iterable<string>) => {
            for (const name of list) {
                const file = prefetched(scriptFile(name))
                if (file?.status === 200) {
                    const found = scannedScriptNames(file.bytes)
                    found.scripts.filter((n) => !names.has(n)).forEach((n) => created.add(n))
                    found.messages.forEach((n) => messages.add(n))
                }
            }
        }
        scan(names)
        await prefetchAssets([...created].map(scriptFile))
        scan(created) // what the created objects' scripts show
        created.forEach((n) => messages.add(n))
        await prefetchAssets([...messages].map(msgFile))
        created.forEach((n) => names.add(n))
    }
    dbg('map', `[prefetch] ${mapName}: ${names.size} scripts in ${Math.round(performance.now() - started)} ms`)
}
