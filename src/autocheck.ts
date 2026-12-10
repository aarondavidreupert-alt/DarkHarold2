// Autocheck — `window.dh2check`: gameplay invariant checks that tools/autocheck.mjs (npm run autocheck)
// runs in headless Chromium. DH2 test tooling, no CE counterpart; the game never depends on it.
// Installed with `#agent` or `Config.engine.debug`, like the agent API (src/agentApi.ts).
//
//   saveLoad(map)      enter the map, save, load, compare the state (src/autocheck/snapshot.ts)
//   watchGvars(names)  report suspicious GVAR writes until gvarReport() (src/autocheck/gvarRules.ts)
//   barter()           trades through the barter screen's BarterControl; money and items conserved

import { Config } from './config.js'
import globalState from './globalState.js'
import { heart } from './heart.js'
import { world } from './state/world.js'
import { assets } from './state/assets.js'
import { uiState } from './state/uiState.js'
import { UIMode } from './uiMode.js'
import { finishLoadingIfReady } from './gameTick.js'
import { save as gameSave, load as gameLoad, deleteSave } from './saveload.js'
import * as Scripting from './scripting.js'
import { setGvarWatcher } from './globalVars.js'
import { scriptProcName } from './scriptProcs.js'
import { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { activeBarter, uiBarterMode, uiSwapItem } from './uiBarter.js'
import { countItems, diffSnapshots, GameSnapshot, Mismatch, ObjState } from './autocheck/snapshot.js'
import { GvarFlag, GvarWatch } from './autocheck/gvarRules.js'
import { allTimeErrorLog, gameErrorLog } from './errorLog.js'
import * as quest from './questcheck.js'
import * as skill from './skillcheck.js'
import { combatTry } from './combatcheck.js'
import { perkTry } from './perkcheck.js'
import { itemTry } from './itemcheck.js'
import { worldTry } from './worldcheck.js'
import { partySupports, partyTry } from './partycheck.js'
import { barterTry } from './bartercheck.js'
import { travelTry } from './travelcheck.js'
import { aiTry } from './aicheck.js'
import { carTry } from './carcheck.js'
import { endTables, endTry } from './endcheck.js'
import { karmaMessages, karmaTry } from './karmacheck.js'
import { reactTry } from './reactcheck.js'
import { pathTry } from './pathcheck.js'
import { invTry } from './invcheck.js'
import { lightTry } from './lightcheck.js'
import { statusTry } from './statuscheck.js'
import { critTry } from './critcheck.js'
import { burstTry } from './burstcheck.js'
import { spatialList, spatialTry } from './spatialcheck.js'
import { pipTexts, pipTry } from './pipcheck.js'
import { explTry } from './explcheck.js'
import { ageMaps, ageTry } from './agecheck.js'
import { xpTry } from './xpcheck.js'
import { seqTry } from './seqcheck.js'
import { logTry } from './logcheck.js'
import { deathTry } from './deathcheck.js'
import { percTry } from './perccheck.js'
import { sightTry } from './sightcheck.js'
import { saveCheck } from './savecheck.js'
import { invOpTry } from './invopcheck.js'
import { protoTry } from './protocheck.js'
import { portalTry, portalWalk } from './portalcheck.js'
import { turnTry } from './turncheck.js'
import { stealTry } from './stealcheck.js'
import { queueTry } from './queuecheck.js'
import { fidMapTry, fidDudeTry, fidDeathTry } from './fidcheck.js'
import { elevatorTry } from './elevatorcheck.js'
import { flagMapTry } from './flagcheck.js'
import { animSeqTry, walkOffsetTry, weaponSwapTry } from './animcheck.js'
import { combatAnimTry } from './combatanimcheck.js'
import { figOffsetTry } from './figcheck.js'
import { healTry } from './healcheck.js'
import { reloadTry } from './reloadcheck.js'
import { trapTry } from './trapcheck.js'
import { sneakTry } from './sneakcheck.js'
import { doorTry } from './doorcheck.js'
import { drugTry } from './drugcheck.js'
import { radTry } from './radcheck.js'
import { charTry } from './charcheck.js'
import { procTry } from './proccheck.js'
import { apTry } from './apcheck.js'
import { restTry } from './restcheck.js'
import { SKILL_NAMES } from './skills.js'

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export async function waitUntil(cond: () => boolean, timeoutMs: number): Promise<boolean> {
    const t0 = performance.now()
    while (!cond()) {
        if (performance.now() - t0 > timeoutMs) {
            return false
        }
        await sleep(10)
    }
    return true
}

// ─── Snapshots ────────────────────────────────────────────────────────────────

/** The inventory, the hands and the armor, each object once (an NPC's hand items are in its
 *  inventory list, the dude's are not). */
export function heldItems(c: Critter): (Obj | null | undefined)[] {
    return [...new Set([...c.inventory, c.leftHand, c.rightHand, c.armor])]
}

/** A deep copy of script vars; a var holding an object (scripts keep object pointers in MVARs and
 *  GVARs, CE stores them as numbers) becomes `obj <pid>#<uid>`, which a load must bring back too. */
export function plainVars<T>(vars: T): T {
    return JSON.parse(
        JSON.stringify(vars, (_k, v) =>
            v instanceof Obj
                ? `obj ${v.pid}#${v.uid}`
                : typeof v === 'object' && v && !Array.isArray(v) && !isPlain(v)
                  ? String(v)
                  : v,
        ),
    )
}
const isPlain = (v: object) => Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null

/** The state a save must bring back (src/autocheck/snapshot.ts GameSnapshot). */
export function snapshot(): GameSnapshot {
    const map = world.gMap!
    const p = world.player!
    const objects: Record<string, ObjState> = {}
    for (const o of (map.objects ?? []).flat()) {
        if (o === p) {
            continue
        }
        const s: ObjState = { pid: o.pid, pos: [o.position.x, o.position.y], elevation: o.elevation }
        if (o instanceof Critter) {
            s.dead = !!o.dead
        }
        objects[o.uid] = s
    }
    return {
        map: map.name ?? '',
        elevation: world.currentElevation,
        player: {
            pos: [p.position.x, p.position.y],
            orientation: p.orientation ?? -1,
            hp: p.getStat('HP'),
            items: countItems(heldItems(p)),
        },
        gvars: plainVars(Scripting.getGlobalVars()),
        mvars: plainVars(Scripting.getMapVars() ?? {}),
        objects,
    }
}

// ─── Save / load round trip ───────────────────────────────────────────────────

/** Leave what a map's scripts may have opened on entry: combat, a dialogue, a barter. */
export function quiet(): string | null {
    if (world.inCombat) {
        world.combat?.forceEnd()
    }
    if (uiState.uiMode === UIMode.dialogue) {
        Scripting.dialogueEnd()
    }
    if (world.inCombat) {
        return 'in combat'
    }
    if (uiState.uiMode !== UIMode.none) {
        return `UI mode ${UIMode[uiState.uiMode]}`
    }
    if (world.player?.dead) {
        return 'player dead'
    }
    return null
}

/** Load `name` as walking into it does (GameMap.loadMap), wait for the end of the load
 *  (map_enter_p_proc), then let `settleMs` of frames run. */
export async function enterMap(name: string, settleMs = 1500): Promise<boolean> {
    if (!world.gMap) {
        return false
    }
    quiet()
    heart.paused = false
    world.gMap.loadMap(name)
    const loaded = await waitUntil(() => {
        // (a background tab runs no frames: end the load here, as the story crawler does)
        if (globalState.isLoading && assets.loadingAssetsLoaded === assets.loadingAssetsTotal) {
            finishLoadingIfReady()
        }
        return !globalState.isLoading
    }, 90000)
    if (!loaded || world.gMap.name !== name) {
        return false
    }
    await sleep(settleMs)
    return true
}

/** Where the player ends up after an exit grid (npm run exitcheck): the map, elevation and tile. */
export interface ExitResult {
    map: string | null
    elevation: number
    tile: number | null
    moved: boolean
}

/** Walk the player onto the exit grid at (x, y) of `elevation` on the current map (Player.move's exit
 *  check, CE object.cc objectSetLocation → map.cc mapSetTransition / mapHandleTransition) and wait for
 *  the transition. */
export async function exitTry(x: number, y: number, elevation: number): Promise<ExitResult> {
    const gMap = world.gMap
    const player = world.player
    if (!gMap || !player) {
        return { map: null, elevation: -1, tile: null, moved: false }
    }
    quiet()
    heart.paused = false
    if (gMap.currentElevation !== elevation) {
        gMap.changeElevation(elevation, true)
    }
    const before = { map: gMap.name, elevation: gMap.currentElevation }
    player.clearAnim()
    player.move({ x, y })
    await waitUntil(() => {
        if (globalState.isLoading && assets.loadingAssetsLoaded === assets.loadingAssetsTotal) {
            finishLoadingIfReady()
        }
        const m = world.gMap
        const q = world.player?.position
        const off = !!q && (q.x !== x || q.y !== y) // a reload of the same map and elevation moves the player too
        return (
            !globalState.isLoading && !!m && (m.name !== before.map || m.currentElevation !== before.elevation || off)
        )
    }, 30000)
    await sleep(300)
    const p = world.player?.position
    return {
        map: world.gMap?.name ?? null,
        elevation: world.gMap?.currentElevation ?? -1,
        tile: p ? p.y * 200 + p.x : null,
        moved:
            world.gMap?.name !== before.map ||
            world.gMap?.currentElevation !== before.elevation ||
            (!!p && (p.x !== x || p.y !== y)),
    }
}

export interface SaveLoadResult {
    map: string
    status: 'ok' | 'mismatch' | 'skipped' | 'error'
    reason?: string
    mismatches: Mismatch[]
}

/**
 * Enter `name`, save, load the save, and compare the state before the save with the state right
 * after the load. The frame loop is paused from the snapshot to the comparison, so nothing but the
 * load itself (and the load-game procs it runs, CE loadsave.cc _SlotMap2Game) changes the game.
 */
export async function saveLoad(name: string): Promise<SaveLoadResult> {
    const result: SaveLoadResult = { map: name, status: 'ok', mismatches: [] }
    try {
        if (!(await enterMap(name))) {
            return { ...result, status: 'error', reason: 'map did not load' }
        }
        const why = quiet()
        if (why) {
            return { ...result, status: 'skipped', reason: why }
        }
        heart.paused = true
        try {
            const before = snapshot()
            const id = await new Promise<number>((r) => gameSave('autocheck ' + name, -1, r))
            const oldStats = world.player!.stats
            // who writes a GVAR during the load (the load-game procs): named in the warnings
            const writers: Record<string, string> = {}
            if (!watch) {
                setGvarWatcher((gvar, _old, value, by) => {
                    writers[gvar] = `${by?.scriptName ?? 'engine'}:${by ? scriptProcName(by.action) : ''} = ${value}`
                })
            }
            gameLoad(id)
            // a load on the same map applies the save in the IndexedDB callback (saveload.ts load);
            // the new StatSet says it has run
            const done = await waitUntil(() => {
                if (globalState.isLoading && assets.loadingAssetsLoaded === assets.loadingAssetsTotal) {
                    finishLoadingIfReady()
                }
                return world.player!.stats !== oldStats && !globalState.isLoading
            }, 60000)
            if (!watch) {
                setGvarWatcher(null)
            }
            await new Promise<void>((r) => deleteSave(id, r))
            if (!done) {
                return { ...result, status: 'error', reason: 'load did not finish' }
            }
            result.mismatches = diffSnapshots(before, snapshot())
            for (const m of result.mismatches) {
                const g = /^GVAR (\d+)$/.exec(m.what)?.[1]
                if (g !== undefined && writers[g]) {
                    m.what += ` (set by ${writers[g]})`
                }
            }
        } finally {
            heart.paused = false
        }
    } catch (e) {
        return { ...result, status: 'error', reason: String((e as Error)?.stack ?? e) }
    }
    if (result.mismatches.some((m) => m.severity === 'fail')) {
        result.status = 'mismatch'
    }
    return result
}

// ─── GVAR watcher ─────────────────────────────────────────────────────────────

let watch: GvarWatch | null = null

/** Start flagging GVAR writes (names: vault13.gam index → name, src/autocheck/gvarRules.ts). */
export function watchGvars(names: Record<number, string> = {}): void {
    const w = new GvarWatch()
    const instances = new WeakMap<object, number>()
    let nextInstance = 1
    watch = w
    setGvarWatcher((gvar, old, value, by) => {
        let instance: number | undefined
        if (by) {
            instance = instances.get(by)
            if (instance === undefined) {
                instances.set(by, (instance = nextInstance++))
            }
        }
        w.note({
            gvar,
            name: names[gvar],
            old: Number(old),
            value: Number(value),
            script: by?.scriptName ?? undefined,
            proc: by ? scriptProcName(by.action) : 'engine',
            map: world.gMap?.name ?? undefined,
            tick: world.gameTickTime,
            instance,
        })
    })
}

export function gvarReport(stop = true): { writes: number; flags: GvarFlag[] } {
    const w = watch
    if (stop) {
        setGvarWatcher(null)
        watch = null
    }
    return { writes: w?.writes ?? 0, flags: w?.flags ?? [] }
}

/** Every write to the given GVARs until gvarTrace(): the script, its procedure and its self_obj (AG8). */
export interface GvarTraceEntry {
    gvar: number
    old: number
    value: number
    script?: string
    proc: string
    self?: { name: string; uid: number; pid: number; dead: boolean; hp: number; tile: number }
    map?: string
    tick: number
}
let trace: GvarTraceEntry[] | null = null

export function traceGvars(gvars: number[]): void {
    const want = new Set(gvars)
    trace = []
    setGvarWatcher((gvar, old, value, by) => {
        if (!trace || !want.has(gvar)) {
            return
        }
        const o = by?.self_obj as Obj | undefined
        const c = o?.type === 'critter' ? (o as Critter) : null
        trace.push({
            gvar,
            old: Number(old),
            value: Number(value),
            script: by?.scriptName ?? undefined,
            proc: by ? scriptProcName(by.action) : 'engine',
            self: o?.position
                ? {
                      name: o.name ?? '',
                      uid: o.uid ?? -1,
                      pid: (o.pid as number) ?? -1,
                      dead: !!c?.dead,
                      hp: c ? c.getStat('HP') : 0,
                      tile: o.position.y * 200 + o.position.x,
                  }
                : undefined,
            map: world.gMap?.name ?? undefined,
            tick: world.gameTickTime,
        })
    })
}

export function gvarTrace(stop = true): GvarTraceEntry[] {
    const t = trace ?? []
    if (stop) {
        setGvarWatcher(null)
        trace = null
    }
    return t
}

// ─── Barter conservation ──────────────────────────────────────────────────────

const PID_MONEY = 41 // CE proto.h PROTO_ID_MONEY
const PID_STIMPAK = 40 // CE proto.h PROTO_ID_STIMPACK
const PID_RADAWAY = 48 // CE proto.h PROTO_ID_RADAWAY
const PID_10MM_JHP = 29 // ammo: boxes split off a stack (uiBarter/swap.ts ammoSplitOff)

export interface BarterStep {
    step: string
    accepted: boolean
    expectAccepted?: boolean
    /** the merchant's answer (the dialogue reply window) */
    reply?: string
    problems: string[]
}

function give(c: Critter, pid: number, amount: number): void {
    c.addInventoryItem(createObjectWithPID(pid), amount)
}

function totals(player: Critter, merchant: Critter) {
    const p = countItems(heldItems(player))
    const m = countItems(heldItems(merchant))
    const all: Record<string, number> = { ...p }
    for (const k of Object.keys(m)) {
        all[k] = (all[k] ?? 0) + m[k]
    }
    return { p, m, all }
}

/** Objects in both inventories, or two objects with one uid (a stack copied instead of moved). */
function sharedObjects(player: Critter, merchant: Critter): string[] {
    const out: string[] = []
    const walk = (items: (Obj | null | undefined)[], into: Map<Obj, string>, who: string) => {
        for (const it of items) {
            if (!it) {
                continue
            }
            into.set(it, who)
            if (it.inventory?.length) {
                walk(it.inventory, into, who)
            }
        }
    }
    const seen = new Map<Obj, string>()
    walk(heldItems(player), seen, 'player')
    const theirs = new Map<Obj, string>()
    walk(heldItems(merchant), theirs, 'merchant')
    for (const o of theirs.keys()) {
        if (seen.has(o)) {
            out.push(`pid ${o.pid} uid ${o.uid} is in both inventories`)
        }
    }
    return out
}

/**
 * Run trades through the open barter screen's BarterControl (uiBarter/screen.ts) with `merchant`
 * (default: the nearest living non-party critter) and check that every offer() conserves the
 * player's plus the merchant's money and items, moves exactly the two tables when it is accepted
 * (CE inventory.cc _barter_attempt_transaction → itemMoveAll both ways) and nothing when refused.
 */
export async function barter(merchantUid?: number): Promise<{ merchant: string; steps: BarterStep[] } | null> {
    const player = world.player
    if (!player || !world.gMap) {
        return null
    }
    quiet()
    const merchant = world.gMap
        .getObjects()
        .filter(
            (o): o is Critter =>
                o instanceof Critter &&
                !o.dead &&
                !o.isPlayer &&
                !world.gParty?.isPartyMember(o) &&
                (merchantUid === undefined || o.uid === merchantUid),
        )
        .sort(
            (a, b) =>
                Math.hypot(a.position.x - player.position.x, a.position.y - player.position.y) -
                Math.hypot(b.position.x - player.position.x, b.position.y - player.position.y),
        )[0]
    if (!merchant) {
        return null
    }
    // trade with a light pack: an overloaded player can't take anything (CE inventory.cc
    // _barter_attempt_transaction, inventry.msg 31), and the dev start kit is heavy
    const stash = { inventory: player.inventory, armor: player.armor }
    player.inventory = []
    player.armor = null
    // stock both sides with what the trades below move
    give(player, PID_MONEY, 300)
    give(player, PID_STIMPAK, 5)
    give(player, PID_10MM_JHP, 3)
    give(merchant, PID_MONEY, 500)
    give(merchant, PID_STIMPAK, 4)
    give(merchant, PID_RADAWAY, 2) // (not a weapon: CE keeps the NPC's weapon out of the trade)

    uiState.uiMode = UIMode.dialogue
    uiBarterMode(merchant)
    const bc = activeBarter
    if (!bc) {
        return { merchant: merchant.name, steps: [{ step: 'open', accepted: false, problems: ['no BarterControl'] }] }
    }
    await sleep(50)

    const steps: BarterStep[] = []
    const find = (list: Obj[], pid: number) => list.find((o) => o.pid === pid)
    const trade = (
        step: string,
        mine: [number, number][],
        theirs: [number, number][],
        expectAccepted?: boolean,
    ): BarterStep => {
        const problems: string[] = []
        for (const [pid, n] of mine) {
            const it = find(bc.playerInventory(), pid)
            if (it) {
                bc.put('player', it, Math.min(n, it.amount))
            } else {
                problems.push(`player has no pid ${pid} to offer`)
            }
        }
        for (const [pid, n] of theirs) {
            const it = find(bc.merchantInventory(), pid)
            if (it) {
                bc.put('merchant', it, Math.min(n, it.amount))
            } else {
                problems.push(`merchant has no pid ${pid} to put up`)
            }
        }
        const lt = countItems(bc.list('l'))
        const rt = countItems(bc.list('r'))
        const before = totals(player, merchant)
        const handsBefore = [merchant.leftHand, merchant.rightHand]
        const accepted = bc.offer()
        const reply = (document.getElementById('dialogueBoxReply')?.textContent ?? '').trim()
        const after = totals(player, merchant)
        for (const pid of new Set([...Object.keys(before.all), ...Object.keys(after.all)])) {
            if ((before.all[pid] ?? 0) !== (after.all[pid] ?? 0)) {
                problems.push(
                    `pid ${pid}: ${before.all[pid] ?? 0} in all before, ${after.all[pid] ?? 0} after ` +
                        `(player ${before.p[pid] ?? 0} → ${after.p[pid] ?? 0}, merchant ${before.m[pid] ?? 0} → ${after.m[pid] ?? 0})`,
                )
            }
        }
        for (const pid of new Set([...Object.keys(before.p), ...Object.keys(after.p)])) {
            const want = (before.p[pid] ?? 0) + (accepted ? (rt[pid] ?? 0) - (lt[pid] ?? 0) : 0)
            if ((after.p[pid] ?? 0) !== want) {
                problems.push(
                    `player pid ${pid}: ${after.p[pid] ?? 0}, expected ${want} (${accepted ? 'accepted' : 'refused'})`,
                )
            }
        }
        problems.push(...sharedObjects(player, merchant))
        // a trade only relinks the hands to the clones of what they held (inventoryWield.ts
        // relinkTradedHands); a new item there means an item came in with hand flags
        ;(['leftHand', 'rightHand'] as const).forEach((hand, i) => {
            const now = merchant[hand],
                was = handsBefore[i]
            if (now && now !== was && now.pid > 0 && now.pid !== was?.pid) {
                problems.push(
                    `the merchant's ${hand} is now pid ${now.pid} (${now.name}, flags 0x${(now.flags >>> 0).toString(16)})`,
                )
            }
        })
        if (expectAccepted !== undefined && accepted !== expectAccepted) {
            problems.push(
                `offer ${accepted ? 'accepted' : 'refused'}, expected ${expectAccepted ? 'accepted' : 'refused'} ("${reply}")`,
            )
        }
        if (!accepted) {
            // take the tables back, as closing the screen does (CE _barter_end_to_talk_to)
            for (const it of [...bc.list('l')]) {
                uiSwapItem(bc.list('l'), it, bc.playerInventory(), it.amount)
            }
            for (const it of [...bc.list('r')]) {
                uiSwapItem(bc.list('r'), it, bc.merchantInventory(), it.amount)
            }
        }
        const s = { step, accepted, expectAccepted, reply, problems }
        steps.push(s)
        return s
    }

    // a gift: part of a stack for nothing (any non-empty offer covers an empty table)
    trade('sell 2 of 5 stimpaks for nothing', [[PID_STIMPAK, 2]], [], true)
    // caps against part of the merchant's caps: a caps-for-caps trade is worth its face value
    trade('100 caps for 50 caps', [[PID_MONEY, 100]], [[PID_MONEY, 50]], true)
    // nothing offered for the merchant's goods: refused, nothing moves
    trade('nothing for a stimpak', [], [[PID_STIMPAK, 1]], false)
    // whatever the price, the counts add up
    trade('2 of 3 boxes of 10mm JHP for 1 cap', [[PID_10MM_JHP, 2]], [[PID_MONEY, 1]])
    trade('1 cap for a RadAway', [[PID_MONEY, 1]], [[PID_RADAWAY, 1]])
    trade('all caps for 2 stimpaks', [[PID_MONEY, 100000]], [[PID_STIMPAK, 2]])

    // leave the screen without re-entering the merchant's dialogue
    const box = document.getElementById('barterBox')
    if (box) {
        box.style.visibility = 'hidden'
        box.style.display = 'none'
    }
    uiState.uiMode = UIMode.none
    player.inventory = [...stash.inventory, ...player.inventory]
    player.armor = stash.armor
    return { merchant: `${merchant.name} (uid ${merchant.uid})`, steps }
}

// ─── Window exposure ──────────────────────────────────────────────────────────

export function installAutocheck(): void {
    ;(window as unknown as { dh2check: unknown }).dh2check = {
        snapshot,
        enterMap,
        saveLoad,
        watchGvars,
        gvarReport,
        traceGvars,
        gvarTrace,
        barter,
        // the session's error log (errorLog.ts), for tools/autocheck.mjs
        errorLog: () => allTimeErrorLog.toJSON(),
        gameErrorLog: () => gameErrorLog.toJSON(),
        // the quest checker (questcheck.ts), for tools/questcheck.mjs
        questFind: quest.questFind,
        questSetup: quest.questSetup,
        questTrigger: quest.questTrigger,
        questChoose: quest.questChoose,
        questDone: quest.questDone,
        questCloseDialogue: quest.questCloseDialogue,
        questRolls: quest.questRolls,
        questGvar: quest.questGvar,
        questEnd: quest.questEnd,
        questKeep: quest.questKeep,
        questRestore: quest.questRestore,
        statName: quest.statName,
        skillNames: () => [...SKILL_NAMES],
        exitTry, // tools/exitcheck.mjs --play
        combatTry, // tools/combatcheck.mjs
        perkTry, // tools/perkcheck.mjs
        itemTry, // tools/itemcheck.mjs
        worldTry, // tools/worldcheck.mjs
        partyTry, // tools/partycheck.mjs
        partySupports,
        barterTry, // tools/bartercheck.mjs
        travelTry, // tools/travelcheck.mjs
        restTry, // tools/restcheck.mjs
        aiTry, // tools/aicheck.mjs
        carTry, // tools/carcheck.mjs
        endTry, // tools/endcheck.mjs
        endTables,
        karmaTry, // tools/karmacheck.mjs
        karmaMessages,
        reactTry, // tools/reactcheck.mjs
        pathTry, // tools/pathcheck.mjs
        invTry, // tools/invcheck.mjs
        lightTry, // tools/lightcheck.mjs
        statusTry, // tools/statuscheck.mjs
        critTry, // tools/critcheck.mjs
        burstTry, // tools/burstcheck.mjs
        spatialList, // tools/spatialcheck.mjs
        spatialTry,
        pipTexts, // tools/pipcheck.mjs
        pipTry,
        explTry, // tools/explcheck.mjs
        ageMaps, // tools/agecheck.mjs
        ageTry,
        xpTry, // tools/xpcheck.mjs
        seqTry, // tools/seqcheck.mjs
        logTry, // tools/logcheck.mjs
        deathTry, // tools/deathcheck.mjs
        percTry, // tools/perccheck.mjs
        sightTry, // tools/sightcheck.mjs
        saveCheck, // tools/savecheck.mjs
        invOpTry, // tools/invopcheck.mjs
        protoTry, // tools/protocheck.mjs
        portalTry, // tools/portalcheck.mjs
        portalWalk,
        turnTry, // tools/turncheck.mjs
        stealTry, // tools/stealcheck.mjs
        queueTry, // tools/queuecheck.mjs
        fidMapTry, // tools/fidcheck.mjs
        fidDudeTry,
        fidDeathTry,
        elevatorTry, // tools/elevatorcheck.mjs
        flagMapTry, // tools/flagcheck.mjs
        animSeqTry, // tools/animcheck.mjs
        walkOffsetTry, // tools/animcheck.mjs --parts walk
        weaponSwapTry, // tools/animcheck.mjs --parts swap
        combatAnimTry, // tools/combatanimcheck.mjs
        figOffsetTry, // tools/figcheck.mjs
        healTry, // tools/healcheck.mjs
        reloadTry, // tools/reloadcheck.mjs
        trapTry, // tools/trapcheck.mjs
        sneakTry, // tools/sneakcheck.mjs
        doorTry, // tools/doorcheck.mjs
        drugTry, // tools/drugcheck.mjs
        radTry, // tools/radcheck.mjs
        charTry, // tools/charcheck.mjs
        procTry, // tools/proccheck.mjs
        apTry, // tools/apcheck.mjs
        // the skill checker (skillcheck.ts), for tools/skillcheck.mjs
        skillLockState: skill.skillLockState,
        skillLockPrepare: skill.skillLockPrepare,
        skillLogSince: skill.skillLogSince,
        skillOpenTry: skill.skillOpenTry,
        skillValues: skill.skillValues,
        skillDrug: skill.skillDrug,
        skillUseOn: skill.skillUseOn,
        skillVars: skill.skillVars,
        skillMessage: skill.skillMessage,
        skillWritesStart: skill.skillWritesStart,
        skillWritesTake: skill.skillWritesTake,
        skillHeal: skill.skillHeal,
    }
}

if (typeof window !== 'undefined' && (Config.engine.debug || /(^|[#&])agent(=1)?(&|$)/.test(location.hash))) {
    installAutocheck()
}
