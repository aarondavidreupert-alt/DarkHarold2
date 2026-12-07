// npm run lightcheck — the floor light (tile intensity) against fallout2-ce. Maps are picked at random
// (seeded, --maps N --seed S, or --only a,b); on each, dh2check.lightTry (src/lightcheck.ts) rebuilds
// DH2's light (lightmap.ts, 'dh2' propagation, no moving-light smoothing) — first with the map's own
// lights, then with --changes random light changes (seeded: distances 0–8, intensities 0, below 655 and
// up to 70 000, as obj_set_light_level / CE objectSetLight can set them) — and reports every tile and
// every object of the elevation. The reference is CE object.cc _obj_rebuild_all_light:
//   - lightResetTileIntensity (655 everywhere), then every object in CE's order — tile by tile, each
//     tile's list flat objects first, then the others (_obj_insert), in DH2's order otherwise;
//   - _obj_adjust_light: no light without OBJECT_LIGHTING (set by objectSetLight when the intensity is
//     above 0, otherwise from the map), intensity <= 0 or OBJECT_HIDDEN; the source tile gets the
//     intensity, then the distance is clamped to 8 and the intensity to 65 536; the 36 cells of each of
//     the 6 arms take v28[index] unless a blocker stops them. The v28 table, _light_distance and the
//     36-case _light_blocked switch are read from raw/fallout2-ce/src/object.cc and run as they are;
//     _light_blocked keeps its values between objects, as CE's static array does;
//   - the blocking test per cell: the objects of the cell on that elevation not OBJECT_HIDDEN, the first
//     without OBJECT_LIGHT_THRU ends the walk; a non-flat wall stops the cell by its proto's
//     extendedFlags and the arm, any other opaque object for the arms E, SE and SW;
//   - _obj_light_table_init around CE's first centre tile (tileInit: 200 × 100 + 100), with
//     tileGetTileInDirection's edge stop.
// Also compared: getObjectLightIntensity for every critter (CE objectGetLightIntensity: the true tile
// intensity, the dude's own light taken off, kept between DH2's ambient light and 65 536).
//
// Usage: node tools/lightcheck.mjs [--maps N] [--changes N] [--seed S] [--only a,b] [--json] [--verbose]
// Needs the extracted game data (local only, like npm run smoke).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'
import { parseMapsTxt } from './exitcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

const W = 200
const TILES = W * W
const DIR = [
    [-1, W - 1, W, W + 1, 1, -W],
    [-W - 1, -1, W, 1, 1 - W, -W],
]
const OBJECT_HIDDEN = 0x01
const OBJECT_FLAT = 0x08
const OBJECT_LIGHTING = 0x20
const OBJECT_LIGHT_THRU = 0x20000000
const ROTATION = { NE: 0, E: 1, SE: 2, SW: 3, W: 4, NW: 5 }
const LIGHT_INTENSITY_MAX = 65536
const CENTER_TILE = W * (W / 2) + W / 2 // tile.cc tileInit's tileSetCenter

const isEdge = (t) => t < W || t >= TILES - W || t % W === 0 || t % W === W - 1
const valid = (t) => t >= 0 && t < TILES

/** tile.cc tileGetTileInDirection */
export function tileInDirection(tile, rotation, distance) {
    let t = tile
    for (let i = 0; i < distance; i++) {
        if (isEdge(t)) break
        t += DIR[(t % W) & 1][rotation]
    }
    return t
}

/** object.cc _obj_light_table_init: offsets[parity][rotation][36] */
export function lightOffsets(center = CENTER_TILE) {
    const out = [[], []]
    for (let s = 0; s < 2; s++) {
        const v4 = center + s
        for (let i = 0; i < 6; i++) {
            const p = []
            let v15 = 8
            for (let j = 0; j < 8; j++) {
                const tile = tileInDirection(v4, (i + 1) % 6, j)
                for (let m = 0; m < v15; m++) p.push(tileInDirection(tile, i, m + 1) - v4)
                v15--
            }
            out[v4 & 1][i] = p
        }
    }
    return out
}

/** The parts of object.cc _obj_adjust_light that run as CE wrote them: _light_distance, v28, the switch. */
export function ceLightCode(text) {
    const dist = /static int _light_distance\[36\] = \{([^}]*)\}/.exec(text)
    if (!dist) throw new Error('object.cc: _light_distance not found')
    const lightDistance = dist[1]
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s !== '') // the list ends with a comma
        .map(Number)
    const start = text.indexOf('static int _obj_adjust_light(Object* obj, int a2, Rect* rect)\n{')
    if (start < 0) throw new Error('object.cc: _obj_adjust_light not found')
    const body = text.slice(start)
    const v28a = body.indexOf('int v28[36];')
    const v28b = body.indexOf('for (int index = 0; index < 36; index++)')
    const sw = body.indexOf('switch (index) {')
    const def = body.indexOf('default:', sw)
    if (v28a < 0 || v28b < 0 || sw < 0 || def < 0) throw new Error('object.cc: _obj_adjust_light changed')
    const v28 = body.slice(v28a + 'int v28[36];'.length, v28b).replace(/obj->/g, 'o.')
    const cases = body.slice(sw + 'switch (index) {'.length, def)
    const cone = new Function('o', 'v7', `const v28 = new Array(36);\n${v28}\nreturn v28`)
    const blocked = new Function(
        '_light_blocked',
        'rotation',
        'nextRotation',
        'index',
        `let v14, eax, edx, ebx, esi, edi;\nswitch (index) {${cases}}\nreturn v14`,
    )
    return { lightDistance, cone, blocked }
}

/** C integer division */
const cdiv = (a, b) => Math.trunc(a / b)

/** The objects of each tile in CE's list order (_obj_insert: flat ones first, otherwise as inserted). */
export function tileLists(objects) {
    const lists = new Map()
    objects.forEach((o, i) => {
        if (!valid(o.tile)) return
        if (!lists.has(o.tile)) lists.set(o.tile, [])
        lists.get(o.tile).push(i)
    })
    for (const list of lists.values()) {
        const flat = list.filter((i) => objects[i].flags & OBJECT_FLAT)
        const rest = list.filter((i) => !(objects[i].flags & OBJECT_FLAT))
        list.splice(0, list.length, ...flat, ...rest)
    }
    return lists
}

const hidden = (o) => (o.flags & OBJECT_HIDDEN) !== 0 || o.hidden

/**
 * object.cc _obj_rebuild_all_light over one elevation: the tile intensities. `lit(o)` says whether the
 * object has OBJECT_LIGHTING. Objects are changed as CE changes them (distance and intensity clamped).
 */
export function ceRebuildLight(objects, code, offsets, lit) {
    const intensity = new Int32Array(TILES).fill(655)
    const lists = tileLists(objects)
    const lightBlocked = Array.from({ length: 6 }, () => new Array(36).fill(0))
    const adjust = (o) => {
        if (o.lightIntensity <= 0 || hidden(o) || !lit(o) || !valid(o.tile)) return
        intensity[o.tile] += o.lightIntensity
        if (o.lightRadius > 8) o.lightRadius = 8
        if (o.lightIntensity > LIGHT_INTENSITY_MAX) o.lightIntensity = LIGHT_INTENSITY_MAX
        const v70 = offsets[o.tile & 1]
        const v7 = cdiv(o.lightIntensity - 655, o.lightRadius + 1)
        const v28 = code.cone({ lightIntensity: o.lightIntensity }, v7)
        for (let index = 0; index < 36; index++) {
            if (o.lightRadius < code.lightDistance[index]) continue
            for (let rotation = 0; rotation < 6; rotation++) {
                let v14 = code.blocked(lightBlocked, rotation, (rotation + 1) % 6, index)
                if (v14 === 0) {
                    const tile = o.tile + v70[rotation][index]
                    if (valid(tile)) {
                        let v12 = true
                        for (const j of lists.get(tile) ?? []) {
                            const b = objects[j]
                            if (hidden(b)) continue
                            v14 = b.flags & OBJECT_LIGHT_THRU ? 0 : 1
                            if (b.type === 'wall') {
                                if (!(b.flags & OBJECT_FLAT)) {
                                    const ext = b.wallFlags
                                    if (ext & 0x8000000 || ext & 0x40000000) {
                                        if (
                                            rotation !== ROTATION.W &&
                                            rotation !== ROTATION.NW &&
                                            (rotation !== ROTATION.NE || index >= 8) &&
                                            (rotation !== ROTATION.SW || index <= 15)
                                        )
                                            v12 = false
                                    } else if (ext & 0x10000000) {
                                        if (rotation !== ROTATION.NE && rotation !== ROTATION.NW) v12 = false
                                    } else if (ext & 0x20000000) {
                                        if (
                                            rotation !== ROTATION.NE &&
                                            rotation !== ROTATION.E &&
                                            rotation !== ROTATION.W &&
                                            rotation !== ROTATION.NW &&
                                            (rotation !== ROTATION.SW || index <= 15)
                                        )
                                            v12 = false
                                    } else if (
                                        rotation !== ROTATION.NE &&
                                        rotation !== ROTATION.E &&
                                        (rotation !== ROTATION.NW || index <= 7)
                                    ) {
                                        v12 = false
                                    }
                                }
                            } else if (v14 && rotation >= ROTATION.E && rotation <= ROTATION.SW) {
                                v12 = false
                            }
                            if (v14) break
                        }
                        if (v12) intensity[tile] += v28[index]
                    }
                }
                lightBlocked[rotation][index] = v14
            }
        }
    }
    for (let tile = 0; tile < TILES; tile++) for (const i of lists.get(tile) ?? []) adjust(objects[i])
    return intensity
}

/** object.cc objectGetLightIntensity */
export function ceObjectLight(intensity, o, ambient) {
    let tile = valid(o.tile) ? intensity[o.tile] : 0
    if (o.player) tile -= o.lightIntensity
    if (tile >= ambient) return Math.min(tile, LIGHT_INTENSITY_MAX)
    return ambient
}

/** One map's differences; `changed` says which objects the case's light changes touched. */
export function compare(name, m, code, offsets, base) {
    const out = []
    // object.cc objectInit: the dude is OBJECT_LIGHT_THRU (and his light objectSetLight's, below)
    const objects = m.objects.map((o) => ({ ...o, flags: o.player ? (o.flags | OBJECT_LIGHT_THRU) >>> 0 : o.flags }))
    // OBJECT_LIGHTING: a changed light and the dude's (object.cc objectInit / map.cc: objectSetLight(gDude,
    // 4, 0x10000)) are objectSetLight's — on when the intensity is above 0; the others keep the map's flag
    const lit = (o) => (o.changed || o.player ? o.lightIntensity > 0 : (o.flags & OBJECT_LIGHTING) !== 0)
    objects.forEach(
        (o, i) =>
            (o.changed = base
                ? base[i].lightRadius !== o.lightRadius || base[i].lightIntensity !== o.lightIntensity
                : false),
    )
    const ce = ceRebuildLight(objects, code, offsets, lit)
    const bad = []
    for (let t = 0; t < TILES; t++) if (ce[t] !== m.intensity[t]) bad.push(t)
    if (bad.length) {
        const t = bad[0]
        const near = objects
            .filter(
                (o) =>
                    o.lightIntensity > 0 &&
                    Math.abs((o.tile % W) - (t % W)) <= 9 &&
                    Math.abs(Math.trunc(o.tile / W) - Math.trunc(t / W)) <= 9,
            )
            .map(
                (o) =>
                    `${o.type}@${o.tile} r${o.lightRadius} i${o.lightIntensity} f${o.flags.toString(16)}${o.changed ? '*' : ''}`,
            )
            .slice(0, 4)
        out.push({
            key: base ? 'tile light (changed lights)' : 'tile light',
            text: `${name}: ${bad.length} tiles, e.g. ${t}: DH2 ${m.intensity[t]}, CE ${ce[t]} (lights near: ${near.join(', ') || 'none'})`,
        })
    }
    for (const c of m.critters) {
        const want = ceObjectLight(ce, objects[c.index], m.ambient)
        if (want !== c.light) {
            const o = objects[c.index]
            out.push({
                key: base ? 'critter light (changed lights)' : 'critter light',
                text: `${name}: ${o.player ? 'dude' : 'critter'}@${o.tile}: DH2 ${c.light}, CE ${want} (ambient ${m.ambient})`,
            })
        }
    }
    // DH2 drops objects without a proto from the blocking test
    const noPro = m.objects.filter((o) => !o.pro).length
    if (noPro) out.push({ key: 'objects without a proto (info)', text: `${name}: ${noPro}` })
    return out
}

function pickMaps(data, n, seed) {
    const maps = parseMapsTxt(fs.readFileSync(path.join(data, 'data', 'data', 'maps.txt'), 'latin1'))
        .filter(Boolean)
        .map((m) => m.file.toLowerCase().replace(/\.map$/, ''))
        .filter((m) => fs.existsSync(path.join(data, 'maps', `${m}.json`)))
    const r = dice(seed)
    const out = new Set()
    while (out.size < Math.min(n, maps.length)) out.add(r.pick(maps))
    return [...out]
}

async function play(maps, changes, seed, start) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.LIGHTCHECK_PORT || 8156)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, start, 'lua')
        const out = []
        for (const [i, name] of maps.entries()) {
            const loaded = await withTimeout(
                session.page.evaluate((n) => window.dh2check.enterMap(n, 500), name),
                120000,
                `enterMap ${name}`,
            ).catch(() => false)
            if (!loaded) {
                out.push({ name, error: 'map did not load' })
                continue
            }
            const run = (n) =>
                withTimeout(
                    session.page.evaluate((a) => window.dh2check.lightTry(a.n, a.seed), { n, seed: seed * 1000 + i }),
                    300000,
                    `lightTry ${name}`,
                ).catch((e) => ({ error: String(e) }))
            out.push({ name, base: await run(0), changed: changes ? await run(changes) : null })
        }
        return { out, pageErrors: session.errors }
    } finally {
        if (session) await close(session.browser)
        server.kill()
    }
}

async function main() {
    const args = process.argv.slice(2)
    const opt = (name, def) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : def
    }
    const root = path.join(here, '..')
    const data = dataDir(root, undefined)
    const seed = Number(opt('--seed', 1))
    const only = opt('--only', null)
    const maps = only ? only.split(',') : pickMaps(data, Number(opt('--maps', 15)), seed)
    const changes = Number(opt('--changes', 40))
    const code = ceLightCode(
        fs.readFileSync(path.join(root, 'raw', 'fallout2-ce', 'src', 'object.cc'), 'utf8').replace(/\r\n/g, '\n'),
    )
    const offsets = lightOffsets()
    const t0 = Date.now()
    const { out, pageErrors } = await play(maps, changes, seed, opt('--map', 'artemple'))
    const groups = new Map()
    const add = (f) => {
        if (!groups.has(f.key)) groups.set(f.key, [])
        groups.get(f.key).push(f)
    }
    let tiles = 0
    let lights = 0
    for (const m of out) {
        if (m.error || m.base?.error || m.changed?.error) {
            add({ key: 'error', text: `${m.name}: ${(m.error ?? m.base?.error ?? m.changed?.error).split('\n')[0]}` })
            continue
        }
        tiles += TILES * (m.changed ? 2 : 1)
        lights += m.base.objects.filter((o) => o.lightIntensity > 0).length
        compare(m.name, m.base, code, offsets, null).forEach(add)
        if (m.changed) compare(m.name, m.changed, code, offsets, m.base.objects).forEach(add)
    }
    const info = (k) => k.endsWith('(info)')
    const keys = [...groups.keys()].sort()
    let count = 0
    keys.forEach((k) => {
        if (!info(k)) count += groups.get(k).length
    })
    if (args.includes('--json'))
        console.log(
            JSON.stringify(
                keys.map((k) => groups.get(k)),
                null,
                1,
            ),
        )
    else {
        for (const k of keys) {
            const g = groups.get(k)
            console.log(`${k}: ${g.length}× — ${g[0].text}`)
            if (args.includes('--verbose')) for (const f of g.slice(1, 20)) console.log(`    ${f.text}`)
        }
    }
    if (pageErrors.length) console.log(`page errors: ${pageErrors.slice(0, 5).join(' | ')}`)
    console.log(
        `lightcheck: ${out.length} maps, ${lights} lights, ${tiles} tiles in ${Math.round((Date.now() - t0) / 1000)} s, ` +
            `${count} mismatches in ${keys.filter((k) => !info(k)).length} groups`,
    )
    if (count) process.exitCode = 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => {
        console.error(e)
        process.exit(2)
    })
}
