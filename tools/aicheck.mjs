// Combat AI checker (npm run aicheck): random NPCs — a critter from proto/pro.json with an AI
// packet's best_weapon, area_attack_mode, secondary_freq, called_freq and min_to_hit, INT, STR,
// action points, crippled arms, an inventory of weapons (loaded or empty) and ammo, maybe one
// weapon in the right hand, and a defender some hexes away — set up in the browser
// (dh2check.aiTry, src/aicheck.ts). DH2's choices are compared with CE combat_ai.cc:
//   _ai_search_inven_weap / _ai_best_weapon / _ai_can_use_weapon / aiHaveAmmo: the weapon chosen
//   from the inventory (and aiHaveAmmo's unwielding of the right hand);
//   _ai_pick_hit_mode: primary or secondary attack for the weapon in hand;
//   _ai_called_shot: the hit location, with the hit chance of combat.cc attackDetermineToHit
//   (tools/ceCombat.mjs toHit) — called the way CE calls it, hit mode and location swapped.
// The page reports the skill / stat / armor-class / line-of-fire / art inputs; the defender
// stands alone (no critters caught by a blast) and the attacker has no team-mates near it.
//
// Usage: node tools/aicheck.mjs [--cases N] [--seed S] [--map M] [--data DIR] [--json] [--verbose]
// Needs the extracted game data (local only, like npm run smoke).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice, seeded } from './combatcheck.mjs'
import * as ce from './ceCombat.mjs'
import { randomBetween } from '../js/random.js'

const here = path.dirname(fileURLToPath(import.meta.url))

// combat_ai.cc _weapPrefOrderings[best_weapon + 1] (row 0: best_weapon -1, unset)
export const PREF_ORDER = {
    unset: ['ranged', 'throw', 'melee', 'unarmed'],
    no_pref: ['ranged', 'throw', 'melee', 'unarmed'],
    melee: ['melee'],
    melee_over_ranged: ['melee', 'ranged'],
    ranged_over_melee: ['ranged', 'melee'],
    ranged: ['ranged'],
    unarmed: ['unarmed'],
    unarmed_over_throw: ['unarmed', 'throw'],
    random: [],
}
const BEST_WEAPONS = [null, ...Object.keys(PREF_ORDER).filter((k) => k !== 'unset')]
const AREA_MODES = ['no_pref', 'always', 'sometimes', 'be_sure', 'be_careful', 'be_absolutely_sure']
const order = (c) => PREF_ORDER[c.bestWeapon ?? 'unset']

// animation.h; item.cc _attack_anim (attack mode → animation)
const ANIM_THROW_PUNCH = 16
const ANIM_KICK_LEG = 17
const ANIM_THROW_ANIM = 18
const ANIM_TAKE_OUT = 38
const ANIM_FIRE_SINGLE = 45
const ANIM_FIRE_BURST = 46
const ANIM_FIRE_CONTINUOUS = 47
const ATTACK_ANIM = [0, ANIM_THROW_PUNCH, ANIM_KICK_LEG, 42, 41, ANIM_THROW_ANIM, 45, 46, 47]
const DMG = { normal: 0, laser: 1, fire: 2, plasma: 3, electrical: 4, emp: 5, explosion: 6 }
const PROTO_ID_FLARE = 79
const PROTO_ID_SOLAR_SCORCHER = 390
const PROTO_ID_SHIV = 383
const PROTO_ID_0x1000098 = 0x1000098
// combat.h HIT_LOCATION_* 0..8 (8 = uncalled; DH2 names it torso)
const LOCATIONS = ['head', 'leftArm', 'rightArm', 'torso', 'rightLeg', 'leftLeg', 'eyes', 'groin', 'torso']

const modeIndex = (pro, secondary) => (secondary ? (pro.extra.attackMode >> 4) & 0xf : pro.extra.attackMode & 0xf)

/** art.cc _art_get_code: the two letters after the critter's base name. */
export function artCode(anim, weaponCode) {
    if (anim >= ANIM_TAKE_OUT && anim <= ANIM_FIRE_CONTINUOUS) {
        if (weaponCode === 0) return null
        return String.fromCharCode(100 + weaponCode - 1, 99 + anim - ANIM_TAKE_OUT)
    }
    if (anim === ANIM_THROW_ANIM) {
        if (weaponCode === 1) return 'dm'
        if (weaponCode === 4) return 'gm'
        return 'as'
    }
    const a4 = String.fromCharCode(97 + anim)
    if (anim <= 1 && weaponCode > 0) return String.fromCharCode(100 + weaponCode - 1) + a4 // up to ANIM_WALK
    return 'a' + a4
}

/** The CE model of one case: c the case, r the page's inputs, items pro.json's items. */
export class CeAi {
    constructor(c, r, items, critters) {
        this.c = c
        this.r = r
        this.items = items
        this.attacker = critters[c.attackerPid & 0xffffff]
        this.inv = c.inventory.map((e) => ({ pro: items[e.pid], ammo: e.ammo }))
        this.hand = c.hand // the right hand's inventory index (-1 none)
        this.unwielded = false
        // object.cc objectGetDistanceBetween: −1 per multihex object
        this.distance = Math.max(0, c.distance - (c.multihex ? 1 : 0))
    }

    /** item.cc itemGetType: a weapon proto, but the Shiv is ITEM_TYPE_MISC. */
    isWeapon(e) {
        return e?.pro?.extra?.subType === 3 && e.pro.pid !== PROTO_ID_SHIV
    }

    /** item.cc weaponGetRange (an NPC: Heave Ho! not counted); no weapon: the punch. */
    range(pro, secondary) {
        if (!pro) return (this.attacker.extra.flags ?? 0) & 0x2000 ? 2 : 1 // CRITTER_LONG_LIMBS
        let range = secondary ? pro.extra.maxRange2 : pro.extra.maxRange1
        if (ce.attackType(pro, secondary) === 'throw') range = Math.min(range, 3 * this.r.stats.STR)
        return range
    }

    /** item.cc weaponGetActionPointCost for an NPC (no Fast Shot, no perks). */
    apCost(pro, secondary, aiming) {
        let ap = !pro ? 3 : secondary ? pro.extra.APCost2 : pro.extra.APCost1 // unarmedGetActionPointCost(PUNCH)
        if (aiming) ap += 1
        return Math.max(1, ap)
    }

    /** combat_ai.cc _ai_can_use_weapon. */
    canUse(pro, secondary) {
        const cr = this.c.crippled
        if ((cr & 3) === 3) return false
        if (cr !== 0 && ((pro.extra.weaponFlags ?? 0) & 0x02) !== 0) return false // weaponIsTwoHanded
        const code = artCode(ATTACK_ANIM[modeIndex(pro, secondary)], pro.extra.animCode ?? 0)
        if (code === null || !this.r.art.includes(code)) return false
        if (this.skill(pro, secondary) < this.c.minToHit) return false
        return order(this.c).includes(ce.attackType(pro, false))
    }

    /** skill.cc skillGetValue (an invalid skill: −5) of item.cc weaponGetSkillForHitMode. */
    skill(pro, secondary) {
        const name = modeIndex(pro, secondary) === 0 ? null : ce.weaponSkill(pro, secondary)
        return name === null ? -5 : this.r.skills[name]
    }

    /** combat_ai.cc aiHaveAmmo (weapon: an inventory index). */
    haveAmmo(i) {
        const w = this.inv[i]
        if (w.pro.pid === PROTO_ID_SOLAR_SCORCHER) return this.r.ambient > 65536 * 0.95
        for (const e of this.inv) {
            if (e.pro.extra.subType !== 4) continue
            // item.cc weaponCanBeReloadedWith (the weapon is empty here)
            if (w.pro.extra.caliber === e.pro.extra.caliber) return true
            const hand = this.hand >= 0 ? this.inv[this.hand].pro : null
            if (!w.pro.extra.animCode || this.range(hand, false) < 3) {
                if (this.hand >= 0) this.unwielded = true
                this.hand = -1 // _inven_unwield(critter, HAND_RIGHT)
            }
        }
        return false
    }

    /** item.cc weaponGetDamageRadius. */
    radius(pro, secondary) {
        const type = ce.attackType(pro, secondary)
        const dmg = pro.extra.dmgType ?? 0
        if (type === 'ranged') {
            return ATTACK_ANIM[modeIndex(pro, secondary)] === ANIM_FIRE_SINGLE && dmg === DMG.explosion ? 3 : 0
        }
        if (type === 'throw') return dmg === DMG.explosion || dmg === DMG.plasma || dmg === DMG.emp ? 2 : 0
        return 0
    }

    /** combat.cc _combat_safety_invalidate_weapon_func (no safe-distance pointer, no team-mates
     *  near: only the attacker's own blast counts). */
    unsafe(pro, secondary) {
        let radius = this.radius(pro, secondary)
        if (radius === 0) return false
        const int = this.r.stats.INT
        if (int < 5) radius -= 5 - int
        return this.c.distance <= radius // tileDistanceBetween(defender, attacker)
    }

    /** combat_ai.cc _ai_best_weapon (w1, w2: inventory indexes or -1). */
    best(w1, w2) {
        if (this.c.bestWeapon === 'random') return randomBetween(1, 100) <= 50 ? w1 : w2
        const prefs = order(this.c)
        const score = (i) => {
            if (i < 0) {
                const type = this.range(null, false) >= this.distance ? 'unarmed' : null
                const k = prefs.indexOf(type)
                return { avg: 0, order: k === -1 ? 999 : k, cost: 0, hidden: false, pid: -1 }
            }
            const pro = this.inv[i].pro
            let avg = Math.trunc((pro.extra.minDmg + pro.extra.maxDmg) / 2)
            // a blast catches no one else here: × (0 + 1)
            if ((pro.extra.perk ?? -1) !== -1) avg *= 2
            const ignore = this.unsafe(pro, false)
            const k = ignore ? -1 : prefs.indexOf(ce.attackType(pro, false))
            const hidden = ((pro.extra.itemFlags ?? 0) & 0x08) !== 0 // ITEM_HIDDEN
            return { avg, order: k === -1 ? 999 : k, cost: pro.extra.cost ?? 0, hidden, pid: pro.pid }
        }
        const a = score(w1)
        if (w1 >= 0 && a.hidden) return w1
        const b = score(w2)
        if (w2 >= 0 && b.hidden) return w2
        if (a.order === b.order) {
            if (a.order === 999) return -1
            if (Math.abs(b.avg - a.avg) <= 5) return b.cost > a.cost ? w2 : w1
            return b.avg > a.avg ? w2 : w1
        }
        if (w1 >= 0 && a.pid === PROTO_ID_FLARE && w2 >= 0) return w2
        if (w2 >= 0 && b.pid === PROTO_ID_FLARE && w1 >= 0) return w1
        const bw = this.c.bestWeapon
        if ((bw === null || bw === 'unarmed_over_throw' || bw === 'random') && Math.abs(b.avg - a.avg) > 5) {
            return b.avg > a.avg ? w2 : w1
        }
        return a.order > b.order ? w2 : w1
    }

    /** combat_ai.cc _ai_search_inven_weap. */
    search(checkAP) {
        const body = this.attacker.extra.bodyType ?? 0
        if (body !== 0 && body !== 1 && this.c.attackerPid !== PROTO_ID_0x1000098) return -1
        const inHand = this.hand
        let best = -1
        this.inv.forEach((e, i) => {
            if (!this.isWeapon(e) || i === inHand) return
            if (checkAP && e.pro.extra.APCost1 > this.c.ap) return
            if (!this.canUse(e.pro, false)) return
            if (ce.attackType(e.pro, false) === 'ranged' && e.ammo === 0 && !this.haveAmmo(i)) return
            best = this.best(best, i)
        })
        return best
    }

    /** combat.cc attackDetermineToHit for an NPC (weapon: pro or null; a hit mode without an
     *  attack: weaponGetSkillForHitMode's _attack_skill[0] = -1, skillGetValue −5). */
    toHit(pro, secondary, region, unarmedMode = false) {
        return ce.toHit(this.hitArgs(unarmedMode ? null : pro, secondary, region))
    }

    hitArgs(w, secondary, region) {
        return {
            isPlayer: false,
            weapon: w,
            secondary,
            ammo: w && (w.extra.ammoPID ?? -1) !== -1 ? this.items[w.extra.ammoPID] : null,
            skills: { ...this.r.skills, null: -5 },
            PER: this.r.stats.PER,
            STR: this.r.stats.STR,
            blind: false,
            distance: this.distance,
            lof: this.r.lof,
            targetAC: this.r.defenderAC,
            targetMultihex: this.c.multihex,
            knocked: false,
            region,
            difficulty: this.c.difficulty,
            sameTeam: false,
        }
    }

    /** combat_ai.cc _ai_pick_hit_mode for the right hand's weapon ('primary' / 'secondary'). */
    pickHitMode() {
        if (this.c.hand < 0) return null
        const pro = this.inv[this.c.hand].pro
        const secType = ce.attackType(pro, true)
        const int = this.r.stats.INT
        if (secType === 'none' || !this.canUse(pro, true)) return 'primary'
        let use = false
        const freq = this.c.secondaryFreq
        const sure = (p) => this.toHit(pro, true, 'torso') >= p && !this.unsafe(pro, true)
        switch (this.c.areaAttackMode) {
            case 'always':
                use = true
                break
            case 'sometimes':
                use = randomBetween(1, freq) === 1
                break
            case 'be_sure':
                use = sure(85)
                break
            case 'be_careful':
                use = sure(50)
                break
            case 'be_absolutely_sure':
                use = sure(95)
                break
            default:
                if (int < 6 || this.distance < 10) use = randomBetween(1, freq) === 1
        }
        if (use && !order(this.c).includes(secType)) use = false
        if (use && this.distance > this.range(pro, true)) use = false
        if (use && this.c.ap < this.apCost(pro, true, false)) use = false
        if (use) {
            // statRoll(INT) <= ROLL_FAILURE
            if (secType !== 'throw' || this.search(false) !== -1 || !(randomBetween(1, 10) <= int)) {
                return 'secondary'
            }
        }
        return 'primary'
    }

    /** combat_ai.cc _ai_called_shot (hit mode: the right hand's, in the case's mode). */
    calledShot() {
        const pro = this.c.hand >= 0 ? this.inv[this.c.hand].pro : null
        const secondary = !!pro && this.c.calledSecondary && modeIndex(pro, true) !== 0
        const hitMode = !pro ? 4 : secondary ? 3 : 2 // HIT_MODE_PUNCH / RIGHT_WEAPON_SECONDARY / PRIMARY
        if (this.apCost(pro, secondary, true) > this.c.ap) return { region: 'torso' }
        // item.cc critterCanAim
        const anim = pro ? ATTACK_ANIM[modeIndex(pro, secondary)] : ANIM_THROW_PUNCH
        if (anim === ANIM_FIRE_BURST || anim === ANIM_FIRE_CONTINUOUS) return { region: 'torso' }
        const dmg = pro ? (pro.extra.dmgType ?? 0) : (this.attacker.extra.damageType ?? 0)
        if (dmg === DMG.explosion || dmg === DMG.fire || dmg === DMG.emp) return { region: 'torso' }
        if (dmg === DMG.plasma && anim === ANIM_THROW_ANIM) return { region: 'torso' }
        if (randomBetween(1, this.c.calledFreq) !== 1) return { region: 'torso' }
        const need = this.c.difficulty === 75 ? 7 : this.c.difficulty === 125 ? 3 : 5
        if (this.r.stats.INT < need) return { region: 'torso' }
        const loc = randomBetween(0, 8)
        // _determine_to_hit(attacker, defender, hitMode, hitLocation) against its (…, hitLocation,
        // hitMode) parameters: the location drawn is the hit mode, the hit mode the location
        const region = LOCATIONS[hitMode]
        let chance
        if (loc === 4 || loc === 5 || loc === 8) chance = this.toHit(null, false, region, true)
        else if (loc === 0 || loc === 1 || loc === 6)
            chance = this.toHit(null, false, region) // left hand: empty
        else chance = this.toHit(pro, pro ? loc !== 2 : false, region)
        return { region: chance < this.c.minToHit ? 'torso' : LOCATIONS[loc], chance }
    }
}

/** What CE decides for the case (each from a fresh set-up, seeded like the page). */
export function expect(c, r, items, critters) {
    let m = new CeAi(c, r, items, critters)
    seeded(c.seed)
    const search = m.search(true)
    const unwielded = m.unwielded
    m = new CeAi(c, r, items, critters)
    seeded(c.seed)
    const mode = m.pickHitMode()
    m = new CeAi(c, r, items, critters)
    seeded(c.seed)
    const called = m.calledShot()
    return { search, unwielded, mode, called }
}

/** pro.json's items and critters by pid (its keys are not the pids). */
export function byPid(pro) {
    const map = (o) =>
        Object.fromEntries(
            Object.values(o)
                .filter(Boolean)
                .map((p) => [p.pid, p]),
        )
    return { items: map(pro.items), critters: map(pro.critters) }
}

/** The weapons, ammo and critters cases are built from. */
export function pools(pro) {
    const items = Object.values(pro.items).filter(Boolean)
    const weapons = items.filter((p) => p.extra?.subType === 3 && (p.extra.attackMode & 0xf) !== 0)
    const ammo = items.filter((p) => p.extra?.subType === 4)
    const critters = Object.values(pro.critters).filter((p) => p && p.extra?.baseStats && p.pid !== 0)
    return { weapons, ammo, critters, bipeds: critters.filter((p) => (p.extra.bodyType ?? 0) <= 1) }
}

/** Random cases (src/aicheck.ts AiCase). */
export function makeCases(pl, n, seed) {
    const d = dice(seed)
    const cases = []
    for (let i = 0; i < n; i++) {
        const inventory = []
        const nWeapons = d.int(0, 5)
        for (let k = 0; k < nWeapons; k++) {
            const w = d.pick(pl.weapons)
            const loaded = w.extra.maxAmmo > 0 && d.chance(0.5)
            inventory.push({ pid: w.pid, ammo: loaded ? d.int(1, w.extra.maxAmmo) : 0 })
        }
        const nAmmo = d.int(0, 2)
        for (let k = 0; k < nAmmo; k++) {
            const guns = inventory.map((e) => pl.weapons.find((w) => w.pid === e.pid)).filter((w) => w?.extra.caliber)
            const fits = guns.length ? pl.ammo.filter((a) => a.extra.caliber === d.pick(guns).extra.caliber) : []
            const a = fits.length && d.chance(0.6) ? d.pick(fits) : d.pick(pl.ammo)
            inventory.splice(d.int(0, inventory.length), 0, { pid: a.pid, ammo: d.int(1, 40) })
        }
        // the right hand: not the Shiv (itemGetType misc: CE punches with it in hand, DH2 stabs —
        // a listed divergence, wiki/ai_behavior.md §10)
        const weaponIdx = inventory
            .map((e, k) => (e.pid !== PROTO_ID_SHIV && pl.weapons.some((w) => w.pid === e.pid) ? k : -1))
            .filter((k) => k >= 0)
        cases.push({
            attackerPid: 0x1000000 | (d.chance(0.9) ? d.pick(pl.bipeds) : d.pick(pl.critters)).pid,
            int: d.int(1, 10),
            str: d.int(1, 10),
            ap: d.int(0, 12),
            crippled: d.chance(0.8) ? 0 : d.int(1, 3),
            bestWeapon: d.pick(BEST_WEAPONS),
            areaAttackMode: d.pick(AREA_MODES),
            secondaryFreq: d.int(1, 10),
            calledFreq: d.int(1, 6),
            minToHit: d.chance(0.3) ? 0 : d.int(-10, 80),
            inventory,
            hand: weaponIdx.length && d.chance(0.6) ? d.pick(weaponIdx) : -1,
            defenderPid: 0x1000000 | d.pick(pl.critters).pid,
            distance: d.chance(0.4) ? d.int(1, 3) : d.int(1, 25),
            dir: d.int(0, 5),
            multihex: d.chance(0.1),
            difficulty: d.pick([75, 100, 100, 125]),
            calledSecondary: d.chance(0.4),
            seed: d.int(1, 2 ** 30),
        })
    }
    return cases
}

/** The differences between DH2's result and CE's. */
export function compare(c, r, items, critters) {
    if (r.error) return [{ key: 'error', text: `case ${r.case}: ${r.error.split('\n')[0]}` }]
    const e = expect(c, r, items, critters)
    const out = []
    const name = (i) => (i < 0 ? 'none' : `#${i} ${items[c.inventory[i].pid]?.name ?? c.inventory[i].pid}`)
    const tag = `case ${r.case} (${(c.attackerPid & 0xffffff).toString()} ${c.bestWeapon ?? 'unset'}, INT ${c.int}, AP ${c.ap})`
    if (e.search !== r.search)
        out.push({ key: 'weapon choice', text: `${tag}: DH2 ${name(r.search)}, CE ${name(e.search)}` })
    else if (e.unwielded !== r.unwielded)
        out.push({ key: 'aiHaveAmmo unwield', text: `${tag}: DH2 ${r.unwielded}, CE ${e.unwielded}` })
    if (e.mode !== r.mode)
        out.push({ key: 'hit mode', text: `${tag} ${name(c.hand)} ${c.areaAttackMode}: DH2 ${r.mode}, CE ${e.mode}` })
    if (e.called.region !== r.called)
        out.push({
            key: 'called shot',
            text: `${tag} ${name(c.hand)}: DH2 ${r.called}, CE ${e.called.region} (chance ${e.called.chance}, min ${c.minToHit})`,
        })
    return out
}

export async function play(cases, map) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.AICHECK_PORT || 8149)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, map, 'lua')
        const results = []
        for (let i = 0; i < cases.length; i += 100) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.aiTry(cs), cases.slice(i, i + 100)),
                180000,
                'aiTry',
            )
            for (const x of r) results.push({ ...x, case: x.case + i })
        }
        return { results, pageErrors: session.errors }
    } finally {
        if (session) await close(session.browser)
        server.kill()
    }
}

async function main() {
    const args = process.argv.slice(2)
    const opt = (name, def) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : def
    }
    const n = Number(opt('--cases', 2000))
    const seed = Number(opt('--seed', 1))
    const data = opt('--data', dataDir(path.join(here, '..'), undefined))
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    const pl = pools(pro)
    const ix = byPid(pro)
    const cases = makeCases(pl, n, seed)
    const t0 = Date.now()
    const { results, pageErrors } = await play(cases, opt('--map', 'artemple'))
    const groups = new Map()
    let count = 0
    for (const r of results) {
        for (const f of compare(cases[r.case], r, ix.items, ix.critters)) {
            count++
            if (!groups.has(f.key)) groups.set(f.key, [])
            groups.get(f.key).push(f)
        }
    }
    const keys = [...groups.keys()].sort()
    if (args.includes('--json'))
        console.log(
            JSON.stringify(
                keys.map((k) => groups.get(k)),
                null,
                1,
            ),
        )
    else {
        for (const k of keys) {
            const g = groups.get(k)
            console.log(`${k}: ${g.length}× — ${g[0].text}`)
            if (args.includes('--verbose')) for (const f of g.slice(1, 4)) console.log(`    ${f.text}`)
        }
    }
    if (pageErrors.length) console.log(`page errors: ${pageErrors.slice(0, 5).join(' | ')}`)
    console.log(
        `aicheck: ${results.filter((r) => !r.error).length}/${n} NPCs (seed ${seed}) in ` +
            `${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
    )
    if (keys.length) process.exitCode = 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => {
        console.error(e)
        process.exit(2)
    })
}
