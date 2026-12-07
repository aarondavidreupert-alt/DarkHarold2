// The deep save checker's in-page half (tools/savecheck.mjs). DH2 test tooling. Per map: enter it,
// change the state as play does (seeded: objects hidden with set_obj_visibility, critters killed,
// doors locked / jammed / opened, objects turned, LVARs set, script timers added, the dude given a
// weapon with part of its ammo, a part box of ammo, armor worn), take a deep snapshot of every
// object, then
//   - save, load, and take it again: CE loadsave.cc keeps every field (objectSaveAll / _obj_load_obj
//     write and read the whole Object, the queue with queueSave / queueLoad);
//   - leave for another map and come back (the map cache, CE map.cc _map_save_in_game /
//     mapLoadSaved): the same, except the script timers, which _queue_leaving_map drops.
// npm run autocheck's save / load check (src/autocheck/snapshot.ts) compares pid, tile and dead;
// this one compares what the save carries field by field.
import { world } from './state/world.js'
import { heart } from './heart.js'
import globalState from './globalState.js'
import { assets } from './state/assets.js'
import { finishLoadingIfReady } from './gameTick.js'
import { save as gameSave, load as gameLoad, deleteSave } from './saveload.js'
import * as Scripting from './scripting.js'
import { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { critterKill } from './critter.js'
import { invenWield } from './inventoryWield.js'
import { ammoSetQuantity } from './weaponAmmo.js'
import { enterMap, plainVars, quiet, waitUntil } from './autocheck.js'

export interface SaveCheckOptions {
    map: string
    other: string // the map to leave for
    seed: number
    weapon: number // pid of a weapon for the dude, -1 none
    ammo: number // pid of its ammo, -1 none
    armor: number // pid of armor, -1 none
}

export interface SaveDiff {
    path: string
    before: unknown
    after: unknown
}

export interface SaveCheckResult {
    map: string
    status: 'ok' | 'skipped' | 'error'
    reason?: string
    changed?: string[] // what the seeded changes did
    objects?: number
    saveLoad?: SaveDiff[]
    revisit?: SaveDiff[]
}

const OBJECT_HIDDEN = 0x1
const TIMER_TAG = 900000 // userdata of the timers change() adds

function rng(seed: number) {
    let s = seed >>> 0 || 1
    return () => {
        s = (Math.imul(s, 1103515245) + 12345) >>> 0
        return s / 0x100000000
    }
}

type Snap = Record<string, unknown>

function itemSnap(o: Obj | null | undefined): unknown {
    if (!o || o.pid === undefined) {
        return null
    }
    const s: Snap = { pid: o.pid, amount: o.amount, flags: (o.flags ?? 0) >>> 0 }
    if (o.ammoQuantity !== undefined) {
        s.ammo = o.ammoQuantity
    }
    if (o.ammoTypePid !== undefined) {
        s.ammoType = o.ammoTypePid
    }
    if (o.miscCharges !== undefined) {
        s.charges = o.miscCharges
    }
    if (o.inventory?.length) {
        s.inventory = o.inventory.map(itemSnap)
    }
    return s
}

function objSnap(o: Obj): Snap {
    const s: Snap = {
        pid: o.pid,
        kind: o.type,
        tile: [o.position?.x, o.position?.y],
        elevation: o.elevation,
        orientation: o.orientation,
        flags: (o.flags ?? 0) >>> 0,
        visible: o.visible,
        // a living critter's art ends in the code of the animation it plays (walking about): left out
        art: o instanceof Critter && !o.dead ? o.art?.slice(0, -1) : o.art,
        frmPID: o.frmPID,
        name: o.name,
        open: o.open,
        locked: o.locked,
        jammed: o.jammed,
        amount: o.amount,
        light: [o.lightRadius, o.lightIntensity],
        script: o._script?.scriptName ?? null,
        lvars: o._script ? plainVars(o._script.lvars ?? {}) : null,
        inventory: o.inventory.map(itemSnap),
    }
    if (o.ammoQuantity !== undefined) {
        s.ammo = [o.ammoQuantity, o.ammoTypePid]
    }
    if (o.miscCharges !== undefined) {
        s.charges = o.miscCharges
    }
    if (o instanceof Critter) {
        s.dead = !!o.dead
        s.hp = o.getStat('HP')
        s.injuryFlags = o.injuryFlags
        s.hands = [itemSnap(o.leftHand), itemSnap(o.rightHand), itemSnap(o.armor)]
        if (o.dead) {
            // the corpse's pose: its animation and the frame it rests on
            s.pose = [o.anim, o.frame]
        }
    }
    return s
}

function deepSnapshot(withTimers: boolean): Snap {
    const p = world.player!
    const objects: Snap = {}
    for (const o of (world.gMap!.objects ?? []).flat()) {
        if (o !== p) {
            objects[o.uid] = objSnap(o)
        }
    }
    const s: Snap = {
        map: world.gMap!.name,
        elevation: world.currentElevation,
        player: {
            tile: [p.position.x, p.position.y],
            orientation: p.orientation,
            art: p.art,
            hp: p.getStat('HP'),
            activeHand: p.activeHand,
            hands: [itemSnap(p.leftHand), itemSnap(p.rightHand), itemSnap(p.armor)],
            inventory: p.inventory.map(itemSnap),
            perks: p.perks.slice(),
            traits: p.traits.slice(),
        },
        gvars: plainVars(Scripting.getGlobalVars()),
        mvars: plainVars(Scripting.getMapVars() ?? {}),
        objects,
    }
    if (withTimers) {
        s.timers = Scripting.timeEventList
            // the ones change() added: the load runs map_enter_p_proc, which may add its own
            .filter((e) => !e.cancelled && typeof e.userdata === 'number' && e.userdata >= TIMER_TAG)
            .map((e) => ({ obj: e.obj ? `${e.obj.pid}#${e.obj.uid}` : null, ticks: e.ticks, userdata: e.userdata }))
            .sort((a, b) => a.ticks - b.ticks || String(a.obj).localeCompare(String(b.obj)))
    }
    return s
}

/** Every leaf path where `a` and `b` differ. */
export function diffDeep(a: unknown, b: unknown, path = '', out: SaveDiff[] = []): SaveDiff[] {
    if (a === b) {
        return out
    }
    const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
    if (isObj(a) && isObj(b) && Array.isArray(a) === Array.isArray(b)) {
        const keys = new Set([...Object.keys(a), ...Object.keys(b)])
        for (const k of keys) {
            diffDeep(a[k], b[k], path ? `${path}.${k}` : k, out)
        }
        return out
    }
    if (Number.isNaN(a) && Number.isNaN(b)) {
        return out
    }
    out.push({ path, before: a ?? null, after: b ?? null })
    return out
}

/** The seeded changes play could make. */
function change(o: SaveCheckOptions): string[] {
    const r = rng(o.seed)
    const p = world.player!
    const done: string[] = []
    const objs = (world.gMap!.objects ?? []).flat().filter((x) => x !== p)
    for (const x of objs) {
        const roll = r()
        // (not one in an animation: its corpse would settle on a frame later, a knockdown first)
        if (x instanceof Critter && !x.dead && !x.isPlayer && !x.inAnim() && roll < 0.12) {
            critterKill(x, undefined, false, { animate: false })
            done.push(`killed ${x.pid}#${x.uid}`)
        } else if (roll < 0.2) {
            x.visible = false
            x.flags = (x.flags ?? 0) | OBJECT_HIDDEN
            done.push(`hid ${x.pid}#${x.uid}`)
        } else if (x.type === 'scenery' && x.subtype === 'door' && !x._script && roll < 0.5) {
            // (a door script sets its lock itself in map_enter_p_proc, which a load runs)
            x.locked = r() < 0.5
            x.jammed = r() < 0.3
            done.push(`door ${x.pid}#${x.uid} locked ${x.locked} jammed ${x.jammed}`)
        } else if (x instanceof Critter && roll < 0.6) {
            // (one-direction art is drawn at rotation 0, renderer.ts: critters only)
            x.orientation = Math.floor(r() * 6)
        }
        if (x._script && r() < 0.3) {
            // (past the ones scripts use: map_enter_p_proc, which a load runs, sets its own)
            const n = 60 + Math.floor(r() * 4)
            x._script.lvars[n] = Math.floor(r() * 1000)
            done.push(`lvar ${x._script.scriptName}[${n}] of ${x.pid}#${x.uid}`)
        }
        if (x._script && r() < 0.15) {
            x._script.add_timer_event(x, 100 + Math.floor(r() * 10000), TIMER_TAG + Math.floor(r() * 10))
            done.push(`timer on ${x.pid}#${x.uid}`)
        }
    }
    if (o.weapon >= 0) {
        const w = createObjectWithPID(o.weapon)
        p.inventory.push(w)
        invenWield(p, w, 'rightHand')
        ammoSetQuantity(w, Math.floor(r() * 5))
        done.push(`weapon ${o.weapon} in the right hand`)
    }
    if (o.ammo >= 0) {
        const a = createObjectWithPID(o.ammo)
        a.amount = 3
        ammoSetQuantity(a, 1)
        p.inventory.push(a)
        done.push(`ammo ${o.ammo} × 3, top box 1`)
    }
    if (o.armor >= 0) {
        const a = createObjectWithPID(o.armor)
        p.inventory.push(a)
        invenWield(p, a, 'leftHand')
        done.push(`armor ${o.armor} worn`)
    }
    p.setIdleArt()
    return done
}

async function saveAndLoad(name: string): Promise<boolean> {
    const id = await new Promise<number>((r) => gameSave('savecheck ' + name, -1, r))
    const oldStats = world.player!.stats
    gameLoad(id)
    const done = await waitUntil(() => {
        if (globalState.isLoading && assets.loadingAssetsLoaded === assets.loadingAssetsTotal) {
            finishLoadingIfReady()
        }
        return world.player!.stats !== oldStats && !globalState.isLoading
    }, 60000)
    await new Promise<void>((r) => deleteSave(id, r))
    return done
}

export async function saveCheck(o: SaveCheckOptions): Promise<SaveCheckResult> {
    const result: SaveCheckResult = { map: o.map, status: 'ok' }
    try {
        if (!(await enterMap(o.map))) {
            return { ...result, status: 'error', reason: 'map did not load' }
        }
        const why = quiet()
        if (why) {
            return { ...result, status: 'skipped', reason: why }
        }
        heart.paused = true
        let before: Snap
        try {
            result.changed = change(o)
            before = deepSnapshot(true)
            result.objects = Object.keys(before.objects as Snap).length
            if (!(await saveAndLoad(o.map))) {
                return { ...result, status: 'error', reason: 'load did not finish' }
            }
            result.saveLoad = diffDeep(before, deepSnapshot(true))
        } finally {
            heart.paused = false
        }
        // the map cache: away and back (the loaded state is the one compared, as it is the same)
        const back = deepSnapshot(false)
        if (!(await enterMap(o.other, 300)) || !(await enterMap(o.map, 300))) {
            return { ...result, status: 'error', reason: 'map change did not finish' }
        }
        heart.paused = true
        try {
            quiet()
            const after = deepSnapshot(false)
            // the dude arrives where the map puts him, the other map's state is not this one's
            delete (back.player as Snap).tile
            delete (after.player as Snap).tile
            delete (back.player as Snap).orientation
            delete (after.player as Snap).orientation
            // the GVARs and MVARs the map scripts set on entry
            delete back.gvars
            delete after.gvars
            delete back.mvars
            delete after.mvars
            // what map_enter_p_proc does on the way back: objects it creates, the ones it shows or
            // hides, the LVARs it sets; a living critter walks about and turns in the frames of the
            // two map changes
            const bo = back.objects as Record<string, Snap>,
                ao = after.objects as Record<string, Snap>
            for (const k of Object.keys(ao)) {
                if (!(k in bo)) {
                    delete ao[k]
                }
            }
            // (and the scripted objects that destroy themselves on entry)
            for (const k of Object.keys(bo)) {
                if (!(k in ao) && bo[k].script !== null) {
                    delete bo[k]
                }
            }
            for (const s of [bo, ao]) {
                for (const v of Object.values(s)) {
                    if (v.script !== null) {
                        delete v.visible
                        delete v.flags
                        delete v.lvars
                    }
                    if (v.dead === false) {
                        delete v.tile
                        delete v.orientation
                    }
                    // scripts move scenery about (artemple's dart traps, atsrtrp*: move_to of the
                    // dart when the dude arrives on the trap's spatial)
                    if (v.kind === 'scenery') {
                        delete v.tile
                    }
                }
            }
            result.revisit = diffDeep(back, after)
        } finally {
            heart.paused = false
        }
    } catch (e) {
        heart.paused = false
        return { ...result, status: 'error', reason: String((e as Error)?.stack ?? e) }
    }
    return result
}
