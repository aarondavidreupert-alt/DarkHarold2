// Autocheck GVAR invariants: rules that flag a suspicious write to a global var during a scripted
// run (npm run autocheck, src/autocheck.ts). DH2 test tooling, no CE counterpart; the GVAR names and
// their order come from vault13.gam as CE game.cc gameLoadGlobalVars → globalVarsRead reads it.
// Kept free of game imports so `npm test` can load it in Node.
//
// Motivating case: known_bugs AG8 — GVAR_DEN_GANG_1_COUNT went to −2 and GVAR_DEN_GANGWAR to 11
// (the war over) before the attack day. A count of members can't go below 0 in the scripts' own
// logic (den.h dec_gang_counter runs once per guard, from its destroy_p_proc), so a negative count means a
// procedure ran more often than the objects it counts; the writes that follow it in the same
// procedure run on that wrong count.

export interface GvarWrite {
    gvar: number
    name?: string
    old: number
    value: number
    script?: string
    proc?: string
    map?: string
    /** game ticks when written */
    tick?: number
    /** which script instance wrote it (one guard's script, not every guard's) */
    instance?: number
}

export type GvarRule = 'counter-negative' | 'quest-regress' | 'quest-skip' | 'after-invalid'

export interface GvarFlag {
    rule: GvarRule
    severity: 'fail' | 'warn'
    write: GvarWrite
    detail: string
}

/** vault13.gam → index → name, as CE game.cc globalVarsRead counts them: after the
 *  `GAME_GLOBAL_VARS:` line every line that is not blank and does not start with `//` is the next
 *  GVAR (the `// (n)` comments are not used — some repeat a number). */
export function parseGvarNames(text: string): Record<number, string> {
    const names: Record<number, string> = {}
    let i = 0
    let started = false
    for (const line of text.split(/\r?\n/)) {
        if (!started) {
            started = line.startsWith('GAME_GLOBAL_VARS:')
            continue
        }
        if (line === '' || line.startsWith('//')) {
            continue
        }
        names[i++] = line.split(';')[0].split(':=')[0].trim()
    }
    return names
}

/** The scripts' own numbers: `#define GVAR_NAME (n)` lines of headers/global.h, which the compiled
 *  scripts pass to set_global_var. Preferred over parseGvarNames: vault13.gam's comment numbers
 *  repeat 101, and its lines from there on are one off from the defines (GVAR_DUDE_STOMACH is 104
 *  in global.h, the 106th line). */
export function parseGvarDefines(text: string): Record<number, string> {
    const names: Record<number, string> = {}
    for (const m of text.matchAll(/^\s*#define\s+(GVAR_\w+)\s+\(\s*(\d+)\s*\)/gm)) {
        names[Number(m[2])] ??= m[1]
    }
    return names
}

/** A count of something: it never goes below 0 (…_COUNT, …_COUNTER, …_KILLED). */
export function isCounterName(name: string | undefined): boolean {
    return !!name && /(_COUNT|_COUNTER|_KILLED)$/.test(name)
}

/** A quest / story state machine: its value only moves forward (…_STATUS, …_STATE, GVAR_QUEST_…,
 *  …_GANGWAR and other …WAR states). */
export function isQuestName(name: string | undefined): boolean {
    return !!name && (/(_STATUS|_STATE)$/.test(name) || /^GVAR_QUEST_/.test(name) || /WAR$/.test(name))
}

/** Rules that look at one write on its own. */
export function checkGvarWrite(w: GvarWrite): GvarFlag[] {
    const flags: GvarFlag[] = []
    const who = `${w.script ?? '?'}:${w.proc ?? '?'}`
    if (isCounterName(w.name) && w.value < 0 && w.old >= 0) {
        flags.push({
            rule: 'counter-negative',
            severity: 'fail',
            write: w,
            detail: `${w.name} ${w.old} → ${w.value} by ${who}: a count below 0`,
        })
    }
    if (isQuestName(w.name) && w.old !== w.value) {
        if (w.value < w.old && w.value !== 0) {
            flags.push({
                rule: 'quest-regress',
                severity: 'warn',
                write: w,
                detail: `${w.name} ${w.old} → ${w.value} by ${who}: a story state went back`,
            })
        } else if (w.old > 0 && w.value > w.old + 1) {
            flags.push({
                rule: 'quest-skip',
                severity: 'warn',
                write: w,
                detail: `${w.name} ${w.old} → ${w.value} by ${who}: skipped ${w.value - w.old - 1} step(s)`,
            })
        }
    }
    return flags
}

/**
 * Watches a sequence of writes: the per-write rules, plus `after-invalid` — a write by the same
 * script instance and procedure, in the same game tick, after a counter went negative (AG8: the guard's
 * destroy_p_proc sets GVAR_DEN_GANGWAR to 11 once its count is ≤ 0).
 */
export class GvarWatch {
    flags: GvarFlag[] = []
    writes = 0
    private invalid: GvarWrite[] = []

    note(w: GvarWrite): GvarFlag[] {
        this.writes++
        const flags = checkGvarWrite(w)
        for (const bad of this.invalid) {
            if (
                bad.gvar !== w.gvar &&
                bad.script === w.script &&
                bad.proc === w.proc &&
                bad.instance === w.instance &&
                bad.tick === w.tick
            ) {
                flags.push({
                    rule: 'after-invalid',
                    severity: 'fail',
                    write: w,
                    detail:
                        `${w.name ?? 'GVAR ' + w.gvar} ${w.old} → ${w.value} by ${w.script ?? '?'}:${w.proc ?? '?'} ` +
                        `right after ${bad.name ?? 'GVAR ' + bad.gvar} went to ${bad.value}`,
                })
                break
            }
        }
        if (flags.some((f) => f.rule === 'counter-negative')) {
            this.invalid.push(w)
        }
        // a later tick starts a new procedure run
        this.invalid = this.invalid.filter((b) => b.tick === w.tick)
        this.flags.push(...flags)
        return flags
    }
}
