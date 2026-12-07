// The perception checker's in-page half (tools/perccheck.mjs). Per case an observer (a proto critter,
// PER and facing set, multihex or not) and a target (the dude — sneaking, with Sneak working or not —
// or a proto critter; multihex or not; with an active Stealth Boy or not) stand on tiles near the
// dude, on the same elevation or not, in combat or not; reported: isWithinPerception (CE combat_ai.cc)
// and obj_can_hear_obj (CE interpreter_extra.cc opObjectCanHearObject), with the observer's PER and the
// target's Sneak as DH2 has them. The dude's position, elevation, sneaking state and the combat flag
// are put back.
import { world } from './state/world.js'
import type { Critter } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { isWithinPerception } from './perception.js'
import { Script } from './scripting.js'

const OBJECT_MULTIHEX = 0x800

export interface PercCase {
    observer: number // pid
    observerTile: number
    rotation: number
    per: number
    observerMultihex: boolean
    target: 'dude' | number // pid
    targetTile: number
    targetMultihex: boolean
    otherElevation: boolean // the target one elevation up
    stealth: boolean
    sneaking: boolean
    sneakWorking: boolean
    sneak: number // the dude's Sneak skill points (base)
    inCombat: boolean
}

export interface PercResult {
    case: number
    error?: string
    within?: boolean
    hear?: number
    facts?: { per: number; sneak: number; elevation: number }
}

const pos = (tile: number) => ({ x: tile % 200, y: Math.floor(tile / 200) })

export function percTry(cases: PercCase[]): PercResult[] {
    const p = world.player! as Critter & { isSneaking?: boolean; sneakWorking?: boolean }
    const keep = {
        position: { ...p.position },
        elevation: p.elevation,
        sneaking: p.isSneaking,
        working: p.sneakWorking,
        stealth: p.stealthActive,
        flags: p.flags,
        sneak: p.skills.getBase('Sneak'),
        inCombat: world.inCombat,
    }
    const out: PercResult[] = []
    const script = Object.create(Script.prototype) as Script
    try {
        cases.forEach((c, i) => {
            try {
                const observer = createObjectWithPID(c.observer) as Critter
                observer.position = pos(c.observerTile)
                observer.elevation = keep.elevation
                observer.orientation = c.rotation
                observer.stats.setBase('PER', c.per)
                observer.flags = c.observerMultihex
                    ? ((observer.flags ?? 0) | OBJECT_MULTIHEX) >>> 0
                    : ((observer.flags ?? 0) & ~OBJECT_MULTIHEX) >>> 0
                const target = c.target === 'dude' ? p : (createObjectWithPID(c.target) as Critter)
                target.position = pos(c.targetTile)
                target.elevation = keep.elevation + (c.otherElevation ? 1 : 0)
                target.flags = c.targetMultihex
                    ? ((target.flags ?? 0) | OBJECT_MULTIHEX) >>> 0
                    : ((target.flags ?? 0) & ~OBJECT_MULTIHEX) >>> 0
                target.stealthActive = c.stealth
                p.isSneaking = c.sneaking
                p.sneakWorking = c.sneakWorking
                p.skills.setBase('Sneak', c.sneak)
                world.inCombat = c.inCombat
                const within = isWithinPerception(observer, target)
                const hear = script.obj_can_hear_obj(observer, target)
                out.push({
                    case: i,
                    within,
                    hear,
                    facts: {
                        per: observer.getStat('PER'),
                        sneak: target.type === 'critter' ? target.getSkill('Sneak') : 0,
                        elevation: target.elevation - observer.elevation,
                    },
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            } finally {
                p.position = { ...keep.position }
                p.elevation = keep.elevation
                p.flags = keep.flags
                p.stealthActive = keep.stealth
            }
        })
    } finally {
        p.position = keep.position
        p.elevation = keep.elevation
        p.isSneaking = keep.sneaking
        p.sneakWorking = keep.working
        p.stealthActive = keep.stealth
        p.flags = keep.flags
        p.skills.setBase('Sneak', keep.sneak)
        world.inCombat = keep.inCombat
    }
    return out
}
