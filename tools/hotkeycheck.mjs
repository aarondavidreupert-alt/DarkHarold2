// npm run hotkeycheck — the game screen's keys against fallout2-ce game.cc gameHandleKey (no browser).
// Both switches are read from source: CE's `case KEY_…:` groups and the first game call of each
// block, DH2's src/hotkeys.ts gameHandleKey (its Ctrl switch, the 1–8 skill keys, its main switch)
// and the first call of each case. CE's key names are mapped to the KeyboardEvent keys DH2 sees
// (letters lower-cased as DH2 does), and CE's calls to DH2's through ACTIONS. Reported: a CE key DH2
// does not handle, a key DH2 handles that CE does not, and a key whose action differs. CE's arrow keys
// scroll the map (mapScroll); DH2 scrolls through fallout2.cfg [keys] up/down/left/right
// (src/keyBindings.ts) outside this switch, so they are checked there.
//
//   node tools/hotkeycheck.mjs [--verbose]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const read = (p) => fs.readFileSync(path.join(here, '..', p), 'utf8').replace(/\r\n/g, '\n')

/** The body of the function whose header starts with `head` (brace matched). */
export function functionBody(text, head) {
    const i = text.indexOf(head)
    if (i < 0) {
        throw new Error(`hotkeycheck: ${head} not found`)
    }
    const start = text.indexOf('{', i)
    let depth = 0
    for (let k = start; k < text.length; k++) {
        if (text[k] === '{') {
            depth++
        } else if (text[k] === '}' && --depth === 0) {
            return text.slice(start + 1, k)
        }
    }
    throw new Error(`hotkeycheck: ${head} not closed`)
}

const IGNORED = new Set([
    'soundPlayFile',
    'debugPrint',
    'if',
    'while',
    'for',
    'switch',
    'return',
    'getmsg',
    'click',
    'closeAllPanels',
    'recordAction',
    'interfaceBarEnabled',
    'barEnabled',
    'void',
])

/** `case X: case Y: … body` groups of a switch body: [{ labels, call }] — the first call named in
 *  `known` (an action of the table), else the first game call. */
export function caseGroups(body, labelRe, known = new Set()) {
    const out = []
    const parts = body.split(/\n(?=\s*case\s)/)
    let labels = []
    for (const part of parts) {
        const m = [...part.matchAll(labelRe)].map((x) => x[1])
        if (m.length === 0) {
            continue
        }
        labels.push(...m)
        const rest = part.replace(labelRe, '')
        const calls = [...rest.matchAll(/\b([A-Za-z_]\w*)\s*\(/g)].map((x) => x[1]).filter((c) => !IGNORED.has(c))
        if (rest.trim() === '' || rest.trim() === ':') {
            continue // falls through to the next label
        }
        out.push({ labels, call: calls.find((c) => known.has(c)) ?? calls[0] ?? '(none)' })
        labels = []
    }
    return out
}

/** CE KEY_… name → the KeyboardEvent key DH2 compares (with "ctrl+" for Ctrl keys). */
export function domKey(name) {
    const simple = {
        TAB: 'Tab',
        ESCAPE: 'Escape',
        HOME: 'Home',
        MINUS: '-',
        UNDERSCORE: '_',
        EQUAL: '=',
        PLUS: '+',
        COMMA: ',',
        LESS: '<',
        DOT: '.',
        GREATER: '>',
        SLASH: '/',
        QUESTION: '?',
        EXCLAMATION: '1',
        AT: '2',
        NUMBER_SIGN: '3',
        DOLLAR: '4',
        PERCENT: '5',
        CARET: '6',
        AMPERSAND: '7',
        ASTERISK: '8',
        ARROW_LEFT: 'ArrowLeft',
        ARROW_RIGHT: 'ArrowRight',
        ARROW_UP: 'ArrowUp',
        ARROW_DOWN: 'ArrowDown',
    }
    let m
    if ((m = /^CTRL_([A-Z])$/.exec(name))) {
        return `ctrl+${m[1].toLowerCase()}`
    }
    if ((m = /^(?:UPPERCASE|LOWERCASE)_([A-Z])$/.exec(name))) {
        return m[1].toLowerCase()
    }
    if ((m = /^(F\d+)$/.exec(name))) {
        return m[1]
    }
    if ((m = /^(\d)$/.exec(name))) {
        return m[1]
    }
    return simple[name] ?? `?${name}`
}

// CE call → DH2 call doing the same (game.cc gameHandleKey against src/hotkeys.ts)
export const ACTIONS = {
    showQuitConfirmationDialog: 'quitConfirmation',
    automapShow: 'toggleAutomap',
    showPause: 'showPause',
    _combat: 'start', // Combat.start
    interfaceCycleItemAction: 'cycleActiveItemAction',
    gameMouseCycleMode: 'cycleMouseMode',
    interfaceBarSwapHands: 'swapHands', // CE: interfaceBarEnabled() first
    characterEditorShow: 'showCharacterScreen',
    inventoryOpen: 'showInventory',
    showOptions: 'showOptionsMenu',
    pipboyOpen: 'openPipBoy',
    skilldexOpen: 'showSkilldex',
    tileSetCenter: 'centerOnDude',
    _action_skill_use: 'beginSkillTargeting', // 1 (sneak)
    gameMouseSetMode: 'beginSkillTargeting', // 2–8: GAME_MOUSE_MODE_USE_LOCKPICK … the skill's crosshair
    brightnessDecrease: 'changeBrightness',
    brightnessIncrease: 'changeBrightness',
    animationRegisterRotateCounterClockwise: 'rotateDude',
    animationRegisterRotateClockwise: 'rotateDude',
    gameTimeGetDate: 'showDate',
    showHelp: 'showHelp',
    gameSoundSetMasterVolume: 'changeMasterVolume',
    lsgSaveGame: 'uiSaveLoad',
    lsgLoadGame: 'uiSaveLoad',
    versionGetVersion: 'uiLog',
    mapScroll: '(keyBindings)',
}
// Keys whose CE call is right but with another argument: F6 / F7 lsgSaveGame / lsgLoadGame in quick
// mode (DH2 uiQuickSave / uiQuickLoad); Z pipboyOpen(PIPBOY_OPEN_INTENT_REST) (DH2 openPipBoyRest)
const QUICK = { F6: 'uiQuickSave', F7: 'uiQuickLoad', z: 'openPipBoyRest' }

export function ceKeys(gameCc) {
    const body = functionBody(gameCc, 'int gameHandleKey(int eventCode, bool isInCombatMode)')
    const sw = body.slice(body.lastIndexOf('switch (eventCode)'))
    const map = {}
    for (const g of caseGroups(sw, /case KEY_(\w+):/g, new Set(Object.keys(ACTIONS)))) {
        for (const l of g.labels) {
            map[domKey(l)] = g.call
        }
    }
    return map
}

export function dh2Keys(hotkeysTs) {
    const body = functionBody(hotkeysTs, 'export function gameHandleKey(')
    const known = new Set([...Object.values(ACTIONS), ...Object.values(QUICK)])
    const map = {}
    const ctrl = body.slice(body.indexOf('if (ctrl) {'), body.indexOf('if (e.altKey) return false'))
    for (const g of caseGroups(ctrl, /case '(\w)':/g, known)) {
        for (const l of g.labels) {
            map[`ctrl+${l}`] = g.call
        }
    }
    // the skill keys: SKILL_KEYS by physical digit (Shift+digit included)
    for (const m of hotkeysTs.matchAll(/^\s*'(\d)': Skills\.\w+,/gm)) {
        map[m[1]] = 'beginSkillTargeting'
    }
    const main = body.slice(body.indexOf('switch (key) {'))
    for (const g of caseGroups(main, /case '([^']+)':/g, known)) {
        for (const l of g.labels) {
            map[l] = g.call
        }
    }
    return map
}

export function compareKeys(ce, dh2, bindings) {
    const out = []
    for (const [key, call] of Object.entries(ce)) {
        const want = QUICK[key] ?? ACTIONS[call] ?? `?${call}`
        if (want === '(keyBindings)') {
            if (!Object.values(bindings).includes(key)) {
                out.push({ key: 'missing', text: `${key}: CE ${call}, not a [keys] default in keyBindings.ts` })
            }
            continue
        }
        if (!(key in dh2)) {
            out.push({ key: 'missing', text: `${key}: CE ${call}, DH2 does not handle it` })
        } else if (dh2[key] !== want) {
            out.push({ key: 'action', text: `${key}: CE ${call} (DH2 ${want}), DH2 calls ${dh2[key]}` })
        }
    }
    for (const key of Object.keys(dh2)) {
        if (!(key in ce)) {
            out.push({ key: 'extra', text: `${key}: DH2 ${dh2[key]}, CE has no such key` })
        }
    }
    return out
}

function main() {
    const ce = ceKeys(read('raw/fallout2-ce/src/game.cc'))
    const dh2 = dh2Keys(read('src/hotkeys.ts'))
    const kb = read('src/keyBindings.ts')
    const bindings = Object.fromEntries(
        [...kb.matchAll(/^\s*(up|down|left|right): '(\w+)'/gm)].map((m) => [m[1], m[2]]),
    )
    const found = compareKeys(ce, dh2, bindings)
    for (const f of found) {
        console.log(`${f.key}: ${f.text}`)
    }
    console.log(
        `hotkeycheck: ${Object.keys(ce).length} CE keys, ${Object.keys(dh2).length} DH2 keys, ${found.length} findings`,
    )
    if (found.length) {
        process.exitCode = 1
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main()
}
