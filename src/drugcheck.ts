// The drug checker's in-page half (tools/drugcheck.mjs, npm run drugcheck). DH2 test tooling, no CE
// counterpart; installed with dh2check (src/autocheck.ts).
//
// One case: the player or another critter, a drug of the protos, doses of it still queued, the
// player addicted to it or not, a withdrawal of it (or of another drug) pending or running, Chem
// Reliant / Chem Resistant / Flower Child, the RNG seeded; then one action:
//   - take: the drug is used (drugs.ts useDrug, CE item.cc _item_d_take_drug);
//   - dose: its first queued dose wears off (CE drugEffectEventProcess);
//   - wdStart / wdEnd: the withdrawal event fires (CE withdrawalEventProcess);
//   - leave: the map is left (the events' leaveMap, CE _item_d_clear / _item_wd_clear).
// Reported: the messages, the stats' bonus layer and values, HP, death, the critter's drug and
// withdrawal events afterwards, the addiction GVARs and the ADDICT indicator, and the drug's proto.
import { world } from './state/world.js'
import type { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import * as Scripting from './scripting.js'
import { useDrug, restoreDrugEvent, ADDICTION_KARMA_GVARS } from './drugs.js'
import { STAT_NAME_BY_ID, STAT_CURRENT_HIT_POINTS } from './statIds.js'
import { randomSeedExact, randomBetween } from './random.js'
import { hexInDirectionDistance } from './geometry/hexGrid.js'
import { skillLogSince } from './skillcheck.js'
import { getMessage } from './util.js'

export interface DrugCase {
    pid: number
    user: 'dude' | 'npc'
    action: 'take' | 'dose' | 'wdStart' | 'wdEnd' | 'leave'
    doses: number // its doses still queued (each the first delayed effect)
    addicted: boolean // the player's GVAR for it
    wd: 'none' | 'pending' | 'active' // a withdrawal of `wdPid`
    wdPid: number // the drug whose withdrawal it is (this one or another)
    reliant: boolean
    resistant: boolean
    flower: boolean
    hp: number // HP before (0: full)
    jet?: boolean // the player addicted to Jet (for the antidote)
    seed: number
}

export interface DrugEvent {
    kind: 'dose' | 'wdStart' | 'wdEnd'
    pid: number
    ticks: number
    perk?: number
    mods?: number[]
}

export interface DrugResult {
    case: number
    error?: string
    log?: string[]
    bonus?: Record<number, number> // the bonus layer's change per stat (SPECIAL, AP, DR Radiation, the drug's)
    before?: Record<number, number> // the drug's stats' values before (critterGetStat)
    raw?: Record<number, number> // the same before the stat's limits (base + bonus + derived)
    hpBefore?: number
    hp?: number
    maxHp?: number
    dead?: boolean
    events?: DrugEvent[]
    gvars?: Record<number, number>
    addicted?: boolean
    proto?: {
        stats: number[]
        amount: number[]
        d1: { duration: number; mods: number[] }
        d2: { duration: number; mods: number[] }
        rate: number
        onset: number
        effect: number
    }
    wdPerk?: number // the withdrawal's perk (wdPid's addictionEffect)
    name?: string
    msgs?: Record<string, string>
}

const TRACKED = [0, 1, 2, 3, 4, 5, 6, 8, 31]
// every stat with a bonus layer (CE SAVEABLE_STAT_COUNT), reset before each case
const BONUS_STATS = Array.from({ length: 35 }, (_, s) => s)

interface Delayed {
    duration?: number
    amount0?: number
    amount1?: number
    amount2?: number
}
interface Extra {
    stat0: number
    stat1: number
    stat2: number
    amount0: number
    amount1: number
    amount2: number
    firstDelayed?: Delayed
    secondDelayed?: Delayed
    addictionRate?: number
    addictionOnset?: number
    addictionEffect?: number
}

function drugProto(pid: number): DrugResult['proto'] {
    const o = createObjectWithPID(pid) as Obj
    const e = (o.pro?.extra ?? {}) as Extra
    const d = (x: Delayed | undefined) => ({
        duration: x?.duration ?? 0,
        mods: [x?.amount0 ?? 0, x?.amount1 ?? 0, x?.amount2 ?? 0],
    })
    return {
        stats: [e.stat0, e.stat1, e.stat2],
        amount: [e.amount0, e.amount1, e.amount2],
        d1: d(e.firstDelayed),
        d2: d(e.secondDelayed),
        rate: e.addictionRate ?? 0,
        onset: e.addictionOnset ?? 0,
        effect: e.addictionEffect ?? -1,
    }
}

function statOf(c: Critter, stat: number): number {
    if (stat === STAT_CURRENT_HIT_POINTS) {
        return c.getStat('HP')
    }
    const name = STAT_NAME_BY_ID[stat]
    return name ? c.getStat(name) : 0
}

function bonusOf(c: Critter, stat: number): number {
    const name = STAT_NAME_BY_ID[stat]
    return name ? c.stats.getBonus(name) : 0
}

function eventsOf(c: Critter): DrugEvent[] {
    const out: DrugEvent[] = []
    for (const e of Scripting.timeEventList) {
        if (e.obj !== c || e.cancelled || typeof e.userdata !== 'string') {
            continue
        }
        const u = e.userdata
        if (u.startsWith('drug:')) {
            const [, pid, , m] = u.split(':')
            out.push({ kind: 'dose', pid: Number(pid), ticks: e.ticks, mods: m!.split(',').map(Number) })
        } else if (u.startsWith('withdrawal:')) {
            const [start, pid, perk] = u.slice('withdrawal:'.length).split(':').map(Number)
            out.push({ kind: start === 1 ? 'wdStart' : 'wdEnd', pid: pid!, perk: perk!, ticks: e.ticks })
        }
    }
    return out
}

function clearEvents(c: Critter): void {
    for (let i = Scripting.timeEventList.length - 1; i >= 0; i--) {
        const e = Scripting.timeEventList[i]!
        if (e.obj === c && typeof e.userdata === 'string' && /^(drug|withdrawal)/.test(e.userdata)) {
            Scripting.timeEventList.splice(i, 1)
        }
    }
}

/** fire one event as the tick loop does: off the queue, then its proc */
function fire(c: Critter, kind: DrugEvent['kind']): void {
    const prefix = kind === 'dose' ? 'drug:' : kind === 'wdStart' ? 'withdrawal:1:' : 'withdrawal:0:'
    const e = Scripting.timeEventList.find(
        (x) => x.obj === c && !x.cancelled && typeof x.userdata === 'string' && x.userdata.startsWith(prefix),
    )
    if (e) {
        Scripting.timeEventList.splice(Scripting.timeEventList.indexOf(e), 1)
        e.fn()
    }
}

export function drugTry(cases: DrugCase[]): DrugResult[] {
    const p = world.player as Critter
    const out: DrugResult[] = []
    const gvars = [...new Set(ADDICTION_KARMA_GVARS)]
    const keep = {
        traits: (p.traits ?? []).slice(),
        perks: p.perks.slice(),
        hp: p.getStat('HP'),
        bonus: Object.fromEntries(BONUS_STATS.map((s) => [s, bonusOf(p, s)])),
        base: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((s) => [s, p.stats.getBase(STAT_NAME_BY_ID[s]!)])),
        gvars: gvars.map((g) => Scripting.getGlobalVar(g)),
        addicted: p.addictedState,
        inventory: p.inventory,
        left: p.leftHand,
        right: p.rightHand,
    }
    // carrying nothing: the boot inventory overloads the player (CE critterGetStat takes AP off)
    p.inventory = []
    p.leftHand = undefined
    p.rightHand = undefined
    const msgs: Record<string, string> = {}
    try {
        for (let i = 0; i < cases.length; i++) {
            const c = cases[i]!
            let npc: Critter | null = null
            try {
                // the player as at boot, SPECIAL 5 (no stat at its cap), no drugs or withdrawals
                clearEvents(p)
                for (const s of BONUS_STATS) {
                    p.stats.setBonus(STAT_NAME_BY_ID[s]!, keep.bonus[s]!)
                }
                for (const s of [0, 1, 2, 3, 4, 5, 6]) {
                    p.stats.setBase(STAT_NAME_BY_ID[s]!, 5)
                }
                p.traits = keep.traits.filter((t) => t !== 'Chem Reliant' && t !== 'Chem Resistant')
                if (c.reliant) {
                    p.traits.push('Chem Reliant')
                }
                if (c.resistant) {
                    p.traits.push('Chem Resistant')
                }
                p.perks = keep.perks.filter((x) => x !== 'Flower Child')
                if (c.flower) {
                    p.perks.push('Flower Child')
                }
                for (const g of gvars) {
                    Scripting.setGlobalVar(g, 0)
                }
                p.addictedState = false
                let user = p
                if (c.user === 'npc') {
                    npc = createObjectWithPID(0x1000000 | 9) as Critter
                    npc.position = hexInDirectionDistance(p.position, 2, 3)
                    world.gMap!.addObject(npc)
                    user = npc
                }
                const maxHp = user.getStat('Max HP')
                user.stats.setBase('HP', c.hp > 0 ? Math.min(c.hp, maxHp) : maxHp)
                const proto = drugProto(c.pid)!
                const wdProto = drugProto(c.wdPid)!
                const gvarOf = (pid: number) =>
                    ({ 106: 21, 87: 22, 53: 23, 110: 24, 48: 25, 124: 26, 125: 26, 259: 296, 304: 295 })[pid]
                if (c.addicted && gvarOf(c.pid) !== undefined) {
                    Scripting.setGlobalVar(gvarOf(c.pid)!, 1)
                    p.addictedState = true
                }
                if (c.jet) {
                    Scripting.setGlobalVar(296, 1)
                    p.addictedState = true
                }
                for (let k = 0; k < c.doses; k++) {
                    restoreDrugEvent(
                        user,
                        3000 + 100 * k,
                        `drug:${c.pid}:${proto.stats.join(',')}:${proto.d1.mods.join(',')}`,
                    )
                }
                if (c.wd !== 'none') {
                    restoreDrugEvent(user, 9000, `withdrawal:1:${c.wdPid}:${wdProto.effect}`)
                    if (c.wd === 'active') {
                        fire(user, 'wdStart')
                    }
                }
                const tracked = [...new Set([...TRACKED, ...proto.stats.filter((s) => s >= 0 && s < 35)])]
                const bonusBefore = Object.fromEntries(tracked.map((s) => [s, bonusOf(user, s)]))
                const before: Record<number, number> = {}
                const raw: Record<number, number> = {}
                for (const s of proto.stats) {
                    if (s >= 0) {
                        before[s] = statOf(user, s)
                        if (s < STAT_CURRENT_HIT_POINTS) {
                            raw[s] = user.stats.getUnclamped(STAT_NAME_BY_ID[s]!)
                        }
                    }
                }
                const hpBefore = user.getStat('HP')
                const mark = skillLogSince(-1).seq
                randomSeedExact(c.seed)
                randomBetween(0, 100)
                switch (c.action) {
                    case 'take':
                        useDrug(createObjectWithPID(c.pid) as Obj, user)
                        break
                    case 'dose':
                        fire(user, 'dose')
                        break
                    case 'wdStart':
                    case 'wdEnd':
                        fire(user, c.action)
                        break
                    case 'leave':
                        for (const e of Scripting.timeEventList.slice()) {
                            if (e.obj !== user || e.cancelled || !e.leaveMap || e.leaveMap === 'keep') {
                                continue
                            }
                            if (e.leaveMap()) {
                                Scripting.timeEventList.splice(Scripting.timeEventList.indexOf(e), 1)
                            }
                        }
                        break
                }
                const bonus: Record<number, number> = {}
                for (const s of tracked) {
                    const d = bonusOf(user, s) - bonusBefore[s]!
                    if (d !== 0) {
                        bonus[s] = d
                    }
                }
                if (i === 0) {
                    for (const n of [1, 2, 3, 10, 50, 600]) {
                        msgs[`item${n}`] = getMessage('item', n) ?? ''
                    }
                    for (let s = 0; s < 38; s++) {
                        msgs[`stat${s}`] = getMessage('stat', 100 + s) ?? ''
                    }
                    for (const k of [53, 54, 55, 56, 57, 70, 71]) {
                        msgs[`perk${k}`] = getMessage('perk', 1101 + k) ?? ''
                    }
                }
                out.push({
                    case: i,
                    log: skillLogSince(mark).lines,
                    bonus,
                    before,
                    raw,
                    hpBefore,
                    hp: user.getStat('HP'),
                    maxHp,
                    dead: !!user.dead,
                    events: eventsOf(user),
                    gvars: Object.fromEntries(gvars.map((g) => [g, Scripting.getGlobalVar(g)])),
                    addicted: !!p.addictedState,
                    proto,
                    wdPerk: wdProto.effect,
                    name: user.name ?? '',
                    msgs: i === 0 ? msgs : undefined,
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            } finally {
                if (npc) {
                    clearEvents(npc)
                    world.gMap!.destroyObject(npc)
                    world.gMap!.drainRemovalQueue()
                }
            }
        }
    } finally {
        clearEvents(p)
        for (const s of BONUS_STATS) {
            p.stats.setBonus(STAT_NAME_BY_ID[s]!, keep.bonus[s]!)
        }
        for (const s of [0, 1, 2, 3, 4, 5, 6]) {
            p.stats.setBase(STAT_NAME_BY_ID[s]!, keep.base[s]!)
        }
        p.stats.setBase('HP', keep.hp)
        p.traits = keep.traits
        p.perks = keep.perks
        gvars.forEach((g, k) => Scripting.setGlobalVar(g, keep.gvars[k]!))
        p.addictedState = keep.addicted
        p.inventory = keep.inventory
        p.leftHand = keep.left
        p.rightHand = keep.right
    }
    return out
}
