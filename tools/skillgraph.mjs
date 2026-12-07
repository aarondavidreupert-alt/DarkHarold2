// Lock ways for `npm run skillcheck` (DH2 tooling): reads the decompiled scripts
// (data/scripts/*.lua) and the maps, and lists every way a script locks or unlocks its object —
// entry procedure, tool or skill, lock state, rolls with modifiers — with the places the script
// runs. Generated from the user's install: write it outside the repo.
//
//   node tools/skillgraph.mjs [--data <checkout>] [--out file.json] [--verbose]

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseLuaScript } from '../js/autocheck/questGraph.js'
import { findSkillWays, LOCK_TOOLS } from '../js/autocheck/skillGraph.js'
import { scriptPlaces } from './questgraph.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

/** [{script, places, ways}] for every script with an obj_lock / obj_unlock of self_obj on a way. */
export function buildLocks(dataRoot) {
    const scriptsDir = path.join(dataRoot, 'data/scripts')
    const places = scriptPlaces(dataRoot)
    const out = []
    for (const f of fs.readdirSync(scriptsDir).sort()) {
        if (!f.endsWith('.lua')) continue
        const src = fs.readFileSync(path.join(scriptsDir, f), 'utf8')
        if (!/function (use_skill_on_p_proc|use_obj_on_p_proc)\(/.test(src)) continue
        const g = parseLuaScript(f.replace(/\.lua$/, ''), src)
        // the door macros' guard test (`caught_tamper = 1` when a watcher sees the player and
        // they are not sneaking well): the checker sneaks with Sneak 100 at those
        const guarded = /caught_tamper = 1/.test(src)
        // CE proto_instance.cc _obj_use_door does not test the lock (only its sound): a locked door
        // stays shut only when its use_p_proc says so (viharwch's does not, as in vanilla)
        const useProc = /function use_p_proc\(\)[\s\S]*?\nend\b/.exec(src)?.[0] ?? ''
        const useChecksLock = useProc.includes('obj_is_locked(self_obj)')
        const ways = findSkillWays(g).map((w) => ({ ...w, guarded, useChecksLock }))
        if (ways.length === 0) continue
        const at = (places[g.name.toLowerCase()] ?? []).filter(
            (p) => p.kind === 'scenery' || p.kind === 'item' || p.kind === 'critter',
        )
        out.push({ script: g.name, places: at, ways })
    }
    return out
}

const SKILL_NAMES = [
    'Small Guns',
    'Big Guns',
    'Energy Weapons',
    'Unarmed',
    'Melee Weapons',
    'Throwing',
    'First Aid',
    'Doctor',
    'Sneak',
    'Lockpick',
    'Steal',
    'Traps',
    'Science',
    'Repair',
    'Speech',
    'Barter',
    'Gambling',
    'Outdoorsman',
]

export function toolName(pid) {
    return pid === null ? 'Skilldex' : (LOCK_TOOLS[pid] ?? `item ${pid}`)
}

export function wayText(w) {
    const rolls = w.rolls
        .map((r) => `${r.which.replace(/^(SKILL|STAT)_/, '')} ${r.mod ?? r.modExpr}${r.success ? '' : ' fail'}`)
        .join(', ')
    const state = w.locked === null ? '' : w.locked ? ' (locked)' : ' (unlocked)'
    const what =
        w.action === 'set'
            ? (w.effects ?? []).map((e) => (e.kind === 'msg' ? `msg ${e.name}` : `${e.name}=${e.value}`)).join(' ')
            : w.action
    const how = w.entry === 'use_skill_on_p_proc' ? (SKILL_NAMES[w.skill] ?? 'Skilldex') : toolName(w.tool)
    return `${what}${state} with ${how}${rolls ? ` — ${rolls}` : ''}${w.other.length ? ` [+${w.other.length} cond]` : ''}`
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2)
    const opt = (n, d) => {
        const i = args.indexOf(n)
        return i >= 0 ? args[i + 1] : d
    }
    const data = path.resolve(opt('--data', process.env.AUTOCHECK_DATA ?? path.join(here, '..')))
    const locks = buildLocks(data)
    const out = opt('--out', null)
    if (out) fs.writeFileSync(out, JSON.stringify(locks, null, 1))
    let n = 0
    for (const s of locks) {
        n += s.ways.length
        process.stdout.write(
            `${s.script.padEnd(9)} ${String(s.places.length).padStart(3)} places  ${s.ways.length} ways\n`,
        )
        if (args.includes('--verbose')) for (const w of s.ways) process.stdout.write(`    ${wayText(w)}\n`)
    }
    process.stdout.write(`${locks.length} scripts, ${n} ways\n`)
}
