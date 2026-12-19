// Fallout 1's world map and town map windows (DH1): fallout1-ce worldmap.cc world_map / town_map,
// drawn with the DOM like DH2's world map (uiWorldmap.ts) in a 640 × 480 window at the centre of the
// 800 × 600 stage. One frame of world_map is one turn of the frame loop below (24 a second, the
// exe's own limit while it travels); the travel, the time, the encounters and what the party
// sees are worldmap.cc's (src/worldmap/fo1/rules.ts, travel.ts). uiWorldmap.ts uiWorldMap opens it.

import { world } from '../../state/world.js'
import { uiState } from '../../state/uiState.js'
import { services } from '../../state/services.js'
import { UIMode } from '../../uiMode.js'
import { assetUrl } from '../../modAssets.js'
import { getMessage } from '../../util.js'
import { uiLog } from '../../messageLog.js'
import { dbg } from '../../logger.js'
import { getGlobalVar, setGlobalVar } from '../../globalVars.js'
import * as GameTime from '../../gametime.js'
import { f1WaterDeath, leaveMapForWorldmap, moveClock, queueNextEventTime, queueProcessEvents } from '../../gameTick.js'
import {
    F1_MOVIE_CATHEXP,
    F1_MOVIE_VEXPLD,
    GAME_MOVIE_FADE_IN,
    GAME_MOVIE_FADE_OUT,
    GAME_MOVIE_PAUSE_MUSIC,
    gameMoviePlay,
} from '../../gameMovie.js'
import { F1_GVAR_FIND_WATER_CHIP, F1_GVAR_VAULT_WATER } from '../../fo1/pipboy.js'
import {
    F1_CITY_GVAR,
    F1_ENCOUNTER_TERRAIN,
    F1_RANDOM_MAPS,
    F1_SPECIAL_MAPS,
    F1_TERRAIN,
    F1_TOWN_BUTTON_Y,
    F1_TOWN_COUNT,
    F1_TOWN_HOTSPOTS,
    F1_TOWN_VAULT_13,
    F1_VIEWPORT_MAX_X,
    F1_VIEWPORT_MAX_Y,
    F1_WM_SQUARE,
    f1WalkMask,
} from './tables.js'
import {
    F1_GVAR_COUNTDOWN_TO_DESTRUCTION,
    F1_GVAR_DESTROY_MASTER_4,
    F1_GVAR_DESTROY_MASTER_5,
    F1_GVAR_LOAD_MAP_INDEX,
    F1_GVAR_MASTER_BLOWN,
    F1_GVAR_PLAYER_REPUTATION,
    F1_GVAR_VATS_BLOWN,
    F1_GVAR_VATS_COUNTDOWN,
    F1_GVAR_WORLD_TERRAIN,
    F1TravelLine,
    f1EncounterHappens,
    f1InCity,
    f1SpecialEncounter,
    f1TargetTown,
    f1TownCentre,
    f1TownMapEntrances,
    f1TownMapFile,
    f1UpdateTownStatus,
    f1UpdateVisualArea,
    f1WalkBlocked,
} from './rules.js'
import { f1PartyRestingHeal, f1Roll, f1ScriptJump, f1TimeAdder, f1World } from './travel.js'

/** worldmap.h WorldMapContext: state -1 failed, 0 / 3 the world view, 1 return, 2 enter a town's
 *  entrance (town, section). */
export interface F1MapContext {
    state: number
    town: number
    section: number
}

const FRAME_MS = 1000 / 24
const gvar = (n: number): number => Number(getGlobalVar(n) ?? 0)
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const art = (name: string) => `url('${assetUrl(`art/intrface/${name}.png`)}')`

// --- The window ------------------------------------------------------------------------------

type Input =
    | { kind: 'town'; town: number }
    | { kind: 'toggle' }
    | { kind: 'click' }
    | { kind: 'key'; key: string }
    /** the agent's click at a world position (agentApi.ts): the view scrolled to it first, as a
     *  player scrolls before clicking */
    | { kind: 'clickAt'; x: number; y: number }

interface Ui {
    root: HTMLElement
    win: HTMLElement
    view: HTMLElement // the 450 × 442 viewport
    layer: HTMLElement // the 1400 × 1500 world inside it
    fog: SVGSVGElement
    trail: SVGSVGElement
    loc: HTMLElement
    dest: HTMLElement
    hotspot: HTMLElement
    hover: HTMLElement
    townPic: HTMLElement
    sections: HTMLElement
    labels: HTMLElement[]
    date: HTMLElement
}

let ui: Ui | null = null
let inputs: Input[] = []
let mouseX = -1 // in the window
let mouseY = -1
let edgeX = 0 // the mouse at the screen's edge (worldmap.cc: abs_mouse_x == 0 / width - 1)
let edgeY = 0
let wheelX = 0
let wheelY = 0
let isOpen = false
/** the running world_map call's locals and the town map's entrances, for the agent (agentApi.ts) */
let session: Session | null = null
let townShown: { town: number; entrances: { section: number; name: string }[] } | null = null

function el(parent: HTMLElement, css: string, cls = ''): HTMLElement {
    const e = document.createElement('div')
    e.style.cssText = 'position:absolute;' + css
    if (cls) {
        e.className = cls
    }
    parent.appendChild(e)
    return e
}

function buildUi(): Ui {
    const root = document.createElement('div')
    root.id = 'f1WorldMapContainer'
    root.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;background:black;display:none'
    // after DH2's world map container: the same place in the stacking order (movies paint over it)
    const anchor = document.getElementById('worldMapContainer')
    if (anchor?.parentElement) {
        anchor.parentElement.insertBefore(root, anchor.nextSibling)
    } else {
        document.body.appendChild(root)
    }
    const stage = el(root, '', 'ui-stage')
    const win = el(stage, 'left:80px;top:60px;width:640px;height:480px;overflow:hidden;pointer-events:auto')
    const view = el(win, 'left:22px;top:21px;width:450px;height:442px;overflow:hidden')
    const layer = el(view, 'left:0;top:0;width:1400px;height:1500px;background-repeat:no-repeat')
    layer.style.backgroundImage = art('worldmap')
    const svg = () => {
        const e = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
        e.setAttribute('width', '1400')
        e.setAttribute('height', '1500')
        e.style.cssText = 'position:absolute;left:0;top:0'
        layer.appendChild(e)
        return e
    }
    // the fog as one path per shade: squares side by side in their own elements show seams when
    // the stage is scaled
    const fog = svg()
    const trail = svg()
    const sprite = (name: string, w: number, h: number) =>
        el(layer, `width:${w}px;height:${h}px;display:none;background-image:${art(name)}`)
    const loc = sprite('wmaploc', 5, 5)
    const dest = sprite('wmaptarg', 11, 11)
    const hotspot = sprite('hotspot1', 25, 13)
    const hover = el(
        layer,
        'display:none;white-space:nowrap;font:11px sans-serif;color:#00f800;text-shadow:1px 1px 0 #000',
    )
    const townPic = el(win, 'left:20px;top:20px;width:453px;height:444px;display:none')
    const sections = el(win, 'left:0;top:0;width:640px;height:480px;display:none;pointer-events:none')
    const box = el(win, 'left:0;top:0;width:640px;height:480px;pointer-events:none')
    box.style.backgroundImage = art('wmapbox')
    const labels: HTMLElement[] = []
    for (let t = 0; t < F1_TOWN_COUNT; t++) {
        const y = F1_TOWN_BUTTON_Y[t]
        const label = el(win, `left:531px;top:${y}px;width:82px;height:18px;pointer-events:none`)
        label.style.backgroundImage = art('wmaplabs')
        label.style.backgroundPosition = `0 ${-18 * t}px`
        labels.push(label)
        redButton(win, 508, y, () => inputs.push({ kind: 'town', town: t }))
    }
    redButton(win, 520, 439, () => inputs.push({ kind: 'toggle' }))
    const date = el(win, 'left:0;top:0;width:640px;height:40px;pointer-events:none')
    const track = (e: MouseEvent) => {
        const r = win.getBoundingClientRect()
        mouseX = Math.trunc(((e.clientX - r.left) * 640) / r.width)
        mouseY = Math.trunc(((e.clientY - r.top) * 480) / r.height)
    }
    win.addEventListener('mousemove', track)
    view.addEventListener('mouseup', (e) => {
        if (e.button === 0) {
            track(e) // (a click without a move before it: where it is)
            inputs.push({ kind: 'click' })
        }
    })
    view.addEventListener('wheel', (e) => {
        e.preventDefault()
        wheelX = Math.sign(e.deltaX)
        wheelY = -Math.sign(e.deltaY)
    })
    document.addEventListener('mousemove', (e) => {
        if (!isOpen) {
            return
        }
        edgeX = e.clientX <= 0 ? -1 : e.clientX >= window.innerWidth - 1 ? 1 : 0
        edgeY = e.clientY <= 0 ? -1 : e.clientY >= window.innerHeight - 1 ? 1 : 0
    })
    document.addEventListener('keydown', (e) => {
        if (isOpen) {
            inputs.push({ kind: 'key', key: e.key })
            e.preventDefault()
            e.stopPropagation()
        }
    })
    return { root, win, view, layer, fog, trail, loc, dest, hotspot, hover, townPic, sections, labels, date }
}

/** The little red buttons (lilredup / lilreddn, 15 × 15) of the town list and the toggle. */
function redButton(win: HTMLElement, x: number, y: number, press: () => void): void {
    const b = el(win, `left:${x}px;top:${y}px;width:15px;height:15px;cursor:pointer`)
    b.style.backgroundImage = art('lilredup')
    b.addEventListener('mousedown', (e) => {
        e.stopPropagation()
        b.style.backgroundImage = art('lilreddn')
        services.audioEngine.playSfx('ib1p1xx1')
    })
    b.addEventListener('mouseup', (e) => {
        e.stopPropagation()
        b.style.backgroundImage = art('lilredup')
        press()
    })
    b.addEventListener('mouseleave', () => (b.style.backgroundImage = art('lilredup')))
}

function openUi(): Ui {
    ui ??= buildUi()
    if (!isOpen) {
        isOpen = true
        inputs = []
        uiState.uiMode = UIMode.worldMap
        leaveMapForWorldmap() // world_map → map_save_in_game(true): the map update event
        ui.root.style.display = 'block'
        services.audioEngine.playMusic('03wrldmp') // world_map: gsound_background_play_level_music("03WRLDMP")
    }
    return ui
}

/** worldmap.cc KillWorldWin */
function closeUi(): void {
    isOpen = false
    if (ui) {
        ui.root.style.display = 'none'
    }
    uiState.uiMode = UIMode.none
}

export function f1WorldMapIsOpen(): boolean {
    return isOpen
}

/** DrawTownLabels: a town's name beside its button once it is known (first_visit_flag). */
function drawLabels(u: Ui): void {
    u.labels.forEach((l, t) => (l.style.display = f1World.firstVisit & (1 << t) ? 'block' : 'none'))
}

/** DrawMapTime / map_num: day, month, year and the hour as hhmm in the NUMBERS / MONTHS art. */
function drawDate(u: Ui): void {
    const d = GameTime.getDate()
    const digits = (value: number, count: number, x: number) => {
        let s = ''
        for (let i = count - 1; i >= 0; i--) {
            const digit = Math.trunc(value / 10 ** i) % 10
            s +=
                `<div style="position:absolute;left:${x + 9 * (count - 1 - i)}px;top:12px;width:9px;height:17px;` +
                `background-image:${art('numbers')};background-position:${-9 * digit}px 0"></div>`
        }
        return s
    }
    u.date.innerHTML =
        digits(d.day, 2, 487) +
        `<div style="position:absolute;left:513px;top:12px;width:29px;height:14px;background-image:${art('months')};` +
        `background-position:0 ${-15 * d.month}px"></div>` +
        digits(d.year, 4, 548) +
        digits(GameTime.getHourMilitary(), 4, 593)
}

// --- world_map ---------------------------------------------------------------------------------

/** One world_map call's locals. */
interface Session {
    viewX: number
    viewY: number
    isMoving: boolean
    dropbtn: boolean
    autofollow: boolean
    hover: boolean
    reselect: boolean
    movingToTown: boolean
    enteringCity: boolean
    enteringEncounter: boolean
    enteringTerrain: boolean
    enteringTownmap: boolean
    done: boolean
    enteringTown: number
    specialNum: number
    moveCounter: number
    trailCycle: number
    mile: number
    wmapDay: number
    timeAdder: number
    target: { x: number; y: number }
    line: F1TravelLine | null
    trail: { x: number; y: number }[]
    /** queue_process stopped the travel: the town or terrain map at once (goto out) */
    bailed: boolean
}

function centreView(s: Session): void {
    s.viewX = Math.max(0, Math.min(F1_VIEWPORT_MAX_X, f1World.x - 247))
    s.viewY = Math.max(0, Math.min(F1_VIEWPORT_MAX_Y, f1World.y - 242))
}

function setTarget(s: Session, target: { x: number; y: number }): void {
    s.target = target
    s.line = new F1TravelLine(f1World, target) // world_move_init
}

/** The hover text over the party: a known town's name (map.msg 500 + town), an unknown town
 *  (worldmap.msg 1004) or the terrain (worldmap.msg 1000 + terrain). */
function hoverText(): string {
    const town = f1InCity(f1World.x, f1World.y)
    if (town !== -1) {
        if (gvar(F1_CITY_GVAR[town]) === 1 || f1World.firstVisit & (1 << town)) {
            return getMessage('map', 500 + town) ?? ''
        }
        return getMessage('worldmap', 1004) ?? ''
    }
    const terrain = F1_TERRAIN[Math.trunc(f1World.y / 50)][Math.trunc(f1World.x / 50)]
    return getMessage('worldmap', 1000 + terrain) ?? ''
}

function place(e: HTMLElement, x: number, y: number): void {
    e.style.left = x + 'px'
    e.style.top = y + 'px'
    e.style.display = 'block'
}

/** The world view as world_map draws it (block_map, the markers, the travel line). */
function drawWorld(u: Ui, s: Session, pressed = false): void {
    u.townPic.style.display = 'none'
    u.sections.style.display = 'none'
    u.view.style.display = 'block'
    u.layer.style.transform = `translate(${-s.viewX}px, ${-s.viewY}px)`
    // block_map: unseen squares black, seen ones darkened (dark_trans_buf_to_buf), visited clear
    const paths = ['', '']
    for (let r = 0; r < 30; r++) {
        for (let c = 0; c < 28; c++) {
            const g = f1World.grid[r][c]
            if (g < 2) {
                paths[g] += `M${c * 50} ${r * 50}h50v50h-50z`
            }
        }
    }
    u.fog.innerHTML = `<path d="${paths[0]}" fill="black"/><path d="${paths[1]}" fill="black" fill-opacity="0.5"/>`
    const { x, y } = f1World
    u.loc.style.display = 'none'
    u.hotspot.style.display = 'none'
    u.hover.style.display = 'none'
    if (s.dropbtn || pressed) {
        // world_map: the hotspot at window (x - view + 10, y - view + 15)
        u.hotspot.style.backgroundImage = art(pressed ? 'hotspot2' : 'hotspot1')
        place(u.hotspot, x - 12, y - 6)
        if (s.hover) {
            const text = hoverText()
            u.hover.textContent = text
            place(u.hover, x - 12, y - 6 - 11)
            u.hover.style.left = x - 12 + 12.5 + 'px'
            u.hover.style.transform = 'translateX(-50%)'
        }
    } else {
        place(u.loc, x - 2, y - 2)
    }
    if (s.isMoving) {
        u.dest.style.backgroundImage = art('wmaptarg')
        place(u.dest, s.target.x - 5, s.target.y - 5)
    } else {
        u.dest.style.display = 'none'
    }
    // bit1exbit8: the travel line's points, colorTable[27648] (a dark red)
    u.trail.innerHTML = s.isMoving
        ? s.trail.map((p) => `<rect x="${p.x}" y="${p.y}" width="1" height="1" fill="#d80000"/>`).join('')
        : ''
    drawLabels(u)
    drawDate(u)
}

/** A step of the travel line, undone on the walk mask (world_map). */
function walkStep(s: Session): void {
    s.isMoving = !s.line!.step()
    if (f1WalkBlocked(f1WalkMask(), f1World.x, f1World.y)) {
        f1World.x = s.line!.oldX
        f1World.y = s.line!.oldY
        s.isMoving = false
    }
}

/** world_map: the time of a step — the queue's next event first, if it comes before; one that
 *  stops the processing (queue_process 1) ends the travel in the town or terrain under the party. */
function stepTime(s: Session): boolean {
    const next = queueNextEventTime()
    const time = world.gameTickTime + s.timeAdder
    if (time >= next) {
        moveClock(next + 1)
        if (queueProcessEvents()) {
            dbg('worldmap', '[F1 worldmap] exiting from queue trigger')
            s.enteringCity = s.enteringTownmap = s.enteringEncounter = s.enteringTerrain = false
            const town = f1InCity(f1World.x, f1World.y)
            if (town !== -1) {
                s.enteringTown = town
                s.enteringCity = true
            } else {
                s.enteringTerrain = true
            }
            s.bailed = true
            return true
        }
    }
    moveClock(time)
    return false
}

/** The two travel iterations of a world_map frame. True: goto out (the queue stopped it). */
function travel(s: Session): boolean {
    s.dropbtn = false
    for (let i = 0; i < 2; i++) {
        if (!s.isMoving || s.enteringEncounter || s.enteringCity || s.done) {
            break
        }
        switch (F1_TERRAIN[Math.trunc(f1World.y / 50)][Math.trunc(f1World.x / 50)]) {
            case 1: // mountain: a step every other frame, the time every frame
                s.moveCounter -= 1
                if (s.moveCounter <= 0) {
                    walkStep(s)
                    s.moveCounter = 2
                }
                if (stepTime(s)) {
                    return true
                }
                break
            case 2: // city: an extra step every fourth frame, without time
                walkStep(s)
                s.moveCounter -= 1
                if (s.moveCounter <= 0 && s.isMoving) {
                    walkStep(s)
                    s.moveCounter = 4
                } else if (stepTime(s)) {
                    return true
                }
                break
            default:
                walkStep(s)
                s.moveCounter = 0
                if (stepTime(s)) {
                    return true
                }
                break
        }
        if (s.trailCycle-- <= 0) {
            s.trailCycle = 2
            s.trail.push({ x: f1World.x, y: f1World.y })
            f1UpdateVisualArea(f1World, hasPerk('Scout'))
        }
        if (++s.mile >= s.wmapDay) {
            s.mile = 0
            f1PartyRestingHeal(24)
            const roll = f1Roll(1, 6) + f1Roll(1, 6) + f1Roll(1, 6)
            if (f1EncounterHappens(roll, f1World.x, f1World.y)) {
                s.enteringEncounter = true
                const luck = world.player?.getStat('LUK') ?? 5
                const special = f1SpecialEncounter(f1Roll, luck, perkRank('Explorer'), f1World.specials)
                f1World.specials = special.specials
                if (special.index !== -1) {
                    dbg('worldmap', `[F1 worldmap] special encounter ${special.index}`)
                    s.specialNum = special.index + 1
                }
            }
        }
        if (s.movingToTown && !s.isMoving && !s.enteringEncounter) {
            const town = f1InCity(f1World.x, f1World.y)
            if (town !== -1) {
                s.dropbtn = true
                s.enteringCity = false
                s.enteringTown = town
                s.reselect = false
                s.movingToTown = false
            }
        }
    }
    if (!s.isMoving) {
        s.trail = []
        if (!s.enteringCity && !s.enteringEncounter) {
            s.dropbtn = true
            s.reselect = false
            s.movingToTown = false
            s.done = false
            s.enteringTerrain = false
        }
    }
    return false
}

function perkRank(name: string): number {
    return world.player?.perks.filter((p: string) => p === name).length ?? 0
}
function hasPerk(name: string): boolean {
    return perkRank(name) > 0
}

/** worldmap.cc CheckEvents: the vault's water (death), the vats' and the Master's countdowns (the
 *  explosion movie, 10000 experience, reputation; both blown: back to Vault 13). 1: the world map
 *  ends (the map was changed or the game is over). */
async function checkEvents(): Promise<number> {
    if (gvar(F1_GVAR_VAULT_WATER) === 0 && gvar(F1_GVAR_FIND_WATER_CHIP) !== 2) {
        dbg('worldmap', '[F1 worldmap] vault water time ran out (death)')
        closeUi()
        await f1WaterDeath(GAME_MOVIE_FADE_IN | GAME_MOVIE_FADE_OUT | GAME_MOVIE_PAUSE_MUSIC)
        return 1
    }
    let rc = 0
    const explosion = async (
        countdown: number,
        movie: number,
        destroyGvar: number,
        otherBlown: number,
        rep: number,
    ) => {
        if (gvar(countdown) === 0 || Math.trunc((world.gameTickTime - gvar(countdown)) / 10) <= 240) {
            return
        }
        await gameMoviePlay(movie, GAME_MOVIE_FADE_IN | GAME_MOVIE_FADE_OUT | GAME_MOVIE_PAUSE_MUSIC)
        setGlobalVar(destroyGvar, 2)
        if (gvar(otherBlown) !== 0) {
            f1ScriptJump(F1_TOWN_VAULT_13)
            rc = 1
            const v13 = F1_TOWN_HOTSPOTS[F1_TOWN_VAULT_13][0]
            loadTownMap(v13.map, v13.mapIndex)
        }
        world.player?.addExperience(10000)
        setGlobalVar(F1_GVAR_PLAYER_REPUTATION, Math.max(-100, Math.min(100, gvar(F1_GVAR_PLAYER_REPUTATION) + rep)))
        return true
    }
    if (await explosion(F1_GVAR_VATS_COUNTDOWN, F1_MOVIE_VEXPLD, F1_GVAR_DESTROY_MASTER_4, F1_GVAR_MASTER_BLOWN, 5)) {
        uiLog(getMessage('worldmap', 500) ?? '')
        setGlobalVar(F1_GVAR_VATS_COUNTDOWN, 0)
        setGlobalVar(F1_GVAR_VATS_BLOWN, 1)
    }
    if (
        await explosion(
            F1_GVAR_COUNTDOWN_TO_DESTRUCTION,
            F1_MOVIE_CATHEXP,
            F1_GVAR_DESTROY_MASTER_5,
            F1_GVAR_VATS_BLOWN,
            10,
        )
    ) {
        setGlobalVar(F1_GVAR_COUNTDOWN_TO_DESTRUCTION, 0)
        setGlobalVar(F1_GVAR_MASTER_BLOWN, 1)
    }
    return rc
}

/** worldmap.cc LoadTownMap: the crater maps once blown up, GVAR_LOAD_MAP_INDEX, map_load (its music:
 *  PlayCityMapMusic, data.ts F1_CITY_MUSIC). */
function loadTownMap(file: string, mapIndex: number): void {
    const t = f1TownMapFile(file, mapIndex, gvar)
    dbg('worldmap', `[F1 worldmap] loading map ${t.file}, map index ${t.mapIndex}`)
    closeUi()
    setGlobalVar(F1_GVAR_LOAD_MAP_INDEX, t.mapIndex)
    world.gMap!.loadMap(t.file.replace(/\.map$/i, '').toLowerCase())
}

/** world_map(ctx) */
export async function f1WorldMap(ctx: F1MapContext): Promise<void> {
    const s: Session = {
        viewX: 0,
        viewY: 0,
        isMoving: false,
        dropbtn: true,
        autofollow: true,
        hover: false,
        reselect: false,
        movingToTown: false,
        enteringCity: false,
        enteringEncounter: false,
        enteringTerrain: false,
        enteringTownmap: false,
        done: false,
        enteringTown: 0,
        specialNum: 0,
        moveCounter: 0,
        trailCycle: 0,
        mile: 0,
        target: { x: f1World.x, y: f1World.y },
        line: null,
        trail: [],
        bailed: false,
        ...f1TimeAdder(),
    }
    session = s
    try {
        await worldMapLoop(ctx, s)
    } finally {
        session = null
    }
}

async function worldMapLoop(ctx: F1MapContext, s: Session): Promise<void> {
    switch (ctx.state) {
        case -1:
        case 1:
            closeUi()
            return
        case 2:
            if (f1InCity(f1World.x, f1World.y) === ctx.town) {
                f1World.town = ctx.town
                f1World.section = ctx.section
                const h = F1_TOWN_HOTSPOTS[ctx.town][ctx.section]
                loadTownMap(h.map, h.mapIndex)
                return
            }
            s.reselect = true
            setTarget(s, f1TargetTown(ctx.town, f1Roll))
            s.enteringTown = ctx.town
            s.movingToTown = true
            s.isMoving = true
            f1World.section = ctx.section
            break
    }
    const u = openUi()
    for (;;) {
        f1UpdateTownStatus(f1World, gvar, world.gameTickTime) // InitWorldMapData
        centreView(s)
        f1UpdateVisualArea(f1World, hasPerk('Scout'))
        s.hover = false
        drawWorld(u, s)
        while (!s.done) {
            if (s.enteringEncounter || s.enteringCity || s.enteringTerrain) {
                break
            }
            const start = performance.now()
            if (frameInput(s)) {
                break // the drop button: into the town or the terrain
            }
            if (s.isMoving && travel(s)) {
                break
            }
            if ((await checkEvents()) === 1) {
                return
            }
            if (!isOpen) {
                return // the game ended under it (a movie, the main menu)
            }
            drawWorld(u, s)
            await sleep(Math.max(0, FRAME_MS - (performance.now() - start)))
        }
        if (!s.bailed) {
            await enteringAnimation(u, s)
        }
        // out:
        const square = { r: Math.trunc(f1World.y / F1_WM_SQUARE), c: Math.trunc(f1World.x / F1_WM_SQUARE) }
        if (s.enteringTerrain) {
            dbg('worldmap', '[F1 worldmap] dropping out to a random terrain map')
            setGlobalVar(F1_GVAR_WORLD_TERRAIN, F1_ENCOUNTER_TERRAIN[square.r][square.c])
            loadTownMap(randomMap(square), 1)
        } else if (s.enteringEncounter) {
            setGlobalVar(F1_GVAR_WORLD_TERRAIN, F1_ENCOUNTER_TERRAIN[square.r][square.c])
            if (s.specialNum !== 0) {
                loadTownMap(F1_SPECIAL_MAPS[s.specialNum - 1], 0)
            } else {
                loadTownMap(randomMap(square), 2)
            }
        } else if (s.enteringCity) {
            const town = s.enteringTown
            f1World.town = town
            if ((f1World.firstVisit & (1 << town)) === 0) {
                const h = F1_TOWN_HOTSPOTS[town][0]
                f1World.firstVisit |= 1 << town
                loadTownMap(h.map, h.mapIndex)
            } else {
                const next = await f1TownMap({ state: 0, town, section: 0 })
                if (next.state === -1) {
                    closeUi()
                    return
                }
                if (next.state === 3) {
                    Object.assign(s, { isMoving: false, enteringCity: false, reselect: false, dropbtn: true })
                    Object.assign(s, { movingToTown: false, enteringEncounter: false, enteringTownmap: false })
                    Object.assign(s, { autofollow: true, moveCounter: 0, trailCycle: 0 })
                    continue
                }
                if (next.town !== town) {
                    setTarget(s, f1TargetTown(next.town, f1Roll))
                    Object.assign(s, { enteringCity: false, autofollow: true, enteringTownmap: false, reselect: true })
                    Object.assign(s, { enteringEncounter: false, moveCounter: 0, isMoving: true, trailCycle: 0 })
                    s.movingToTown = true
                    s.enteringTown = next.town
                    f1World.section = next.section
                    continue
                }
                const h = F1_TOWN_HOTSPOTS[next.town][next.section]
                loadTownMap(h.map, h.mapIndex)
            }
        } else if (s.enteringTownmap) {
            const next = await f1TownMap({ state: 0, town: s.reselect ? s.enteringTown : f1World.town, section: 0 })
            if (next.state === -1) {
                closeUi()
                return
            }
            if (next.state === 3) {
                Object.assign(s, {
                    isMoving: false,
                    enteringTerrain: false,
                    enteringCity: false,
                    enteringEncounter: false,
                })
                Object.assign(s, { enteringTown: 0, done: false, moveCounter: 0, trailCycle: 0, dropbtn: true })
                Object.assign(s, { reselect: false, enteringTownmap: false, autofollow: false })
                continue
            }
            if (next.state === 2) {
                const here = f1InCity(f1World.x, f1World.y)
                if (here !== next.town) {
                    s.enteringTown = next.town
                    Object.assign(s, {
                        done: false,
                        enteringTownmap: false,
                        enteringTerrain: false,
                        enteringCity: false,
                    })
                    Object.assign(s, { enteringEncounter: false, autofollow: true, reselect: true })
                    setTarget(s, f1TargetTown(next.town, f1Roll))
                    s.isMoving = true
                    s.movingToTown = true
                    f1World.section = next.section
                    continue
                }
                f1World.town = here
                const h = F1_TOWN_HOTSPOTS[here][next.section]
                loadTownMap(h.map, h.mapIndex)
            }
        }
        if (isOpen) {
            closeUi()
        }
        return
    }
}

/** RandEnctNames[terrain]: roll_random(0, 2) until a map is there. */
function randomMap(square: { r: number; c: number }): string {
    const names = F1_RANDOM_MAPS[F1_TERRAIN[square.r][square.c]]
    for (;;) {
        const name = names[f1Roll(0, 2)]
        if (name) {
            return name
        }
    }
}

/** The input part of a world_map frame (the town buttons, the toggle, a click, the keys, the
 *  scrolling). True: the drop button was clicked (break). */
function frameInput(s: Session): boolean {
    let input = inputs.shift()
    if (input?.kind === 'clickAt') {
        const { x, y } = input
        if (x - s.viewX < 0 || x - s.viewX >= 450 || y - s.viewY < 0 || y - s.viewY >= 442) {
            s.viewX = Math.max(0, Math.min(F1_VIEWPORT_MAX_X, x - 225))
            s.viewY = Math.max(0, Math.min(F1_VIEWPORT_MAX_Y, y - 221))
        }
        mouseX = x - s.viewX + 22
        mouseY = y - s.viewY + 21
        if (x === f1World.x && y === f1World.y) {
            mouseY -= 1 // on the party: the hover's own centre (the drop button)
        }
        input = { kind: 'click' }
    }
    let dx = Math.abs(mouseX - (f1World.x - s.viewX + 22))
    let dy = Math.abs(mouseY - (f1World.y - s.viewY + 20))
    if (dx < dy) {
        dx = Math.trunc(dx / 2)
    } else {
        dy = Math.trunc(dy / 2)
    }
    s.hover = dx + dy <= 10
    let key = ''
    if (input?.kind === 'town') {
        const t = input.town
        if (f1World.firstVisit & (1 << t)) {
            if (!s.movingToTown || !s.isMoving || f1InCity(s.target.x, s.target.y) !== t) {
                const here = f1InCity(f1World.x, f1World.y)
                if (t !== here) {
                    s.autofollow = !s.isMoving
                    setTarget(s, f1TargetTown(t, f1Roll))
                    s.isMoving = true
                    s.movingToTown = true
                } else {
                    s.enteringTown = t
                    s.enteringCity = true
                    s.isMoving = false
                }
            }
        }
    } else if (input?.kind === 'toggle') {
        s.reselect = false
        s.done = true
        s.enteringTownmap = true
    } else if (input?.kind === 'click') {
        if (mouseX > 22 && mouseX < 472 && mouseY > 21 && mouseY < 463) {
            if (s.dropbtn && s.hover) {
                services.audioEngine.playSfx('ib2p1xx1')
                s.reselect = false
                s.enteringEncounter = false
                s.enteringTerrain = true
                const town = f1InCity(f1World.x, f1World.y)
                if (town !== -1) {
                    s.enteringTown = town
                    s.enteringCity = true
                    s.enteringTerrain = false
                }
                return true
            }
            s.autofollow = !s.isMoving
            services.audioEngine.playSfx('ib1p1xx1')
            setTarget(s, { x: s.viewX + mouseX - 22, y: s.viewY + mouseY - 21 })
            s.isMoving = true
            s.dropbtn = false
            s.movingToTown = f1InCity(s.target.x, s.target.y) !== -1
        }
    } else if (input?.kind === 'key') {
        key = input.key
        if (key === 'a' || key === 'A') {
            s.autofollow = !s.autofollow
        }
    }
    if (key === 'Home' || key === 'c' || key === 'C' || s.autofollow) {
        centreView(s)
    }
    let scrollX = edgeX
    let scrollY = edgeY
    if (scrollX || scrollY) {
        s.autofollow = false
    }
    if (key === 'ArrowLeft' && s.viewX !== 0) {
        scrollX = -1
        s.autofollow = false
    } else if (key === 'ArrowRight' && s.viewX < F1_VIEWPORT_MAX_X) {
        scrollX = 1
        s.autofollow = false
    } else if (key === 'ArrowUp' && s.viewY !== 0) {
        scrollY = -1
        s.autofollow = false
    } else if (key === 'ArrowDown' && s.viewY < F1_VIEWPORT_MAX_Y) {
        scrollY = 1
        s.autofollow = false
    } else if (key === 'Home') {
        scrollY = 1
        s.viewY = 0
        s.autofollow = false
    } else if (key === 'End') {
        scrollY = 1
        s.viewY = F1_VIEWPORT_MAX_Y
        s.autofollow = false
    } else if (!input && (wheelX || wheelY)) {
        scrollX = wheelX || scrollX
        scrollY = wheelY > 0 ? -1 : wheelY < 0 ? 1 : scrollY
        s.autofollow = false
    }
    wheelX = wheelY = 0
    if (scrollX || scrollY) {
        s.viewX = Math.max(0, Math.min(F1_VIEWPORT_MAX_X, s.viewX + 16 * scrollX))
        s.viewY = Math.max(0, Math.min(F1_VIEWPORT_MAX_Y, s.viewY + 16 * scrollY))
    }
    return false
}

/** After the frame loop: an encounter blinks its marker 7 times (199 ms each), entering a town or
 *  a terrain map shows the pressed hotspot a moment. */
async function enteringAnimation(u: Ui, s: Session): Promise<void> {
    if (s.enteringEncounter) {
        centreView(s)
        drawWorld(u, s)
        u.hotspot.style.display = 'none'
        u.loc.style.display = 'none'
        const [bright, dark, w, h, ox] =
            s.specialNum !== 0 ? ['wmaptarg', 'wmaptrg2', 11, 11, -5] : ['wmapfgt0', 'wmapfgt1', 7, 11, -3]
        const m = u.dest
        m.style.width = w + 'px'
        m.style.height = h + 'px'
        place(m, f1World.x + (ox as number), f1World.y - 5)
        for (let i = 0; i < 7; i++) {
            m.style.backgroundImage = art((s.specialNum !== 0 ? dark : bright) as string)
            await sleep(199)
            m.style.backgroundImage = art((s.specialNum !== 0 ? bright : dark) as string)
            await sleep(199)
        }
        m.style.width = m.style.height = '11px'
    } else if (s.enteringCity || s.enteringTerrain) {
        drawWorld(u, s)
        await sleep(s.dropbtn ? 300 : 500)
    }
}

// --- town_map ------------------------------------------------------------------------------

/** worldmap.cc town_map(ctx): the town's picture with its known entrances; returns state 2 (an
 *  entrance: town, section), 3 (back to the world map) or -1. */
export async function f1TownMap(ctx: F1MapContext): Promise<F1MapContext> {
    if (ctx.town > F1_TOWN_COUNT) {
        return { state: -1, town: ctx.town, section: 0 }
    }
    const u = openUi()
    let town = ctx.town
    f1UpdateTownStatus(f1World, gvar, world.gameTickTime)
    return new Promise<F1MapContext>((resolve) => {
        const show = () => {
            u.view.style.display = 'none'
            u.townPic.style.display = 'block'
            u.townPic.style.backgroundImage = art('twnmap' + String(town).padStart(2, '0'))
            u.sections.style.display = 'block'
            u.sections.innerHTML = ''
            const { entrances, labelMode, mapTown } = f1TownMapEntrances(f1World, town, gvar)
            townShown = { town, entrances: [] }
            for (const index of entrances) {
                const h = F1_TOWN_HOTSPOTS[mapTown][index]
                const name =
                    labelMode === 1
                        ? getMessage('worldmap', 290)
                        : labelMode === 2
                          ? getMessage('worldmap', 501)
                          : getMessage('worldmap', 200 + 10 * mapTown + index)
                // RegTMAPsels: a 164 × 25 button at (x - 57, y - 6), the hotspot at (69, 12) in it
                // (its mask: only the hotspot is clicked), the name on top when hovered
                const b = el(u.sections, `left:${h.x - 57}px;top:${h.y - 6}px;width:164px;height:25px`)
                const spot = el(b, `left:69px;top:12px;width:25px;height:13px;pointer-events:auto;cursor:pointer`)
                spot.style.backgroundImage = art('hotspot1')
                const label = el(
                    b,
                    'left:0;top:0;width:164px;text-align:center;display:none;font:11px sans-serif;color:#00f800;white-space:nowrap',
                )
                label.textContent = name ?? ''
                townShown.entrances.push({ section: index, name: name ?? '' })
                spot.addEventListener('mouseenter', () => (label.style.display = 'block'))
                spot.addEventListener('mouseleave', () => {
                    label.style.display = 'none'
                    spot.style.backgroundImage = art('hotspot1')
                })
                spot.addEventListener('mousedown', () => {
                    spot.style.backgroundImage = art('hotspot2')
                    services.audioEngine.playSfx('ib2p1xx1')
                })
                spot.addEventListener('mouseup', () => inputs.push({ kind: 'key', key: `section:${index}` }))
            }
            drawLabels(u)
            drawDate(u)
        }
        show()
        const tick = () => {
            if (!isOpen) {
                townShown = null
                resolve({ state: -1, town, section: 0 })
                return
            }
            const input = inputs.shift()
            if (input?.kind === 'town' && f1World.firstVisit & (1 << input.town)) {
                town = input.town
                show()
            } else if (input?.kind === 'toggle') {
                finish({ state: 3, town, section: 0 })
                return
            } else if (input?.kind === 'key' && input.key.startsWith('section:')) {
                finish({ state: 2, town, section: Number(input.key.slice(8)) })
                return
            }
            setTimeout(tick, FRAME_MS)
        }
        const finish = (r: F1MapContext) => {
            u.sections.innerHTML = ''
            townShown = null
            resolve(r)
        }
        setTimeout(tick, FRAME_MS)
    })
}

/** scripts.cc SCRIPT_REQUEST_WORLD_MAP (op_world_map) and map.cc map_check_state's town-map
 *  transition (-1): the town map of our_town, then the world map. */
export async function f1OpenTownThenWorld(): Promise<void> {
    if (isOpen) {
        return
    }
    let ctx = await f1TownMap({ state: 0, town: f1World.town, section: 0 })
    if (ctx.state === -1) {
        ctx = { ...ctx, town: f1World.town } // map_check_state: ctx.town = our_town
    }
    await f1WorldMap(ctx)
}

/** scripts.cc SCRIPT_REQUEST_TOWN_MAP (op_town_map) and map_check_state's world-map transition
 *  (-2): the world map. */
export async function f1OpenWorld(): Promise<void> {
    if (isOpen) {
        return
    }
    await f1WorldMap({ state: 0, town: f1World.town, section: 0 })
}

// --- The agent's view and hands (agentApi.ts, DH2 addition) ------------------------------------

/** What the world map or town map window shows: the party, where it travels, the known towns (the
 *  labelled buttons) and, on a town map, its entrances. */
export function f1AgentWorld(): Record<string, unknown> {
    const s = session
    const towns: { town: number; name: string; centre: { x: number; y: number } }[] = []
    for (let t = 0; t < F1_TOWN_COUNT; t++) {
        if (f1World.firstVisit & (1 << t)) {
            towns.push({ town: t, name: getMessage('map', 500 + t) ?? String(t), centre: f1TownCentre(t) })
        }
    }
    return {
        open: isOpen,
        party: { x: f1World.x, y: f1World.y },
        moving: !!s?.isMoving,
        target: s?.isMoving ? { ...s.target } : null,
        here: f1InCity(f1World.x, f1World.y),
        towns,
        townMap: townShown ? { town: townShown.town, entrances: townShown.entrances.slice() } : null,
    }
}

/** The agent's input, as a player's click: a town button, the town / world toggle, a click on the
 *  world (travel there; on the party: the drop button) or a town map entrance. */
export function f1AgentInput(
    i:
        | { kind: 'town'; town: number }
        | { kind: 'toggle' }
        | { kind: 'clickAt'; x: number; y: number }
        | { kind: 'section'; section: number },
): boolean {
    if (!isOpen) {
        return false
    }
    inputs.push(i.kind === 'section' ? { kind: 'key', key: `section:${i.section}` } : i)
    return true
}
