// Quest checker, in-page half — `window.dh2check.quest*`, driven by tools/questcheck.mjs
// (npm run questcheck). DH2 test tooling, no CE counterpart; installed with dh2check (src/autocheck.ts).
//
// The runner reads a way through a quest (src/autocheck/questGraph.ts: the entry procedure, the
// dialogue options on the way, the requirements) and plays it fast: the player is put next to the
// object that runs the script, the GVARs / LVARs / stats / skills / items the way needs are set,
// skill and stat rolls on the way are forced to the outcome the way needs (or left to the dice to
// sample them), then the entry procedure runs through the engine and the options are picked by
// their message number.

import globalState from './globalState.js'
import { world } from './state/world.js'
import { uiState } from './state/uiState.js'
import { UIMode } from './uiMode.js'
import * as Scripting from './scripting.js'
import { getScriptMessage } from './scripting/events.js'
import { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { hexNeighbors } from './geometry.js'
import { playerUse } from './playerUse.js'
import { Skills, SKILL_NAMES } from './skills.js'
import { RollEvent, RollResult, rollIsSuccess, setRollHook } from './util.js'

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

// the scripts' STAT_* numbers (CE stat.h) → StatSet names
function statName(n: number): string | undefined {
    return Scripting.statMap[n]
}

export interface QuestTarget {
    uid: number
    pid: number
    type: string
    pos: [number, number]
    elevation: number
    dead: boolean
}

function scriptOf(o: Obj): string | undefined {
    return (o._script as { scriptName?: string } | null | undefined)?.scriptName?.toLowerCase()
}

/** The objects on the map (any elevation) that run `script`. */
export function questFind(script: string): QuestTarget[] {
    const name = script.toLowerCase()
    const out: QuestTarget[] = []
    for (const o of (world.gMap?.objects ?? []).flat()) {
        if (o && scriptOf(o) === name) {
            out.push({
                uid: o.uid,
                pid: o.pid,
                type: String(o.type),
                pos: [o.position.x, o.position.y],
                elevation: o.elevation ?? 0,
                dead: o instanceof Critter ? !!o.dead : false,
            })
        }
    }
    return out
}

function byUid(uid: number): Obj | undefined {
    return (world.gMap?.objects ?? []).flat().find((o) => o && o.uid === uid)
}

/** Put the player on a free hex next to the object (changing elevation if needed). */
function teleportNear(o: Obj): boolean {
    const map = world.gMap!
    const p = world.player!
    if ((o.elevation ?? 0) !== map.currentElevation) {
        map.changeElevation(o.elevation ?? 0, false)
    }
    const objs = map.getObjects(o.elevation ?? 0)
    const free = (x: number, y: number) =>
        !objs.some((b) => b !== p && b.position && b.position.x === x && b.position.y === y && b.blocks())
    // ring 1, then ring 2
    const ring1 = hexNeighbors(o.position)
    const ring2 = ring1.flatMap((n) => hexNeighbors(n))
    for (const h of [...ring1, ...ring2]) {
        if (h.x >= 0 && h.y >= 0 && h.x < 200 && h.y < 200 && free(h.x, h.y)) {
            p.position = { x: h.x, y: h.y }
            return true
        }
    }
    return false
}

export interface RollForce {
    type: 'skill' | 'stat'
    which: string // skill / stat name (StatSet / SKILL_NAMES spelling)
    success: boolean
    critical?: boolean // a critical success / failure (CE random.cc ROLL_CRITICAL_*)
}
export interface QuestSetup {
    uid: number
    gvars?: Record<string, number>
    lvars?: Record<string, number>
    stats?: Record<string, number> // StatSet names; IQ is 'INT'
    skills?: Record<string, number> // effective value wanted
    items?: Record<string, boolean> // pid → carry one / carry none
    mvars?: Record<string, number> // the current map's MVARs
    caps?: number // money carried (item_caps_total)
    rolls?: RollForce[] // forced outcomes; rolls not listed run free
}

interface RollRecord extends RollEvent {
    forced: boolean
    natural: RollResult
}
let rollLog: RollRecord[] = []

/** Teleport next to the object and set up the state a way needs. */
export function questSetup(s: QuestSetup): { ok: boolean; errors: string[] } {
    const errors: string[] = []
    const o = byUid(s.uid)
    const p = world.player
    if (!o || !p) {
        return { ok: false, errors: [`no object ${s.uid}`] }
    }
    if (uiState.uiMode === UIMode.dialogue) {
        Scripting.dialogueEnd()
    }
    if (!teleportNear(o)) {
        errors.push('no free hex next to the object')
    }
    for (const [g, v] of Object.entries(s.gvars ?? {})) {
        Scripting.setGlobalVar(Number(g), v)
    }
    const script = o._script as unknown as { lvars?: Record<string, unknown> } | undefined
    for (const [l, v] of Object.entries(s.lvars ?? {})) {
        if (script?.lvars) {
            script.lvars[l] = v
        } else {
            errors.push(`no LVARs for LVAR ${l}`)
        }
    }
    for (const [name, v] of Object.entries(s.stats ?? {})) {
        // the base moves by the difference, so bonuses (armor, drugs) stay
        p.stats.setBase(name, p.stats.getBase(name) + (v - p.getStat(name)))
        if (p.getStat(name) !== v) {
            errors.push(`${name} is ${p.getStat(name)}, wanted ${v}`)
        }
    }
    for (const [name, v] of Object.entries(s.skills ?? {})) {
        p.skills.setBase(name, p.skills.getBase(name) + (v - p.getSkill(name)))
        if (p.getSkill(name) !== v) {
            errors.push(`${name} is ${p.getSkill(name)}, wanted ${v}`)
        }
    }
    for (const [pidText, want] of Object.entries(s.items ?? {})) {
        const pid = Number(pidText)
        const has = p.inventory.some((i) => i.pid === pid)
        if (want && !has) {
            p.addInventoryItem(createObjectWithPID(pid), 1)
        } else if (!want && has) {
            p.inventory = p.inventory.filter((i) => i.pid !== pid)
            if (p.leftHand?.pid === pid) {
                p.leftHand = undefined
            }
            if (p.rightHand?.pid === pid) {
                p.rightHand = undefined
            }
        }
    }
    const mapScript = (world.gMap?.mapScript as { scriptName?: string } | null | undefined)?.scriptName
    const mv = Scripting.getMapVars() as Record<string, Record<string, unknown>> | null
    for (const [m, v] of Object.entries(s.mvars ?? {})) {
        if (mapScript && mv) {
            ;(mv[mapScript] ??= {})[m] = v
        } else {
            errors.push(`no map script for MVAR ${m}`)
        }
    }
    if (s.caps !== undefined) {
        // PID_BOTTLE_CAPS 41 (CE item.cc itemGetTotalCaps counts these)
        p.inventory = p.inventory.filter((i) => i.pid !== 41)
        if (s.caps > 0) {
            p.addInventoryItem(createObjectWithPID(41), s.caps)
        }
    }
    const forces = s.rolls ?? []
    rollLog = []
    setRollHook((e) => {
        const f = e.player ? forces.find((r) => r.type === e.type && r.which === e.which) : undefined
        const roll = f
            ? f.success
                ? f.critical
                    ? RollResult.CriticalSuccess
                    : RollResult.Success
                : f.critical
                  ? RollResult.CriticalFailure
                  : RollResult.Failure
            : undefined
        rollLog.push({ ...e, forced: !!f, natural: e.roll, roll: roll ?? e.roll })
        return roll
    })
    return { ok: errors.length === 0, errors }
}

/** The rolls since questSetup (the forced ones show the natural result too). */
export function questRolls(): { type: string; which: string; chance: number; success: boolean; forced: boolean }[] {
    return rollLog.map((r) => ({
        type: r.type,
        which: r.which,
        chance: r.chance,
        success: rollIsSuccess(r.roll),
        forced: r.forced,
        natural: rollIsSuccess(r.natural),
    }))
}

async function settle(ms = 4000, startMs = 30): Promise<void> {
    const t0 = performance.now()
    await sleep(startMs) // a use / skill starts its walk and animation a few frames later
    while (performance.now() - t0 < ms) {
        const p = world.player
        if (!globalState.isLoading && !(p && p.inAnim()) && !world.inCombat) {
            return
        }
        await sleep(30)
    }
}

/**
 * Run the way's entry procedure through the engine: talk_p_proc as a talk, use_p_proc as a use
 * (playerUse), use_skill_on_p_proc as a Skilldex skill; any other procedure is called directly.
 */
export async function questTrigger(
    uid: number,
    entry: string,
    skill?: string,
    useItemPid?: number,
): Promise<{ ok: boolean; how: string; error?: string }> {
    const o = byUid(uid)
    if (!o || !o._script) {
        return { ok: false, how: '', error: `no scripted object ${uid}` }
    }
    const script = o._script as unknown as Record<string, unknown> & Scripting.Script
    try {
        if (entry === 'talk_p_proc') {
            Scripting.talk(script, o)
            await settle()
            return { ok: true, how: 'talk' }
        }
        if (entry === 'use_p_proc') {
            playerUse(o)
            await settle(8000, 300)
            return { ok: true, how: 'use' }
        }
        if (entry === 'use_skill_on_p_proc' && skill) {
            const idx = SKILL_NAMES.findIndex((s) => s === skill)
            if (idx >= 0) {
                globalState.skillMode = (idx + 1) as Skills
                globalState.uiMode = UIMode.useSkill
                playerUse(o)
                await settle(8000, 300)
                return { ok: true, how: `skill ${skill}` }
            }
        }
        if (entry === 'use_obj_on_p_proc' && useItemPid !== undefined) {
            // the item the way uses on the object (obj_pid(obj_being_used_with) == pid)
            const item = createObjectWithPID(useItemPid)
            world.player!.addInventoryItem(item, 1)
            const held = world.player!.inventory.find((i) => i.pid === useItemPid) ?? item
            // CE proto_instance.cc _protinst_use_item_on: scriptSetObjects(target, dude, item) — the
            // engine's own call (obj_being_used_with reads target_obj)
            Scripting.useObjOnMe(o, held, world.player!)
            await settle()
            return { ok: true, how: `use item ${useItemPid}` }
        }
        const fn = script[entry]
        if (typeof fn !== 'function') {
            return { ok: false, how: 'direct', error: `no ${entry}` }
        }
        script.self_obj = o as never
        script.source_obj = world.player as never
        ;(fn as () => void).call(script)
        await settle()
        return { ok: true, how: 'direct' }
    } catch (e) {
        return { ok: false, how: entry, error: String(e) }
    }
}

/** The text a `giq_option(…, list, msg, …)` shows; `msg` as written in the script. */
function optionPieces(list: string, msg: string): string[] | null {
    const m = msg.trim()
    if (/^\d+$/.test(list.trim()) && /^\d+$/.test(m)) {
        const t = getScriptMessage(Number(list), Number(m))
        return t === null ? null : [t]
    }
    // message_str(list, n) pieces joined with names (`message_str(74, 151) + obj_name(dude_obj) + …`)
    const pieces: string[] = []
    for (const ms of m.matchAll(/message_str\((\d+),\s*(\d+)\)/g)) {
        const t = getScriptMessage(Number(ms[1]), Number(ms[2]))
        if (t === null) {
            return null
        }
        pieces.push(t)
    }
    return pieces.length > 0 ? pieces : null
}

/** Pick the dialogue option with that message; the options on screen when it is not there. */
export async function questChoose(
    list: string,
    msg: string,
): Promise<{ ok: boolean; offered: string[]; error?: string }> {
    // a talking head opens the dialogue screen once its art is in: wait for it a moment
    for (
        let t = 0;
        t < 2000 && uiState.uiMode !== UIMode.dialogue && Scripting.scriptingState.dialogueOptionTexts.length > 0;
        t += 50
    ) {
        await sleep(50)
    }
    const offered = [...Scripting.scriptingState.dialogueOptionTexts].map(String)
    if (uiState.uiMode !== UIMode.dialogue) {
        return {
            ok: false,
            offered,
            error: `no dialogue open (UI mode ${UIMode[uiState.uiMode]}, dialogue object ${Scripting.scriptingState.currentDialogueObject ? 'set' : 'none'})`,
        }
    }
    const want = optionPieces(list, msg)
    const i =
        want === null
            ? -1
            : want.length === 1
              ? offered.findIndex((t) => t === want[0])
              : offered.findIndex((t) => want.every((piece) => t.includes(piece)))
    if (i < 0) {
        return {
            ok: false,
            offered,
            error: want === null ? `option message ${msg} not resolvable` : 'option not offered',
        }
    }
    Scripting.dialogueReply(i)
    await settle()
    return { ok: true, offered }
}

/**
 * Click the [Done] option of a `gsay_message` (CE interpreter_extra.cc _op_gsay_message →
 * _gdialogSayMessage: a nested dialogue loop that returns into the procedure once [Done], proto.msg
 * 650, is picked). False when there is none on screen.
 */
export async function questDone(): Promise<boolean> {
    if (uiState.uiMode !== UIMode.dialogue) {
        return false
    }
    const done = getScriptMessage(-2, -2)
    const i = Scripting.scriptingState.dialogueOptionTexts.findIndex((t) => String(t) === done)
    if (i < 0) {
        return false
    }
    Scripting.dialogueReply(i)
    await settle()
    return true
}

/** Close an open dialogue the normal way: the procedure suspended in gsay_end resumes
 *  (events.ts dialogueExit; CE: gsay_end returns once the talk is over). */
export async function questCloseDialogue(): Promise<boolean> {
    if (uiState.uiMode !== UIMode.dialogue) {
        return false
    }
    Scripting.dialogueEnd()
    await settle()
    return true
}

/** End any dialogue / combat, drop the roll hook. */
export function questEnd(): void {
    if (uiState.uiMode === UIMode.dialogue) {
        Scripting.dialogueEnd()
    }
    if (world.inCombat) {
        world.combat?.forceEnd()
    }
    if (uiState.uiMode === UIMode.useSkill) {
        uiState.uiMode = UIMode.none
    }
    setRollHook(null)
}

export function questGvar(n: number): number {
    return Number(Scripting.getGlobalVar(n) ?? 0)
}

// ─── State for repeated runs (roll sampling) ──────────────────────────────────

interface Saved {
    gvars: Record<string, unknown>
    lvars: Map<number, Record<string, unknown>> // every scripted object on the map, by uid
    uid: number
    items: Map<number, number>
    hp: number
    ticks: number
    mvars: Record<string, unknown> | null
    baseStats: Record<string, number>
    baseSkills: Record<string, number>
    timers: Set<unknown> // the timed events queued before questKeep
}

interface BaseSets {
    stats: { baseStats: Record<string, number> }
    skills: { baseSkills: Record<string, number> }
}
let saved: Saved | null = null

// MVARs per map script; a value may be an object (scripts keep pointers there), so no JSON copy
function copyMapVars(
    mv: Record<string, Record<string, unknown>> | null,
): Record<string, Record<string, unknown>> | null {
    return mv ? Object.fromEntries(Object.entries(mv).map(([k, v]) => [k, { ...v }])) : null
}

function pidCounts(c: Critter): Map<number, number> {
    const m = new Map<number, number>()
    for (const i of c.inventory) {
        m.set(i.pid, (m.get(i.pid) ?? 0) + (i.amount ?? 1))
    }
    return m
}

type WithLvars = { lvars?: Record<string, unknown> } | null | undefined

/** Keep the GVARs, MVARs, every scripted object's LVARs, the clock and the player's items, stats and
 *  skills, for questRestore: each way starts from the same state, whatever the ways before it did. */
export function questKeep(uid: number): void {
    const lvars = new Map<number, Record<string, unknown>>()
    for (const o of (world.gMap?.objects ?? []).flat()) {
        const lv = (o?._script as unknown as WithLvars)?.lvars
        if (o && lv) {
            lvars.set(o.uid, { ...lv })
        }
    }
    saved = {
        gvars: { ...Scripting.getGlobalVars() },
        lvars,
        uid,
        items: pidCounts(world.player!),
        hp: world.player!.getStat('HP'),
        ticks: world.gameTickTime,
        mvars: copyMapVars(Scripting.getMapVars() as Record<string, Record<string, unknown>> | null),
        baseStats: { ...(world.player as unknown as BaseSets).stats.baseStats },
        baseSkills: { ...(world.player as unknown as BaseSets).skills.baseSkills },
        timers: new Set(Scripting.timeEventList),
    }
}

/** Back to the questKeep state. */
export function questRestore(): void {
    if (!saved) {
        return
    }
    questEnd()
    Scripting.setGlobalVars(saved.gvars as Record<string, number>)
    for (const o of (world.gMap?.objects ?? []).flat()) {
        const script = o?._script as unknown as WithLvars
        const lv = o ? saved.lvars.get(o.uid) : undefined
        if (script && lv) {
            script.lvars = { ...lv }
        }
    }
    const p = world.player!
    const now = pidCounts(p)
    for (const [pid, n] of now) {
        const want = saved.items.get(pid) ?? 0
        if (n > want) {
            const stack = p.inventory.find((i) => i.pid === pid)
            if (stack && want === 0) {
                p.inventory = p.inventory.filter((i) => i.pid !== pid)
            } else if (stack) {
                stack.amount = Math.max(1, (stack.amount ?? 1) - (n - want))
            }
        }
    }
    for (const [pid, n] of saved.items) {
        const have = pidCounts(p).get(pid) ?? 0
        if (have < n) {
            p.addInventoryItem(createObjectWithPID(pid), n - have)
        }
    }
    const sets = p as unknown as BaseSets
    sets.stats.baseStats = { ...saved.baseStats }
    sets.skills.baseSkills = { ...saved.baseSkills }
    p.stats.setBase('HP', p.stats.getBase('HP') + (saved.hp - p.getStat('HP')))
    world.gameTickTime = saved.ticks
    // timed events a way queued (add_timer_event) would fire during later ways, on other maps
    const timers = saved.timers
    for (let i = Scripting.timeEventList.length - 1; i >= 0; i--) {
        if (!timers.has(Scripting.timeEventList[i])) {
            Scripting.timeEventList.splice(i, 1)
        }
    }
    if (saved.mvars) {
        Scripting.setMapVars(copyMapVars(saved.mvars as Record<string, Record<string, unknown>>))
    }
}

export { statName }
