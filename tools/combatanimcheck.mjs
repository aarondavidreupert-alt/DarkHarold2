// npm run combatanimcheck — combat animations against fallout2-ce. Seeded cases (dh2check.combatAnimTry,
// src/combatanimcheck.ts): a critter attacks another one (unarmed, melee weapons that thrust or swing,
// pistols without and with a visible projectile) with the outcome forced — a hit with the defender's
// results (none, knocked down / out, on fire, dead), damage and knockback, or a miss, critical or not —
// at every violence level, hit from the front or behind, with a critter ahead of or behind the defender
// or none. Checked against actions.cc:
//   - _action_melee: the attack art; a hit or a critical miss (attackerFlags & 0x300) plays the attack
//     sound (punch / kick: sfxBuildCharName UNUSED, else the weapon's ATTACK) and the HIT sound
//     (punch / kick: CONTACT); a critical miss then shows the attacker's own damage (_show_damage →
//     _show_damage_to_object(attacker): ANIM_HIT_FROM_FRONT, in a ranged attack before ANIM_UNPOINT);
//     a miss makes the
//     defender dodge (ANIM_DODGE_ANIM with its sound) timed so that the two action frames meet: the
//     later one is delayed (attacker's frame when the dodge starts: delay − dodgeDelay, or the dodge's
//     frame when the attack starts: dodgeDelay − delay);
//   - _action_ranged: ANIM_POINT, the attack sound (the weapon's ATTACK with a weapon code), the attack,
//     ANIM_UNPOINT; unless a critical miss: a projectile (projectile proto with an fid) flies and its
//     HIT sound plays (on a miss too: it lands on attack->tile); without one, a miss makes the defender
//     dodge at the action frame (no sound), and nothing sounds on a hit;
//   - _show_damage_to_object for a hit: dead — _pick_death (deathcheck.mjs cePickDeath, the normal and
//     the maximum blood tables), with knockback and a fall the knockdown slide (actionKnockdown: KNOCKDOWN
//     sound, a fall front without art falls back, up to the hex before the first blocker less one),
//     else the DIE sound, _pick_fall (a blocker 1–2 hexes ahead / behind turns the fall) and the
//     animation, then for a fall _action_blood (FALL_BACK_BLOOD / FALL_FRONT_BLOOD when the violence
//     level is above none and the art exists); a fire dance (with its art and sound) then burned to
//     nothing; _show_death: flat and not blocking unless CRITTER_FLAT, the items dropped after
//     electrified / exploded to nothing unless CRITTER_SPECIAL_DEATH / CRITTER_NO_DROP. Knocked down or
//     out: the fall of the side hit (its sound UNUSED, then the knockdown or _pick_fall). On fire: the
//     fire dance. Knockback alone: the knockdown, then back to standing / prone to standing. Else
//     ANIM_HIT_FROM_FRONT, or ANIM_HIT_FROM_BACK hit from behind when that art exists, with its sound.
// Art: art/critters/<name><code>.png stands for artExists (art.cc _art_get_code, artAliasFid's aliases);
// action frames from art/imageMap.json (checked against the FRMs by npm run animcheck). Cases CE would
// drop whole (animationRegisterAnimate of an art that does not exist cancels the registration: a dodge,
// a point / unpoint, a standing-up or burned art missing) are not generated.
//
//   node tools/combatanimcheck.mjs [--cases N] [--seed S] [--verbose] [--json] [--port 8184]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'
import { parseLst } from './logcheck.mjs'
import { A, cePickDeath } from './deathcheck.mjs'
import { ceOffsetTrack } from './animcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

// animation.h
export const ANIM = {
    DODGE: 13,
    HIT_FRONT: 14,
    HIT_BACK: 15,
    PUNCH: 16,
    KICK: 17,
    THROW: 18,
    FALL_BACK: 20,
    FALL_FRONT: 21,
    BURNED: 29,
    FIRE_DANCE: 33,
    FALL_BACK_BLOOD: 34,
    FALL_FRONT_BLOOD: 35,
    PRONE_TO_STANDING: 36,
    BACK_TO_STANDING: 37,
    POINT: 43,
    UNPOINT: 44,
    FIRE_SINGLE: 45,
}
// item.cc _attack_anim
const ATTACK_ANIM = [0, 16, 17, 42, 41, 18, 45, 46, 47]
// obj_types.h
const CRITTER_FLAT = 0x800
const CRITTER_NO_DROP = 0x40
const CRITTER_SPECIAL_DEATH = 0x1000
const CRITTER_NO_KNOCKBACK = 0x4000
// combat_defs.h
export const DAM = { KNOCKED_OUT: 0x01, KNOCKED_DOWN: 0x02, DEAD: 0x80, ON_FIRE: 0x400 }
// game_sound.h CHARACTER_SOUND_EFFECT_*
const UNUSED = 0
const KNOCKDOWN = 1
const DIE = 4
const CONTACT = 5
// art.cc artAliasFid
const ALIASED = [27, 29, 30, 55, 57, 58, 33, 64]

/** art.cc _art_get_code: the two letters of a critter animation's file, or null. */
export function ceArtCode(anim, weaponType) {
    const chr = (base, off) => String.fromCharCode(base.charCodeAt(0) + off)
    if (anim >= 38 && anim <= 47) {
        return weaponType === 0 ? null : chr('d', weaponType - 1) + chr('c', anim - 38)
    }
    if (anim === 36) {
        return 'ch'
    }
    if (anim === 37) {
        return 'cj'
    }
    if (anim === 64) {
        return 'na'
    }
    if (anim >= 48) {
        return 'r' + chr('a', anim - 48)
    }
    if (anim >= 20) {
        return 'b' + chr('a', anim - 20)
    }
    if (anim === 18) {
        return weaponType === 1 ? 'dm' : weaponType === 4 ? 'gm' : 'as'
    }
    if (anim === 13) {
        return weaponType <= 0 ? 'an' : chr('d', weaponType - 1) + 'e'
    }
    const second = chr('a', anim)
    return (anim <= 1 && weaponType > 0 ? chr('d', weaponType - 1) : 'a') + second
}

/** A critter art line's view: `has(anim)` artExists, `code(anim)` the file code, `name` its art. */
export function critterArt(lst, files, index, weaponType) {
    const nameOf = (anim) => lst.names[ALIASED.includes(anim) ? lst.alias[index] & 0xfff : index]
    return {
        name: lst.names[index],
        code: (anim) => ceArtCode(anim, weaponType),
        has: (anim) => {
            const c = ceArtCode(anim, weaponType)
            return c !== null && files.has(nameOf(anim) + c)
        },
        file: (anim) => nameOf(anim) + ceArtCode(anim, weaponType),
    }
}

/** game_sound.cc sfxBuildCharName (upper case), the art's own name (not the alias's). */
export function charSound(art, anim, extra) {
    const c = art.code(anim)
    if (c === null) {
        return null
    }
    let first = c[0]
    if (anim === ANIM.FALL_FRONT || anim === ANIM.FALL_BACK) {
        if (extra === 3) {
            first = 'Y' // PASS_OUT
        } else if (extra === DIE) {
            first = 'Z'
        }
    } else if ((anim === ANIM.PUNCH || anim === ANIM.KICK) && extra === CONTACT) {
        first = 'Z'
    }
    return (art.name + first + c[1]).toUpperCase()
}

/** A weapon sound's kind: 'W' and sfxBuildWeaponName's effect letter (A attack, H hit, F flying). */
export function soundKind(name) {
    return name.startsWith('W') && name.length > 2 ? name.slice(0, 2) : name
}

/**
 * The CE sequence of a case. `c` the case; `f` the facts: `atk` the attacker's art view (its weapon
 * code), `def` the defender's (unarmed), `weapon` the weapon proto or null, `attackAnim` the attack
 * animation, `projectile` whether the weapon has a visible projectile, `defFlags` the defender's proto
 * flags, `ahead` / `behind` the blocked hexes beside the defender, `kbBlocked` the first blocked hex in
 * the knockback direction (0 none), `actionFrame(art, anim, rotation)` an art's action frame,
 * `attackerRotation` / `defenderRotation` their facings.
 */
export function ceCombatAnim(c, f) {
    const atk = []
    const def = []
    const sounds = []
    const out = { attacker: atk, defender: def, sounds, dodge: null, dead: false, slid: 0, dropped: 0 }
    const anim = f.attackAnim
    const unarmed = anim === ANIM.PUNCH || anim === ANIM.KICK
    const melee = anim < ANIM.FIRE_SINGLE && anim !== ANIM.THROW
    const hitFromFront = c.facing === 'toward'
    const delay = f.actionFrame(f.atk, anim, f.attackerRotation)
    const defArt = f.def
    const push = (s) => {
        if (s !== null) {
            sounds.push(s)
        }
    }
    // actionKnockdown: the fall used, its sound, the slide
    const knockdown = (fall, distance) => {
        if (fall === ANIM.FALL_FRONT && !defArt.has(ANIM.FALL_FRONT)) {
            fall = ANIM.FALL_BACK
        }
        const max = Math.min(distance, 20)
        let d = f.kbBlocked > 0 && f.kbBlocked <= max ? f.kbBlocked - 1 : max + 1
        push(charSound(defArt, fall, KNOCKDOWN))
        d--
        out.slid = d > 0 ? d : 0
        def.push(defArt.code(fall))
        return fall
    }
    const pickFall = (fall) => {
        if (fall === ANIM.FALL_FRONT && (f.ahead[0] || f.ahead[1])) {
            fall = ANIM.FALL_BACK
        } else if (fall === ANIM.FALL_BACK && (f.behind[0] || f.behind[1])) {
            fall = ANIM.FALL_FRONT
        }
        if (fall === ANIM.FALL_FRONT && !defArt.has(ANIM.FALL_FRONT)) {
            fall = ANIM.FALL_BACK
        }
        return fall
    }
    const blood = (fall) => {
        if (c.violence === 0 || (fall !== ANIM.FALL_BACK && fall !== ANIM.FALL_FRONT)) {
            return fall
        }
        const b = fall === ANIM.FALL_BACK ? ANIM.FALL_BACK_BLOOD : ANIM.FALL_FRONT_BLOOD
        if (!defArt.has(b)) {
            return fall
        }
        def.push(defArt.code(b))
        return b
    }
    // the attacker's half
    let attackSound
    if (melee) {
        attackSound = unarmed ? charSound(f.atk, anim, UNUSED) : 'WA'
    } else {
        atk.push(f.atk.code(ANIM.POINT))
        attackSound = f.weaponCode !== 0 ? 'WA' : charSound(f.atk, anim, UNUSED)
    }
    push(attackSound)
    atk.push(f.atk.code(anim))
    // _show_damage for a miss with DAM_CRITICAL: _show_damage_to_object(attacker, attackerFlags, …,
    // hitFromFront 1, no knockback, delay −1) — here no other result: ANIM_HIT_FROM_FRONT after the attack
    const selfHit = () => {
        if (!c.hit && c.critical) {
            push(charSound(f.atk, ANIM.HIT_FRONT, UNUSED))
            atk.push(f.atk.code(ANIM.HIT_FRONT))
        }
    }
    if (melee) {
        // attackerFlags & 0x300: a hit, or a critical miss
        if (c.hit || c.critical) {
            push(unarmed ? charSound(f.atk, anim, CONTACT) : 'WH')
            selfHit()
        } else {
            // the defender is never down before the attack here (results & 3 == 0)
            const dodgeDelay = f.actionFrame(defArt, ANIM.DODGE, f.defenderRotation)
            push(charSound(defArt, ANIM.DODGE, UNUSED))
            def.push(defArt.code(ANIM.DODGE))
            out.dodge =
                dodgeDelay <= delay
                    ? { attackerFrame: delay - dodgeDelay, dodgeFrame: null }
                    : { attackerFrame: -1, dodgeFrame: dodgeDelay - delay }
        }
    } else {
        if (c.hit || !c.critical) {
            if (f.projectile) {
                push('WF')
                push('WH')
            } else if (!c.hit) {
                def.push(defArt.code(ANIM.DODGE))
                out.dodge = { attackerFrame: delay, dodgeFrame: null }
            }
        }
        selfHit()
        atk.push(f.atk.code(ANIM.UNPOINT))
    }
    if (!c.hit) {
        return out
    }
    // _show_damage_to_object
    const kb = (f.defFlags & CRITTER_NO_KNOCKBACK) !== 0 ? 0 : c.knockback
    const flags = c.defenderFlags
    if ((flags & DAM.DEAD) !== 0) {
        out.dead = true
        let death = cePickDeath(
            {
                attacker: 'critter',
                weapon: c.weapon,
                damage: c.damage,
                damageType: f.weapon?.extra?.dmgType ?? 0,
                attackerAnim: anim,
                violence: c.violence,
                hitFromFront,
            },
            { has: defArt.has, flags: f.defFlags },
            f.weapon?.extra?.perk,
        )
        if (death !== ANIM.FIRE_DANCE) {
            if (kb !== 0 && (death === ANIM.FALL_FRONT || death === ANIM.FALL_BACK)) {
                death = blood(knockdown(death, kb))
            } else {
                push(charSound(defArt, death, DIE))
                death = pickFall(death)
                def.push(defArt.code(death))
                death = blood(death)
            }
        } else {
            if (defArt.has(ANIM.FIRE_DANCE)) {
                push(charSound(defArt, ANIM.FIRE_DANCE, UNUSED))
                def.push(defArt.code(ANIM.FIRE_DANCE))
                out.slid = null // (a random run)
            }
            death = ANIM.BURNED
            push(charSound(defArt, death, UNUSED))
            def.push(defArt.code(death))
        }
        // _show_death
        out.flat = (f.defFlags & CRITTER_FLAT) === 0
        out.dropped =
            (death === A.ELECTRIFIED_TO_NOTHING || death === A.EXPLODED_TO_NOTHING) &&
            (f.defFlags & (CRITTER_SPECIAL_DEATH | CRITTER_NO_DROP)) === 0
                ? 1
                : 0
        return out
    }
    if ((flags & (DAM.KNOCKED_OUT | DAM.KNOCKED_DOWN)) !== 0) {
        let fall = hitFromFront ? ANIM.FALL_BACK : ANIM.FALL_FRONT
        push(charSound(defArt, fall, UNUSED))
        if (kb !== 0) {
            knockdown(fall, kb)
        } else {
            fall = pickFall(fall)
            def.push(defArt.code(fall))
        }
    } else if ((flags & DAM.ON_FIRE) !== 0 && defArt.has(ANIM.FIRE_DANCE)) {
        def.push(defArt.code(ANIM.FIRE_DANCE))
    } else if (kb !== 0) {
        const fall = knockdown(hitFromFront ? ANIM.FALL_BACK : ANIM.FALL_FRONT, kb)
        def.push(defArt.code(fall === ANIM.FALL_BACK ? ANIM.BACK_TO_STANDING : ANIM.PRONE_TO_STANDING))
    } else {
        const hit = hitFromFront || !defArt.has(ANIM.HIT_BACK) ? ANIM.HIT_FRONT : ANIM.HIT_BACK
        push(charSound(defArt, hit, UNUSED))
        def.push(defArt.code(hit))
    }
    return out
}

/** Seeded cases; `attackersFor(weapon)` the critter pids with that weapon's art, `defenders` pids.
 *  `pairs` ([weapon, attacker pid] …): one case for each, in place of n random picks (--all). */
export function makeCases(weapons, attackersFor, defenders, n, seed, pairs = null) {
    const r = dice(seed)
    const cases = []
    const usable = weapons.filter((w) => attackersFor(w).length > 0)
    for (let i = 0; pairs ? i < pairs.length : cases.length < n; i++) {
        const weapon = pairs ? pairs[i][0] : r.pick(usable)
        const ranged = weapon.ranged
        const hit = r.chance(0.75)
        const outcome = r.pick(['plain', 'plain', 'down', 'out', 'fire', 'dead', 'dead', 'dead'])
        const flags =
            outcome === 'down'
                ? DAM.KNOCKED_DOWN
                : outcome === 'out'
                  ? DAM.KNOCKED_OUT | DAM.KNOCKED_DOWN
                  : outcome === 'fire'
                    ? DAM.ON_FIRE
                    : outcome === 'dead'
                      ? DAM.DEAD
                      : 0
        cases.push({
            attacker: pairs ? pairs[i][1] : r.pick(attackersFor(weapon)),
            weapon: weapon.pid,
            defender: r.pick(defenders),
            distance: ranged ? r.int(2, 5) : 1,
            facing: r.chance(0.5) ? 'toward' : 'away',
            hit,
            critical: r.chance(0.3),
            defenderFlags: hit ? flags : 0,
            damage: r.pick([1, 5, 10, 15, 20, 30, 45, 60]),
            knockback: r.chance(0.35) ? r.int(1, 6) : 0,
            violence: r.int(0, 3),
            block: r.pick(['none', 'none', 'ahead', 'behind']),
            start: r.int(0, 39999),
        })
    }
    return cases
}

/** The findings of one result. */
export function compare(c, r, ctx) {
    if (r.error) {
        return [{ key: 'error', text: r.error.split('\n')[0] }]
    }
    const { lst, files, pro, imageMap, weapons } = ctx
    const aProto = pro.critters[c.attacker & 0xffffff]
    const dProto = pro.critters[c.defender & 0xffffff]
    const w = weapons.find((x) => x.pid === c.weapon) ?? null
    const weaponCode = w?.proto?.extra?.animCode ?? 0
    const atk = critterArt(lst, files, aProto.frmPID & 0xfff, weaponCode)
    const def = critterArt(lst, files, dProto.frmPID & 0xfff, 0)
    const out = []
    const label = `${atk.name}${w?.proto ? ' ' + w.name : ''} → ${def.name} (${c.hit ? 'hit' : c.critical ? 'critical miss' : 'miss'}${c.hit ? ` flags 0x${c.defenderFlags.toString(16)} damage ${c.damage} kb ${c.knockback}` : ''}, ${c.facing}, violence ${c.violence}, block ${c.block})`
    if (r.attackerArt !== atk.name || r.defenderArt !== def.name || r.weaponCode !== weaponCode) {
        out.push({
            key: 'art after the attack',
            text: `${label}: DH2 ${r.attackerArt}/${r.weaponCode} → ${r.defenderArt}`,
        })
        return out
    }
    let attackAnim = w?.proto ? ATTACK_ANIM[(w.proto.extra.attackMode ?? 0) & 0xf] : ANIM.PUNCH
    if (!w?.proto && r.attackSuffix === 'ar') {
        attackAnim = ANIM.KICK // (an NPC kicks 1 time in 4, combat.cc _combat_attack)
    }
    // (one per rotation: an art of six direction files, each its own FRM header)
    const actionFrame = (art, anim, rotation) => {
        const e = imageMap[`art/critters/${art.file(anim)}`]
        const af = e?.actionFrame
        return Array.isArray(af) ? (af[rotation] ?? af[0] ?? 0) : (af ?? 0)
    }
    const exp = ceCombatAnim(c, {
        atk,
        def,
        weapon: w?.proto ?? null,
        weaponCode,
        attackAnim,
        projectile: !!w?.projectile,
        defFlags: (dProto.extra?.flags ?? 0) >>> 0,
        ahead: r.facts.ahead,
        behind: r.facts.behind,
        kbBlocked: r.facts.kbBlocked,
        actionFrame,
        attackerRotation: r.facts.attackerOrientation,
        defenderRotation: r.facts.defenderOrientation,
    })
    if (!!r.projectile !== !!w?.projectile) {
        out.push({ key: 'fact: projectile', text: `${label}: DH2 ${r.projectile}` })
    }
    // obj->x / y along both critters' animations (animation.cc _object_animate; animcheck's model)
    for (const [who, snaps] of [
        ['attacker', r.attackerOffsets],
        ['defender', r.defenderOffsets],
    ]) {
        const off = ceOffsetTrack(snaps ?? [], imageMap)
        if (off) {
            out.push({ key: `${who} offset`, text: `${label}: ${off}` })
        }
    }
    const seq = (x) => x.join(' ')
    if (seq(r.attacker) !== seq(exp.attacker)) {
        out.push({ key: 'attacker anims', text: `${label}: DH2 [${seq(r.attacker)}], CE [${seq(exp.attacker)}]` })
    }
    if (seq(r.defender) !== seq(exp.defender)) {
        out.push({ key: 'defender anims', text: `${label}: DH2 [${seq(r.defender)}], CE [${seq(exp.defender)}]` })
    }
    // (the attack's sounds: the weapon's and the two critters' — not the map's ambient ones)
    const own = (n) => n.startsWith('W') || n.startsWith(atk.name.toUpperCase()) || n.startsWith(def.name.toUpperCase())
    const sorted = (x) => x.filter(own).map(soundKind).sort().join(' ')
    if (sorted(r.sounds) !== sorted(exp.sounds)) {
        out.push({ key: 'sounds', text: `${label}: DH2 [${sorted(r.sounds)}], CE [${sorted(exp.sounds)}]` })
    }
    if (exp.dodge && r.defender.includes(def.code(ANIM.DODGE))) {
        const d = r.dodge
        if (d.attackerFrame !== exp.dodge.attackerFrame || d.dodgeFrame !== exp.dodge.dodgeFrame) {
            out.push({
                key: 'dodge timing',
                text: `${label}: attacker frame / dodge frame DH2 ${d.attackerFrame} / ${d.dodgeFrame}, CE ${exp.dodge.attackerFrame} / ${exp.dodge.dodgeFrame}`,
            })
        }
    }
    if (r.dead !== exp.dead) {
        out.push({ key: 'dead', text: `${label}: DH2 ${r.dead}` })
    }
    if (exp.dead) {
        if (r.flat !== exp.flat || r.noBlock !== exp.flat) {
            out.push({ key: 'death: flat / no block', text: `${label}: DH2 flat ${r.flat} no-block ${r.noBlock}` })
        }
        if (r.dropped !== exp.dropped) {
            out.push({ key: 'death: items dropped', text: `${label}: DH2 ${r.dropped}, CE ${exp.dropped}` })
        }
    }
    if (exp.slid !== null && r.slid !== exp.slid) {
        out.push({ key: 'knockback slide', text: `${label}: DH2 ${r.slid} hexes, CE ${exp.slid}` })
    }
    return out
}

async function main() {
    const args = process.argv.slice(2)
    const opt = (name, def) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : def
    }
    const n = Number(opt('--cases', 300))
    const seed = Number(opt('--seed', 1))
    const port = Number(opt('--port', process.env.COMBATANIMCHECK_PORT || 8184))
    const root = path.join(here, '..')
    const data = dataDir(root, undefined)
    const lst = parseLst(fs.readFileSync(path.join(data, 'data', 'art', 'critters', 'critters.lst'), 'latin1'))
    const files = new Set(
        fs
            .readdirSync(path.join(data, 'art', 'critters'))
            .filter((f) => f.endsWith('.png'))
            .map((f) => f.slice(0, -4).toLowerCase()),
    )
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    const imageMap = JSON.parse(fs.readFileSync(path.join(data, 'art', 'imageMap.json'), 'utf8'))
    const items = Object.values(pro.items).filter((p) => p)
    const byPid = Object.fromEntries(items.map((p) => [p.pid, p]))
    // a projectile proto with an fid (combat.cc weaponGetProjectilePid, actions.cc _action_ranged)
    const hasProjectile = (p) => {
        const pid = p.extra?.projPID
        if (pid === undefined || pid < 0) {
            return false
        }
        const m = Object.values(pro.misc).find((x) => x && x.pid === (pid & 0xffffff))
        return !!m && m.frmPID !== -1
    }
    // weapons by attack: thrust, swing, single shot without and with a projectile (not explosive)
    const isWeapon = (p) => p.extra?.minST !== undefined && p.extra.animCode > 0
    const mode = (p) => ATTACK_ANIM[(p.extra.attackMode ?? 0) & 0xf]
    // (--all: one weapon for each weapon type, attack and projectile — every attacker art line with each)
    const all = args.includes('--all')
    const pickW = (test) => {
        const found = items.filter((p) => isWeapon(p) && test(p))
        if (!all) {
            return found.slice(0, 3)
        }
        const kinds = new Map()
        for (const p of found) {
            const k = `${p.extra.animCode} ${mode(p)} ${hasProjectile(p)}`
            if (!kinds.has(k)) {
                kinds.set(k, p)
            }
        }
        return [...kinds.values()]
    }
    const weapons = [
        { pid: -1, name: 'unarmed', proto: null, ranged: false, projectile: false },
        ...pickW((p) => mode(p) === 41),
        ...pickW((p) => mode(p) === 42),
        ...pickW((p) => mode(p) === ANIM.FIRE_SINGLE && !hasProjectile(p)),
        ...pickW((p) => mode(p) === ANIM.FIRE_SINGLE && hasProjectile(p) && p.extra.dmgType !== 6),
    ].map((p) =>
        p.pid === -1
            ? p
            : { pid: p.pid, name: `pid ${p.pid}`, proto: p, ranged: mode(p) >= 45, projectile: hasProjectile(p) },
    )
    const critters = Object.values(pro.critters).filter((p) => p?.extra?.baseStats && lst.names[p.frmPID & 0xfff])
    const artOf = (p, wt) => critterArt(lst, files, p.frmPID & 0xfff, wt)
    // the arts CE would need (a missing one cancels the whole registration)
    const attackersFor = (w) => {
        if (w._attackers) {
            return w._attackers
        }
        const wt = w.proto?.extra?.animCode ?? 0
        const need = w.proto ? [mode(w.proto), ANIM.HIT_FRONT] : [ANIM.PUNCH, ANIM.HIT_FRONT]
        if (w.ranged) {
            need.push(ANIM.POINT, ANIM.UNPOINT)
        }
        w._attackers = critters
            .filter((p) => need.every((a) => artOf(p, wt).has(a)) && (!w.proto || artOf(p, wt).has(0)))
            .map((p) => (0x1000000 | p.pid) >>> 0)
        return w._attackers
    }
    const defenders = critters
        .filter((p) => {
            const a = artOf(p, 0)
            return [
                ANIM.DODGE,
                ANIM.HIT_FRONT,
                ANIM.FALL_BACK,
                ANIM.BURNED,
                ANIM.BACK_TO_STANDING,
                ANIM.PRONE_TO_STANDING,
            ].every((x) => a.has(x))
        })
        .map((p) => (0x1000000 | p.pid) >>> 0)
    let pairs = null
    if (all) {
        const indexOf = (pid) => pro.critters[pid & 0xffffff]?.frmPID & 0xfff
        pairs = []
        for (const w of weapons) {
            const lines = new Set()
            for (const a of attackersFor(w)) {
                if (!lines.has(indexOf(a))) {
                    lines.add(indexOf(a))
                    pairs.push([w, a])
                }
            }
        }
    }
    const cases = makeCases(weapons, attackersFor, defenders, n, seed, pairs)
    const t0 = Date.now()
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const server = await startServer(root, data, port)
    let session = null
    const results = []
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        for (let i = 0; i < cases.length; i += 50) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.combatAnimTry(cs), cases.slice(i, i + 50)),
                600000,
                'combatAnimTry',
            )
            for (const x of r) {
                results.push({ ...x, case: x.case + i })
            }
        }
    } finally {
        if (session) {
            await close(session.browser)
        }
        server.kill()
    }
    const groups = new Map()
    let count = 0
    for (const r of results) {
        for (const f of compare(cases[r.case], r, { lst, files, pro, imageMap, weapons, byPid })) {
            count++
            if (!groups.has(f.key)) {
                groups.set(f.key, [])
            }
            groups.get(f.key).push(f)
        }
    }
    const keys = [...groups.keys()].sort()
    if (args.includes('--json')) {
        console.log(
            JSON.stringify(
                keys.map((k) => groups.get(k)),
                null,
                1,
            ),
        )
    } else {
        for (const k of keys) {
            const g = groups.get(k)
            console.log(`${k}: ${g.length}× — ${g[0].text}`)
            if (args.includes('--verbose')) {
                for (const f of g.slice(1, 8)) {
                    console.log(`    ${f.text}`)
                }
            }
        }
    }
    if (session?.errors?.length) {
        console.log(`page errors: ${session.errors.slice(0, 5).join(' | ')}`)
    }
    const deaths = cases.filter((c) => c.hit && (c.defenderFlags & DAM.DEAD) !== 0).length
    console.log(
        `combatanimcheck: ${results.filter((r) => !r.error).length}/${cases.length} attacks (${deaths} deaths, ${cases.filter((c) => !c.hit).length} misses; seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
    )
    if (keys.length) {
        process.exitCode = 1
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => {
        console.error(e)
        process.exit(2)
    })
}
