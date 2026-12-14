// The rule set each game system plays by (wiki/dh1_plan.md "Rule-set switch"). DH2 plays Fallout 2's
// rules (fallout2-ce). DH1 plays Fallout 1's (fallout1-ce) by default; its fallout.cfg [dh1] section
// swaps them, as a whole or per system, for Fallout 2's — the content (maps, scripts, protos) stays
// Fallout 1's:
//
//   [dh1]
//   rules=fo1            ; fo1 (default) | fo2 — every system at once
//   rules_skills=fo2     ; per system, wins over rules=
//
// A system's code asks rulesFor('<system>') once, at its entry point, and takes the Fallout 1 version
// from src/rules/fo1/ — never the game id. Modelled on [dh2] profile=ce (uiOptions/ceProfile.ts).
// Node-safe (the unit tests load it).

import { isDh1 } from '../gameProfile.js'

export type RuleSet = 'fo1' | 'fo2'

/** The systems a rule set covers. skills: the skill table, formula, cap, cost, tag bonus, the trait
 *  and perk skill modifiers. character: levels, skill points per level, perk rate, derived-stat
 *  limits. perks: the perk table and its requirements. combat: hit chance, damage, criticals, AP.
 *  barter: the price formula. items: drugs. party: companions (level-ups, party.txt). worldmap:
 *  travel and encounters — no effect in DH1, which always has Fallout 1's world map (src/worldmap/fo1/,
 *  F2's reads worldmap.txt / city.txt). */
export const RULE_SYSTEMS = ['skills', 'character', 'perks', 'combat', 'barter', 'items', 'party', 'worldmap'] as const
export type RuleSystem = (typeof RULE_SYSTEMS)[number]

let chosen: { [system in RuleSystem]?: RuleSet } = {}

/** The rule set `system` plays by: Fallout 2's in DH2; in DH1 the [dh1] choice, by default Fallout 1's. */
export function rulesFor(system: RuleSystem): RuleSet {
    if (!isDh1()) {
        return 'fo2'
    }
    return chosen[system] ?? 'fo1'
}

/** True when `system` plays by Fallout 1's rules. */
export function fo1Rules(system: RuleSystem): boolean {
    return rulesFor(system) === 'fo1'
}

function parseRuleSet(value: string | undefined): RuleSet | undefined {
    const v = (value ?? '').trim().toLowerCase()
    return v === 'fo1' || v === 'fo2' ? v : undefined
}

/** fallout.cfg [dh1]: rules= for every system, rules_<system>= for one (it wins). Unknown values are
 *  ignored (the default stays). Returns the systems' rule sets, for the log. */
export function applyDh1Rules(section: { [key: string]: string }): { [system in RuleSystem]: RuleSet } {
    chosen = {}
    const all = parseRuleSet(section['rules'])
    for (const system of RULE_SYSTEMS) {
        const own = parseRuleSet(section[`rules_${system}`])
        const set = own ?? all
        if (set !== undefined) {
            chosen[system] = set
        }
    }
    return Object.fromEntries(RULE_SYSTEMS.map((s) => [s, rulesFor(s)])) as { [system in RuleSystem]: RuleSet }
}
