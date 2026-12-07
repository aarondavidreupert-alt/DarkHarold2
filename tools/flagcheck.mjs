// npm run flagcheck — flag constants and the scripts' flag intrinsics against fallout2-ce.
//   - constants: every `#define NAME value` and `NAME = value` enum member of CE's headers (obj_types.h
//     OBJECT_* / DOOR_* / CONTAINER_*, proto_types.h, combat_defs.h DAM_* …, and the enums of the .cc
//     files the scripts reach — interpreter_extra.cc CRITTER_STATE_* …) against a constant of the same
//     name in src/ (`const NAME = …`, `NAME: …`, `NAME = …`): RV12's kind (OBJECT_HIDDEN tested as
//     0x01000000, CE's OBJECT_IN_LEFT_HAND). Needs raw/fallout2-ce/src (local only, as parity).
//   - intrinsics (dh2check.flagMapTry, src/flagcheck.ts), every object of the maps:
//     interpreter_extra.cc opGetObjectType FID_TYPE(obj->fid); opGetItemType itemGetType for an item,
//     −1 otherwise (proto_types.h; item.cc itemGetType: the Shiv is ITEM_TYPE_MISC); opObjectIsOpen
//     proto_instance.cc objectIsOpen (obj->frame != 0); opObjectIsLocked objectIsLocked (a container's
//     CONTAINER_FLAG_LOCKED, a door's DOOR_FLAG_LOCKED: the map's open flags); opGetCritterState
//     (dead: CRITTER_STATE_DEAD; else NORMAL, PRONE on a knockdown, | the DAM_CRIP results).
//
//   node tools/flagcheck.mjs [--maps a,b] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

const DEFAULT_MAPS = ['artemple', 'arvillag', 'klamall', 'denbus1', 'modmain', 'vctycocl', 'redment', 'ncr1', 'sfchina']
const CE_FILES = [
    'obj_types.h',
    'proto_types.h',
    'combat_defs.h',
    'animation.h',
    'stat_defs.h',
    'skill_defs.h',
    'perk_defs.h',
    'trait_defs.h',
    'item.h',
    'critter.h',
    'scripts.h',
    'interpreter_extra.cc',
    'map_defs.h',
    'party_member.h',
]

/** A C constant expression of numbers, names already known, | & << >> ~ + - ( ): its value, or null. */
export function evalConst(expr, known) {
    const src = expr
        .replace(/\/\/.*$/, '')
        .replace(/\/\*.*?\*\//g, '')
        .trim()
        .replace(/(\d)[uUlL]+\b/g, '$1')
    if (!src || !/^[\w\s|&<>~+\-()x]*$/.test(src)) {
        return null
    }
    let ok = true
    const js = src.replace(/\b[A-Za-z_]\w*\b/g, (n) => {
        if (/^0x/i.test(n)) {
            return n
        }
        if (known.has(n)) {
            return String(known.get(n))
        }
        ok = false
        return '0'
    })
    if (!ok) {
        return null
    }
    try {
        const v = Function(`"use strict"; return (${js})`)()
        return Number.isFinite(v) ? v | 0 : null
    } catch {
        return null
    }
}

/** CE's constants: `#define NAME value` and enum members (an implicit one counts on from the last). */
export function ceConstants(text, known = new Map()) {
    const lines = text.split(/\r?\n/)
    let inEnum = false
    let next = 0
    for (const raw of lines) {
        const line = raw.replace(/\/\/.*$/, '')
        const def = line.match(/^#define\s+([A-Z][A-Z0-9_]*)\s+(.+)$/)
        if (def) {
            const v = evalConst(def[2].replace(/^\((.*)\)$/, '$1'), known)
            if (v !== null) {
                known.set(def[1], v)
            }
            continue
        }
        if (/\benum\b/.test(line) && !/;/.test(line)) {
            inEnum = true
            next = 0
        }
        if (!inEnum) {
            continue
        }
        if (/^\s*}/.test(line)) {
            inEnum = false
            continue
        }
        const m = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*(?:=\s*([^,]+))?,?\s*$/)
        if (m) {
            const v = m[2] !== undefined ? evalConst(m[2], known) : next
            if (v !== null) {
                known.set(m[1], v)
                next = v + 1
            }
        }
    }
    return known
}

/** DH2's constants named like CE's: [name, value text, file:line]. */
export function dh2Constants(text, file, names) {
    const out = []
    text.split(/\r?\n/).forEach((line, i) => {
        const re = /(?:\bconst\s+|^\s*|[{,]\s*)([A-Z][A-Z0-9_]*)\s*(?:[:=])\s*([^,;\n}]+)/g
        for (const m of line.matchAll(re)) {
            if (names.has(m[1]) && !/^\s*(\/\/|\*)/.test(line)) {
                out.push([m[1], m[2].trim(), `${file}:${i + 1}`])
            }
        }
    })
    return out
}

export function compareConstants(ce, found, dh2Known) {
    const out = []
    for (const [name, expr, where] of found) {
        const v = evalConst(expr, dh2Known)
        if (v === null) {
            continue // (not a plain number: a table, a call)
        }
        if (v !== ce.get(name)) {
            out.push({
                key: `constant ${name}`,
                text: `${where}: CE ${ce.get(name)} (0x${(ce.get(name) >>> 0).toString(16)}), DH2 ${v} (0x${(v >>> 0).toString(16)})`,
            })
        }
    }
    return out
}

// interpreter_extra.cc opGetCritterState / combat_defs.h
export const CRITTER_STATE_NORMAL = 0
export const CRITTER_STATE_DEAD = 1
export const CRITTER_STATE_PRONE = 2
export const DAM_KNOCKED_OUT = 0x01
export const DAM_CRIP = 0x04 | 0x08 | 0x10 | 0x20 | 0x40 // obj_types.h: the four limbs and DAM_BLIND
export const LOCKED = 0x02000000 // obj_types.h CONTAINER_FLAG_LOCKED, DOOR_FLAG_LOCKED

/** CE's answers for a flagMapTry object. */
export function ceFlags(o) {
    const want = {
        type: (o.fid >>> 24) & 0xf,
        subtype: o.pidType === 0 ? o.protoSubtype : -1,
        open: o.frame !== 0 ? 1 : 0,
    }
    if (o.lockFlags !== null) {
        want.locked = (o.lockFlags & LOCKED) !== 0 ? 1 : 0
    }
    if (o.pidType === 1) {
        if (o.dead) {
            want.state = CRITTER_STATE_DEAD
        } else if ((o.results & DAM_KNOCKED_OUT) !== 0) {
            want.state = CRITTER_STATE_PRONE
        } else {
            want.state = (o.knockdown ? CRITTER_STATE_PRONE : CRITTER_STATE_NORMAL) | (o.results & DAM_CRIP)
        }
    }
    return want
}

function walk(dir, into = []) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name)
        if (e.isDirectory()) {
            walk(p, into)
        } else if (e.name.endsWith('.ts')) {
            into.push(p)
        }
    }
    return into
}

async function main() {
    const args = process.argv.slice(2)
    const opt = (name, def) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : def
    }
    const root = path.join(here, '..')
    const groups = new Map()
    const note = (key, text) => {
        if (!groups.has(key)) {
            groups.set(key, [])
        }
        groups.get(key).push(text)
    }
    const t0 = Date.now()
    // the constants
    let ceDir = path.join(root, 'raw', 'fallout2-ce', 'src')
    if (!fs.existsSync(ceDir)) {
        ceDir = path.join(root, '..', '..', '..', 'raw', 'fallout2-ce', 'src')
    }
    let constants = 0
    let ceCount = 0
    if (fs.existsSync(ceDir)) {
        const ce = new Map()
        for (const f of CE_FILES) {
            const p = path.join(ceDir, f)
            if (fs.existsSync(p)) {
                ceConstants(fs.readFileSync(p, 'utf8'), ce)
            }
        }
        ceCount = ce.size
        const names = new Set(ce.keys())
        const dh2Known = new Map(ce) // (a DH2 constant built from others: CE's values for those)
        for (const file of walk(path.join(root, 'src'))) {
            const rel = path.relative(root, file).replace(/\\/g, '/')
            const found = dh2Constants(fs.readFileSync(file, 'utf8'), rel, names)
            constants += found.length
            for (const f of compareConstants(ce, found, dh2Known)) {
                note(f.key, f.text)
            }
        }
    } else {
        note('constants: no raw/fallout2-ce/src', 'skipped')
    }
    // the intrinsics
    const data = dataDir(root, undefined)
    const maps = opt('--maps')
        ? opt('--maps').split(',')
        : DEFAULT_MAPS.filter((m) => fs.existsSync(path.join(data, 'maps', m + '.json')))
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const port = Number(process.env.FLAGCHECK_PORT || 8182)
    const server = await startServer(root, data, port)
    let session = null
    let objects = 0
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        for (const map of maps) {
            const r = await withTimeout(
                session.page.evaluate((m) => window.dh2check.flagMapTry(m), map),
                180000,
                'flagMapTry ' + map,
            )
            if (typeof r === 'string') {
                note('map: ' + r, map)
                continue
            }
            // the map file's lock flags (a door's open flags, else the data flags: CE map.cc objectRead)
            const mj = JSON.parse(fs.readFileSync(path.join(data, 'maps', map + '.json'), 'utf8'))
            const byKey = new Map()
            ;(mj.levels ?? []).forEach((lv, e) => {
                for (const jo of lv.objects ?? []) {
                    if (jo.position) {
                        const k = `${e}:${jo.pid >>> 0}:${jo.position.y * 200 + jo.position.x}`
                        byKey.set(k, byKey.has(k) ? null : jo) // (two alike on a tile: left out)
                    }
                }
            })
            for (const o of r) {
                objects++
                const jo = byKey.get(`${o.elevation}:${o.pid}:${o.tile}`)
                // (a scripted object's lock is its scripts' from the map's entry on)
                o.lockFlags =
                    jo && !o.scripted && (o.pidType === 0 || o.pidType === 2)
                        ? ((o.pidType === 2 ? jo.extra?.openFlags : jo.dataFlags) ?? 0)
                        : null
                const want = ceFlags(o)
                const where = `${map} e${o.elevation} #${o.index} pid 0x${(o.pid >>> 0).toString(16)} (${o.art})`
                for (const [k, op] of [
                    ['type', 'obj_type'],
                    ['subtype', 'obj_item_subtype'],
                    ['open', 'obj_is_open'],
                    ['locked', 'obj_is_locked'],
                    ['state', 'critter_state'],
                ]) {
                    if (k in want && o.got[k] !== want[k]) {
                        note(`${op} (${o.typeName})`, `${where}: CE ${want[k]}, DH2 ${o.got[k]}`)
                    }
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
        `flagcheck: ${constants} constants named as CE's (of ${ceCount}), ${objects} map objects on ${maps.length} maps in ${Math.round((Date.now() - t0) / 1000)} s, ${keys.length} groups differ`,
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
