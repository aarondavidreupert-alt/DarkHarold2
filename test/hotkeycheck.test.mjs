// tools/hotkeycheck.mjs (the hotkey checker) on small switches written like fallout2-ce game.cc
// gameHandleKey and src/hotkeys.ts gameHandleKey; the expected maps are read off them by hand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { caseGroups, domKey, compareKeys } from '../tools/hotkeycheck.mjs'

test('game.cc key names: letters lower-cased, Ctrl, shifted digits', () => {
    assert.equal(domKey('UPPERCASE_A'), 'a')
    assert.equal(domKey('LOWERCASE_Z'), 'z')
    assert.equal(domKey('CTRL_Q'), 'ctrl+q')
    assert.equal(domKey('AT'), '2') // KEY_2 / KEY_AT share a case: the same physical key
    assert.equal(domKey('F6'), 'F6')
    assert.equal(domKey('ARROW_UP'), 'ArrowUp')
})

test('gameHandleKey case groups: shared labels, sound calls skipped, a known call preferred', () => {
    const sw = `
    case KEY_UPPERCASE_A:
    case KEY_LOWERCASE_A:
        if (interfaceBarEnabled()) {
            soundPlayFile("ib1p1xx1");
            _combat(nullptr);
        }
        break;
    case KEY_1:
    case KEY_EXCLAMATION:
        gameMouseSetCursor(MOUSE_CURSOR_USE_CROSSHAIR);
        _action_skill_use(SKILL_SNEAK);
        break;`
    assert.deepEqual(caseGroups(sw, /case KEY_(\w+):/g, new Set(['_action_skill_use'])), [
        { labels: ['UPPERCASE_A', 'LOWERCASE_A'], call: '_combat' },
        { labels: ['1', 'EXCLAMATION'], call: '_action_skill_use' },
    ])
})

test('compareKeys: missing, extra, another action, arrows through the [keys] defaults', () => {
    const ce = { a: '_combat', i: 'inventoryOpen', ArrowUp: 'mapScroll', F6: 'lsgSaveGame' }
    const dh2 = { a: 'start', i: 'showSkilldex', x: 'foo' }
    const found = compareKeys(ce, dh2, { up: 'ArrowUp' })
    assert.deepEqual(
        found.map((f) => f.key + ' ' + f.text.split(':')[0]),
        ['action i', 'missing F6', 'extra x'],
    )
    assert.equal(compareKeys({ ArrowUp: 'mapScroll' }, {}, { up: 'w' })[0].key, 'missing')
})
