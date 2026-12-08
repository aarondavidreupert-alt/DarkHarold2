// The sneak checker's in-page half (tools/sneakcheck.mjs, npm run sneakcheck). DH2 test tooling, no CE
// counterpart; installed with dh2check (src/autocheck.ts).
//
// One case: the player sneaking or not (with its queued sneak event), a Sneak skill value, maybe
// Silent Running / Silent Death and a party member better at Sneak, then one action:
//   - toggle: Sneak from the skilldex (skillUse, CE actions.cc _action_skill_use → dudeToggleState);
//   - event: the queued sneak event fires (CE queue.cc → critter.cc sneakEventProcess);
//   - leave: the map is left (Scripting.queueLeavingMap on the sneak event, CE queue.cc _queue_leaving_map →
//     _critter_sneak_clear);
//   - run: the run command (Critter.stopSneakToRun, CE animation.cc _dude_run);
//   - walk: a running walkTo (CE animation.cc animationRegisterRunToTile — the dude sneaking walks);
//   - silentDeath: the melee damage condition (Combat.silentDeathApplies, CE combat.cc
//     attackCompute) for the player's and the defender's rotations and who-hit-me.
// The Sneak roll is forced through the roll hook. Reported: sneaking / working afterwards, the rolls,
// the queued sneak events' delays, whether the walk ran, whether Silent Death applied.
import { world } from './state/world.js'
import type { Critter } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import * as Scripting from './scripting.js'
import { Combat } from './combat.js'
import { skillUse, scheduleSneakEvent } from './skillUse.js'
import { hexInDirectionDistance } from './geometry/hexGrid.js'
import { SKILL_NAMES } from './skills.js'
import { RollResult, setRollHook } from './util.js'

export interface SneakCase {
    action: 'toggle' | 'event' | 'leave' | 'run' | 'walk' | 'silentDeath'
    sneaking: boolean // sneaking before (its event queued, the roll before a success)
    sneak: number // the player's Sneak skill
    roll: 'S' | 'F' | 'C' | 'X'
    silentRunning: boolean
    silentDeath: boolean // the perk
    helper: number // a party member with Sneak this much above the player's (0 none)
    rot: number // the player's rotation (silentDeath)
    defRot: number // the defender's rotation
    hitMe: boolean // the defender's who-hit-me is the player
}

export interface SneakResult {
    case: number
    error?: string
    sneaking?: boolean
    working?: boolean
    rolls?: { chance: number; player: boolean }[]
    events?: number[] // the player's queued sneak events, their delays
    ran?: boolean // walk: whether it ran
    applies?: boolean // silentDeath
    userSneak?: number
    helperSneak?: number
    helperBest?: string
}

function bestSkill(c: Critter): string {
    let best = SKILL_NAMES[0]!
    let bestValue = 0
    for (const s of SKILL_NAMES) {
        const v = c.getSkill(s)
        if (v > bestValue) {
            best = s
            bestValue = v
        }
    }
    return best
}

function setSkill(c: Critter, skill: string, to: number): void {
    c.skills.setBase(skill, c.skills.getBase(skill) + to - c.getSkill(skill))
}

const ROLLS: Record<SneakCase['roll'], RollResult> = {
    S: RollResult.Success,
    C: RollResult.CriticalSuccess,
    F: RollResult.Failure,
    X: RollResult.CriticalFailure,
}

export function sneakTry(cases: SneakCase[]): SneakResult[] {
    const p = world.player as Critter
    const events = Scripting.timeEventList
    const out: SneakResult[] = []
    const keep = {
        sneak: p.skills.getBase('Sneak'),
        perks: p.perks.slice(),
        sneaking: p.isSneaking,
        working: p.sneakWorking,
        rot: p.orientation,
        getAnimation: p.getAnimation,
        inventory: p.inventory,
        left: p.leftHand,
        right: p.rightHand,
    }
    const own = () => events.filter((e) => e.obj === p && e.userdata === 'sneak')
    const clearOwn = () => {
        for (const e of own()) {
            events.splice(events.indexOf(e), 1)
        }
    }
    try {
        for (let i = 0; i < cases.length; i++) {
            const c = cases[i]!
            let helper: Critter | null = null
            let defender: Critter | null = null
            const rolls: SneakResult['rolls'] = []
            try {
                clearOwn()
                p.perks = keep.perks.filter((x) => x !== 'Silent Running' && x !== 'Silent Death')
                if (c.silentRunning) {
                    p.perks.push('Silent Running')
                }
                if (c.silentDeath) {
                    p.perks.push('Silent Death')
                }
                setSkill(p, 'Sneak', c.sneak)
                p.isSneaking = false
                p.sneakWorking = false
                if (c.sneaking) {
                    // sneaking since a successful roll, its next event queued
                    setRollHook(() => RollResult.Success)
                    p.isSneaking = true
                    scheduleSneakEvent(p)
                    setRollHook(null)
                }
                if (c.helper > 0) {
                    helper = createObjectWithPID(0x1000000 | 9) as Critter
                    helper.position = { ...p.position }
                    setSkill(helper, 'Sneak', p.getSkill('Sneak') + c.helper)
                    world.gParty!.addPartyMember(helper)
                }
                setRollHook((e) => {
                    if (e.type !== 'skill') {
                        return undefined
                    }
                    rolls.push({ chance: e.chance, player: e.player })
                    return ROLLS[c.roll]
                })
                const r: SneakResult = { case: i, rolls }
                switch (c.action) {
                    case 'toggle':
                        skillUse(p, p, 'Sneak')
                        break
                    case 'event': {
                        // as the tick loop does: off the queue, then its proc
                        const e = own()[0]
                        if (e) {
                            events.splice(events.indexOf(e), 1)
                            e.fn()
                        }
                        break
                    }
                    case 'leave':
                        // Scripting.queueLeavingMap on the player's sneak events only (the map's
                        // other events stay)
                        for (const e of own()) {
                            if (e.leaveMap === 'keep' || (e.leaveMap && !e.leaveMap())) {
                                continue
                            }
                            events.splice(events.indexOf(e), 1)
                        }
                        break
                    case 'run':
                        p.stopSneakToRun()
                        break
                    case 'walk': {
                        // the move art is never there: walkTo stops before moving and says which it wanted
                        let wanted: string | null = null
                        // carrying nothing (the boot inventory overloads the player: it would walk)
                        p.inventory = []
                        p.leftHand = undefined
                        p.rightHand = undefined
                        // (canRun → hasAnimation still sees the real art)
                        const anyP = p as unknown as {
                            getAnimation: (a: string) => string
                            hasAnimation: (a: string) => boolean
                        }
                        const fake = (a: string) => {
                            wanted = a
                            return '__sneakcheck_none__'
                        }
                        const keepHas = anyP.hasAnimation
                        anyP.hasAnimation = (a: string) => {
                            anyP.getAnimation = keep.getAnimation
                            const has = keepHas.call(p, a)
                            anyP.getAnimation = fake
                            return has
                        }
                        anyP.getAnimation = fake
                        try {
                            for (let d = 0; d < 6 && wanted === null; d++) {
                                p.walkTo(hexInDirectionDistance(p.position, d, 3), true)
                            }
                        } finally {
                            anyP.getAnimation = keep.getAnimation
                            anyP.hasAnimation = keepHas
                            p.inventory = keep.inventory
                            p.leftHand = keep.left
                            p.rightHand = keep.right
                        }
                        if (wanted === null) {
                            throw new Error('no path around the player')
                        }
                        r.ran = wanted === 'run'
                        break
                    }
                    case 'silentDeath': {
                        defender = createObjectWithPID(0x1000000 | 9) as Critter
                        p.orientation = c.rot
                        defender.orientation = c.defRot
                        defender.whoHitMe = c.hitMe ? p : null
                        const proto = Combat.prototype as unknown as {
                            silentDeathApplies: (a: Critter, d: Critter) => boolean
                        }
                        r.applies = proto.silentDeathApplies.call(null, p, defender)
                        break
                    }
                }
                setRollHook(null)
                r.sneaking = !!p.isSneaking
                r.working = !!p.sneakWorking
                r.events = own().map((e) => e.ticks)
                r.userSneak = p.getSkill('Sneak')
                r.helperSneak = helper?.getSkill('Sneak')
                r.helperBest = helper ? bestSkill(helper) : undefined
                out.push(r)
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            } finally {
                setRollHook(null)
                if (helper) {
                    world.gParty!.removePartyMember(helper)
                }
            }
        }
    } finally {
        clearOwn()
        ;(p as unknown as { getAnimation: unknown }).getAnimation = keep.getAnimation
        p.inventory = keep.inventory
        p.leftHand = keep.left
        p.rightHand = keep.right
        p.skills.setBase('Sneak', keep.sneak)
        p.perks = keep.perks
        p.orientation = keep.rot
        p.isSneaking = keep.sneaking
        p.sneakWorking = keep.working
        if (p.isSneaking) {
            scheduleSneakEvent(p)
        }
    }
    return out
}
