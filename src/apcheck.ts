// The action point checker's in-page half (tools/apcheck.mjs). Per case the attacker is the dude (with
// Fast Shot, Bonus HtH Attacks, Bonus Rate of Fire as the case says) or a proto critter, and either
//   - weapon: a weapon proto's attack in a slot (primary / secondary), aimed or not —
//     Weapon.getAttackAPCost (CE item.cc weaponGetActionPointCost) — and its reload, getReloadAPCost;
//   - unarmed: one of the unarmed moves (CE combat.cc gUnarmedHitDescriptions), aimed or not —
//     unarmedAPCost.
// Reported: the costs, and the move's hit mode. The dude's traits and perks are put back.
import { world } from './state/world.js'
import type { Critter, WeaponObj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { ADVANCED_KICKS, ADVANCED_PUNCHES, KICK, PUNCH, unarmedAPCost } from './unarmed.js'

export interface ApCase {
    kind: 'weapon' | 'unarmed'
    dude: boolean
    fastShot: boolean
    bonusHth: boolean
    bonusRof: boolean
    weapon: number // pid
    slot: 1 | 2
    aiming: boolean
    move: number // unarmed: the index into punch, kick, advanced punches, advanced kicks
}

export interface ApResult {
    case: number
    error?: string
    attack?: number
    reload?: number
    hitMode?: number
}

export const UNARMED_MOVES = [PUNCH, KICK, ...ADVANCED_PUNCHES, ...ADVANCED_KICKS]

export function apTry(cases: ApCase[]): ApResult[] {
    const p = world.player!
    const keep = { traits: p.traits.slice(), perks: p.perks.slice() }
    const out: ApResult[] = []
    try {
        cases.forEach((c, i) => {
            try {
                p.traits = keep.traits.filter((t) => t !== 'Fast Shot').concat(c.fastShot ? ['Fast Shot'] : [])
                p.perks = keep.perks
                    .filter((x) => x !== 'Bonus HtH Attacks' && x !== 'Bonus Rate of Fire')
                    .concat(c.bonusHth ? ['Bonus HtH Attacks'] : [])
                    .concat(c.bonusRof ? ['Bonus Rate of Fire'] : [])
                const who: Critter = c.dude ? p : (createObjectWithPID(0x1000000 | 1) as Critter)
                if (c.kind === 'unarmed') {
                    const move = UNARMED_MOVES[c.move]
                    out.push({ case: i, attack: unarmedAPCost(who, move, c.aiming), hitMode: move.hitMode })
                    return
                }
                const w = createObjectWithPID(c.weapon) as WeaponObj
                out.push({
                    case: i,
                    attack: w.weapon!.getAttackAPCost(who, c.slot, c.aiming),
                    reload: w.weapon!.getReloadAPCost(),
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        p.traits = keep.traits
        p.perks = keep.perks
    }
    return out
}
