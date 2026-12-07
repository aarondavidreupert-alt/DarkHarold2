// The combat checker's CE reference (tools/combatcheck.mjs): fallout2-ce's to-hit and damage
// formulas written out on plain numbers and raw proto records (proto/pro.json), apart from
// DH2's combat code. Inputs the stat and skill layers give (skill values, PER, STR, melee
// damage, critical chance) come from the page; everything about weapons, ammo, armor, the
// target critter's proto and the formula itself is CE's.

// CE combat.cc hit_location_penalty_default (head, left arm, right arm, torso, right leg,
// left leg, eyes, groin, uncalled), by DH2's region names.
export const HIT_LOCATION_PENALTY = {
    head: -40,
    leftArm: -30,
    rightArm: -30,
    torso: 0,
    rightLeg: -20,
    leftLeg: -20,
    eyes: -60,
    groin: -30,
    uncalled: 0,
}

// CE item.cc _attack_subtype / _attack_skill, indexed by the attack mode nibble.
const ATTACK_SUBTYPE = ['none', 'unarmed', 'unarmed', 'melee', 'melee', 'throw', 'ranged', 'ranged', 'ranged']
const ATTACK_SKILL = [
    null,
    'Unarmed',
    'Unarmed',
    'Melee Weapons',
    'Melee Weapons',
    'Throwing',
    'Small Guns',
    'Small Guns',
    'Small Guns',
]
export const DAMAGE_TYPES = ['Normal', 'Laser', 'Fire', 'Plasma', 'Electrical', 'EMP', 'Explosive']

// perk_defs.h weapon perks (the proto's `perk`)
const PERK_WEAPON_LONG_RANGE = 58
const PERK_WEAPON_ACCURATE = 59
const PERK_WEAPON_PENETRATE = 60
const PERK_WEAPON_KNOCKBACK = 61
const PERK_WEAPON_SCOPE_RANGE = 64
const PERK_WEAPON_NIGHT_SIGHT = 66

const modeIndex = (pro, secondary) => {
    const m = pro.extra.attackMode ?? 0
    return secondary ? (m >> 4) & 0xf : m & 0xf
}

/** CE item.cc weaponGetAttackTypeForHitMode (no weapon: unarmed). */
export function attackType(pro, secondary) {
    if (!pro) return 'unarmed'
    return ATTACK_SUBTYPE[modeIndex(pro, secondary)] ?? 'none'
}

/** CE item.cc weaponGetSkillForHitMode: Small Guns turn Energy Weapons for laser, plasma and
 *  electrical damage, else Big Guns with ItemProtoExtendedFlags_BigGun (0x100, proto.py
 *  keeps the second byte as weaponFlags). */
export function weaponSkill(pro, secondary) {
    if (!pro) return 'Unarmed'
    let skill = ATTACK_SKILL[modeIndex(pro, secondary)]
    if (skill === 'Small Guns') {
        const dmg = pro.extra.dmgType ?? 0
        if (dmg === 1 || dmg === 3 || dmg === 4) skill = 'Energy Weapons'
        else if (((pro.extra.weaponFlags ?? 0) & 0x01) !== 0) skill = 'Big Guns'
    }
    return skill
}

/** CE stat.cc critterGetStat for a critter made from its proto: base + bonus, clamped to the
 *  gStatDescriptions range (AC 0..999, DT 0..100, DR 0..90, DR EMP 0..100). `armor` adds its
 *  AC / DT / DR the way item.cc _adjust_ac puts them into the bonus stats. */
export function critterStat(critterPro, name, armorPro = null) {
    const e = critterPro.extra
    let v = (e.baseStats?.[name] ?? 0) + (e.bonusStats?.[name] ?? 0)
    if (armorPro) {
        if (name === 'AC') v += armorPro.extra.AC ?? 0
        else v += armorPro.extra.stats?.[name] ?? 0
    }
    let max = 999
    if (name.startsWith('DT ')) max = 100
    else if (name.startsWith('DR ')) max = name === 'DR EMP' ? 100 : 90
    return Math.min(max, Math.max(0, v))
}

/**
 * CE combat.cc attackDetermineToHit (useDistance = true, no _gcsd: out of combat).
 * a: { isPlayer, weapon (pro | null), secondary, ammo (pro | null), skills, PER (blindness
 *      already in, critterGetStat), STR, sharpshooter (rank), weaponHandling, oneHander, blind,
 *      distance (objectGetDistanceBetweenTiles), lof (critters in the line of fire),
 *      targetAC (STAT_ARMOR_CLASS), targetMultihex, knocked, light (tile intensity),
 *      ambient, region, difficulty (75 / 100 / 125), sameTeam }
 */
export function toHit(a) {
    const w = a.weapon
    let hit
    let ranged = false
    if (!w) {
        hit = a.skills.Unarmed
    } else {
        hit = a.skills[weaponSkill(w, a.secondary)]
        const type = attackType(w, a.secondary)
        if (type === 'ranged' || type === 'throw') {
            ranged = true
            let mult = 2
            let minDist = 0
            if (w.extra.perk === PERK_WEAPON_LONG_RANGE) mult = 4
            else if (w.extra.perk === PERK_WEAPON_SCOPE_RANGE) {
                mult = 5
                minDist = 8
            }
            let per = a.PER
            if (a.isPlayer) per += 2 * (a.sharpshooter ?? 0) // SFALL fix kept by CE
            let dm = a.distance
            if (dm >= minDist) dm -= a.isPlayer ? mult * (per - 2) : mult * per
            else dm += minDist
            if (dm < -2 * per) dm = -2 * per
            dm *= dm >= 0 && a.blind ? -12 : -4
            hit += dm
            hit -= 10 * a.lof
        }
        if (a.isPlayer && a.oneHander) hit += ((w.extra.weaponFlags ?? 0) & 0x02) !== 0 ? -40 : 20
        let st = (w.extra.minST ?? 0) - a.STR
        if (a.isPlayer && a.weaponHandling) st -= 3
        if (st > 0) hit -= 20 * st
        if (w.extra.perk === PERK_WEAPON_ACCURATE) hit += 20
    }
    let ac = a.targetAC + (a.ammo?.extra['AC modifier'] ?? 0) // weaponGetAmmoArmorClassModifier
    if (ac < 0) ac = 0
    hit -= ac
    const pen = HIT_LOCATION_PENALTY[a.region] ?? 0
    hit += ranged ? pen : Math.trunc(pen / 2)
    if (a.targetMultihex) hit += 15
    if (a.isPlayer) {
        // object.cc objectGetLightIntensity: never below the ambient light, never above max
        let light = Math.max(a.ambient, Math.min(65536, a.light))
        if (w && w.extra.perk === PERK_WEAPON_NIGHT_SIGHT) light = 65536
        if (light <= 26214) hit -= 40
        else if (light <= 39321) hit -= 25
        else if (light <= 52428) hit -= 10
    }
    if (a.blind) hit -= 25
    if (a.knocked) hit += 40
    if (!a.sameTeam) {
        if (a.difficulty === 75) hit -= 20
        else if (a.difficulty === 125) hit += 20
    }
    return Math.min(95, hit)
}

/** CE combat.cc attackCompute: STAT_CRITICAL_CHANCE − hit_location_penalty. */
export function critChance(critStat, region) {
    return critStat - (HIT_LOCATION_PENALTY[region] ?? 0)
}

/** CE item.cc weaponGetDamage's roll range for a weapon: min..max, and for a melee or
 *  unarmed-type weapon + STAT_MELEE_DAMAGE on max, + 2 per Bonus HtH Damage rank on min
 *  for the dude (sfall's Bonus HtH Damage fix, on in CE). */
export function damageRange(weaponPro, secondary, melee, isPlayer, bonusHth) {
    let lo = weaponPro.extra.minDmg ?? 0
    let hi = weaponPro.extra.maxDmg ?? 0
    const t = attackType(weaponPro, secondary)
    if (t === 'melee' || t === 'unarmed') {
        hi += melee
        if (isPlayer) lo += 2 * bonusHth
    }
    return [lo, hi]
}

/**
 * CE combat.cc attackComputeDamage, the vanilla formula, one round with roll `rd`.
 * d: { isPlayer, weapon, secondary, ammo, rd, critMult, bypass, DT, DR (critterGetStat of
 *      the damage type), finesse, bonusRanged (rank), livingAnatomy, pyromaniac, killType,
 *      targetMultihex, noKnockback, difficulty, sameTeam }
 */
export function damage(d) {
    const w = d.weapon
    const type = DAMAGE_TYPES[w.extra.dmgType ?? 0]
    let DT = d.DT
    let DR = d.DR
    if (d.bypass && type !== 'EMP') {
        DT = Math.trunc((20 * DT) / 100)
        DR = Math.trunc((20 * DR) / 100)
    } else {
        if (w.extra.perk === PERK_WEAPON_PENETRATE) DT = Math.trunc((20 * DT) / 100)
        if (d.isPlayer && d.finesse) DR += 30
    }
    const at = attackType(w, d.secondary)
    const bonus = d.isPlayer && at === 'ranged' ? 2 * (d.bonusRanged ?? 0) : 0
    let cd = 100
    if (!d.sameTeam) cd = d.difficulty
    DR += d.ammo?.extra['DR modifier'] ?? 0 // weaponGetAmmoDamageResistanceModifier
    DR = Math.min(100, Math.max(0, DR))
    // weaponGetAmmoDamageMultiplier / Divisor: 1 without ammo
    const mult = d.critMult * (d.ammo ? (d.ammo.extra.damMult ?? 1) : 1)
    const div = d.ammo ? (d.ammo.extra.damDiv ?? 1) : 1
    let dmg = d.rd + bonus
    dmg *= mult
    if (div !== 0) dmg = Math.trunc(dmg / div)
    dmg = Math.trunc(dmg / 2)
    dmg = Math.trunc((dmg * cd) / 100)
    dmg -= DT
    if (dmg > 0) dmg -= Math.trunc((dmg * DR) / 100)
    let total = dmg > 0 ? dmg : 0
    if (d.isPlayer) {
        if (d.livingAnatomy && d.killType !== 10 && d.killType !== 16) total += 5
        if (d.pyromaniac && type === 'Fire') total += 5
    }
    let kb = 0
    if (!d.targetMultihex && (type === 'Explosive' || at === 'melee') && !d.noKnockback) {
        kb = Math.trunc(total / (w.extra.perk === PERK_WEAPON_KNOCKBACK ? 5 : 10))
    }
    return { damage: total, knockback: kb }
}
