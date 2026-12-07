// npm run fidcheck — obj_art_fid, art_anim and obj_pid against fallout2-ce:
//   - every object of the maps (dh2check.fidMapTry, src/fidcheck.ts): interpreter_extra.cc
//     opGetObjectFid returns obj->fid, which map.cc mapLoad (objectRead) takes from the .map file
//     (the converted maps' frmPID: npm run mapfilecheck checks those), opGetFidAnim its bits 16–23,
//     opGetObjectPid obj->pid, and opObjectIsCarryingObjectWithPid inventory.cc
//     objectGetCarriedQuantityByPid (every matching stack, bags included) over the map's inventory
//     (an object found by pid and tile on the map JSON: one that moved, or two alike, are left out, and
//     so is one with a script of its own, whose procs fill or empty it as CE's do);
//   - the dude with seeded armor, hand items, active hand and stance (dh2check.fidDudeTry): art.cc
//     buildFid(OBJ_TYPE_CRITTER, the armor proto's fid for the gender, else the unarmored line —
//     inventory.cc _adjust_fid —, the animation — ANIM_STAND 0, ANIM_WALK 1, ANIM_RUNNING 19 —, the
//     active hand weapon's animation code, rotation 0);
//   - critters killed at each rotation (dh2check.fidDeathTry): the corpse's rotation bits, art.cc
//     buildFid as actions.cc _show_damage_to_object calls it (rotation + 1) — for ANIM_FALL_BACK 20 –
//     ANIM_FALL_FRONT_BLOOD 35 but ANIM_FIRE_DANCE 33, the rotation when its file (.fr<rotation − 1>,
//     art.cc artBuildFilePath) exists, else ROTATION_E (.fr0) when that does, else 0 — the files
//     looked up in the Fallout 2 install's critter.dat / patch000.dat (DH2_FALLOUT2_DIR names it;
//     without one this part is skipped).
//
//   node tools/fidcheck.mjs [--maps a,b] [--cases N] [--deaths N] [--seed S] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'
import { masterDatPath, openDat } from './dat2.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

const DEFAULT_MAPS = ['artemple', 'arvillag', 'klamall', 'denbus1', 'modmain', 'vctycocl', 'redment', 'ncr1', 'sfchina']
export const ANIM_STAND = 0
export const ANIM_WALK = 1
export const ANIM_RUNNING = 19

/** art.cc buildFid for a critter at rotation 0. */
export function ceCritterFid(frmId, anim, weaponCode) {
    return ((1 << 24) | ((anim & 0xff) << 16) | ((weaponCode & 0xf) << 12) | (frmId & 0xfff)) >>> 0
}

/** interpreter_extra.cc opGetFidAnim. */
export const ceArtAnim = (fid) => (fid & 0xff0000) >>> 16

/** inventory.cc objectGetCarriedQuantityByPid over a map JSON inventory. */
export function ceCarried(inventory, pid) {
    let q = 0
    for (const it of inventory ?? []) {
        if (it.pid >>> 0 === pid) {
            q += it.amount ?? 1
        }
        q += ceCarried(it.inventory, pid)
    }
    return q
}

/** The dude's fid for a fidDudeTry result. */
export function ceDudeFid(c, r) {
    const frmId = r.armorFid >= 0 ? r.armorFid & 0xfff : r.baseIndex
    let anim = ANIM_STAND
    if (c.stance !== 'stand') {
        // (whether the dude may run — load, crippled legs, sneaking — is the walk's: the anim it began)
        anim = r.moving === 'run' ? ANIM_RUNNING : r.moving === 'walk' ? ANIM_WALK : ANIM_STAND
    }
    return ceCritterFid(frmId, anim, r.weaponCode)
}

export const ANIM_FALL_BACK = 20
export const ANIM_FIRE_DANCE = 33
export const ANIM_FALL_FRONT_BLOOD = 35

/** art.cc buildFid's rotation for a critter animation asked at `rotation` (actions.cc passes
 *  obj->rotation + 1); `exists(r)` says whether the art file for rotation r is there. */
export function ceFidRotation(anim, rotation, exists) {
    if (anim === ANIM_FIRE_DANCE || anim < ANIM_FALL_BACK || anim > ANIM_FALL_FRONT_BLOOD) {
        return 0
    }
    if (exists(rotation)) {
        return rotation
    }
    return rotation !== 1 && exists(1) ? 1 : 0
}

/** The critter art files of an install: critter.dat, patch000.dat and loose data/art/critters. */
export function openCritterArt(installDir) {
    const dats = ['patch000.dat', 'critter.dat']
        .map((n) => path.join(installDir, n))
        .filter((p) => fs.existsSync(p))
        .map(openDat)
    const has = (name) => fs.existsSync(path.join(installDir, 'data', name)) || dats.some((d) => d.has(name))
    return { has, close: () => dats.forEach((d) => d.close()) }
}

export function makeDeathCases(critterPids, n, seed) {
    const d = dice(seed)
    const out = []
    for (let i = 0; i < n; i++) {
        out.push({ pid: d.pick(critterPids), orientation: i % 6, animate: d.chance(0.6) })
    }
    return out
}

export function makeDudeCases(armorPids, handPids, n, seed) {
    const d = dice(seed)
    const out = []
    for (let i = 0; i < n; i++) {
        out.push({
            armor: d.chance(0.4) ? -1 : d.pick(armorPids),
            left: d.chance(0.4) ? -1 : d.pick(handPids),
            right: d.chance(0.4) ? -1 : d.pick(handPids),
            activeHand: d.chance(0.5) ? 'leftHand' : 'rightHand',
            stance: d.pick(['stand', 'walk', 'run']),
        })
    }
    return out
}

async function main() {
    const args = process.argv.slice(2)
    const opt = (name, def) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : def
    }
    const n = Number(opt('--cases', 600))
    const seed = Number(opt('--seed', 1))
    const root = path.join(here, '..')
    const data = dataDir(root, undefined)
    const maps = opt('--maps')
        ? opt('--maps').split(',')
        : DEFAULT_MAPS.filter((m) => fs.existsSync(path.join(data, 'maps', m + '.json')))
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    const items = Object.values(pro.items).filter(Boolean)
    const armorPids = items.filter((p) => p.extra?.subType === 0).map((p) => p.pid)
    const handPids = items.filter((p) => p.extra?.subType === 3 || p.extra?.subType === 5).map((p) => p.pid)
    const cases = makeDudeCases(armorPids, handPids, n, seed)
    const t0 = Date.now()
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const port = Number(process.env.FIDCHECK_PORT || 8179)
    const server = await startServer(root, data, port)
    const groups = new Map()
    const note = (key, text) => {
        if (!groups.has(key)) {
            groups.set(key, [])
        }
        groups.get(key).push(text)
    }
    let session = null
    let objects = 0
    let carried = 0
    const treeOf = (inv, into = []) => {
        for (const it of inv ?? []) {
            into.push(it.pid >>> 0)
            treeOf(it.inventory, into)
        }
        return into
    }
    let dudes = 0
    let deaths = 0
    const nDeaths = Number(opt('--deaths', 96))
    const installDir = process.env.DH2_FALLOUT2_DIR || (masterDatPath() ? path.dirname(masterDatPath()) : null)
    const art = installDir && fs.existsSync(path.join(installDir, 'critter.dat')) ? openCritterArt(installDir) : null
    // half the deaths among art lines with FRMs split by direction (their ANIM_FALL_BACK one), half not
    const lst = JSON.parse(fs.readFileSync(path.join(data, 'lut', 'lst', 'art_critters.json'), 'utf8'))
    const critterProtos = Object.values(pro.critters).filter((p) => p && p.pid !== 0 && lst[p.frmPID & 0xfff]?.frm)
    const isSplit = (p) => art?.has(`art/critters/${lst[p.frmPID & 0xfff].frm}ba.fr0`)
    const splitPids = critterProtos.filter(isSplit).map((p) => (0x1000000 | p.pid) >>> 0)
    const otherPids = critterProtos.filter((p) => !isSplit(p)).map((p) => (0x1000000 | p.pid) >>> 0)
    const deathCases = art
        ? [...makeDeathCases(splitPids, nDeaths / 2, seed), ...makeDeathCases(otherPids, nDeaths / 2, seed + 1)]
        : []
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        for (let i = 0; i < cases.length; i += 200) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.fidDudeTry(cs), cases.slice(i, i + 200)),
                180000,
                'fidDudeTry',
            )
            for (const x of r) {
                const c = cases[x.case + i]
                if (x.error) {
                    note('dude: error', x.error.split('\n')[0])
                    continue
                }
                dudes++
                const want = ceDudeFid(c, x)
                const hex = (v) => '0x' + (v >>> 0).toString(16)
                if (x.fid !== want) {
                    note(
                        `dude ${c.stance}: obj_art_fid`,
                        `armor ${c.armor} hands ${c.left}/${c.right} active ${c.activeHand} (walk began ${x.moving || '-'}): CE ${hex(want)}, DH2 ${hex(x.fid)}`,
                    )
                } else if (x.anim !== ceArtAnim(want)) {
                    note('dude: art_anim', `fid ${hex(want)}: CE ${ceArtAnim(want)}, DH2 ${x.anim}`)
                }
            }
        }
        for (const map of maps) {
            const r = await withTimeout(
                session.page.evaluate((m) => window.dh2check.fidMapTry(m), map),
                240000,
                `fidMapTry ${map}`,
            ).catch((e) => e.message)
            if (typeof r === 'string') {
                note('map: error', `${map}: ${r.split('\n')[0]}`)
                continue
            }
            // the map JSON's objects, by elevation, pid and tile (two alike: none)
            const json = JSON.parse(fs.readFileSync(path.join(data, 'maps', map + '.json'), 'utf8'))
            const byKey = new Map()
            ;(json.levels ?? []).forEach((l, e) => {
                for (const jo of l.objects ?? []) {
                    const key = `${e}:${jo.pid >>> 0}:${jo.position.y * 200 + jo.position.x}`
                    byKey.set(key, byKey.has(key) ? null : jo)
                }
            })
            for (const o of r) {
                objects++
                const where = `${map} e${o.elevation} #${o.index} pid 0x${o.pid.toString(16)} (${o.art}${o.dead ? ', dead' : ''}${o.playing ? ', ' + o.playing : ''})`
                if (o.objPid !== o.pid) {
                    note(`obj_pid (${o.type})`, `${where}: CE 0x${o.pid.toString(16)}, DH2 0x${o.objPid.toString(16)}`)
                }
                const jo = byKey.get(`${o.elevation}:${o.pid}:${o.tile}`)
                if (jo && o.carrying && !o.scripted) {
                    carried++
                    const pids = new Set([...Object.keys(o.carrying).map(Number), ...treeOf(jo.inventory)])
                    for (const pid of pids) {
                        const want = ceCarried(jo.inventory, pid)
                        const got = o.carrying[pid] ?? 0
                        if (want !== got) {
                            note(
                                `obj_is_carrying_obj_pid (${o.type})`,
                                `${where} item 0x${pid.toString(16)}: CE ${want}, DH2 ${got}`,
                            )
                        }
                    }
                }
                if (o.mapFid === null) {
                    continue
                }
                if (o.playing) {
                    // a script's animation under way since the load (walking, lying down): CE's fid
                    // follows it too (animation.cc objectSetFid), the file's no longer applies
                    continue
                }
                if (o.fid !== o.mapFid) {
                    note(
                        `obj_art_fid (${o.type}${o.dead ? ', dead' : ''})`,
                        `${where}: CE 0x${o.mapFid.toString(16)}, DH2 0x${o.fid.toString(16)}`,
                    )
                } else if (o.anim !== ceArtAnim(o.mapFid)) {
                    note('art_anim', `${where}: CE ${ceArtAnim(o.mapFid)}, DH2 ${o.anim}`)
                }
            }
        }
        for (let i = 0; i < deathCases.length; i += 48) {
            await session.page.evaluate(() => window.dh2check.enterMap('artemple'))
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.fidDeathTry(cs), deathCases.slice(i, i + 48)),
                120000,
                'fidDeathTry',
            )
            for (const x of r) {
                const c = deathCases[x.case + i]
                if (x.error) {
                    note('death: error', x.error.split('\n')[0])
                    continue
                }
                if (!x.dead) {
                    note('death: animation did not end', `pid 0x${c.pid.toString(16)} ${x.art}`)
                    continue
                }
                deaths++
                const name = x.art.split('/').pop()
                const want = ceFidRotation(ceArtAnim(x.fid), c.orientation + 1, (r2) =>
                    art.has(`art/critters/${name}.fr${r2 - 1}`),
                )
                const got = x.fid >>> 28
                if (got !== want) {
                    note(
                        `death: obj_art_fid rotation (anim ${ceArtAnim(x.fid)})`,
                        `pid 0x${c.pid.toString(16)} ${name} rotation ${c.orientation}: CE ${want}, DH2 ${got}`,
                    )
                }
            }
        }
    } finally {
        art?.close()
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
        `fidcheck: ${objects} map objects on ${maps.length} maps (${carried} inventories), ${dudes}/${n} dude cases, ${art ? `${deaths}/${deathCases.length} deaths` : 'no deaths (no Fallout 2 install)'} (seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${keys.length} groups differ`,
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
