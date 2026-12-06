// npm run deathcheck — deaths against fallout2-ce. Seeded cases (dh2check.deathTry, src/deathcheck.ts):
//   - pick: actions.cc _pick_death — the Molotov (fire, thresholds 5 / 15, ANIM_FIRE_SINGLE), the dude's
//     Pyromaniac with fire (1 / 1), a Flameboy weapon (thresholds / 3), CRITTER_SPECIAL_DEATH (exploded
//     to nothing from normal violence), the dude's Bloody Mess, melee and thrown attacks (a big hole only
//     with maximum blood and Bloody Mess), single shots of normal damage (a big hole at maximum blood),
//     everything else gNormalDeathAnimations / gMaximumBloodDeathAnimations by the damage type; a fall
//     back hit from behind is a fall front; _check_death keeps the animation when the violence level
//     allows it and the art exists, else a fall;
//   - corpse: critter.cc critterKill — lying after a fall back: ANIM_FALL_BACK_SF, after a fall front:
//     ANIM_FALL_FRONT_SF (ANIM_FALL_BACK_SF without that art); standing: the death frame (−1 and above
//     LAST_SF_DEATH_ANIM: LAST_SF_DEATH_ANIM) through _obj_fix_violence_settings, without its art
//     ANIM_FALL_BACK_BLOOD_SF fixed the same way; hit points 0, DAM_DEAD; itemDestroyAllHidden;
//   - drop: actions.cc actionDamage — _show_damage with gMaximumBloodDeathAnimations[type], which
//     _show_damage_to_object gives _check_death at maximum blood; _show_death drops everything carried
//     after electrified / exploded to nothing (anims 30 / 31) unless CRITTER_SPECIAL_DEATH or
//     CRITTER_NO_DROP.
// art/critters/<name><code>.png stands for artExists (art.cc artBuildFilePath, artAliasFid's aliases).
//
//   node tools/deathcheck.mjs [--cases N] [--seed S] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'
import { parseLst } from './logcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

// animation.h
export const A = {
    THROW_PUNCH: 16,
    KICK_LEG: 17,
    THROW_ANIM: 18,
    FALL_BACK: 20,
    FALL_FRONT: 21,
    BIG_HOLE: 23,
    CHARRED_BODY: 24,
    CHUNKS_OF_FLESH: 25,
    DANCING_AUTOFIRE: 26,
    ELECTRIFY: 27,
    SLICED_IN_HALF: 28,
    BURNED_TO_NOTHING: 29,
    ELECTRIFIED_TO_NOTHING: 30,
    EXPLODED_TO_NOTHING: 31,
    MELTED_TO_NOTHING: 32,
    FIRE_DANCE: 33,
    THRUST_ANIM: 41,
    SWING_ANIM: 42,
    FIRE_SINGLE: 45,
    FIRE_BURST: 46,
    FIRE_CONTINUOUS: 47,
    FALL_BACK_SF: 48,
    FALL_FRONT_SF: 49,
    BIG_HOLE_SF: 51,
    SLICED_IN_HALF_SF: 56,
    FIRE_DANCE_SF: 61,
    FALL_BACK_BLOOD_SF: 62,
    FALL_FRONT_BLOOD_SF: 63,
    CALLED_SHOT_PIC: 64,
}
const DAMAGE_TYPE_NORMAL = 0
const DAMAGE_TYPE_FIRE = 2
const DAMAGE_TYPE_EXPLOSION = 6
const PROTO_ID_MOLOTOV_COCKTAIL = 159
const PERK_WEAPON_FLAMEBOY = 67
const CRITTER_NO_DROP = 0x40 // obj_types.h
const CRITTER_SPECIAL_DEATH = 0x1000
// actions.cc gNormalDeathAnimations / gMaximumBloodDeathAnimations
const NORMAL = [
    A.DANCING_AUTOFIRE,
    A.SLICED_IN_HALF,
    A.CHARRED_BODY,
    A.CHARRED_BODY,
    A.ELECTRIFY,
    A.FALL_BACK,
    A.BIG_HOLE,
]
const MAXIMUM = [
    A.CHUNKS_OF_FLESH,
    A.SLICED_IN_HALF,
    A.FIRE_DANCE,
    A.MELTED_TO_NOTHING,
    A.ELECTRIFIED_TO_NOTHING,
    A.FALL_BACK,
    A.EXPLODED_TO_NOTHING,
]
// art.cc artAliasFid
const ALIASED = [
    A.ELECTRIFY,
    A.BURNED_TO_NOTHING,
    A.ELECTRIFIED_TO_NOTHING,
    55,
    57,
    58,
    A.FIRE_DANCE,
    A.CALLED_SHOT_PIC,
]

/** art.cc _art_get_code for weapon type 0 and the animations here (death, knockdown, single frame). */
export function artCode(anim) {
    const chr = (base, off) => String.fromCharCode(base.charCodeAt(0) + off)
    if (anim >= 38 && anim <= A.FIRE_CONTINUOUS) {
        return null // ANIM_TAKE_OUT .. ANIM_FIRE_CONTINUOUS need a weapon
    }
    if (anim === 36) {
        return 'ch'
    }
    if (anim === 37) {
        return 'cj'
    }
    if (anim === A.CALLED_SHOT_PIC) {
        return 'na'
    }
    if (anim >= A.FALL_BACK_SF) {
        return 'r' + chr('a', anim - A.FALL_BACK_SF)
    }
    if (anim >= A.FALL_BACK) {
        return 'b' + chr('a', anim - A.FALL_BACK)
    }
    return 'a' + chr('a', anim)
}

/** artExists(buildFid(OBJ_TYPE_CRITTER, index, anim, 0, …)): `files` the art/critters file names. */
export function artExists(lst, files, index, anim) {
    const i = ALIASED.includes(anim) ? lst.alias[index] & 0xfff : index
    const name = lst.names[i]
    const code = artCode(anim)
    return name !== undefined && code !== null && files.has(name + code)
}

/** actions.cc _check_death. */
export function checkDeath(has, violence, anim, minViolence, front) {
    if (violence >= minViolence && has(anim)) {
        return anim
    }
    if (front) {
        return A.FALL_BACK
    }
    return has(A.FALL_FRONT) ? A.FALL_BACK : A.FALL_FRONT
}

/** actions.cc _pick_death; `v` the victim {has, flags}, `weaponPerk` the weapon's perk. */
export function cePickDeath(c, v, weaponPerk) {
    let normal = 15
    let maximum = 45
    let damageType = c.damageType
    let anim = c.attackerAnim
    if (c.weapon === PROTO_ID_MOLOTOV_COCKTAIL) {
        normal = 5
        maximum = 15
        damageType = DAMAGE_TYPE_FIRE
        anim = A.FIRE_SINGLE
    }
    const dude = c.attacker === 'dude'
    if (dude && c.pyromaniac && damageType === DAMAGE_TYPE_FIRE) {
        normal = 1
        maximum = 1
    }
    if (c.weapon >= 0 && weaponPerk === PERK_WEAPON_FLAMEBOY) {
        normal = Math.trunc(normal / 3)
        maximum = Math.trunc(maximum / 3)
    }
    const violence = c.violence
    if ((v.flags & CRITTER_SPECIAL_DEATH) !== 0) {
        return checkDeath(v.has, violence, A.EXPLODED_TO_NOTHING, 2, c.hitFromFront)
    }
    const bloody = dude && c.bloodyMess
    let death = A.FALL_BACK
    if (
        (anim === A.THROW_PUNCH && damageType === DAMAGE_TYPE_NORMAL) ||
        anim === A.KICK_LEG ||
        anim === A.THRUST_ANIM ||
        anim === A.SWING_ANIM ||
        (anim === A.THROW_ANIM && damageType !== DAMAGE_TYPE_EXPLOSION)
    ) {
        if (violence === 3 && bloody) {
            death = A.BIG_HOLE
        }
    } else if (anim === A.FIRE_SINGLE && damageType === DAMAGE_TYPE_NORMAL) {
        if (violence === 3 && (bloody || maximum <= c.damage)) {
            death = A.BIG_HOLE
        }
    } else if (violence > 1 && (bloody || normal <= c.damage)) {
        if (violence > 2 && (bloody || maximum <= c.damage)) {
            death = MAXIMUM[damageType]
            if (checkDeath(v.has, violence, death, 3, c.hitFromFront) !== death) {
                death = NORMAL[damageType]
            }
        } else {
            death = NORMAL[damageType]
        }
    }
    if (!c.hitFromFront && death === A.FALL_BACK) {
        death = A.FALL_FRONT
    }
    return checkDeath(v.has, violence, death, 0, c.hitFromFront)
}

/** object.cc _obj_fix_violence_settings. */
export function fixViolence(anim, violence) {
    const end = [A.FALL_FRONT_BLOOD_SF, A.FIRE_DANCE_SF, A.SLICED_IN_HALF_SF][violence]
    if (end !== undefined && anim >= A.BIG_HOLE_SF && anim <= end) {
        return anim === A.FALL_BACK_BLOOD_SF ? A.FALL_BACK_SF : A.FALL_FRONT_SF
    }
    return anim
}

/** critter.cc critterKill: the corpse's animation. */
export function ceCorpse(c, v) {
    if (c.prone === 'back') {
        return A.FALL_BACK_SF
    }
    if (c.prone === 'front') {
        return v.has(A.FALL_FRONT_SF) ? A.FALL_FRONT_SF : A.FALL_BACK_SF
    }
    let anim = c.deathFrame < 0 || c.deathFrame > A.FALL_FRONT_BLOOD_SF ? A.FALL_FRONT_BLOOD_SF : c.deathFrame
    anim = fixViolence(anim, c.violence)
    if (!v.has(anim)) {
        anim = fixViolence(A.FALL_BACK_BLOOD_SF, c.violence)
    }
    return anim
}

/** actionDamage's death animation and _show_death's drop. */
export function ceDrop(c, v) {
    const anim = checkDeath(v.has, c.violence, MAXIMUM[c.damageType], 3, c.hitFromFront)
    const drops =
        (anim === A.ELECTRIFIED_TO_NOTHING || anim === A.EXPLODED_TO_NOTHING) &&
        (v.flags & (CRITTER_SPECIAL_DEATH | CRITTER_NO_DROP)) === 0
    return { anim, drops }
}

export function makeCases(victims, weapons, flameboy, items, hidden, n, seed) {
    const d = dice(seed)
    const cases = []
    for (let i = 0; i < n; i++) {
        const kind = d.pick(['pick', 'pick', 'corpse', 'drop'])
        const inventory = []
        if (kind !== 'pick') {
            const k = d.int(0, 4)
            for (let j = 0; j < k; j++) {
                inventory.push(d.chance(0.3) ? d.pick(hidden) : d.pick(items))
            }
        }
        cases.push({
            kind,
            violence: d.pick([0, 1, 2, 3, 3, 3]),
            victim: d.pick(victims),
            attacker: d.chance(0.5) ? 'dude' : 'critter',
            pyromaniac: d.chance(0.3),
            bloodyMess: d.chance(0.3),
            weapon: d.pick([-1, PROTO_ID_MOLOTOV_COCKTAIL, d.pick(flameboy), d.pick(weapons), d.pick(weapons)]),
            damage: d.pick([0, 1, 4, 5, 14, 15, 44, 45, d.int(1, 120)]),
            damageType: kind === 'drop' ? d.pick([0, 1, 3, 4, 5, 6, 4, 6]) : d.int(0, 6),
            attackerAnim: d.pick([
                A.THROW_PUNCH,
                A.KICK_LEG,
                A.THROW_ANIM,
                A.THRUST_ANIM,
                A.SWING_ANIM,
                A.FIRE_SINGLE,
                A.FIRE_BURST,
                A.FIRE_CONTINUOUS,
            ]),
            hitFromFront: d.chance(0.5),
            prone: d.pick(['none', 'none', 'back', 'front']),
            deathFrame: d.pick([-1, d.int(48, 63), d.int(48, 63), d.int(20, 70)]),
            inventory,
        })
    }
    return cases
}

export function compare(c, r, ctx) {
    if (r.error) {
        return [{ key: 'error', text: r.error.split('\n')[0] }]
    }
    const { lst, files, pro, items } = ctx
    const proto = pro.critters[c.victim & 0xffffff]
    const index = proto.frmPID & 0xfff
    const v = { has: (anim) => artExists(lst, files, index, anim), flags: proto.extra?.flags ?? 0 }
    const out = []
    const label = `${c.kind} ${lst.names[index]} (pid ${c.victim & 0xffffff}) violence ${c.violence}`
    if (r.art !== lst.names[index]) {
        out.push({ key: 'fact: art', text: `${label}: DH2 ${r.art}` })
    }
    if (c.kind === 'pick') {
        const perk = c.weapon >= 0 ? items[c.weapon]?.extra?.perk : undefined
        const exp = cePickDeath(c, v, perk)
        if (r.anim !== exp) {
            out.push({
                key: 'pick: anim',
                text: `${label}: ${c.attacker} anim ${c.attackerAnim} type ${c.damageType} damage ${c.damage} weapon ${c.weapon}${c.bloodyMess ? ' bloody' : ''}${c.pyromaniac ? ' pyro' : ''} ${c.hitFromFront ? 'front' : 'back'}: DH2 ${r.anim}, CE ${exp}`,
            })
        }
        return out
    }
    if (r.hp !== 0 || !r.deadFlag) {
        out.push({ key: `${c.kind}: hp / DAM_DEAD`, text: `${label}: hp ${r.hp}, DAM_DEAD ${r.deadFlag}` })
    }
    const isHidden = (pid) => ((items[pid]?.extra?.itemFlags ?? 0) & 0x08) !== 0
    if (c.kind === 'corpse') {
        const exp = ceCorpse(c, v)
        if (r.played.length !== 1 || r.played[0] !== exp) {
            out.push({
                key: 'corpse: anim',
                text: `${label}: ${c.prone} frame ${c.deathFrame}: DH2 ${JSON.stringify(r.played)}, CE [${exp}]`,
            })
        }
        const left = c.inventory.filter((pid) => !isHidden(pid))
        if (JSON.stringify(r.inventory) !== JSON.stringify(left)) {
            out.push({
                key: 'corpse: hidden items',
                text: `${label}: ${JSON.stringify(c.inventory)} → DH2 ${JSON.stringify(r.inventory)}, CE ${JSON.stringify(left)}`,
            })
        }
        if (r.dropped !== 0) {
            out.push({ key: 'corpse: dropped', text: `${label}: ${r.dropped} on the ground` })
        }
        return out
    }
    const exp = ceDrop(c, v)
    if (r.played[0] !== exp.anim && exp.anim !== A.FALL_BACK && exp.anim !== A.FALL_FRONT) {
        out.push({
            key: 'drop: anim',
            text: `${label}: type ${c.damageType}: DH2 ${JSON.stringify(r.played)}, CE ${exp.anim}`,
        })
    }
    const kept = c.inventory.filter((pid) => !isHidden(pid))
    const dropped = r.dropped > 0 || (kept.length > 0 && r.inventory.length === 0)
    if (kept.length > 0 && dropped !== exp.drops) {
        out.push({
            key: 'drop: items',
            text: `${label}: type ${c.damageType} anim ${exp.anim}: DH2 ${dropped ? 'dropped' : 'kept'}, CE ${exp.drops ? 'dropped' : 'kept'}`,
        })
    }
    return out
}

async function main() {
    const args = process.argv.slice(2)
    const opt = (name, def) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : def
    }
    const n = Number(opt('--cases', 3000))
    const seed = Number(opt('--seed', 1))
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
    const victims = Object.values(pro.critters)
        .filter((p) => p?.extra?.baseStats && lst.names[p.frmPID & 0xfff])
        .map((p) => (0x1000000 | p.pid) >>> 0)
    const itemList = Object.values(pro.items).filter((p) => p)
    // pro.json's item keys are not always the pid
    const byPid = Object.fromEntries(itemList.map((p) => [p.pid, p]))
    const weapons = itemList.filter((p) => p.extra?.minST !== undefined).map((p) => p.pid)
    const flameboy = itemList.filter((p) => p.extra?.perk === PERK_WEAPON_FLAMEBOY).map((p) => p.pid)
    const hidden = itemList.filter((p) => ((p.extra?.itemFlags ?? 0) & 0x08) !== 0).map((p) => p.pid)
    const items = itemList
        .filter((p) => ((p.extra?.itemFlags ?? 0) & 0x08) === 0 && p.pid !== 41 && p.extra?.minST === undefined)
        .slice(0, 200)
        .map((p) => p.pid)
    const cases = makeCases(victims, weapons, flameboy.length ? flameboy : [-1], items, hidden, n, seed)
    const t0 = Date.now()
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const port = Number(process.env.DEATHCHECK_PORT || 8168)
    const server = await startServer(root, data, port)
    let session = null
    const results = []
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        for (let i = 0; i < cases.length; i += 300) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.deathTry(cs), cases.slice(i, i + 300)),
                180000,
                'deathTry',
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
        for (const f of compare(cases[r.case], r, { lst, files, pro, items: byPid })) {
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
                for (const f of g.slice(1, 6)) {
                    console.log(`    ${f.text}`)
                }
            }
        }
    }
    if (session?.errors?.length) {
        console.log(`page errors: ${session.errors.slice(0, 5).join(' | ')}`)
    }
    const kinds = (k) => cases.filter((c) => c.kind === k).length
    console.log(
        `deathcheck: ${results.filter((r) => !r.error).length}/${n} cases (${kinds('pick')} picks, ${kinds('corpse')} corpses, ${kinds('drop')} drops; seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
