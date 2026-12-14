// DH1's Fallout 1 ending (src/fo1/endgame.ts) and the scene wait before METARULE_SIGNAL_END_GAME
// (src/sceneWait.ts). Expected values come from fallout1-ce (the vendored raw/fallout1-ce):
// src/game/endgame.cc endgame_slideshow, src/game/game_vars.h, src/game/main.cc main_death_scene.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as E from '../js/fo1/endgame.js'
import { scenesIdle, trackScene } from '../js/sceneWait.js'

const slides = (vars) => E.f1EndgameSlides((n) => vars[n] ?? 0).map((s) => `${s.art}:${s.voice}:${s.direction}`)

test('game_vars.h: the GVAR numbers endgame_slideshow reads', () => {
    // the enum's order, counted from the vendored header
    const src = readFileSync(new URL('../raw/fallout1-ce/src/game/game_vars.h', import.meta.url), 'utf8')
    const body = src.slice(src.indexOf('typedef enum GameGlobalVar {'))
    const names = [...body.slice(0, body.indexOf('}')).matchAll(/^\s*(GVAR_\w+),/gm)].map((m) => m[1])
    for (const [key, value] of Object.entries(E)) {
        if (key.startsWith('F1_GVAR_')) {
            assert.equal(names.indexOf('GVAR_' + key.slice(8)), value, key)
        }
    }
})

test('endgame_slideshow: nothing done (every GVAR 0)', () => {
    assert.deepEqual(slides({}), [
        '327:nar_10:1', // endgame_pan_desert(1, "nar_10"): VATS_STATUS 0
        // Necropolis, Followers: none
        '323:nar_19:1', // Shady Sands: Aradesh 0, Tandi 0
        '316:nar_25:1', // Junktown: CAPTURE_GIZMO != 2, Gizmo alive
        '318:nar_28:1', // Brotherhood
        // Hub: none
        '320:nar_37:1', // RAIDERS < 2
        '327:nar_40:-1', // endgame_pan_desert(-1, "nar_40")
    ])
})

test('endgame_slideshow: the good branches', () => {
    assert.deepEqual(
        slides({
            [E.F1_GVAR_VATS_STATUS]: 1,
            [E.F1_GVAR_NECROP_WATER_CHIP_TAKEN]: 1,
            [E.F1_GVAR_NECROP_WATER_PUMP_FIXED]: 2,
            [E.F1_GVAR_TRAIN_FOLLOWERS]: 1,
            [E.F1_GVAR_ARADESH_STATUS]: 1,
            [E.F1_GVAR_TANDI_STATUS]: 1,
            [E.F1_GVAR_CAPTURE_GIZMO]: 2,
            [E.F1_GVAR_BECOME_AN_INITIATE]: 2,
            [E.F1_GVAR_ENEMY_BROTHERHOOD]: 1,
            [E.F1_GVAR_KIND_TO_HAROLD]: 1,
            [E.F1_GVAR_RAIDERS]: 2,
            [E.F1_GVAR_TOTAL_RAIDERS]: 5,
            [E.F1_GVAR_GARL_DEAD]: 1,
        }),
        [
            '327:nar_11:1',
            '312:nar_13:1', // chip taken, pump fixed (2)
            '313:nar_16:1', // TRAIN_FOLLOWERS
            '324:nar_22:1', // Aradesh, Tandi neither 0 nor 2
            '315:nar_24:1', // CAPTURE_GIZMO 2, Killian alive
            '319:nar_29:1', // initiate (2) and ENEMY_BROTHERHOOD
            '325:nar_32:1', // KIND_TO_HAROLD 1
            '320:nar_35:1', // Garl dead, 5 < 8
            '327:nar_40:-1',
        ],
    )
})

test('endgame_slideshow: the invasions', () => {
    assert.deepEqual(
        slides({
            [E.F1_GVAR_NECROPOLIS_INVADED]: 1,
            [E.F1_GVAR_FOLLOWERS_INVADED]: 1,
            [E.F1_GVAR_SHADY_SANDS_INVADED]: 1,
            [E.F1_GVAR_JUNKTOWN_INVADED]: 1,
            [E.F1_GVAR_HUB_INVADED]: 1,
            [E.F1_GVAR_KIND_TO_HAROLD]: 1, // after HUB_INVADED: no Harold slide
            [E.F1_GVAR_RAIDERS]: 2,
            [E.F1_GVAR_TOTAL_RAIDERS]: 6, // Garl alive, 6 >= 4
        }),
        [
            '327:nar_10:1',
            '311:nar_15:1',
            '314:nar_18:1',
            '324:nar_23:1',
            '317:nar_27:1',
            '318:nar_28:1',
            '326:nar_34:1',
            '320:nar_36:1',
            '327:nar_40:-1',
        ],
    )
})

test('endgame_slideshow: the other Necropolis, Shady Sands and Junktown branches', () => {
    const middle = (vars) => slides(vars).slice(1, -3)
    // chip taken, pump not fixed: 311 nar_12; Aradesh dead (0) and Tandi away (1): 323 nar_20;
    // Gizmo dead and CAPTURE_GIZMO != 2: no Junktown slide
    assert.deepEqual(
        middle({
            [E.F1_GVAR_NECROP_WATER_CHIP_TAKEN]: 1,
            [E.F1_GVAR_NECROP_WATER_PUMP_FIXED]: 1,
            [E.F1_GVAR_TANDI_STATUS]: 1,
            [E.F1_GVAR_GIZMO_DEAD]: 1,
        }),
        ['311:nar_12:1', '323:nar_20:1'],
    )
    // Aradesh alive, Tandi 2 (home): 323 nar_21; CAPTURE_GIZMO 2 but Killian dead: 316 nar_25
    assert.deepEqual(
        middle({
            [E.F1_GVAR_ARADESH_STATUS]: 1,
            [E.F1_GVAR_TANDI_STATUS]: 2,
            [E.F1_GVAR_CAPTURE_GIZMO]: 2,
            [E.F1_GVAR_KILLIAN_DEAD]: 1,
        }),
        ['323:nar_21:1', '316:nar_25:1'],
    )
    // the raiders: (GARL_DEAD && total < 8) || total < 4
    const raiders = (garl, total) =>
        slides({ [E.F1_GVAR_RAIDERS]: 2, [E.F1_GVAR_GARL_DEAD]: garl, [E.F1_GVAR_TOTAL_RAIDERS]: total }).at(-2)
    assert.equal(raiders(0, 3), '320:nar_35:1')
    assert.equal(raiders(0, 4), '320:nar_36:1')
    assert.equal(raiders(1, 7), '320:nar_35:1')
    assert.equal(raiders(1, 8), '320:nar_36:1')
})

test('main_death_scene: deathFileNameList', () => {
    assert.deepEqual(E.F1_DEATH_NARRATORS, ['nar_3', 'nar_4', 'nar_5', 'nar_6'])
})

test('sceneWait: scenesIdle waits for every tracked scene, also one started on the way', async () => {
    const order = []
    let release
    const first = trackScene(new Promise((r) => (release = r))).then(() => {
        order.push('first')
        // a scene started while the first ends (play_gmovie twice: DIPEDV, OVRRUN)
        trackScene(Promise.resolve().then(() => order.push('second')))
    })
    const idle = scenesIdle().then(() => order.push('idle'))
    await Promise.resolve()
    assert.deepEqual(order, [])
    release()
    await first
    await idle
    assert.deepEqual(order, ['first', 'second', 'idle'])
    await scenesIdle() // none left: resolves at once
})
