/*
Copyright 2014 darkf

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

// Preferences persistence — FO2-CE ref: preferences.cc preferencesSave/Load.
// Split out of uiOptions.ts. See wiki/ts-split-refactor.md →
// "Per-file split proposals" §24.

import { Config } from '../config.js'
import { services } from '../state/services.js'
import { gameStorageName } from '../gameProfile.js'

export interface SavedPreferences {
    gameDifficultyModifier?: 75 | 100 | 125
    difficultyModifier?: 75 | 100 | 125
    combatSpeed?: number
    violenceLevel?: 0 | 1 | 2 | 3
    targetHighlight?: 'off' | 'on' | 'targeting-only' | boolean // boolean kept for legacy saves
    combatMessages?: 'brief' | 'verbose'
    doAlwaysRun?: boolean
    subtitles?: boolean
    languageFilter?: boolean
    textBaseDelay?: number
    playerSpeedup?: boolean
    itemHighlight?: boolean
    masterVolume?: number
    musicVolume?: number
    sfxVolume?: number
    speechVolume?: number
    combatTaunts?: boolean
    combatLooks?: boolean
    brightness?: number
    mouseSensitivity?: number
}

// DH1 has its own (gameProfile.ts gameStorageName)
export const PREFS_KEY = gameStorageName('dh2_preferences')

/** Read persisted preferences from localStorage and apply them to Config + audioEngine. */
export function loadPreferences(): void {
    let raw: string | null = null
    try {
        raw = localStorage.getItem(PREFS_KEY)
    } catch {
        return
    }
    if (!raw) {
        return
    }
    let prefs: SavedPreferences
    try {
        prefs = JSON.parse(raw) as SavedPreferences
    } catch {
        return
    }
    applyPreferences(prefs)
}

/** Apply a preference set to Config + audioEngine (CE preferences.cc preferencesLoad →
 *  _JustUpdate_: also used when a save game brings its own preferences). */
export function applyPreferences(prefs: SavedPreferences): void {
    if (prefs.gameDifficultyModifier !== undefined) {
        Config.combat.gameDifficultyModifier = prefs.gameDifficultyModifier
    }
    if (prefs.difficultyModifier !== undefined) {
        Config.combat.difficultyModifier = prefs.difficultyModifier
    }
    if (prefs.combatSpeed !== undefined) {
        Config.combat.combatSpeed = prefs.combatSpeed
    }
    if (prefs.violenceLevel !== undefined) {
        Config.combat.violenceLevel = prefs.violenceLevel
    }
    if (prefs.targetHighlight !== undefined) {
        // Migrate legacy boolean → 3-state string. CE: game_config.h:111 TargetHighlight.
        const v = prefs.targetHighlight
        Config.ui.targetHighlight = v === true ? 'on' : v === false ? 'off' : v
    }
    if (prefs.combatMessages !== undefined) {
        Config.ui.combatMessages = prefs.combatMessages
    }
    if (prefs.doAlwaysRun !== undefined) {
        Config.engine.doAlwaysRun = prefs.doAlwaysRun
    }
    if (prefs.subtitles !== undefined) {
        Config.ui.subtitles = prefs.subtitles
    }
    if (prefs.languageFilter !== undefined) {
        Config.ui.languageFilter = prefs.languageFilter
    }
    if (prefs.textBaseDelay !== undefined) {
        Config.ui.textBaseDelay = prefs.textBaseDelay
        Config.ui.textLineDelay = undefined
    }
    if (prefs.playerSpeedup !== undefined) {
        Config.engine.playerSpeedup = prefs.playerSpeedup
    }
    if (prefs.itemHighlight !== undefined) {
        Config.ui.itemHighlight = prefs.itemHighlight
    }
    if (prefs.combatTaunts !== undefined) {
        Config.ui.combatTaunts = prefs.combatTaunts
    }
    if (prefs.combatLooks !== undefined) {
        Config.ui.combatLooks = prefs.combatLooks
    }
    if (prefs.brightness !== undefined) {
        Config.ui.brightness = prefs.brightness
    }
    if (prefs.mouseSensitivity !== undefined) {
        Config.ui.mouseSensitivity = prefs.mouseSensitivity
    }
    applyBrightness()

    // Audio volumes — applied after audioEngine may be set
    if (services.audioEngine) {
        if (prefs.masterVolume !== undefined) {
            services.audioEngine.setVolume('master', prefs.masterVolume)
        }
        if (prefs.musicVolume !== undefined) {
            services.audioEngine.setVolume('music', prefs.musicVolume)
        }
        if (prefs.sfxVolume !== undefined) {
            services.audioEngine.setVolume('sfx', prefs.sfxVolume)
        }
        if (prefs.speechVolume !== undefined) {
            services.audioEngine.setVolume('speech', prefs.speechVolume)
        }
    }
}

/** Returns the raw 0–100 volume value for the given channel. */
export function getVolumeValue(channel: 'master' | 'music' | 'sfx' | 'speech'): number {
    const eng = services.audioEngine
    if (!eng || !('masterVolume' in eng)) {
        return 100
    }
    const he = eng as unknown as { masterVolume: number; musicVolume: number; sfxVolume: number; speechVolume: number }
    if (channel === 'master') {
        return Math.round(he.masterVolume * 100)
    }
    if (channel === 'music') {
        return Math.round(he.musicVolume * 100)
    }
    if (channel === 'speech') {
        return Math.round((he.speechVolume ?? 1) * 100)
    }
    return Math.round(he.sfxVolume * 100)
}

export function savePreferences(): void {
    try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(currentPreferences()))
    } catch {
        /* storage blocked */
    }
}

/** The preferences as they are now (CE preferences.cc preferencesSave writes these into
 *  every save game, handler 17 of loadsave.cc). */
export function currentPreferences(): SavedPreferences {
    const eng = services.audioEngine
    const hasVol = eng && 'masterVolume' in eng
    const he = hasVol ? (eng as unknown as { masterVolume: number; musicVolume: number; sfxVolume: number }) : null

    const heSpeech = hasVol ? (eng as unknown as { speechVolume: number }) : null
    const prefs: SavedPreferences = {
        gameDifficultyModifier: Config.combat.gameDifficultyModifier,
        difficultyModifier: Config.combat.difficultyModifier,
        combatSpeed: Config.combat.combatSpeed,
        violenceLevel: Config.combat.violenceLevel,
        targetHighlight: Config.ui.targetHighlight,
        combatMessages: Config.ui.combatMessages,
        doAlwaysRun: Config.engine.doAlwaysRun,
        subtitles: Config.ui.subtitles,
        languageFilter: Config.ui.languageFilter,
        textBaseDelay: Config.ui.textBaseDelay,
        playerSpeedup: Config.engine.playerSpeedup,
        itemHighlight: Config.ui.itemHighlight,
        combatTaunts: Config.ui.combatTaunts,
        combatLooks: Config.ui.combatLooks,
        brightness: Config.ui.brightness,
        mouseSensitivity: Config.ui.mouseSensitivity,
        masterVolume: he ? Math.round(he.masterVolume * 100) : 100,
        musicVolume: he ? Math.round(he.musicVolume * 100) : 100,
        sfxVolume: he ? Math.round(he.sfxVolume * 100) : 100,
        speechVolume: heSpeech ? Math.round(heSpeech.speechVolume * 100) : 100,
    }
    return prefs
}

// CE ref: color.cc colorSetBrightness — gamma table over the 6-bit palette:
// out[i] = clamp(i ^ brightness, 0, 63). Applied to the game canvas as an SVG
// component-transfer filter with that table (identity at 1.0).
export function applyBrightness(): void {
    if (typeof document === 'undefined') {
        return
    }
    const canvas = document.getElementById('cnv') as HTMLElement | null
    if (!canvas) {
        return
    }
    const b = Config.ui.brightness
    if (!(b > 1.0)) {
        canvas.style.filter = ''
        return
    }
    const table: string[] = []
    for (let i = 0; i < 64; i++) {
        table.push((Math.min(63, Math.max(0, Math.pow(i, b))) / 63).toFixed(4))
    }
    const values = table.join(' ')
    let svg = document.getElementById('dh2GammaSvg') as unknown as SVGSVGElement | null
    if (!svg) {
        svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
        svg.id = 'dh2GammaSvg'
        svg.setAttribute('width', '0')
        svg.setAttribute('height', '0')
        svg.style.position = 'absolute'
        svg.innerHTML =
            '<filter id="dh2Gamma" color-interpolation-filters="sRGB"><feComponentTransfer>' +
            '<feFuncR type="table"/><feFuncG type="table"/><feFuncB type="table"/></feComponentTransfer></filter>'
        document.body.appendChild(svg)
    }
    for (const f of Array.from(svg.querySelectorAll('feFuncR, feFuncG, feFuncB'))) {
        f.setAttribute('tableValues', values)
    }
    canvas.style.filter = 'url(#dh2Gamma)'
}
