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

// Save / Load window — CE loadsave.cc lsgWindowInit / _ShowSlotList / _DrawInfoBox.
//   - lsgame.frm 640x480, lscover over the preview; title (lsgame.msg 100 / 102) font 103
//     at (48, 27); DONE / CANCEL labels at (410, 348) / (515, 348) next to the little
//     red buttons at (391, 349) / (495, 349); up / down arrows at (35, 58) / (35, 72)
//   - slot list at (55, 87), 230x353, font 101: "[   SAVE GAME 01:   ]" (109 / 110) then
//     the description or "       - EMPTY -" (111); 34 px per slot; green 992, the
//     selected slot 32747
//   - info box: character name at (396, 254), "DD MON YYYY   HHMM" at (397, 266), city +
//     map wrapped at 164 px from (399, 279), 12 px apart; "Empty." (114) at (404, 262)
// DH2 additions: any number of slots (at least 20, always one free slot when saving) with a scroll
// bar and mouse wheel, and deleting a save (DELETE button / Del key, with confirmation).

import { assetUrl } from './modAssets.js'
import { makePanelDraggable } from './uiDrag.js'
import { uiLog } from './messageLog.js'
import { areaContainingMap, loadAreas, mapIndexOf } from './data.js'
import * as GameTime from './gametime.js'
import { Config } from './config.js'
import { world } from './state/world.js'
import { uiState } from './state/uiState.js'
import { services } from './state/services.js'
import { dbg } from './logger.js'
import { deleteSave, getSaveSnapshot, load, save, SaveGame, saveMetaList, takeSaveSnapshot } from './saveload.js'
import { Widget } from './uiWidget.js'
import { WindowFrame, SmallButton } from './uiComponents.js'
import { CE_COLOR, font1, font3, FoText } from './uiFont.js'
import { UIMode } from './uiMode.js'
import { showConfirm, showInput } from './uiDialog.js'
import { getMessage } from './util.js'

const LIST_X = 55
const LIST_Y = 87
const LIST_W = 230
const LIST_H = 353
const SLOT_H = 34 // lineHeight + 2 * lineHeight + 4
const VISIBLE_SLOTS = 10
const MIN_SLOTS = 10 // CE's ten slots ([dh2] save_slots=ce)
const DH2_MIN_SLOTS = 20 // DH2: always more than a screenful, so the list scrolls

function lsg(id: number, fallback: string): string {
    return getMessage('lsgame', id) ?? fallback
}

function addText(
    parent: HTMLElement,
    text: string,
    x: number,
    y: number,
    font = font1,
    color: string = CE_COLOR.green,
): FoText {
    const t = new FoText(font, text, color)
    Object.assign(t.elem.style, { position: 'absolute', left: x + 'px', top: y + 'px', pointerEvents: 'none' })
    parent.appendChild(t.elem)
    return t
}

// City + map line of the info box: "%s %s" of CE mapGetCityName (map.msg 1500 + area)
// and mapGetName (map.msg 200 + 3 * map + elevation), e.g. "Arroyo Village".
function mapLine(s: SaveGame): string {
    if (!world.mapAreas) {
        try {
            world.mapAreas = loadAreas()
        } catch (_) {
            /* no areas */
        }
    }
    let areaId = -1
    try {
        areaId = (world.mapAreas ? areaContainingMap(s.currentMap)?.id : undefined) ?? -1
    } catch (_) {
        /* unknown */
    }
    const index = mapIndexOf(s.currentMap)
    const city = areaId >= 0 ? (getMessage('map', 1500 + areaId) ?? '') : ''
    const map = index >= 0 ? (getMessage('map', index * 3 + (s.currentElevation ?? 0) + 200) ?? '') : ''
    return `${city} ${map}`.trim() || s.currentMap
}

function wrap(text: string, width: number): string[] {
    const lines: string[] = []
    let line = ''
    for (const word of text.split(' ')) {
        const t = line ? line + ' ' + word : word
        if (line && font1.measureText(t) > width) {
            lines.push(line)
            line = word
        } else {
            line = t
        }
    }
    if (line) {
        lines.push(line)
    }
    return lines
}

// CE loadsave.cc _quick_done / _slot_cursor: once a slot was picked in quick mode, F6
// saves into it and F7 loads it without the window.
let quickDone = false
let quickId: number | null = null
let quickName = ''

export function uiQuickSave(): void {
    if (quickDone && quickId !== null) {
        takeSaveSnapshot()
        save(quickName, quickId, () => uiLog(getMessage('misc', 5) ?? 'Quick save game successfully saved.'))
        return
    }
    uiSaveLoad(true, true)
}

export function uiQuickLoad(): void {
    if (quickDone && quickId !== null) {
        load(quickId)
        uiLog(getMessage('misc', 4) ?? 'Quick load game successfully loaded.')
        return
    }
    uiSaveLoad(false, true)
}

// onCancel: CE main.cc — the main menu comes back when its LOAD GAME window is cancelled
// The DONE / CANCEL plates are part of lsgame.frm: the one behind DONE spans (379, 345)–(477, 368).
// DELETE and NEW get copies of it, so all four plates match: art/intrface/cutout/lsgplate.png
// (tools/makeCutouts.py, pipeline stage make_cutouts), over the same piece of lsgame.png cut at
// runtime — what shows when an older install has no cutout yet.
const PLATE_SRC_X = 379
const PLATE_SRC_Y = 345
const PLATE_W = 99
const PLATE_H = 24
const PLATE_X_LEFT = 379 // over DONE
const PLATE_X_RIGHT = 484 // over CANCEL (lsgame.frm's CANCEL plate starts at x 484)
const PLATE_Y_TOP = 317 // 4 px above the DONE / CANCEL row
function lsgPlate(x: number, y: number): Widget {
    const plate = new Widget(null, { x, y, w: PLATE_W, h: PLATE_H })
    Object.assign(plate.elem.style, {
        backgroundImage: `url('${assetUrl('art/intrface/cutout/lsgplate.png')}'), url('${assetUrl('art/intrface/lsgame.png')}')`,
        backgroundPosition: `0 0, -${PLATE_SRC_X}px -${PLATE_SRC_Y}px`,
        backgroundRepeat: 'no-repeat',
    })
    return plate
}

export function uiSaveLoad(isSave: boolean, quick = false, onCancel: (() => void) | null = null): void {
    quickDone = false
    // CE loadsave.cc lsgSaveGame: _QuickSnapShot before the save window opens.
    if (isSave) {
        takeSaveSnapshot()
    }
    uiState.uiMode = UIMode.saveLoad
    services.audioEngine?.pauseMusic?.() // CE loadsave.cc backgroundSoundPause

    // lscover (the "13" plate) at (340, 39) hides the photo frame only in the LOAD window
    // while an empty slot is selected (loadsave.cc:983); otherwise lsgame's photo frame
    // shows with the thumbnail inside.
    const cover = new Widget('art/intrface/lscover.png', { x: 340, y: 39, w: 275, h: 173 })
    const win = new WindowFrame('art/intrface/lsgame.png', { x: 80, y: 20 }, 640, 480)
        .add(cover)
        .add(
            new SmallButton(391, 349).onClick(() => {
                void confirm()
            }),
        )
        .add(new SmallButton(495, 349).onClick(cancel))
        .add(
            new Widget('art/intrface/uparwoff.png', { x: 35, y: 58, w: 11, h: 14 })
                .mouseDownBG('art/intrface/uparwon.png')
                .onClick(() => move(-1)),
        )
        .add(
            new Widget('art/intrface/dnarwoff.png', { x: 35, y: 72, w: 11, h: 14 })
                .mouseDownBG('art/intrface/dnarwon.png')
                .onClick(() => move(1)),
        )
        .show()
    // DH2's DELETE and NEW buttons (none with [dh2] save_slots=ce, as CE loadsave.cc), each on a
    // copy of the window's own DONE plate, a row above DONE and CANCEL: DELETE over DONE, NEW over
    // CANCEL. NEW starts a new save on the free slot; the LOAD window has no use for it and shows
    // the plate with the Pip-Boy's empty socket instead (pip.frm's button that fell out:
    // art/intrface/cutout/pipsocket.png, tools/makeCutouts.py), no label.
    if (Config.ui.saveSlots !== 'ce') {
        win.add(lsgPlate(PLATE_X_LEFT, PLATE_Y_TOP))
            .add(lsgPlate(PLATE_X_RIGHT, PLATE_Y_TOP))
            .add(
                new SmallButton(391, PLATE_Y_TOP + 4).onClick(() => {
                    void remove()
                }),
            )
        if (isSave) {
            win.add(
                new SmallButton(495, PLATE_Y_TOP + 4).onClick(() => {
                    void newSave()
                }),
            )
        } else {
            // the socket's centre (8.7, 9.4) on lilredup's red centre (6.85, 8.75) at (495, PLATE_Y_TOP + 4)
            win.add(new Widget('art/intrface/cutout/pipsocket.png', { x: 493, y: PLATE_Y_TOP + 3, w: 18, h: 19 }))
        }
    }
    const el = win.elem
    makePanelDraggable(el, 'saveLoad')

    font3.onLoad(() => {
        addText(el, lsg(isSave ? 102 : 100, isSave ? 'SAVE GAME' : 'LOAD GAME'), 48, 27, font3, CE_COLOR.label)
        // DH2: the button says what it does (CE lsgame.msg 104 DONE)
        addText(el, isSave ? 'SAVE' : 'LOAD', 410, 348, font3, CE_COLOR.label)
        addText(el, lsg(105, 'CANCEL'), 515, 348, font3, CE_COLOR.label)
        if (Config.ui.saveSlots !== 'ce') {
            // DH2 additions; NEW only saves, so the LOAD window has none
            addText(el, 'DELETE', 410, PLATE_Y_TOP + 3, font3, CE_COLOR.label)
            if (isSave) {
                addText(el, 'NEW', 515, PLATE_Y_TOP + 3, font3, CE_COLOR.label)
            }
        }
    })

    // Preview: CE loadsave.cc:479-491 — the slot thumbnail (224x133, drawn 223x132)
    // at (366, 58) over the lscover art; with nothing to show the cover stays.
    const preview = document.createElement('img')
    Object.assign(preview.style, {
        position: 'absolute',
        left: '366px',
        top: '58px',
        width: '223px',
        height: '132px',
        display: 'none',
        pointerEvents: 'none',
    })
    el.appendChild(preview)

    const info = document.createElement('div')
    Object.assign(info.style, { position: 'absolute', left: '0', top: '0', pointerEvents: 'none' })
    el.appendChild(info)

    const list = document.createElement('div')
    Object.assign(list.style, {
        position: 'absolute',
        left: LIST_X + 'px',
        top: LIST_Y + 'px',
        width: LIST_W + 'px',
        height: LIST_H + 'px',
        overflow: 'hidden',
        cursor: 'pointer',
    })
    el.appendChild(list)

    // Scroll bar (DH2): a thin track just right of the list, thumb in the list green. The 4 px bar
    // sits in a 12 px grab zone that the window drag leaves alone (data-drag="no"): a press near
    // the bar moved the window instead (known_bugs CA147).
    const track = document.createElement('div')
    track.dataset.drag = 'no'
    Object.assign(track.style, {
        position: 'absolute',
        left: LIST_X + LIST_W + 1 - 4 + 'px',
        top: LIST_Y + 'px',
        width: '4px',
        height: LIST_H + 'px',
        background: CE_COLOR.dimGreen,
        backgroundClip: 'content-box',
        border: '0 solid transparent',
        borderLeftWidth: '4px',
        borderRightWidth: '4px',
    })
    const thumb = document.createElement('div')
    Object.assign(thumb.style, { position: 'absolute', left: '0', width: '4px', background: CE_COLOR.green })
    track.appendChild(thumb)
    el.appendChild(track)

    let saves: SaveGame[] = []
    let slots: (SaveGame | null)[] = []
    let cursor = 0
    let top = 0
    let busy = false // a confirm / input dialog is open — leave its keys alone

    function rebuildSlots(): void {
        slots = [...saves]
        if (Config.ui.saveSlots === 'ce') {
            slots = slots.slice(0, MIN_SLOTS)
        } // [dh2] save_slots=ce
        else if (isSave || slots.length === 0) {
            slots.push(null)
        }
        const min = Config.ui.saveSlots === 'ce' ? MIN_SLOTS : DH2_MIN_SLOTS
        while (slots.length < min) {
            slots.push(null)
        }
        cursor = Math.min(cursor, slots.length - 1)
    }

    function drawList(): void {
        while (list.firstChild) {
            list.removeChild(list.firstChild)
        }
        const header = lsg(isSave ? 109 : 110, isSave ? 'SAVE GAME' : 'LOAD GAME')
        for (let i = top; i < Math.min(slots.length, top + VISIBLE_SLOTS); i++) {
            const y = (i - top) * SLOT_H
            const color = i === cursor ? CE_COLOR.highlight : CE_COLOR.green
            addText(list, `[   ${header} ${String(i + 1).padStart(2, '0')}:   ]`, 0, y, font1, color)
            const s = slots[i]
            addText(list, s ? s.name : `       ${lsg(111, '- EMPTY -')}`, 0, y + font1.lineHeight, font1, color)
        }
        const max = Math.max(1, slots.length)
        const visible = Math.min(VISIBLE_SLOTS, slots.length)
        thumb.style.height = Math.max(8, Math.round((LIST_H * visible) / max)) + 'px'
        thumb.style.top = Math.round((LIST_H * top) / max) + 'px'
        track.style.display = slots.length > VISIBLE_SLOTS ? 'block' : 'none'
    }

    function drawInfo(): void {
        while (info.firstChild) {
            info.removeChild(info.firstChild)
        }
        const s = slots[cursor]
        cover.elem.style.display = !isSave && !s ? 'block' : 'none'
        if (!s) {
            addText(info, lsg(114, 'Empty.'), 404, 262)
            const snap = isSave ? getSaveSnapshot() : undefined // CE: an empty slot previews the current snapshot
            if (snap) {
                preview.src = snap
                preview.style.display = 'block'
            } else {
                preview.style.display = 'none'
            }
            return
        }
        const lh = font1.lineHeight
        addText(info, s.playerState?.name ?? '', 396, 254)
        const d = GameTime.getDate(s.gameTickTime ?? 0)
        const month = lsg(117 + d.month, 'JAN')
        addText(
            info,
            `${String(d.day).padStart(2, '0')} ${month} ${String(d.year).padStart(4, '0')}   ${String(100 * d.hours + d.minutes).padStart(4, '0')}`,
            397,
            256 + lh,
        )
        let y = 256 + 2 * lh + 3
        for (const line of wrap(mapLine(s), 164)) {
            addText(info, line, 399, y)
            y += lh + 2
        }
        if (s.screenshot) {
            preview.src = s.screenshot
            preview.style.display = 'block'
        } else {
            preview.style.display = 'none'
        }
    }

    function redraw(): void {
        if (!font1.isLoaded()) {
            font1.onLoad(redraw)
            return
        }
        drawList()
        drawInfo()
    }

    function select(i: number): void {
        cursor = Math.max(0, Math.min(slots.length - 1, i))
        if (cursor < top) {
            top = cursor
        }
        if (cursor >= top + VISIBLE_SLOTS) {
            top = cursor - VISIBLE_SLOTS + 1
        }
        redraw()
    }

    function move(delta: number): void {
        select(cursor + delta)
    }

    list.addEventListener('click', (e) => {
        const y = e.clientY - list.getBoundingClientRect().top
        const i = top + Math.floor(y / SLOT_H)
        if (i >= slots.length) {
            return
        }
        select(i)
    })
    list.addEventListener('dblclick', () => {
        void confirm()
    })
    const onWheel = (e: WheelEvent) => {
        e.preventDefault()
        const maxTop = Math.max(0, slots.length - VISIBLE_SLOTS)
        top = Math.max(0, Math.min(maxTop, top + (e.deltaY > 0 ? 1 : -1)))
        if (cursor < top) {
            cursor = top
        }
        if (cursor >= top + VISIBLE_SLOTS) {
            cursor = top + VISIBLE_SLOTS - 1
        }
        redraw()
    }
    list.addEventListener('wheel', onWheel, { passive: false })
    track.addEventListener('wheel', onWheel, { passive: false })
    // a press picks the slot under it; holding the button and moving drags along the list
    const trackSelect = (clientY: number): void => {
        const r = track.getBoundingClientRect()
        const y = Math.max(0, Math.min(r.height - 1, clientY - r.top))
        select(Math.floor((slots.length * y) / r.height))
    }
    track.addEventListener('mousedown', (e) => {
        if (e.button !== 0) {
            return
        }
        e.preventDefault()
        const onMove = (m: MouseEvent): void => trackSelect(m.clientY)
        const onUp = (): void => {
            window.removeEventListener('mousemove', onMove)
            window.removeEventListener('mouseup', onUp)
        }
        window.addEventListener('mousemove', onMove)
        window.addEventListener('mouseup', onUp)
        trackSelect(e.clientY)
    })

    let firstList = true
    function refresh(): void {
        // the save index (saveload.ts saveMetaList): the saves themselves are read only to load one
        saveMetaList((all) => {
            saves = (all as SaveGame[]).slice().sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
            rebuildSlots()
            // Saving starts on the first free slot, which previews the current
            // snapshot (CE: an empty slot shows _snapshotBuf).
            if (firstList && isSave) {
                cursor = Math.max(0, slots.indexOf(null))
            }
            firstList = false
            select(cursor)
        })
    }

    function close(): void {
        document.removeEventListener('keydown', onKey, true)
        uiState.uiMode = UIMode.none
        win.close()
        services.audioEngine?.resumeMusic?.()
    }

    function cancel(): void {
        close()
        onCancel?.()
    }

    async function confirm(): Promise<void> {
        if (busy) {
            return
        }
        busy = true
        try {
            await confirmSlot()
        } finally {
            busy = false
        }
    }

    async function confirmSlot(): Promise<void> {
        const s = slots[cursor]
        if (isSave) {
            // CE ref: lsgame.msg 131 "Save game already exists, overwrite?"
            if (s && !(await showConfirm(lsg(131, 'Save game already exists, overwrite?')))) {
                return
            }
            // CE loadsave.cc _GetComment: the slot's old description to edit, at most 29 characters
            const name = await showInput(lsg(130, 'DESCRIPTION'), s?.name ?? '', 29)
            if (name === null) {
                return
            }
            dbg('saveload', `[UI] Saving slot ${cursor + 1} (save #${s?.id ?? 'new'}).`)
            save(name, s?.id ?? undefined, (id) => {
                if (quick) {
                    quickDone = true
                    quickId = id
                    quickName = name
                }
                close()
            })
        } else {
            if (!s || s.id === undefined) {
                return
            }
            dbg('saveload', `[UI] Loading save #${s.id}.`)
            if (quick) {
                quickDone = true
                quickId = s.id
                quickName = s.name
            }
            load(s.id)
            close()
        }
    }

    /** NEW (DH2): a new save on the free slot — select it and ask for the description, as DONE on
     *  an empty slot does; never an overwrite. */
    async function newSave(): Promise<void> {
        if (!isSave || busy) {
            return
        }
        let free = slots.indexOf(null)
        if (free === -1) {
            slots.push(null)
            free = slots.length - 1
        }
        select(free)
        await confirm()
    }

    async function remove(): Promise<void> {
        const s = slots[cursor]
        if (busy || !s || s.id === undefined || Config.ui.saveSlots === 'ce') {
            return
        }
        busy = true
        try {
            if (await showConfirm(`Delete "${s.name}"?`)) {
                deleteSave(s.id, refresh)
            }
        } finally {
            busy = false
        }
    }

    // CE keys: Up/Down (and the arrow buttons) move the cursor, Return confirms,
    // Esc cancels; DH2: Page Up/Down, Home/End, Del deletes.
    function onKey(e: KeyboardEvent): void {
        if (!win.showing || busy || uiState.uiMode !== UIMode.saveLoad) {
            return
        }
        const handled = (() => {
            switch (e.key) {
                case 'ArrowUp':
                    move(-1)
                    return true
                case 'ArrowDown':
                    move(1)
                    return true
                case 'PageUp':
                    move(-VISIBLE_SLOTS)
                    return true
                case 'PageDown':
                    move(VISIBLE_SLOTS)
                    return true
                case 'Home':
                    select(0)
                    return true
                case 'End':
                    select(slots.length - 1)
                    return true
                case 'Enter':
                    void confirm()
                    return true
                case 'Escape':
                    cancel()
                    return true
                case 'Delete':
                    void remove()
                    return true
            }
            return false
        })()
        if (handled) {
            e.preventDefault()
            e.stopPropagation()
        }
    }
    document.addEventListener('keydown', onKey, true)

    // Like CE, which reads the slots before showing the window: draw the list only
    // once the saves are in (no placeholder slots flashing up first).
    cover.elem.style.display = 'none'
    refresh()
}
