// fallout2.cfg [dh2] profile=ce: every [dh2] switch that has a CE setting takes it, in one line — a
// quick way to play (and check) the game as CE does it. A key written in [dh2] still wins, so
// `profile=ce` plus `mouse_wheel=zoom` is CE with DH2's zoom. profile=dh2 (or none) changes nothing.
// A DH2 addition; the values are the ones each switch's comment in fallout2Cfg.ts / tools/fallout2Cfg.py
// names as CE's. Left out on purpose: switches that are already CE by default (light_shading,
// scroll_bounds, sight_through, walk_model, damage_formula, encounter_rate, ...), the script backend
// (Lua and the VM run the same scripts, luadiff), scroll_limit (a DH2 camera fix, RD19), the browser's
// own pixel_font / fullscreen_exit_button, and the debug aids. Kept free of game imports
// (test/ceProfile.test.mjs).

export const CE_PROFILE: { readonly [key: string]: string } = {
    // world and time
    day_night_cycle: '0', // CE: only the map scripts' set_light_level
    autosave_minutes: '0', // CE has no autosave
    record_actions: '0', // CE seeds the RNG once, not per action
    script_fixes: '0', // the shipped scripts' bugs (wiki/lua_scripts.md "Script fixes")
    // mouse, keyboard, camera
    mouse_mode: 'ce',
    mouse_wheel: 'ce',
    scroll_mode: 'ce',
    scroll_edge: '0', // CE scrolls on the screen edge itself
    scroll_return: '0',
    walk_limit: '0', // CE has no walking limit at the map border
    elevation_fade: '0',
    // interface
    talk_mode: 'ce',
    elevator_use: '0',
    drag_windows: '0',
    inventory_drag_drop: '0',
    barter_running_item: 'ce',
    save_slots: 'ce',
    save_text: 'ce',
    menu_text: 'ce',
    fps_overlay: '0',
    // combat and drawing
    combat_start: 'ce',
    combat_outline: 'ce',
    outline_through_walls: '0',
    egg_mode: 'ce-egg',
    object_sort: 'ce',
    anim_offset_model: 'ce',
    stand_offset: 'ce',
    light_dim: '0', // the ambient light as CE draws it, not dimmed
    // map entry, party, ladders
    party_placement: 'ce',
    ladder_down: 'ce',
    // world map
    worldmap_entry: 'ce',
    car_marker: '0',
    worldmap_fps: '0', // CE: travel follows the frame rate
    encounter_interval: '0', // CE: an encounter roll every 1.5 s of real time
}

/** The [dh2] section as applyCfg reads it: with `profile=ce`, CE_PROFILE under the keys the file sets. */
export function applyProfile(dh2: { [key: string]: string }): { [key: string]: string } {
    const profile = (dh2['profile'] ?? '').trim().toLowerCase()
    if (profile !== 'ce') {
        return dh2
    }
    return { ...CE_PROFILE, ...dh2 }
}
