// The combat checker's in-page half (tools/combatcheck.mjs): sets up one attack per case —
// attacker (the player or a critter from its proto), weapon and ammo, target critter with
// armor, distance, light, hit location, difficulty — and reports what DH2 computes for it:
// getHitChance (CE combat.cc attackDetermineToHit) and Combat.damageAgainst (CE combat.cc
// attackComputeDamage) with a seeded random generator. The CE reference is in
// tools/ceCombat.mjs; this file only reads the values the stat and skill layers give
// (getStat / getSkill, checked by npm run skillcheck) next to DH2's result.
import { world } from './state/world.js'
import { Critter, Obj } from './object.js'
import type { WeaponObj } from './object/items.js'
import { createObjectWithPID } from './object/factories.js'
import { getHitChance } from './combat/hitChance.js'
import { combatIsShotBlocked } from './combat/lineOfFire.js'
import { Combat } from './combat.js'
import { hexInDirectionDistance } from './geometry/hexGrid.js'
import { toTileNum } from './tile.js'
import * as Lightmap from './lightmap.js'
import * as GameTime from './gametime.js'
import { Config } from './config.js'
import { SKILL_NAMES } from './skills.js'
import { randomBetween, randomSeedExact } from './random.js'
import { DAM_BYPASS } from './combat/results.js'

export interface CombatCase {
    attackerPid: number | null // null = the player
    weaponPid: number | null // null = a punch
    ammoPid: number | null
    secondary: boolean
    stats?: Record<string, number> // the player's base stats (PER, STR, LUK, AGI…)
    perks?: string[]
    traits?: string[]
    blind?: boolean
    targetPid: number
    armorPid: number | null
    knocked?: boolean
    multihex?: boolean
    distance: number
    dir: number
    region: string
    light: number // the target tile's light intensity (0..65536)
    difficulty: 75 | 100 | 125
    sameTeam?: boolean // an NPC attacker on the player's team
    seed: number
    critMult: number // CE bonusDamageMultiplier (2 = a normal hit)
    bypass?: boolean // DAM_BYPASS
}

export interface CombatResult {
    case: number
    error?: string
    hit?: number
    crit?: number
    damage?: number
    knockback?: number
    /** what the stat / skill layer and the map give (inputs of the CE reference) */
    skills?: Record<string, number>
    stats?: Record<string, number>
    lof?: number
    ambient?: number
    gridOk?: boolean
}

const STAT_KEYS = ['PER', 'STR', 'Melee', 'Critical Chance']

export function combatTry(cases: CombatCase[]): CombatResult[] {
    const p = world.player!
    const map = world.gMap!
    const keep = {
        stats: { ...p.stats.baseStats },
        perks: p.perks.slice(),
        traits: (p.traits ?? []).slice(),
        injury: p.injuryFlags,
        left: p.leftHand,
        right: p.rightHand,
        hand: p.activeHand,
        difficulty: Config.combat.difficultyModifier,
    }
    const out: CombatResult[] = []
    try {
        cases.forEach((c, i) => {
            if (world.combat) {
                out.push({ case: i, error: 'in combat' })
                return
            }
            let attacker: Critter = p
            if (c.attackerPid !== null) {
                attacker = createObjectWithPID(c.attackerPid) as Critter
                attacker.position = { ...p.position }
                attacker.teamNum = c.sameTeam ? p.teamNum : p.teamNum + 1
            } else {
                p.stats.baseStats = { ...keep.stats }
                for (const [s, v] of Object.entries(c.stats ?? {})) {
                    p.stats.setBase(s, v)
                }
                p.perks = (c.perks ?? []).slice()
                p.traits = (c.traits ?? []).slice()
                p.injuryFlags = 0
            }
            attacker.isBlinded = !!c.blind
            let weapon: Obj | null = null
            if (c.weaponPid !== null) {
                weapon = createObjectWithPID(c.weaponPid)
                const w = weapon as WeaponObj
                if (c.ammoPid !== null) {
                    w.ammoTypePid = c.ammoPid
                    w.ammoQuantity = 1
                }
                if (c.secondary && w.weapon) {
                    w.weapon.mode = w.weapon.modes.find((m: string) => m === 'secondary' || m === 'burst') ?? 'single'
                }
            }
            attacker.leftHand = undefined
            attacker.rightHand = (weapon as WeaponObj | null) ?? undefined
            attacker.activeHand = 'rightHand'

            const target = createObjectWithPID(c.targetPid) as Critter
            const to = hexInDirectionDistance(attacker.position, c.dir, c.distance)
            const gridOk = to.x >= 0 && to.x < 200 && to.y >= 0 && to.y < 200
            target.position = to
            target.teamNum = p.teamNum + 2
            if (c.armorPid !== null) {
                const armor = createObjectWithPID(c.armorPid)
                armor.flags = ((armor.flags ?? 0) | 0x4000000) >>> 0 // OBJECT_WORN
                target.inventory = [armor]
                target.armor = undefined
            }
            if (c.knocked) {
                target.injuryFlags = (target.injuryFlags | 0x02) >>> 0
            }
            target.flags = c.multihex ? ((target.flags ?? 0) | 0x800) >>> 0 : ((target.flags ?? 0) & ~0x800) >>> 0
            Config.combat.difficultyModifier = c.difficulty

            const tile = toTileNum(to)
            const lightKeep = Lightmap.tile_intensity[tile]
            Lightmap.tile_intensity[tile] = c.light
            try {
                const r = getHitChance(attacker, target, c.region)
                const lof = map ? combatIsShotBlocked(attacker, attacker.position, to, target).critters : 0
                randomSeedExact(c.seed)
                randomBetween(0, 100) // the first draw after a seed is always 0..9: discarded (tools/combatcheck.mjs seeded)
                const d = Combat.prototype.damageAgainst.call(
                    { getAmmoStats: Combat.prototype.getAmmoStats } as unknown as Combat,
                    attacker,
                    weapon,
                    target,
                    1,
                    c.critMult,
                    c.bypass ? DAM_BYPASS : 0,
                    true,
                )
                const skills: Record<string, number> = {}
                for (const s of SKILL_NAMES) {
                    skills[s] = attacker.getSkill(s)
                }
                const stats: Record<string, number> = {}
                for (const s of STAT_KEYS) {
                    stats[s] = attacker.getStat(s)
                }
                out.push({
                    case: i,
                    hit: r.hit,
                    crit: r.crit,
                    damage: d.damage,
                    knockback: d.knockback,
                    skills,
                    stats,
                    lof,
                    ambient: GameTime.getAmbientLight(),
                    gridOk,
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            } finally {
                Lightmap.tile_intensity[tile] = lightKeep!
            }
        })
    } finally {
        p.stats.baseStats = keep.stats
        p.perks = keep.perks
        p.traits = keep.traits
        p.injuryFlags = keep.injury
        p.leftHand = keep.left
        p.rightHand = keep.right
        p.activeHand = keep.hand
        Config.combat.difficultyModifier = keep.difficulty
    }
    return out
}
