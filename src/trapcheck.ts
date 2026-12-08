// The explosive checker's in-page half (tools/trapcheck.mjs, npm run trapcheck). DH2 test tooling, no CE
// counterpart; installed with dh2check (src/autocheck.ts).
//
// One case: dynamite or plastic explosives (one, or a stack) in the player's hand or inventory list,
// maybe already armed and ticking, used as the player does — from the hand on the interface bar
// (Obj.use, CE proto_instance.cc _obj_use_item) or from the inventory window (Obj.use fromInventory,
// CE inventory.cc GAME_MOUSE_ACTION_MENU_ITEM_USE) — the Set Timer window answering some seconds or
// Cancel, the Traps roll forced (or Demolition Expert, or a party member better at Traps). Reported:
// the messages, the rolls, where every explosive is afterwards (hand, list, the ground at the player's
// feet), its pid, the queued explosion (delay, failure) or an explosion at once. Explosions are not
// run (Obj.explode records), and a combat the dropped explosive would start is recorded, not started.
import { world } from './state/world.js'
import type { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { Obj as ObjClass } from './object.js'
import * as Scripting from './scripting.js'
import { Combat } from './combat.js'
import { scheduleExplosion } from './object/Obj.js'
import { setTimerOverrides } from './uiBarter/swap.js'
import { SKILL_NAMES } from './skills.js'
import { RollResult, setRollHook, getMessage } from './util.js'
import { skillLogSince } from './skillcheck.js'

export interface TrapCase {
    pid: number // 51 dynamite, 85 plastic explosives
    armed: boolean // already armed (206 / 209) and ticking
    n: number // a stack of this many
    where: 'hand' | 'list'
    path: 'hand' | 'inventory' // the interface bar or the inventory window
    seconds: number // the Set Timer window's answer (10–180), −1 Cancel
    roll: 'S' | 'F' | 'C' | 'X' | null
    demolition: boolean // Demolition Expert
    helper: number // a party member with Traps this much above the player's (0 none)
    spare: boolean // another unarmed one of the same in the list (itemReplace refills the hand)
    other: number // a drug pid in the list before it (0 none)
}

export interface TrapPlace {
    pid: number
    n: number
    at: string // 'hand', 'list:<index>', 'ground', 'gone'
    event?: { ticks: number; failure: boolean } // its queued explosion
}

export interface TrapResult {
    case: number
    error?: string
    log?: string[]
    rolls?: { chance: number; player: boolean }[]
    places?: TrapPlace[] // the explosives, in the list's order (the hand first)
    list?: { pid: number; n: number }[]
    exploded?: { pid: number; min: number; max: number }[]
    combat?: boolean
    userTraps?: number
    helperTraps?: number
    helperBest?: string
    msgs?: Record<string, string>
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const EXPLOSIVE_PIDS = [51, 85, 206, 209]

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

export async function trapTry(cases: TrapCase[]): Promise<TrapResult[]> {
    const p = world.player as Critter
    const map = world.gMap!
    const any = p as unknown as Record<string, unknown>
    const out: TrapResult[] = []
    const keep = {
        inventory: p.inventory,
        left: p.leftHand,
        right: p.rightHand,
        hand: any.activeHand,
        perks: p.perks.slice(),
    }
    const proto = ObjClass.prototype as unknown as Record<string, unknown>
    const keepExplode = proto.explode
    const keepStart = Combat.start
    let exploded: TrapResult['exploded'] = []
    let combat = false
    proto.explode = function (this: Obj, _src: unknown, min: number, max: number) {
        exploded!.push({ pid: this.pid, min, max })
        return true
    }
    ;(Combat as unknown as { start: () => void }).start = () => {
        combat = true
    }
    try {
        for (let i = 0; i < cases.length; i++) {
            const c = cases[i]!
            let helper: Critter | null = null
            const made: Obj[] = []
            try {
                exploded = []
                combat = false
                p.perks = keep.perks.filter((x) => x !== 'Demolition Expert')
                if (c.demolition) {
                    p.perks.push('Demolition Expert')
                }
                const inv: Obj[] = []
                if (c.other) {
                    const d = createObjectWithPID(c.other) as Obj
                    inv.push(d)
                }
                const ex = createObjectWithPID(c.armed ? (c.pid === 51 ? 206 : 209) : c.pid) as Obj
                ex.amount = c.where === 'hand' ? 1 : c.n
                made.push(ex)
                if (c.armed) {
                    scheduleExplosion(ex, 1200, false)
                }
                if (c.spare) {
                    const s = createObjectWithPID(c.pid) as Obj
                    inv.push(s)
                    made.push(s)
                }
                p.leftHand = undefined
                p.rightHand = undefined
                any.activeHand = 'rightHand'
                if (c.where === 'hand') {
                    p.rightHand = ex as never
                } else {
                    inv.push(ex)
                }
                p.inventory = inv
                if (c.helper > 0) {
                    helper = createObjectWithPID(0x1000000 | 9) as Critter
                    helper.position = { ...p.position }
                    const h = helper
                    const raise = (skill: string, to: number) =>
                        h.skills.setBase(skill, h.skills.getBase(skill) + to - h.getSkill(skill))
                    raise('Traps', p.getSkill('Traps') + c.helper)
                    world.gParty!.addPartyMember(helper)
                }
                const rolls: TrapResult['rolls'] = []
                setRollHook((e) => {
                    if (e.type !== 'skill') {
                        return undefined
                    }
                    rolls.push({ chance: e.chance, player: e.player })
                    return c.roll
                        ? c.roll === 'S'
                            ? RollResult.Success
                            : c.roll === 'C'
                              ? RollResult.CriticalSuccess
                              : c.roll === 'X'
                                ? RollResult.CriticalFailure
                                : RollResult.Failure
                        : undefined
                })
                setTimerOverrides([c.seconds])
                const before = new Set(map.getObjects())
                const mark = skillLogSince(-1).seq
                const userTraps = p.getSkill('Traps')
                ex.use(p, undefined, c.path === 'inventory')
                for (let k = 0; k < 5; k++) {
                    await sleep(0)
                }
                setRollHook(null)
                setTimerOverrides([])
                // where the explosives are
                const events = Scripting.timeEventList
                const eventOf = (o: Obj) => {
                    const e = events.find(
                        (x) => x.obj === o && (x.userdata === 'explosion' || x.userdata === 'explosionFailure'),
                    )
                    return e ? { ticks: e.ticks, failure: e.userdata === 'explosionFailure' } : undefined
                }
                const places: TrapPlace[] = []
                const seen = new Set<Obj>()
                const add = (o: Obj, at: string) => {
                    seen.add(o)
                    places.push({ pid: o.pid, n: o.amount ?? 1, at, event: eventOf(o) })
                }
                if (p.rightHand && EXPLOSIVE_PIDS.includes((p.rightHand as unknown as Obj).pid)) {
                    add(p.rightHand as unknown as Obj, 'hand')
                }
                p.inventory.forEach((o, k) => {
                    if (EXPLOSIVE_PIDS.includes(o.pid)) {
                        add(o, 'list:' + k)
                    }
                })
                map.drainRemovalQueue() // (removeObject only queues it)
                const here = (o: Obj) => o.position.x === p.position.x && o.position.y === p.position.y
                for (const o of map.getObjects()) {
                    if (EXPLOSIVE_PIDS.includes(o.pid) && !seen.has(o) && here(o) && !before.has(o)) {
                        add(o, 'ground')
                    }
                }
                out.push({
                    case: i,
                    log: skillLogSince(mark).lines,
                    rolls,
                    places,
                    list: p.inventory.map((o) => ({ pid: o.pid, n: o.amount ?? 1 })),
                    exploded: exploded.slice(),
                    combat,
                    userTraps,
                    helperTraps: helper?.getSkill('Traps'),
                    helperBest: helper ? bestSkill(helper) : undefined,
                    msgs:
                        i === 0
                            ? {
                                  'proto:589': getMessage('proto', 589) ?? '',
                                  'proto:590': getMessage('proto', 590) ?? '',
                                  'misc:4000': getMessage('misc', 4000) ?? '',
                              }
                            : undefined,
                })
                // clean up: the queued explosions, the explosives put down
                for (let k = events.length - 1; k >= 0; k--) {
                    const e = events[k]!
                    if (e.userdata === 'explosion' || e.userdata === 'explosionFailure') {
                        events.splice(k, 1)
                    }
                }
                for (const o of map.getObjects().slice()) {
                    if (EXPLOSIVE_PIDS.includes(o.pid) && here(o) && !before.has(o)) {
                        map.destroyObject(o)
                    }
                }
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            } finally {
                setRollHook(null)
                setTimerOverrides([])
                if (helper) {
                    world.gParty!.removePartyMember(helper)
                }
            }
        }
    } finally {
        proto.explode = keepExplode
        ;(Combat as unknown as { start: typeof keepStart }).start = keepStart
        p.inventory = keep.inventory
        p.leftHand = keep.left
        p.rightHand = keep.right
        any.activeHand = keep.hand
        p.perks = keep.perks
    }
    return out
}
