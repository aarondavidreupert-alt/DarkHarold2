// src/uiOptions/ceProfile.ts: fallout2.cfg [dh2] profile=ce, a DH2 addition (CE has no [dh2] section, so
// no CE function to cite; each value is the CE setting the switch's own comment in
// src/uiOptions/fallout2Cfg.ts names). Checked here: the profile only fills keys the file leaves out,
// and every key it sets is one applyCfg reads.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { CE_PROFILE, applyProfile } from '../js/uiOptions/ceProfile.js'

test('without profile=ce the section is unchanged', () => {
    const dh2 = { mouse_mode: 'dh2' }
    assert.equal(applyProfile(dh2), dh2)
    assert.equal(applyProfile({ profile: 'dh2' }).mouse_mode, undefined)
})

test('profile=ce fills the CE settings, a key written in the file wins', () => {
    const d = applyProfile({ profile: 'CE', mouse_wheel: 'zoom' })
    assert.equal(d.mouse_mode, 'ce')
    assert.equal(d.script_fixes, '0')
    assert.equal(d.mouse_wheel, 'zoom')
})

test('every profile key is a [dh2] key applyCfg reads', () => {
    const src = readFileSync(new URL('../src/uiOptions/fallout2Cfg.ts', import.meta.url), 'utf8')
    for (const key of Object.keys(CE_PROFILE)) {
        assert.ok(src.includes(`dh2['${key}']`), `fallout2Cfg.ts does not read [dh2] ${key}`)
    }
})
