// Which scripts a game runs: the active mods ([dh2] mods, mods/mods_order.txt; wiki/upu_support.md) and
// whether the decompiled Lua's script fixes are on ([dh2] script_fixes with script_backend=lua;
// wiki/lua_scripts.md "Script fixes"). A DH2 addition with no CE counterpart: CE has neither mod folders
// nor script fixes. A save records it (saveload.ts SaveGame.scriptSetup) so loading it under another
// setup says so: a mod's scripts may number their local variables differently (the Unofficial Patch
// renumbers some), and a fix changes what a script did before the save. Kept free of game / DOM imports
// so test/scriptSetup.test.mjs can load it.

export interface ScriptSetup {
    /** active mods, lowest priority first (Config.scripting.mods) */
    mods: string[]
    /** the Lua script fixes are in effect: backend 'lua' and [dh2] script_fixes=1 */
    scriptFixes: boolean
}

export function scriptSetupOf(scripting: { mods: string[]; scriptFixes: boolean; backend: string }): ScriptSetup {
    return { mods: scripting.mods.slice(), scriptFixes: scripting.backend === 'lua' && scripting.scriptFixes }
}

/** One short line per way `now` differs from the setup a save was made with (none: the same, or a
 *  save from before 2026-12-08 that has no record). */
export function scriptSetupDifferences(saved: ScriptSetup | undefined, now: ScriptSetup): string[] {
    if (!saved) {
        return []
    }
    const out: string[] = []
    const list = (mods: string[]) => (mods.length ? mods.join(', ') : 'none')
    if (list(saved.mods) !== list(now.mods)) {
        out.push(`This save was made with mods: ${list(saved.mods)} (now: ${list(now.mods)}).`)
    }
    if (saved.scriptFixes !== now.scriptFixes) {
        out.push(
            `This save was made with DH2 script fixes ${saved.scriptFixes ? 'on' : 'off'} (now ${now.scriptFixes ? 'on' : 'off'}).`,
        )
    }
    return out
}

/** The setup as a short line for the options screen and bug reports. */
export function describeScriptSetup(s: ScriptSetup): string {
    return `Mods: ${s.mods.length ? s.mods.join(', ') : 'none'} | Script fixes: ${s.scriptFixes ? 'on' : 'off'}`
}
