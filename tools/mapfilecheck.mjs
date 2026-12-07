// npm run mapfilecheck — the converted maps (maps/*.json, the pipeline's fomap.py) against the original
// .map files, read as CE map.cc mapLoad reads them: mapHeaderRead, the map's global and local
// variables, _square_load (floor and roof per elevation, unless the header's flags leave it out),
// scripts.cc scriptLoadAll (five lists of 16-script extents; spatial scripts carry tile and radius),
// then object.cc objectLoadAll (per elevation objectRead + proto.cc objectDataRead, the inventory as
// quantity + object). Compared: the entrance, the floor and roof tiles, the spatial scripts, and per
// object pid, fid, flags, tile, rotation, light, the script, critter HP / AI packet / team, the
// item, door, stairs, ladder, elevator and exit-grid data, and the inventory (pid and quantity).
// The originals come from the install as CE's db finds them (protocheck.mjs openOriginals).
//
//   node tools/mapfilecheck.mjs [--maps a,b] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { masterDatPath } from './dat2.mjs'
import { openOriginals, readPro } from './protocheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

const ELEV_FLAGS = [2, 4, 8] // map.cc _map_data_elev_flags
const SQUARE_GRID_SIZE = 10000
const SCRIPT_TYPE_COUNT = 5
const SCRIPT_LIST_EXTENT_SIZE = 16
const SCRIPT_TYPE_SPATIAL = 1
const SCRIPT_TYPE_TIMED = 2

export const isExitGridPid = (pid) => pid >= 0x5000010 && pid <= 0x5000017 // object.cc isExitGridPid

function reader(buf) {
    let at = 0
    return {
        get at() {
            return at
        },
        i32() {
            if (at + 4 > buf.length) {
                throw new Error(`past the end at ${at}`)
            }
            const v = buf.readInt32BE(at)
            at += 4
            return v
        },
        str(n) {
            const s = buf.toString('latin1', at, at + n).replace(/\0.*$/s, '')
            at += n
            return s
        },
    }
}

/** scripts.cc scriptRead: the fields kept (sid, spatial tile / radius). */
function readScript(r) {
    const s = { sid: r.i32() }
    r.i32() // field_4
    const type = (s.sid >>> 24) & 0xff
    if (type === SCRIPT_TYPE_SPATIAL) {
        s.builtTile = r.i32()
        s.radius = r.i32()
    } else if (type === SCRIPT_TYPE_TIMED) {
        s.time = r.i32()
    }
    s.flags = r.i32()
    s.index = r.i32()
    for (let i = 0; i < 12; i++) {
        r.i32() // program, ownerId … field_50
    }
    s.type = type
    return s
}

/** proto.cc objectDataRead + object.cc objectRead; `protoOf(pid)` the parsed .pro. */
function readObject(r, version, protoOf) {
    const o = { id: r.i32(), tile: r.i32() }
    r.i32() // x
    r.i32() // y
    r.i32() // sx
    r.i32() // sy
    o.frame = r.i32()
    o.rotation = r.i32()
    o.fid = r.i32()
    o.flags = r.i32() >>> 0
    o.elevation = r.i32()
    o.pid = r.i32()
    o.cid = r.i32()
    o.lightDistance = r.i32()
    o.lightIntensity = r.i32()
    r.i32() // field_74
    o.sid = r.i32()
    o.scriptIndex = r.i32()
    const invLength = r.i32()
    r.i32() // capacity
    r.i32() // the items pointer
    const type = (o.pid >>> 24) & 0xff
    const d = {}
    if (type === 1) {
        r.i32() // field_0
        d.damageLastTurn = r.i32()
        d.maneuver = r.i32()
        d.ap = r.i32()
        d.results = r.i32()
        d.aiPacket = r.i32()
        d.team = r.i32()
        d.whoHitMe = r.i32()
        d.hp = r.i32()
        d.radiation = r.i32()
        d.poison = r.i32()
    } else {
        d.flags = r.i32()
        if (type === 0) {
            const t = protoOf(o.pid)?.itemType
            if (t === 3) {
                d.ammoQuantity = r.i32()
                d.ammoTypePid = r.i32()
            } else if (t === 4) {
                d.quantity = r.i32()
            } else if (t === 5) {
                d.charges = r.i32()
            } else if (t === 6) {
                d.keyCode = r.i32()
            }
        } else if (type === 2) {
            const t = protoOf(o.pid)?.sceneryType
            if (t === 0) {
                d.openFlags = r.i32()
            } else if (t === 1) {
                d.destinationBuiltTile = r.i32()
                d.destinationMap = r.i32()
            } else if (t === 2) {
                d.elevatorType = r.i32()
                d.elevatorLevel = r.i32()
            } else if (t === 3 || t === 4) {
                if (version === 19) {
                    d.destinationBuiltTile = r.i32()
                } else {
                    d.destinationMap = r.i32()
                    d.destinationBuiltTile = r.i32()
                }
            }
        } else if (type === 5 && isExitGridPid(o.pid)) {
            d.map = r.i32()
            d.tile = r.i32()
            d.elevation = r.i32()
            d.rotation = r.i32()
        }
    }
    o.data = d
    o.inventory = []
    for (let i = 0; i < invLength; i++) {
        const quantity = r.i32()
        o.inventory.push({ quantity, obj: readObject(r, version, protoOf) })
    }
    return o
}

/** map.cc mapLoad's reads. */
export function readMap(buf, protoOf) {
    const r = reader(buf)
    const h = {
        version: r.i32(),
        name: r.str(16),
        enteringTile: r.i32(),
        enteringElevation: r.i32(),
        enteringRotation: r.i32(),
        localVariablesCount: r.i32(),
        scriptIndex: r.i32(),
        flags: r.i32(),
        darkness: r.i32(),
        globalVariablesCount: r.i32(),
        index: r.i32(),
        lastVisitTime: r.i32() >>> 0,
    }
    for (let i = 0; i < 44; i++) {
        r.i32()
    }
    const mvars = []
    for (let i = 0; i < h.globalVariablesCount; i++) {
        mvars.push(r.i32())
    }
    for (let i = 0; i < h.localVariablesCount; i++) {
        r.i32()
    }
    const squares = []
    for (let e = 0; e < 3; e++) {
        if ((h.flags & ELEV_FLAGS[e]) === 0) {
            const s = new Int32Array(SQUARE_GRID_SIZE)
            for (let t = 0; t < SQUARE_GRID_SIZE; t++) {
                s[t] = r.i32()
            }
            squares.push(s)
        } else {
            squares.push(null)
        }
    }
    const scripts = []
    for (let type = 0; type < SCRIPT_TYPE_COUNT; type++) {
        const count = r.i32()
        if (count === 0) {
            continue
        }
        const extents = Math.ceil(count / SCRIPT_LIST_EXTENT_SIZE)
        for (let x = 0; x < extents; x++) {
            const list = []
            for (let i = 0; i < SCRIPT_LIST_EXTENT_SIZE; i++) {
                list.push(readScript(r))
            }
            const length = r.i32()
            r.i32() // next
            scripts.push(...list.slice(0, length))
        }
    }
    const objects = [[], [], []]
    r.i32() // the total count
    for (let e = 0; e < 3; e++) {
        const n = r.i32()
        for (let i = 0; i < n; i++) {
            objects[e].push(readObject(r, h.version, protoOf))
        }
    }
    return { header: h, mvars, squares, scripts, objects }
}

const tileOf = (p) => (p ? p.y * 200 + p.x : -1)

/** The differences between one original object and its JSON (field name, CE, DH2). */
export function objectFields(o, j, scriptName) {
    const f = []
    const add = (name, ce, dh2) => {
        if (ce !== dh2) {
            f.push([name, ce, dh2])
        }
    }
    add('pid', o.pid, j.pid)
    add('fid', o.fid, j.frmPID)
    add('flags', o.flags, (j.flags ?? 0) >>> 0)
    if (o.tile !== -1) {
        add('tile', o.tile, tileOf(j.position))
    }
    add('rotation', o.rotation, j.orientation)
    add('lightDistance', o.lightDistance, j.lightRadius)
    add('lightIntensity', o.lightIntensity, j.lightIntensity)
    if (scriptName !== undefined) {
        add('script', scriptName, j.script ? j.script.toLowerCase() : null)
    }
    const d = o.data
    const e = j.extra ?? {}
    const type = (o.pid >>> 24) & 0xff
    if (type === 1) {
        add('hp', d.hp, e.hp)
        add('aiPacket', d.aiPacket, e.AInum)
        add('team', d.team, e.groupID)
    }
    for (const k of [
        'ammoQuantity',
        'ammoTypePid',
        'charges',
        'keyCode',
        'openFlags',
        'elevatorType',
        'elevatorLevel',
    ]) {
        if (k in d && k in e) {
            add(k, d[k], e[k])
        }
    }
    if ('destinationMap' in d && 'destinationMap' in e) {
        add('destinationMap', d.destinationMap, e.destinationMap)
    }
    if ('destinationBuiltTile' in d && 'destinationTile' in e) {
        add('destinationBuiltTile', d.destinationBuiltTile & 0x3ffffff, e.destinationTile)
    }
    if (isExitGridPid(o.pid)) {
        add('exitGrid.map', d.map, e.exitMapID)
        add('exitGrid.tile', d.tile, e.startingPosition)
        add('exitGrid.elevation', d.elevation, e.startingElevation)
        add('exitGrid.rotation', d.rotation, e.startingOrientation)
    }
    const inv = (o.inventory ?? []).map((x) => [x.obj.pid, x.quantity])
    const jinv = (j.inventory ?? []).map((x) => [x.pid, x.amount ?? 1])
    add('inventory', JSON.stringify(inv), JSON.stringify(jinv))
    return f
}

async function main() {
    const args = process.argv.slice(2)
    const opt = (name, def) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : def
    }
    const root = path.join(here, '..')
    const data = dataDir(root, undefined)
    const master = masterDatPath()
    const installDir = process.env.DH2_FALLOUT2_DIR || (master ? path.dirname(master) : null)
    if (!installDir) {
        console.log('mapfilecheck: no Fallout 2 install (set DH2_FALLOUT2_DIR)')
        process.exitCode = 2
        return
    }
    const t0 = Date.now()
    const orig = openOriginals(installDir)
    const protoCache = new Map()
    const TYPES = ['items', 'critters', 'scenery', 'walls', 'tiles', 'misc']
    const lsts = TYPES.map((t) =>
        (orig.read(`proto/${t}/${t}.lst`)?.toString('latin1') ?? '')
            .split(/\r?\n/)
            .map((l) => l.split(/[\s;]/)[0].trim()),
    )
    const protoOf = (pid) => {
        if (!protoCache.has(pid)) {
            const type = (pid >>> 24) & 0xff
            const file = lsts[type]?.[(pid & 0xffffff) - 1]
            const buf = file ? orig.read(`proto/${TYPES[type]}/${file}`) : null
            protoCache.set(pid, buf ? readPro(buf) : null)
        }
        return protoCache.get(pid)
    }
    const scriptsLst = (orig.read('scripts/scripts.lst')?.toString('latin1') ?? '').split(/\r?\n/).map((l) =>
        l
            .split(/[\s;.]/)[0]
            .trim()
            .toLowerCase(),
    )
    const tilesLst = (orig.read('art/tiles/tiles.lst')?.toString('latin1') ?? '').split(/\r?\n/).map((l) =>
        l
            .split(/[\s;.]/)[0]
            .trim()
            .toLowerCase(),
    )
    const names = opt('--maps')
        ? opt('--maps').split(',')
        : fs
              .readdirSync(path.join(data, 'maps'))
              .filter((f) => f.endsWith('.json'))
              .map((f) => f.slice(0, -5))
    const groups = new Map()
    const note = (key, text) => {
        if (!groups.has(key)) {
            groups.set(key, [])
        }
        groups.get(key).push(text)
    }
    let checked = 0
    for (const name of names) {
        const buf = orig.read(`maps/${name}.map`)
        if (!buf) {
            continue
        }
        let jsonText
        try {
            jsonText = fs.readFileSync(path.join(data, 'maps', name + '.json'), 'utf8')
        } catch {
            continue
        }
        if (!jsonText.trim()) {
            note('empty JSON', name)
            continue
        }
        let m
        try {
            m = readMap(buf, protoOf)
        } catch (e) {
            note('unreadable .map', `${name}: ${e.message}`)
            continue
        }
        const j = JSON.parse(jsonText)
        checked++
        const h = m.header
        if (j.startPosition && tileOf(j.startPosition) !== h.enteringTile) {
            note('entering tile', `${name}: CE ${h.enteringTile}, DH2 ${tileOf(j.startPosition)}`)
        }
        if (j.startElevation !== undefined && j.startElevation !== h.enteringElevation) {
            note('entering elevation', `${name}: CE ${h.enteringElevation}, DH2 ${j.startElevation}`)
        }
        if (j.startOrientation !== undefined && j.startOrientation !== h.enteringRotation) {
            note('entering rotation', `${name}: CE ${h.enteringRotation}, DH2 ${j.startOrientation}`)
        }
        const levels = j.levels ?? []
        // the JSON keeps the elevations the map has, in order
        const present = [0, 1, 2].filter((e) => m.squares[e] || m.objects[e].length)
        for (const e of [0, 1, 2]) {
            const lj = levels[e] ?? (levels.length < 3 ? levels[present.indexOf(e)] : undefined)
            if (m.squares[e] && lj?.tiles) {
                let bad = 0
                let first = ''
                for (let t = 0; t < SQUARE_GRID_SIZE; t++) {
                    const sq = m.squares[e][t]
                    // (the JSON's rows run the other way across: x mirrored)
                    const x = 99 - (t % 100)
                    const y = Math.floor(t / 100)
                    for (const [layer, id] of [
                        ['floor', sq & 0xfff],
                        ['roof', (sq >>> 16) & 0xfff],
                    ]) {
                        const want = tilesLst[id] ?? String(id)
                        const got = String(lj.tiles[layer]?.[y]?.[x] ?? '').toLowerCase()
                        if (want !== got) {
                            bad++
                            first ||= `${layer} square ${t}: CE ${want}, DH2 ${got}`
                        }
                    }
                }
                if (bad) {
                    note('tiles', `${name} elevation ${e}: ${bad} squares, ${first}`)
                }
            }
            const objs = m.objects[e]
            const jobjs = lj?.objects ?? []
            if (objs.length !== jobjs.length) {
                note('object count', `${name} elevation ${e}: CE ${objs.length}, DH2 ${jobjs.length}`)
            }
            const n = Math.min(objs.length, jobjs.length)
            for (let i = 0; i < n; i++) {
                const o = objs[i]
                const sc = m.scripts.find((s) => s.sid === o.sid)
                const scriptName = o.sid === -1 ? null : sc ? (scriptsLst[sc.index] ?? null) : undefined
                for (const [field, ce, dh2] of objectFields(o, jobjs[i], scriptName)) {
                    note(
                        `object ${field}`,
                        `${name} e${e} #${i} pid 0x${(o.pid >>> 0).toString(16)}: CE ${ce}, DH2 ${dh2}`,
                    )
                }
            }
            const spatials = m.scripts
                .filter((s) => s.type === SCRIPT_TYPE_SPATIAL && ((s.builtTile >> 29) & 7) === e)
                .map((s) => [s.builtTile & 0x3ffffff, s.radius, scriptsLst[s.index] ?? null])
            if (lj?.spatials) {
                const js = lj.spatials.map((s) => [
                    s.tileNum ?? tileOf(s.position),
                    s.range ?? s.radius,
                    s.script ? s.script.toLowerCase() : null,
                ])
                if (JSON.stringify(spatials) !== JSON.stringify(js)) {
                    note(
                        'spatials',
                        `${name} elevation ${e}: CE ${JSON.stringify(spatials).slice(0, 200)}, DH2 ${JSON.stringify(js).slice(0, 200)}`,
                    )
                }
            }
        }
    }
    orig.close()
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
        `mapfilecheck: ${checked} maps in ${Math.round((Date.now() - t0) / 1000)} s, ${keys.length} groups differ`,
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
