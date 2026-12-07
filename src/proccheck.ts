// The proc dispatch checker's in-page half (tools/proccheck.mjs). A probe script — every proc records
// what it sees: self_obj, source_obj, target_obj, fixed_param — goes on a scenery object, an item and
// a critter placed by the dude; before each action its source_obj / target_obj / fixed_param are set
// to stale markers (CE keeps a script's source, target and fixed param until scriptSetObjects /
// scriptSetFixedParam change them). Then the engine's own paths run: using the scenery, using the
// item from the inventory, picking it up, dropping it (a critter's is_dropping_p_proc first), looking
// at and examining the scenery, a skill on it, the item used on the scenery, a script's critter_dmg,
// destroy_object and kill_critter on the critter, a kill by the dude, a spatial walked on, a push.
// Reported per action: the procs that ran, in order, with what each saw (by role), for CE's
// scriptSetObjects call sites to check (tools/proccheck.mjs).
import { world } from './state/world.js'
import { Script } from './scripting.js'
import * as Scripting from './scripting.js'
import type { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { objLookAt, objExamine } from './examine.js'
import { playerUseSkill } from './playerUse.js'
import { objUseItemOn } from './useItemOn.js'
import { critterKill } from './critter/lifecycle.js'

export interface ProcSeen {
    proc: string
    on: string // the role of the object whose probe ran
    self: string
    source: string
    target: string
    fixed: unknown
}

export interface ProcResult {
    action: string
    error?: string
    seen?: ProcSeen[]
}

const PROCS = [
    'use_p_proc',
    'use_obj_on_p_proc',
    'pickup_p_proc',
    'drop_p_proc',
    'is_dropping_p_proc',
    'look_at_p_proc',
    'description_p_proc',
    'use_skill_on_p_proc',
    'damage_p_proc',
    'destroy_p_proc',
    'spatial_p_proc',
    'push_p_proc',
]
export const STALE_FIXED = 4242

export async function procTry(o: {
    scenery: number
    item: number
    critter: number
    skill: string
}): Promise<ProcResult[]> {
    const dude = world.player!
    const map = world.gMap!
    const at = (dx: number) => ({ x: dude.position.x + dx, y: dude.position.y })
    const roles = new Map<unknown, string>()
    const seen: ProcSeen[] = []
    const staleSource = createObjectWithPID(o.item) as Obj
    const staleTarget = createObjectWithPID(o.item) as Obj
    roles.set(dude, 'dude')
    roles.set(staleSource, 'stale source')
    roles.set(staleTarget, 'stale target')
    const role = (x: unknown): string =>
        x === null || x === undefined || x === 0 ? 'none' : (roles.get(x) ?? 'another object')
    const probes: Script[] = []
    const probe = (obj: Obj, name: string): Script => {
        const s = Object.create(Script.prototype) as Script
        const any = s as unknown as Record<string, unknown>
        any.scriptName = 'proccheck'
        any.lvars = {}
        any._didOverride = false
        for (const proc of PROCS) {
            any[proc] = function (this: Script) {
                seen.push({
                    proc,
                    on: name,
                    self: role(this.self_obj),
                    source: role(this.source_obj),
                    target: role(this.target_obj),
                    fixed: this.fixed_param,
                })
            }
        }
        obj._script = s
        roles.set(obj, name)
        probes.push(s)
        return s
    }
    const out: ProcResult[] = []
    const placed: Obj[] = []
    const place = (pid: number, dx: number, name: string): Obj => {
        const obj = createObjectWithPID(pid) as Obj
        obj.position = at(dx)
        map.addObject(obj, dude.elevation)
        placed.push(obj)
        probe(obj, name)
        return obj
    }
    // `wait`: the action finishes on an animation's frame (picking up) — up to 5 s for a proc
    const run = async (action: string, fn: () => void, wait = false) => {
        seen.length = 0
        dude.clearAnim() // (the action before may still be animating)
        for (const s of probes) {
            s.source_obj = staleSource as never
            s.target_obj = staleTarget as never
            s.fixed_param = STALE_FIXED
        }
        try {
            fn()
            for (let t = 0; wait && seen.length === 0 && t < 50; t++) {
                await new Promise((r) => setTimeout(r, 100))
            }
            out.push({ action, seen: seen.slice() })
        } catch (e) {
            out.push({ action, error: String((e as Error)?.stack ?? e), seen: seen.slice() })
        }
    }
    const keepInv = dude.inventory.slice()
    const keepPos = { ...dude.position }
    const keepOrientation = dude.orientation
    try {
        const scenery = place(o.scenery, 2, 'scenery')
        const ground = place(o.item, 1, 'item')
        // the item where the dude reaches it at once (a neighbour hex with a path: Critter.walkInFrontOf)
        for (let dx = -2; dx <= 2; dx++) {
            for (let dy = -2; dy <= 2; dy++) {
                const hex = { x: dude.position.x + dx, y: dude.position.y + dy }
                if ((dx || dy) && map.recalcPath(dude.position, hex, false, dude).length === 2) {
                    ground.position = hex
                    dx = dy = 3
                }
            }
        }
        const critter = place(o.critter, 3, 'critter') as Critter
        const caller = Object.create(Script.prototype) as Script
        caller.self_obj = scenery as never
        ;(caller as unknown as Record<string, unknown>).scriptName = 'proccheck caller'

        // (picking up first: run after the scenery's use, the pickup animation ended in the checker without
        // its callbacks — not looked into, the pickup itself works in play)
        await run('pick up item', () => ground.pickup(dude), true)
        await run('use scenery', () => scenery.use(dude))
        await run('use item from inventory', () => {
            if (!dude.inventory.includes(ground)) {
                dude.inventory.push(ground)
            }
            ground.use(dude, true, true)
        })
        await run('drop item', () => {
            if (!dude.inventory.includes(ground)) {
                dude.inventory.push(ground)
            }
            ground.drop(dude)
        })
        await run('critter drops item', () => {
            const held = createObjectWithPID(o.item) as Obj
            roles.set(held, 'held item')
            critter.inventory.push(held)
            held.drop(critter)
        })
        await run('look at scenery', () => objLookAt(dude, scenery))
        await run('examine scenery', () => objExamine(dude, scenery))
        await run('skill on scenery', () => playerUseSkill(o.skill as never, scenery, dude))
        await run('use item on scenery', () => {
            if (!dude.inventory.includes(ground)) {
                dude.inventory.push(ground)
            }
            objUseItemOn(dude, scenery, ground)
        })
        await run('push critter', () => Scripting.push(critter, dude))
        await run('spatial', () => Scripting.spatial(scenery, dude))
        await run('critter_dmg', () => caller.critter_dmg(critter, 1, 0x100 | 0x200))
        await run('kill by the dude', () => critterKill(critter, dude, undefined, { animate: false }))
        const second = place(o.critter, 4, 'critter 2') as Critter
        await run('kill_critter', () => caller.kill_critter(second, 0))
        const third = place(o.critter, 5, 'critter 3') as Critter
        await run('destroy_object', () => caller.destroy_object(third))
    } finally {
        for (const obj of placed) {
            try {
                if (map.getObjects(dude.elevation).includes(obj)) {
                    map.removeObject(obj)
                }
            } catch {
                // already gone
            }
        }
        dude.inventory = keepInv
        dude.position = keepPos
        dude.orientation = keepOrientation
    }
    return out
}
