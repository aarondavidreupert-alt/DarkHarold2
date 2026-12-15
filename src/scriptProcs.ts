/*
Copyright 2026

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
*/

// CE scripts.cc gScriptProcNames: the SCRIPT_PROC_* number of each engine procedure, which
// scriptExecProc stores in script->action before the run (script_action reads it).

const SCRIPT_PROC_NAMES = [
    'no_p_proc',
    'start',
    'spatial_p_proc',
    'description_p_proc',
    'pickup_p_proc',
    'drop_p_proc',
    'use_p_proc',
    'use_obj_on_p_proc',
    'use_skill_on_p_proc',
    'none_x_bad',
    'none_x_bad',
    'talk_p_proc',
    'critter_p_proc',
    'combat_p_proc',
    'damage_p_proc',
    'map_enter_p_proc',
    'map_exit_p_proc',
    'create_p_proc',
    'destroy_p_proc',
    'none_x_bad',
    'none_x_bad',
    'look_at_p_proc',
    'timed_event_p_proc',
    'map_update_p_proc',
    'push_p_proc',
    'is_dropping_p_proc',
    'combat_is_starting_p_proc',
    'combat_is_over_p_proc',
]

/** CE script->action → its procedure name ('' when unknown). */
export function scriptProcName(n: number | undefined): string {
    return (n !== undefined && SCRIPT_PROC_NAMES[n]) || ''
}

/** SCRIPT_PROC_* of an engine procedure name; 0 (no_p_proc) for any other. */
export function scriptProcNumber(name: string): number {
    const i = SCRIPT_PROC_NAMES.indexOf(name)
    return i < 0 ? 0 : i
}

// fallout1-ce scripts.cc procTableStrs: Fallout 1's engine knows the first 24 of the names above.
const F1_PROC_COUNT = 24

/** DH1 (SCR-11 for Fallout 1): the engine procedures a script lacks, which fallout1-ce runs as its
 *  procedure #1. scr_build_lookup_table stores SCRIPT_PROC_NO_PROC (0) for a name the program has
 *  not, and exec_script_proc runs procedure 1 for 0 — with script->action set, so `script_action`
 *  tells the script which event it is. 87 Fallout 1 scripts (Aradesh, Calder, Dane …) have no
 *  talk_p_proc and answer action 11 in `start` (procedure #1 in all but one of them). Returns []
 *  when the script has no `start` (case-insensitive) to run. */
export function f1StartDispatchProcs(procs: readonly string[]): string[] {
    const have = new Set(procs.map((p) => p.toLowerCase()))
    if (!have.has('start')) {
        return []
    }
    return SCRIPT_PROC_NAMES.slice(2, F1_PROC_COUNT).filter((n) => n !== 'none_x_bad' && !have.has(n))
}

// CE interpreter_extra.cc opDestroyObject / opDestroyMultipleObjects / opKillCritter /
// opCritterDamage: on the script's own self_obj they set PROGRAM_FLAG_0x0100, which ends
// _interpret — the rest of the procedure doesn't run.
export const STOPS_PROC_ON_SELF: ReadonlySet<string> = new Set([
    'destroy_object',
    'destroy_mult_objs',
    'kill_critter',
    'critter_dmg',
])
