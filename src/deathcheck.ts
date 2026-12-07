// The death checker's in-page half (tools/deathcheck.mjs). Three kinds of case, each with the violence
// level set and a proto critter (not on the map) as the victim:
//   - pick: pickDeath (CE actions.cc _pick_death) for an attacker (the dude, with Pyromaniac / Bloody
//     Mess or not, or a critter), a weapon (none, the Molotov, a Flameboy weapon, any), a damage, a
//     damage type, the attack animation and the side hit; reported: the animation;
//   - corpse: critterKill without animation (CE critter.cc critterKill) for a victim standing or lying
//     after a fall back / front, a death frame, and an inventory with hidden items; reported: the
//     animations played, the inventory left, hit points and DAM_DEAD;
//   - drop: critterKill animated as script damage does it (CE actions.cc actionDamage →
//     _show_damage_to_object → _show_death) for a damage type (not fire: its fire dance walks);
//     reported: the animations played and whether the inventory went to the ground.
// The victim's staticAnimation is replaced by one that calls back at once, so a kill ends inside the
// call. The map's objects are swapped out for the case; the violence level and the dude's perks and
// traits are put back.
import { world } from './state/world.js'
import { Config } from './config.js'
import type { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { critterKill } from './critter.js'
import { pickDeath } from './critter/deathAnim.js'
import { DAM_DEAD } from './combat/results.js'

export const DAMAGE_TYPE_NAMES = ['Normal', 'Laser', 'Fire', 'Plasma', 'Electrical', 'EMP', 'Explosive']

export interface DeathCase {
    kind: 'pick' | 'corpse' | 'drop'
    violence: 0 | 1 | 2 | 3
    victim: number // pid
    attacker: 'dude' | 'critter'
    pyromaniac: boolean
    bloodyMess: boolean
    weapon: number // pid, -1 none
    damage: number
    damageType: number // DAMAGE_TYPE_* index
    attackerAnim: number
    hitFromFront: boolean
    prone: 'none' | 'back' | 'front' // corpse: lying after ANIM_FALL_BACK / ANIM_FALL_FRONT
    deathFrame: number // corpse: -1 the default
    inventory: number[] // item pids
}

export interface DeathResult {
    case: number
    error?: string
    anim?: number
    played?: (number | string)[]
    inventory?: number[]
    hp?: number
    deadFlag?: boolean
    dropped?: number // drop: the items now on the map
    art?: string // the victim's art base
}

export function deathTry(cases: DeathCase[]): DeathResult[] {
    const p = world.player!
    const gm = world.gMap!
    const keep = {
        violence: Config.combat.violenceLevel,
        perks: p.perks.slice(),
        traits: p.traits.slice(),
        objects: gm.objects,
    }
    const out: DeathResult[] = []
    try {
        cases.forEach((c, i) => {
            try {
                Config.combat.violenceLevel = c.violence
                p.perks = keep.perks.filter((x) => x !== 'Pyromaniac').concat(c.pyromaniac ? ['Pyromaniac'] : [])
                p.traits = keep.traits.filter((x) => x !== 'Bloody Mess').concat(c.bloodyMess ? ['Bloody Mess'] : [])
                const v = createObjectWithPID(c.victim) as Critter
                v.position = { ...p.position }
                v.elevation = p.elevation
                v.orientation = 0
                const art = (v.art ?? '').split('/').pop()!.slice(0, 6).toLowerCase()
                if (c.kind === 'pick') {
                    const attacker = c.attacker === 'dude' ? p : (createObjectWithPID(0x1000000 | 1) as Critter)
                    const weapon: Obj | null = c.weapon >= 0 ? createObjectWithPID(c.weapon) : null
                    const anim = pickDeath(v, {
                        attacker,
                        weapon,
                        damage: c.damage,
                        damageType: DAMAGE_TYPE_NAMES[c.damageType],
                        attackerAnim: c.attackerAnim,
                        hitFromFront: c.hitFromFront,
                    })
                    out.push({ case: i, anim, art })
                    return
                }
                v.inventory = c.inventory.map((pid) => createObjectWithPID(pid))
                const played: (number | string)[] = []
                v.staticAnimation = (anim: string, callback?: () => void) => {
                    played.push(anim.startsWith('anim:') ? Number(anim.slice(5)) : anim)
                    if (callback) {
                        callback()
                    }
                }
                gm.objects = [[], [], []]
                if (c.kind === 'corpse') {
                    if (c.prone !== 'none') {
                        v.anim = c.prone === 'back' ? 'anim:20' : 'anim:21'
                        v.frame = 1e6 // the fall has ended
                    }
                    critterKill(v, undefined, false, { animate: false, deathFrame: c.deathFrame })
                } else {
                    critterKill(
                        v,
                        undefined,
                        false,
                        { animate: true, scriptDamage: true, hitFromFront: c.hitFromFront, damage: c.damage },
                        DAMAGE_TYPE_NAMES[c.damageType],
                    )
                }
                const dropped = gm.objects.flat().length
                gm.objects = keep.objects
                out.push({
                    case: i,
                    played,
                    inventory: v.inventory.map((it) => it.pid),
                    hp: v.stats.getBase('HP'),
                    deadFlag: (v.injuryFlags & DAM_DEAD) !== 0,
                    dropped,
                    art,
                })
            } catch (e) {
                gm.objects = keep.objects
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        Config.combat.violenceLevel = keep.violence
        p.perks = keep.perks
        p.traits = keep.traits
        gm.objects = keep.objects
    }
    return out
}
