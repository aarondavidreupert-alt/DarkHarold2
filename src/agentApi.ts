// Agent API — `window.dh2agent`: lets a scripted player (an LLM agent driving the
// browser, or a human in DevTools) read the game state as a player sees it and act
// through the same code paths as the mouse and keyboard. DH2 addition, no CE
// counterpart. Enabled with `#agent` in the URL (play.html#agent) or `Config.engine.debug`.
//
// Fair play: observe() reports what the screen shows — nearby visible objects, the
// HUD numbers, the message log, the dialogue window, hit chances as the combat
// cursor shows them. It never reports GVARs/LVARs, script internals, hidden objects
// or enemy HP (FO2 shows only the "almost dead" style descriptions on examine).
//
// Saves: save(name) writes a normal save to the game's IndexedDB (it shows up in the
// in-game Load screen); exportSave(id) PUTs that record to /agent_saves/<name>.json,
// which agent/server.py writes to disk. importSave(file) reads one back into IndexedDB.

import { Config } from './config.js'
import { heart } from './heart.js'
import { centerCamera } from './renderer.js'
import { hexDistance, hexNeighbors, hexToScreen, Point } from './geometry.js'
import { blockingMap } from './map/pathfinder.js'
import { walkBorderBounds } from './render/camera.js'
import globalState from './globalState.js'
import { Critter, Obj } from './object.js'
import { playerUse } from './playerUse.js'
import { beginUseItemOn, usePendingItemOn } from './useItemOn.js'
import { getSave, putSave, saveMetaList, save as gameSave, load as gameLoad, deleteSave, SaveGame } from './saveload.js'
import { Skills, SKILL_NAMES } from './skills.js'
import { UIMode } from './uiMode.js'
import { uiState } from './state/uiState.js'
import { hideMainMenu } from './uiMainMenu.js'
import { setGameMovieSkipAll } from './gameMovie.js'
import { performObjectAction } from './uiContextMenu.js'
import { elevatorFloors } from './uiElevator.js'
import { invenWield, invenUnwield, scriptHand } from './inventoryWield.js'
import { uiDrawWeapon } from './hudRefresh.js'
import {
    getWorldmapPlayer,
    areaCenter,
    subTileVisitedState,
    withinArea,
    partyInitWalking,
} from './worldmap/Worldmap.js'

const VIEW_RADIUS = 22 // hexes — roughly what fits on the 640x380 iso view around the player

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

function modeName(): string {
    return UIMode[globalState.uiMode] ?? String(globalState.uiMode)
}

function textOf(id: string): string {
    const el = document.getElementById(id)
    return el ? (el.textContent ?? '').replace(/\s+/g, ' ').trim() : ''
}

function messageLog(n: number): string[] {
    const items = Array.from(document.querySelectorAll('#displayLog li'))
    return items
        .slice(-n)
        .map((li) => (li.textContent ?? '').trim())
        .filter(Boolean)
}

function dialogueOptions(): HTMLElement[] {
    const area = document.getElementById('dialogueBoxTextArea')
    return area ? (Array.from(area.children) as HTMLElement[]) : []
}

function byUid(uid: number): Obj | null {
    const objs = globalState.gMap?.getObjects() ?? []
    return objs.find((o: Obj) => o.uid === uid) ?? null
}

function healthWord(c: Critter): string | undefined {
    // CE obj_examine: the dude sees a coarse health description, not numbers
    const hp = c.getStat('HP'),
        max = c.getStat('Max HP') || hp || 1
    if (c.dead) {
        return 'dead'
    }
    const f = hp / max
    return f >= 1
        ? 'unhurt'
        : f >= 0.75
          ? 'slightly wounded'
          : f >= 0.5
            ? 'wounded'
            : f >= 0.25
              ? 'seriously wounded'
              : 'almost dead'
}

function describeObj(o: Obj): Record<string, unknown> {
    const p = globalState.player!
    const d: Record<string, unknown> = {
        uid: o.uid,
        type: o.type,
        name: o.name || o.subtype || o.type,
        pos: [o.position.x, o.position.y],
        dist: hexDistance(p.position, o.position),
    }
    if (o.type === 'critter') {
        const c = o as Critter
        d.health = healthWord(c)
        if (globalState.gParty?.isPartyMember(c)) {
            d.party = true
        }
        if (c._script?.talk_p_proc !== undefined && !c.dead) {
            d.talk = true
        }
        if (globalState.inCombat && !c.dead && c !== p) {
            try {
                d.hitChance = globalState.combat!.getHitChance(p, c, 'torso')
            } catch {
                /* no weapon state */
            }
        }
    } else if (o.type === 'item') {
        if (o.amount > 1) {
            d.amount = o.amount
        }
    } else if (o.type === 'scenery') {
        if (o.subtype === 'door') {
            d.door = o.open ? 'open' : o.locked ? 'locked' : 'closed'
        }
        if (o.subtype) {
            d.subtype = o.subtype
        }
    } else if (o.type === 'misc' && o.extra?.exitMapID !== undefined) {
        const e = o.extra
        d.exit = { toMap: e.exitMapID, elevation: e.exitElevation, tile: e.exitTileNum }
    }
    return d
}

function isInteresting(o: Obj): boolean {
    if (o === globalState.player || o.visible === false) {
        return false
    }
    if (o.type === 'critter' || o.type === 'item') {
        return true
    }
    if (o.type === 'misc') {
        return o.extra?.exitMapID !== undefined
    }
    if (o.type === 'scenery') {
        return !!(
            o._script ||
            o.subtype === 'door' ||
            o.subtype === 'ladder' ||
            o.subtype === 'stairs' ||
            o.subtype === 'elevator' ||
            o.inventory?.length
        )
    }
    return false
}

/** What the player sees right now. `radius` limits the object list (hexes). */
function observe(opts: { radius?: number; log?: number } = {}): Record<string, unknown> {
    const p = globalState.player
    const out: Record<string, unknown> = {
        mode: modeName(),
        loading: !!globalState.isLoading,
        inCombat: !!globalState.inCombat,
    }
    if (!p || !globalState.gMap) {
        return out
    }
    const r = opts.radius ?? VIEW_RADIUS
    const cond = p as unknown as Record<string, unknown>
    out.map = { name: globalState.gMap.name, elevation: globalState.currentElevation }
    out.player = {
        name: p.name,
        pos: [p.position.x, p.position.y],
        facing: p.orientation,
        hp: p.getStat('HP'),
        maxHp: p.getStat('Max HP'),
        ac: p.getStat('AC') + p.getArmorAC(), // as the character sheet (CE critterGetStat with the armor)
        level: p.stats.get('Level'),
        xp: p.stats.get('Experience'),
        weapon: p.equippedWeapon?.name ?? 'unarmed',
        activeHand: p.activeHand,
        // both hands, as the HUD's item button swaps them: scripts check either hand for a
        // drawn weapon (Broken Hills' Steve: "Put your weapons away"), not only the active one
        hands: {
            left: (p.leftHand as Obj | undefined)?.name ?? null,
            right: (p.rightHand as Obj | undefined)?.name ?? null,
        },
        anim: p.anim,
        sneaking: !!p.isSneaking,
        conditions: [
            'crippledLeftArm',
            'crippledRightArm',
            'crippledLeftLeg',
            'crippledRightLeg',
            'isBlinded',
            'poisonLevel',
            'radiationLevel',
        ]
            .filter((k) => cond[k])
            .map((k) => `${k}${typeof cond[k] === 'number' ? '=' + cond[k] : ''}`),
        pendingPerk: !!p.pendingPerkPick,
        // CE characterEditorUpdateLevel: a level's skill points and perk are handed out when
        // the character screen opens — 'open the character screen' until then
        levelUp:
            (p.stats.getBase('Level') > (p.editorLastLevel ?? 1) && 'open the character screen') ||
            (p.skills.skillPoints > 0 && `${p.skills.skillPoints} skill points to spend`) ||
            (p.pendingPerkPick && 'a perk to pick') ||
            null,
    }
    if (globalState.inCombat && globalState.combat) {
        const c = globalState.combat
        out.combat = {
            playerTurn: !!c.inPlayerTurn,
            ap: p.AP?.getAvailableCombatAP(),
            moveAp: p.AP?.getAvailableMoveAP(),
            combatants: c.combatants
                .filter(
                    (x: Critter) =>
                        !x.dead && x !== p && x.visible !== false && hexDistance(p.position, x.position) <= r,
                )
                .map((x: Critter) => x.uid),
        }
    }
    const near = (globalState.gMap.getObjects() as Obj[])
        .filter((o) => isInteresting(o) && hexDistance(p.position, o.position) <= r)
        .sort((a, b) => hexDistance(p.position, a.position) - hexDistance(p.position, b.position))
    // An exit is a row of exit-grid hexes: report the nearest hex of each destination once.
    const exits = new Map<string, Record<string, unknown>>()
    const objects: Record<string, unknown>[] = []
    for (const o of near) {
        const e = o.extra
        if (o.type === 'misc' && e?.exitMapID !== undefined) {
            const k = `${e.exitMapID}/${e.exitElevation}`
            const seen = exits.get(k)
            if (seen) {
                seen.hexes = (seen.hexes as number) + 1
                continue
            }
            const d = describeObj(o)
            d.hexes = 1
            exits.set(k, d)
            objects.push(d)
        } else {
            objects.push(describeObj(o))
        }
    }
    out.objects = objects
    out.log = messageLog(opts.log ?? 8)
    // floating text over critters' heads (barks such as "Please fix the well."): on screen, not in the log
    const floats = (uiState.floatMessages ?? [])
        .filter((f) => !f.obj || !p || hexDistance(f.obj.position, p.position) <= r)
        .map((f) => `${f.obj?.name ?? '?'}: ${f.msg}`)
    if (floats.length) {
        out.floats = floats
    }
    if (globalState.uiMode === UIMode.loot) {
        // the loot window's item slots (ui_loot.ts drawInventory: img title + amount text)
        const slots = (id: string) =>
            Array.from(document.querySelectorAll(`#${id} img`)).map((img) => {
                const amount = (img.parentElement?.textContent ?? '').trim()
                return (
                    (img.getAttribute('title') ?? '?') +
                    (amount && amount !== '1' && amount !== 'x1' ? ` x${amount.replace(/^x/, '')}` : '')
                )
            })
        out.loot = { container: slots('lootBoxRight'), mine: slots('lootBoxLeft') }
    }
    const pop = openPopup()
    if (pop) {
        out.popup = pop
    }
    if (uiState.gameUIDisabled) {
        out.inputDisabled = true // a scripted scene runs: CE gameUiDisable
    }
    if (globalState.uiMode === UIMode.dialogue) {
        out.dialogue = {
            reply: textOf('dialogueBoxReply'),
            options: dialogueOptions().map((el, i) => `${i}: ${(el.textContent ?? '').replace(/^[-•]\s*/, '').trim()}`),
        }
    }
    return out
}

function inventory(): Record<string, unknown> {
    const p = globalState.player!
    return {
        armor: p.armor?.name ?? null,
        leftHand: p.leftHand?.name ?? null,
        rightHand: p.rightHand?.name ?? null,
        items: p.inventory.map((o: Obj) => ({
            uid: o.uid,
            name: o.name,
            subtype: o.subtype,
            amount: o.amount ?? 1,
        })),
    }
}

function stats(): Record<string, unknown> {
    const p = globalState.player!
    const special = ['STR', 'PER', 'END', 'CHA', 'INT', 'AGI', 'LUK']
    return {
        special: Object.fromEntries(special.map((s) => [s, p.getStat(s)])),
        skills: Object.fromEntries(SKILL_NAMES.map((s: string) => [s, p.getSkill(s)])),
        traits: p.traits.slice(),
        perks: p.perks.slice(),
    }
}

// A hidden tab gets no requestAnimationFrame, so the game would stand still while an
// agent drives it from a background browser pane. When the rAF loop has not ticked
// for a while, step the engine by hand (as the story crawler's stepEngine does).
function rafStalled(): boolean {
    return heart._lastTick !== undefined && performance.now() - heart._lastTick > 250 && !heart.paused
}

function pump(frames = 8): void {
    if (!rafStalled()) {
        return
    }
    const dt = (heart._targetTickTime ?? 33) + 1
    for (let i = 0; i < frames; i++) {
        heart._stepOnly((heart._lastTick ?? 0) + dt)
    }
}

// A macrotask without setTimeout: a hidden tab clamps timers to one a second (Chrome's
// intensive throttling: one a minute), so settle()'s loop of sleep(0) took its whole 15 s
// timeout per action in a background pane. MessageChannel messages are not throttled.
const yieldChannel = new MessageChannel()
const yieldQueue: (() => void)[] = []
yieldChannel.port1.onmessage = () => yieldQueue.shift()?.()
function yieldNow(): Promise<void> {
    return new Promise<void>((r) => {
        yieldQueue.push(r)
        yieldChannel.port2.postMessage(0)
    })
}

// A window behind others still gets requestAnimationFrame, but seldom (each frame ~200 ms
// apart): the game ran at a fifth of its speed while the agent waited (a scripted scene took
// minutes). Step the frames the slow loop missed, up to now — never ahead of the clock, so
// the next rAF frame sees dt 0.
let caughtUp = 0
function catchUp(): void {
    const last = heart._lastTick
    const dt = heart._targetTickTime ?? 33
    if (last === undefined || heart.paused || performance.now() - last < 2 * dt) {
        return
    }
    const now = performance.now()
    for (let t = last + dt; t <= now; t += dt) {
        heart._stepOnly(t)
        caughtUp++
    }
}

async function tick(ms: number): Promise<void> {
    if (rafStalled()) {
        pump(Math.max(1, Math.round(ms / 33)))
        await yieldNow()
    } else {
        // not setTimeout: a pane behind other windows throttles timers even when not
        // document.hidden (each 100 ms wait took about 5 s)
        const end = performance.now() + ms
        while (performance.now() < end) {
            await yieldNow()
            catchUp()
        }
    }
}

/** Resolves once the player stands still and no animation/script is running (or timeout). */
// The last settle(): how long, how many polls, why it ended (agent timing diagnostics)
let lastSettle: Record<string, unknown> = {}

async function settle(timeoutMs = 15000): Promise<Record<string, unknown>> {
    const t0 = performance.now()
    const caught0 = caughtUp
    await tick(120)
    let still = 0
    let polls = 0
    let why = 'timeout'
    while (performance.now() - t0 < timeoutMs) {
        polls++
        const p = globalState.player
        const busy =
            globalState.isLoading ||
            (p && p.inAnim()) ||
            (globalState.inCombat && globalState.combat && !globalState.combat.inPlayerTurn)
        still = busy ? 0 : still + 1
        // a screen over the map (loot, dialogue, barter, inventory, a popup box): the game
        // waits for the player, there is nothing to settle. The dude's use animation opened
        // the loot screen at its action frame and stays unfinished while it is up (it held
        // every container open for the whole 15 s timeout)
        const m = globalState.uiMode
        if (!globalState.isLoading && (m !== UIMode.none || openPopup())) {
            why = 'screen'
            break
        }
        if (still >= 3) {
            why = 'still'
            break
        }
        await tick(100)
    }
    lastSettle = {
        ms: Math.round(performance.now() - t0),
        polls,
        why,
        stalled: rafStalled(),
        hidden: document.hidden,
        // frames the agent stepped because the window's frame loop ran slow (behind other windows)
        caughtUp: caughtUp - caught0,
        anim: globalState.player?.inAnim() ?? null,
    }
    // Scroll the view to the player, as a human would before the next move (screenshots)
    if (globalState.player && !globalState.isLoading) {
        centerCamera(globalState.player.position)
    }
    // every action reports how its wait ended: 'still' (the player stands), 'screen' (a
    // screen or box waits for input) or 'timeout' (something still runs)
    return { ...observe(), settled: { why, ms: lastSettle.ms } }
}

function act(fn: () => void, timeoutMs?: number): Promise<Record<string, unknown>> {
    try {
        fn()
    } catch (e) {
        return Promise.resolve({ error: String(e), ...observe() })
    }
    return settle(timeoutMs)
}

// A modal box on screen: a uiDialog box (alert, yes/no, text input — uiDialog.ts marks its overlay with
// the message and its buttons with their labels) or the barter / inventory amount box (uiBarter/swap.ts).
function openPopup(): { text: string; buttons: string[] } | null {
    const boxes = Array.from(document.querySelectorAll<HTMLElement>('[data-dialog]')).filter((el) => el.isConnected)
    const box = boxes[boxes.length - 1]
    if (box) {
        const buttons = Array.from(box.querySelectorAll<HTMLElement>('[data-button]')).map((b) => b.dataset.button!)
        return { text: box.dataset.dialog ?? '', buttons }
    }
    const mult = document.getElementById('moveMultOverlay')
    if (mult && mult.offsetParent !== null && getComputedStyle(mult).visibility !== 'hidden') {
        return { text: 'move how many?', buttons: ['moveMultAllBtn', 'moveMultDoneBtn', 'moveMultCancelBtn'] }
    }
    return null
}

/** Click a button of the open popup by its label ('YES', 'DONE' …) or, for the amount box, its id. */
function popup(label: string): Promise<Record<string, unknown>> {
    const box = Array.from(document.querySelectorAll<HTMLElement>('[data-dialog]')).pop()
    const btn =
        box?.querySelector<HTMLElement>(`[data-button="${CSS.escape(label)}"]`) ??
        (openPopup() ? document.getElementById(label) : null)
    if (!btn) {
        return Promise.resolve({ error: `no popup button ${label}`, ...observe() })
    }
    return act(() => btn.click())
}

// A player can't click the map or open Load while a dialogue, barter or a popup box is up (CE
// gdialog.cc and dbox.cc run their own input loops); scripts' dialogue nodes would be skipped or run
// against the reloaded state, and a box left open keeps uiMode on dialog.
function busy(loading = false): Record<string, unknown> | null {
    const m = globalState.uiMode
    // CE gameUiDisable (a scripted scene, e.g. ecbdygrd's): the map ignores the player's clicks
    // and keys until the script calls game_ui_enable — leaving the map early strands the flag
    if (uiState.gameUIDisabled && !loading) {
        return { error: 'the game has disabled input (a scripted scene): settle() and wait', ...observe() }
    }
    if (openPopup() || m === UIMode.dialog) {
        return { error: 'popup open: answer it with popup(label) first', ...observe() }
    }
    return m === UIMode.dialogue || m === UIMode.barter
        ? { error: 'dialogue open: choose an option first', ...observe() }
        : null
}

async function walk(x: number, y: number): Promise<Record<string, unknown>> {
    const b = busy()
    if (b) {
        return b
    }
    const o = await act(() => playerUse(null, { hex: { x, y } }))
    const pos = globalState.player?.position
    return { reached: !!pos && pos.x === x && pos.y === y, ...o }
}

/**
 * ASCII map of the hexes around the player (rows = y, columns = x, x falling to the
 * right so the picture is roughly the screen turned 30°). Only what the screen shows:
 * '@' you, '.' reachable floor, '#' blocked, ' ' not reachable from here, 'E' exit,
 * 'D' door, 'i' item, a-z critters / usable scenery (listed in `legend` with uids).
 */
function minimap(radius = 12): {
    rows: string[]
    legend: Record<string, string>
    xRange: [number, number]
    yRange: [number, number]
} {
    const p = globalState.player!
    const W = 200
    const { block } = blockingMap(p, globalState.currentElevation)
    const reach = new Set<number>([p.position.y * W + p.position.x])
    const queue: Point[] = [p.position]
    while (queue.length) {
        const c = queue.shift()!
        for (const n of hexNeighbors(c)) {
            const k = n.y * W + n.x
            if (n.x < 0 || n.y < 0 || n.x >= W || n.y >= W || reach.has(k) || block.has(k)) {
                continue
            }
            if (hexDistance(p.position, n) > radius + 4) {
                continue
            }
            reach.add(k)
            queue.push(n)
        }
    }
    const marks = new Map<number, string>()
    const legend: Record<string, string> = {}
    let letter = 0
    for (const o of globalState.gMap!.getObjects() as Obj[]) {
        if (!isInteresting(o) || hexDistance(p.position, o.position) > radius) {
            continue
        }
        const k = o.position.y * W + o.position.x
        const e = o.extra
        if (o.type === 'misc' && e?.exitMapID !== undefined) {
            marks.set(k, 'E')
            continue
        }
        if (o.type === 'scenery' && o.subtype === 'door') {
            marks.set(k, 'D')
            legend.D = (legend.D ? legend.D + ', ' : '') + `door ${o.uid}`
            continue
        }
        if (o.type === 'item') {
            marks.set(k, 'i')
            legend.i = (legend.i ? legend.i + ', ' : '') + `${o.name} ${o.uid}`
            continue
        }
        if (o.type === 'critter' && (o as Critter).dead) {
            marks.set(k, 'x')
            continue
        }
        // letters for critters/scenery, skipping the ones that mark items and corpses
        while (letter < 26 && 'ix'.includes(String.fromCharCode(97 + letter))) {
            letter++
        }
        if (letter >= 26) {
            continue
        }
        const ch = String.fromCharCode(97 + letter++)
        marks.set(k, ch)
        legend[ch] = `${o.name || o.subtype || o.type} ${o.uid}`
    }
    const rows: string[] = []
    for (let y = p.position.y - radius; y <= p.position.y + radius; y++) {
        let row = ''
        for (let x = p.position.x + radius; x >= p.position.x - radius; x--) {
            const k = y * W + x
            if (x === p.position.x && y === p.position.y) {
                row += '@'
            } else if (marks.has(k)) {
                row += marks.get(k)
            } else if (block.has(k)) {
                row += '#'
            } else if (reach.has(k)) {
                row += '.'
            } else {
                row += ' '
            }
        }
        rows.push(row)
    }
    return {
        rows,
        legend,
        xRange: [p.position.x + radius, p.position.x - radius],
        yRange: [p.position.y - radius, p.position.y + radius],
    }
}

/** Use / talk to / open / pick up / (in combat) attack the object with this uid. */
function use(uid: number): Promise<Record<string, unknown>> {
    const o = byUid(uid)
    if (!o) {
        return Promise.resolve({ error: `no object ${uid}` })
    }
    const b = busy()
    if (b) {
        return Promise.resolve(b)
    }
    return act(() => playerUse(o))
}

// The agent's route planner: a breadth-first search over the whole elevation on the blocking
// the path finder and minimap() use, with doors passable and critters ignored (they move).
// DH2 agent tool — CE pathfinderFindPath stops after 2000 nodes and treats a closed door as a
// wall for the dude, so a click far away or behind a door gets no path, and an agent walking
// by clicks stood around guessing waypoints.
interface RouteDoor {
    uid: number
    pos: [number, number]
    open: boolean
    locked: boolean
    step: number
}

function planRoute(to: Point, blockCritters = false): { path: Point[]; doors: RouteDoor[] } | null {
    const p = globalState.player
    if (!p) {
        return null
    }
    const W = 200
    const elevation = globalState.currentElevation
    const { block } = blockingMap(p, elevation)
    const doorAt = new Map<number, Obj>()
    for (const o of globalState.gMap!.getObjects(elevation) as Obj[]) {
        if (o.type === 'scenery' && o.subtype === 'door' && o.position) {
            doorAt.set(o.position.y * W + o.position.x, o)
        }
    }
    // [dh2] walk_limit: no step from inside the black map border to outside it (pathfinder.ts)
    const border = Config.ui.walkLimitToBorder ? walkBorderBounds() : null
    const inside = (x: number, y: number): boolean => {
        if (!border) {
            return true
        }
        const s = hexToScreen(x, y)
        return s.x >= border.minX && s.x <= border.maxX && s.y >= border.minY && s.y <= border.maxY
    }
    const start = p.position.y * W + p.position.x
    const goal = to.y * W + to.x
    const parent = new Int32Array(W * W).fill(-1)
    parent[start] = start
    const queue: number[] = [start]
    for (let qi = 0; qi < queue.length && parent[goal] === -1; qi++) {
        const t = queue[qi]
        const c = { x: t % W, y: Math.trunc(t / W) }
        for (const n of hexNeighbors(c)) {
            if (n.x < 0 || n.y < 0 || n.x >= W || n.y >= W) {
                continue
            }
            const k = n.y * W + n.x
            if (parent[k] !== -1) {
                continue
            }
            const o = block.get(k)
            if (o && k !== goal && !doorAt.has(k) && (blockCritters || o.type !== 'critter')) {
                continue
            }
            if (border && inside(c.x, c.y) && !inside(n.x, n.y)) {
                continue
            }
            parent[k] = t
            queue.push(k)
        }
    }
    if (parent[goal] === -1) {
        return null
    }
    const tiles: number[] = []
    for (let t = goal; t !== start; t = parent[t]) {
        tiles.push(t)
    }
    tiles.push(start)
    tiles.reverse()
    const path = tiles.map((t) => ({ x: t % W, y: Math.trunc(t / W) }))
    const doors: RouteDoor[] = []
    tiles.forEach((t, step) => {
        const d = doorAt.get(t)
        if (d) {
            doors.push({ uid: d.uid, pos: [d.position.x, d.position.y], open: !!d.open, locked: !!d.locked, step })
        }
    })
    return { path, doors }
}

function routeTarget(a: number, b?: number): { to: Point; obj: Obj | null } | { error: string } {
    if (b === undefined) {
        const o = byUid(a)
        return o ? { to: o.position, obj: o } : { error: `no object ${a}` }
    }
    return { to: { x: a, y: b }, obj: null }
}

/** The route to a hex (`route(x, y)`) or an object (`route(uid)`) without moving: its length
 *  and the doors on it, closed or locked ones included. */
function route(a: number, b?: number): Record<string, unknown> {
    const t = routeTarget(a, b)
    if ('error' in t) {
        return t
    }
    const r = planRoute(t.to)
    if (!r) {
        return { error: 'no route (walls all round, or another elevation)' }
    }
    const lockedDoor = r.doors.find((d) => !d.open && d.locked) ?? null
    return { steps: r.path.length - 1, doors: r.doors, lockedDoor }
}

/** Walk to a hex or next to an object along route(): long walks in stretches the game's path
 *  finder takes, closed doors opened on the way. Stops at a locked door (`blockedBy`), when a
 *  dialogue, combat or another map interrupts, or when the walk stops getting closer. */
async function goto(a: number, b?: number, maxStretches = 40): Promise<Record<string, unknown>> {
    const t0 = routeTarget(a, b)
    if ('error' in t0) {
        return t0
    }
    // An object no route reaches (an elevator stub in the wall, a terminal behind a counter):
    // the nearest hex within two of it that a route reaches instead (CE uses objects from the
    // next hex; the caller sees `near`).
    if (t0.obj && !planRoute(t0.to)) {
        const here = globalState.player!.position
        const ring = [...hexNeighbors(t0.to), ...hexNeighbors(t0.to).flatMap((n) => hexNeighbors(n))]
            .filter((h, i, all) => all.findIndex((q) => q.x === h.x && q.y === h.y) === i)
            .filter((h) => !(h.x === t0.to.x && h.y === t0.to.y))
            .sort(
                (x, y) => hexDistance(x, t0.to) - hexDistance(y, t0.to) || hexDistance(x, here) - hexDistance(y, here),
            )
        const alt = ring.find(
            (h) =>
                planRoute(h) !== null &&
                !blockingMap(globalState.player!, globalState.currentElevation).block.has(h.y * 200 + h.x),
        )
        if (!alt) {
            return { error: 'no route', ...observe() }
        }
        const r = await goto(alt.x, alt.y, maxStretches)
        return r.arrived ? { ...r, near: hexDistance(alt, t0.to) } : r
    }
    const map0 = `${globalState.gMap?.name}/${globalState.currentElevation}`
    let stuck = 0
    const triedLocked = new Set<number>()
    for (let i = 0; i < maxStretches; i++) {
        const blocked = busy()
        if (blocked) {
            return blocked
        }
        if (globalState.inCombat) {
            return { stopped: 'combat', ...observe() }
        }
        if (`${globalState.gMap?.name}/${globalState.currentElevation}` !== map0) {
            return { stopped: 'map changed', ...observe() }
        }
        const t = routeTarget(a, b) as { to: Point; obj: Obj | null }
        const here = globalState.player!.position
        if (t.obj ? hexDistance(here, t.to) <= 1 : here.x === t.to.x && here.y === t.to.y) {
            return { arrived: true, ...observe() }
        }
        const r = planRoute(t.to)
        if (!r) {
            return { error: 'no route', ...observe() }
        }
        // an object's own hex is the goal of the search; stop next to it
        const last = t.obj ? r.path.length - 2 : r.path.length - 1
        const door = r.doors.find((d) => !d.open && d.step <= last)
        const end = door ? door.step - 1 : last
        if (end <= 0 && door) {
            // a locked door may open on use: a script's use_p_proc (Vault City's gate VIEntDor
            // opens from inside, a guard's door for a citizen) — try once, then report it
            if (door.locked && triedLocked.has(door.uid)) {
                return { blockedBy: door, ...observe() }
            }
            if (door.locked) {
                triedLocked.add(door.uid)
                await use(door.uid)
                if (!byUid(door.uid)?.open) {
                    return { blockedBy: { ...door, tried: 'use' }, ...observe() }
                }
                continue
            }
            await use(door.uid)
            if (!byUid(door.uid)?.open) {
                return { error: `door ${door.uid} did not open`, blockedBy: door, ...observe() }
            }
            continue
        }
        let moved = false
        for (const len of [16, 8, 3]) {
            const w = r.path[Math.min(end, len)]
            await walk(w.x, w.y)
            const now = globalState.player!.position
            if (now.x !== here.x || now.y !== here.y) {
                moved = true
                break
            }
            if (globalState.uiMode !== UIMode.none) {
                break
            }
        }
        if (!moved) {
            if (globalState.uiMode !== UIMode.none) {
                return { stopped: modeName(), ...observe() }
            }
            // A critter in a doorway or corridor blocks the walk (CE _obj_blocking_at: critters
            // block the dude's path too). Next to it: push it aside, as the action menu's Push
            // (CE actions.cc actionPush — companions and most NPCs). Else around all critters if
            // there is a way, else two hexes aside so a companion follows and clears the way.
            const critters = (globalState.gMap!.getObjects() as Obj[]).filter(
                (c) => c.type === 'critter' && c !== globalState.player && !(c as Critter).dead,
            )
            const blocker = r.path
                .slice(1, 5)
                .map((h) => critters.find((m) => m.position.x === h.x && m.position.y === h.y))
                .find((m) => m !== undefined)
            if (blocker && stuck < 3) {
                stuck++
                if (hexDistance(here, blocker.position) <= 1) {
                    await act(() => performObjectAction(blocker, 'push'))
                    const after = blocker.position
                    if (!r.path.slice(1, 5).some((q) => q.x === after.x && q.y === after.y)) {
                        continue
                    }
                }
                const alt = planRoute(t.to, true)
                const side = hexNeighbors(here)
                    .flatMap((n) => hexNeighbors(n))
                    .find(
                        (h) =>
                            hexDistance(h, here) === 2 &&
                            !r.path.slice(0, 6).some((q) => q.x === h.x && q.y === h.y) &&
                            globalState.gMap!.recalcPath(here, h).length > 0,
                    )
                const w = alt ? alt.path[Math.min(alt.path.length - 1, 8)] : side
                if (w) {
                    await walk(w.x, w.y)
                }
                continue
            }
            if (++stuck >= 2) {
                return {
                    error: 'stuck: the walk does not get closer',
                    at: here,
                    next: r.path[1],
                    blocker: blocker ? { uid: blocker.uid, name: blocker.name } : null,
                    ...observe(),
                }
            }
        } else {
            stuck = 0
        }
    }
    return { error: 'gave up after maxStretches', ...observe() }
}

/** Ride an elevator on this elevation to `level` (an elevation of this map) or, with `mapID`,
 *  to that map's floor: walks onto the elevator's spatial (opening its door on the way, as a
 *  click inside it does), then presses the floor's button on the panel (CE elevator.cc). */
async function elevator(level: number, mapID?: number): Promise<Record<string, unknown>> {
    const blocked = busy()
    if (blocked) {
        return blocked
    }
    const el = globalState.currentElevation
    const here = globalState.player!.position
    const spatials = ((globalState.gMap!.getSpatials(el) ?? []) as { position?: Point; script?: string }[])
        .filter((sp) => sp.position && /elev/i.test(sp.script ?? ''))
        .sort((x, y) => hexDistance(x.position!, here) - hexDistance(y.position!, here))
    const sp = spatials.find((x) => planRoute(x.position!) !== null)
    if (!sp) {
        return { error: spatials.length ? 'no route to the elevator' : 'no elevator on this elevation', ...observe() }
    }
    if (!elevatorFloors()) {
        const g = await goto(sp.position!.x, sp.position!.y)
        if (!g.arrived && !elevatorFloors()) {
            return { error: 'did not reach the elevator', goto: g.error ?? g.stopped ?? g.blockedBy, ...observe() }
        }
        for (let i = 0; i < 20 && !elevatorFloors(); i++) {
            await tick(100)
        }
    }
    const floors = elevatorFloors()
    if (!floors) {
        return { error: 'the elevator panel did not open', ...observe() }
    }
    const map = mapID ?? globalState.gMap!.mapID
    const idx = floors.findIndex((f) => f.mapID === map && f.level === level)
    if (idx < 0) {
        return { error: `no floor ${level}${mapID !== undefined ? ' on map ' + mapID : ''}`, floors, ...observe() }
    }
    document.getElementById('elevatorButton' + (idx + 1))!.click()
    const t0 = performance.now()
    while (performance.now() - t0 < 20000 && (globalState.isLoading || globalState.currentElevation !== level)) {
        await tick(100)
    }
    return settle()
}

/** Push a critter one hex aside — the action menu's Push (CE actions.cc actionPush: party
 *  members and NPCs whose script allows it). */
function push(uid: number): Promise<Record<string, unknown>> {
    const blocked = busy()
    if (blocked) {
        return Promise.resolve(blocked)
    }
    const o = byUid(uid)
    if (!o || o.type !== 'critter') {
        return Promise.resolve({ error: `no critter ${uid}` })
    }
    return act(() => performObjectAction(o, 'push'))
}

/** Use an inventory item on an object (a key on a door, rope on a well…): the use crosshair
 *  on that item, then a click on the target (CE game_mouse.cc, actions.cc
 *  _action_use_an_item_on_object: walks next to it first). */
function useItemOn(itemUid: number, targetUid: number): Promise<Record<string, unknown>> {
    const blocked = busy()
    if (blocked) {
        return Promise.resolve(blocked)
    }
    const item = invItem(itemUid)
    const target = byUid(targetUid)
    if (!item || !target) {
        return Promise.resolve({ error: !item ? `no inventory item ${itemUid}` : `no object ${targetUid}` })
    }
    return act(() => {
        beginUseItemOn(item)
        usePendingItemOn(target)
    })
}

function clickId(id: string): Promise<Record<string, unknown>> {
    const el = document.getElementById(id)
    if (!el) {
        return Promise.resolve({ error: `no element #${id}` })
    }
    return act(() => el.click())
}

function invItem(uid: number): Obj | null {
    return globalState.player?.inventory.find((o: Obj) => o.uid === uid) ?? null
}

/** Use an inventory item on yourself, as the inventory's Use action (ui_inventory/panel.ts):
 *  drugs, books, explosives (opens the timer dialog — answer it with timerDone()). */
function useItem(uid: number): Promise<Record<string, unknown>> {
    const blocked = busy()
    if (blocked) {
        return Promise.resolve(blocked)
    }
    const o = invItem(uid)
    if (!o) {
        return Promise.resolve({ error: `no inventory item ${uid}` })
    }
    // The player opens the inventory to use an item: in combat that costs 4 AP (2 with Quick Pockets),
    // refused with too few (CE inventory.cc inventoryOpen; uiInventory/panel.ts showInventory)
    const p = globalState.player!
    if (globalState.inCombat && p.AP) {
        const cost = Math.max(0, 4 - 2 * (p.hasPerk('Quick Pockets') ? 1 : 0))
        if (cost > p.AP.getAvailableCombatAP()) {
            return Promise.resolve({ error: 'not enough action points to use the inventory', ...observe() })
        }
        p.AP.subtractCombatAP(cost)
    }
    return act(() => {
        o.use(p)
    })
}

/** Drop an inventory item at your feet (the inventory's Drop action). */
function drop(uid: number): Promise<Record<string, unknown>> {
    const blocked = busy()
    if (blocked) {
        return Promise.resolve(blocked)
    }
    const o = invItem(uid)
    if (!o) {
        return Promise.resolve({ error: `no inventory item ${uid}` })
    }
    return act(() => {
        o.drop(globalState.player!)
    })
}

/** Confirm the timer / quantity dialog (ui_barter/swap.ts uiGetTimer, uiGetAmount). */
function timerDone(): Promise<Record<string, unknown>> {
    return clickId('moveMultDoneBtn')
}

/** Pick up an item from the ground (the action menu's Get, ui_contextmenu.ts). */
function pickup(uid: number): Promise<Record<string, unknown>> {
    const blocked = busy()
    if (blocked) {
        return Promise.resolve(blocked)
    }
    const o = byUid(uid)
    if (!o || o.type !== 'item') {
        return Promise.resolve({ error: `no item ${uid}` })
    }
    return act(() => o.pickup(globalState.player!))
}

/** Examine an object (the action menu's Look, CE _obj_examine: its description_p_proc runs — a
 *  script may roll Perception or set a GVAR there); the lines go to the message log. */
function examine(uid: number): Promise<Record<string, unknown>> {
    const blocked = busy()
    if (blocked) {
        return Promise.resolve(blocked)
    }
    const o = byUid(uid)
    if (!o) {
        return Promise.resolve({ error: `no object ${uid}` })
    }
    return act(() => performObjectAction(o, 'look'))
}

function choose(i: number): Promise<Record<string, unknown>> {
    const opts = dialogueOptions()
    if (globalState.uiMode !== UIMode.dialogue || !opts[i]) {
        return Promise.resolve({ error: `no dialogue option ${i}`, ...observe() })
    }
    return act(() => opts[i].click())
}

function useSkill(skill: string, uid: number): Promise<Record<string, unknown>> {
    const blocked = busy()
    if (blocked) {
        return Promise.resolve(blocked)
    }
    const idx = SKILL_NAMES.findIndex((s: string) => s.toLowerCase() === skill.toLowerCase())
    const o = byUid(uid)
    if (idx < 0) {
        return Promise.resolve({ error: `unknown skill ${skill}; one of ${SKILL_NAMES.join(', ')}` })
    }
    if (!o) {
        return Promise.resolve({ error: `no object ${uid}` })
    }
    return act(() => {
        globalState.skillMode = (idx + 1) as Skills
        globalState.uiMode = UIMode.useSkill
        playerUse(o)
    })
}

/** Press a key as the keyboard would (hotkeys.ts): ' ' ends the turn, 'Enter' ends combat, 'a' starts combat, … */
function key(k: string, mods: { ctrl?: boolean; shift?: boolean } = {}): Promise<Record<string, unknown>> {
    return act(() => {
        const init = { key: k, ctrlKey: !!mods.ctrl, shiftKey: !!mods.shift, bubbles: true, cancelable: true }
        // From the focused element, as a real key press: it bubbles through document (the
        // character screen's and dialog boxes' listeners) up to window (the hotkeys)
        const target = document.activeElement ?? document.body
        target.dispatchEvent(new KeyboardEvent('keydown', init))
        target.dispatchEvent(new KeyboardEvent('keyup', init))
    })
}

function endTurn(): Promise<Record<string, unknown>> {
    if (!globalState.inCombat || !globalState.combat?.inPlayerTurn) {
        return Promise.resolve({ error: 'not your turn', ...observe() })
    }
    // A screen still open (the called-shot window, a box): the player cannot end the turn
    // under it (CE combat.cc calledShotSelectHitLocation runs its own modal input loop, so
    // _combat_input never sees the end-turn key while the window is up); ending it
    // here ran the next turns with the frame loop paused by that screen — combat stood still
    if (globalState.uiMode !== UIMode.none) {
        return Promise.resolve({ error: `a screen is open (${modeName()})`, ...observe() })
    }
    return act(() => globalState.combat!.nextTurn(), 60000)
}

// ─── Saves ────────────────────────────────────────────────────────────────────

// The save index (saveload.ts saveMetaList) and single records: a long game's saves hold
// every visited map each (130 saves of 20–36 MB), and reading all of them to list them or
// to export one crashed the page (out of memory).
async function listSaves(): Promise<{ id?: number; name: string; map: string; when: string }[]> {
    const metas = await new Promise<{ id?: number; name: string; currentMap: string; timestamp: number }[]>((r) =>
        saveMetaList(r),
    )
    return metas
        .map((s) => ({ id: s.id, name: s.name, map: s.currentMap, when: new Date(s.timestamp).toISOString() }))
        .sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
}

function save(name: string, slot = -1): Promise<number> {
    if (globalState.inCombat) {
        return Promise.reject(new Error('cannot save in combat (CE)'))
    }
    // CE worldmap.cc wmWorldMapFunc's input loop has no save key: a save from the world map
    // loaded on the last local map, with the party far away on the world map (AG28)
    if (globalState.uiMode === UIMode.worldMap) {
        return Promise.reject(new Error('cannot save on the world map (CE)'))
    }
    return new Promise((r) => gameSave(name, slot, r))
}

function fileName(name: string): string {
    return name.replace(/[^A-Za-z0-9_.-]+/g, '_').slice(0, 100) + '.json'
}

async function exportSave(id: number): Promise<unknown> {
    const s = await new Promise<SaveGame | null>((r) => getSave(id, r))
    if (!s) {
        throw new Error(`no save ${id}`)
    }
    const res = await fetch(`agent_saves/${fileName(`${s.name}`)}`, { method: 'PUT', body: JSON.stringify(s) })
    return res.json()
}

/** Save to IndexedDB, then export the record to disk. Returns { id, export }. */
async function saveAndExport(name: string): Promise<unknown> {
    const id = await save(name)
    return { id, export: await exportSave(id) }
}

async function exportedSaves(): Promise<unknown> {
    return (await fetch('agent_saves/')).json()
}

/** Read an exported save back into IndexedDB (as a new slot). Returns its id. */
async function importSave(file: string): Promise<number> {
    const res = await fetch(`agent_saves/${file}`)
    if (!res.ok) {
        throw new Error(`cannot read ${file}: ${res.status}`)
    }
    const s: SaveGame = await res.json()
    // the game's own store (saveload.ts putSave): packs the save and fills the save index. Opening
    // the database here at version 1 failed once it was at 2, and the promise never settled.
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`importSave ${file}: timeout`)), 60000)
        putSave(s, (id) => {
            clearTimeout(timer)
            if (id < 0) {
                reject(new Error(`importSave ${file}: not stored`))
            } else {
                resolve(id)
            }
        })
    })
}

async function load(idOrName: number | string): Promise<Record<string, unknown>> {
    const b = busy(true)
    if (b) {
        return b
    }
    // A save's name works too (listSaves); a name gameLoad doesn't know loaded nothing and
    // returned the current state as if it had (AG27).
    let id = idOrName
    if (typeof id === 'string') {
        const name = id
        const hit = (await listSaves()).filter((s) => s.name === name).pop()
        if (hit?.id === undefined) {
            return { error: `no save named ${name}` }
        }
        id = hit.id
    }
    // From the main menu, as its Load Game button does (ui_mainmenu.ts handleButton)
    // Wait for a map load in progress (the main menu's background map): its image
    // callbacks would count into the save's asset counter and the load never ends.
    const t0 = performance.now()
    while (globalState.isLoading && performance.now() - t0 < 30000) {
        await tick(100)
    }
    if (globalState.uiMode === UIMode.mainMenu) {
        hideMainMenu()
    }
    gameLoad(id)
    await sleep(500)
    return settle(60000)
}

// Put an inventory item in the active hand (or wear armor) — what dragging it onto the hand
// slot in the inventory screen does (CE _invenWieldFunc via inventoryWield.ts invenWield).
// Reload afterwards with key('r') (the normal reload of the weapon in hand).
function wield(uid: number): Record<string, unknown> {
    const blocked = busy()
    if (blocked) {
        return blocked
    }
    const p = globalState.player
    const item = p?.inventory.find((o) => o.uid === uid)
    if (!p || !item) {
        return { error: 'not in inventory', ...observe() }
    }
    invenWield(p, item, scriptHand(p))
    uiDrawWeapon()
    return observe()
}

/** Take the item out of a hand back into the inventory (the inventory screen's drag from the
 *  hand slot; CE inventory.cc). `hand`: 'left', 'right' or 'both' (default). */
function unwield(hand: 'left' | 'right' | 'both' = 'both'): Record<string, unknown> {
    const blocked = busy()
    if (blocked) {
        return blocked
    }
    const p = globalState.player
    if (!p) {
        return { error: 'no player' }
    }
    for (const h of hand === 'both' ? (['leftHand', 'rightHand'] as const) : ([`${hand}Hand`] as const)) {
        invenUnwield(p, h)
    }
    uiDrawWeapon()
    return observe()
}

// The world map as the screen shows it: the party marker, its destination, and the places
// drawn on the map (known areas: the circles and labels a player sees).
function worldmap(): Record<string, unknown> {
    const wp = getWorldmapPlayer()
    const areas = Object.values(globalState.mapAreas ?? {})
        // what the screen shows: refreshAreaMarkers draws every known city (CE worldmap.cc
        // wmInterfaceDrawCircleOverlay for state != CITY_STATE_UNKNOWN) and the fog hides the
        // ones on an unknown subtile — a city the party passed near is listed before its first visit
        .filter((a) => a.state === true && subTileVisitedState(a.worldPosition.x, a.worldPosition.y) !== 0)
        .map((a) => ({ id: a.id, name: a.name, center: areaCenter(a), visited: a.visitedState === 2 }))
    return {
        open: globalState.uiMode === UIMode.worldMap,
        party: wp ? { x: Math.round(wp.x), y: Math.round(wp.y) } : null,
        target: wp?.target ?? null,
        here: wp ? (withinArea(wp)?.name ?? null) : null,
        areas,
    }
}

// A click on the world map at (x, y) (Worldmap.ts onclick → partyInitWalking); waits until the
// party stops (arrived, or an encounter / the map took over) or `timeoutMs` passes.
async function worldTravel(x: number, y: number, timeoutMs = 35000): Promise<Record<string, unknown>> {
    if (globalState.uiMode !== UIMode.worldMap) {
        return { error: 'world map not open', ...worldmap() }
    }
    partyInitWalking(Math.trunc(x), Math.trunc(y))
    const t0 = performance.now()
    while (performance.now() - t0 < timeoutMs) {
        await tick(200)
        const wp = getWorldmapPlayer()
        if (globalState.uiMode !== UIMode.worldMap || !wp?.target) {
            break
        }
    }
    if (globalState.uiMode !== UIMode.worldMap) {
        return { left: true, ...(await settle(30000)) }
    }
    return worldmap()
}

export function installAgentApi(): void {
    const api = {
        skipMovies: (on = true) => setGameMovieSkipAll(on),
        lootAll: () => clickId('lootBoxTakeAllButton'),
        lootDone: () => clickId('lootBoxDoneButton'),
        clickId,
        popup,
        useItem,
        useItemOn,
        drop,
        timerDone,
        worldmap,
        worldTravel,
        wield,
        unwield,
        observe,
        minimap,
        inventory,
        stats,
        settle,
        lastSettle: () => lastSettle,
        walk,
        route,
        goto,
        push,
        elevator,
        use,
        pickup,
        examine,
        choose,
        useSkill,
        key,
        endTurn,
        listSaves,
        save,
        exportSave,
        saveAndExport,
        exportedSaves,
        importSave,
        load,
        deleteSave,
        object: (uid: number) => {
            const o = byUid(uid)
            return o ? describeObj(o) : null
        },
        help: () =>
            'observe({radius,log}) minimap(r) inventory() stats() walk(x,y) use(uid) pickup(uid) choose(i) popup(label) useSkill(name,uid) ' +
            'key(k,{ctrl,shift}) endTurn() save(name) saveAndExport(name) listSaves() exportSave(id) ' +
            'exportedSaves() importSave(file) load(id or name) — actions return a promise of observe() after the game settles',
    }
    ;(window as unknown as { dh2agent: typeof api }).dh2agent = api
}

if (typeof window !== 'undefined' && (Config.engine.debug || /(^|[#&])agent(=1)?(&|$)/.test(location.hash))) {
    installAgentApi()
    // Fair play: the spatial-trigger debug labels (Config.ui.showSpatials) name hidden traps
    Config.ui.showSpatials = false
    // play.html#agent&nomovies — an agent cannot watch the movies; skip them all
    if (/(^|[#&])nomovies(&|$)/.test(location.hash)) {
        setGameMovieSkipAll(true)
    }
}
