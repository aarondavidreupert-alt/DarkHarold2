// The combat animation checker's in-page half (tools/combatanimcheck.mjs). A critter attacks another
// one through Combat.attack (DH2's _action_attack: _action_melee / _action_ranged, _show_damage →
// _show_damage_to_object, _pick_death, actionKnockdown, _action_blood, _show_death) with the outcome
// forced: attackCompute is replaced by one that sets the hit, the critical flag, the defender's
// results, damage and knockback of the case. Recorded: every art the attacker and the defender start
// (the art file's two-letter code), every sound (hasSfx answers yes, so a missing file is still
// heard), the attacker's frame when the defender's dodge starts (and the dodge's frame when the
// attack starts), and the defender's end: dead, flat / no-block, tiles slid, items on the ground. The
// facts the CE reference needs from the map — what blocks next to the defender, how far a knockback
// can slide, whether the weapon has a visible projectile — are reported too.
import { world } from './state/world.js'
import { services } from './state/services.js'
import { Config } from './config.js'
import type { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { Combat } from './combat/Combat.js'
import type { Attack } from './combat/Combat.js'
import { DAM_CRITICAL, DAM_DEAD, DAM_HIT } from './combat/results.js'
import { fromTileNum, toTileNum } from './tile.js'
import { hexDistance, hexInDirection, hexInDirectionDistance } from './geometry.js'
import { ammoGetCapacity, ammoSetQuantity } from './weaponAmmo.js'
import { recordOffsets } from './animcheck.js'
import type { OffsetSnap } from './animcheck.js'

export interface CombatAnimCase {
    attacker: number // critter pid
    weapon: number // weapon pid in the attacker's active hand, −1 unarmed
    defender: number // critter pid
    distance: number // hexes from the attacker to the defender
    facing: 'toward' | 'away' // the defender faces the attacker, or turns its back
    hit: boolean
    critical: boolean // DAM_CRITICAL in the attacker's flags (a critical miss when not a hit)
    defenderFlags: number // DAM_* results of a hit
    damage: number
    knockback: number
    violence: 0 | 1 | 2 | 3
    block: 'none' | 'ahead' | 'behind' // a critter one hex ahead of / behind the defender
    start: number // a tile to look for free room from
}

export interface CombatAnimResult {
    case: number
    error?: string
    attackerArt?: string // art base names (art/critters/…)
    defenderArt?: string
    weaponCode?: number // the attacker's fid weapon code
    attackSuffix?: string // the code of the attack art the attacker played (unarmed: punch or kick)
    attacker?: string[] // art codes started, in order
    defender?: string[]
    sounds?: string[]
    dodge?: { attackerFrame: number | null; dodgeFrame: number | null } // see the header
    projectile?: boolean
    dead?: boolean
    flat?: boolean
    noBlock?: boolean
    slid?: number // hexes the defender moved
    attackerOffsets?: OffsetSnap[] // art / frame / CE offset after each change (animcheck's offset part)
    defenderOffsets?: OffsetSnap[]
    dropped?: number // objects on the defender's tile afterwards that it carried
    facts?: {
        ahead: boolean[] // blocked 1, 2 hexes in the defender's facing
        behind: boolean[] // … and opposite it
        kbBlocked: number // the first hex (1–20) blocked or an exit grid in the knockback direction, 0 none
        kbRotation: number
        defenderFlags: number // proto critter flags
        hitFromFront: boolean
        attackerOrientation: number
        defenderOrientation: number
    }
}

const isExitGrid = (o: Obj) => {
    const pid = (o.pid ?? 0) >>> 0
    return pid >= 0x5000010 && pid <= 0x5000017
}

export async function combatAnimTry(cases: CombatAnimCase[]): Promise<CombatAnimResult[]> {
    const gMap = world.gMap!
    const p = world.player!
    const elev = p.elevation
    const out: CombatAnimResult[] = []
    const audio = services.audioEngine as unknown as {
        playSfx: (n: string, ...r: unknown[]) => void
        playSfxByName: (n: string, ...r: unknown[]) => void
        hasSfx: (n: string) => boolean
    }
    const keep = {
        playSfx: audio.playSfx,
        playSfxByName: audio.playSfxByName,
        hasSfx: audio.hasSfx,
        violence: Config.combat.violenceLevel,
        timeout: Config.engine.corpseTimeout,
        combat: world.combat,
        inCombat: world.inCombat,
    }
    let sounds: string[] = []
    // ('monitor' is the message log's new-line sound, messageLog.ts — not the attack's; nor a sound of
    // another critter, a fidget elsewhere on the map)
    let actors: Obj[] = []
    const hear = (n: string, source?: unknown) => {
        const other = !!source && (source as Obj).type === 'critter' && !actors.includes(source as Obj)
        if (n !== 'monitor' && !other) {
            sounds.push(n.toUpperCase())
        }
    }
    audio.playSfx = hear
    audio.playSfxByName = hear
    audio.hasSfx = () => true
    Config.engine.corpseTimeout = 0
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const blocked = (t: { x: number; y: number }, self: Critter) =>
        t.x < 0 || t.y < 0 || t.x >= 200 || t.y >= 200 || !!gMap.blockingObjectAt(toTileNum(t), elev, 0, self)
    const free = (t: { x: number; y: number }) =>
        t.x >= 25 && t.y >= 25 && t.x < 175 && t.y < 175 && !gMap.blockingObjectAt(toTileNum(t), elev, 0, null)
    try {
        for (let i = 0; i < cases.length; i++) {
            const c = cases[i]
            const added: Obj[] = []
            try {
                Config.combat.violenceLevel = c.violence
                // room: the attacker, the line to the defender, and 6 hexes about the defender free
                let at: { x: number; y: number } | null = null
                let dir = 0
                for (let k = 0; k < 4000 && !at; k++) {
                    const t = fromTileNum((c.start + k * 53) % 40000)
                    dir = k % 6
                    if (!free(t)) {
                        continue
                    }
                    const d = hexInDirectionDistance(t, dir, c.distance)
                    let ok = free(d)
                    for (let s = 1; s < c.distance && ok; s++) {
                        ok = free(hexInDirectionDistance(t, dir, s))
                    }
                    for (let r = 0; r < 6 && ok; r++) {
                        for (let s = 1; s <= 6 && ok; s++) {
                            ok = free(hexInDirectionDistance(d, r, s))
                        }
                    }
                    const near = gMap
                        .getObjects(elev)
                        .some((o) => o.type === 'critter' && o.position && hexDistance(o.position, d) <= 8)
                    if (ok && !near) {
                        at = t
                    }
                }
                if (!at) {
                    throw new Error('no free room')
                }
                const make = (pid: number, pos: { x: number; y: number }) => {
                    const o = createObjectWithPID(pid) as Critter
                    o._script = null
                    o.position = { ...pos }
                    o.elevation = elev
                    gMap.addObject(o, elev)
                    added.push(o)
                    return o
                }
                const attacker = make(c.attacker, at)
                const defPos = hexInDirectionDistance(at, dir, c.distance)
                const defender = make(c.defender, defPos)
                attacker.orientation = dir
                defender.orientation = c.facing === 'toward' ? (dir + 3) % 6 : dir
                defender.inventory = [createObjectWithPID(41) as Obj] // something to drop
                // (the results are forced: without DAM_DEAD the damage must leave it alive, as CE's
                // attackCompute would have set DAM_DEAD otherwise — combat.cc _check_for_death)
                if ((c.defenderFlags & DAM_DEAD) === 0 && defender.getStat('HP') <= c.damage) {
                    defender.stats.setBase('HP', c.damage + 50)
                }
                const a = attacker as unknown as Record<string, unknown>
                a.activeHand = 'rightHand'
                a.leftHand = undefined
                a.rightHand = undefined
                if (c.weapon >= 0) {
                    const w = createObjectWithPID(c.weapon) as Obj
                    if (ammoGetCapacity(w) > 0) {
                        ammoSetQuantity(w, ammoGetCapacity(w))
                    }
                    attacker.inventory.push(w)
                    a.rightHand = w
                }
                attacker.holstered = false
                attacker.setIdleArt?.()
                defender.setIdleArt?.()
                if (c.block !== 'none') {
                    const r = c.block === 'ahead' ? defender.orientation : (defender.orientation + 3) % 6
                    make(0x1000000 | 1, hexInDirection(defPos, r))
                }
                const kbRotation = dir
                let kbBlocked = 0
                for (let s = 1; s <= 20 && !kbBlocked; s++) {
                    const t = hexInDirectionDistance(defPos, kbRotation, s)
                    if (blocked(t, defender) || gMap.objectsAtPosition(t).some(isExitGrid)) {
                        kbBlocked = s
                    }
                }
                const side = (r: number) => [1, 2].map((s) => blocked(hexInDirectionDistance(defPos, r, s), defender))
                const facts = {
                    ahead: side(defender.orientation),
                    behind: side((defender.orientation + 3) % 6),
                    kbBlocked,
                    kbRotation,
                    defenderFlags: (defender.pro?.extra?.flags ?? 0) >>> 0,
                    hitFromFront: false,
                    attackerOrientation: dir,
                    defenderOrientation: defender.orientation,
                }
                // record the arts started and the dodge timing
                const attackerArts: string[] = []
                const defenderArts: string[] = []
                const code = (o: Critter) => (o.art ?? '').slice(-2)
                const dodge = { attackerFrame: null as number | null, dodgeFrame: null as number | null }
                let attackSuffix = ''
                const hook = (o: Critter, list: string[]) => {
                    const own = o.staticAnimation.bind(o)
                    ;(o as unknown as { staticAnimation: typeof own }).staticAnimation = (anim, ...rest) => {
                        // (the art switches once its image is loaded: the one asked for; recorded
                        // before the call, which can start the other's animation — a frame call)
                        const file = o.getAnimation(anim)
                        list.push(file.slice(-2))
                        if (o === defender && anim === 'dodge') {
                            dodge.attackerFrame =
                                attacker.inAnim() && code(attacker) === attackSuffix ? attacker.frame : -1
                        }
                        if (o === attacker && (anim === 'attack' || anim === 'anim:17')) {
                            attackSuffix = file.slice(-2)
                            dodge.dodgeFrame =
                                defender.inAnim() && defenderArts[defenderArts.length - 1] === code(defender)
                                    ? defender.frame
                                    : null
                        }
                        const r = own(anim, ...rest)
                        return r
                    }
                }
                actors = [attacker, defender]
                hook(attacker, attackerArts)
                hook(defender, defenderArts)
                const fake = Object.create(Combat.prototype) as Combat & Record<string, unknown>
                fake.player = p
                fake.gcsd = null
                fake.combatDisplay = () => {}
                fake.maybeTaunt = () => {}
                fake.notifyOnlookers = () => {}
                fake.perish = () => {}
                fake.refreshHighlights = () => {}
                fake.combatants = []
                fake.inPlayerTurn = false
                fake.whoseTurn = 0
                fake.turnNum = 0
                // an exception inside the attack's animation callbacks is reported, not lost
                const thrown: string[] = []
                for (const name of ['resolveAttack', 'applyDamage'] as const) {
                    const own = Combat.prototype[name] as (...args: unknown[]) => unknown
                    ;(fake as unknown as Record<string, unknown>)[name] = function (this: unknown, ...args: unknown[]) {
                        try {
                            return own.apply(this, args)
                        } catch (e) {
                            thrown.push(String((e as Error)?.stack ?? e))
                            throw e
                        }
                    }
                }
                fake.attackCompute = (x: Attack) => {
                    x.attackerFlags = (c.hit ? DAM_HIT : 0) | (c.critical ? DAM_CRITICAL : 0)
                    x.ammoQuantity = x.weapon && ammoGetCapacity(x.weapon) > 0 ? 1 : 0
                    if (c.hit) {
                        x.defenderFlags = c.defenderFlags
                        x.defenderDamage = c.damage
                        x.defenderKnockback = c.knockback
                    } else {
                        x.tile = hexInDirection(defPos, (dir + 1) % 6)
                    }
                }
                // in a fight: applyDamage stops after the attacker's own damage without world.combat,
                // and out of combat a knocked-out critter's wake-up stands it up (results.ts
                // knockoutEventProcess)
                world.combat = fake
                world.inCombat = true
                sounds = []
                let finished = false
                const offA = recordOffsets(attacker)
                const offD = recordOffsets(defender)
                fake.attack(attacker, defender, 'torso', () => {
                    finished = true
                })
                facts.hitFromFront = (() => {
                    const diff = Math.abs((defender.orientation ?? 0) - (attacker.orientation ?? 0))
                    return diff !== 0 && diff !== 1 && diff !== 5
                })()
                // follow it until the attack's callback ran, a dead defender lies as a corpse, and
                // neither critter changes art, frame, hex or slide for 1.2 s (a fall holds its last
                // frame with its callback still set: inAnim; the next art may still be loading — its first
                // fetch took over 600 ms on a loaded machine)
                const look = () =>
                    [attacker, defender]
                        .map(
                            (o) =>
                                `${o.art}:${o.frame}:${o.position.x},${o.position.y}:${JSON.stringify((o as unknown as { slideOffset?: unknown }).slideOffset ?? null)}`,
                        )
                        .join('|')
                let last = ''
                let still = 0
                for (let t = 0; t < 600; t++) {
                    await sleep(25)
                    const now = look()
                    const dying = defender.dead && defender.anim !== 'dead'
                    still = !finished || dying || now !== last ? 0 : still + 1
                    last = now
                    if (still >= 48) {
                        break
                    }
                }
                const attackerOffsets = offA.stop()
                const defenderOffsets = offD.stop()
                if (thrown.length) {
                    throw new Error('in the attack: ' + thrown[0])
                }
                const onTile = gMap.objectsAtPosition(defender.position).filter((o) => o.pid === 41).length
                out.push({
                    case: i,
                    attackerArt: (attacker.art ?? '').split('/').pop()!.slice(0, 6),
                    defenderArt: (defender.art ?? '').split('/').pop()!.slice(0, 6),
                    weaponCode: (attacker.ceFid() >>> 12) & 0xf,
                    attackSuffix,
                    attacker: attackerArts,
                    defender: defenderArts,
                    sounds: sounds.slice(),
                    dodge,
                    projectile: c.weapon >= 0 && fake.projectilePid(createObjectWithPID(c.weapon) as Obj) !== null,
                    dead: !!defender.dead,
                    flat: ((defender.flags ?? 0) & 0x08) !== 0,
                    noBlock: ((defender.flags ?? 0) & 0x10) !== 0,
                    slid: hexDistance(defPos, defender.position),
                    attackerOffsets,
                    defenderOffsets,
                    dropped: onTile,
                    facts,
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            } finally {
                world.combat = keep.combat
                world.inCombat = keep.inCombat
                // the critters, and what the defender dropped on its tile
                const spots = added.map((o) => toTileNum(o.position))
                for (const o of gMap.getObjects(elev).slice()) {
                    if (added.includes(o) || (o.pid === 41 && o.position && spots.includes(toTileNum(o.position)))) {
                        gMap.removeObject(o)
                    }
                }
            }
        }
    } finally {
        audio.playSfx = keep.playSfx
        audio.playSfxByName = keep.playSfxByName
        audio.hasSfx = keep.hasSfx
        Config.combat.violenceLevel = keep.violence
        Config.engine.corpseTimeout = keep.timeout
        world.combat = keep.combat
        world.inCombat = keep.inCombat
    }
    return out
}
