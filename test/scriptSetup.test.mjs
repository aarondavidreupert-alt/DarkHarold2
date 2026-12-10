// src/scriptSetup.ts: a DH2 addition (CE has no mod folders and no script fixes, so there is no CE
// function to cite). A save records the mods and script fixes it was made with; loading it under
// another setup is reported, an older save without the record is not.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scriptSetupOf, scriptSetupDifferences, describeScriptSetup } from '../js/scriptSetup.js'

test('script fixes count only on the Lua backend', () => {
    assert.equal(scriptSetupOf({ mods: [], scriptFixes: true, backend: 'lua' }).scriptFixes, true)
    assert.equal(scriptSetupOf({ mods: [], scriptFixes: true, backend: 'vm' }).scriptFixes, false)
    assert.equal(scriptSetupOf({ mods: [], scriptFixes: false, backend: 'lua' }).scriptFixes, false)
})

test('the same setup and an older save without a record give no warning', () => {
    const now = { mods: ['upu'], scriptFixes: true }
    assert.deepEqual(scriptSetupDifferences({ mods: ['upu'], scriptFixes: true }, now), [])
    assert.deepEqual(scriptSetupDifferences(undefined, now), [])
})

test('a change of mods or script fixes is reported', () => {
    const d = scriptSetupDifferences({ mods: ['upu'], scriptFixes: false }, { mods: [], scriptFixes: true })
    assert.equal(d.length, 2)
    assert.match(d[0], /mods: upu \(now: none\)/)
    assert.match(d[1], /script fixes off \(now on\)/)
})

test('the mod order matters', () => {
    const d = scriptSetupDifferences({ mods: ['a', 'b'], scriptFixes: true }, { mods: ['b', 'a'], scriptFixes: true })
    assert.equal(d.length, 1)
})

test('the setup line', () => {
    assert.equal(describeScriptSetup({ mods: [], scriptFixes: true }), 'Mods: none | Script fixes: on')
})
