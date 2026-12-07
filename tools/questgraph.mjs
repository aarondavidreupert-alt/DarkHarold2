// Quest graphs for `npm run questcheck` (DH2 tooling): reads data/data/quests.txt, the decompiled
// scripts (data/scripts/*.lua, pipeline stage decompile_scripts) and the maps, and lists for every
// quest the ways the scripts move its GVAR on — entry procedure, the dialogue options or calls on
// the way, and the requirements. Generated from the user's install: write it outside the repo.
//
//   node tools/questgraph.mjs [--data <checkout>] [--locations Arroyo,Klamath] [--out file.json]

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseLuaScript, findPaths, parseQuestsTxt } from '../js/autocheck/questGraph.js'

const here = path.dirname(fileURLToPath(import.meta.url))

function readMsg(file) {
    const out = {}
    if (!fs.existsSync(file)) return out
    const text = fs.readFileSync(file, 'latin1')
    for (const m of text.matchAll(/\{(\d+)\}\{[^}]*\}\{([^}]*)\}/g)) out[Number(m[1])] = m[2].trim()
    return out
}

/** script name (lower case) → [{map, elevation, x, y, kind}] */
export function scriptPlaces(dataRoot) {
    const places = {}
    const add = (s, p) => {
        if (!s) return
        const k = String(s).toLowerCase()
        ;(places[k] ??= []).push(p)
    }
    // an object without its own script runs its proto's (Obj.loadScript, map/prefetch.ts
    // objectScriptName: scriptPID / scriptID, the scripts.lst line) — lockers, generic doors …
    let pro = {}
    let lst = []
    try {
        pro = JSON.parse(fs.readFileSync(path.join(dataRoot, 'proto/pro.json'), 'utf8'))
        lst = fs
            .readFileSync(path.join(dataRoot, 'data/scripts/scripts.lst'), 'latin1')
            .split(/\r?\n/)
            .map((l) => l.split(/[\s;]/)[0].replace(/\.int$/i, ''))
    } catch {
        // no protos: map scripts only
    }
    const protoScript = (o) => {
        const p = pro[o.type === 'item' ? 'items' : o.type === 'critter' ? 'critters' : o.type]?.[o.pidID]
        const sid = p?.extra?.scriptPID ?? p?.extra?.scriptID ?? -1
        return sid >= 0 ? lst[sid & 0xffff] || null : null
    }
    const mapsDir = path.join(dataRoot, 'maps')
    for (const f of fs.readdirSync(mapsDir)) {
        if (!f.endsWith('.json') || f.endsWith('.images.json')) continue
        let m
        try {
            m = JSON.parse(fs.readFileSync(path.join(mapsDir, f), 'utf8'))
        } catch {
            continue
        }
        const map = f.replace(/\.json$/, '')
        add(m.script, { map, elevation: m.startElevation ?? 0, kind: 'map' })
        ;(m.levels ?? []).forEach((lv, elevation) => {
            for (const o of lv.objects ?? []) {
                add(o.script ?? protoScript(o), {
                    map,
                    elevation,
                    x: o.position?.x,
                    y: o.position?.y,
                    kind: o.type,
                    pid: o.pid,
                    proto: !o.script,
                })
            }
            for (const s of lv.spatials ?? []) {
                add(s.script, { map, elevation, tile: s.tileNum ?? s.tile, kind: 'spatial' })
            }
        })
    }
    return places
}

const skillConsts = (c) => Object.fromEntries(Object.entries(c).filter(([k]) => k.startsWith('SKILL_')))

export function buildQuests(dataRoot, locationNames) {
    const quests = parseQuestsTxt(fs.readFileSync(path.join(dataRoot, 'data/data/quests.txt'), 'latin1'))
    const mapMsg = readMsg(path.join(dataRoot, 'data/text/english/game/map.msg'))
    const questMsg = readMsg(path.join(dataRoot, 'data/text/english/game/quests.msg'))
    const wanted = locationNames ? new Set(locationNames.map((s) => s.toLowerCase())) : null
    const picked = quests.filter((q) => !wanted || wanted.has(String(mapMsg[q.location] ?? '').toLowerCase()))

    const scriptsDir = path.join(dataRoot, 'data/scripts')
    const graphs = []
    for (const f of fs.readdirSync(scriptsDir)) {
        if (!f.endsWith('.lua')) continue
        const src = fs.readFileSync(path.join(scriptsDir, f), 'utf8')
        if (!src.includes('set_global_var')) continue
        graphs.push(parseLuaScript(f.replace(/\.lua$/, ''), src))
    }
    const places = scriptPlaces(dataRoot)
    return picked.map((q) => {
        const ways = []
        for (const g of graphs) {
            for (const p of findPaths(g, q.gvar)) {
                ways.push({ ...p, places: places[g.name.toLowerCase()] ?? [], consts: skillConsts(g.consts) })
            }
        }
        return {
            ...q,
            locationName: mapMsg[q.location] ?? String(q.location),
            title: questMsg[q.description] ?? String(q.description),
            ways,
        }
    })
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2)
    const opt = (n, d) => {
        const i = args.indexOf(n)
        return i >= 0 ? args[i + 1] : d
    }
    const data = path.resolve(opt('--data', process.env.AUTOCHECK_DATA ?? path.join(here, '..')))
    const locs = opt('--locations', 'Arroyo,Klamath').split(',')
    const quests = buildQuests(data, locs)
    const out = opt('--out', null)
    if (out) fs.writeFileSync(out, JSON.stringify(quests, null, 1))
    for (const q of quests) {
        const sets = new Set(q.ways.map((w) => `${w.script}:${w.proc}=${w.set.valueExpr}`))
        process.stdout.write(
            `${q.locationName.padEnd(8)} GVAR ${String(q.gvar).padStart(3)} ${q.displayThreshold}->${q.completedThreshold} ` +
                `${q.ways.length} ways, ${sets.size} sets  ${q.title.slice(0, 60)}\n`,
        )
    }
}
