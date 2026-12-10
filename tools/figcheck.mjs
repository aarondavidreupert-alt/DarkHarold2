// npm run figcheck — every critter figure's animation offsets against fallout2-ce. Each critter art
// line (critters.lst, through the first critter proto that uses it) with each weapon type it has art
// for (a take-out FRM: art.cc _art_get_code ANIM_TAKE_OUT), as an NPC on artemple
// (dh2check.figOffsetTry, src/figcheck.ts), in all six rotations:
//   - its single animations from the stand, each ended by the stand (animation.cc _anim_set_end:
//     _dude_stand): magic hands, dodge, hits, punch, kick, throw unarmed; dodge, hits, throw, parry,
//     thrust, swing, point, unpoint, the shots and the put-away → take-out with a weapon;
//   - the two falls and their stand-up (actions.cc actionKnockdown: ANIM_FALL_BACK →
//     ANIM_BACK_TO_STANDING, ANIM_FALL_FRONT → ANIM_PRONE_TO_STANDING);
//   - a walk and a run with turns (animation.cc _object_move) and the stand after them.
// Only animations whose FRM exists (art/critters/<name><code>.png, artAliasFid's aliases). obj->x/y
// and the walk offset along the whole run are matched with animcheck's model (tools/animcheck.mjs
// ceOffsetTrack: _object_animate, _object_move, _dude_stand). The deaths are combatanimcheck's.
//
//   node tools/figcheck.mjs [--only <art name>,...] [--parallel 12] [--verbose] [--json] [--port 8186]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { boot, close, dataDir, startServer, waitForServer, withTimeout } from './gameBrowser.mjs'
import { parseLst } from './logcheck.mjs'
import { critterArt } from './combatanimcheck.mjs'
import { ceOffsetTrack } from './animcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

// animation.h
const UNARMED = [10, 11, 12, 13, 14, 15, 16, 17, 18]
const ARMED = [13, 14, 15, 18, 40, 41, 42, 43, 44, 45, 46, 47]
const FALLS = [
    [20, 37],
    [21, 36],
]
const WALKS = [
    { dx: 3, dy: 4, run: false },
    { dx: -4, dy: 3, run: true },
]

/**
 * The cases: one per art line and weapon type. `artOf(index, wt)` critterArt; `critters` the critter
 * protos; `weaponFor(wt)` a weapon pid with that animation code.
 */
export function makeFigCases(critters, artOf, weaponFor) {
    const cases = []
    const seen = new Set()
    for (const p of critters) {
        const index = p.frmPID & 0xfff
        if (seen.has(index)) {
            continue
        }
        seen.add(index)
        for (let wt = 0; wt <= 10; wt++) {
            const art = artOf(index, wt)
            if (!art.has(0)) {
                continue
            }
            const weapon = wt === 0 ? -1 : weaponFor(wt)
            if (wt > 0 && (weapon === null || !art.has(38))) {
                continue
            }
            const anims = (wt === 0 ? UNARMED : ARMED).filter((a) => art.has(a)).map((a) => [a])
            if (wt > 0 && art.has(39)) {
                anims.push([39, 38]) // (put away, take out: a weapon change)
            }
            anims.push(...FALLS.filter((f) => f.every((a) => art.has(a))))
            const walks = WALKS.filter((w) => art.has(w.run ? 19 : 1))
            if (anims.length === 0 && walks.length === 0) {
                continue // (a stand and its deaths only, as mabos2: nothing changes art from the stand)
            }
            cases.push({ pid: (0x1000000 | p.pid) >>> 0, weapon, anims, walks, name: art.name, wt })
        }
    }
    return cases
}

async function main() {
    const args = process.argv.slice(2)
    const opt = (name, def) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : def
    }
    const port = Number(opt('--port', 8186))
    const parallel = Number(opt('--parallel', 12))
    const only = opt('--only', '')
        .split(',')
        .filter((x) => x)
    const root = path.join(here, '..')
    const data = dataDir(root, undefined)
    const lst = parseLst(fs.readFileSync(path.join(data, 'data', 'art', 'critters', 'critters.lst'), 'latin1'))
    const files = new Set(
        fs
            .readdirSync(path.join(data, 'art', 'critters'))
            .filter((f) => f.endsWith('.png'))
            .map((f) => f.slice(0, -4).toLowerCase()),
    )
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    const imageMap = JSON.parse(fs.readFileSync(path.join(data, 'art', 'imageMap.json'), 'utf8'))
    const critters = Object.values(pro.critters).filter((p) => p?.extra?.baseStats && lst.names[p.frmPID & 0xfff])
    const weapons = Object.values(pro.items).filter((p) => p?.extra?.minST !== undefined && p.extra.animCode > 0)
    const weaponFor = (wt) => weapons.find((p) => p.extra.animCode === wt)?.pid ?? null
    let cases = makeFigCases(critters, (i, wt) => critterArt(lst, files, i, wt), weaponFor)
    if (only.length) {
        cases = cases.filter((c) => only.includes(c.name))
    }
    const t0 = Date.now()
    const server = await startServer(root, data, port)
    let s
    const results = []
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        s = await boot(base, 'artemple', 'lua')
        for (let i = 0; i < cases.length; i += parallel * 4) {
            const part = cases.slice(i, i + parallel * 4)
            const r = await withTimeout(
                s.page.evaluate(([c, n]) => window.dh2check.figOffsetTry(c, n), [part, parallel]),
                1800000,
                'figOffsetTry',
            )
            results.push(...r.map((x) => ({ ...x, case: x.case + i })))
            process.stderr.write(`figcheck: ${results.length}/${cases.length}\n`)
        }
    } finally {
        if (s) {
            await close(s.browser)
        }
        server.kill()
    }
    const groups = new Map()
    const note = (key, text) => {
        if (!groups.has(key)) {
            groups.set(key, [])
        }
        groups.get(key).push(text)
    }
    let anims = 0
    for (const r of results) {
        const c = cases[r.case]
        const name = `${c.name}${c.wt ? ` weapon ${String.fromCharCode(99 + c.wt)} (pid ${c.weapon})` : ''}`
        anims += 6 * c.anims.length + c.walks.length
        if (r.error) {
            note('error', `${name}: ${r.error.split('\n')[0]}`)
            continue
        }
        const snaps = r.offsets ?? []
        if (!snaps.some((q) => q.anim !== 'idle')) {
            note('no animation recorded', name)
            continue
        }
        if (c.walks.length && !snaps.some((q) => q.walking)) {
            note('no walk recorded', name)
        }
        const off = ceOffsetTrack(snaps, imageMap)
        if (off) {
            const kind = /walk|steps|stays/.test(off) ? 'walk' : 'animation'
            note(`offset: ${kind}${c.wt ? ', armed' : ''}`, `${name}: ${off}`)
        }
    }
    const keys = [...groups.keys()].sort()
    if (args.includes('--json')) {
        console.log(JSON.stringify(Object.fromEntries(keys.map((k) => [k, groups.get(k)])), null, 1))
    } else {
        for (const k of keys) {
            const g = groups.get(k)
            console.log(`${k}: ${g.length}× — ${g[0]}`)
            if (args.includes('--verbose')) {
                for (const t of g.slice(1, 12)) {
                    console.log(`    ${t}`)
                }
            }
        }
    }
    if (s?.errors?.length) {
        console.log(`page errors: ${s.errors.slice(0, 5).join(' | ')}`)
    }
    const figures = new Set(cases.map((c) => c.name)).size
    const lines = new Set(
        critters.map((p) => lst.names[p.frmPID & 0xfff]).filter((n) => !only.length || only.includes(n)),
    ).size
    console.log(
        `figcheck: ${figures} figures (${lines - figures} with no animation but the stand), ${cases.length} figure × weapon type, ${anims} animations and walks in ${Math.round((Date.now() - t0) / 1000)} s, ${keys.length} groups differ`,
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
