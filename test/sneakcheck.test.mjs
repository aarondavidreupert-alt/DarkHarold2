// tools/sneakcheck.mjs (the sneak checker's CE reference) against fallout2-ce critter.cc
// sneakEventProcess / dudeEnableState / dudeDisableState / _critter_sneak_clear, skill.cc skillRoll,
// animation.cc _dude_run / animationRegisterRunToTile and combat.cc attackCompute (Silent Death,
// actions.cc _is_hit_from_front). Expected values worked out from that source by hand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceSneak, sneakDelay } from '../tools/sneakcheck.mjs'

const base = {
    action: 'toggle',
    sneaking: false,
    sneak: 100,
    roll: 'S',
    silentRunning: false,
    silentDeath: false,
    helper: 0,
    rot: 0,
    defRot: 0,
    hitMe: false,
}
const page = { userSneak: undefined, helperSneak: undefined, helperBest: undefined }

test('sneakEventProcess: a failure retries sooner the higher the skill, a success in 600', () => {
    // strictly above each threshold
    assert.deepEqual(
        [251, 250, 201, 200, 171, 170, 136, 135, 101, 100, 81, 80].map((s) => sneakDelay(s, false)),
        [100, 120, 120, 150, 150, 200, 200, 300, 300, 400, 400, 600],
    )
    assert.equal(sneakDelay(300, true), 600)
})

test('Sneak on: rolled at once (dudeEnableState), the event queued; off: the event removed', () => {
    const on = ceSneak({ ...base, roll: 'F', sneak: 136 }, page)
    assert.deepEqual(on, {
        sneaking: true,
        working: false,
        rolls: [{ chance: 136, player: true }],
        events: [200],
    })
    const off = ceSneak({ ...base, sneaking: true }, page)
    assert.deepEqual([off.sneaking, off.events, off.rolls], [false, [], []])
})

test('the event fires: a new roll, the next event; a critical success works too', () => {
    const e = ceSneak({ ...base, action: 'event', sneaking: true, roll: 'C', sneak: 40 }, page)
    assert.deepEqual([e.working, e.events, e.rolls], [true, [600], [{ chance: 40, player: true }]])
})

test('leaving the map ends Sneak (_critter_sneak_clear)', () => {
    const e = ceSneak({ ...base, action: 'leave', sneaking: true }, page)
    assert.deepEqual([e.sneaking, e.events], [false, []])
})

test('run: ends Sneak unless Silent Running; a running walk walks while sneaking', () => {
    assert.equal(ceSneak({ ...base, action: 'run', sneaking: true }, page).sneaking, false)
    assert.equal(ceSneak({ ...base, action: 'run', sneaking: true, silentRunning: true }, page).sneaking, true)
    assert.equal(ceSneak({ ...base, action: 'walk', sneaking: true }, page).ran, false)
    assert.equal(ceSneak({ ...base, action: 'walk', sneaking: true, silentRunning: true }, page).ran, true)
    // Sneak stays on through the walk
    assert.equal(ceSneak({ ...base, action: 'walk', sneaking: true }, page).sneaking, true)
})

test('Silent Death: from behind (rotation difference 0, 1 or 5), sneaking, not the one who hit it', () => {
    const sd = { ...base, action: 'silentDeath', sneaking: true, silentDeath: true }
    assert.deepEqual(
        [0, 1, 2, 3, 4, 5].map((d) => ceSneak({ ...sd, defRot: d }, page).applies),
        [true, true, false, false, false, true],
    )
    assert.equal(ceSneak({ ...sd, hitMe: true }, page).applies, false)
    assert.equal(ceSneak({ ...sd, sneaking: false }, page).applies, false)
    assert.equal(ceSneak({ ...sd, silentDeath: false }, page).applies, false)
})

test('a party member best at Sneak rolls for the dude', () => {
    const e = ceSneak({ ...base, helper: 40 }, { ...page, userSneak: 60, helperSneak: 100, helperBest: 'Sneak' })
    assert.deepEqual(e.rolls, [{ chance: 100, player: false }])
    const f = ceSneak({ ...base, helper: 40 }, { ...page, userSneak: 60, helperSneak: 100, helperBest: 'Lockpick' })
    assert.deepEqual(f.rolls, [{ chance: 60, player: true }])
})
