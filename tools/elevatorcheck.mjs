// npm run elevatorcheck — the elevators against fallout2-ce. For every elevator stub on the maps
// (scenery 0x200050D) and every floor of its type (Fallout 2's elevator scripts, ZSElev01 / ZSElev02,
// all ask metarule(METARULE_ELEVATOR, −1): the stub gives the type), dh2check.elevatorTry
// (src/elevatorcheck.ts) puts the dude there, runs the request and presses the floor's button.
// Expected, per CE:
//   scripts.cc scriptsRequestElevator: the first stub in the 10×10 tiles from (−5, −5) around the
//     script's object (rows, then columns; the elevation's object list in order) gives the type and
//     the level, else the type asked and gElevation;
//   elevator.cc elevatorSelectLevel: the start floor (the map's first floor shifts the level when the
//     floor that many on is used — reading on into the next type's row —, Sierra 2 / Military Base
//     step back, past 3 three come off); a floor other than the start plays
//     gElevatorSoundEffects[floors − 2][floors travelled];
//   scripts.cc scriptsHandleRequests: the floor's map, elevation and tile; on the same map and
//     elevation the dude is only placed (ROTATION_SE, _obj_attempt_placement); else the first
//     elevator door (0x2000099, 0x20001A5, 0x20001D6) within 4 hexes of him on his elevation is
//     shut first, and he goes to the other elevation (ROTATION_SE) or by a map transition (the map,
//     elevation, tile, ROTATION_SE).
//
//   node tools/elevatorcheck.mjs [--maps a,b] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { tileDistance } from './burstcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

export const STUB_PID = 0x200050d
export const DOOR_PIDS = [0x2000099, 0x20001a5, 0x20001d6]
export const ROTATION_SE = 2
const LEVEL_MAX = 4
export const ELEVATOR_MILITARY_BASE_UPPER = 4
export const ELEVATOR_MILITARY_BASE_LOWER = 5
export const ELEVATOR_SIERRA_2 = 11

// elevator.cc gElevatorSoundEffects ("ERROR": no sound)
export const SOUNDS = [
    ['ELV1_1', 'ELV1_1', null, null],
    ['ELV1_2', 'ELV1_2', 'ELV1_1', null],
    ['ELV1_3', 'ELV1_3', 'ELV2_3', 'ELV1_1'],
]

/** gElevatorDescriptions[type][i], flat: rows of four, unused { 0, 0, -1 }. `table` is CE's rows. */
export function ceDescription(table, type, i) {
    const row = table[type + Math.floor(i / LEVEL_MAX)]
    return row?.[i % LEVEL_MAX] ?? { map: 0, elevation: 0, tile: -1 }
}

/** elevator.cc elevatorSelectLevel's start floor. */
export function ceStart(table, type, map, level) {
    let index
    for (index = 0; index < LEVEL_MAX; index++) {
        if (ceDescription(table, type, index).map === map) {
            break
        }
    }
    if (index < LEVEL_MAX && ceDescription(table, type, level + index).tile !== -1) {
        level += index
    }
    if (type === ELEVATOR_SIERRA_2) {
        if (level <= 2) {
            level -= 2
        } else {
            level -= 3
        }
    } else if (type === ELEVATOR_MILITARY_BASE_LOWER) {
        if (level >= 2) {
            level -= 2
        }
    } else if (type === ELEVATOR_MILITARY_BASE_UPPER && level === 4) {
        level -= 2
    }
    if (level > 3) {
        level -= 3
    }
    return level
}

/** scripts.cc scriptsRequestElevator's stub search: `objects` the elevation's, in list order. */
export function ceFindStub(objects, tile) {
    let t = tile - 200 * 5 - 5
    for (let y = -5; y < 5; y++) {
        for (let x = -5; x < 5; x++) {
            const stub = objects.find((o) => o.pid === STUB_PID && o.tile === t)
            if (stub) {
                return stub
            }
            t += 1
        }
        t += 200 - 10
    }
    return null
}

/** What CE does for a case: `r` DH2's result (its map id, doors before, whether the tile was taken). */
export function ceElevator(table, levels, c, r, objects) {
    const stub = ceFindStub(objects, c.stubTile >= 0 ? c.stubTile : c.dudeTile)
    const type = stub ? stub.type : c.type
    const level = stub ? stub.level : c.elevation
    const start = ceStart(table, type, r.mapID, level)
    const travelled = Math.abs(c.button - start)
    const sound = c.button !== start ? (SOUNDS[levels[type] - 2]?.[travelled] ?? null) : null
    const d = ceDescription(table, type, c.button)
    const out = { type, start, sound, transition: null, doorShut: null }
    if (d.map !== r.mapID) {
        out.transition = { mapID: d.map, tile: d.tile, level: d.elevation, rotation: ROTATION_SE }
    } else {
        out.elevation = d.elevation
        out.tile = d.tile
        out.rotation = ROTATION_SE
    }
    if (d.map !== r.mapID || d.elevation !== c.elevation) {
        const door = (r.doorsBefore ?? []).find((x) => tileDistance(x.tile, c.dudeTile) <= 4)
        out.doorShut = door ? door.tile : null
    }
    return out
}

export function compare(c, r, want) {
    const out = []
    const at = `${c.map} e${c.elevation} type ${want.type} button ${c.button + 1}`
    if (r.error) {
        return [{ key: 'error', text: `${at}: ${r.error.split('\n')[0]}` }]
    }
    if (r.start !== want.start) {
        out.push({ key: `start floor (type ${want.type})`, text: `${at}: CE ${want.start}, DH2 ${r.start}` })
    }
    if ((r.sound ?? '').toLowerCase() !== (want.sound ?? '').toLowerCase()) {
        out.push({ key: 'travel sound', text: `${at}: CE ${want.sound}, DH2 ${r.sound}` })
    }
    if (JSON.stringify(r.transition) !== JSON.stringify(want.transition)) {
        out.push({
            key: 'map transition',
            text: `${at}: CE ${JSON.stringify(want.transition)}, DH2 ${JSON.stringify(r.transition)}`,
        })
    }
    if (!want.transition) {
        if (r.elevation !== want.elevation) {
            out.push({ key: 'elevation', text: `${at}: CE ${want.elevation}, DH2 ${r.elevation}` })
        }
        if (!r.blocked && r.tile !== want.tile) {
            out.push({ key: 'tile', text: `${at}: CE ${want.tile}, DH2 ${r.tile}` })
        }
        if (r.rotation !== want.rotation) {
            out.push({ key: 'rotation', text: `${at}: CE ${want.rotation}, DH2 ${r.rotation}` })
        }
    }
    for (const before of r.doorsBefore ?? []) {
        const after = r.doorsAfter.find((x) => x.tile === before.tile)
        const shut = before.tile === want.doorShut
        const ok = shut ? !after.open && after.frame === 0 : after.open === before.open && after.frame === before.frame
        if (!ok) {
            out.push({
                key: shut ? 'door not shut' : 'door changed',
                text: `${at}: door at ${before.tile} (dude at ${c.dudeTile})`,
            })
        }
    }
    return out
}

async function main() {
    const args = process.argv.slice(2)
    const opt = (name, def) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : def
    }
    const root = path.join(here, '..')
    const data = dataDir(root, undefined)
    const { CE_ELEVATORS } = await import(pathToFileURL(path.join(root, 'js', 'ceElevators.js')).href)
    // CE's rows of four, from the compiled-in tables (elevator.cc gElevatorDescriptions / gElevatorLevels)
    const table = CE_ELEVATORS.map((e) =>
        [0, 1, 2, 3].map((k) =>
            e.buttons[k]
                ? { map: e.buttons[k].mapID, elevation: e.buttons[k].level, tile: e.buttons[k].tileNum }
                : { map: 0, elevation: 0, tile: -1 },
        ),
    )
    const levels = CE_ELEVATORS.map((e) => e.buttonCount)
    // the maps: their stubs, doors and objects per elevation
    const maps = new Map()
    for (const f of fs.readdirSync(path.join(data, 'maps')).filter((f) => f.endsWith('.json'))) {
        const m = JSON.parse(fs.readFileSync(path.join(data, 'maps', f), 'utf8'))
        const name = f.replace(/\.json$/, '')
        const objects = (m.levels ?? []).map((lv) =>
            (lv.objects ?? []).map((o) => ({
                pid: o.pid >>> 0,
                tile: o.position ? o.position.y * 200 + o.position.x : -1,
                type: o.extra?.type,
                level: o.extra?.level,
            })),
        )
        maps.set(name, { mapID: m.mapID, objects })
    }
    const only = opt('--maps') ? opt('--maps').split(',') : null
    const cases = new Map() // map → cases
    const add = (map, c) => {
        if (!cases.has(map)) {
            cases.set(map, [])
        }
        cases.get(map).push({ map, ...c })
    }
    for (const [name, m] of maps) {
        m.objects.forEach((objs, e) => {
            for (const s of objs.filter((o) => o.pid === STUB_PID)) {
                for (let b = 0; b < (levels[s.type] ?? 0); b++) {
                    add(name, { elevation: e, stubTile: s.tile, type: -1, button: b, dudeTile: s.tile + 1 })
                }
            }
        })
    }
    const t0 = Date.now()
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const port = Number(process.env.ELEVATORCHECK_PORT || 8181)
    const server = await startServer(root, data, port)
    const groups = new Map()
    const note = (key, text) => {
        if (!groups.has(key)) {
            groups.set(key, [])
        }
        groups.get(key).push(text)
    }
    let session = null
    let n = 0
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        for (const [map, cs] of cases) {
            if (only && !only.includes(map)) {
                continue
            }
            const r = await withTimeout(
                session.page.evaluate(([m, x]) => window.dh2check.elevatorTry(m, x), [map, cs]),
                600000,
                'elevatorTry ' + map,
            )
            if (typeof r === 'string') {
                note('map: ' + r, map)
                continue
            }
            for (const x of r) {
                const c = cs[x.case]
                n++
                const want = ceElevator(table, levels, c, x, maps.get(map).objects[c.elevation] ?? [])
                for (const f of compare(c, x, want)) {
                    note(f.key, f.text)
                }
            }
        }
    } finally {
        if (session) {
            await close(session.browser)
        }
        server.kill()
    }
    const keys = [...groups.keys()].sort()
    if (args.includes('--json')) {
        console.log(JSON.stringify(Object.fromEntries(keys.map((k) => [k, groups.get(k)])), null, 1))
    } else {
        for (const k of keys) {
            const g = groups.get(k)
            console.log(`${k}: ${g.length}× — ${g[0]}`)
            if (args.includes('--verbose')) {
                for (const x of g.slice(1, 6)) {
                    console.log(`    ${x}`)
                }
            }
        }
    }
    console.log(
        `elevatorcheck: ${n} button presses on ${only ? only.length : cases.size} maps in ${Math.round((Date.now() - t0) / 1000)} s, ${keys.length} groups differ`,
    )
    if (keys.length) {
        process.exitCode = 1
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => {
        console.error(e)
        process.exit(2)
    })
}
