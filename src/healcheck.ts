// The healing checker's in-page half (tools/healcheck.mjs, npm run healcheck). DH2 test tooling, no CE
// counterpart; installed with dh2check (src/autocheck.ts).
//
// One case: the player uses First Aid, Doctor, Repair, Traps or Science (skillUse.ts skillUse, as the
// Skilldex does once the target's use_skill_on_p_proc has not overridden), or a medical kit
// (useItemOn.ts objUseItemOn, CE proto_instance.cc _protinst_use_item_on), on himself, an NPC or a
// robot — hurt, crippled, blinded, dead or healthy, with the day's usage slots filled at given ages,
// Healer ranks, maybe a party member better at the skill, in or out of combat. The rolls are forced
// (or left free) and recorded with the chance and critical chance they were made with; the result
// is what changed: HP, damage flags, the game time, XP, the usage slots, the kit, the message log.
import { world } from './state/world.js'
import { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { skillUse, serializeSkillUsage, deserializeSkillUsage } from './skillUse.js'
import { objUseItemOn } from './useItemOn.js'
import { SKILL_NAMES } from './skills.js'
import * as GameTime from './gametime.js'
import { Player } from './player.js'
import { RollResult, setRollHook, getMessage, getProtoMsg } from './util.js'
import { skillLogSince } from './skillcheck.js'

export const HEAL_FLAGS = [
    'isBlinded',
    'crippledLeftArm',
    'crippledRightArm',
    'crippledRightLeg',
    'crippledLeftLeg',
] as const

export interface HealCase {
    skill: 'First Aid' | 'Doctor' | 'Repair' | 'Traps' | 'Science'
    kit: number // a medical kit pid (47, 408, 91, 409) used on the target, 0 the skill itself
    target: 'self' | 'npc' | 'robot'
    npcPid: number // the NPC's / robot's critter pid
    hpLoss: number
    flags: number[] // HEAL_FLAGS indices set on the target
    dead: boolean
    healer: number // Healer ranks
    slots: (number | null)[] // the skill's three usage slots: hours ago, null = free
    helper: number // a party member with the skill this much above the player's (0 = none)
    helperBest: boolean // … and the skill its own best (else Small Guns raised above it)
    rolls: ('S' | 'F' | 'C' | 'X' | null)[] // forced roll results in order (C critical success, X critical failure), null free
    combat: boolean
}

export interface HealRoll {
    chance: number
    critChance: number
    player: boolean
    result: string // 'S', 'F', 'C', 'X'
}

export interface HealResult {
    case: number
    error?: string
    rc?: number // skillUse's return, or objUseItemOn's for a kit
    hpBefore?: number
    hpAfter?: number
    hpMax?: number
    flagsAfter?: number[]
    rolls?: HealRoll[]
    seconds?: number
    xp?: number
    slotsAfter?: (number | null)[] // ticks after the start, null free
    kitUsed?: boolean
    log?: string[]
    userSkill?: number // the player's skill with the case's flags (self: blinded)
    userSkillSeeing?: number // … and with sight restored
    userCrit?: number
    helperSkill?: number
    helperCrit?: number
    helperBestSkill?: string // its own best skill as CE picks it (party_member.cc partyMemberGetBestSkill)
    targetName?: string
    msgs?: Record<string, string> // skill.msg / proto.msg texts the expected log needs
}

const MSG_SKILL = [500, 501, 502, 503, 505, 512, 513, 514, 520, 521, 525, 526, 530, 531, 532, 533, 534, 551, 552, 553]
const MSG_SKILL_MORE = [590, 591, 592, 1101]
const MSG_PROTO = [582, 900, 901, 902, 910, 911]
const T0 = 400 * GameTime.TICKS_PER_DAY // the clock during a case: day 400, so a slot hours ago is never 0

const toResult = (r: RollResult): string =>
    r === RollResult.CriticalSuccess
        ? 'C'
        : r === RollResult.Success
          ? 'S'
          : r === RollResult.CriticalFailure
            ? 'X'
            : 'F'
const fromResult = (s: string): RollResult =>
    s === 'C'
        ? RollResult.CriticalSuccess
        : s === 'S'
          ? RollResult.Success
          : s === 'X'
            ? RollResult.CriticalFailure
            : RollResult.Failure

/** party_member.cc partyMemberGetBestSkill: the first skill with the highest value (Small Guns if none). */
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

export function healTry(cases: HealCase[]): HealResult[] {
    const p = world.player as Player
    const out: HealResult[] = []
    const keep = {
        hp: p.stats.getBase('HP'),
        xp: p.stats.getBase('Experience'),
        level: p.stats.getBase('Level'),
        perks: p.perks.slice(),
        flags: HEAL_FLAGS.map((f) => p[f]),
        usage: serializeSkillUsage(),
        ticks: world.gameTickTime,
        inCombat: world.inCombat,
        inventory: p.inventory.slice(),
        levelUp: p.levelUpAvailable,
    }
    const msgs: Record<string, string> = {}
    for (const n of [...MSG_SKILL, ...MSG_SKILL_MORE]) {
        msgs['skill:' + n] = getMessage('skill', n) ?? ''
    }
    for (const n of MSG_PROTO) {
        msgs['proto:' + n] = getProtoMsg(n) ?? ''
    }
    try {
        for (let i = 0; i < cases.length; i++) {
            const c = cases[i]!
            let helper: Critter | null = null
            try {
                // the player: Healer ranks, no Swift Learner (CE pcAddExperience adds its 5 %)
                p.perks = [...keep.perks.filter((x) => x !== 'Healer' && x !== 'Swift Learner')]
                for (let k = 0; k < c.healer; k++) {
                    p.perks.push('Healer')
                }
                p.inventory = []
                for (const f of HEAL_FLAGS) {
                    p[f] = false
                }
                p.stats.setBase('Experience', Player.xpForLevel(keep.level))
                world.gameTickTime = T0
                world.inCombat = c.combat
                // the target
                let target: Critter = p
                if (c.target !== 'self') {
                    target = createObjectWithPID((0x1000000 | c.npcPid) >>> 0) as Critter
                    target.position = { ...p.position }
                }
                const max = target.getStat('Max HP')
                const loss = Math.min(c.hpLoss, max - 1)
                target.stats.setBase('HP', target.stats.getBase('HP') + (max - loss - target.getStat('HP')))
                c.flags.forEach((f) => (target[HEAL_FLAGS[f]!] = true))
                if (c.dead && target !== p) {
                    target.dead = true
                }
                // a party member better at the skill (CE skill.cc skillRoll: partyMemberGetBestInSkill)
                if (c.helper > 0) {
                    helper = createObjectWithPID(0x1000000 | 9) as Critter // (any critter proto)
                    helper.position = { ...p.position }
                    const h = helper
                    const raise = (skill: string, to: number) =>
                        h.skills.setBase(skill, h.skills.getBase(skill) + to - h.getSkill(skill))
                    raise(c.skill, p.getSkill(c.skill) + c.helper)
                    if (c.helperBest) {
                        // above every other skill of its own (CE partyMemberGetBestSkill)
                        const others = SKILL_NAMES.filter((s) => s !== c.skill).map((s) => h.getSkill(s))
                        raise(c.skill, Math.max(h.getSkill(c.skill), ...others.map((v) => v + 1)))
                    } else {
                        const sg = helper.getSkill('Small Guns')
                        helper.skills.setBase(
                            'Small Guns',
                            helper.skills.getBase('Small Guns') + helper.getSkill(c.skill) + 10 - sg,
                        )
                    }
                    world.gParty!.addPartyMember(helper)
                }
                // the usage slots (skill.cc _timesSkillUsed)
                const id = SKILL_NAMES.indexOf(c.skill)
                const usage = serializeSkillUsage().map(() => [0, 0, 0])
                usage[id] = c.slots.map((h) => (h === null ? 0 : T0 - Math.round(h * GameTime.TICKS_PER_HOUR)))
                deserializeSkillUsage(usage)
                // the rolls
                const rolls: HealRoll[] = []
                let n = 0
                setRollHook((e) => {
                    const want = c.rolls[n++]
                    const roll = want ? fromResult(want) : e.roll
                    rolls.push({
                        chance: e.chance,
                        critChance: e.critChance ?? -1,
                        player: e.player,
                        result: toResult(roll),
                    })
                    return want ? roll : undefined
                })
                // the player's skill as the rolls will see it, blinded and not
                const userSkill = p.getSkill(c.skill)
                const blind = p.isBlinded
                p.isBlinded = false
                const userSkillSeeing = p.getSkill(c.skill)
                p.isBlinded = blind
                const mark = skillLogSince(-1).seq
                const hpBefore = target.getStat('HP')
                let rc: number
                let kitUsed = false
                if (c.kit) {
                    const kit = createObjectWithPID(c.kit) as Obj
                    p.inventory.push(kit)
                    rc = objUseItemOn(p, target, kit)
                    kitUsed = !p.inventory.includes(kit)
                } else {
                    rc = skillUse(p, target, c.skill).rc
                }
                setRollHook(null)
                const slots = serializeSkillUsage()[id]!.map((t) => (t === 0 ? null : t - T0))
                out.push({
                    case: i,
                    rc,
                    hpBefore,
                    hpAfter: target.getStat('HP'),
                    hpMax: max,
                    flagsAfter: HEAL_FLAGS.map((f, k) => (target[f] ? k : -1)).filter((k) => k >= 0),
                    rolls,
                    seconds: (world.gameTickTime - T0) / 10,
                    xp: p.stats.getBase('Experience') - Player.xpForLevel(keep.level),
                    slotsAfter: slots,
                    kitUsed,
                    log: skillLogSince(mark).lines,
                    userSkill,
                    userSkillSeeing,
                    userCrit: p.getStat('Critical Chance'),
                    helperSkill: helper?.getSkill(c.skill),
                    helperCrit: helper?.getStat('Critical Chance'),
                    helperBestSkill: helper ? bestSkill(helper) : undefined,
                    targetName: target.name ?? '',
                    msgs: i === 0 ? msgs : undefined,
                })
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
        p.stats.setBase('HP', keep.hp)
        p.stats.setBase('Experience', keep.xp)
        p.stats.setBase('Level', keep.level)
        p.levelUpAvailable = keep.levelUp
        p.perks = keep.perks
        HEAL_FLAGS.forEach((f, k) => (p[f] = keep.flags[k]!))
        deserializeSkillUsage(keep.usage)
        world.gameTickTime = keep.ticks
        world.inCombat = keep.inCombat
        p.inventory = keep.inventory
    }
    return out
}
