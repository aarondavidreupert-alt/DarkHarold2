// npm run protocheck — the protos against the original .pro files, two ways:
//   1. the pipeline: every field of proto/pro.json against the .pro read as CE proto.cc protoRead /
//      protoItemDataRead / protoSceneryDataRead and critter.cc protoCritterDataRead read it (big-endian
//      int32s; an item's and a scenery's sound byte; a critter's damage type optional);
//   2. the script intrinsic: proto_data(pid, member) (dh2check.protoTry, src/protocheck.ts) for every
//      proto and every member CE proto.cc protoGetDataMember answers, the name and description from
//      the pro_*.msg the .pro's message id names (protoGetName / protoGetDescription).
// The originals come as CE's database finds them (db.cc): the install's loose data/ folder first, then
// patch000.dat, then master.dat (DH2_FALLOUT2_DIR names the install).
//
//   node tools/protocheck.mjs [--verbose] [--json] [--no-page]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { masterDatPath, openDat, parseMsg } from './dat2.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

export const TYPES = ['items', 'critters', 'scenery', 'walls', 'tiles', 'misc']
const MSG = ['pro_item', 'pro_crit', 'pro_scen', 'pro_wall', 'pro_tile', 'pro_misc']
// critter.cc protoCritterDataRead: SAVEABLE_STAT_COUNT, SKILL_COUNT
const SAVEABLE_STAT_COUNT = 35
const SKILL_COUNT = 18

/** A big-endian reader over a .pro (CE fileReadInt32 / fileReadUInt8). `null` past the end. */
function reader(buf) {
    let at = 0
    return {
        i32() {
            if (at + 4 > buf.length) {
                return null
            }
            const v = buf.readInt32BE(at)
            at += 4
            return v
        },
        u8() {
            if (at + 1 > buf.length) {
                return null
            }
            return buf[at++]
        },
        list(n) {
            const out = []
            for (let i = 0; i < n; i++) {
                out.push(this.i32())
            }
            return out
        },
    }
}

/** proto.cc protoRead (with protoItemDataRead, protoSceneryDataRead, critter.cc protoCritterDataRead). */
export function readPro(buf) {
    const r = reader(buf)
    const p = { pid: r.i32(), messageId: r.i32(), fid: r.i32() }
    const type = (p.pid >>> 24) & 0xff
    p.type = type
    if (type === 4) {
        // OBJ_TYPE_TILE: no light
        p.flags = r.i32()
        p.extendedFlags = r.i32()
        p.sid = r.i32()
        p.material = r.i32()
        return p
    }
    p.lightDistance = r.i32()
    p.lightIntensity = r.i32()
    p.flags = r.i32()
    p.extendedFlags = r.i32()
    if (type === 5) {
        return p
    }
    p.sid = r.i32()
    if (type === 0) {
        p.itemType = r.i32()
        p.material = r.i32()
        p.size = r.i32()
        p.weight = r.i32()
        p.cost = r.i32()
        p.inventoryFid = r.i32()
        p.soundId = r.u8() // field_80
        const d = {}
        switch (p.itemType) {
            case 0: // ITEM_TYPE_ARMOR
                d.armorClass = r.i32()
                d.damageResistance = r.list(7)
                d.damageThreshold = r.list(7)
                d.perk = r.i32()
                d.maleFid = r.i32()
                d.femaleFid = r.i32()
                break
            case 1: // ITEM_TYPE_CONTAINER
                d.maxSize = r.i32()
                d.openFlags = r.i32()
                break
            case 2: // ITEM_TYPE_DRUG
                d.stat = r.list(3)
                d.amount = r.list(3)
                d.duration1 = r.i32()
                d.amount1 = r.list(3)
                d.duration2 = r.i32()
                d.amount2 = r.list(3)
                d.addictionChance = r.i32()
                d.withdrawalEffect = r.i32()
                d.withdrawalOnset = r.i32()
                break
            case 3: // ITEM_TYPE_WEAPON
                for (const k of [
                    'animationCode',
                    'minDamage',
                    'maxDamage',
                    'damageType',
                    'maxRange1',
                    'maxRange2',
                    'projectilePid',
                    'minStrength',
                    'actionPointCost1',
                    'actionPointCost2',
                    'criticalFailureType',
                    'perk',
                    'rounds',
                    'caliber',
                    'ammoTypePid',
                    'ammoCapacity',
                ]) {
                    d[k] = r.i32()
                }
                d.soundCode = r.u8()
                break
            case 4: // ITEM_TYPE_AMMO
                for (const k of [
                    'caliber',
                    'quantity',
                    'armorClassModifier',
                    'damageResistanceModifier',
                    'damageMultiplier',
                    'damageDivisor',
                ]) {
                    d[k] = r.i32()
                }
                break
            case 5: // ITEM_TYPE_MISC
                d.powerTypePid = r.i32()
                d.powerType = r.i32()
                d.charges = r.i32()
                break
            case 6: // ITEM_TYPE_KEY
                d.keyCode = r.i32()
                break
        }
        p.data = d
    } else if (type === 1) {
        p.headFid = r.i32()
        p.aiPacket = r.i32()
        p.team = r.i32()
        const d = { flags: r.i32() }
        d.baseStats = r.list(SAVEABLE_STAT_COUNT)
        d.bonusStats = r.list(SAVEABLE_STAT_COUNT)
        d.skills = r.list(SKILL_COUNT)
        d.bodyType = r.i32()
        d.experience = r.i32()
        d.killType = r.i32()
        d.damageType = r.i32() ?? 0 // optional: Sentry Bot and Weak Brahmin are 412 bytes
        p.data = d
    } else if (type === 2) {
        p.sceneryType = r.i32()
        p.material = r.i32() // field_2C
        p.soundId = r.u8() // field_34
        const d = {}
        switch (p.sceneryType) {
            case 0: // SCENERY_TYPE_DOOR
                d.openFlags = r.i32()
                d.keyCode = r.i32()
                break
            case 1: // SCENERY_TYPE_STAIRS
            case 2: // SCENERY_TYPE_ELEVATOR
                d.field_0 = r.i32()
                d.field_4 = r.i32()
                break
            case 3: // SCENERY_TYPE_LADDER_UP
            case 4: // SCENERY_TYPE_LADDER_DOWN
            case 5: // SCENERY_TYPE_GENERIC
                d.field_0 = r.i32()
                break
        }
        p.data = d
    } else if (type === 3) {
        p.material = r.i32()
    }
    return p
}

const STAT_ORDER = ['Normal', 'Laser', 'Fire', 'Plasma', 'Electrical', 'EMP', 'Explosive']

/** The pipeline's JSON fields for a parsed .pro: [name, expected (CE), the JSON's value]. */
export function pipelineFields(p, j) {
    const e = j.extra ?? {}
    const f = []
    const add = (name, ce, dh2) => f.push([name, ce, dh2])
    add('pid', p.pid & 0xffffff, j.pid)
    add('textID', p.messageId, j.textID)
    add('fid', p.fid, ((j.frmType ?? p.type) << 24) | (j.frmPID ?? 0))
    if (p.type !== 4) {
        add('lightDistance', p.lightDistance, j.lightDistance)
        add('lightIntensity', p.lightIntensity, j.lightIntensity)
    }
    add('flags', p.flags, j.flags)
    if (p.type === 0) {
        add(
            'extendedFlags',
            p.extendedFlags,
            ((e.itemFlags ?? 0) << 24) |
                ((e.actionFlags ?? 0) << 16) |
                ((e.weaponFlags ?? 0) << 8) |
                (e.attackMode ?? 0),
        )
        add('sid', p.sid, e.scriptID)
        add('type', p.itemType, e.subType)
        add('material', p.material, e.materialID)
        add('size', p.size, e.size)
        add('weight', p.weight, e.weight)
        add('cost', p.cost, e.cost)
        add('inventoryFid', p.inventoryFid, e.invFRM)
        // (a weapon's soundID is its soundCode, the weapon sound game_sound.cc plays; field_80 is
        // read only for a container, game_sound.cc's I?CNTNR? sound)
        add('soundId', p.itemType === 3 ? p.data.soundCode : p.soundId, e.soundID)
        const d = p.data
        switch (p.itemType) {
            case 0:
                add('armor.armorClass', d.armorClass, e.AC)
                STAT_ORDER.forEach((s, i) => {
                    add(`armor.damageResistance.${s}`, d.damageResistance[i], e.stats?.[`DR ${s}`])
                    add(`armor.damageThreshold.${s}`, d.damageThreshold[i], e.stats?.[`DT ${s}`])
                })
                add('armor.perk', d.perk, e.perk)
                add('armor.maleFid', d.maleFid, e.maleFID)
                add('armor.femaleFid', d.femaleFid, e.femaleFID)
                break
            case 1:
                add('container.maxSize', d.maxSize, e.maxSize)
                add('container.openFlags', d.openFlags, e.openFlags)
                break
            case 2:
                for (let i = 0; i < 3; i++) {
                    add(`drug.stat${i}`, d.stat[i], e[`stat${i}`])
                    add(`drug.amount${i}`, d.amount[i], e[`amount${i}`])
                    add(`drug.amount1.${i}`, d.amount1[i], e.firstDelayed?.[`amount${i}`])
                    add(`drug.amount2.${i}`, d.amount2[i], e.secondDelayed?.[`amount${i}`])
                }
                add('drug.duration1', d.duration1, e.firstDelayed?.duration)
                add('drug.duration2', d.duration2, e.secondDelayed?.duration)
                add('drug.addictionChance', d.addictionChance, e.addictionRate)
                add('drug.withdrawalEffect', d.withdrawalEffect, e.addictionEffect)
                add('drug.withdrawalOnset', d.withdrawalOnset, e.addictionOnset)
                break
            case 3: {
                const names = {
                    animationCode: 'animCode',
                    minDamage: 'minDmg',
                    maxDamage: 'maxDmg',
                    damageType: 'dmgType',
                    maxRange1: 'maxRange1',
                    maxRange2: 'maxRange2',
                    projectilePid: 'projPID',
                    minStrength: 'minST',
                    actionPointCost1: 'APCost1',
                    actionPointCost2: 'APCost2',
                    criticalFailureType: 'critFail',
                    perk: 'perk',
                    rounds: 'rounds',
                    caliber: 'caliber',
                    ammoTypePid: 'ammoPID',
                    ammoCapacity: 'maxAmmo',
                }
                for (const [k, n] of Object.entries(names)) {
                    add(`weapon.${k}`, d[k], e[n])
                }
                break
            }
            case 4:
                add('ammo.caliber', d.caliber, e.caliber)
                add('ammo.quantity', d.quantity, e.quantity)
                add('ammo.armorClassModifier', d.armorClassModifier, e['AC modifier'])
                add('ammo.damageResistanceModifier', d.damageResistanceModifier, e['DR modifier'])
                add('ammo.damageMultiplier', d.damageMultiplier, e.damMult)
                add('ammo.damageDivisor', d.damageDivisor, e.damDiv)
                break
            case 5:
                add('misc.powerTypePid', d.powerTypePid, e.powerTypePid)
                add('misc.powerType', d.powerType, e.powerType)
                add('misc.charges', d.charges, e.charges)
                break
            case 6:
                add('key.keyCode', d.keyCode, e.keyCode)
                break
        }
    } else if (p.type === 1) {
        add('extendedFlags', p.extendedFlags, e.actionFlags)
        add('sid', p.sid, e.scriptID)
        add('headFid', p.headFid, e.headFID)
        add('aiPacket', p.aiPacket, e.AI)
        add('team', p.team, e.team)
        const d = p.data
        add('data.flags', d.flags, e.flags)
        const base = [...Object.values(e.baseStats ?? {}), e.age, e.gender]
        const bonus = [...Object.values(e.bonusStats ?? {}), e.bonusAge, e.bonusGender]
        for (let i = 0; i < SAVEABLE_STAT_COUNT; i++) {
            add(`data.baseStats.${i}`, d.baseStats[i], base[i])
            add(`data.bonusStats.${i}`, d.bonusStats[i], bonus[i])
        }
        const skills = Object.values(e.skills ?? {})
        for (let i = 0; i < SKILL_COUNT; i++) {
            add(`data.skills.${i}`, d.skills[i], skills[i])
        }
        add('data.bodyType', d.bodyType, e.bodyType)
        add('data.experience', d.experience, e.XPValue)
        add('data.killType', d.killType, e.killType)
        add('data.damageType', d.damageType, e.damageType)
    } else if (p.type === 2) {
        add('extendedFlags', p.extendedFlags, e.extendedFlags)
        add('sid', p.sid, e.scriptPID)
        add('type', p.sceneryType, e.subType)
        add('material', p.material, e.materialID)
        add('soundId', p.soundId, e.soundID)
        const d = p.data
        if (p.sceneryType === 0) {
            add('door.openFlags', d.openFlags, e.walkthroughFlag)
        } else if (p.sceneryType === 2) {
            add('elevator.type', d.field_0, e.elevatorType)
            add('elevator.level', d.field_4, e.elevatorLevel)
        } else if (p.sceneryType === 1) {
            add('stairs.field_0', d.field_0, e.destination)
            add('stairs.field_4', d.field_4, e.destinationMap)
        } else if (p.sceneryType === 3 || p.sceneryType === 4) {
            add('ladder.field_0', d.field_0, e.destination)
        }
    } else if (p.type === 3) {
        add('extendedFlags', p.extendedFlags, e.extendedFlags)
        add('sid', p.sid, e.scriptID)
        add('material', p.material, e.material)
    } else if (p.type === 4) {
        add('extendedFlags', p.extendedFlags, e.extendedFlags)
        add('sid', p.sid, e.scriptID)
        add('material', p.material, e.material)
    } else if (p.type === 5) {
        add('extendedFlags', p.extendedFlags, e.extendedFlags)
    }
    return f.filter(([, ce, dh2]) => ce !== dh2)
}

/** proto.cc protoGetDataMember: the members it answers for the proto's type, and their values
 *  (`msg` the pro_*.msg of the type). A member it does not answer leaves the value unset: left out. */
export function ceDataMembers(p, msg) {
    const name = msg.get(p.messageId) ?? null
    const desc = msg.get(p.messageId + 1) ?? null
    const m = {
        0: p.pid,
        1: name,
        2: desc,
        3: p.fid,
        4: p.lightDistance,
        5: p.lightIntensity,
        6: p.flags,
        7: p.extendedFlags,
    }
    switch (p.type) {
        case 0:
            Object.assign(m, { 8: p.sid, 9: p.itemType, 11: p.material, 12: p.size, 13: p.weight, 14: p.cost })
            m[15] = p.inventoryFid
            if (p.itemType === 3) {
                m[555] = p.data.maxRange1 // ITEM_DATA_MEMBER_WEAPON_RANGE
            }
            break
        case 1:
            Object.assign(m, { 8: p.sid, 10: p.headFid, 11: p.data.bodyType })
            break
        case 2:
            Object.assign(m, { 8: p.sid, 9: p.sceneryType, 11: p.material })
            break
        case 3:
            Object.assign(m, { 8: p.sid, 9: p.material })
            break
        case 4:
            // OBJ_TYPE_TILE falls through to the misc members: light and extended flags from the
            // misc layout of the union — not the tile's fields; left out
            return {}
        case 5:
            // MISC_DATA_MEMBER_DESCRIPTION comes back typed as an int (CE FIXME): left out
            delete m[2]
            break
    }
    return m
}

/** The originals as CE's db finds them: loose data/ files, patch000.dat, master.dat. */
export function openOriginals(installDir) {
    const dats = []
    for (const name of ['patch000.dat', 'master.dat']) {
        const p = path.join(installDir, name)
        if (fs.existsSync(p)) {
            dats.push(openDat(p))
        }
    }
    return {
        read(name) {
            const loose = path.join(installDir, 'data', name)
            if (fs.existsSync(loose) && fs.statSync(loose).isFile()) {
                return fs.readFileSync(loose)
            }
            for (const d of dats) {
                const b = d.read(name)
                if (b) {
                    return b
                }
            }
            return null
        },
        close: () => dats.forEach((d) => d.close()),
    }
}

async function main() {
    const args = process.argv.slice(2)
    const root = path.join(here, '..')
    const data = dataDir(root, undefined)
    const master = masterDatPath()
    const installDir = process.env.DH2_FALLOUT2_DIR || (master ? path.dirname(master) : null)
    if (!installDir || !fs.existsSync(installDir)) {
        console.log('protocheck: no Fallout 2 install (set DH2_FALLOUT2_DIR)')
        process.exitCode = 2
        return
    }
    const t0 = Date.now()
    const orig = openOriginals(installDir)
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    const groups = new Map()
    const note = (key, text) => {
        if (!groups.has(key)) {
            groups.set(key, [])
        }
        groups.get(key).push(text)
    }
    const parsed = []
    for (let t = 0; t < TYPES.length; t++) {
        const type = TYPES[t]
        const lst = orig.read(`proto/${type}/${type}.lst`)
        if (!lst) {
            continue
        }
        const msg = parseMsg(orig.read(`text/english/game/${MSG[t]}.msg`) ?? Buffer.alloc(0))
        const json = Object.values(pro[type] ?? {}).filter(Boolean)
        const byPid = new Map(json.map((j) => [j.pid, j]))
        const lines = lst
            .toString('latin1')
            .split(/\r?\n/)
            .map((l) => l.split(/[\s;]/)[0].trim())
        lines.forEach((file, i) => {
            if (!file) {
                return
            }
            const buf = orig.read(`proto/${type}/${file}`)
            if (!buf) {
                return
            }
            const p = readPro(buf)
            const id = i + 1
            if ((p.pid & 0xffffff) !== id) {
                note(`${type} lst`, `line ${id} ${file}: pid ${p.pid & 0xffffff}`)
            }
            const j = byPid.get(p.pid & 0xffffff)
            if (!j) {
                note(`${type} missing in pro.json`, `${file} (pid ${p.pid & 0xffffff})`)
                return
            }
            for (const [name, ce, dh2] of pipelineFields(p, j)) {
                note(`pipeline ${type} ${name}`, `${file}: CE ${ce}, pro.json ${dh2}`)
            }
            parsed.push({ p, members: ceDataMembers(p, msg) })
        })
    }
    orig.close()
    if (!args.includes('--no-page')) {
        const pairs = []
        for (const { p, members } of parsed) {
            for (const k of Object.keys(members)) {
                pairs.push([p.pid, Number(k)])
            }
        }
        const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
        const port = Number(process.env.PROTOCHECK_PORT || 8174)
        const server = await startServer(root, data, port)
        let session = null
        const values = []
        try {
            const base = `http://localhost:${port}/`
            await waitForServer(base)
            session = await boot(base, 'artemple', 'lua')
            for (let i = 0; i < pairs.length; i += 20000) {
                const r = await withTimeout(
                    session.page.evaluate((ps) => window.dh2check.protoTry(ps), pairs.slice(i, i + 20000)),
                    180000,
                    'protoTry',
                )
                values.push(...r)
            }
        } finally {
            if (session) {
                await close(session.browser)
            }
            server.kill()
        }
        const byKey = new Map(pairs.map((pr, i) => [`${pr[0]}:${pr[1]}`, values[i]]))
        for (const { p, members } of parsed) {
            for (const [k, ce] of Object.entries(members)) {
                const dh2 = byKey.get(`${p.pid}:${k}`)
                const want = typeof ce === 'string' || ce === null ? (ce ?? '') : ce
                if (dh2 !== want) {
                    note(
                        `proto_data ${TYPES[p.type]} member ${k}`,
                        `pid 0x${(p.pid >>> 0).toString(16)}: CE ${JSON.stringify(want)}, DH2 ${JSON.stringify(dh2)}`,
                    )
                }
            }
        }
    }
    const keys = [...groups.keys()].sort()
    if (args.includes('--json')) {
        console.log(JSON.stringify(Object.fromEntries(keys.map((k) => [k, groups.get(k)])), null, 1))
    } else {
        for (const k of keys) {
            const g = groups.get(k)
            console.log(`${k}: ${g.length}× — ${g[0]}`)
            if (args.includes('--verbose')) {
                for (const x of g.slice(1, 6)) {
                    console.log(`    ${x}`)
                }
            }
        }
    }
    console.log(
        `protocheck: ${parsed.length} protos in ${Math.round((Date.now() - t0) / 1000)} s, ${keys.length} groups differ`,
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
