// Endgame slideshow and death ending system.
//
// CE ref: src/endgame.cc
//   endgamePlaySlideshow          (0x43F788)
//   endgamePlayMovie              (0x43F810)
//   endgameEndingRenderStaticScene (0x440004)
//   endgameEndingRenderPanningScene (0x43FBDC)
//   endgameEndingVoiceOverInit    (0x4401A0)
//   endgameEndingRefreshSubtitles (0x4404EC)
//   endgameDeathEndingInit        (0x440984)
//   endgameSetupDeathEnding       (0x440BD0)
//   endgameDeathEndingValidate    (0x440CF4)
//   endgameDeathEndingGetFileName (0x440D8C)
//   endgameEndingHandleContinuePlaying (0x43F8C4)
//
// DH2 approach: DOM canvas overlay rendered on top of the game canvas.
// No palette pipeline — slides are pre-exported PNGs in art/intrface/.
// See wiki/endgame.md for system overview and known gaps.
//
// Split per wiki/ts-split-refactor.md §19:
//   endgame/deathEndings.ts — selection + filename helpers
//   endgame/slideRender.ts  — slide rendering primitives + overlay

import { returnToMainMenu } from './mainMenuReturn.js'
import { showConfirm } from './uiDialog.js'
import * as Scripting from './scripting.js'
import { services } from './state/services.js'
import { getFileJSON, getMessage, getRandomInt } from './util.js'
import { dbg, dbgWarn } from './logger.js'
import {
    createOverlay,
    removeOverlay,
    showDeathScreen,
    showStaticSlide,
    showPanningSlide,
    showCredits,
} from './endgame/slideRender.js'
import { getDeathEndingFileName, setupDeathEnding, DEATH_REASON_DEATH } from './endgame/deathEndings.js'
import { isDh1 } from './gameProfile.js'
import { F1_DEATH_NARRATORS, F1_ENDGAME_PAN_ART, F1_GVAR_CALM_REBELS_2, f1EndgameSlides } from './fo1/endgame.js'
import { F1_MOVIE_WALKM, F1_MOVIE_WALKW, gameMoviePlay } from './gameMovie.js'
import { world } from './state/world.js'

export {
    EndgameDeathEnding,
    DEATH_REASON_DEATH,
    DEATH_REASON_TIMEOUT,
    setupDeathEnding,
    getDeathEndingFileName,
} from './endgame/deathEndings.js'

// CE: endgame.h EndgameEnding struct
export interface EndgameEnding {
    gvar: number
    value: number
    artNum: number
    imagePath: string | null // pre-baked by tools/convertEndgame.py
    voiceOverBaseName: string
    direction: number // 1 = left→right, -1 = right→left
}

// CE art_num 327 = the wide panning background (endgame.cc:221, 316)
const PANNING_ART_NUM = 327

// ---------- continue dialog ----------

// CE: endgame.cc:endgameEndingHandleContinuePlaying (0x43F8C4)
// misc.msg #30 = "Continue playing?"
// Returns true if the player wants to continue, false if they want to quit.
async function showContinueDialog(): Promise<boolean> {
    // showDialogBox(misc.msg 30, DIALOG_BOX_YES_NO); NO → _game_user_wants_to_quit = 2
    return showConfirm(getMessage('misc', 30) ?? 'Continue playing?')
}

// ---------- public API ----------

// CE: endgame.cc:endgamePlaySlideshow (0x43F788) — the entries of lut/endgame.json, in order,
// whose gvar == value (also read by tools/endcheck.mjs). null: no table. DH1: the slides of
// fallout1-ce endgame.cc endgame_slideshow (src/fo1/endgame.ts), the art named by intrface.lst.
export function slideshowEntries(): EndgameEnding[] | null {
    if (isDh1()) {
        let lst: string[]
        try {
            lst = getFileJSON('lut/lst/art_intrface.json') as string[]
        } catch {
            return null
        }
        return f1EndgameSlides((n) => Scripting.getGlobalVar(n)).map((s) => ({
            gvar: -1,
            value: 0,
            artNum: s.art === F1_ENDGAME_PAN_ART ? PANNING_ART_NUM : s.art,
            imagePath: lst[s.art] ? 'art/intrface/' + lst[s.art].toLowerCase() + '.png' : null,
            voiceOverBaseName: s.voice,
            direction: s.direction,
        }))
    }
    let endings: EndgameEnding[]
    try {
        endings = getFileJSON('lut/endgame.json') as EndgameEnding[]
    } catch (_e) {
        return null
    }
    return endings.filter((entry) => Scripting.getGlobalVar(entry.gvar) === entry.value)
}

// CE: endgame.cc:endgamePlaySlideshow (0x43F788)
// Plays slideshowEntries().
// Called by the endgame_slideshow opcode (0x8146 → scriptsRequestEndgame).
export async function playSlideshow(): Promise<void> {
    const endings = slideshowEntries()
    if (!endings) {
        dbgWarn('endgame', 'lut/endgame.json not found — skipping slideshow')
        if (isDh1()) {
            Scripting.setGlobalVar(F1_GVAR_CALM_REBELS_2, 0) // fallout1-ce: also when endgame_init fails
            return
        }
        await playMovie()
        return
    }

    services.audioEngine.stopMusic()

    const overlay = createOverlay()

    for (const entry of endings) {
        if (entry.artNum === PANNING_ART_NUM) {
            await showPanningSlide(entry.imagePath, entry.voiceOverBaseName, entry.direction, overlay)
        } else {
            await showStaticSlide(entry.imagePath, entry.voiceOverBaseName, overlay)
        }
    }

    removeOverlay()

    if (isDh1()) {
        // fallout1-ce endgame.cc endgame_slideshow ends with GVAR_CALM_REBELS_2 = 0 (v13cave.int waits
        // for it before the Overseer's scene); scripts.cc runs the slides only — obj_dude.int calls
        // endgame_movie later
        Scripting.setGlobalVar(F1_GVAR_CALM_REBELS_2, 0)
        return
    }

    // CE scripts.cc scriptsHandleRequests (SCRIPT_REQUEST_ENDGAME): endgamePlaySlideshow,
    // then endgamePlayMovie — akiss, the credits and the continue dialog
    await playMovie()
}

// fallout1-ce endgame.cc endgame_movie: the "maybe" music, after 3 s WALKM / WALKW by the dude's
// gender, the credits, and game_user_wants_to_quit = 2 — back to the main menu, no question.
async function playF1Movie(): Promise<void> {
    services.audioEngine.stopMusic()
    services.audioEngine.playMusic('maybe')
    await new Promise((r) => setTimeout(r, 3000))
    await gameMoviePlay(world.player?.gender === 'female' ? F1_MOVIE_WALKW : F1_MOVIE_WALKM, 0)
    const overlay = createOverlay()
    await showCredits(overlay)
    removeOverlay()
    services.audioEngine.stopMusic()
    dbg('endgame', 'Fallout 1 ending over — back to the main menu')
    returnToMainMenu()
}

// CE: endgame.cc:234-258 endgamePlayMovie (0x43F810)
// 1. Load akiss music  2. Wait 3s  3. creditsOpen("credits.txt")  4. Continue dialog
export async function playMovie(): Promise<void> {
    if (isDh1()) {
        return playF1Movie()
    }
    // CE: soundLoad/speechPlay("akiss.acm") before 3-second delay
    const music = services.audioEngine.playSound('music/akiss')

    await new Promise((r) => setTimeout(r, 3000))

    const overlay = createOverlay()
    await showCredits(overlay)
    removeOverlay()

    if (music) {
        music.pause()
        music.src = ''
    }

    const wantsContinue = await showContinueDialog()
    if (!wantsContinue) {
        dbg('endgame', 'player chose to quit — back to the main menu')
        returnToMainMenu()
    }
}

// Play the selected death ending narrator over a black screen.
// CE equivalent: critter.cc calls endgameSetupDeathEnding then the game
// enters the death screen where endgameDeathEndingGetFileName is used to
// play the narrator voice-over. DH2 collapses this into a single call.
let deathSceneShown = false

// CE main.cc mainLoop: the dude dead (or knocked out outside combat) →
// endgameSetupDeathEnding(REASON_DEATH), showDeath, and back to the main menu.
export function dudeDeathScene(): void {
    if (deathSceneShown) {
        return
    }
    deathSceneShown = true
    if (isDh1()) {
        // fallout1-ce main.cc main_death_scene: DEATH.FRM, one of nar_3 … nar_6, no text
        const narrator = F1_DEATH_NARRATORS[getRandomInt(1, F1_DEATH_NARRATORS.length) - 1]
        const overlay = createOverlay()
        showDeathScreen(narrator, overlay, false)
            .catch((e: unknown) => dbgWarn('endgame', 'death scene error: ' + String(e)))
            .then(() => {
                removeOverlay()
                returnToMainMenu()
            })
        return
    }
    setupDeathEnding(DEATH_REASON_DEATH)
    playDeathEnding()
        .catch((e: unknown) => dbgWarn('endgame', 'death scene error: ' + String(e)))
        .then(() => returnToMainMenu())
}

export async function playDeathEnding(): Promise<void> {
    const selected = getDeathEndingFileName()
    const baseName = selected.startsWith('narrator/') ? selected.slice('narrator/'.length) : selected
    const overlay = createOverlay()
    // CE ref: main.cc:390 showDeath — DEATH.FRM (interface art #309) with the text block
    await showDeathScreen(baseName, overlay)
    removeOverlay()
}
