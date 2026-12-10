// Skill checker, in-page half — `window.dh2check.skill*`, driven by tools/skillcheck.mjs
// (npm run skillcheck). DH2 test tooling, no CE counterpart; installed with dh2check (src/autocheck.ts).
//
// Three checks:
// - locks: a way through an object's script (src/autocheck/skillGraph.ts findLockWays) is played
//   with the quest checker's helpers (teleport, set LVARs, force the rolls, use the tool or the
//   Skilldex skill through the engine) and the object's lock state is read back; then the object
//   is used to see that the engine honours the state (a locked door stays shut);
// - skill values: Critter.getSkill against CE's skill.cc skillGetValue (skillGraph.ceSkillValue)
//   for stats, tagged skills, traits, perks, difficulty and blindness;
// - drugs: a drug taken through the inventory's use, then the game clock moved past each delayed
//   effect: every SPECIAL stat must move as the item's proto says (CE item.cc _item_d_take_drug,
//   _perform_drug_effect) and every skill must follow the new stats.

import { world } from './state/world.js'
import { uiState } from './state/uiState.js'
import { UIMode } from './uiMode.js'
import * as Scripting from './scripting.js'
import { Critter, Obj } from './object.js'
import { setDoorPassable } from './object/Obj.js'
import { createObjectWithPID } from './object/factories.js'
import { playerUse } from './playerUse.js'
import { SKILL_NAMES, skillDependencies } from './skills.js'
import { Config } from './config.js'
import * as GameTime from './gametime.js'
import { ceSkillValue, SkillInput } from './autocheck/skillGraph.js'
import { getScriptMessage } from './scripting/events.js'
import { skillUse, resetSkillUsage, serializeSkillUsage, deserializeSkillUsage } from './skillUse.js'
import { RollResult, rollIsSuccess, setRollHook } from './util.js'

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const SPECIAL = ['STR', 'PER', 'END', 'CHA', 'INT', 'AGI', 'LUK']

function byUid(uid: number): Obj | undefined {
    return (world.gMap?.objects ?? []).flat().find((o) => o && o.uid === uid)
}

type WithLvars = { lvars?: Record<string, unknown> } | null | undefined

export interface LockState {
    locked: boolean
    open: boolean
    jammed: boolean
    lvars: Record<string, unknown>
}

/** The object's lock state: obj_is_locked, obj_is_open, jammed, and its script's LVARs. */
export function skillLockState(uid: number): LockState | null {
    const o = byUid(uid)
    if (!o) {
        return null
    }
    return {
        locked: !!o.locked,
        open: !!o.open,
        jammed: !!o.jammed,
        lvars: { ...((o._script as unknown as WithLvars)?.lvars ?? {}) },
    }
}

/** Close the object and set its lock (and the LVARs a way tests) before a try. */
export function skillLockPrepare(uid: number, locked: boolean): boolean {
    const o = byUid(uid)
    if (!o) {
        return false
    }
    if (o.open) {
        // straight to closed, no animation or script (proto_instance.cc objectClose would run use_p_proc)
        o.open = false
        setDoorPassable(o, false)
        if (typeof o.frame === 'number') {
            o.frame = 0
        }
    }
    o.locked = locked
    o.jammed = false
    return true
}

/** The message log lines after `seq` (src/messageLog.ts numbers them). */
export function skillLogSince(seq: number): { seq: number; lines: string[] } {
    const items = Array.from(document.querySelectorAll<HTMLElement>('#displayLog li'))
    let last = seq
    const lines: string[] = []
    for (const li of items) {
        const n = Number(li.dataset.seq ?? -1)
        if (n > seq) {
            lines.push((li.textContent ?? '').replace(/^•/, ''))
        }
        last = Math.max(last, n)
    }
    return { seq: last, lines }
}

/** Use the object as a click does (playerUse) and say whether it opened. */
export async function skillOpenTry(
    uid: number,
): Promise<{ open: boolean; mode: string; frame?: number; wasOpen?: boolean; locked?: boolean }> {
    const o = byUid(uid)
    if (!o) {
        return { open: false, mode: 'no object' }
    }
    const frame = o.frame
    const wasOpen = !!o.open
    const locked = !!o.locked
    await closeLoot() // a loot screen an earlier try left open would read as this one's
    playerUse(o)
    const t0 = performance.now()
    await sleep(300)
    while (performance.now() - t0 < 6000) {
        if (o.open || uiState.uiMode !== UIMode.none) {
            break
        }
        if (!world.player?.inAnim()) {
            break
        }
        await sleep(50)
    }
    // a container opens its loot screen at the end of the open animation
    const t1 = performance.now()
    while (o.isContainer && o.open && uiState.uiMode === UIMode.none && performance.now() - t1 < 2000) {
        await sleep(50)
    }
    await sleep(100)
    const mode = UIMode[uiState.uiMode] ?? String(uiState.uiMode)
    const open = !!o.open || uiState.uiMode === UIMode.loot
    await closeLoot()
    return { open, mode, frame, wasOpen, locked }
}

/** Close the loot screen (its Done button) and wait until it is gone. */
async function closeLoot(): Promise<void> {
    const t0 = performance.now()
    while (uiState.uiMode === UIMode.loot && performance.now() - t0 < 2000) {
        document.getElementById('lootBoxDoneButton')?.click()
        await sleep(80)
    }
}

// ---------------------------------------------------------------------------
// skill values
// ---------------------------------------------------------------------------

export interface SkillCase {
    stats: Record<string, number> // base SPECIAL values to set
    points?: Record<string, number> // skill points invested (skillGetBaseValue), default 0
    tagged?: string[]
    traits?: string[]
    perks?: string[]
    difficulty?: 'easy' | 'normal' | 'hard'
    blind?: boolean
}
export interface SkillMismatch {
    skill: string
    game: number
    ce: number
}

const DIFFICULTY = { easy: 75, normal: 100, hard: 125 } as const

/** Set up each case on the player and compare every skill with CE's skillGetValue. */
export function skillValues(cases: SkillCase[]): { case: number; mismatches: SkillMismatch[] }[] {
    const p = world.player!
    const keep = {
        stats: { ...p.stats.baseStats },
        skills: { ...p.skills.baseSkills },
        tagged: p.skills.tagged.slice(),
        traits: (p.traits ?? []).slice(),
        perks: p.perks.slice(),
        blind: p.isBlinded,
        difficulty: Config.combat.gameDifficultyModifier,
    }
    const out: { case: number; mismatches: SkillMismatch[] }[] = []
    try {
        cases.forEach((c, i) => {
            for (const [s, v] of Object.entries(c.stats)) {
                p.stats.setBase(s, v)
            }
            for (const skill of SKILL_NAMES) {
                // DH2 keeps defaultValue + points in baseSkills (char.ts SkillSet.getBase)
                p.skills.baseSkills[skill] = skillDependencies[skill]!.startValue + (c.points?.[skill] ?? 0)
            }
            p.skills.tagged = (c.tagged ?? []).slice()
            p.traits = (c.traits ?? []).slice()
            p.perks = (c.perks ?? []).slice()
            p.isBlinded = !!c.blind
            Config.combat.gameDifficultyModifier = DIFFICULTY[c.difficulty ?? 'normal']
            const stats: Record<string, number> = {}
            for (const s of SPECIAL) {
                stats[s] = p.getStat(s)
            } // critterGetStat (blindness −5 PER included)
            const mismatches: SkillMismatch[] = []
            for (const skill of SKILL_NAMES) {
                if (skill === 'Sneak' && (c.perks ?? []).includes('Ghost')) {
                    continue
                } // light-dependent
                const input: SkillInput = {
                    stats,
                    points: c.points?.[skill] ?? 0,
                    dude: true,
                    tagged: (c.tagged ?? []).includes(skill),
                    traits: c.traits,
                    perks: c.perks,
                    difficulty: c.difficulty,
                }
                const ce = ceSkillValue(skill, input)
                const game = p.getSkill(skill)
                if (game !== ce) {
                    mismatches.push({ skill, game, ce })
                }
            }
            out.push({ case: i, mismatches })
        })
    } finally {
        p.stats.baseStats = keep.stats
        p.skills.baseSkills = keep.skills
        p.skills.tagged = keep.tagged
        p.traits = keep.traits
        p.perks = keep.perks
        p.isBlinded = keep.blind
        Config.combat.gameDifficultyModifier = keep.difficulty
    }
    return out
}

// ---------------------------------------------------------------------------
// drugs
// ---------------------------------------------------------------------------

export interface DrugStep {
    at: string // 'taken' / 'first delayed' / 'second delayed'
    minutes: number
    stats: Record<string, { game: number; ce: number }> // the SPECIAL stats that differ or the drug names
    skills: SkillMismatch[] // skills that do not follow the stats
}

// CE stat.h: STAT_STRENGTH 0 … STAT_LUCK 6
const STAT_BY_NUM = ['STR', 'PER', 'END', 'CHA', 'INT', 'AGI', 'LUK']

/** Take a drug (inventory use) and follow its effects; `pid` an item with drug data in its proto. */
export async function skillDrug(pid: number): Promise<{ name: string; steps: DrugStep[]; error?: string }> {
    const p = world.player!
    const item = createObjectWithPID(pid)
    const drug = item.pro?.extra as Record<string, unknown> | undefined
    if (!drug || drug.stat0 === undefined) {
        return { name: item.name ?? String(pid), steps: [], error: 'no drug data' }
    }
    const stats = [drug.stat0, drug.stat1, drug.stat2] as number[]
    const imm = [drug.amount0, drug.amount1, drug.amount2] as number[]
    const zero = { duration: 0, amount0: 0, amount1: 0, amount2: 0 }
    const d1 = (drug.firstDelayed ?? zero) as typeof zero
    const d2 = (drug.secondDelayed ?? zero) as typeof zero
    if (stats[0] === -2) {
        return { name: item.name ?? String(pid), steps: [], error: 'random amount (stat0 = -2): not checked' }
    }
    const chemResistant = (p.traits ?? []).includes('Chem Resistant')
    const base: Record<string, number> = {}
    for (const s of SPECIAL) {
        base[s] = p.getStat(s)
    }
    // CE item.cc _perform_drug_effect: the bonus moves by the amount; critterGetStat clamps 1..10
    const shift: Record<string, number> = {}
    const apply = (mods: number[]) => {
        mods.forEach((m, i) => {
            const s = STAT_BY_NUM[stats[i]!]
            if (s) {
                shift[s] = (shift[s] ?? 0) + m
            }
        })
    }
    const expected = (): Record<string, number> =>
        Object.fromEntries(SPECIAL.map((s) => [s, Math.max(1, Math.min(10, base[s]! + (shift[s] ?? 0)))]))
    const timersBefore = new Set(Scripting.timeEventList)
    p.addInventoryItem(item, 1)
    const held = p.inventory.find((i) => i.pid === pid) ?? item
    held.use(p)
    // addiction is a die roll (CE item.cc _item_d_take_drug): drop the withdrawal it may queue, so
    // the stats follow the drug alone
    for (let i = Scripting.timeEventList.length - 1; i >= 0; i--) {
        const e = Scripting.timeEventList[i]!
        if (!timersBefore.has(e) && String(e.userdata ?? '').startsWith('withdrawal:')) {
            Scripting.timeEventList.splice(i, 1)
        }
    }
    const steps: DrugStep[] = []
    const check = (at: string, minutes: number) => {
        const want = expected()
        const diff: DrugStep['stats'] = {}
        for (const s of SPECIAL) {
            const game = p.getStat(s)
            if (game !== want[s] || (shift[s] ?? 0) !== 0) {
                diff[s] = { game, ce: want[s]! }
            }
        }
        const now: Record<string, number> = {}
        for (const s of SPECIAL) {
            now[s] = p.getStat(s)
        }
        const skills: SkillMismatch[] = []
        for (const skill of SKILL_NAMES) {
            if (skill === 'Sneak' && p.perks.includes('Ghost')) {
                continue
            }
            const ce = ceSkillValue(skill, {
                stats: now,
                points: p.skills.getBase(skill) - skillDependencies[skill]!.startValue,
                dude: true,
                tagged: p.skills.tagged.includes(skill),
                tag4th: p.skills.hasTagPerk && p.skills.tagged[3] === skill,
                traits: p.traits ?? [],
                perks: p.perks,
                difficulty:
                    Config.combat.gameDifficultyModifier === 75
                        ? 'easy'
                        : Config.combat.gameDifficultyModifier === 125
                          ? 'hard'
                          : 'normal',
            })
            const game = p.getSkill(skill)
            if (game !== ce) {
                skills.push({ skill, game, ce })
            }
        }
        steps.push({ at, minutes, stats: diff, skills })
    }
    apply(imm)
    check('taken', 0)
    // _insert_drug_effect: each delayed effect `duration` minutes after taking (Chem Resistant halves)
    const delays = [
        { at: 'first delayed', d: d1 },
        { at: 'second delayed', d: d2 },
    ]
        .filter((x) => [x.d.amount0, x.d.amount1, x.d.amount2].some((m) => m !== 0))
        .map((x) => ({ ...x, ticks: chemResistant ? Math.trunc((600 * x.d.duration) / 2) : 600 * x.d.duration }))
        .sort((a, b) => a.ticks - b.ticks)
    let elapsed = 0
    for (const x of delays) {
        GameTime.advanceTicks(x.ticks - elapsed + 10)
        elapsed = x.ticks + 10
        apply([x.d.amount0, x.d.amount1, x.d.amount2])
        check(x.at, x.d.duration)
    }
    return { name: item.name ?? String(pid), steps }
}

export type { Critter }

// ---------------------------------------------------------------------------
// skills used on objects (any skill) and the engine's own skills
// ---------------------------------------------------------------------------

/** The step after the walk (CE actions.cc actionUseSkill → proto_instance.cc _obj_use_skill_on): the
 *  object's use_skill_on_p_proc with the player as source; the engine's skill when no script takes it. */
export function skillUseOn(uid: number, skill: string): { ok: boolean; handled: boolean; error?: string } {
    const o = byUid(uid)
    const p = world.player
    const id = SKILL_NAMES.indexOf(skill)
    if (!o || !p || id < 0) {
        return { ok: false, handled: false, error: `no object ${uid} or skill ${skill}` }
    }
    try {
        const handled = o._script ? Scripting.useSkillOn(p, id, o) : false
        if (!handled) {
            skillUse(p, o, skill)
        }
        return { ok: true, handled }
    } catch (e) {
        return { ok: false, handled: false, error: String(e) }
    }
}

/** GVARs and the current map's MVARs by number, the object's LVARs. */
// the script of an object read before: one that destroys itself (destroy_object(self_obj)) keeps its LVARs here
const lastScripts = new Map<number, WithLvars>()

export function skillVars(uid: number, gvars: number[], mvars: number[]): Record<string, unknown> {
    const o = byUid(uid)
    if (o?._script) {
        lastScripts.set(uid, o._script as unknown as WithLvars)
    }
    const mapScript = (world.gMap?.mapScript as { scriptName?: string } | null | undefined)?.scriptName
    const mv = (Scripting.getMapVars() as Record<string, Record<string, unknown>> | null)?.[mapScript ?? ''] ?? {}
    const g = Scripting.getGlobalVars() as Record<string, number>
    return {
        lvars: { ...(((o?._script as unknown as WithLvars) ?? lastScripts.get(uid))?.lvars ?? {}) },
        gvars: Object.fromEntries(gvars.map((n) => [n, g[n]])),
        mvars: Object.fromEntries(mvars.map((n) => [n, mv[n]])),
        mapScript: mapScript ?? null,
    }
}

/** A script message's text (message_str(list, n)). */
export function skillMessage(list: number, n: number): string | null {
    try {
        // no message file: message_str gives "Error" (CE interpreter_extra.cc opGetMessageString)
        const t = getScriptMessage(list, n) ?? 'Error'
        return typeof t === 'string' ? t : null
    } catch {
        return null
    }
}

export interface HealTry {
    skill: string
    target: 'self' | 'robot'
    hpLoss: number
    crippled?: string[] // isBlinded, crippledLeftArm …
    healer?: number // Healer perk ranks
    force?: 'success' | 'fail' | null
    uses?: number // successful uses already today (0..3)
}
export interface HealResult {
    rc: number
    hpBefore: number
    hpAfter: number
    hpMax: number
    flagsAfter: string[]
    rolls: { chance: number; success: boolean; forced: boolean }[]
    seconds: number // game time the skill took
    skill: number
    crit: number
    log: string[]
}

const DAMAGE_FLAGS = [
    'isBlinded',
    'crippledLeftArm',
    'crippledRightArm',
    'crippledRightLeg',
    'crippledLeftLeg',
] as const

/** The engine's own skill on the player (CE skill.cc skillUse: First Aid, Doctor, Traps, Science, Repair). */
export function skillHeal(t: HealTry): HealResult {
    const p = world.player!
    const keep = {
        hp: p.stats.getBase('HP'),
        perks: p.perks.slice(),
        flags: DAMAGE_FLAGS.map((f) => p[f]),
        usage: serializeSkillUsage(),
        ticks: world.gameTickTime,
    }
    const mark = skillLogSince(-1).seq
    try {
        p.perks = [...p.perks.filter((x) => x !== 'Healer'), ...Array(t.healer ?? 0).fill('Healer')]
        const max = p.getStat('Max HP')
        p.stats.setBase('HP', p.stats.getBase('HP') + (max - t.hpLoss - p.getStat('HP')))
        for (const f of DAMAGE_FLAGS) {
            p[f] = (t.crippled ?? []).includes(f)
        }
        resetSkillUsage()
        const id = SKILL_NAMES.indexOf(t.skill)
        // successful uses earlier today fill the day's slots (skill.cc skillUpdateLastUse)
        const usage = serializeSkillUsage()
        for (let i = 0; i < (t.uses ?? 0); i++) {
            usage[id]![i] = Math.max(1, GameTime.getTime() - 10)
        }
        deserializeSkillUsage(usage)
        const rolls: HealResult['rolls'] = []
        setRollHook((e) => {
            if (!e.player) {
                return undefined
            }
            const forced =
                t.force === 'success' ? RollResult.Success : t.force === 'fail' ? RollResult.Failure : undefined
            const roll = forced ?? e.roll
            rolls.push({ chance: e.chance, success: rollIsSuccess(roll), forced: forced !== undefined })
            return forced
        })
        const hpBefore = p.getStat('HP')
        const t0 = GameTime.getTime()
        const target = t.target === 'self' ? p : p
        const r = skillUse(p, target, t.skill)
        return {
            rc: r.rc,
            hpBefore,
            hpAfter: p.getStat('HP'),
            hpMax: max,
            flagsAfter: DAMAGE_FLAGS.filter((f) => p[f]),
            rolls,
            seconds: (GameTime.getTime() - t0) / 10,
            skill: p.getSkill(t.skill),
            crit: p.getStat('Critical Chance'),
            log: skillLogSince(mark).lines,
        }
    } finally {
        setRollHook(null)
        p.stats.setBase('HP', keep.hp)
        p.perks = keep.perks
        DAMAGE_FLAGS.forEach((f, i) => (p[f] = keep.flags[i]!))
        deserializeSkillUsage(keep.usage)
        world.gameTickTime = keep.ticks
    }
}

/** A script var write seen during a play (set_local_var / set_map_var / set_global_var). */
export interface VarWrite {
    kind: 'local' | 'map' | 'global'
    num: number
    value: unknown
    uid: number | null // the writing script's self_obj
}

let varWrites: VarWrite[] | null = null
let settersWrapped = false

// every write, not only the last value: a script may set a var and load another map (hspurify), another
// script may reset it at once (bssdor1's MVAR_Khans_Check, which Karla's critter_p_proc clears), or the
// same procedure may overwrite it with a computed value (sccargrd's reaction)
function wrapSetters(): void {
    if (settersWrapped) {
        return
    }
    settersWrapped = true
    const proto = Scripting.Script.prototype as unknown as Record<string, (...a: unknown[]) => unknown>
    const setters = [
        ['set_local_var', 'local'],
        ['set_map_var', 'map'],
        ['set_global_var', 'global'],
    ] as const
    for (const [name, kind] of setters) {
        const orig = proto[name]
        proto[name] = function (this: { self_obj?: { uid?: number } | null }, n: unknown, v: unknown) {
            varWrites?.push({ kind, num: Number(n), value: v, uid: this.self_obj?.uid ?? null })
            return orig.call(this, n, v)
        }
    }
}

/** Start recording var writes. */
export function skillWritesStart(): void {
    wrapSetters()
    varWrites = []
}

/** The var writes since skillWritesStart (local ones of object `uid` only), and stop recording. */
export function skillWritesTake(uid: number): VarWrite[] {
    const w = (varWrites ?? []).filter((x) => x.kind !== 'local' || x.uid === uid)
    varWrites = null
    return w
}
