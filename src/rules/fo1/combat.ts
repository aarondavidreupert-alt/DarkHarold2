// Fallout 1's combat rules (rules_combat=fo1, src/rules/ruleSet.ts), from fallout1-ce combat.cc and
// item.cc. wiki/fallout1.md "Combat". Pure functions: the combat code (combat/hitChance.ts, damage.ts,
// critter/Weapon.ts) picks them per rule set. Node-safe.

/** fallout1-ce combat.cc determine_to_hit_func, the range part (check_range): range = distance −
 *  mult · PE (mult 4 with Long Range, else 2 — for everyone, no Scope Range), at least −2 · PE; the
 *  player's Sharpshooter takes 2 per rank off after that clamp; −12 per hex blind (range ≥ 0), else
 *  −4. Returns what is added to the hit chance (a close-range bonus is positive). Without check_range
 *  (determine_to_hit_no_range) there is none: 0. */
export function f1HitRangeModifier(
    distance: number,
    perception: number,
    longRange: boolean,
    sharpshooterRanks: number,
    blind: boolean,
    checkRange = true,
): number {
    if (!checkRange) {
        return 0
    }
    let range = distance - (longRange ? 4 : 2) * perception
    if (range < -2 * perception) {
        range = -2 * perception
    }
    range -= 2 * sharpshooterRanks
    return range >= 0 && blind ? -12 * range : -4 * range
}

/** fallout1-ce combat.cc compute_damage: the DT and DR an attack meets — none at all when it bypasses
 *  armour (a critical's DAM_BYPASS, not for EMP), DT 0 with Penetrate; no ammo DR modifier, and the
 *  Finesse +30 DR only when not bypassing (Fallout 2 keeps 20 % of both on a bypass). */
export function f1DamageThresholds(
    dt: number,
    dr: number,
    bypass: boolean,
    emp: boolean,
    penetrate: boolean,
    attackerFinesse: boolean,
): { dt: number; dr: number } {
    if (bypass && !emp) {
        return { dt: 0, dr: 0 }
    }
    return { dt: penetrate ? 0 : dt, dr: attackerFinesse ? dr + 30 : dr }
}

/** fallout1-ce combat.cc attack_crit_failure / compute_attack: the one critter that never fails
 *  critically and takes no damage, by pid 16777224 (Fallout 2: the CRITTER_INVULNERABLE proto flag). */
export const F1_INVULNERABLE_PID = 0x1000008
