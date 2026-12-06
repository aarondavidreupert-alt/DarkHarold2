// The combat AI checker's in-page half (tools/aicheck.mjs): an NPC from its proto with an AI
// packet (best_weapon, area_attack_mode, secondary_freq, called_freq, min_to_hit), INT, action
// points, crippled arms, an inventory of weapons (with or without ammo) and ammo, maybe one in the
// right hand, and a defender some hexes away. Three decisions of CE combat_ai.cc are reported,
// each from a fresh set-up and a seeded random generator:
//   - Combat.aiSearchInvenWeap (_ai_search_inven_weap / _ai_best_weapon / _ai_can_use_weapon /
//     aiHaveAmmo): the inventory weapon chosen, and whether the search took the hand's weapon away;
//   - aiPickHitMode (_ai_pick_hit_mode) for the right-hand weapon;
//   - aiCalledShot (_ai_called_shot) in the case's hit mode.
// Next to them it reports what the stat, skill, armor class, line-of-fire and art layers give
// (checked by skillcheck / combatcheck): the reference takes those as inputs and works the hit
// chances out itself (tools/ceCombat.mjs toHit). Everything is put back.
import { world } from './state/world.js'
import { assets } from './state/assets.js'
import { Critter, Obj } from './object.js'
import type { WeaponObj } from './object/items.js'
import { createObjectWithPID } from './object/factories.js'
import { Combat } from './combat.js'
import { AI } from './combat/AI.js'
import { ActionPoints } from './combat/actionPoints.js'
import { hexInDirectionDistance } from './geometry/hexGrid.js'
import { combatIsShotBlocked } from './combat/lineOfFire.js'
import * as GameTime from './gametime.js'
import { Config } from './config.js'
import { SKILL_NAMES } from './skills.js'
import { randomBetween, randomSeedExact } from './random.js'
import type { AreaAttackMode, BestWeapon } from './aiPackets.js'

export interface AiCase {
    attackerPid: number
    int: number
    str: number
    ap: number
    crippled: number // bit 0 the left arm, bit 1 the right
    bestWeapon: BestWeapon | null // null = unset (-1)
    areaAttackMode: AreaAttackMode
    secondaryFreq: number
    calledFreq: number
    minToHit: number
    inventory: { pid: number; ammo: number }[] // a weapon's rounds loaded / an ammo stack's count
    hand: number // the inventory entry in the right hand, -1 none
    defenderPid: number
    distance: number
    dir: number
    multihex: boolean // the defender
    difficulty: 75 | 100 | 125
    calledSecondary: boolean // the called shot in the hand weapon's secondary mode
    seed: number
}

export interface AiResult {
    case: number
    error?: string
    search?: number // the inventory index chosen, -1 none
    unwielded?: boolean // the search took the right hand's weapon away
    mode?: 'primary' | 'secondary' | null // null: nothing in the right hand
    called?: string
    // inputs of the CE reference
    skills?: Record<string, number>
    stats?: Record<string, number>
    bodyType?: number
    base?: string
    art?: string[] // the attacker's art names (after base)
    defenderAC?: number
    lof?: number // critters in the line of fire
    ambient?: number
}

function setup(c: AiCase): { attacker: Critter; defender: Critter; items: Obj[] } {
    const p = world.player!
    const attacker = createObjectWithPID(c.attackerPid) as Critter
    attacker.position = { ...p.position }
    attacker.elevation = p.elevation
    attacker.teamNum = p.teamNum + 1
    attacker.stats.setBase('INT', c.int)
    attacker.stats.setBase('STR', c.str)
    attacker.crippledLeftArm = (c.crippled & 1) !== 0
    attacker.crippledRightArm = (c.crippled & 2) !== 0
    const items = c.inventory.map((e) => {
        const o = createObjectWithPID(e.pid)
        const w = o as WeaponObj
        if (o.subtype === 'weapon' && w.weapon) {
            w.ammoQuantity = e.ammo
            w.ammoTypePid = o.pro?.extra?.ammoPID ?? -1 // as CE's item init: the proto's ammo type
        } else if (o.subtype === 'ammo') {
            o.amount = Math.max(1, e.ammo)
        }
        return o
    })
    attacker.inventory = items.slice()
    attacker.leftHand = undefined
    attacker.rightHand = c.hand >= 0 ? (items[c.hand] as WeaponObj) : undefined
    if (c.hand >= 0) {
        items[c.hand].flags = ((items[c.hand].flags ?? 0) | 0x2000000) >>> 0 // OBJECT_IN_RIGHT_HAND
    }
    attacker.activeHand = 'rightHand'
    attacker.ai = new AI(attacker)
    attacker.ai.packet = {
        ...attacker.ai.packet,
        bestWeapon: c.bestWeapon ?? 'no_pref',
        bestWeaponUnset: c.bestWeapon === null,
        areaAttackMode: c.areaAttackMode,
        secondaryFreq: c.secondaryFreq,
        calledFreq: c.calledFreq,
        minToHit: c.minToHit,
    }
    attacker.AP = new ActionPoints(attacker)
    attacker.AP.combat = c.ap

    const defender = createObjectWithPID(c.defenderPid) as Critter
    defender.position = hexInDirectionDistance(attacker.position, c.dir, c.distance)
    defender.elevation = p.elevation
    defender.teamNum = p.teamNum + 2
    defender.flags = c.multihex ? ((defender.flags ?? 0) | 0x800) >>> 0 : ((defender.flags ?? 0) & ~0x800) >>> 0
    return { attacker, defender, items }
}

function seed(c: AiCase): void {
    randomSeedExact(c.seed)
    randomBetween(0, 100) // tools/combatcheck.mjs seeded
}

export function aiTry(cases: AiCase[]): AiResult[] {
    const keep = { combat: world.combat, difficulty: Config.combat.difficultyModifier }
    const out: AiResult[] = []
    try {
        cases.forEach((c, i) => {
            if (keep.combat) {
                out.push({ case: i, error: 'in combat' })
                return
            }
            try {
                Config.combat.difficultyModifier = c.difficulty
                // the AI runs in combat: _ai_best_weapon's _combat_safety_invalidate_weapon
                const fake = Object.create(Combat.prototype) as Combat
                world.combat = fake

                // 1. _ai_search_inven_weap (checkRequiredActionPoints: the AI's own call)
                let s = setup(c)
                fake.combatants = [s.attacker, s.defender]
                const handBefore = s.attacker.rightHand
                seed(c)
                const found = Combat.aiSearchInvenWeap(s.attacker, s.defender, true)
                const search = found ? s.items.indexOf(found) : -1
                const unwielded = handBefore !== undefined && s.attacker.rightHand !== handBefore

                // 2. _ai_pick_hit_mode for the right hand's weapon
                s = setup(c)
                fake.combatants = [s.attacker, s.defender]
                const hand = s.attacker.rightHand as WeaponObj | undefined
                let mode: 'primary' | 'secondary' | null = null
                const secondaryName = hand?.weapon ? Combat.secondaryModeName(hand.weapon) : null
                if (hand?.weapon) {
                    seed(c)
                    mode = fake.aiPickHitMode(s.attacker, hand, s.defender)
                }

                // 3. _ai_called_shot in the case's hit mode
                s = setup(c)
                fake.combatants = [s.attacker, s.defender]
                const w = s.attacker.rightHand as WeaponObj | undefined
                if (w?.weapon && c.calledSecondary && secondaryName) {
                    w.weapon.mode = secondaryName
                }
                seed(c)
                const called = fake.aiCalledShot(s.attacker, s.defender)

                const base = s.attacker.getBase()
                const skills: Record<string, number> = {}
                for (const k of SKILL_NAMES) {
                    skills[k] = s.attacker.getSkill(k)
                }
                out.push({
                    case: i,
                    search,
                    unwielded,
                    mode,
                    called,
                    skills,
                    stats: {
                        INT: s.attacker.getStat('INT'),
                        STR: s.attacker.getStat('STR'),
                        PER: s.attacker.getStat('PER'),
                    },
                    bodyType: s.attacker.pro?.extra?.bodyType ?? 0,
                    base,
                    art: Object.keys(assets.imageInfo ?? {})
                        .filter((k) => k.startsWith(base) && k.length === base.length + 2)
                        .map((k) => k.slice(base.length)),
                    defenderAC: s.defender.armorClass(),
                    lof: world.gMap
                        ? combatIsShotBlocked(s.attacker, s.attacker.position, s.defender.position, s.defender).critters
                        : 0,
                    ambient: GameTime.getAmbientLight(),
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            } finally {
                world.combat = keep.combat
            }
        })
    } finally {
        world.combat = keep.combat
        Config.combat.difficultyModifier = keep.difficulty
    }
    return out
}
