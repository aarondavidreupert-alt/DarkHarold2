// The combat message checker's in-page half (tools/logcheck.mjs): the lines Combat.combatDisplay
// (CE combat.cc _combat_display) writes for an attack. Per case an Attack is built — the attacker and
// the defender each the dude or a proto critter (male or female), the critter hit instead (oops), the
// attacker's flags (hit, critical, …), the defender's, both damages, the hit location, the critical
// message, up to three extras, the attacker's weapon (its strength) — with the dude's gender, STR,
// Weapon Handling and the combat message preference set as the case says; the log lines are read
// back. Facts the reference needs (names, genders as DH2 reads them, each critter's art index, the
// weapon's minimum strength) are reported. Everything is put back.
import { world } from './state/world.js'
import { Config } from './config.js'
import type { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { Combat } from './combat.js'
import { attackInit, HIT_LOCATIONS } from './combat/Combat.js'
import { DAM_DEAD } from './combat/results.js'

export interface LogWho {
    who: 'dude' | 'critter'
    pid: number
    female: boolean
    dead: boolean // dead before the attack
}

export interface LogCase {
    attacker: LogWho
    defender: LogWho
    oops: 'defender' | 'dude' | 'other'
    attackerFlags: number
    defenderFlags: number
    attackerDamage: number
    defenderDamage: number
    location: number // CE hit location 0..8
    critMessage: number // -1 none
    extras: { pid: number; female: boolean; dead: boolean; damage: number; flags: number }[]
    weapon: number // the attacker's weapon pid, -1 none
    dudeFemale: boolean
    str: number
    handling: boolean
    brief: boolean
}

export interface LogFact {
    name: string
    female: boolean
    art: number
    artName: string // the art path's base (the dude's fid in CE)
}

export interface LogResult {
    case: number
    error?: string
    lines?: string[]
    facts?: { attacker: LogFact; defender: LogFact; oops: LogFact; extras: LogFact[]; minST: number }
}

export function logTry(cases: LogCase[]): LogResult[] {
    const p = world.player!
    const keep = {
        gender: p.gender,
        genderStat: p.stats.getBase('Gender'),
        str: p.stats.getBase('STR'),
        perks: p.perks.slice(),
        brief: Config.ui.combatMessages,
        dead: p.dead,
        injury: p.injuryFlags,
    }
    const out: LogResult[] = []
    const log = document.getElementById('displayLog')!
    const fake = Object.create(Combat.prototype) as Combat
    try {
        cases.forEach((c, i) => {
            try {
                p.gender = c.dudeFemale ? 'female' : 'male'
                p.stats.setBase('Gender', c.dudeFemale ? 1 : 0)
                p.stats.setBase('STR', c.str)
                p.perks = keep.perks
                    .filter((x) => x !== 'Weapon Handling')
                    .concat(c.handling ? ['Weapon Handling'] : [])
                Config.ui.combatMessages = c.brief ? 'brief' : 'verbose'
                p.dead = false
                const critter = (pid: number, female: boolean, dead: boolean): Critter => {
                    const m = createObjectWithPID(pid) as Critter
                    m.position = { ...p.position }
                    m.elevation = p.elevation
                    m.stats.setBase('Gender', female ? 1 : 0)
                    m.dead = dead
                    m.injuryFlags = dead ? DAM_DEAD : 0 // CE reads combat.results & DAM_DEAD
                    return m
                }
                const make = (w: LogWho): Critter => (w.who === 'dude' ? p : critter(w.pid, w.female, w.dead))
                const attacker = make(c.attacker)
                const defender =
                    c.defender.who === 'dude' && c.attacker.who === 'dude'
                        ? critter(c.defender.pid, c.defender.female, c.defender.dead)
                        : make(c.defender)
                const dudeDead =
                    c.attacker.who === 'dude' ? c.attacker.dead : c.defender.who === 'dude' && c.defender.dead
                p.dead = dudeDead
                p.injuryFlags = dudeDead ? DAM_DEAD : (keep.injury ?? 0) & ~DAM_DEAD
                const oops =
                    c.oops === 'defender'
                        ? defender
                        : c.oops === 'dude' && attacker !== p && defender !== p
                          ? p
                          : critter(0x1000000 | 1, false, false)
                const weapon: Obj | null = c.weapon >= 0 ? createObjectWithPID(c.weapon) : null
                const a = attackInit(attacker, defender, weapon, HIT_LOCATIONS[c.location])
                a.oops = oops
                a.attackerFlags = c.attackerFlags >>> 0
                a.defenderFlags = c.defenderFlags >>> 0
                a.attackerDamage = c.attackerDamage
                a.defenderDamage = c.defenderDamage
                a.criticalMessageId = c.critMessage
                const extras = c.extras.map((x) => critter(x.pid, x.female, x.dead))
                a.extras = c.extras.map((x, k) => ({
                    critter: extras[k],
                    damage: x.damage,
                    flags: x.flags >>> 0,
                    knockback: 0,
                }))
                const fact = (m: Critter): LogFact => ({
                    name: m.isPlayer ? '' : (m.name ?? ''),
                    female: m.isPlayer ? m.gender === 'female' : (m.getStat('Gender') ?? 0) !== 0,
                    art: (m.frmPID ?? m.pro?.frmPID ?? 0) & 0xfff,
                    artName: (m.art ?? '').split('/').pop()!.slice(0, 6).toLowerCase(),
                })
                const last = log.lastElementChild as HTMLElement | null
                const seq0 = last ? Number(last.dataset.seq) : -1
                fake.combatDisplay(a)
                const lines = [...log.children]
                    .filter((li) => Number((li as HTMLElement).dataset.seq) > seq0)
                    .map((li) => (li.textContent ?? '').replace(/^•/, ''))
                out.push({
                    case: i,
                    lines,
                    facts: {
                        attacker: fact(attacker),
                        defender: fact(defender),
                        oops: fact(oops),
                        extras: extras.map(fact),
                        minST: weapon?.pro?.extra?.minST ?? 0,
                    },
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        p.gender = keep.gender
        p.stats.setBase('Gender', keep.genderStat)
        p.stats.setBase('STR', keep.str)
        p.perks = keep.perks
        Config.ui.combatMessages = keep.brief
        p.dead = keep.dead
        p.injuryFlags = keep.injury
    }
    return out
}
