/*
Copyright 2026 DarkHarold2 contributors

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

// fallout2.cfg support — CE config.cc configRead/configParseLine + settings.cc
// settingsFromConfig. If a fallout2.cfg sits next to play.html it seeds the
// preferences at startup (CE gameConfigInit). A browser can't write the file back
// (CE settingsToConfig/gameConfigSave on exit), so changes made in the options
// screen persist through localStorage (preferences.ts), which is applied after
// this and so takes precedence.

import { applyProfile } from './ceProfile.js'
import { applyDh1Rules } from '../rules/ruleSet.js'
import { Config, DRAG_WINDOWS } from '../config.js'
import { services } from '../state/services.js'
import { dbg } from '../logger.js'
import { getFileText } from '../util.js'
import { applyKeysSection } from '../keyBindings.js'

export type CfgSections = { [section: string]: { [key: string]: string } }

// CE config.cc configParseLine: ';' starts a comment; "[name]" opens a section;
// otherwise "key=value" with both sides trimmed. Keys before any section land in
// "unknown" (gConfigLastSectionKey's initial value).
export function parseCfg(text: string): CfgSections {
    const out: CfgSections = {}
    let section = 'unknown'
    for (let line of text.split(/\r?\n/)) {
        const semi = line.indexOf(';')
        if (semi !== -1) {
            line = line.slice(0, semi)
        }
        line = line.replace(/^\s+/, '')
        if (line.startsWith('[')) {
            const close = line.indexOf(']')
            if (close !== -1) {
                section = line.slice(1, close).trim()
                continue
            }
        }
        const eq = line.indexOf('=')
        if (eq === -1) {
            continue
        }
        const key = line.slice(0, eq).trim()
        if (key === '') {
            continue
        }
        ;(out[section] ??= {})[key] = line.slice(eq + 1).trim()
    }
    return out
}

const DIFFICULTY: { [v: number]: 75 | 100 | 125 } = { 0: 75, 1: 100, 2: 125 }
const TARGET_HIGHLIGHT: { [v: number]: 'off' | 'on' | 'targeting-only' } = { 0: 'off', 1: 'on', 2: 'targeting-only' }
const SOUND_VOLUME_MAX = 32767 // CE settings.h volumes are 0..0x7FFF

// CE settings.cc settingsFromConfig — the [preferences]/[sound] keys DH2 has a
// counterpart for. Unknown or out-of-range values are ignored (CE keeps defaults).
export function applyCfg(cfg: CfgSections): void {
    const prefs = cfg['preferences'] ?? {}
    const system = cfg['system'] ?? {}
    const sound = cfg['sound'] ?? {}
    const int = (v: string | undefined): number | null => {
        if (v === undefined) {
            return null
        }
        const n = parseInt(v, 10)
        return Number.isFinite(n) ? n : null
    }

    const gd = int(prefs['game_difficulty'])
    if (gd !== null && DIFFICULTY[gd]) {
        Config.combat.gameDifficultyModifier = DIFFICULTY[gd]
    }
    const cd = int(prefs['combat_difficulty'])
    if (cd !== null && DIFFICULTY[cd]) {
        Config.combat.difficultyModifier = DIFFICULTY[cd]
    }
    const vl = int(prefs['violence_level'])
    if (vl !== null && vl >= 0 && vl <= 3) {
        Config.combat.violenceLevel = vl as 0 | 1 | 2 | 3
    }
    const th = int(prefs['target_highlight'])
    if (th !== null && TARGET_HIGHLIGHT[th]) {
        Config.ui.targetHighlight = TARGET_HIGHLIGHT[th]
    }
    const ih = int(prefs['item_highlight'])
    if (ih !== null) {
        Config.ui.itemHighlight = ih !== 0
    }
    const cm = int(prefs['combat_messages'])
    if (cm !== null) {
        Config.ui.combatMessages = cm !== 0 ? 'verbose' : 'brief'
    }
    const lf = int(prefs['language_filter'])
    if (lf !== null) {
        Config.ui.languageFilter = lf !== 0
    }
    const run = int(prefs['running'])
    if (run !== null) {
        Config.engine.doAlwaysRun = run !== 0
    }
    const sub = int(prefs['subtitles'])
    if (sub !== null) {
        Config.ui.subtitles = sub !== 0
    }
    const cs = int(prefs['combat_speed'])
    if (cs !== null && cs >= 0 && cs <= 50) {
        Config.combat.combatSpeed = cs
    }
    const ps = int(prefs['player_speed'])
    if (ps !== null) {
        Config.engine.playerSpeedup = ps !== 0
    }
    const rbg = int(prefs['running_burning_guy'])
    if (rbg !== null) {
        Config.combat.runningBurningGuy = rbg !== 0
    }
    const ct = int(prefs['combat_taunts'])
    if (ct !== null) {
        Config.ui.combatTaunts = ct !== 0
    }
    const cl = int(prefs['combat_looks'])
    if (cl !== null) {
        Config.ui.combatLooks = cl !== 0
    }
    const flt = (key: string, lo: number, hi: number, set: (v: number) => void) => {
        if (prefs[key] === undefined) {
            return
        }
        const v = parseFloat(prefs[key])
        if (Number.isFinite(v) && v >= lo && v <= hi) {
            set(v)
        }
    }
    flt('brightness', 1.0, 1.18, (v) => {
        Config.ui.brightness = v
    })
    flt('mouse_sensitivity', 1.0, 2.5, (v) => {
        Config.ui.mouseSensitivity = v
    })
    if (prefs['text_base_delay'] !== undefined) {
        const tbd = parseFloat(prefs['text_base_delay'])
        if (Number.isFinite(tbd) && tbd >= 1 && tbd <= 6) {
            Config.ui.textBaseDelay = tbd
        }
    }
    // CE text_object.cc textObjectsInit: text_line_delay as it is (the options screen
    // derives it from the base delay when that changes)
    flt('text_line_delay', 0, 2, (v) => {
        Config.ui.textLineDelay = v
    })
    // [system] interrupt_walk (CE animation.cc _check_move; default 1)
    const iw = int(system['interrupt_walk'])
    if (iw !== null) {
        Config.engine.interruptWalk = iw !== 0
    }

    // [system] color_cycling / cycle_speed_factor (CE cycle.cc colorCycleInit)
    const cc = int(system['color_cycling'])
    if (cc !== null) {
        Config.ui.colorCycling = cc !== 0
    }
    const csf = int(system['cycle_speed_factor'])
    if (csf !== null && csf > 0) {
        Config.ui.cycleSpeedFactor = csf
    }

    // [dh2] — DarkHarold2-only options (not in CE; CE ignores unknown sections).
    //   day_night_cycle=1  smooth hour-of-day light curve (default)
    //   day_night_cycle=0  CE lighting: only map scripts' set_light_level
    // [keys] (DH2): key bindings, CE's fixed layout by default (src/keyBindings.ts)
    const badKeys = applyKeysSection(cfg['keys'])
    if (badKeys.length > 0) {
        dbg('load', `[fallout2.cfg] [keys] ignored: ${badKeys.join(', ')}`)
    }
    // [dh1] (DH1's fallout.cfg): rules=fo1|fo2 and rules_<system>= (src/rules/ruleSet.ts)
    if (cfg['dh1']) {
        const rules = applyDh1Rules(cfg['dh1'])
        dbg('load', `[fallout.cfg] [dh1] rules: ${JSON.stringify(rules)}`)
    }
    //   profile=ce  every switch below that has a CE setting takes it; a key set here still wins
    //               (ceProfile.ts CE_PROFILE; default: none)
    const dh2 = applyProfile(cfg['dh2'] ?? {})
    const dnc = int(dh2['day_night_cycle'])
    if (dnc !== null) {
        Config.engine.dayNightCycle = dnc !== 0
    }
    //   light_shading=ce      CE's 5-bit shading below full light (default)
    //   light_shading=smooth  a plain multiply (brighter in the dark)
    const ls = (dh2['light_shading'] ?? '').trim().toLowerCase()
    if (ls === 'ce' || ls === 'smooth') {
        Config.engine.lightShading = ls
    }
    //   light_dim=N   the dark drawn darker, linearly: night 40 % → 40−N %, full stays (default 5; 0 = CE)
    const dim = int(dh2['light_dim'])
    if (dim !== null && dim >= 0 && dim <= 50) {
        Config.engine.lightDim = dim
    }
    //   autosave_minutes=N   a save named AUTOSAVE every N minutes (default 5; 0 = off)
    const autoMin = int(dh2['autosave_minutes'])
    if (autoMin !== null && autoMin >= 0) {
        Config.engine.autosaveMinutes = autoMin
    }
    //   script_backend=lua  run the decompiled data/scripts/*.lua (tools/int2lua.py) (default)
    //   script_backend=vm   run the .int bytecode
    const sb = (dh2['script_backend'] ?? '').trim().toLowerCase()
    if (sb === 'lua' || sb === 'vm') {
        Config.scripting.backend = sb
    }
    //   record_actions=0  no action recorder (default 1: saves keep the actions since the load before)
    const ra = int(dh2['record_actions'])
    if (ra !== null) {
        Config.engine.recordActions = ra !== 0
    }
    //   script_fixes=0  the decompiled scripts keep the original bugs (default 1, SCRIPT_FIXES)
    const sf = int(dh2['script_fixes'])
    if (sf !== null) {
        Config.scripting.scriptFixes = sf !== 0
    }
    //   mods=a,b  mods in load order (folders under mods/: built asset mods, Lua mods; later ones win)
    // (empty: mods/mods_order.txt decides, loadModsOrder)
    if (dh2['mods'] !== undefined && dh2['mods'].trim() !== '') {
        Config.scripting.mods = parseModList(dh2['mods'])
    }
    //   pixel_font=0  UI text in the browser font instead of the Fallout pixel font (default 1)
    const pf = int(dh2['pixel_font'])
    if (pf !== null) {
        Config.ui.pixelFont = pf !== 0
    }
    //   elevator_use=0  no Use action on elevators: only walking in calls them (CE) (default 1)
    const eu = int(dh2['elevator_use'])
    if (eu !== null) {
        Config.ui.elevatorUse = eu !== 0
    }
    //   scroll_edge=<px>  how close to the screen edge the map scrolls (default 10; CE: the edge)
    const se = int(dh2['scroll_edge'])
    if (se !== null && se >= 0 && se <= 100) {
        Config.ui.scrollPadding = se
    }
    //   scroll_limit=0  the screen centre may scroll past the black map border (default 1)
    const sl = int(dh2['scroll_limit'])
    if (sl !== null) {
        Config.ui.scrollLimitToBorder = sl !== 0
    }
    //   scroll_bounds=ce   CE's scroll limits: the map's blocker ring and 480×400 px from the player (default)
    //   scroll_bounds=dh2  the older rectangle guessed from the blockers' / floor's bounding box
    const sbd = (dh2['scroll_bounds'] ?? '').trim().toLowerCase()
    if (sbd === 'ce' || sbd === 'dh2') {
        Config.ui.scrollBounds = sbd
    }
    //   scroll_player_limit=0  no 480×400 px limit around the player (default 1, CE); the
    //                          blocker ring and the black border still stop the view
    const spl = int(dh2['scroll_player_limit'])
    if (spl !== null) {
        Config.ui.scrollPlayerLimit = spl !== 0
    }
    //   scroll_return=0  a view behind a scroll-blocker wall from the player stays there (CE;
    //                    default 1: it may cross blockers toward the player, never away)
    const sr = int(dh2['scroll_return'])
    if (sr !== null) {
        Config.ui.scrollReturn = sr !== 0
    }
    //   walk_limit=0  critters may walk past the black map border (default 1: they stop at it)
    const wl = int(dh2['walk_limit'])
    if (wl !== null) {
        Config.ui.walkLimitToBorder = wl !== 0
    }
    //   debug_overlay=1  mouse-hex / tile / light / camera readouts (default 0)
    const dbo = int(dh2['debug_overlay'])
    if (dbo !== null) {
        Config.ui.showDebugOverlay = dbo !== 0
    }
    //   show_spatials=1  the spatial triggers' script names on the map (default 0)
    const ssp = int(dh2['show_spatials'])
    if (ssp !== null) {
        Config.ui.showSpatials = ssp !== 0
    }
    //   fps_overlay=0    hide the fps counter (default 1)
    const fpo = int(dh2['fps_overlay'])
    if (fpo !== null) {
        Config.ui.showFPS = fpo !== 0
    }
    //   drag_windows=0          no window can be dragged (default 1)
    //   drag_<window>=0|1       per window: inventory, character, characterCreator, options,
    //                           skilldex, pipboy, automap, loot, dialogue, dialogueReview,
    //                           elevator, calledShot, moveItems, saveLoad, perks, dialogBox, preferences
    const dw = int(dh2['drag_windows'])
    if (dw !== null) {
        Config.ui.dragWindows = dw !== 0
    }
    const dh2Lower: { [k: string]: string } = {}
    for (const k in dh2) {
        dh2Lower[k.toLowerCase()] = dh2[k]
    }
    for (const w of DRAG_WINDOWS) {
        const v = int(dh2Lower['drag_' + w.toLowerCase()]) // case-insensitive (drag_characterCreator)
        if (v !== null) {
            Config.ui.dragWindow[w] = v !== 0
        }
    }
    //   pipboy_available_at_game_start=1  Pip-Boy before the Vault Suit movie (sfall option)
    const pa = int(dh2['pipboy_available_at_game_start'])
    if (pa !== null) {
        Config.engine.pipboyAvailableAtStart = pa !== 0
    }
    //   walk_model=ce|dh2|smooth      walk/run movement (console setWalkModel, default ce)
    const wm = dh2['walk_model']?.toLowerCase()
    if (wm === 'ce' || wm === 'dh2' || wm === 'smooth') {
        Config.engine.walkModel = wm
    }
    //   object_sort=ce|ce-dh2|dh2     object draw order (default ce-dh2; see Config.engine.objectSort)
    const os = dh2['object_sort']?.toLowerCase()
    if (os === 'ce' || os === 'ce-dh2' || os === 'dh2') {
        Config.engine.objectSort = os
    }
    //   stand_offset=dh2|ce           standing critters at their post-fidget offset (default) or CE's map / fid stand
    const so = (dh2['stand_offset'] ?? '').trim().toLowerCase()
    if (so === 'dh2' || so === 'ce') {
        Config.engine.standOffset = so
    }
    //   anim_offset_model=ce|dh2      sprite offset across animations (console setAnimOffsetModel)
    const am = dh2['anim_offset_model']?.toLowerCase()
    if (am === 'ce' || am === 'dh2') {
        Config.engine.animOffsetModel = am
    }
    //   mouse_mode=dh2|ce             clicks: DH2's (default) or CE game_mouse.cc (Config.ui.mouseMode)
    const mm = dh2['mouse_mode']?.trim().toLowerCase()
    if (mm === 'ce' || mm === 'dh2') {
        Config.ui.mouseMode = mm
    }
    //   talk_mode=dh2|ce              Talk: walk up first (default) or CE talk at < 9 hexes in line of sight
    const tm = dh2['talk_mode']?.trim().toLowerCase()
    if (tm === 'ce' || tm === 'dh2') {
        Config.engine.talkMode = tm
    }
    //   barter_running_item=dh2|ce    a running item in a barter offer: its own refusal (default) or CE's 28
    const br = dh2['barter_running_item']?.trim().toLowerCase()
    if (br === 'ce' || br === 'dh2') {
        Config.engine.barterRunningItem = br
    }
    //   combat_start=dh2|ce           the first turn runs as the combat panel opens (default) or after it (CE)
    const cst = dh2['combat_start']?.trim().toLowerCase()
    if (cst === 'ce' || cst === 'dh2') {
        Config.engine.combatStart = cst
    }
    //   fullscreen_exit_button=1|0    the Exit Fullscreen button in fullscreen (default) or none (Esc)
    const feb = int(dh2['fullscreen_exit_button'])
    if (feb !== null) {
        Config.ui.fullscreenExitButton = feb !== 0
    }
    //   scroll_mode=dh2|ce            edge / arrow-key scrolling: smooth (default) or CE 32 × 24 px steps
    const sm = dh2['scroll_mode']?.trim().toLowerCase()
    if (sm === 'ce' || sm === 'dh2') {
        Config.ui.scrollMode = sm
    }
    //   mouse_wheel=zoom|ce           the wheel zooms (default) or scrolls the map as in CE
    const mw = dh2['mouse_wheel']?.trim().toLowerCase()
    if (mw === 'ce' || mw === 'zoom') {
        Config.ui.mouseWheel = mw
    }
    //   elevation_fade=1|0            a fade on elevation changes (default) or CE's instant switch
    const ef = int(dh2['elevation_fade'])
    if (ef !== null) {
        Config.ui.elevationFade = ef !== 0
    }
    //   party_placement=near|ce       companions arrive next to the player (default) or CE's placement
    const pp = (dh2['party_placement'] ?? '').trim().toLowerCase()
    if (pp === 'near' || pp === 'ce') {
        Config.ui.partyPlacement = pp
    }
    //   ladder_down=climb|ce          come down the ladder at the bottom (default) or CE's arrival standing
    const ld = (dh2['ladder_down'] ?? '').trim().toLowerCase()
    if (ld === 'climb' || ld === 'ce') {
        Config.ui.ladderDown = ld
    }
    //   save_text=center|ce           the save description typed centred (default) or left-aligned (CE)
    const saveText = (dh2['save_text'] ?? '').trim().toLowerCase()
    if (saveText === 'center' || saveText === 'ce') {
        Config.ui.saveText = saveText
    }
    //   outline_through_walls=1|0     DH2 outlines' colour fill seen through walls (default) or border only
    const otw = int(dh2['outline_through_walls'])
    if (otw !== null) {
        Config.ui.outlineThroughWalls = otw !== 0
    }
    //   combat_outline=dh2|ce         combat outlines: DH2's (blue neutrals) or CE's line-of-fire rule
    const co = dh2['combat_outline']?.trim().toLowerCase()
    if (co === 'ce' || co === 'dh2') {
        Config.ui.combatOutline = co
    }
    //   save_slots=dh2|ce             unlimited slots with DELETE (default) or CE's ten
    const ss = dh2['save_slots']?.trim().toLowerCase()
    if (ss === 'ce' || ss === 'dh2') {
        Config.ui.saveSlots = ss
    }
    //   menu_text=white|ce            main menu button labels: white (DH2) or CE's yellow
    const mt = dh2['menu_text']?.trim().toLowerCase()
    if (mt === 'white' || mt === 'ce') {
        Config.ui.menuText = mt
    }
    //   sight_through=ce|shoot|light  what obj_can_see_obj sees through (DH2; ce = blocking objects block)
    const st = dh2['sight_through']?.trim().toLowerCase()
    if (st === 'ce' || st === 'shoot' || st === 'light') {
        Config.engine.sightThrough = st
    }
    //   worldmap_entry=exit|ce        from the world map: at the world-map exit grid, or CE's map start
    const we = dh2['worldmap_entry']?.trim().toLowerCase()
    if (we === 'exit' || we === 'ce') {
        Config.ui.worldmapEntry = we
    }
    //   car_marker=1|0                a car left in an encounter map gets a world map circle (DH2)
    const carMarker = int(dh2['car_marker'])
    if (carMarker !== null) {
        Config.ui.carMarker = carMarker !== 0
    }
    //   inventory_drag_drop=1|0       an item dragged out of the inventory window is dropped (DH2)
    const dragDrop = int(dh2['inventory_drag_drop'])
    if (dragDrop !== null) {
        Config.ui.inventoryDragDrop = dragDrop !== 0
    }
    //   encounter_interval=<hours>    one encounter roll per N game hours of walking (0 = CE: per 1.5 s real time)
    const ei = int(dh2['encounter_interval'])
    if (ei !== null && ei >= 0) {
        Config.engine.encounterInterval = ei
    }
    //   worldmap_fps=<steps a second> world map travel speed independent of the frame rate (0 = CE: a step a frame)
    const wf = int(dh2['worldmap_fps'])
    if (wf !== null && wf >= 0) {
        Config.engine.worldmapFps = wf
    }
    //   encounter_rate=<percent>      random-encounter chance in percent of worldmap.txt's (100 = CE)
    const er = int(dh2['encounter_rate'])
    if (er !== null && er >= 0) {
        Config.engine.encounterRate = er
    }
    //   dev_console=1|0               the developer console commands without play.html#dev
    const dc = int(dh2['dev_console'])
    if (dc !== null) {
        Config.engine.devConsole = dc !== 0
    }
    //   egg_mode=dh2-egg|ce-egg|alpha|bbox   wall transparency around the player (Config.ui.eggMode)
    const em = dh2['egg_mode']?.trim().toLowerCase()
    if (em === 'dh2-egg' || em === 'ce-egg' || em === 'alpha' || em === 'bbox') {
        Config.ui.eggMode = em
    }
    //   damage_formula=vanilla|glovz|glovz_tweak|yaam (or sfall's DamageFormula numbers 0/1/2/5):
    //   the damage ruleset (src/combat/damage.ts, wiki/damage_formula.md)
    const df = dh2['damage_formula']?.trim().toLowerCase()
    const formula = (
        { vanilla: 0, '0': 0, glovz: 1, '1': 1, glovz_tweak: 2, '2': 2, yaam: 5, '5': 5 } as {
            [k: string]: 0 | 1 | 2 | 5
        }
    )[df ?? '']
    if (formula !== undefined) {
        Config.combat.damageCalculationType = formula
    }

    // CE settings.cc settingsFromConfig: [sound] sounds / music / speech (on unless 0)
    const onOff = (key: string, set: (on: boolean) => void) => {
        const v = int(sound[key])
        if (v !== null) {
            set(v !== 0)
        }
    }
    onOff('sounds', (on) => {
        Config.engine.soundsEnabled = on
    })
    onOff('music', (on) => {
        Config.engine.musicEnabled = on
    })
    onOff('speech', (on) => {
        Config.engine.speechEnabled = on
    })

    const eng = services.audioEngine
    if (eng) {
        const vol = (key: string, channel: 'master' | 'music' | 'sfx' | 'speech') => {
            const v = int(sound[key])
            if (v !== null && v >= 0 && v <= SOUND_VOLUME_MAX) {
                eng.setVolume(channel, Math.round((v / SOUND_VOLUME_MAX) * 100))
            }
        }
        vol('master_volume', 'master')
        vol('music_volume', 'music')
        vol('sndfx_volume', 'sfx')
        vol('speech_volume', 'speech')
    }
}

// CE game_config.cc gameConfigInit — read fallout2.cfg if present (a missing file is
// normal; CE then runs on its defaults).
export function loadFallout2Cfg(path = 'fallout2.cfg'): boolean {
    let text: string
    try {
        text = getFileText(path)
    } catch (_) {
        dbg('load', `${path} not found, using built-in defaults`)
        return false
    }
    applyCfg(parseCfg(text))
    dbg('load', `${path} applied`)
    return true
}

/** mods/mods_order.txt — the mods in load order, in sfall's mods_order.txt format
 *  (sfall LoadOrder.cpp GetExtraPatches): one entry per line, top to bottom, a later
 *  line taking priority; `;` or `#` starts a comment; blank lines skipped. Entries are
 *  folder names under mods/: Lua mods (mods/<name>/scripts/*.lua) and the asset folders
 *  the pipeline builds from an install's mods (mods/<name>/manifest.json, modAssets.ts);
 *  `.dat` entries name archives, not folders, and are skipped (wiki/upu_support.md). fallout2.cfg
 *  [dh2] mods= overrides the file when set. DH2 addition. Returns false if the file
 *  is missing. */
export function loadModsOrder(path = 'mods/mods_order.txt'): boolean {
    let text: string
    try {
        text = getFileText(path)
    } catch (_) {
        return false
    }
    const mods: string[] = []
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.replace(/[;#].*$/, '').trim()
        if (line === '' || /\.dat$/i.test(line)) {
            continue
        }
        const [name] = parseModList(line)
        if (name === undefined) {
            continue
        }
        // a name listed twice counts at its last line (sfall LoadOrder.cpp)
        if (mods.includes(name)) {
            mods.splice(mods.indexOf(name), 1)
        }
        mods.push(name)
    }
    Config.scripting.mods = mods
    dbg('load', `${path}: ${mods.length ? mods.join(', ') : 'no Lua mods'}`)
    return true
}

/** `a, b` -> ['a', 'b']: folder names only (no paths), empty entries dropped. */
export function parseModList(text: string): string[] {
    return text
        .split(',')
        .map((m) => m.trim())
        .filter((m) => /^[\w.-]+$/.test(m) && m !== '.' && m !== '..')
}
