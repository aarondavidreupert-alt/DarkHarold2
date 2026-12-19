// Agent API weapon helper — `dh2agent.weapons()` and the urgent `notices` of `observe()`
// (known_bugs AG145 / AG146). An aid for a scripted player, no game rule: it reads the weapon
// protos and the same formulas the game uses and ranks the weapons by a rough expected damage per
// action point, so an agent notices a better gun in its pack, a companion out of rounds, a level-up
// it has not spent, or a sale of a gun better than one the party fights with.
//
// The numbers, all from what combat uses (CE item.cc / combat.cc):
//   - skill of the attack mode: item.cc weaponGetSkillForHitMode (getWeaponSkillFromPro), its value
//     for the holder (Critter.getSkill, skill.cc skillGetValue); the hit chance is taken as that
//     value clamped to 0..95 (CE attackDetermineToHit's cap) — a stand-in for range, light and AC
//   - damage range: item.cc weaponGetMinDamage / weaponGetMaxDamage (proto minDmg / maxDmg; melee
//     adds the Melee Damage stat, Combat.ts rollWeaponDamage)
//   - AP: item.cc weaponGetActionPointCost (Weapon.getAttackAPCost: Fast Shot, Bonus Rate of Fire …)
//   - range: item.cc weaponGetRange (proto maxRange1 / maxRange2)
//   - ammo: the loaded type, else the first stack in the pack the gun takes; its damage multiplier /
//     divisor and DR modifier go through the game's own damage formula (combat/damage.ts
//     computeDamage, which follows the damage ruleset in use), against no armour and against the
//     mean of leather armour (DT 2 / DR 25) and combat armour (DT 5 / DR 40), the ranking's reference
//   - burst: item.cc weaponGetBurstRounds rounds (or what is loaded); the target's share follows
//     combat.cc _compute_spray (combatAttack.ts computeSpray) and _shoot_along_path: the main-target
//     rounds, then the rest of the centre rounds, and up close the side lines too

import { Critter, Obj, objectIsWeapon, WeaponObj } from './object.js'
import type { Weapon } from './critter.js'
import { getWeaponSkillFromPro } from './critter.js'
import { burstModSettings, computeDamage } from './combat.js'
import {
    ammoGetCapacity,
    ammoGetQuantity,
    ammoStackRounds,
    weaponCanBeReloadedWith,
    weaponGetAmmoTypePid,
    weaponGetBurstRounds,
} from './weaponAmmo.js'
import { loadPRO } from './pro.js'
import { activeBarter } from './uiBarter.js'
import globalState from './globalState.js'
import { currentUnarmed, unarmedActions, unarmedAPCost, type UnarmedMode } from './unarmed.js'

/** the ranking's reference targets (normal damage, no stat bonus): leather armour (proto 74,
 *  DT 2 / DR 25) and combat armour (proto 17, DT 5 / DR 40) */
const REFS = [
    { DT: 2, DR: 25 },
    { DT: 5, DR: 40 },
]
/** a weapon in the pack must beat the one in hand by this factor before a notice */
const BETTER_FACTOR = 1.25

const ATTACK_TYPES = ['none', 'unarmed', 'unarmed', 'melee', 'melee', 'throw', 'ranged', 'ranged', 'ranged'] as const

export interface WeaponModeInfo {
    mode: 'single' | 'burst' | 'secondary'
    /** CE attack type of the mode: unarmed, melee, throw, ranged */
    type: string
    skill: string
    skillValue: number
    ap: number
    range: number
    rounds: number
    /** expected hits on the target per attack: the mean of a distant and a close target (a burst's
     *  side lines pass a close one too, _compute_spray) */
    hits: number
    hitsFar: number
    hitsClose: number
    /** expected damage of one attack against no armour / the mean of the two armour references */
    dmgBare: number
    dmgArmored: number
    /** dmgArmored per AP: the ranking value */
    perAP: number
}

export interface WeaponInfo {
    uid: number
    name: string
    pid: number
    where: 'left hand' | 'right hand' | 'pack'
    attackType: string
    damage: [number, number]
    damageType: number
    ammo: { loaded: number; capacity: number; type: string | null; spare: number } | null
    modes: WeaponModeInfo[]
    /** best perAP of the modes, 0 for a gun without rounds (ranked last) */
    score: number
    best: string | null
}

/** the ammo proto fields the damage formula reads (proto.py names) */
interface AmmoExtra {
    damMult?: number
    damDiv?: number
    'DR modifier'?: number
}

function ammoProOf(w: Obj, holder: Critter): { pro: { extra?: AmmoExtra } | null; name: string | null } {
    let pid = ammoGetQuantity(w) > 0 ? weaponGetAmmoTypePid(w) : -1
    if (pid < 0) {
        const stack = holder.inventory.find((a) => a.subtype === 'ammo' && weaponCanBeReloadedWith(w, a))
        pid = stack ? stack.pid : weaponGetAmmoTypePid(w)
    }
    if (pid < 0) {
        return { pro: null, name: null }
    }
    const pro = loadPRO(pid, pid & 0xffff)
    const stack = holder.inventory.find((a) => a.pid === pid)
    return { pro, name: stack?.name ?? null }
}

function avgDamage(
    min: number,
    max: number,
    bonus: number,
    ammo: AmmoExtra | undefined,
    DT: number,
    DR: number,
): number {
    let sum = 0
    let n = 0
    for (let rd = min; rd <= max; rd++) {
        sum += computeDamage({
            RD: rd,
            bonus,
            critMult: 2,
            ammoX: ammo?.damMult ?? 1,
            ammoY: ammo?.damDiv ?? 1,
            ammoRM: ammo?.['DR modifier'] ?? 0,
            DT,
            DR,
            CD: 100,
        })
        n++
    }
    return n ? sum / n : 0
}

/** combat.cc _shoot_along_path: a critter on the line takes rounds until one misses */
function chainHits(n: number, p: number): number {
    let sum = 0
    let pk = 1
    for (let k = 0; k < n; k++) {
        pk *= p
        sum += pk
    }
    return sum
}

/**
 * combat.cc _compute_spray: the target's expected hits of a burst of `q` rounds at chance `p`.
 * The main-target rounds roll one by one, the rest of the centre rounds walk the line through the
 * target (_shoot_along_path); `close`: the target is near enough (CE: within 3 hexes the side lines
 * aim 3 hexes out, so next to the target they start through its hex) that the left and right
 * rounds pass it too — a free line of fire assumed.
 */
function burstHits(q: number, p: number, continuous: boolean, close: boolean): number {
    let center = 1
    let main = 1
    let left = 1
    let right = 1
    const mod = !continuous ? burstModSettings() : null
    if (mod) {
        center = Math.max(1, Math.ceil((q * mod.centerMult) / mod.centerDiv))
        left = Math.trunc((q - center) / 2)
        right = q - center - left
        main = Math.ceil((center * mod.targetMult) / mod.targetDiv)
    } else if (!continuous) {
        center = Math.trunc(q / 3) || 1
        left = Math.trunc(q / 3)
        right = q - center - left
        main = Math.trunc(center / 2)
        if (main === 0) {
            main = 1
            center -= 1
        }
    }
    if (continuous) {
        // CE: continuous fire's path hits never count on the main target
        return p
    }
    const mainHits = p * main
    let hits = mainHits + chainHits(Math.max(0, Math.round(center - mainHits)), p)
    if (close) {
        hits += chainHits(left, p) + chainHits(right, p)
    }
    return hits
}

/** One weapon of `holder` described and scored as `holder` would fire it. */
export function weaponInfo(w: Obj, holder: Critter, target?: Critter): WeaponInfo {
    const ex = w.pro?.extra ?? {}
    const weapon = (w as WeaponObj).weapon as Weapon | undefined
    const capacity = ammoGetCapacity(w)
    let spare = 0
    for (const a of holder.inventory) {
        if (a.subtype === 'ammo' && weaponCanBeReloadedWith(w, a)) {
            spare += ammoStackRounds(a)
        }
    }
    const loaded = ammoGetQuantity(w)
    const ammo = capacity > 0 ? ammoProOf(w, holder) : { pro: null, name: null }
    const where: WeaponInfo['where'] =
        holder.leftHand === w ? 'left hand' : holder.rightHand === w ? 'right hand' : 'pack'
    const modes: WeaponModeInfo[] = []
    const melee = (t: string) => t === 'melee' || t === 'unarmed'
    for (const slot of [1, 2] as const) {
        const attackMode = slot === 2 ? ((ex.attackMode ?? 0) >> 4) & 0xf : (ex.attackMode ?? 0) & 0xf
        if (attackMode === 0) {
            continue
        }
        const type = ATTACK_TYPES[attackMode] ?? 'none'
        const isBurst = attackMode === 7 || attackMode === 8
        const skill = getWeaponSkillFromPro(w as WeaponObj, slot)
        const skillValue = holder.getSkill(skill)
        const p = Math.max(0, Math.min(95, skillValue)) / 100
        const ap = weapon?.getAttackAPCost ? weapon.getAttackAPCost(holder, slot, false) : (ex['APCost' + slot] ?? 0)
        let rounds = 1
        if (isBurst) {
            rounds = weaponGetBurstRounds(w) || 1
            const have = loaded > 0 ? loaded : Math.min(capacity, spare)
            if (capacity > 0 && have > 0 && have < rounds) {
                rounds = have
            }
        }
        let min = ex.minDmg ?? 0
        let max = ex.maxDmg ?? 0
        if (melee(type)) {
            if (holder.isPlayer) {
                min += 2 * holder.perks.filter((x) => x === 'Bonus HtH Damage').length
            }
            max += holder.getStat('Melee')
        }
        const bonus =
            holder.isPlayer && type === 'ranged'
                ? 2 * holder.perks.filter((x) => x === 'Bonus Ranged Damage').length
                : 0
        // a burst: the mean of a distant target (centre line only) and one up close (all three lines)
        const far = isBurst ? burstHits(rounds, p, attackMode === 8, false) : p
        const near = isBurst ? burstHits(rounds, p, attackMode === 8, true) : p
        const hits = (far + near) / 2
        const perHit = (DT: number, DR: number) => avgDamage(min, max, bonus, ammo.pro?.extra, DT, DR)
        const dmgBare = hits * perHit(0, 0)
        // against a given target: its DT / DR for the weapon's damage type (Critter.damageThreshold /
        // damageResistance, as attackComputeDamage reads them) instead of the two references
        const dmgType: string = weapon?.getDamageType?.() ?? 'Normal'
        const dmgArmored = target
            ? hits * perHit(target.damageThreshold(dmgType), target.damageResistance(dmgType))
            : (hits * REFS.reduce((a, r) => a + perHit(r.DT, r.DR), 0)) / REFS.length
        const r1 = (x: number) => Math.round(x * 10) / 10
        modes.push({
            mode: isBurst ? 'burst' : slot === 1 ? 'single' : 'secondary',
            type,
            skill,
            skillValue,
            ap,
            range: ex['maxRange' + slot] ?? 1,
            rounds,
            hits: r1(hits),
            hitsFar: r1(far),
            hitsClose: r1(near),
            dmgBare: r1(dmgBare),
            dmgArmored: r1(dmgArmored),
            perAP: ap > 0 ? r1(dmgArmored / ap) : 0,
        })
    }
    const noRounds = capacity > 0 && loaded === 0 && spare === 0
    // a thrown attack (grenade, spear throw) uses the item up: ranked by the other modes only
    const usable = noRounds ? [] : modes.filter((m) => m.type !== 'throw')
    const top = usable.reduce<WeaponModeInfo | null>((a, m) => (!a || m.perAP > a.perAP ? m : a), null)
    return {
        uid: w.uid,
        name: w.name,
        pid: w.pid,
        where,
        attackType: ATTACK_TYPES[(ex.attackMode ?? 0) & 0xf] ?? 'none',
        damage: [ex.minDmg ?? 0, ex.maxDmg ?? 0],
        damageType: ex.dmgType ?? 0,
        ammo: capacity > 0 ? { loaded, capacity, type: ammo.name, spare } : null,
        modes,
        score: top?.perAP ?? 0,
        best: top?.mode ?? null,
    }
}

/** every weapon `holder` carries (hands and pack), best first */
export function weaponsOf(holder: Critter, target?: Critter): WeaponInfo[] {
    const seen = new Set<Obj>()
    const all: Obj[] = []
    for (const w of [holder.leftHand, holder.rightHand, ...holder.inventory] as (Obj | undefined)[]) {
        if (w && objectIsWeapon(w) && !seen.has(w)) {
            seen.add(w)
            all.push(w)
        }
    }
    return all.map((w) => weaponInfo(w, holder, target)).sort((a, b) => b.score - a.score)
}

/** the weapon a critter fights with: the player's active hand, an NPC's right hand (Critter.ts) */
function heldWeapon(c: Critter): Obj | null {
    const w = c.isPlayer ? c.equippedWeapon : (c.rightHand as Obj | undefined)
    return w && objectIsWeapon(w) ? w : null
}

/** The best unarmed move of an empty hand, scored as weaponInfo scores a weapon (AG190): damage as
 *  combatAttack rolls it (the move's bonus on both ends, Melee Damage on the top, Bonus HtH Damage
 *  on the bottom: Combat.ts rollWeaponDamage), a penetrating move's DT at 20 %, Unarmed as the
 *  chance. The player may use either hand's moves (aimed ones left out); NPCs punch (unarmed.ts). */
function unarmedScore(c: Critter): { name: string; score: number } {
    const moves: UnarmedMode[] = c.isPlayer
        ? (['leftHand', 'rightHand'] as const).flatMap((h) =>
              unarmedActions(c, h)
                  .filter((a) => !a.aiming)
                  .map((a) => a.mode),
          )
        : [currentUnarmed(c).mode]
    const p = Math.max(0, Math.min(95, c.getSkill('Unarmed'))) / 100
    const hth = c.isPlayer ? 2 * c.perks.filter((x) => x === 'Bonus HtH Damage').length : 0
    let best = { name: 'unarmed', score: 0 }
    for (const m of moves) {
        const min = m.minDmg + m.bonusDamage + hth
        const max = m.maxDmg + m.bonusDamage + c.getStat('Melee')
        const dmg =
            REFS.reduce(
                (a, r) => a + avgDamage(min, max, 0, undefined, m.penetrate ? Math.trunc(r.DT / 5) : r.DT, r.DR),
                0,
            ) / REFS.length
        const ap = unarmedAPCost(c, m, false)
        const score = Math.round(((p * dmg) / ap) * 10) / 10
        if (score > best.score) {
            best = { name: `unarmed (${m.name})`, score }
        }
    }
    return best
}

function scoreHeld(c: Critter): { name: string; score: number } {
    const w = heldWeapon(c)
    return w ? { name: w.name, score: weaponInfo(w, c).score } : unarmedScore(c)
}

/** The weapon notices of one fighter: out of rounds, or a better weapon in the pack. */
function fighterNotices(c: Critter, who: string): string[] {
    const out: string[] = []
    const held = heldWeapon(c)
    if (held) {
        const info = weaponInfo(held, c)
        if (info.ammo && info.ammo.loaded === 0 && info.ammo.spare === 0) {
            out.push(`${who}: no ammo for ${held.name}`)
        }
    }
    const cur = scoreHeld(c)
    const best = weaponsOf(c).find((w) => w.where === 'pack' && w.score > 0)
    if (best && best.score > Math.max(0.1, cur.score) * BETTER_FACTOR) {
        out.push(
            `${who}: better weapon in inventory: ${best.name} (${best.score} dmg/AP ${best.best}, uid ${best.uid}) vs ${cur.name} (${cur.score})`,
        )
    }
    return out
}

/** the lowest score among the weapons the player and the party fight with */
export function weakestHeld(): { who: string; name: string; score: number } | null {
    const p = globalState.player
    if (!p) {
        return null
    }
    const fighters: Critter[] = [
        p,
        ...(globalState.gParty?.getPartyMembers() ?? []).filter((m: Critter) => m.type === 'critter' && !m.dead),
    ]
    let low: { who: string; name: string; score: number } | null = null
    for (const c of fighters) {
        const s = scoreHeld(c)
        if (!low || s.score < low.score) {
            low = { who: c.name, ...s }
        }
    }
    return low
}

/** a notice when the player puts a weapon on the barter table that beats a weapon in use */
export function sellWarning(item: Obj): string | null {
    const p = globalState.player
    if (!p || !objectIsWeapon(item)) {
        return null
    }
    const low = weakestHeld()
    const s = weaponInfo(item, p).score
    if (low && s > low.score && s > 0) {
        return `selling a better weapon than ${low.who}'s ${low.name}: ${item.name} (${s} dmg/AP vs ${low.score}) — give it to a companion instead`
    }
    return null
}

/** The urgent notices `observe()` puts first: level-up, weapons, ammo, a sale. */
export function agentNotices(): string[] {
    const p = globalState.player
    if (!p) {
        return []
    }
    const out: string[] = []
    // CE characterEditorUpdateLevel: a level's points and perk come when the character screen opens
    if (p.stats.getBase('Level') > (p.editorLastLevel ?? 1)) {
        out.push('LEVEL UP: open the character screen (key c)')
    }
    if (p.skills.skillPoints > 0) {
        out.push(`${p.skills.skillPoints} skill points to spend (character screen, key c)`)
    }
    if (p.pendingPerkPick) {
        out.push('a perk to pick (character screen, key c)')
    }
    out.push(...fighterNotices(p, p.name))
    for (const m of globalState.gParty?.getPartyMembers() ?? []) {
        // the car's trunk travels in the party too: no stats, no weapon (AG152)
        if (m.type === 'critter' && !(m as Critter).dead) {
            out.push(...fighterNotices(m as Critter, (m as Critter).name))
        }
    }
    // a barter (not the companion trade, whose quote is always 0): weapons on the player's table
    const b = activeBarter
    if (b && b.quote() > 0) {
        for (const it of b.list('l')) {
            const w = sellWarning(it)
            if (w) {
                out.push(w)
            }
        }
    }
    return out
}
