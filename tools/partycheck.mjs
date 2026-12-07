// npm run partycheck — companions against fallout2-ce. Seeded cases (one to five companions from
// party.txt with a level-up state, a PC level and a run of PC level-ups) go through DH2's
// Party.incLevels in the page (src/partycheck.ts); the expected result follows CE party_member.cc:
//   - partyMembersInit: party.txt read the CE way (the option lists through strParseStrFromList,
//     level_pids through strParseInt, at most PARTY_MEMBER_MAX_LEVEL, a -1 counted like any pid);
//   - _partyMemberIncLevels: level_minimum, the level-up count, the early roll
//     (randomBetween(0, 100) > 100 × levelMod / level_up_every), isEarly, level_pids[level];
//     a stage that does not load ends the whole call (return -1), the members after it keep theirs;
//   - _partyMemberCopyLevelInfo: SPECIAL base and bonus and the skill points of the stage proto,
//     HP set to the (unchanged) maximum HP;
//   - partyMemberSupportsDisposition / …AreaAttackMode / …: the options party.txt lists.
// SPECIAL is critterGetStat's (clamped 1–10), the skills CE skillGetValue (skillcheck's
// ceSkillValue, src/autocheck/skillGraph.ts).
//
//   node tools/partycheck.mjs [--cases N] [--seed S] [--data DIR] [--map NAME] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice, seeded } from './combatcheck.mjs'
import { parseConfig } from './worldcheck.mjs'
import { randomBetween } from '../js/random.js'
import { ceSkillValue, CE_SKILLS } from '../js/autocheck/skillGraph.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const PARTY_MEMBER_MAX_LEVEL = 6 // party_member.cc
const SPECIAL = ['STR', 'PER', 'END', 'CHA', 'INT', 'AGI', 'LUK']
const PRO_SPECIAL = ['STR', 'PER', 'END', 'CHR', 'INT', 'AGI', 'LUK'] // proto/pro.json's names
export const OPTION_KEYS = [
    'area_attack_mode',
    'attack_who',
    'best_weapon',
    'chem_use',
    'distance',
    'run_away_mode',
    'disposition',
]

/** combat_ai.cc gAreaAttackModeKeys … gDispositionKeys, read from the CE source. */
export function readCeOptionKeys(combatAiCc) {
    const names = {
        area_attack_mode: 'gAreaAttackModeKeys',
        attack_who: 'gAttackWhoKeys',
        best_weapon: 'gBestWeaponKeys',
        chem_use: 'gChemUseKeys',
        distance: 'gDistanceModeKeys',
        run_away_mode: 'gRunAwayModeKeys',
        disposition: 'gDispositionKeys',
    }
    const out = {}
    for (const [key, name] of Object.entries(names)) {
        const m = new RegExp(`${name}\\[[A-Z_]+\\]\\s*=\\s*\\{([^}]*)\\}`).exec(combatAiCc)
        out[key] = m ? [...m[1].matchAll(/"([^"]*)"/g)].map((x) => x[1]) : []
    }
    return out
}

// C atoi
const atoi = (s) => {
    const m = /^[ \t]*([+-]?\d+)/.exec(s)
    return m ? Number(m[1]) : 0
}
// strParseStrFromList / strParseInt: the comma-separated tokens, spaces before each skipped
const tokens = (s) => {
    const out = []
    let p = 0
    while (p < s.length) {
        while (s[p] === ' ') p++
        let e = p
        while (e < s.length && s[e] !== ',') e++
        out.push(s.slice(p, e))
        p = e < s.length ? e + 1 : e
    }
    return out
}

/** party_member.cc partyMembersInit */
export function readCeParty(partyTxt, keys) {
    const cfg = parseConfig(partyTxt)
    const descs = []
    for (let n = 0; cfg.get('party member ' + n)?.has('party_member_pid'); n++) {
        const sec = cfg.get('party member ' + n)
        const d = { pid: atoi(sec.get('party_member_pid')), options: {}, levelMinimum: 0, levelUpEvery: 0, pids: [-1] }
        for (const key of OPTION_KEYS) {
            const list = keys[key]
            d.options[key] = list.map(() => false)
            if (!sec.has(key)) continue
            for (const t of tokens(sec.get(key).toLowerCase())) {
                const i = list.indexOf(t)
                if (i >= 0) d.options[key][i] = true // CE writes index -1 for an unknown one
            }
        }
        if (sec.has('level_up_every')) {
            d.levelUpEvery = atoi(sec.get('level_up_every'))
            if (sec.has('level_minimum')) d.levelMinimum = atoi(sec.get('level_minimum'))
            if (sec.has('level_pids')) {
                // gPartyMemberDescriptions is zeroed: past level_pids_num a pid is 0
                d.pids = new Array(PARTY_MEMBER_MAX_LEVEL).fill(0)
                d.num = 0
                for (const t of tokens(sec.get('level_pids'))) {
                    if (d.num >= PARTY_MEMBER_MAX_LEVEL) break
                    d.pids[d.num++] = atoi(t)
                }
            }
        }
        d.num ??= 0
        descs.push(d)
    }
    return descs
}

/** A stage proto's SPECIAL (base + bonus) and skill points, or null (protoGetProto fails). */
function stageOf(pid, critters) {
    const pro = critters.get(pid & 0xffffff)
    if (!pro || pid >>> 24 !== 1) return null
    const ex = pro.extra
    const skills = Object.fromEntries(
        CE_SKILLS.map(([name]) => [name, ex.skills?.[name === 'Melee Weapons' ? 'Melee' : name] ?? 0]),
    )
    return { special: PRO_SPECIAL.map((s) => (ex.baseStats?.[s] ?? 0) + (ex.bonusStats?.[s] ?? 0)), skills }
}

const clampSpecial = (v) => Math.max(1, Math.min(10, v))

/** The CE outcome of case `c`; `r.before` is DH2's state before the level-ups. */
export function expect(c, r, descs, critters) {
    const members = c.members.map((m, k) => ({ ...r.before[k], info: { ...m.info } }))
    seeded(c.seed)
    let memberIndex = -1 // CE: not reset between members
    for (let k = 1; k <= c.levelUps; k++) {
        const pcLevel = c.pcLevel + k
        for (let i = 0; i < c.members.length; i++) {
            const pid = c.members[i].pid
            // partyMemberGetDescription: index 1 on
            const desc = descs.findIndex((d, j) => j >= 1 && d.pid === pid)
            if (desc < 0) continue
            const d = descs[desc]
            if (d.levelUpEvery === 0) continue
            for (let j = 1; j < descs.length; j++) if (descs[j].pid === pid) memberIndex = j
            if (memberIndex === -1) continue
            if (pcLevel < d.levelMinimum) continue
            // the level-up info is CE's per memberIndex: the member's own here (party.txt pids are unique)
            const info = members[i].info
            if (info.level >= d.num) continue
            info.numLevelUps++
            const levelMod = info.numLevelUps % d.levelUpEvery
            if (info.isEarly !== 0) {
                if (levelMod === 0) info.isEarly = 0
                continue
            }
            if (levelMod !== 0 && randomBetween(0, 100) > Math.trunc((100 * levelMod) / d.levelUpEvery)) continue
            info.level++
            if (levelMod !== 0) info.isEarly = 1
            if (info.level >= PARTY_MEMBER_MAX_LEVEL) return { skip: 'level_pids[6] (past the array)' }
            const stagePid = d.pids[info.level]
            const stage = stagePid === -1 ? null : stageOf(stagePid, critters)
            if (!stage) {
                // _partyMemberCopyLevelInfo returns -1: so does _partyMemberIncLevels
                members[i].aborted = true
                break
            }
            const m = members[i]
            m.special = stage.special.map(clampSpecial)
            const stats = Object.fromEntries(SPECIAL.map((s, n) => [s, m.special[n]]))
            m.skills = CE_SKILLS.map(([name]) => ceSkillValue(name, { stats, points: stage.skills[name], dude: false }))
            m.hp = m.maxHp // Max HP is not copied (no critterUpdateDerivedStats)
        }
    }
    return { members }
}

export function makeCases(descs, n, seed) {
    const d = dice(seed)
    const levelled = descs.map((x, i) => ({ ...x, index: i })).filter((x, i) => i >= 1 && x.levelUpEvery > 0)
    const plain = descs.map((x, i) => ({ ...x, index: i })).filter((x, i) => i >= 1 && x.levelUpEvery === 0)
    const cases = []
    for (let i = 0; i < n; i++) {
        const pool = [...levelled, ...(d.chance(0.3) ? [d.pick(plain)] : [])]
        const count = d.int(1, Math.min(5, pool.length))
        const members = []
        while (members.length < count) {
            const m = d.pick(pool)
            if (members.some((x) => x.pid === m.pid)) continue
            const every = Math.max(1, m.levelUpEvery)
            const level = d.int(0, Math.max(0, m.num - 1))
            members.push({
                pid: m.pid,
                index: m.index,
                info: { level, numLevelUps: level * every + d.int(0, every - 1), isEarly: d.chance(0.3) ? 1 : 0 },
            })
        }
        cases.push({ seed: d.int(1, 2 ** 30), members, pcLevel: d.int(1, 25), levelUps: d.int(1, 12) })
    }
    return cases
}

export function compare(c, r, descs, critters) {
    if (r.error) {
        return [
            {
                key: 'error',
                text: `${r.error.split('\n').slice(0, 3).join(' | ')} — pids ${c.members.map((m) => m.pid)}`,
            },
        ]
    }
    const e = expect(c, r, descs, critters)
    if (e.skip) return []
    const out = []
    // the members as created: critterGetStat / skillGetValue of their own proto
    c.members.forEach((cm, k) => {
        const own = stageOf(cm.pid, critters)
        if (!own) return // the car trunk
        const special = own.special.map(clampSpecial)
        const stats = Object.fromEntries(SPECIAL.map((s, n) => [s, special[n]]))
        const skills = CE_SKILLS.map(([name]) => ceSkillValue(name, { stats, points: own.skills[name], dude: false }))
        const got = r.before[k]
        special.forEach((v, s) => {
            if (v !== got.special[s]) {
                out.push({
                    key: `created.${SPECIAL[s]}`,
                    text: `${SPECIAL[s]} as created: DH2 ${got.special[s]}, CE ${v} — pid ${cm.pid}`,
                })
            }
        })
        skills.forEach((v, s) => {
            if (v !== got.skills[s]) {
                out.push({
                    key: `created.${CE_SKILLS[s][0]}`,
                    text: `${CE_SKILLS[s][0]} as created: DH2 ${got.skills[s]}, CE ${v} — pid ${cm.pid}`,
                })
            }
        })
    })
    e.members.forEach((m, k) => {
        const got = r.after[k]
        const who = `pid ${c.members[k].pid} (seed ${c.seed}, PC ${c.pcLevel}+${c.levelUps}, start ${JSON.stringify(c.members[k].info)})`
        for (const f of ['level', 'numLevelUps', 'isEarly']) {
            if (m.info[f] !== got.info[f]) {
                const why = e.members.some((x) => x.aborted) ? ' [CE aborted the call]' : ''
                out.push({ key: `info.${f}${why}`, text: `${f}: DH2 ${got.info[f]}, CE ${m.info[f]} — ${who}` })
            }
        }
        if (m.info.level !== got.info.level) return // the stats follow the level
        m.special.forEach((v, s) => {
            if (v !== got.special[s])
                out.push({
                    key: `special.${SPECIAL[s]}`,
                    text: `${SPECIAL[s]}: DH2 ${got.special[s]}, CE ${v} — ${who}`,
                })
        })
        m.skills.forEach((v, s) => {
            if (v !== got.skills[s])
                out.push({
                    key: `skill.${CE_SKILLS[s][0]}`,
                    text: `${CE_SKILLS[s][0]}: DH2 ${got.skills[s]}, CE ${v} — ${who}`,
                })
        })
        if (m.maxHp !== got.maxHp) out.push({ key: 'maxHp', text: `Max HP: DH2 ${got.maxHp}, CE ${m.maxHp} — ${who}` })
        if (m.hp !== got.hp) out.push({ key: 'hp', text: `HP: DH2 ${got.hp}, CE ${m.hp} — ${who}` })
    })
    return out
}

/** CE partyMemberSupports*: the allowed options per companion against DH2's partyMemberSupports. */
export function compareSupports(descs, keys, dh2) {
    const out = []
    descs.forEach((d, i) => {
        if (i === 0) return // partyMemberGetDescription starts at 1
        for (const key of OPTION_KEYS) {
            const ce = keys[key].filter((_, n) => d.options[key][n])
            const got = dh2[d.pid]?.[key] ?? []
            if (JSON.stringify(ce) !== JSON.stringify(got)) {
                out.push({ key: `supports.${key}`, text: `${key} of pid ${d.pid}: DH2 [${got}], CE [${ce}]` })
            }
        }
    })
    return out
}

async function play(cases, map, descs, keys) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.PARTYCHECK_PORT || 8142)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, map, 'lua')
        const results = []
        for (let i = 0; i < cases.length; i += 200) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.partyTry(cs), cases.slice(i, i + 200)),
                180000,
                'partyTry',
            )
            for (const x of r) results.push({ ...x, case: x.case + i })
        }
        const supports = await session.page.evaluate(
            ([pids, options]) => window.dh2check.partySupports(pids, options),
            [descs.map((d) => d.pid), keys],
        )
        return { results, supports, pageErrors: session.errors }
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
    const n = Number(opt('--cases', 3000))
    const seed = Number(opt('--seed', 1))
    const data = opt('--data', dataDir(path.join(here, '..'), undefined))
    const ceDir = opt('--ce', path.join(data, 'raw', 'fallout2-ce', 'src'))
    const keys = readCeOptionKeys(fs.readFileSync(path.join(ceDir, 'combat_ai.cc'), 'utf8'))
    const descs = readCeParty(fs.readFileSync(path.join(data, 'data', 'data', 'party.txt'), 'utf8'), keys)
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    const critters = new Map(
        Object.values(pro.critters)
            .filter(Boolean)
            .map((p) => [p.pid & 0xffffff, p]),
    )
    const cases = makeCases(descs, n, seed)
    const t0 = Date.now()
    const { results, supports, pageErrors } = await play(cases, opt('--map', 'artemple'), descs, keys)
    const groups = new Map()
    let count = 0
    let skipped = 0
    const add = (f) => {
        count++
        if (!groups.has(f.key)) groups.set(f.key, [])
        groups.get(f.key).push(f)
    }
    for (const r of results) {
        if (!r.error && expect(cases[r.case], r, descs, critters).skip) skipped++
        compare(cases[r.case], r, descs, critters).forEach(add)
    }
    compareSupports(descs, keys, supports).forEach(add)
    const groupKeys = [...groups.keys()].sort()
    if (args.includes('--json'))
        console.log(
            JSON.stringify(
                groupKeys.map((k) => groups.get(k)),
                null,
                1,
            ),
        )
    else {
        for (const k of groupKeys) {
            const g = groups.get(k)
            console.log(`${k}: ${g.length}× — ${g[0].text}`)
            if (args.includes('--verbose')) for (const f of g.slice(1, 3)) console.log(`    ${f.text}`)
        }
    }
    if (pageErrors.length) console.log(`page errors: ${pageErrors.slice(0, 5).join(' | ')}`)
    console.log(
        `partycheck: ${results.filter((r) => !r.error).length}/${n} parties (seed ${seed}, ${skipped} CE-undefined ` +
            `skipped) and ${descs.length - 1} companions' options in ${Math.round((Date.now() - t0) / 1000)} s, ` +
            `${count} mismatches in ${groupKeys.length} groups`,
    )
    if (groupKeys.length) process.exitCode = 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => {
        console.error(e)
        process.exit(2)
    })
}
