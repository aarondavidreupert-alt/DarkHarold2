/*
Copyright 2024

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.

Panel-drag helper: lets the user click on an empty area of a UI panel's
background and drag it to reposition it within its parent container.

Dragging is initiated only when the mousedown happens on the panel root
itself (or on a non-interactive descendant). Any descendant that is
interactive — has an onclick handler, is a button/input/anchor, or has
`data-drag="no"` on it — is skipped so e.g. inventory-item clicks,
tab buttons, and close buttons keep working normally.

The panel position is written to `elem.style.left / top` as pixels,
interpreted relative to the offsetParent (which for panels mounted in
#uiStage is the 800×600 stage, so drag coords stay in the same frame the
rest of the UI uses). Movement is clamped to keep at least one panel edge
visible within the parent.
*/

import { Config, DragWindow } from './config.js'

const POINTER_CURSORS = new Set(['pointer', 'grab'])

// The selectors of the stylesheet rules that set a pointer / grab cursor (read once, on
// the first press, when the stylesheets have loaded)
let pointerSelectors: string[] | null = null
function pointerRuleSelectors(): string[] {
    if (pointerSelectors) {
        return pointerSelectors
    }
    const out: string[] = []
    for (const sheet of Array.from(document.styleSheets)) {
        let rules: CSSRuleList
        try {
            rules = sheet.cssRules
        } catch {
            continue // a cross-origin sheet (fonts)
        }
        for (const r of Array.from(rules)) {
            if (r instanceof CSSStyleRule && POINTER_CURSORS.has(r.style.cursor)) {
                out.push(r.selectorText)
            }
        }
    }
    pointerSelectors = out
    return out
}

function matchesSafe(el: HTMLElement, selector: string): boolean {
    try {
        return el.matches(selector)
    } catch {
        return false
    }
}

function isInteractiveDescendant(target: EventTarget | null, root: HTMLElement): boolean {
    let el: HTMLElement | null = target as HTMLElement | null
    while (el && el !== root) {
        if (el.dataset && el.dataset.drag === 'no') {
            return true
        }
        if (el.onclick || el.onmousedown) {
            return true
        }
        const tag = el.tagName
        // A canvas (the automap, the Pip-Boy map) handles its own drags (panning).
        if (
            tag === 'BUTTON' ||
            tag === 'INPUT' ||
            tag === 'SELECT' ||
            tag === 'TEXTAREA' ||
            tag === 'A' ||
            tag === 'IMG' ||
            tag === 'CANVAS'
        ) {
            return true
        }
        // Honor `cursor: pointer` as a hint that this child is clickable. Read from the inline
        // style and the matching stylesheet rules, not the computed cursor: ui.css forces CE's
        // arrow on every element (!important), which hid every button from this check — a
        // press on a dialog's Yes started a drag (known_bugs CA84)
        if (POINTER_CURSORS.has(el.style.cursor) || pointerRuleSelectors().some((s) => matchesSafe(el!, s))) {
            return true
        }
        el = el.parentElement
    }
    return false
}

// DH2 addition (CE windows are fixed): `kind` names the window for the per-window
// switch in fallout2.cfg [dh2] (drag_windows=0 turns them all off, drag_<kind>=0 one).
export function makePanelDraggable(elem: HTMLElement, kind: DragWindow): void {
    let isDragging = false
    let startMouseX = 0,
        startMouseY = 0
    let startLeft = 0,
        startTop = 0

    const onMouseDown = (e: MouseEvent) => {
        if (e.button !== 0) {
            return
        }
        if (!Config.ui.dragWindows || Config.ui.dragWindow[kind] === false) {
            return
        }
        if (isInteractiveDescendant(e.target, elem)) {
            return
        }

        isDragging = true
        startMouseX = e.clientX
        startMouseY = e.clientY
        // Read current offset from the element itself — parse inline styles
        // or fall back to offsetLeft/Top which is relative to offsetParent.
        // A panel placed by its parent's layout (a dialog box centred by its flex overlay,
        // position: relative, no left / top) starts at offset 0: offsetLeft / Top would move
        // it that far again — down to the lower right (CA84)
        const cs = window.getComputedStyle(elem)
        const relative = cs.position === 'relative'
        const left = parseFloat(cs.left)
        const top = parseFloat(cs.top)
        startLeft = !isNaN(left) ? left : relative ? 0 : elem.offsetLeft
        startTop = !isNaN(top) ? top : relative ? 0 : elem.offsetTop
        e.preventDefault()
    }

    const onMouseMove = (e: MouseEvent) => {
        if (!isDragging) {
            return
        }
        if (!elem.isConnected) {
            isDragging = false
            return
        }
        const dx = e.clientX - startMouseX
        const dy = e.clientY - startMouseY
        elem.style.left = `${startLeft + dx}px`
        elem.style.top = `${startTop + dy}px`
    }

    const onMouseUp = () => {
        if (!isDragging) {
            return
        }
        isDragging = false
    }

    elem.addEventListener('mousedown', onMouseDown)
    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
}
