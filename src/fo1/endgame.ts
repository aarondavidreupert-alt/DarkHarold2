// DH1: Fallout 1's ending — the slides' decision tree and the death scene's narrators. Fallout 1 has
// no endgame.txt / enddeath.txt: both are compiled into the exe (fallout1-ce endgame.cc
// endgame_slideshow, main.cc main_death_scene). Node-safe (no imports): test/fo1Endgame.test.mjs.
// The slides are drawn by src/endgame.ts.

// game_vars.h (the order of vault13.gam's GAME_GLOBAL_VARS)
export const F1_GVAR_FOLLOWERS_INVADED = 7
export const F1_GVAR_SHADY_SANDS_INVADED = 12
export const F1_GVAR_NECROPOLIS_INVADED = 13
export const F1_GVAR_HUB_INVADED = 14
export const F1_GVAR_JUNKTOWN_INVADED = 15
export const F1_GVAR_TANDI_STATUS = 26
export const F1_GVAR_NECROP_WATER_CHIP_TAKEN = 30
export const F1_GVAR_NECROP_WATER_PUMP_FIXED = 31
export const F1_GVAR_KILLIAN_DEAD = 37
export const F1_GVAR_GIZMO_DEAD = 38
export const F1_GVAR_VATS_STATUS = 51
export const F1_GVAR_RAIDERS = 69
export const F1_GVAR_CAPTURE_GIZMO = 104
export const F1_GVAR_BECOME_AN_INITIATE = 108
export const F1_GVAR_GARL_DEAD = 114
export const F1_GVAR_TOTAL_RAIDERS = 115
export const F1_GVAR_TRAIN_FOLLOWERS = 132
export const F1_GVAR_ENEMY_BROTHERHOOD = 250
export const F1_GVAR_CALM_REBELS_2 = 299
export const F1_GVAR_ARADESH_STATUS = 604
export const F1_GVAR_KIND_TO_HAROLD = 606

/** endgame_pan_desert's picture: the wide desert (interface FRM 327, DP.FRM). */
export const F1_ENDGAME_PAN_ART = 327

export interface F1EndgameSlide {
    /** interface FRM number; F1_ENDGAME_PAN_ART is the panning desert */
    art: number
    /** narrator\<voice> (speech) and text\<language>\cuts\<voice>.txt (subtitles) */
    voice: string
    /** the pan's direction: 1 = left → right, -1 = right → left (1 for a still picture) */
    direction: number
}

/** fallout1-ce endgame.cc endgame_slideshow: the slides in order, read from the global variables. */
export function f1EndgameSlides(gvar: (n: number) => number): F1EndgameSlide[] {
    const slides: F1EndgameSlide[] = []
    const pan = (direction: number, voice: string) => slides.push({ art: F1_ENDGAME_PAN_ART, voice, direction })
    const image = (art: number, voice: string) => slides.push({ art, voice, direction: 1 })

    pan(1, gvar(F1_GVAR_VATS_STATUS) ? 'nar_11' : 'nar_10')

    if (gvar(F1_GVAR_NECROPOLIS_INVADED)) {
        image(311, 'nar_15')
    } else if (gvar(F1_GVAR_NECROP_WATER_CHIP_TAKEN)) {
        if (gvar(F1_GVAR_NECROP_WATER_PUMP_FIXED) === 2) {
            image(312, 'nar_13')
        } else {
            image(311, 'nar_12')
        }
    }

    if (gvar(F1_GVAR_FOLLOWERS_INVADED)) {
        image(314, 'nar_18')
    } else if (gvar(F1_GVAR_TRAIN_FOLLOWERS)) {
        image(313, 'nar_16')
    }

    if (gvar(F1_GVAR_SHADY_SANDS_INVADED)) {
        image(324, 'nar_23')
    } else {
        const tandi = gvar(F1_GVAR_TANDI_STATUS)
        const tandiAway = tandi !== 2 && tandi !== 0
        if (gvar(F1_GVAR_ARADESH_STATUS)) {
            if (tandiAway) {
                image(324, 'nar_22')
            } else {
                image(323, 'nar_21')
            }
        } else if (tandiAway) {
            image(323, 'nar_20')
        } else {
            image(323, 'nar_19')
        }
    }

    if (gvar(F1_GVAR_JUNKTOWN_INVADED)) {
        image(317, 'nar_27')
    } else if (gvar(F1_GVAR_CAPTURE_GIZMO) !== 2 || gvar(F1_GVAR_KILLIAN_DEAD)) {
        if (!gvar(F1_GVAR_GIZMO_DEAD)) {
            image(316, 'nar_25')
        }
    } else {
        image(315, 'nar_24')
    }

    if (gvar(F1_GVAR_BECOME_AN_INITIATE) === 2 && gvar(F1_GVAR_ENEMY_BROTHERHOOD)) {
        image(319, 'nar_29')
    } else {
        image(318, 'nar_28')
    }

    if (gvar(F1_GVAR_HUB_INVADED)) {
        image(326, 'nar_34')
    } else if (gvar(F1_GVAR_KIND_TO_HAROLD) === 1) {
        image(325, 'nar_32')
    }

    if (gvar(F1_GVAR_RAIDERS) < 2) {
        image(320, 'nar_37')
    } else {
        const total = gvar(F1_GVAR_TOTAL_RAIDERS)
        // (GARL_DEAD && total < 8) || total < 4, as the exe groups it
        if ((gvar(F1_GVAR_GARL_DEAD) && total < 8) || total < 4) {
            image(320, 'nar_35')
        } else {
            image(320, 'nar_36')
        }
    }

    pan(-1, 'nar_40')
    return slides
}

/** fallout1-ce main.cc main_death_scene deathFileNameList: one at random (roll_random(1, 4) − 1). No
 *  text on the death screen and no death endings (F2's enddeath.txt). */
export const F1_DEATH_NARRATORS = ['nar_3', 'nar_4', 'nar_5', 'nar_6']
