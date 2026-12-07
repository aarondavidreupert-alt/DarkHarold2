// Map exits and elevators (DH2 tooling, `npm run exitcheck`): every way into a map — exit grids
// (CE map.cc mapSetTransition / mapHandleTransition), elevator buttons (CE elevator.cc, compiled in as
// src/ceElevators.ts), world map entrances (data/data/city.txt) and the maps' random start points
// (data/data/maps.txt) — must land on a map that exists, an elevation it has, a valid tile, a hex no
// object blocks (CE object.cc _obj_blocking_at) and not on another exit grid (it would send the
// player on at once).
//
//   node tools/exitcheck.mjs [--data <checkout>] [--json out] [--baseline file] [--update] [--verbose]

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { hexNeighbors } from '../js/geometry/hexGrid.js'
import { CE_ELEVATORS } from '../js/ceElevators.js'

const here = path.dirname(fileURLToPath(import.meta.url))

const OBJECT_HIDDEN = 0x1
const OBJECT_NO_BLOCK = 0x10
const OBJECT_MULTIHEX = 0x800
const BLOCKING_TYPES = new Set(['critter', 'scenery', 'wall'])

/** data/data/maps.txt: [{id, lookup, file, starts: [{elev, tile}]}] by map number. */
export function parseMapsTxt(text) {
    const maps = []
    let cur = null
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.replace(/;.*$/, '').trim()
        const head = /^\[Map (\d+)\]$/i.exec(line)
        if (head) {
            cur = { id: Number(head[1]), lookup: '', file: '', starts: [] }
            maps[cur.id] = cur
            continue
        }
        if (!cur) continue
        const kv = /^([\w]+)\s*=\s*(.*)$/.exec(line)
        if (!kv) continue
        const [, k, v] = kv
        if (k === 'lookup_name') cur.lookup = v.trim()
        else if (k === 'map_name') cur.file = v.trim().toLowerCase()
        else if (k.startsWith('random_start_point_')) {
            const m = /elev:\s*(-?\d+),\s*tile_num:\s*(-?\d+)/.exec(v)
            if (m) cur.starts.push({ elev: Number(m[1]), tile: Number(m[2]) })
        }
    }
    return maps
}

/** data/data/city.txt entrances: [{area, map (lookup name), elev, tile}] of the ones switched on. */
export function parseCityEntrances(text) {
    const out = []
    let area = ''
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.replace(/;.*$/, '').trim()
        const head = /^\[Area (\d+)\]$/i.exec(line)
        if (head) {
            area = head[1]
            continue
        }
        const m = /^entrance_\d+\s*=\s*(\w+)\s*,\s*-?\d+\s*,\s*-?\d+\s*,\s*([^,]+?)\s*,\s*(-?\d+)\s*,\s*(-?\d+)/i.exec(
            line,
        )
        if (m && m[1].toLowerCase() === 'on') out.push({ area, map: m[2], elev: Number(m[3]), tile: Number(m[4]) })
    }
    return out
}

const tileOf = (p) => p.y * 200 + p.x
const posOf = (t) => ({ x: t % 200, y: Math.floor(t / 200) })

/** Per elevation: blocking objects and exit grids by tile. */
function mapIndex(m) {
    return (m.levels ?? []).map((lv) => {
        const block = new Map()
        const multi = new Map()
        const exits = new Map()
        for (const o of lv.objects ?? []) {
            if (!o.position) continue
            const t = tileOf(o.position)
            if (o.type === 'misc' && o.extra?.exitMapID !== undefined) exits.set(t, o)
            const flags = Number(o.flags) || 0
            if (!BLOCKING_TYPES.has(o.type) || flags & OBJECT_HIDDEN || flags & OBJECT_NO_BLOCK) continue
            block.set(t, o)
            if (flags & OBJECT_MULTIHEX) multi.set(t, o)
        }
        return { block, multi, exits, hasTiles: Array.isArray(lv.tiles) ? lv.tiles.length > 0 : !!lv.tiles }
    })
}

/** CE _obj_blocking_at: an object on the hex, or a multi-hex object on a neighbour. */
function blocker(idx, tile) {
    const here = idx.block.get(tile)
    if (here) return here
    for (const n of hexNeighbors(posOf(tile))) {
        const o = idx.multi.get(tileOf(n))
        if (o) return o
    }
    return null
}

export function checkExits(dataRoot) {
    const findings = []
    const grids = [] // the exit grids to walk in the browser (--play)
    const add = (kind, key, text) => findings.push({ kind, key, text })
    const maps = parseMapsTxt(fs.readFileSync(path.join(dataRoot, 'data/data/maps.txt'), 'latin1'))
    const loaded = new Map()
    const load = (file) => {
        if (!loaded.has(file)) {
            let m = null
            try {
                m = JSON.parse(fs.readFileSync(path.join(dataRoot, 'maps', `${file}.json`), 'utf8'))
            } catch {
                // no such map
            }
            loaded.set(file, m ? { m, idx: mapIndex(m) } : null)
        }
        return loaded.get(file)
    }
    let ways = 0
    // a way into map `id` at elevation `elev`, tile `tile` (−1 / 0: the map's own start)
    const land = (from, id, elev, tile, placed = false) => {
        ways++
        const info = maps[id]
        if (!info) return add('map', `${from} → ${id}`, `${from}: map ${id} is not in maps.txt`)
        const dest = load(info.file)
        if (!dest) return add('map', `${from} → ${info.file}`, `${from}: maps/${info.file}.json is missing`)
        if (elev === -1 && tile > 0) {
            elev = dest.m.startElevation ?? 0 // a city.txt entrance with elevation −1
        }
        if (tile === -1 || tile === 0) {
            const p = dest.m.startPosition
            tile = p ? tileOf(p) : -1
            elev = dest.m.startElevation ?? 0
            from += ' (map start)'
        }
        const where = `${info.file} ${elev}:${tile}`
        if (elev < 0 || elev >= dest.idx.length || !dest.idx[elev].hasTiles) {
            return add('elev', `${from} → ${where}`, `${from}: ${info.file} has no elevation ${elev}`)
        }
        if (!(tile >= 0 && tile < 40000))
            return add('tile', `${from} → ${where}`, `${from}: tile ${tile} is off the grid`)
        const b = placed ? null : blocker(dest.idx[elev], tile)
        if (b)
            add('blocked', `${from} → ${where}`, `${from}: lands on ${where}, blocked by ${b.type} ${b.art ?? b.pid}`)
        if (dest.idx[elev].exits.has(tile))
            add('bounce', `${from} → ${where}`, `${from}: lands on an exit grid at ${where}`)
    }

    // exit grids
    for (const info of maps) {
        if (!info) continue
        const src = load(info.file)
        if (!src) continue
        ;(src.m.levels ?? []).forEach((lv, e) => {
            const seen = new Set()
            for (const o of lv.objects ?? []) {
                if (o.type !== 'misc' || o.extra?.exitMapID === undefined) continue
                const id = Number(o.extra.exitMapID)
                if (!(id > 0)) continue // −1 town map, −2 / 0 world map
                const elev = Number(o.extra.startingElevation) || 0
                const tile = Number(o.extra.startingPosition ?? -1)
                // one finding per grid strip (all its hexes share the destination)
                const k = `${id}:${elev}:${tile}`
                if (seen.has(k)) continue
                seen.add(k)
                // CE mapHandleTransition: the Modoc B&B (19) and the Squat A (37) use their header start
                const t = id === 19 || id === 37 ? -1 : tile
                land(`${info.file} ${e} exit grid`, id, elev, t)
                const dest = maps[id] && load(maps[id].file)
                if (dest) {
                    // CE mapHandleTransition places the dude only with a tile (and not on maps 19 / 37):
                    // otherwise the map's start stands, which its map_enter_p_proc may move
                    // (override_map_start: modinn, v15ent) — any tile and elevation then
                    const start = t === -1 || t === 0 || !(elev >= 0 && elev <= 2)
                    let expect = { map: maps[id].file, elevation: start ? null : elev, tile: start ? null : t }
                    // CE objectSetLocation: set down on another exit grid, the dude takes that one too
                    // (AG18, the ncr2 → ncr1 strip)
                    for (let hop = 0; hop < 3 && expect.tile !== null; hop++) {
                        const at = load(expect.map)?.idx[expect.elevation]?.exits.get(expect.tile)
                        const next = Number(at?.extra?.exitMapID)
                        if (!at || !(next > 0) || !maps[next]) break
                        const ne = Number(at.extra.startingElevation) || 0
                        const nt = next === 19 || next === 37 ? -1 : Number(at.extra.startingPosition ?? -1)
                        const nstart = nt === -1 || nt === 0 || !(ne >= 0 && ne <= 2)
                        expect = { map: maps[next].file, elevation: nstart ? null : ne, tile: nstart ? null : nt }
                    }
                    grids.push({ from: info.file, elevation: e, x: o.position.x, y: o.position.y, expect })
                }
            }
        })
        info.starts.forEach((s, i) => land(`${info.file} random start ${i}`, info.id, s.elev, s.tile))
    }
    // elevators: the types a map's elevator stub (0x200050D) names (CE scripts.cc scriptsRequestElevator; the
    // first entries are Fallout 1's, no map uses them); CE places the dude with _obj_attempt_placement, which
    // moves off a blocked hex, so only the map, elevation and tile count
    const usedElevators = new Set()
    for (const { m } of [...loaded.values()].filter(Boolean)) {
        for (const lv of m.levels ?? [])
            for (const o of lv.objects ?? [])
                if (o.pid === 0x200050d && o.extra?.type !== undefined) usedElevators.add(Number(o.extra.type))
    }
    CE_ELEVATORS.forEach((el, i) => {
        if (!usedElevators.has(i)) return
        el.buttons.forEach((b, j) => land(`elevator ${i} button ${j}`, b.mapID, b.level, b.tileNum, true))
    })
    // world map entrances (by lookup name; −1 / −1: the map start)
    const byLookup = new Map(maps.filter(Boolean).map((m) => [m.lookup.toLowerCase(), m]))
    for (const en of parseCityEntrances(fs.readFileSync(path.join(dataRoot, 'data/data/city.txt'), 'latin1'))) {
        const info = byLookup.get(en.map.toLowerCase())
        if (!info) {
            add('map', `area ${en.area} ${en.map}`, `area ${en.area} entrance: no map "${en.map}" in maps.txt`)
            continue
        }
        land(`area ${en.area} entrance ${en.map}`, info.id, en.elev, en.tile)
    }
    return { findings, ways, grids }
}

/** Walk every exit grid in the browser: DH2 must land where CE's mapHandleTransition puts the dude. */
async function play(grids, findings, limit) {
    const { dataDir, startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.EXITCHECK_PORT || 8136)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    let done = 0
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        for (const g of grids.slice(0, limit)) {
            if (!session || done % 150 === 0) {
                if (session) await close(session.browser)
                session = await boot(base, g.from, 'lua')
            }
            done++
            const key = `${g.from} ${g.elevation}:${g.y * 200 + g.x}`
            let r
            try {
                const ok = await withTimeout(
                    session.page.evaluate((m) => window.dh2check.enterMap(m, 300), g.from),
                    120000,
                    'enterMap',
                )
                if (!ok) {
                    findings.push({ kind: 'play', key, text: `${key}: could not enter ${g.from}` })
                    continue
                }
                r = await withTimeout(
                    session.page.evaluate((a) => window.dh2check.exitTry(a.x, a.y, a.elevation), g),
                    60000,
                    'exitTry',
                )
            } catch (e) {
                findings.push({ kind: 'play', key, text: `${key}: ${e.message ?? e}` })
                if (session) await close(session.browser)
                session = null
                continue
            }
            const want = g.expect
            const bad = []
            if (!r.moved) bad.push('no transition')
            else {
                if (r.map !== want.map) bad.push(`map ${r.map}, CE ${want.map}`)
                if (want.elevation !== null && r.elevation !== want.elevation)
                    bad.push(`elevation ${r.elevation}, CE ${want.elevation}`)
                if (want.tile !== null && r.tile !== want.tile) bad.push(`tile ${r.tile}, CE ${want.tile}`)
            }
            if (bad.length) findings.push({ kind: 'play', key, text: `${key} → ${want.map}: ${bad.join(', ')}` })
            if (done % 50 === 0)
                process.stdout.write(`  … ${done} / ${Math.min(grids.length, limit)} grids walked
`)
        }
    } finally {
        if (session) await close(session.browser)
        server.kill()
    }
    process.stdout.write(`  ${done} exit grids walked
`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2)
    const opt = (n, d) => {
        const i = args.indexOf(n)
        return i >= 0 ? args[i + 1] : d
    }
    const data = path.resolve(
        opt('--data', process.env.AUTOCHECK_DATA ?? dataDir(path.join(here, '..'), undefined) ?? path.join(here, '..')),
    )
    const t0 = Date.now()
    const { findings, ways, grids } = checkExits(data)
    if (args.includes('--play')) {
        await play(grids, findings, Number(opt('--limit', 'Infinity')))
    }
    const baseFile = opt('--baseline', null)
    const known =
        baseFile && fs.existsSync(baseFile) ? new Set(JSON.parse(fs.readFileSync(baseFile, 'utf8'))) : new Set()
    const fresh = findings.filter((f) => !known.has(`${f.kind} ${f.key}`))
    const show = args.includes('--verbose') ? findings : fresh
    const kinds = ['map', 'elev', 'tile', 'blocked', 'bounce', ...(args.includes('--play') ? ['play'] : [])]
    for (const kind of kinds) {
        const list = show.filter((f) => f.kind === kind)
        process.stdout.write(
            `${kind}: ${findings.filter((f) => f.kind === kind).length}${known.size ? `, ${list.length} new` : ''}\n`,
        )
        for (const f of list.slice(0, args.includes('--verbose') ? Infinity : 40)) process.stdout.write(`  ${f.text}\n`)
    }
    const out = opt('--json', null)
    if (out) fs.writeFileSync(out, JSON.stringify(findings, null, 1))
    if (baseFile && args.includes('--update')) {
        fs.writeFileSync(baseFile, JSON.stringify(findings.map((f) => `${f.kind} ${f.key}`).sort(), null, 1) + '\n')
    }
    process.stdout.write(
        `exitcheck: ${ways} ways in, ${findings.length} findings (${((Date.now() - t0) / 1000).toFixed(1)} s)${known.size ? `, ${fresh.length} new` : ''}\n`,
    )
    process.exitCode = known.size && fresh.length ? 1 : 0
}
