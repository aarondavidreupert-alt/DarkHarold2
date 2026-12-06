// CE-style confirmation/message dialogs.
//
// CE ref: dbox.cc showDialogBox() / dialogCreate() / dialogAddButton()
// Art (FRM IDs from art_intrface.json LST):
//   217 lgdialog.frm  → art/intrface/lgdialog.png  302×127  (DIALOG_TYPE_LARGE background)
//   218 medialog.frm  → art/intrface/medialog.png  215×113  (DIALOG_TYPE_MEDIUM background)
//   209 donebox.frm   → art/intrface/donebox.png   108×24   (button label panel)
//     8 lilredup.frm  → art/intrface/lilredup.png   15×16   (button normal)
//     9 lilreddn.frm  → art/intrface/lilreddn.png   15×16   (button pressed)
//
// CE layout constants (dbox.cc, DIALOG_TYPE_LARGE):
//   _ytable  = 27   — body text top y
//   _xtable  = 29   — body text left/right margin
//   _doneY   = 98   — button row top y
//   _doneX   = 37   — first button x (two-button layout)
//   donebox gap between buttons = 24px
//
// Keyboard: Enter or Y = first button (YES/OK), Escape or N = last button (NO/Cancel).
// UIMode.dialog is set while any dialog is open, blocking game key handlers.

import { Config } from './config.js'
import { makePanelDraggable } from './uiDrag.js'
import { uiState } from './state/uiState.js'
import { font1, font3, FoText } from './uiFont.js'
import { ScreenTextInput } from './ui/screenTextInput.js'
import { CE_COLOR } from './ui/fontCore.js'
import { getUiContainer } from './uiContainer.js'
import { UIMode } from './uiMode.js'
import { assetUrl } from './modAssets.js'

// ── CE layout constants (dbox.cc DIALOG_TYPE_LARGE) ──────────────────────────

const DIALOG_W = 302
const DIALOG_H = 127
const TEXT_Y = 27 // _ytable[LARGE]
const TEXT_X = 29 // _xtable[LARGE]
const TEXT_W = DIALOG_W - TEXT_X * 2 // 244px
const TEXT_H = 71 // _doneY - _ytable = 98 - 27
const DONE_Y = 98 // _doneY[LARGE]
const DONE_X = 37 // _doneX[LARGE] — first button in two-button layout
const DONEBOX_W = 108 // donebox.png width
const DONEBOX_H = 24 // donebox.png height
const DONEBOX_GAP = 24 // gap between two doneboxes
const LILRED_X = 13 // lilred button local x inside donebox
const LILRED_Y = 4 // lilred button local y inside donebox
const LABEL_X = 35 // text label local x inside donebox
const LABEL_Y = 3 // text label local y inside donebox

// ── Internal DOM builders ─────────────────────────────────────────────────────

function makeOverlay(dim = true): HTMLDivElement {
    const el = document.createElement('div')
    Object.assign(el.style, {
        position: 'fixed',
        inset: '0',
        zIndex: '1000',
        background: dim ? 'rgba(0,0,0,0.55)' : 'transparent',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
    })
    return el
}

function makeDialogBox(): HTMLDivElement {
    const el = document.createElement('div')
    Object.assign(el.style, {
        position: 'relative',
        width: DIALOG_W + 'px',
        height: DIALOG_H + 'px',
        backgroundImage: "url('" + assetUrl('art/intrface/lgdialog.png') + "')",
        backgroundSize: '100% 100%',
        imageRendering: 'pixelated',
        flexShrink: '0',
    })
    return el
}

function makeTextArea(message: string): HTMLDivElement {
    // CE ref: dbox.cc fontSetCurrent(101) — font1 for body text; centered horizontally.
    const el = document.createElement('div')
    Object.assign(el.style, {
        position: 'absolute',
        left: TEXT_X + 'px',
        top: TEXT_Y + 'px',
        width: TEXT_W + 'px',
        height: TEXT_H + 'px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '3px',
        overflow: 'hidden',
    })
    for (const line of message.split('\n')) {
        if (line.trim()) {
            new FoText(font1, line, '#fc9c48').appendTo(el) // CE dbox body: caller colour, 32328
        }
    }
    return el
}

function makeDonebox(label: string, x: number): HTMLDivElement {
    // CE ref: dbox.cc — donebox blitted at (_doneX, _doneY), lilred at (+13,+4),
    // label text (font3) at (+35, +3). Pressing lilred plays _gsound_red_butt_press.
    const el = document.createElement('div')
    el.dataset.button = label
    Object.assign(el.style, {
        position: 'absolute',
        left: x + 'px',
        top: DONE_Y + 'px',
        width: DONEBOX_W + 'px',
        height: DONEBOX_H + 'px',
        backgroundImage: "url('" + assetUrl('art/intrface/donebox.png') + "')",
        backgroundSize: '100% 100%',
        imageRendering: 'pixelated',
        cursor: 'pointer',
    })

    const lilred = document.createElement('img')
    lilred.src = assetUrl('art/intrface/lilredup.png')
    Object.assign(lilred.style, {
        position: 'absolute',
        left: LILRED_X + 'px',
        top: LILRED_Y + 'px',
        width: '15px',
        height: '16px',
        imageRendering: 'pixelated',
        pointerEvents: 'none',
    })
    el.appendChild(lilred)

    // CE ref: fontSetCurrent(103) — font3 for button labels
    const labelWrap = document.createElement('div')
    Object.assign(labelWrap.style, {
        position: 'absolute',
        left: LABEL_X + 'px',
        top: LABEL_Y + 'px',
        pointerEvents: 'none',
        lineHeight: '0',
    })
    new FoText(font3, label, '#907824').appendTo(labelWrap) // CE dbox.cc:287 button label, 18979
    el.appendChild(labelWrap)

    // Button press animation: switch lilred down/up
    el.addEventListener('mousedown', () => {
        lilred.src = assetUrl('art/intrface/lilreddn.png')
    })
    el.addEventListener('mouseup', () => {
        lilred.src = assetUrl('art/intrface/lilredup.png')
    })
    el.addEventListener('mouseleave', () => {
        lilred.src = assetUrl('art/intrface/lilredup.png')
    })

    return el
}

// ── showDialog ────────────────────────────────────────────────────────────────

/**
 * Show a modal CE-style dialog box and return the label of the button clicked.
 *
 * CE ref: dbox.cc showDialogBox() — DIALOG_TYPE_LARGE layout; font1 body, font3 buttons.
 * Keyboard: Enter/Y = buttons[0], Escape/N = buttons[last].
 * `container`: a full-screen window that paints over #uiStage (the world map) passes its own stage.
 */
export function showDialog(
    message: string,
    buttons: string[],
    dim = true,
    container: HTMLElement = getUiContainer(),
): Promise<string> {
    return new Promise((resolve) => {
        const prevMode = uiState.uiMode
        uiState.uiMode = UIMode.dialog

        const overlay = makeOverlay(dim)
        overlay.dataset.dialog = message // the text is drawn in FoText images; agentApi reads it here
        const box = makeDialogBox()
        makePanelDraggable(box, 'dialogBox')

        box.appendChild(makeTextArea(message))

        const close = (label: string): void => {
            document.removeEventListener('keydown', keyHandler, true)
            overlay.remove()
            // only while the box still owns the mode: a screen under it that closed meanwhile
            // (set uiMode itself) must not come back as a mode with nothing on screen, which
            // left every map click refused (agent playtest: character screen closed under a box)
            if (uiState.uiMode === UIMode.dialog) {
                uiState.uiMode = prevMode
            }
            resolve(label)
        }

        // CE ref: dbox.cc button layout —
        //   single button: centred  x = (DIALOG_W - DONEBOX_W) / 2
        //   two buttons:   left = _doneX[LARGE]=37, right = left + DONEBOX_W + gap=24
        for (let i = 0; i < buttons.length; i++) {
            let bx: number
            if (buttons.length === 1) {
                bx = Math.floor((DIALOG_W - DONEBOX_W) / 2)
            } else {
                bx = DONE_X + i * (DONEBOX_W + DONEBOX_GAP)
            }
            const doneboxEl = makeDonebox(buttons[i], bx)
            doneboxEl.addEventListener('click', () => close(buttons[i]))
            box.appendChild(doneboxEl)
        }

        overlay.appendChild(box)

        // capture=true so this fires before any game key handlers
        const keyHandler = (e: KeyboardEvent): void => {
            if (e.key === 'Enter' || e.key.toLowerCase() === 'y') {
                e.preventDefault()
                e.stopPropagation()
                close(buttons[0])
            } else if (e.key === 'Escape' || e.key.toLowerCase() === 'n') {
                e.preventDefault()
                e.stopPropagation()
                close(buttons[buttons.length - 1])
            }
        }
        document.addEventListener('keydown', keyHandler, true)

        container.appendChild(overlay)
    })
}

// ── Convenience wrappers ──────────────────────────────────────────────────────

/**
 * YES/NO confirm. Returns true if YES was chosen. CE ref: DIALOG_BOX_YES_NO flag.
 * No background dimming — used for routine confirmations (quit, overwrite
 * save, etc.) that shouldn't visually block the game underneath.
 */
export async function showConfirm(message: string, container?: HTMLElement): Promise<boolean> {
    return (await showDialog(message, ['YES', 'NO'], /*dim*/ false, container)) === 'YES'
}

/**
 * Single OK acknowledgement. CE ref: DIALOG_BOX_LARGE flag with DONE button.
 * No background dimming — consistent with showConfirm/showInput.
 */
export async function showAlert(message: string): Promise<void> {
    await showDialog(message, ['DONE'], /*dim*/ false)
}

// ── showInput ─────────────────────────────────────────────────────────────────

/**
 * Show a modal text-input dialog using the CE lgdialog background.
 * Returns the entered string, or null if the user cancelled (Escape / CANCEL).
 * Used to replace window.prompt() for save-slot naming.
 */
export function showInput(message: string, defaultValue = '', maxLength?: number): Promise<string | null> {
    return new Promise((resolve) => {
        const prevMode = uiState.uiMode
        uiState.uiMode = UIMode.dialog

        // No background dimming — save-slot naming shouldn't visually block the game.
        const overlay = makeOverlay(/*dim*/ false)
        overlay.dataset.dialog = message
        const box = makeDialogBox()

        // Message text in the upper part of the text area
        const textEl = document.createElement('div')
        Object.assign(textEl.style, {
            position: 'absolute',
            left: TEXT_X + 'px',
            top: TEXT_Y + 'px',
            width: TEXT_W + 'px',
            height: '28px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
        })
        new FoText(font1, message, '#fc9c48').appendTo(textEl)
        box.appendChild(textEl)

        // The text written on the box itself, no field around it (CE loadsave.cc _GetComment →
        // _get_input_str2: font 101, green _colorTable[992], a blinking block cursor)
        const field = new ScreenTextInput(font1, {
            value: maxLength !== undefined ? defaultValue.slice(0, maxLength) : defaultValue,
            maxLength: maxLength ?? 255,
            color: CE_COLOR.green,
            width: TEXT_W,
            align: Config.ui.saveText === 'center' ? 'center' : 'left', // [dh2] save_text
        })
        Object.assign(field.elem.style, { position: 'absolute', left: TEXT_X + 'px', top: TEXT_Y + 36 + 'px' })
        box.appendChild(field.elem)
        const input = field.input

        const close = (value: string | null): void => {
            field.destroy()
            document.removeEventListener('keydown', keyHandler, true)
            overlay.remove()
            // only while the box still owns the mode: a screen under it that closed meanwhile
            // (set uiMode itself) must not come back as a mode with nothing on screen, which
            // left every map click refused (agent playtest: character screen closed under a box)
            if (uiState.uiMode === UIMode.dialog) {
                uiState.uiMode = prevMode
            }
            resolve(value)
        }

        // OK button (centred when single) — but we have two, so use CE two-button layout
        const okBox = makeDonebox('OK', DONE_X)
        okBox.addEventListener('click', () => close(input.value))
        box.appendChild(okBox)

        const cancelBox = makeDonebox('CANCEL', DONE_X + DONEBOX_W + DONEBOX_GAP)
        cancelBox.addEventListener('click', () => close(null))
        box.appendChild(cancelBox)

        overlay.appendChild(box)

        const keyHandler = (e: KeyboardEvent): void => {
            if (e.key === 'Enter') {
                e.preventDefault()
                e.stopPropagation()
                close(input.value)
            } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                close(null)
            }
        }
        document.addEventListener('keydown', keyHandler, true)

        getUiContainer().appendChild(overlay)
        setTimeout(() => field.focus(), 20)
    })
}
