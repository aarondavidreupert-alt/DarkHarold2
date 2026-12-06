// Quest graphs from the decompiled Lua scripts (tools/int2lua.py output) — DH2 tooling for
// `npm run questcheck`, no game imports (loads in Node for the unit tests and the extractor).
//
// A script becomes a set of procedures; each procedure records the calls it makes, the dialogue
// options it offers (giq_option / gsay_option, CE interpreter_extra.cc opGsayOption /
// opGiqOption) and the GVARs it sets, every one with the `if` conditions around it. A quest
// (data/data/quests.txt, read as CE pipboy.cc questInit does) names a GVAR; every
// set_global_var of that GVAR is a way to move the quest on, and the shortest chains of calls and
// options from an entry procedure (talk_p_proc, use_skill_on_p_proc …) to it are the paths
// the checker plays. Conditions are turned into requirements: GVAR / LVAR values, SPECIAL stats,
// skills, items carried, skill rolls (roll_vs_skill) and stat rolls (do_check).

export interface Guarded {
    conds: string[] // the `if` conditions around the statement, innermost last ("not (…)" for else)
}
export interface CallSite extends Guarded {
    target: string
}
export interface OptionSite extends Guarded {
    kind: 'giq' | 'gsay'
    iq: number // giq_option's IQ test (0 for gsay_option)
    list: string // message list argument as written (a number, or an expression)
    msg: string // message number as written
    target: string
}
export interface SetSite extends Guarded {
    gvar: number
    gvarName: string
    value: number | null // the value when it is a literal or a constant
    valueExpr: string
}
export interface LockSite extends Guarded {
    action: 'lock' | 'unlock' // obj_lock / obj_unlock of self_obj
}
export interface EffectSite extends Guarded {
    kind: 'local' | 'map' | 'global' | 'msg' // set_local_var / set_map_var / set_global_var to a constant, display_msg
    name: string // the var as written (LVAR_Trapped); 'list:n' for a message
    num: number | null // the var's number; the message list
    value: number // the value set; the message number
}
export interface Proc {
    name: string
    calls: CallSite[]
    options: OptionSite[]
    sets: SetSite[]
    xp: number[] // give_exp_points literals
    items: string[] // PIDs created in the procedure (create_object)
    locks: LockSite[] // obj_lock(self_obj) / obj_unlock(self_obj) (npm run skillcheck)
    effects: EffectSite[] // var writes to constants and XP (npm run skillcheck)
    assigns: AssignSite[] // `Roll = roll_vs_skill(…)` into a script variable, read in a called procedure
}
export interface AssignSite extends Guarded {
    name: string
    expr: string
}
export interface ScriptGraph {
    name: string
    consts: Record<string, number>
    procs: Record<string, Proc>
}

/** The procedures CE runs from the engine (scripts.cc gScriptProcNames). */
export const ENTRY_PROCS = [
    'talk_p_proc',
    'use_skill_on_p_proc',
    'use_obj_on_p_proc',
    'use_p_proc',
    'pickup_p_proc',
    'map_enter_p_proc',
    'map_update_p_proc',
    'critter_p_proc',
    'timed_event_p_proc',
    'spatial_p_proc',
    'damage_p_proc',
    'destroy_p_proc',
    'combat_p_proc',
    'look_at_p_proc',
    'description_p_proc',
    'push_p_proc',
    'drop_p_proc',
]

/** Drop a trailing `-- comment`, leaving `--` inside string literals alone. */
export function stripComment(line: string): string {
    let quote: string | null = null
    for (let i = 0; i < line.length; i++) {
        const c = line[i]!
        if (quote) {
            if (c === '\\') {
                i++
            } else if (c === quote) {
                quote = null
            }
        } else if (c === '"' || c === "'") {
            quote = c
        } else if (c === '-' && line[i + 1] === '-') {
            return line.slice(0, i).trimEnd()
        }
    }
    return line.trimEnd()
}

/** Split a call's argument list at top-level commas. */
export function splitArgs(s: string): string[] {
    const out: string[] = []
    let depth = 0
    let quote: string | null = null
    let cur = ''
    for (const c of s) {
        if (quote) {
            cur += c
            if (c === quote) {
                quote = null
            }
            continue
        }
        if (c === '"' || c === "'") {
            quote = c
        } else if (c === '(') {
            depth++
        } else if (c === ')') {
            depth--
        } else if (c === ',' && depth === 0) {
            out.push(cur.trim())
            cur = ''
            continue
        }
        cur += c
    }
    if (cur.trim() !== '') {
        out.push(cur.trim())
    }
    return out
}

/** The argument text of every `name(` call on the line (balanced parentheses). */
export function callArgs(line: string, name: string): string[] {
    const out: string[] = []
    const re = new RegExp(`\\b${name}\\(`, 'g')
    let m: RegExpExecArray | null
    while ((m = re.exec(line)) !== null) {
        let depth = 1
        let i = m.index + m[0].length
        const start = i
        for (; i < line.length && depth > 0; i++) {
            if (line[i] === '(') {
                depth++
            } else if (line[i] === ')') {
                depth--
            }
        }
        out.push(line.slice(start, i - 1))
    }
    return out
}

/** A literal, a constant, or simple integer arithmetic of them (`0 - -3`, `10 * 60`). */
export function constValue(expr: string, consts: Record<string, number>): number | null {
    const e = expr.trim()
    if (/^-?\d+$/.test(e)) {
        return Number(e)
    }
    if (e in consts) {
        return consts[e]!
    }
    const sub = e.replace(/[A-Za-z_]\w*/g, (n) => (n in consts ? `(${consts[n]})` : 'x'))
    if (/^[\d\s+\-*()]+$/.test(sub) && /\d/.test(sub)) {
        return evalArith(sub.replace(/\s+/g, ''))
    }
    return null
}

/** Integer + - * with parentheses and unary minus; null when it does not parse. */
function evalArith(s: string): number | null {
    let i = 0
    const atom = (): number | null => {
        if (s[i] === '-') {
            i++
            const v = atom()
            return v === null ? null : -v
        }
        if (s[i] === '(') {
            i++
            const v = sum()
            if (s[i] !== ')') {
                return null
            }
            i++
            return v
        }
        const m = /^\d+/.exec(s.slice(i))
        if (!m) {
            return null
        }
        i += m[0].length
        return Number(m[0])
    }
    const product = (): number | null => {
        let v = atom()
        while (v !== null && s[i] === '*') {
            i++
            const r = atom()
            v = r === null ? null : v * r
        }
        return v
    }
    const sum = (): number | null => {
        let v = product()
        while (v !== null && (s[i] === '+' || s[i] === '-')) {
            const op = s[i++]
            const r = product()
            v = r === null ? null : op === '+' ? v + r : v - r
        }
        return v
    }
    const v = sum()
    return i === s.length ? v : null
}

interface Frame {
    indent: number
    current: string | null // the branch's own condition (null: else / a loop)
    negated: string[] // earlier branches of the same if
    loop: boolean
}

/** Parse one decompiled script (int2lua output). */
export function parseLuaScript(name: string, src: string): ScriptGraph {
    const consts: Record<string, number> = {}
    const procs: Record<string, Proc> = {}
    const lines = src.split(/\r?\n/)
    for (const raw of lines) {
        const m = /^local\s+([A-Za-z_]\w*)\s*=\s*(-?\d+)\s*$/.exec(stripComment(raw))
        if (m) {
            consts[m[1]!] = Number(m[2])
        }
    }
    // procedure names first, so calls can be told from opcode calls
    const names = new Set<string>()
    for (const raw of lines) {
        const m = /^(?:local\s+)?function\s+([A-Za-z_]\w*)\s*\(/.exec(raw)
        if (m) {
            names.add(m[1]!)
        }
    }
    let proc: Proc | null = null
    let frames: Frame[] = []
    // a local holding obj_pid(obj_being_used_with) / action_being_used (`Tool == PID_X`) or a
    // dude's roll (`LVar0 = roll_vs_skill(dude_obj, …)` … `is_success(LVar0)`)
    let aliases: Record<string, string> = {}
    // a var the procedure moved by k before the test (`set_map_var(M, map_var(M) + 1)`)
    let shifts: Record<string, number> = {}
    const unalias = (cond: string): string => {
        let c = cond
        if (Object.keys(aliases).length > 0) {
            c = c.replace(/\b[A-Za-z_]\w*\b/g, (n) => (n in aliases ? aliases[n]! : n))
        }
        for (const [v, k] of Object.entries(shifts)) {
            c = c.split(v).join(`(${v} + ${k})`)
        }
        return c
    }
    const conds = (): string[] => {
        const out: string[] = []
        for (const f of frames) {
            for (const n of f.negated) {
                out.push(`not (${n})`)
            }
            if (f.current !== null) {
                out.push(f.current)
            }
        }
        return out
    }
    const statement = (p: Proc, text: string): void => {
        for (const a of callArgs(text, 'giq_option')) {
            const [iq, list, msg, target] = splitArgs(a)
            if (target !== undefined && /^[A-Za-z_]\w*$/.test(target)) {
                p.options.push({
                    kind: 'giq',
                    iq: constValue(iq ?? '0', consts) ?? 0,
                    list: list ?? '',
                    msg: msg ?? '',
                    target,
                    conds: conds(),
                })
            }
        }
        for (const a of callArgs(text, 'gsay_option')) {
            const [list, msg, target] = splitArgs(a)
            if (target !== undefined && /^[A-Za-z_]\w*$/.test(target)) {
                p.options.push({ kind: 'gsay', iq: 0, list: list ?? '', msg: msg ?? '', target, conds: conds() })
            }
        }
        for (const a of callArgs(text, 'set_global_var')) {
            const [g, v] = splitArgs(a)
            const gvar = constValue(g ?? '', consts)
            if (gvar !== null) {
                p.sets.push({
                    gvar,
                    gvarName: g!.trim(),
                    value: constValue(v ?? '', consts),
                    valueExpr: (v ?? '').trim(),
                    conds: conds(),
                })
            }
        }
        for (const action of ['lock', 'unlock'] as const) {
            for (const a of callArgs(text, `obj_${action}`)) {
                if (a.trim() === 'self_obj') {
                    p.locks.push({ action, conds: conds() })
                }
            }
        }
        // what a skill used on the object can change that the checker can read back
        for (const kind of ['local', 'map', 'global'] as const) {
            for (const a of callArgs(text, `set_${kind}_var`)) {
                const [v, val] = splitArgs(a)
                const value = constValue(val ?? '', consts)
                if (v && value !== null) {
                    p.effects.push({ kind, name: v.trim(), num: constValue(v, consts), value, conds: conds() })
                }
            }
        }
        // display_msg(message_str(list, n)) / display_msg(obj_name(…) + message_str(list, n)): the line
        // the message log shows (the skill's own report of success or failure)
        for (const a of callArgs(text, 'display_msg')) {
            const ms = callArgs(a, 'message_str')
            const last = ms[ms.length - 1]
            if (last !== undefined) {
                const [l, n] = splitArgs(last)
                const list = constValue(l ?? '', consts)
                const num = constValue(n ?? '', consts)
                if (list !== null && num !== null) {
                    p.effects.push({ kind: 'msg', name: `${list}:${num}`, num: list, value: num, conds: conds() })
                }
            }
        }
        for (const a of callArgs(text, 'give_exp_points')) {
            const n = constValue(a, consts)
            if (n !== null) {
                p.xp.push(n)
            }
        }
        for (const a of callArgs(text, 'create_object')) {
            const pid = splitArgs(a)[0]
            if (pid) {
                p.items.push(pid)
            }
        }
        const re = /\b([A-Za-z_]\w*)\(/g
        let m: RegExpExecArray | null
        while ((m = re.exec(text)) !== null) {
            const target = m[1]!
            if (names.has(target) && target !== p.name && !/\bfunction\s+$/.test(text.slice(0, m.index))) {
                // an option's target is passed, not called
                const before = text.slice(0, m.index)
                if (!/(giq_option|gsay_option)\([^)]*$/.test(before)) {
                    p.calls.push({ target, conds: conds() })
                }
            }
        }
    }
    for (const raw of lines) {
        const fm = /^(?:local\s+)?function\s+([A-Za-z_]\w*)\s*\(/.exec(raw)
        if (fm) {
            proc = {
                name: fm[1]!,
                calls: [],
                options: [],
                sets: [],
                xp: [],
                items: [],
                locks: [],
                effects: [],
                assigns: [],
            }
            procs[proc.name] = proc
            frames = []
            aliases = {}
            shifts = {}
            continue
        }
        if (/^end\b/.test(raw)) {
            proc = null
            frames = []
            continue
        }
        if (!proc) {
            continue
        }
        const line = stripComment(raw)
        const text = line.trim()
        if (text === '') {
            continue
        }
        const indent = line.length - line.trimStart().length
        let m: RegExpExecArray | null
        const am =
            /^(?:local\s+)?([A-Za-z_]\w*)\s*=\s*(obj_pid\(obj_being_used_with\)|action_being_used|(?:roll_vs_skill|do_check)\((?:dude_obj|user_obj|source_obj),\s*\w+,\s*[-\w\s+]+\))$/.exec(
                text,
            )
        if (am) {
            aliases[am[1]!] = am[2]!
            if (!text.startsWith('local ')) {
                proc.assigns.push({ name: am[1]!, expr: am[2]!, conds: conds() })
            }
        }
        const sm = /^set_(map|global|local)_var\((\w+),\s*(map|global|local)_var\((\w+)\)\s*\+\s*(-?\d+)\)$/.exec(text)
        if (sm && sm[1] === sm[3] && sm[2] === sm[4]) {
            const v = `${sm[1]}_var(${sm[2]})`
            shifts[v] = (shifts[v] ?? 0) + Number(sm[5])
        }
        if ((m = /^if\s+(.+)\s+then$/.exec(text))) {
            statement(proc, m[1]!) // calls inside the condition run too
            frames.push({ indent, current: unalias(m[1]!), negated: [], loop: false })
        } else if ((m = /^elseif\s+(.+)\s+then$/.exec(text))) {
            const f = frames[frames.length - 1]
            if (f && f.indent === indent) {
                if (f.current !== null) {
                    f.negated.push(f.current)
                }
                f.current = unalias(m[1]!)
            }
        } else if (text === 'else') {
            const f = frames[frames.length - 1]
            if (f && f.indent === indent && f.current !== null) {
                f.negated.push(f.current)
                f.current = null
            }
        } else if (text === 'end' || /^until\b/.test(text)) {
            while (frames.length > 0 && frames[frames.length - 1]!.indent >= indent) {
                const f = frames.pop()!
                if (f.indent === indent) {
                    break
                }
            }
        } else if (/^(while|for)\b.*\bdo$/.test(text) || text === 'repeat') {
            frames.push({ indent, current: null, negated: [], loop: true })
        } else if ((m = /^if\s+(.+?)\s+then\s+(.+)\s+end$/.exec(text))) {
            frames.push({ indent, current: unalias(m[1]!), negated: [], loop: false })
            statement(proc, m[2]!)
            frames.pop()
        } else {
            statement(proc, text)
        }
    }
    return { name, consts, procs }
}

// ---------------------------------------------------------------------------
// Requirements
// ---------------------------------------------------------------------------

export type Op = '==' | '~=' | '<' | '<=' | '>' | '>='
export type Requirement =
    | { kind: 'gvar'; name: string; num: number | null; op: Op; value: number | null; expr: string }
    | { kind: 'lvar'; name: string; num: number | null; op: Op; value: number | null; expr: string }
    | { kind: 'stat'; stat: number | null; name: string; op: Op; value: number }
    | { kind: 'skill'; skill: number | null; name: string; op: Op; value: number }
    | { kind: 'item'; pid: number | null; name: string; has: boolean }
    | { kind: 'roll'; type: 'skill' | 'stat'; which: number | null; name: string; mod: number; success: boolean }
    | { kind: 'iq'; op: Op; value: number }
    | { kind: 'mvar'; name: string; num: number | null; op: Op; value: number | null; expr: string }
    | { kind: 'map'; op: Op; value: number } // cur_map_index (maps.txt number)
    | { kind: 'caps'; op: Op; value: number } // item_caps_total(dude_obj)
    | { kind: 'useitem'; op: Op; value: number } // obj_pid(obj_being_used_with)
    | { kind: 'useskill'; op: Op; value: number } // action_being_used
    | { kind: 'other'; text: string }

const FLIP: Record<Op, Op> = { '==': '~=', '~=': '==', '<': '>=', '<=': '>', '>': '<=', '>=': '<' }

/** Split at top-level ` and ` / ` or ` (outside parentheses). */
export function splitTop(s: string, word: 'and' | 'or'): string[] {
    const out: string[] = []
    let depth = 0
    let start = 0
    const w = ` ${word} `
    for (let i = 0; i < s.length; i++) {
        const c = s[i]
        if (c === '(') {
            depth++
        } else if (c === ')') {
            depth--
        } else if (depth === 0 && s.startsWith(w, i)) {
            out.push(s.slice(start, i).trim())
            start = i + w.length
            i += w.length - 1
        }
    }
    out.push(s.slice(start).trim())
    return out
}

function unwrap(s: string): string {
    let t = s.trim()
    for (;;) {
        if (t.startsWith('(') && t.endsWith(')')) {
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
            if (whole) {
                t = t.slice(1, -1).trim()
                continue
            }
        }
        return t
    }
}

/** One condition (an `if` test) as requirements; `negate` for an else branch. */
export function parseCondition(cond: string, consts: Record<string, number>, negate = false): Requirement[] {
    let c = unwrap(cond)
    let neg = negate
    while (c.startsWith('not ')) {
        neg = !neg
        c = unwrap(c.slice(4))
    }
    const ands = splitTop(c, 'and')
    if (ands.length > 1) {
        // not (a and b) cannot be split into requirements; keep it as text
        return neg ? [{ kind: 'other', text: `not (${c})` }] : ands.flatMap((a) => parseCondition(a, consts))
    }
    const ors = splitTop(c, 'or')
    if (ors.length > 1) {
        // not (a or b) = not a and not b; (a or b): the first way is enough
        return neg ? ors.flatMap((o) => parseCondition(o, consts, true)) : parseCondition(ors[0]!, consts)
    }
    const num = (e: string): number | null => constValue(e, consts)
    let m: RegExpExecArray | null
    // comparison:  lhs op rhs
    m = /^(.+?)\s*(==|~=|<=|>=|<|>)\s*(.+)$/.exec(c)
    let lhs = c
    let op: Op = '~='
    let rhs = '0'
    if (m) {
        lhs = unwrap(m[1]!)
        op = m[2] as Op
        rhs = unwrap(m[3]!)
    }
    if (neg) {
        op = FLIP[op]
    }
    let rv = num(rhs)
    // `(map_var(M) + 1) == 2`: the procedure moved the var before the test → map_var(M) == 1
    if (
        (m = /^(.+?)\s*\+\s*(-?\d+)$/.exec(lhs)) &&
        rv !== null &&
        /^(map|global|local)_var\(\w+\)$/.test(unwrap(m[1]!))
    ) {
        lhs = unwrap(m[1]!)
        rv -= Number(m[2])
        rhs = String(rv)
    }
    if ((m = /^global_var\((\w+)\)$/.exec(lhs))) {
        return [{ kind: 'gvar', name: m[1]!, num: num(m[1]!), op, value: rv, expr: rhs }]
    }
    if ((m = /^map_var\((\w+)\)$/.exec(lhs))) {
        return [{ kind: 'mvar', name: m[1]!, num: num(m[1]!), op, value: rv, expr: rhs }]
    }
    if (rv !== null) {
        if (lhs === 'cur_map_index') {
            return [{ kind: 'map', op, value: rv }]
        }
        if (lhs === 'item_caps_total(dude_obj)') {
            return [{ kind: 'caps', op, value: rv }]
        }
        if (lhs === 'obj_pid(obj_being_used_with)') {
            return [{ kind: 'useitem', op, value: rv }]
        }
        if (lhs === 'action_being_used') {
            return [{ kind: 'useskill', op, value: rv }]
        }
    }
    if ((m = /^local_var\((\w+)\)$/.exec(lhs))) {
        return [{ kind: 'lvar', name: m[1]!, num: num(m[1]!), op, value: rv, expr: rhs }]
    }
    if ((m = /^get_critter_stat\(dude_obj,\s*(\w+)\)$/.exec(lhs)) && rv !== null) {
        if (m[1] === 'STAT_iq' || num(m[1]!) === 4) {
            return [{ kind: 'iq', op, value: rv }]
        }
        return [{ kind: 'stat', stat: num(m[1]!), name: m[1]!, op, value: rv }]
    }
    if ((m = /^has_skill\(dude_obj,\s*(\w+)\)$/.exec(lhs)) && rv !== null) {
        return [{ kind: 'skill', skill: num(m[1]!), name: m[1]!, op, value: rv }]
    }
    if ((m = /^obj_is_carrying_obj_pid\(dude_obj,\s*(\w+)\)$/.exec(lhs)) && rv === 0) {
        // `x ~= 0` → has it, `x == 0` → has none
        return [{ kind: 'item', pid: num(m[1]!), name: m[1]!, has: op === '~=' || op === '>' }]
    }
    if ((m = /^is_success\((roll_vs_skill|do_check)\(dude_obj,\s*(\w+),\s*(-?\w+)\)\)$/.exec(lhs)) && rv === 0) {
        return [
            {
                kind: 'roll',
                type: m[1] === 'roll_vs_skill' ? 'skill' : 'stat',
                which: num(m[2]!),
                name: m[2]!,
                mod: num(m[3]!) ?? 0,
                success: op === '~=' || op === '>',
            },
        ]
    }
    return [{ kind: 'other', text: neg ? `not (${c})` : c }]
}

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

export type Step =
    | { kind: 'call'; from: string; to: string; conds: string[] }
    | { kind: 'option'; from: string; to: string; conds: string[]; list: string; msg: string; iq: number }

export interface QuestPath {
    script: string
    entry: string
    steps: Step[]
    set: SetSite
    proc: string // the procedure with the set_global_var
    requirements: Requirement[]
}

/** Requirements of a path: every condition on the way, the option IQ tests, the set's own. */
export function pathRequirements(steps: Step[], set: SetSite, consts: Record<string, number>): Requirement[] {
    const out: Requirement[] = []
    const add = (cond: string): void => {
        for (const r of parseCondition(cond, consts)) {
            const key = JSON.stringify(r)
            if (!out.some((o) => JSON.stringify(o) === key)) {
                out.push(r)
            }
        }
    }
    for (const s of steps) {
        s.conds.forEach(add)
        if (s.kind === 'option' && s.iq !== 0) {
            // CE interpreter_extra.cc _op_giq_option: a positive IQ needs at least that IQ, a
            // negative one at most -IQ (the dumb lines); Smooth Talker counts as IQ there
            out.push(s.iq > 0 ? { kind: 'iq', op: '>=', value: s.iq } : { kind: 'iq', op: '<=', value: -s.iq })
        }
    }
    set.conds.forEach(add)
    return out
}

/**
 * Up to `perSet` shortest paths from each entry procedure to each set_global_var of `gvar`,
 * distinct by the options they take. Breadth first over calls and options, no procedure twice.
 */
export function findPaths(g: ScriptGraph, gvar: number, maxDepth = 14, perSet = 3): QuestPath[] {
    const out: QuestPath[] = []
    const targets = Object.values(g.procs).flatMap((p) => p.sets.filter((s) => s.gvar === gvar).map((s) => ({ p, s })))
    if (targets.length === 0) {
        return out
    }
    for (const entry of ENTRY_PROCS) {
        if (!g.procs[entry]) {
            continue
        }
        const found = new Map<SetSite, number>()
        type Item = { proc: string; steps: Step[]; seen: Set<string> }
        let frontier: Item[] = [{ proc: entry, steps: [], seen: new Set([entry]) }]
        for (let depth = 0; depth <= maxDepth && frontier.length > 0; depth++) {
            const next: Item[] = []
            for (const it of frontier) {
                const p = g.procs[it.proc]
                if (!p) {
                    continue
                }
                for (const s of p.sets) {
                    if (s.gvar !== gvar) {
                        continue
                    }
                    const n = found.get(s) ?? 0
                    if (n >= perSet) {
                        continue
                    }
                    found.set(s, n + 1)
                    out.push({
                        script: g.name,
                        entry,
                        steps: it.steps,
                        set: s,
                        proc: p.name,
                        requirements: pathRequirements(it.steps, s, g.consts),
                    })
                }
                if (next.length > 4000) {
                    continue // a dense dialogue: enough breadth
                }
                const edges: Step[] = [
                    ...p.calls.map((c): Step => ({ kind: 'call', from: p.name, to: c.target, conds: c.conds })),
                    ...p.options.map((o): Step => ({
                        kind: 'option',
                        from: p.name,
                        to: o.target,
                        conds: o.conds,
                        list: o.list,
                        msg: o.msg,
                        iq: o.iq,
                    })),
                ]
                for (const e of edges) {
                    if (it.seen.has(e.to) || /^Node99[89]$/.test(e.to)) {
                        continue // Node998 / Node999: combat / end of the dialogue
                    }
                    const seen = new Set(it.seen)
                    seen.add(e.to)
                    next.push({ proc: e.to, steps: [...it.steps, e], seen })
                }
            }
            frontier = next
        }
    }
    return out
}

// ---------------------------------------------------------------------------
// quests.txt
// ---------------------------------------------------------------------------

export interface QuestDef {
    location: number // map.msg number
    description: number // quests.msg number
    gvar: number
    displayThreshold: number
    completedThreshold: number
}

/** data/data/quests.txt, as CE pipboy.cc questInit reads it (comma separated, `#` comments). */
export function parseQuestsTxt(text: string): QuestDef[] {
    const out: QuestDef[] = []
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.replace(/#.*/, '').trim()
        if (line === '') {
            continue
        }
        const f = line.split(',').map((x) => Number(x.trim()))
        if (f.length >= 5 && f.slice(0, 5).every((n) => Number.isFinite(n))) {
            out.push({
                location: f[0]!,
                description: f[1]!,
                gvar: f[2]!,
                displayThreshold: f[3]!,
                completedThreshold: f[4]!,
            })
        }
    }
    return out
}

// ---------------------------------------------------------------------------
// Roll statistics
// ---------------------------------------------------------------------------

/**
 * The chance a roll succeeds. Skill: CE random.cc randomRoll — success when difficulty − d100 ≥ 0
 * with d100 in 1..100 (randomTranslateRoll's criticals do not change success). Stat: CE stat.cc
 * statRoll — success when randomBetween(PRIMARY_STAT_MIN 1, PRIMARY_STAT_MAX 10) ≤ stat + modifier.
 */
export function rollChance(type: 'skill' | 'stat', difficulty: number): number {
    if (type === 'skill') {
        return Math.min(100, Math.max(0, difficulty)) / 100
    }
    return Math.min(10, Math.max(0, difficulty)) / 10
}

/** Wilson score interval for `k` successes in `n` (z = 2.576: 99 %). */
export function wilson(k: number, n: number, z = 2.576): [number, number] {
    if (n === 0) {
        return [0, 1]
    }
    const p = k / n
    const d = 1 + (z * z) / n
    const c = (p + (z * z) / (2 * n)) / d
    const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d
    return [Math.max(0, c - h), Math.min(1, c + h)]
}

/** True when `k` of `n` is consistent with the expected chance `p` (99 % Wilson interval). */
export function rollsConsistent(k: number, n: number, p: number): boolean {
    const [lo, hi] = wilson(k, n)
    return p >= lo - 1e-9 && p <= hi + 1e-9
}
