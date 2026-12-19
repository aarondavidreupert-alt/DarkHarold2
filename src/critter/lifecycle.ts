/*
Copyright 2014 darkf, Stratege
Copyright 2015 darkf

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
*/

// Critter lifecycle: critterKill / critterDamage +
// killCounts. Split out of critter.ts. See wiki/ts-split-refactor.md → §13.

import { Config } from '../config.js'
import { world } from '../state/world.js'
import { assets } from '../state/assets.js'
import { dbg } from '../logger.js'
import { giveNewUid, itemIsHidden, Obj, zsort } from '../object/Obj.js'
import type { Critter } from '../object/Critter.js'
import * as Scripting from '../scripting.js'
import * as Endgame from '../endgame.js'
import { hexInDirection, hexToScreen, HEX_GRID_SIZE, Point } from '../geometry.js'
import { randomBetween } from '../random.js'
import { toTileNum } from '../tile.js'
import { armorPerkSwap } from '../perks/cePerks.js'

import { uiPort } from '../uiPort.js'
import { ammoGetCapacity } from '../weaponAmmo.js'
import {
    critterIsProne,
    removeKnockoutEvents,
    setNewResults,
    DAM_DEAD,
    DAM_KNOCKED_DOWN,
    DAM_KNOCKED_OUT,
    DAM_ON_FIRE,
} from '../combat/results.js'
import { ANIM, CHARACTER_SOUND_EFFECT, playCharAnimSfx } from '../sfxNames.js'
import {
    ANIM_BURNED_TO_NOTHING,
    ANIM_ELECTRIFIED_TO_NOTHING,
    ANIM_EXPLODED_TO_NOTHING,
    ANIM_FALL_BACK,
    ANIM_FALL_FRONT,
    ANIM_FIRE_DANCE,
    MAXIMUM_BLOOD_DEATH_ANIMATIONS,
    animName,
    attackerAnimation,
    bloodAnim,
    checkDeath,
    corpseFrame,
    critterHasAnim,
    damageTypeIndex,
    isDeathFall,
    pickDeath,
    pickFall,
} from './deathAnim.js'

// CE ref: kills.cc killsGetByType() — per-type kill counters, persisted in save
// Key = killType number (proto.extra.killType), value = count
export const killCounts: Map<number, number> = new Map()

const CRITTER_NO_DROP = 0x40 // proto critter flags (obj_types.h)
const CRITTER_SPECIAL_DEATH = 0x1000
const CRITTER_NO_KNOCKBACK = 0x4000

// How a kill is shown (CE has two paths):
//  - animate: actions.cc _show_damage_to_object — the death anim picked by _pick_death
//    (or the script-damage anim), its DIE sound, _pick_fall and the blood-pool fall.
//  - otherwise: critter.cc critterKill without animation (kill_critter, poison,
//    radiation, ...) — the corpse is the single-frame death `deathFrame` (a CE
//    ANIM_*_SF id, default LAST_SF_DEATH_ANIM).
export interface KillOptions {
    animate?: boolean
    damage?: number
    weapon?: Obj | null
    attackerAnim?: number
    scriptDamage?: boolean // critter_dmg → actionDamage's max-blood anim (actions.cc:1933)
    // CE combat.cc _damage_object's a4: no damage_p_proc (a self-hit from a critical
    // failure, an accidental victim, burst / blast bystanders of a normal attack)
    noDamageProc?: boolean
    // the damage_p_proc's source when not the attacker: critter_dmg's hidden attacker (actions.cc
    // actionDamage)
    procSource?: Obj
    deathFrame?: number
    // The hit's DAM_* results and knockback (CE _show_damage_to_object arguments)
    flags?: number
    knockback?: number
    knockbackRotation?: number
    hitFromFront?: boolean
}

export function critterKill(
    obj: Critter,
    source?: Critter,
    useScript?: boolean,
    options: KillOptions = {},
    damageType?: string,
    callback?: () => void,
) {
    // Prevent re-triggering the death sequence on an already-dying critter.
    // critterDamage (e.g. burst fire overkill) or scripts can call this twice.
    if (obj.dead) {
        return
    }
    obj.dead = true
    // Killed on its own combat walk (a mine on the flight path): the death animation replaces the
    // walk and its callback — the AI's end of turn — never came, so combat hung on the corpse's
    // turn (CA207). CE combat.cc _combat_turn returns once the turn's animations are done, dead
    // or not; so the walk ends here and the turn moves on after the fall.
    const turnCombat = world.inCombat ? world.combat : null
    const diedOnOwnWalk =
        !!obj.path &&
        !obj.isPlayer &&
        !!turnCombat &&
        !turnCombat.inPlayerTurn &&
        turnCombat.combatants[turnCombat.whoseTurn] === obj
    if (diedOnOwnWalk) {
        obj.path = null
    }
    // CE critter.cc critterKill (and combat.cc's kill path): partyMemberRemove first —
    // a dead companion leaves the party.
    world.gParty?.dismissPartyMember(obj)
    // CE critter.cc critterKill: itemDestroyAllHidden — natural weapons go with the critter
    const hidden = obj.inventory.filter((it) => itemIsHidden(it))
    if (hidden.length) {
        obj.inventory = obj.inventory.filter((it) => !itemIsHidden(it))
        const a = obj as any
        for (const hand of ['leftHand', 'rightHand']) {
            if (hidden.includes(a[hand])) {
                a[hand] = (obj.constructor as any).makeFist?.()
            }
        }
    }
    obj.outline = null
    obj.critDeath = false
    // CE critter.cc:894 — critter->data.critter.hp = 0; DAM_DEAD replaces the other results
    if (obj.stats.getBase('HP') > 0) {
        obj.stats.setBase('HP', 0)
    }
    removeKnockoutEvents(obj)
    obj.injuryFlags = (obj.injuryFlags | DAM_DEAD) >>> 0

    // (The kill counter is CE combat.cc _damage_object's: creditKill, after the death. Karma for
    // kills is handled by the critters' scripts, as in CE.)

    if (useScript === undefined || useScript === true) {
        Scripting.destroy(obj, source)
    }
    // CE critter.cc critterKill: scriptRemove(critter->sid), sid = -1 — the corpse keeps no script:
    // scripts.cc scriptRemove drops its local variables and its timed events
    // (queueRemoveEventsByType(EVENT_TYPE_SCRIPT)). Kept, a timer fired on the corpse, and a load
    // lost it (npm run savecheck).
    if (obj._script && !obj.isPlayer) {
        // (neutralised in place: a kill may run inside the gameTick timed-event loop)
        for (const e of Scripting.timeEventList) {
            if (e.obj === obj && e.script) {
                e.fn = () => {}
                e.script = false
                e.cancelled = true
            }
        }
        obj._script = null
    }

    let deathAnim: number | null = null
    const finalizeCallback = function () {
        // CE actions.cc _show_death (an animation callback after the death fall and the
        // knockback slide): unless the proto has CRITTER_FLAT the body stops blocking
        // (OBJECT_NO_BLOCK) and _obj_toggle_flat makes it OBJECT_FLAT — drawn first, under
        // everything. Done at once, the dying critter (the dude too) was drawn under every
        // object for its whole fall and slide: it vanished (known_bugs CA69).
        if (((obj.pro?.extra?.flags ?? 0) & 0x800) === 0) {
            obj.flags = ((obj.flags ?? 0) | 0x10 | 0x08) >>> 0
            const gm = world.gMap
            const level = gm?.objects?.[obj.elevation ?? gm.currentElevation]
            if (level && Config.engine.objectSort !== 'dh2') {
                zsort(level)
            }
        }
        // Freeze on the last frame of the death animation (CE _show_death leaves the frame as it is):
        // the frame is one past the end after the fall, but a knockback slide's fall was already
        // held on its last frame (updateStaticAnim), and stepping back from there showed the one before.
        const deathFrames = assets.imageInfo?.[obj.art]?.numFrames ?? 0
        if (obj.frame >= deathFrames) {
            obj.frame = Math.max(0, deathFrames - 1)
        }
        // Use 'dead' sentinel: updateAnim() returns immediately for this value,
        // keeping the corpse frozen on its last frame indefinitely.
        obj.anim = 'dead'
        // CE actions.cc _show_death: electrified / exploded to nothing drops everything
        // carried (unless CRITTER_SPECIAL_DEATH or CRITTER_NO_DROP).
        const protoFlags = obj.pro?.extra?.flags ?? 0
        if (
            (deathAnim === ANIM_ELECTRIFIED_TO_NOTHING || deathAnim === ANIM_EXPLODED_TO_NOTHING) &&
            (protoFlags & (CRITTER_SPECIAL_DEATH | CRITTER_NO_DROP)) === 0
        ) {
            itemDropAll(obj)
        }
        if (callback) {
            callback()
        }
        if (
            diedOnOwnWalk &&
            world.combat === turnCombat &&
            world.inCombat &&
            turnCombat.combatants[turnCombat.whoseTurn] === obj
        ) {
            turnCombat.nextTurn()
        }

        // Player death: CE ref: critter.cc:912 — calls endgameSetupDeathEnding(REASON_DEATH)
        // then the death ending scene plays (narrator slide with voiceover).
        if (obj.isPlayer && typeof document !== 'undefined') {
            Endgame.dudeDeathScene()
        }

        // Corpse auto-cleanup: remove empty corpses after a configurable timeout.
        // Corpses with loot are left on the map so the player can still loot them.
        const timeout = Config.engine.corpseTimeout as number | undefined
        if (timeout && timeout > 0 && world.gMap) {
            const map = world.gMap
            setTimeout(() => {
                if (obj.inventory.length === 0 && world.gMap === map) {
                    world.gMap.destroyObject(obj)
                }
            }, timeout * 1000)
        }
    }

    // A critter lying on the ground from a knockdown (CE _critter_is_prone).
    const fallAnim =
        obj.anim === 'knockdownFront' || obj.anim === animName(ANIM_FALL_BACK)
            ? ANIM_FALL_BACK
            : obj.anim === 'knockdownBack' || obj.anim === animName(ANIM_FALL_FRONT)
              ? ANIM_FALL_FRONT
              : null
    // Let a running knockdown finish first. (Its callback stays set after the last
    // frame, so inAnim() can't tell; compare against the frame count.)
    const whenReady = (fn: () => void) => {
        const frames = assets.imageInfo![obj.art]?.numFrames ?? 0
        if (fallAnim !== null && obj.frame < frames - 1) {
            obj.animCallback = fn
        } else {
            fn()
        }
    }
    // (`next` once: a fall's callback stays set while it holds its last frame, and came again while
    // the blood pool's art loaded — the pool started twice, known_bugs AG65)
    const play = (anim: number, next: () => void) => {
        let done = false
        obj.staticAnimation(
            animName(anim),
            () => {
                if (!done) {
                    done = true
                    next()
                }
            },
            true,
        )
    }

    if (!options.animate) {
        whenReady(() => play(corpseFrame(obj, options.deathFrame, fallAnim), finalizeCallback))
        return
    }

    // actions.cc:410 — already prone: only the blood pool of the fall, no sound.
    if (fallAnim !== null) {
        whenReady(() => {
            const blood = bloodAnim(obj, fallAnim)
            if (blood !== null) {
                play(blood, finalizeCallback)
            } else {
                finalizeCallback()
            }
        })
        return
    }

    const hitFromFront = options.hitFromFront ?? isHitFromFrontOf(obj, source)
    let anim = options.scriptDamage
        ? checkDeath(obj, MAXIMUM_BLOOD_DEATH_ANIMATIONS[damageTypeIndex(damageType)], 3, hitFromFront)
        : pickDeath(obj, {
              attacker: source,
              weapon: options.weapon !== undefined ? options.weapon : (source?.equippedWeapon ?? null),
              damage: options.damage ?? 0,
              damageType,
              attackerAnim: options.attackerAnim ?? attackerAnimation(source),
              hitFromFront,
          })
    dbg(
        'combat',
        `[death] ${obj.name}: anim ${anim} (${damageType ?? 'Normal'}, violence ${Config.combat.violenceLevel})`,
    )

    if (anim !== ANIM_FIRE_DANCE) {
        const knockback = options.knockback ?? 0
        if (knockback !== 0 && (anim === ANIM_FALL_FRONT || anim === ANIM_FALL_BACK)) {
            // actions.cc:318 — knocked back while dying: slide with the fall, then blood.
            const fall = actionKnockdown(obj, anim, knockback, options.knockbackRotation ?? 0, () => {
                const blood = bloodAnim(obj, fall)
                if (blood !== null) {
                    play(blood, finalizeCallback)
                } else {
                    finalizeCallback()
                }
            })
            deathAnim = fall
            return
        }
        // actions.cc:321 — DIE sound for the picked anim, then _pick_fall and the
        // blood-pool variant of a fall (_action_blood).
        playCharAnimSfx(obj, anim, CHARACTER_SOUND_EFFECT.die)
        anim = pickFall(obj, anim)
        deathAnim = anim
        const blood = isDeathFall(anim) ? bloodAnim(obj, anim) : null
        play(anim, () => (blood !== null ? play(blood, finalizeCallback) : finalizeCallback()))
        return
    }

    // actions.cc:333 — the burning critter runs 2-5 hexes in a random direction (not
    // across an exit grid, a clear straight path), then burns to nothing.
    deathAnim = ANIM_BURNED_TO_NOTHING
    const burn = () => {
        if (!critterHasAnim(obj, ANIM_BURNED_TO_NOTHING)) {
            return finalizeCallback()
        }
        playCharAnimSfx(obj, ANIM_BURNED_TO_NOTHING)
        play(ANIM_BURNED_TO_NOTHING, finalizeCallback)
    }
    if (critterHasAnim(obj, ANIM_FIRE_DANCE)) {
        playCharAnimSfx(obj, ANIM_FIRE_DANCE)
        const target = fireDanceTarget(obj)
        if (target) {
            moveStraight(obj, animName(ANIM_FIRE_DANCE), target.path, burn)
        } else {
            play(ANIM_FIRE_DANCE, burn)
        }
    } else {
        burn()
    }
}

// CE actions.cc:363 — pick the fire-dance run: random distance 2-5 and rotation; the
// first tile (shortening the distance, then turning) off any exit grid with a clear
// straight path.
function fireDanceTarget(obj: Critter): { path: Point[] } | null {
    const randomDistance = randomBetween(2, 5)
    const randomRotation = randomBetween(0, 5)
    let rotation = randomRotation
    let distance = randomDistance
    for (;;) {
        const dir = (rotation + randomRotation) % 6
        const path = straightHexes(obj.position, dir, distance)
        const end = path[path.length - 1] ?? obj.position
        if (!isExitGridAt(end) && path.every((t) => !blockedTile(obj, t))) {
            return path.length ? { path } : null
        }
        if (distance > 0) {
            distance--
        } else if (rotation < 6) {
            rotation++
            distance = randomDistance
        } else {
            return null
        }
    }
}

function straightHexes(from: Point, dir: number, distance: number): Point[] {
    const out: Point[] = []
    let cur = from
    for (let i = 0; i < distance; i++) {
        const next = hexInDirection(cur, dir)
        if (!next || next.x < 0 || next.y < 0 || next.x >= HEX_GRID_SIZE || next.y >= HEX_GRID_SIZE) {
            break
        }
        out.push(next)
        cur = next
    }
    return out
}

function blockedTile(obj: Critter, t: Point): boolean {
    return !!world.gMap?.blockingObjectAt(toTileNum(t), obj.elevation, 0, obj)
}

// CE object.cc isExitGridAt: an exit grid pid (0x5000010-0x5000017) that isn't hidden
function isExitGridAt(t: Point): boolean {
    const objs = world.gMap?.objectsAtPosition(t) ?? []
    return objs.some((o: Obj) => {
        const pid = (o.pid ?? 0) >>> 0
        return pid >= 0x5000010 && pid <= 0x5000017 && ((o.flags ?? 0) & 0x01) === 0 && o.visible !== false
    })
}

// CE animation.cc animationRegisterMoveToTileStraight — the critter slides along `path`
// while `anim` plays, keeping its last frame if the slide outlasts it. _make_straight_path
// puts a node every 4 screen pixels for a critter and _object_straight_move takes one node a
// frame (a hex: its screen length / 4 frames, 8 sideways, 5 on a diagonal), setting the tile
// the node is on and the pixel offset from it — the sprite glides (`slideOffset`, drawn by the
// renderer) and changes tile half-way.
const STRAIGHT_NODE_PIXELS = 4
function moveStraight(obj: Critter, anim: string, path: Point[], then: () => void): void {
    let index = 0
    let animDone = false
    let slideDone = path.length === 0
    let finished = false
    // once: the animation's callback stays set while it holds its last frame (a slide outlasting
    // it), and came again a frame later — a knockback's stand-up and a death's blood pool played
    // twice (known_bugs AG65)
    const finish = () => {
        if (animDone && slideDone && !finished) {
            finished = true
            then()
        }
    }
    obj.staticAnimation(
        anim,
        () => {
            animDone = true
            finish()
        },
        true,
    )
    if (slideDone) {
        return
    }
    const fps = assets.imageInfo![obj.art]?.fps || 10
    let from = { ...obj.position }
    let frame = 0
    let moved = false
    const step = () => {
        if (obj.dead && index === 0 && !world.gMap) {
            return
        }
        const to = path[index]
        const a = hexToScreen(from.x, from.y),
            b = hexToScreen(to.x, to.y)
        const frames = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / STRAIGHT_NODE_PIXELS))
        frame++
        const t = frame / frames
        if (!moved && t >= 0.5) {
            obj.move({ ...to }, undefined, false)
            moved = true
        }
        const at = moved ? b : a
        ;(obj as any).slideOffset =
            t >= 1
                ? undefined
                : { x: Math.round(a.x + (b.x - a.x) * t - at.x), y: Math.round(a.y + (b.y - a.y) * t - at.y) }
        if (t >= 1) {
            from = { ...to }
            frame = 0
            moved = false
            index++
            if (index >= path.length) {
                slideDone = true
                finish()
                return
            }
        }
        setTimeout(step, 1000 / fps)
    }
    setTimeout(step, 1000 / fps)
}

// CE actions.cc actionKnockdown — knockback slide: up to MAX_KNOCKDOWN_DISTANCE (20)
// hexes in `rotation`, stopping before a blocker or an exit grid (with CE's extra step
// back), playing the fall (FALL_FRONT falls back to FALL_BACK without art) with its
// KNOCKDOWN sound. Returns the fall anim used.
function actionKnockdown(obj: Critter, anim: number, maxDistance: number, rotation: number, then: () => void): number {
    if ((((obj.pro as any)?.extra?.flags ?? 0) & CRITTER_NO_KNOCKBACK) !== 0) {
        obj.staticAnimation(animName(anim), then, true)
        return anim
    }
    if (anim === ANIM_FALL_FRONT && !critterHasAnim(obj, ANIM_FALL_FRONT)) {
        anim = ANIM_FALL_BACK
    }
    if (maxDistance > 20) {
        maxDistance = 20
    }
    let distance: number
    for (distance = 1; distance <= maxDistance; distance++) {
        const tile = straightHexes(obj.position, rotation, distance)
        const t = tile[tile.length - 1]
        if (!t || tile.length < distance || blockedTile(obj, t)) {
            distance--
            break
        }
        if (isExitGridAt(t)) {
            distance--
            break
        }
    }
    playCharAnimSfx(obj, anim, CHARACTER_SOUND_EFFECT.knockdown)
    distance--
    const path = distance > 0 ? straightHexes(obj.position, rotation, distance) : []
    moveStraight(obj, animName(anim), path, then)
    return anim
}

// CE critter.cc itemDropAll — everything carried lands on the critter's tile.
// CE item.cc itemDropAll: everything goes to the critter's tile — money as one pile, every
// other unit as its own object (an ammo stack's first box keeps the partial count, the rest
// are full); worn armour off puts the critter back on its proto art (_adjust_ac), and with
// the hands empty the art is the unarmed one.
export function itemDropAll(obj: Critter): void {
    const gMap = world.gMap
    if (!gMap) {
        return
    }
    const self = obj as any
    const items: Obj[] = [...obj.inventory]
    obj.inventory.length = 0
    let hadEquipped = false
    for (const slot of ['leftHand', 'rightHand', 'armor']) {
        const item = self[slot]
        if (item && item.pid !== undefined && !items.includes(item)) {
            items.push(item)
        }
        if (item && item.pid !== undefined) {
            hadEquipped = true
        }
        if (slot === 'armor') {
            if (self.armor) {
                const worn = self.armor
                self.armor = null
                if (obj.isPlayer) {
                    armorPerkSwap(obj, worn, null)
                    uiPort.applyArmorArt(null)
                }
            }
        } else if (item && item.pid !== undefined) {
            self[slot] = undefined
        }
    }
    const pieces: Obj[] = []
    for (const item of items) {
        const n = item.amount ?? 1
        if (item.pid === 41 || n <= 1) {
            pieces.push(item)
            continue
        } // PROTO_ID_MONEY: one pile
        item.amount = 1
        pieces.push(item)
        for (let k = 1; k < n; k++) {
            const piece = giveNewUid(item.clone())
            piece.amount = 1
            if (item.subtype === 'ammo') {
                piece.ammoQuantity = ammoGetCapacity(item)
            }
            pieces.push(piece)
        }
    }
    const level = obj.elevation ?? gMap.currentElevation
    for (const item of pieces) {
        item.elevation = level
        gMap.addObject(item, level)
        if (level === gMap.currentElevation) {
            item.move({ ...obj.position }, gMap.getObjects().length - 1, false)
        } else {
            item.position = { ...obj.position }
        }
    }
    if (hadEquipped) {
        obj.setIdleArt?.()
    }
}

// CE ref: actions.cc:1512 _is_hit_from_front(attacker, defender) — compares the two
// facings: the hit is from behind when they face the same way (difference 0, 1 or 5).
export function isHitFromFront(a: Critter, b: Critter): boolean {
    const diff = Math.abs((a.orientation ?? 0) - (b.orientation ?? 0))
    return diff !== 0 && diff !== 1 && diff !== 5
}

// no source (a script's damage) or self-inflicted: shown as from the front
function isHitFromFrontOf(obj: Critter, source?: Critter): boolean {
    return !source || source === obj || isHitFromFront(source, obj)
}

// CE combat.cc _damage_object, a death (combat damage, an explosion, an animated critter_dmg): unless
// the victim's destroy_p_proc overrode it (script_overrides), a critter whose who-hit-me is the dude or
// on the dude's team is the dude's kill — killsIncByType — and its proto experience goes to
// _combat_exps (returned; the caller adds it to the fight's). Who-hit-me, not the attacker: a critter
// shot by its own teammate after the dude hit it stays the dude's kill when the INT roll keeps the
// dude as who-hit-me (_critter_set_who_hit_me), and the dude's own teammate killed by him is not his
// unless it was (AG41).
export function creditKill(obj: Critter): number {
    const player = world.player
    if (!player || obj.isPlayer) {
        return 0
    }
    const who = obj.whoHitMe
    if (!who || !(who.isPlayer || who.teamNum === player.teamNum)) {
        return 0
    }
    if (obj._script?._didOverride) {
        return 0
    }
    const kt = obj.killType ?? 0
    killCounts.set(kt, (killCounts.get(kt) ?? 0) + 1)
    return obj.pro?.extra?.XPValue ?? 0
}

// CE combat.cc _apply_damage → _set_new_results + _damage_object, and actions.cc
// _show_damage_to_object for the reaction. `killOptions.flags` are the hit's DAM_*
// results; `knockback` / `knockbackRotation` the knockback distance and direction.
export function critterDamage(
    obj: Critter,
    damage: number,
    source: Critter,
    useScript: boolean = true,
    useAnim: boolean = true,
    damageType?: string,
    callback?: () => void,
    killOptions: KillOptions = {},
) {
    const flags = killOptions.flags ?? 0
    // _show_damage_to_object looks at the critter before this hit's results apply.
    const wasProne = critterIsProne(obj)
    setNewResults(obj, flags)
    if ((flags & DAM_DEAD) !== 0) {
        obj.critDeath = true
    }

    // CE combat.cc _damage_object: an invulnerable critter (CRITTER_INVULNERABLE) takes nothing
    const invulnerable = (((obj.pro?.extra?.flags ?? 0) >>> 0) & 0x400) !== 0
    if (damage > 0 && !invulnerable) {
        obj.stats.modifyBase('HP', -damage)
        // CE combat.cc _damage_object: combat.damageLastTurn += damage
        obj.damageLastTurn = (obj.damageLastTurn ?? 0) + damage
        // CE _damage_object: damage_p_proc only for damage that landed, not with a4 set, and
        // not when the victim and the attacker are both in the party (the dude included)
        const inParty = (c: Critter | undefined) => !!c && (c.isPlayer || !!world.gParty?.isPartyMember(c))
        // CE _apply_damage: scriptSetObjects(defender->sid, attacker, attack->weapon) first — the
        // proc's target_obj is the weapon (null unarmed, for explosions and critter_dmg), not the
        // victim. The New Reno prizefighter (ncPrzFtr) checks it for the ring's own gloves and
        // disqualified every punch while it got itself (CA186).
        if (useScript && obj._script && !killOptions.noDamageProc && !(inParty(obj) && inParty(source))) {
            Scripting.damage(obj, killOptions.weapon ?? 0, killOptions.procSource ?? source ?? 0, damage)
        }
    }
    // A critical with DAM_DEAD kills whatever the HP (CE combat.cc _apply_damage).
    if (obj.getStat('HP') <= 0 || obj.critDeath) {
        // (the callback after the death: CE anim_set_end → combat_anim_finished, the turn goes on)
        return critterKill(obj, source, useScript, { animate: useAnim, damage, ...killOptions }, damageType, callback)
    }
    if (!useAnim || wasProne) {
        return
    }
    showDamageReaction(obj, flags, source, killOptions, callback)
}

// CE actions.cc _show_damage_to_object for a critter that lives through the hit (not lying before
// it): knocked out / down, on fire, knocked back, or the hit animation. Combat.attack calls it for
// the attacker's own damage after its attack animation.
export function showDamageReaction(
    obj: Critter,
    flags: number,
    source: Critter | undefined,
    killOptions: KillOptions = {},
    callback?: () => void,
): void {
    const knockback = ((obj.pro?.extra?.flags ?? 0) & CRITTER_NO_KNOCKBACK) !== 0 ? 0 : (killOptions.knockback ?? 0)
    const rotation = killOptions.knockbackRotation ?? 0
    const hitFromFront = killOptions.hitFromFront ?? isHitFromFrontOf(obj, source)
    const done = () => {
        if (callback) {
            callback()
        }
    }

    if ((flags & (DAM_KNOCKED_OUT | DAM_KNOCKED_DOWN)) !== 0) {
        // Knocked out / down: the fall (hit from the front → on the back), its sound,
        // the knockback slide; the critter stays down.
        let fall = hitFromFront ? ANIM_FALL_BACK : ANIM_FALL_FRONT
        playCharAnimSfx(obj, fall, CHARACTER_SOUND_EFFECT.unused)
        if (knockback !== 0) {
            fall = actionKnockdown(obj, fall, knockback, rotation, done)
        } else {
            fall = pickFall(obj, fall)
            obj.staticAnimation(animName(fall), done, true)
        }
        obj.knockdownAnim = fall === ANIM_FALL_BACK ? 'knockdownFront' : 'knockdownBack'
        return
    }
    if ((flags & DAM_ON_FIRE) !== 0 && critterHasAnim(obj, ANIM_FIRE_DANCE)) {
        // Set on fire but alive: the fire dance, then standing again.
        obj.staticAnimation(
            animName(ANIM_FIRE_DANCE),
            () => {
                obj.clearAnim()
                done()
            },
            true,
        )
        return
    }
    if (knockback !== 0) {
        // Knocked back without falling over: slide with the fall, then get up.
        const fall = actionKnockdown(obj, hitFromFront ? ANIM_FALL_BACK : ANIM_FALL_FRONT, knockback, rotation, () => {
            const getUp = fall === ANIM_FALL_BACK ? 'getUpFront' : 'getUpBack'
            if (obj.hasAnimation(getUp)) {
                obj.staticAnimation(getUp, () => {
                    obj.clearAnim()
                    done()
                })
            } else {
                obj.clearAnim()
                done()
            }
        })
        return
    }
    if (obj.inAnim()) {
        return done()
    }
    // CE actions.cc:431 — a hit plays ANIM_HIT_FROM_FRONT/BACK (front when there is no
    // back art), never a dodge.
    const hitAnim = hitFromFront || !obj.hasAnimation('hitBack') ? 'hitFront' : 'hitBack'
    if (obj.hasAnimation(hitAnim)) {
        playCharAnimSfx(obj, hitAnim === 'hitFront' ? ANIM.hitFromFront : ANIM.hitFromBack)
        obj.staticAnimation(hitAnim, () => {
            obj.clearAnim()
            done()
        })
    } else {
        done()
    }
}
