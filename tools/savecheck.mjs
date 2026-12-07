// npm run savecheck — the deep save / load check (dh2check.saveCheck, src/savecheck.ts). DH2 test
// tooling. Per map: the seeded changes of play, a deep snapshot of every object (flags, visibility,
// art, name, corpse pose, doors, inventory with loaded ammo, hands and armor, LVARs) plus the dude, the
// GVARs, MVARs and the script timers; then a save and a load (CE loadsave.cc keeps all of it), and a
// trip to another map and back (CE map.cc's map cache keeps all of it but the script timers,
// queue.cc _queue_leaving_map). Every field that differs is a finding; the summary groups them by
// field (object uids folded).
//
//   node tools/savecheck.mjs [--maps a,b] [--all] [--seed S] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

const DEFAULT_MAPS = [
    'artemple',
    'arvillag',
    'klamall',
    'klatoxcv',
    'denbus1',
    'modmain',
    'vctycocl',
    'gecksetl',
    'redment',
    'ncr1',
    'newr1',
    'sfchina',
]
const WEAPON = 8 // 10mm pistol
const AMMO = 29 // 10mm JHP
const ARMOR = 74 // leather jacket

/** A diff path with the object uids folded: "objects.123.flags" → "objects.*.flags". */
export function foldPath(p) {
    return p
        .replace(/^objects\.\d+/, 'objects.*')
        .replace(/\.(inventory|hands)\.\d+/g, '.$1.*')
        .replace(/^timers\.\d+/, 'timers.*')
        .replace(/\.lvars\.\d+/, '.lvars.*')
        .replace(/^(gvars|mvars\.[^.]+)\.\d+/, '$1.*')
}

/** maps.txt map_name entries that have a converted map (as tools/autocheck.mjs gameMaps). */
function gameMaps(data) {
    const text = fs.readFileSync(path.join(data, 'data', 'data', 'maps.txt'), 'latin1')
    const names = []
    for (const m of text.matchAll(/^\s*map_name\s*=\s*([^;\r\n]+)/gim)) {
        const name = m[1].trim().toLowerCase()
        if (fs.existsSync(path.join(data, 'maps', name + '.json')) && !names.includes(name)) {
            names.push(name)
        }
    }
    return names
}

async function main() {
    const args = process.argv.slice(2)
    const opt = (name, def) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : def
    }
    const seed = Number(opt('--seed', 1))
    const root = path.join(here, '..')
    const data = dataDir(root, undefined)
    const maps = opt('--maps')
        ? opt('--maps').split(',')
        : args.includes('--all')
          ? gameMaps(data)
          : DEFAULT_MAPS.filter((m) => fs.existsSync(path.join(data, 'maps', m + '.json')))
    const t0 = Date.now()
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const port = Number(process.env.SAVECHECK_PORT || 8172)
    const server = await startServer(root, data, port)
    const results = []
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        for (let i = 0; i < maps.length; i++) {
            const map = maps[i]
            if (!session || i % 10 === 0) {
                if (session) {
                    await close(session.browser)
                }
                session = await boot(base, map, 'lua')
            }
            const other = map === 'arvillag' ? 'artemple' : 'arvillag'
            const r = await withTimeout(
                session.page.evaluate((o) => window.dh2check.saveCheck(o), {
                    map,
                    other,
                    seed: seed + i,
                    weapon: WEAPON,
                    ammo: AMMO,
                    armor: ARMOR,
                }),
                240000,
                `saveCheck ${map}`,
            ).catch((e) => ({ map, status: 'error', reason: e.message.split('\n')[0] }))
            results.push(r)
            const n = (r.saveLoad?.length ?? 0) + (r.revisit?.length ?? 0)
            console.log(
                `${r.status === 'ok' ? (n ? 'DIFF' : 'ok  ') : r.status} ${map}${r.reason ? ` (${r.reason.split('\n')[0]})` : ''}: ${r.objects ?? 0} objects, ${r.changed?.length ?? 0} changes, ${r.saveLoad?.length ?? 0} save/load and ${r.revisit?.length ?? 0} revisit differences`,
            )
            if (r.status === 'error') {
                await close(session.browser)
                session = null
            }
        }
    } finally {
        if (session) {
            await close(session.browser)
        }
        server.kill()
    }
    const groups = new Map()
    for (const r of results) {
        for (const [kind, list] of [
            ['save/load', r.saveLoad],
            ['revisit', r.revisit],
        ]) {
            for (const d of list ?? []) {
                const key = `${kind} ${foldPath(d.path)}`
                if (!groups.has(key)) {
                    groups.set(key, [])
                }
                groups.get(key).push({ map: r.map, ...d })
            }
        }
    }
    const keys = [...groups.keys()].sort()
    if (args.includes('--json')) {
        console.log(JSON.stringify(Object.fromEntries(keys.map((k) => [k, groups.get(k)])), null, 1))
    } else {
        for (const k of keys) {
            const g = groups.get(k)
            const f = g[0]
            console.log(
                `${k}: ${g.length}× — ${f.map} ${f.path}: ${JSON.stringify(f.before)} → ${JSON.stringify(f.after)}`,
            )
            if (args.includes('--verbose')) {
                for (const x of g.slice(1, 6)) {
                    console.log(`    ${x.map} ${x.path}: ${JSON.stringify(x.before)} → ${JSON.stringify(x.after)}`)
                }
            }
        }
    }
    const bad = results.filter((r) => r.status !== 'ok').length
    console.log(
        `savecheck: ${results.length - bad}/${maps.length} maps (seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${keys.length} fields differ${bad ? `, ${bad} maps not checked` : ''}`,
    )
    if (keys.length || bad) {
        process.exitCode = 1
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => {
        console.error(e)
        process.exit(2)
    })
}
