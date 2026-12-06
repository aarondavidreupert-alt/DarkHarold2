// Skill checks from the decompiled Lua scripts — DH2 tooling for `npm run skillcheck`, no game
// imports (loads in Node for the unit tests and the extractor).
//
// In CE the engine does nothing for Lockpick (skill.cc skillUse: `case SKILL_LOCKPICK: break`);
// the object's own script rolls (`roll_vs_skill(user_obj, SKILL_LOCKPICK, -20 + 20)`) and calls
// obj_lock / obj_unlock (CE interpreter_extra.cc opObjLock / opObjUnlock → proto_instance.cc
// objectLock / objectUnlock). The tools (lockpicks, electronic lockpicks …) are nothing but the
// script's `obj_pid(obj_being_used_with) == PID_…` tests and the modifier it passes. So a lock
// way here is: an entry procedure (use_skill_on_p_proc / use_obj_on_p_proc), the chain of calls
// to an obj_lock(self_obj) / obj_unlock(self_obj), the tool or skill it needs, the lock state it
// needs (obj_is_locked(self_obj)) and the rolls on the way with their modifiers.
//
// The second half is CE's skill value (skill.cc skillGetValue), written from CE's own tables so
// the checker can compare it with Critter.getSkill.

import { ScriptGraph, Requirement, constValue, parseCondition, splitTop } from './questGraph.js'

// ---------------------------------------------------------------------------
// Lock ways
// ---------------------------------------------------------------------------

/** The items CE scripts accept on a lock (proto PIDs, scripts headers itempid.h). */
export const LOCK_TOOLS: Record<number, string> = {
    84: 'Lockpicks', // PID_LOCKPICKS
    410: 'Expanded Lockpick Set', // PID_EXP_LOCKPICK_SET
    77: 'Electronic Lockpick', // PID_ELECTRONIC_LOCKPICKS
    411: 'Electronic Lockpick Mk II', // PID_ELEC_LOCKPICK_MKII
    20: 'Crowbar', // PID_CROWBAR
}

export interface WayRoll {
    type: 'skill' | 'stat'
    which: string // SKILL_LOCKPICK / STAT_st as written
    num: number | null // its number (CE skill.h / stat.h)
    mod: number | null // the modifier, when it is a constant expression
    modExpr: string
    success: boolean
    critical: boolean | null // is_critical on the roll (null: not tested)
}
export interface WayVar {
    name: string // LVAR_Locked as written
    num: number | null
    op: '==' | '~='
    value: number
}
export interface WayEffect {
    kind: 'lock' | 'unlock' | 'local' | 'map' | 'global' | 'msg'
    name: string // LVAR_Trapped / GVAR_… / MVAR_… as written; 'list:n' for a message; 'lock'
    num: number | null // the var's number; the message list
    value: number // the value the var is set to; the message number; 1 / 0 for lock / unlock
}
/** A way a skill (or a tool) used on an object changes something: a lock, vars, the message log. */
export interface LockWay {
    script: string
    entry: 'use_skill_on_p_proc' | 'use_obj_on_p_proc'
    action: 'lock' | 'unlock' | 'set' // 'set': no lock change, only vars / messages
    effects: WayEffect[] // everything the way does that the checker reads back
    tool: number | null // the item used on the object (use_obj_on_p_proc)
    skill: number | null // the Skilldex skill (use_skill_on_p_proc; null: none tested)
    locked: boolean | null // obj_is_locked(self_obj) on the way (null: not tested)
    rolls: WayRoll[]
    lvars: WayVar[] // local_var tests on the way (many doors keep their own lock state in an LVAR)
    reqs: Requirement[] // stat / IQ / skill / GVAR tests the checker sets (questGraph.parseCondition)
    other: string[] // conditions the checker does not set
    chain: string[] // the procedures from the entry to the lock call
}

const LOCK_ENTRIES = ['use_skill_on_p_proc', 'use_obj_on_p_proc'] as const
const ROLLER = '(?:dude_obj|user_obj|source_obj)'
// `if true` / `if user_obj ~= 0` / `user_obj == dude_obj` — the player is the user on every way, so
// these hold (and their else branch never runs)
const ALWAYS = [/^true$/, new RegExp(`^${ROLLER} ~= 0$`), new RegExp(`^${ROLLER} == ${ROLLER}$`)]
// either way is fine for the checker
const EITHER = [
    /^b2i\(local_var\(\w+\) & \d+ ~= 0\) == 0$/, // the "XP for this lock once" flag (LVAR bit)
    /^caught_tamper ~= 0$/, // the door macros' "a guard sees you" (set in the same procedure)
]

function unwrapParens(s: string): string {
    let t = s.trim()
    while (t.startsWith('(') && t.endsWith(')')) {
        let depth = 0
        let whole = true
        for (let i = 0; i < t.length; i++) {
            if (t[i] === '(') {
                depth++
            } else if (t[i] === ')') {
                depth--
            }
            if (depth === 0 && i < t.length - 1) {
                whole = false
                break
            }
        }
        if (!whole) {
            break
        }
        t = t.slice(1, -1).trim()
    }
    return t
}

interface Analysis {
    tool: number | null
    skill: number | null
    locked: boolean | null
    rolls: WayRoll[]
    lvars: WayVar[]
    reqs: Requirement[]
    other: string[]
    impossible: boolean
}

/** One condition atom (`neg`: it has to be false on the way). */
function atom(a: string, neg: boolean, consts: Record<string, number>, out: Analysis): void {
    let c = unwrapParens(a)
    let m: RegExpExecArray | null
    if ((m = /^not\s+(.+)$/.exec(c))) {
        atom(m[1]!, !neg, consts, out)
        return
    }
    if (c === 'false') {
        if (!neg) {
            out.impossible = true
        }
        return
    }
    if (ALWAYS.some((r) => r.test(c))) {
        if (neg) {
            out.impossible = true
        }
        return
    }
    if (EITHER.some((r) => r.test(c))) {
        return
    }
    // a constant comparison (`0 ~= 0`, from a macro with no object)
    if ((m = /^(-?\d+)\s*(==|~=)\s*(-?\d+)$/.exec(c))) {
        const eq = m[1] === m[3]
        if ((m[2] === '==') === eq ? neg : !neg) {
            out.impossible = true
        }
        return
    }
    if ((m = /^local_var\((\w+)\)\s*(==|~=)\s*(-?\w+)$/.exec(c))) {
        const value = constValue(m[3]!, consts)
        if (value !== null) {
            const op = (m[2] === '==') !== neg ? '==' : '~='
            out.lvars.push({ name: m[1]!, num: constValue(m[1]!, consts), op, value })
            return
        }
    }
    // `x ~= 0` around a call: the call's truth
    let truth = !neg
    if ((m = /^(.+?)\s*(~=|==)\s*0$/.exec(c))) {
        c = unwrapParens(m[1]!)
        if (m[2] === '==') {
            truth = !truth
        }
    }
    if (/^obj_is_locked\(self_obj\)$/.test(c)) {
        out.locked = truth
        return
    }
    if (
        (m = new RegExp(
            `^is_(success|critical)\\((roll_vs_skill|do_check)\\(${ROLLER},\\s*(\\w+),\\s*(.+)\\)\\)$`,
        ).exec(c))
    ) {
        const kind = m[1]!
        const type = m[2] === 'roll_vs_skill' ? 'skill' : 'stat'
        const which = m[3]!
        const modExpr = m[4]!.trim()
        let r = out.rolls.find((x) => x.type === type && x.which === which && x.modExpr === modExpr)
        if (!r) {
            r = {
                type,
                which,
                num: constValue(which, consts),
                mod: constValue(modExpr, consts),
                modExpr,
                success: true,
                critical: null,
            }
            out.rolls.push(r)
        }
        if (kind === 'success') {
            r.success = truth
        } else {
            r.critical = truth
        }
        return
    }
    // `obj_pid(obj_being_used_with) == PID_X` (the parser has resolved `Tool = obj_pid(…)` aliases)
    if ((m = /^obj_pid\(obj_being_used_with\)\s*(==|~=)\s*(\w+)$/.exec(a.trim()))) {
        const pid = constValue(m[2]!, consts)
        if ((m[1] === '==') !== neg) {
            if (out.tool !== null && out.tool !== pid) {
                out.impossible = true
            }
            out.tool = pid
        }
        return
    }
    if ((m = /^action_being_used\s*(==|~=)\s*(\w+)$/.exec(a.trim()))) {
        const sk = constValue(m[2]!, consts)
        if ((m[1] === '==') !== neg) {
            if (out.skill !== null && out.skill !== sk) {
                out.impossible = true
            }
            out.skill = sk
        }
        return
    }
    // a stat, IQ, skill or GVAR test: the checker sets it
    const reqs = parseCondition(a.trim(), consts, neg)
    if (
        reqs.length > 0 &&
        reqs.every(
            (r) =>
                (r.kind === 'stat' && r.stat !== null) ||
                r.kind === 'iq' ||
                (r.kind === 'skill' && r.skill !== null) ||
                (r.kind === 'gvar' && r.num !== null && r.value !== null),
        )
    ) {
        out.reqs.push(...reqs)
        return
    }
    out.other.push(neg ? `not (${a.trim()})` : a.trim())
}

/** What a way's `if` conditions (questGraph's `conds`, innermost last) ask for. */
export function analyseConds(conds: string[], consts: Record<string, number>): Analysis {
    const out: Analysis = {
        tool: null,
        skill: null,
        locked: null,
        rolls: [],
        lvars: [],
        reqs: [],
        other: [],
        impossible: false,
    }
    for (const cond of conds) {
        let c = cond.trim()
        let neg = false
        const nm = /^not \((.*)\)$/.exec(c)
        if (nm) {
            c = nm[1]!
            neg = true
        }
        const ands = splitTop(unwrapParens(c), 'and')
        if (!neg) {
            for (const a of ands) {
                if (splitTop(a, 'or').length > 1) {
                    // `x or false` from a macro: the first part decides
                    const ors = splitTop(a, 'or').filter((o) => o.trim() !== 'false')
                    if (ors.length === 1) {
                        atom(ors[0]!, false, consts, out)
                        continue
                    }
                    out.other.push(a.trim())
                    continue
                }
                atom(a, false, consts, out)
            }
        } else if (ands.length === 1) {
            const ors = splitTop(ands[0]!, 'or').filter((o) => o.trim() !== 'false')
            // not (a or b) = not a and not b
            for (const o of ors) {
                atom(o, true, consts, out)
            }
        } else {
            out.other.push(`not (${c})`)
        }
    }
    return out
}

export type SkillWay = LockWay

/** Every way from use_skill_on_p_proc / use_obj_on_p_proc to an obj_lock / obj_unlock of self_obj. */
export function findLockWays(g: ScriptGraph, maxDepth = 6): LockWay[] {
    return findSkillWays(g, maxDepth).filter((w) => w.action !== 'set')
}

/**
 * Every way from use_skill_on_p_proc / use_obj_on_p_proc to something the checker can read back:
 * obj_lock / obj_unlock of self_obj, a set_local_var / set_map_var / set_global_var to a constant,
 * give_exp_points. A var or XP way must test a skill (action_being_used or a roll) or an item.
 */
export function findSkillWays(g: ScriptGraph, maxDepth = 6): SkillWay[] {
    const ways: LockWay[] = []
    const byKey = new Map<string, LockWay>()
    // a script variable holding a roll (`Locks_Roll = roll_vs_skill(…)` in the caller, tested in
    // the callee): what it holds on this chain
    const subst = (cs: string[], env: Record<string, string>): string[] =>
        Object.keys(env).length === 0
            ? cs
            : cs.map((c) => c.replace(/\b[A-Za-z_]\w*\b/g, (n) => (n in env ? env[n]! : n)))
    const prefix = (a: string[], b: string[]) => a.length <= b.length && a.every((x, i) => x === b[i])
    const walk = (
        entry: LockWay['entry'],
        proc: string,
        conds: string[],
        chain: string[],
        env: Record<string, string> = {},
    ): void => {
        const p = g.procs[proc]
        if (!p || chain.length > maxDepth) {
            return
        }
        const sites: { conds: string[]; effect: WayEffect }[] = [
            ...p.locks.map((l) => ({
                conds: l.conds,
                effect: { kind: l.action, name: 'lock', num: null, value: l.action === 'lock' ? 1 : 0 } as WayEffect,
            })),
            ...(p.effects ?? []).map((e) => ({
                conds: e.conds,
                effect: { kind: e.kind, name: e.name, num: e.num, value: e.value } as WayEffect,
            })),
        ]
        for (const site of sites) {
            const an = analyseConds([...conds, ...subst(site.conds, env)], g.consts)
            if (an.impossible) {
                continue
            }
            if (entry === 'use_obj_on_p_proc' && an.tool === null) {
                continue
            } // no item test: not a tool way
            if (entry === 'use_skill_on_p_proc' && an.tool !== null) {
                continue
            }
            let skill = an.skill
            if (entry === 'use_skill_on_p_proc' && skill === null) {
                // no action_being_used test: the skill the way rolls is the one used
                skill = an.rolls.find((r) => r.type === 'skill')?.num ?? null
            }
            // `roll_vs_skill(dude_obj, action_being_used, 0)`: the skill used
            for (const r of an.rolls) {
                if (r.which === 'action_being_used') {
                    r.num = skill
                }
            }
            const isLock = site.effect.kind === 'lock' || site.effect.kind === 'unlock'
            // the karma macro (every script that changes karma) clears all GVAR_KARMA_* titles and sets one:
            // bookkeeping, not the skill's effect
            if (site.effect.kind === 'global' && site.effect.name.startsWith('GVAR_KARMA_')) {
                continue
            }
            if (entry === 'use_skill_on_p_proc' && skill === null) {
                continue // no skill tested on the way: any skill would do, nothing to check
            }
            if (!isLock && an.rolls.length === 0 && an.skill === null && an.tool === null) {
                continue
            }
            // the way's own test of the var it sets (`if local_var(X) == 0 then set_local_var(X, 1)`) is fine;
            // a way that needs the var at the value it sets shows nothing
            if (
                !isLock &&
                an.lvars.some((v) => v.name === site.effect.name && v.op === '==' && v.value === site.effect.value)
            ) {
                continue
            }
            // one way per path (entry, tool / skill, lock state, rolls, vars): every effect on it is
            // read back after one play
            const key = JSON.stringify([entry, an.tool, skill, an.locked, an.rolls, an.lvars, an.reqs, an.other])
            let way = byKey.get(key)
            if (!way) {
                way = {
                    script: g.name,
                    entry,
                    action: 'set',
                    effects: [],
                    tool: an.tool,
                    skill,
                    locked: an.locked,
                    rolls: an.rolls,
                    lvars: an.lvars,
                    reqs: an.reqs,
                    other: an.other,
                    chain,
                }
                byKey.set(key, way)
                ways.push(way)
            }
            if (isLock) {
                way.action = site.effect.kind as 'lock' | 'unlock'
            }
            if (!way.effects.some((e) => JSON.stringify(e) === JSON.stringify(site.effect))) {
                way.effects.push(site.effect)
            }
        }
        for (const call of p.calls) {
            if (!chain.includes(call.target)) {
                const inner = { ...env }
                for (const a of p.assigns) {
                    if (prefix(a.conds, call.conds)) {
                        inner[a.name] = a.expr
                    }
                }
                walk(entry, call.target, [...conds, ...subst(call.conds, env)], [...chain, call.target], inner)
            }
        }
    }
    for (const entry of LOCK_ENTRIES) {
        walk(entry, entry, [], [entry])
    }
    return ways
}

// ---------------------------------------------------------------------------
// CE skill value (skill.cc skillGetValue)
// ---------------------------------------------------------------------------

/** CE skill.cc gSkillDescriptions: name, defaultValue, statModifier, stat1, stat2 (StatSet names). */
export const CE_SKILLS: [string, number, number, string, string | null][] = [
    ['Small Guns', 5, 4, 'AGI', null],
    ['Big Guns', 0, 2, 'AGI', null],
    ['Energy Weapons', 0, 2, 'AGI', null],
    ['Unarmed', 30, 2, 'AGI', 'STR'],
    ['Melee Weapons', 20, 2, 'AGI', 'STR'],
    ['Throwing', 0, 4, 'AGI', null],
    ['First Aid', 0, 2, 'PER', 'INT'],
    ['Doctor', 5, 1, 'PER', 'INT'],
    ['Sneak', 5, 3, 'AGI', null],
    ['Lockpick', 10, 1, 'PER', 'AGI'],
    ['Steal', 0, 3, 'AGI', null],
    ['Traps', 10, 1, 'PER', 'AGI'],
    ['Science', 0, 4, 'INT', null],
    ['Repair', 0, 3, 'INT', null],
    ['Speech', 0, 5, 'CHA', null],
    ['Barter', 0, 4, 'CHA', null],
    ['Gambling', 0, 5, 'LUK', null],
    ['Outdoorsman', 0, 2, 'END', 'INT'],
]

const COMBAT_SKILLS = ['Small Guns', 'Big Guns', 'Energy Weapons', 'Unarmed', 'Melee Weapons', 'Throwing']
const NONCOMBAT = CE_SKILLS.map((s) => s[0]).filter((s) => !COMBAT_SKILLS.includes(s))

export interface SkillInput {
    stats: Record<string, number> // critterGetStat values (STR … LUK)
    points: number // skillGetBaseValue: the proto's skill points
    dude: boolean
    tagged?: boolean
    tag4th?: boolean // the Tag! perk's slot (gTaggedSkills[3]): no +20
    traits?: string[]
    perks?: string[]
    difficulty?: 'easy' | 'normal' | 'hard'
    light?: number // objectGetLightIntensity(gDude), for Ghost
}

/** CE perk.cc perkGetSkillModifier (perkHasRank: a perk counts once). */
export function cePerkSkillModifier(skill: string, perks: string[], light = 0): number {
    const has = (p: string) => perks.includes(p)
    let mod = 0
    switch (skill) {
        case 'First Aid':
            if (has('Medic')) {
                mod += 10
            }
            if (has('Vault City Training')) {
                mod += 5
            }
            break
        case 'Doctor':
            if (has('Medic')) {
                mod += 10
            }
            if (has('Living Anatomy')) {
                mod += 10
            }
            if (has('Vault City Training')) {
                mod += 5
            }
            break
        case 'Sneak':
        case 'Lockpick':
        case 'Steal':
        case 'Traps':
            // SKILL_SNEAK falls through into the thief skills
            if (skill === 'Sneak' && has('Ghost') && light > 45875) {
                mod += 20
            }
            if (has('Thief')) {
                mod += 10
            }
            if ((skill === 'Lockpick' || skill === 'Steal') && has('Master Thief')) {
                mod += 15
            }
            if (skill === 'Steal' && has('Harmless')) {
                mod += 20
            }
            break
        case 'Science':
        case 'Repair':
            if (has('Mr. Fixit')) {
                mod += 10
            }
            break
        case 'Speech':
        case 'Barter':
            // SKILL_SPEECH falls through into SKILL_BARTER
            if (skill === 'Speech' && has('Speaker')) {
                mod += 20
            }
            if (skill === 'Speech' && has('Expert Excrement Expeditor')) {
                mod += 5
            }
            if (has('Negotiator')) {
                mod += 10
            }
            if (skill === 'Barter' && has('Salesman')) {
                mod += 20
            }
            break
        case 'Gambling':
            if (has('Gambler')) {
                mod += 20
            }
            break
        case 'Outdoorsman':
            if (has('Ranger')) {
                mod += 15
            }
            if (has('Survivalist')) {
                mod += 25
            }
            break
    }
    return mod
}

/** CE trait.cc traitGetSkillModifier. */
export function ceTraitSkillModifier(skill: string, traits: string[]): number {
    let mod = 0
    if (traits.includes('Gifted')) {
        mod -= 10
    }
    if (traits.includes('Good Natured')) {
        if (COMBAT_SKILLS.includes(skill)) {
            mod -= 10
        }
        if (['First Aid', 'Doctor', 'Speech', 'Barter'].includes(skill)) {
            mod += 15
        }
    }
    return mod
}

/** CE skill.cc skillGetGameDifficultyModifier: the non-combat skills, easy +20, hard −10. */
export function ceDifficultySkillModifier(skill: string, difficulty: SkillInput['difficulty']): number {
    if (!NONCOMBAT.includes(skill)) {
        return 0
    }
    return difficulty === 'easy' ? 20 : difficulty === 'hard' ? -10 : 0
}

/** CE skill.cc skillGetValue. */
export function ceSkillValue(skill: string, s: SkillInput): number {
    const d = CE_SKILLS.find((x) => x[0] === skill)
    if (!d) {
        return -5
    }
    const [, defaultValue, statModifier, stat1, stat2] = d
    const statSum = (s.stats[stat1] ?? 0) + (stat2 ? (s.stats[stat2] ?? 0) : 0)
    let value = defaultValue + statModifier * statSum + s.points
    if (s.dude) {
        if (s.tagged) {
            value += s.points
            if (!s.tag4th) {
                value += 20
            }
        }
        value += ceTraitSkillModifier(skill, s.traits ?? [])
        value += cePerkSkillModifier(skill, s.perks ?? [], s.light ?? 0)
        value += ceDifficultySkillModifier(skill, s.difficulty ?? 'normal')
    }
    return Math.min(value, 300)
}
