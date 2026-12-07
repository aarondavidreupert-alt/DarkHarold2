// npm run proccheck — which script procs the engine runs, and what each sees, against fallout2-ce.
// dh2check.procTry (src/proccheck.ts) puts a probe script on a scenery object, an item and critters
// next to the dude, sets their source_obj / target_obj / fixed_param to stale markers and runs the
// engine's paths. Expected, per CE's call sites (scriptSetObjects(sid, source, target) /
// scriptSetFixedParam; scriptExecProc runs the proc with self_obj the script's object, and whatever
// it does not set stays as it was):
//   use scenery          proto_instance.cc _obj_use: use_p_proc, the user, the object
//   pick up item         _obj_pickup: pickup_p_proc, the critter, the item
//   use item (inventory) _obj_use_item: use_p_proc, the critter, the item
//   drop item            _obj_drop: the owner's is_dropping_p_proc (the item, none), then the item's
//                        drop_p_proc (the owner, the item)
//   look at / examine    _obj_look_at / _obj_examine: look_at_p_proc / description_p_proc, the
//                        viewer, the object
//   skill on scenery     _obj_use_skill_on: use_skill_on_p_proc, the user, the object
//   use item on scenery  _protinst_use_item_on: the item's use_obj_on_p_proc (the user, the target),
//                        then — its return value 0 — the target's (the user, the item)
//   push                 actions.cc actionPush: push_p_proc, the pusher, the critter
//   spatial              scripts.cc _scr_chk_spatial (scriptsCheckSpatials): spatial_p_proc, the
//                        object that stepped on it, none
//   critter_dmg          interpreter_extra.cc opCritterDamage → actions.cc actionDamage: an attack by
//                        a hidden object (pid −1) with no weapon; combat.cc _apply_damage →
//                        _damage_object: damage_p_proc, that object, none, the damage
//   kill by the dude     combat.cc _damage_object (DAM_DEAD): destroy_p_proc, whoHitMe, none
//   kill_critter         opKillCritter → critter.cc critterKill: no proc
//   destroy_object       opDestroyObject → object.cc objectDestroy (_obj_remove): destroy_p_proc,
//                        nothing set
//
//   node tools/proccheck.mjs [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

export const STALE_FIXED = 4242
const S = 'stale source'
const T = 'stale target'
const F = STALE_FIXED

/** CE: the procs each action runs, in order — [proc, on (the script's object), source, target,
 *  fixed param]. */
export const CE_PROCS = {
    'use scenery': [['use_p_proc', 'scenery', 'dude', 'scenery', F]],
    'pick up item': [['pickup_p_proc', 'item', 'dude', 'item', F]],
    'use item from inventory': [['use_p_proc', 'item', 'dude', 'item', F]],
    'drop item': [['drop_p_proc', 'item', 'dude', 'item', F]],
    'critter drops item': [['is_dropping_p_proc', 'critter', 'held item', 'none', F]],
    'look at scenery': [['look_at_p_proc', 'scenery', 'dude', 'scenery', F]],
    'examine scenery': [['description_p_proc', 'scenery', 'dude', 'scenery', F]],
    'skill on scenery': [['use_skill_on_p_proc', 'scenery', 'dude', 'scenery', F]],
    'use item on scenery': [
        ['use_obj_on_p_proc', 'item', 'dude', 'scenery', F],
        ['use_obj_on_p_proc', 'scenery', 'dude', 'item', F],
    ],
    'push critter': [['push_p_proc', 'critter', 'dude', 'critter', F]],
    spatial: [['spatial_p_proc', 'scenery', 'dude', 'none', F]],
    critter_dmg: [['damage_p_proc', 'critter', 'another object', 'none', 1]],
    'kill by the dude': [['destroy_p_proc', 'critter', 'dude', 'none', F]],
    kill_critter: [],
    destroy_object: [['destroy_p_proc', 'critter 3', S, T, F]],
}

const fmt = (l) => l.map(([p, on, s, t, f]) => `${on}.${p}(source ${s}, target ${t}, fixed ${f})`).join('; ') || 'nothing'

export function compare(r) {
    const want = CE_PROCS[r.action]
    if (!want) {
        return [{ key: 'unknown action', text: r.action }]
    }
    const out = []
    if (r.error) {
        out.push({ key: `${r.action}: error`, text: r.error.split('\n')[0] })
    }
    // (self_obj is checked apart: always the script's own object)
    for (const x of r.seen ?? []) {
        if (x.self !== x.on) {
            out.push({ key: `${r.action}: self_obj`, text: `${x.on}.${x.proc}: self ${x.self}` })
        }
    }
    const got = (r.seen ?? []).map((x) => [x.proc, x.on, x.source, x.target, x.fixed])
    if (JSON.stringify(got) !== JSON.stringify(want)) {
        out.push({ key: r.action, text: `CE ${fmt(want)} — DH2 ${fmt(got)}` })
    }
    return out
}

async function main() {
    const args = process.argv.slice(2)
    const root = path.join(here, '..')
    const data = dataDir(root, undefined)
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    // a generic scenery object, a rock (a misc item), a plain critter (pid 0x1000001 onward)
    const scenery = Object.values(pro.scenery).find((p) => p?.extra?.subType === 5)
    const item = pro.items[19] ?? Object.values(pro.items).find((p) => p?.extra?.subType === 5)
    const critter = Object.values(pro.critters).find((p) => p?.extra?.baseStats && p.pid !== 0)
    const t0 = Date.now()
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const port = Number(process.env.PROCCHECK_PORT || 8180)
    const server = await startServer(root, data, port)
    let session = null
    let results = []
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        results = await withTimeout(
            session.page.evaluate((o) => window.dh2check.procTry(o), {
                scenery: (0x2000000 | scenery.pid) >>> 0,
                item: item.pid,
                critter: (0x1000000 | critter.pid) >>> 0,
                skill: 'Lockpick',
            }),
            120000,
            'procTry',
        )
    } finally {
        if (session) {
            await close(session.browser)
        }
        server.kill()
    }
    const groups = new Map()
    for (const r of results) {
        for (const f of compare(r)) {
            if (!groups.has(f.key)) {
                groups.set(f.key, [])
            }
            groups.get(f.key).push(f.text)
        }
    }
    const missing = Object.keys(CE_PROCS).filter((a) => !results.some((r) => r.action === a))
    for (const a of missing) {
        groups.set(`${a}: not run`, ['the action did not run'])
    }
    const keys = [...groups.keys()].sort()
    if (args.includes('--json')) {
        console.log(JSON.stringify(Object.fromEntries(keys.map((k) => [k, groups.get(k)])), null, 1))
    } else {
        for (const k of keys) {
            const g = groups.get(k)
            console.log(`${k}: ${g[0]}`)
            if (args.includes('--verbose')) {
                for (const x of g.slice(1, 6)) {
                    console.log(`    ${x}`)
                }
            }
        }
    }
    console.log(
        `proccheck: ${results.length} actions in ${Math.round((Date.now() - t0) / 1000)} s, ${keys.length} differ`,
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
