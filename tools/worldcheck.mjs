// npm run worldcheck — world map random encounters against fallout2-ce. Seeded cases (position,
// time of day, difficulty, luck, level, the Explorer / Ranger / Scout perks, Outdoorsman, a motion
// sensor, the car, the GVARs of the table conditions, spent counters) go through DH2's
// rndEncounterOccurred in the page (src/worldcheck.ts); the expected result comes from an
// independent port of CE worldmap.cc:
//   - wmConfigInit / wmReadEncounterType / wmParseEncounterTableIndex / wmParseEncounterSubEncStr /
//     wmParseConditional / wmParseSubConditional / wmParseConditionalEval / wmParseSubTileInfo and
//     string_parsers.cc (strParseIntWithKey, strParseStrFromFunc, strParseStrFromList), read the C
//     way (one cursor over the line), so a parse quirk of CE's is a quirk here too;
//   - wmRndEncounterOccurred (day part, frequency ± difficulty, the roll, the car, detection),
//     wmRndEncounterPick (conditions, counters, luck / perks / difficulty, the map),
//     wmEvalConditional / wmEvalSubConditional, wmFindCurSubTileFromPos.
// The random draws are DH2's generator seeded the same way (js/random.js, CE randomBetween).
//
//   node tools/worldcheck.mjs [--cases N] [--seed S] [--data DIR] [--map NAME] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice, seeded } from './combatcheck.mjs'
import { parseMapsTxt } from './exitcheck.mjs'
import { randomBetween } from '../js/random.js'

const here = path.dirname(fileURLToPath(import.meta.url))

// CE worldmap.cc
const FREQ_STRS = ['none', 'rare', 'uncommon', 'common', 'frequent', 'forced'] // wmFreqStrs
const OP_STRS = ['_', '==', '!=', '<', '>'] // wmConditionalOpStrs
const WM_TILE_WIDTH = 350
const WM_TILE_HEIGHT = 300
const WM_SUBTILE_SIZE = 50
const DAY_PART_CAR_MODIFIERS = [40, 30, 0] // gDayPartEncounterFrequencyModifiers
const MAP_IN_GAME_MOVIE1 = 149
const TICKS_PER_DAY = 864000

/** CE config.cc: sections and keys (case ignored), the value after '=' up to a ';', trimmed. */
export function parseConfig(text) {
    const out = new Map()
    let cur = null
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.replace(/;.*$/, '').trim()
        const head = /^\[(.*)\]$/.exec(line)
        if (head) {
            cur = new Map()
            out.set(head[1].trim().toLowerCase(), cur)
            continue
        }
        const eq = line.indexOf('=')
        if (!cur || eq < 0) continue
        cur.set(line.slice(0, eq).trim().toLowerCase(), line.slice(eq + 1).trim())
    }
    return out
}

// C atoi
function atoi(s) {
    const m = /^[ \t]*([+-]?\d+)/.exec(s)
    return m ? Number(m[1]) : 0
}
const strspn = (s, at, set) => {
    let i = at
    while (i < s.length && set.includes(s[i])) i++
    return i - at
}
const strcspn = (s, at, set, end = s.length) => {
    let i = at
    while (i < end && !set.includes(s[i])) i++
    return i - at
}

// One C string with a cursor (`p`, null = the C nullptr), the line lower-cased (string_parsers.cc
// lower-cases what it reads; the first call reads the whole line).
class CStr {
    constructor(s) {
        this.s = s.toLowerCase()
        this.p = 0
    }
    // strParseIntWithKey(&p, key, &value, ":") → value or undefined
    intWithKey(key) {
        const s = this.s
        if (this.p === null || this.p >= s.length) return undefined
        if (s[this.p] === ',') this.p++
        const v1 = strspn(s, this.p, ' ')
        const str = this.p + v1
        const v2 = strcspn(s, str, ',')
        const seg = s.slice(str, str + v2)
        const v4 = strcspn(seg, 0, ':')
        let value
        if (seg.slice(0, v4) === key) {
            this.p += v1 + v2
            value = atoi(s.slice(str + v4 + 1))
        }
        if (s[this.p] === ',') this.p++
        return value
    }
    // strParseStrFromFunc / strParseStrFromList over [p, end): the token, the cursor after its comma
    token(end = this.s.length) {
        const s = this.s
        const v1 = strspn(s, this.p, ' ')
        const str = this.p + v1
        const v2 = strcspn(s, str, ',', end)
        this.p = str + v2
        if (this.p < end) this.p++
        return s.slice(str, str + v2)
    }
}

// wmParseEncounterSubEncStr: false when it fails (CE returns -1: the caller stops the line).
// `isType(name)`: wmParseFindSubEncTypeMatch ("player" or an [Encounter: name] section).
function parseSubEnc(c, isType) {
    const s = c.s
    if (c.p === null || !s.startsWith('enc:', c.p)) return false
    let p = c.p + 4
    const comma = s.indexOf(',', p)
    const segEnd = comma >= 0 ? comma : s.length
    c.p = comma >= 0 ? comma + 1 : null
    while (p !== null) {
        if (s[p] === '(') {
            p++
            while (p < segEnd && s[p] !== '-') p++
            if (s[p] === '-') p++
            while (p < segEnd && s[p] !== ')') p++
            if (s[p] === ')') p++
        }
        while (p < segEnd && s[p] === ' ') p++
        let end = p
        while (end < segEnd && s[end] !== ' ') end++
        const sub = new CStr('')
        sub.s = s
        sub.p = p
        if (!isType(sub.token(end))) return false
        p = sub.p
        if (p < segEnd && s[p] === ' ') p++
        end = p
        while (end < segEnd && s[end] !== ' ') end++
        if (p < end) p = end // strParseStrFromList: the situation
        while (p < segEnd && s[p] === ' ') p++
        if (p >= segEnd) p = null
    }
    return true
}

// wmParseConditionalEval: the operator index, the cursor past it and its spaces (-1: none)
function parseOp(s, p) {
    const op = OP_STRS.findIndex((o) => s.startsWith(o, p))
    if (op < 0) return null
    p += OP_STRS[op].length
    while (s[p] === ' ') p++
    return { op, p }
}

// wmParseSubConditional → { type, op, param, value } (null: CE -1, cursor unchanged)
function parseSubCond(c) {
    const s = c.s
    if (c.p === null || c.p >= s.length) return null
    if (s[c.p] === ',') c.p++
    let p = c.p + strspn(s, c.p, ' ')
    const commaPos = strcspn(s, p, ',')
    const parenPos = strcspn(s, p, '(', p + commaPos)
    if (!s.slice(p, p + parenPos).startsWith('if')) return null
    p += parenPos + 1
    const skipPast = (ch) => {
        const i = s.indexOf(ch, p)
        if (i >= 0) p = i + 1
    }
    if (s.startsWith('rand(', p)) {
        p += 5
        const param = atoi(s.slice(p))
        skipPast(')')
        skipPast(')')
        skipPast(',')
        c.p = p
        return { type: 'rand', op: 0, param, value: 0 }
    }
    const kinds = [
        ['global(', 'global'],
        ['player(level)', 'player'],
        ['days_played', 'days'],
        ['time_of_day', 'time'],
        ['enctr(num_critters)', 'critters'],
    ]
    const kind = kinds.find(([k]) => s.startsWith(k, p))
    if (!kind) {
        c.p = p
        return { type: 'none', op: 0, param: 0, value: 0 }
    }
    p += kind[0].length
    let param = 0
    if (kind[1] === 'global') {
        param = atoi(s.slice(p))
        skipPast(')')
    }
    while (s[p] === ' ') p++
    const o = parseOp(s, p)
    if (!o) return null
    p = o.p
    const value = atoi(s.slice(p))
    skipPast(')')
    skipPast(',')
    c.p = p
    return { type: kind[1], op: o.op, param, value }
}

// wmParseConditional: up to 3 entries; the logical operator is stored before the next parse
function parseCond(c) {
    const cond = { entries: [], logic: [] }
    while (cond.entries.length < 3) {
        const e = parseSubCond(c)
        if (!e) break
        cond.entries.push(e)
        const a = c.s.indexOf('and', c.p)
        if (a >= 0) {
            c.p = a + 3
            cond.logic[cond.entries.length - 1] = 'and'
            continue
        }
        const o = c.s.indexOf('or', c.p)
        if (o >= 0) {
            c.p = o + 2
            cond.logic[cond.entries.length - 1] = 'or'
            continue
        }
        break
    }
    return cond
}

// wmParseEncounterTableIndex
export function parseTableEntry(line, mapIdx, isType) {
    const e = { chance: 0, counter: -1, special: false, map: -1, cond: { entries: [], logic: [] } }
    const c = new CStr(line)
    while (c.p !== null && c.p < c.s.length) {
        const chance = c.intWithKey('chance')
        if (chance !== undefined) e.chance = chance
        const counter = c.intWithKey('counter')
        if (counter !== undefined) e.counter = counter
        if (c.p !== null && c.s.indexOf('special', c.p) >= 0) {
            e.special = true
            c.p += 7
            if (c.p < c.s.length) c.p++
        }
        if (c.p !== null) {
            const m = c.s.indexOf('map:', c.p)
            if (m >= 0) {
                c.p = m + 4
                e.map = mapIdx(c.token())
            }
        }
        if (!parseSubEnc(c, isType)) break
        if (c.p !== null) {
            const sc = c.s.indexOf('scenery:', c.p)
            if (sc >= 0) {
                c.p = sc + 8
                c.token()
            }
        }
        const cond = parseCond(c)
        for (const [i, x] of cond.entries.entries()) {
            e.cond.logic[e.cond.entries.length] = cond.logic[i]
            e.cond.entries.push(x)
        }
    }
    return e
}

/** worldmap.txt (+ maps.txt) the way CE's wmConfigInit reads it. */
// worldmap.cc wmFillStrs (SUBTILE_FILL_NONE .. SUBTILE_FILL_SE)
export const FILL_STRS = ['no_fill', 'fill_n', 'fill_s', 'fill_e', 'fill_w', 'fill_nw', 'fill_ne', 'fill_sw', 'fill_se']

export function readCeWorld(worldmapTxt, mapsTxt) {
    const cfg = parseConfig(worldmapTxt)
    const maps = parseMapsTxt(mapsTxt)
    const mapIdx = (name) => maps.findIndex((m) => m && m.lookup.toLowerCase() === name.toLowerCase())
    const isType = (name) => name === 'player' || cfg.has('encounter: ' + name)
    const data = cfg.get('data') ?? new Map()
    const freq = FREQ_STRS.map((f) => atoi(data.get(f) ?? '0'))
    const terrains = (data.get('terrain_types') ?? '')
        .split(',')
        .filter((t) => t.trim())
        .map((t) => {
            // wmParseTerrainTypes: the name up to ':', the difficulty atoi after it
            const name = t.split(':')[0].trim().toLowerCase()
            const difficulty = t.includes(':') ? atoi(t.slice(t.indexOf(':') + 1)) : 0
            const rnd = cfg.get('random maps: ' + name)
            const list = []
            for (let n = 0; rnd?.has('map_' + String(n).padStart(2, '0')); n++) {
                list.push(mapIdx(rnd.get('map_' + String(n).padStart(2, '0'))))
            }
            return { name, maps: list, difficulty }
        })
    const tables = []
    for (let n = 0; cfg.has('encounter table ' + n); n++) {
        const sec = cfg.get('encounter table ' + n)
        const t = { name: (sec.get('lookup_name') ?? '').toLowerCase(), maps: [], entries: [] }
        const mc = new CStr(sec.get('maps') ?? '')
        while (mc.p < mc.s.length && t.maps.length < 6) {
            const id = mapIdx(mc.token())
            if (id < 0) break
            t.maps.push(id)
        }
        for (let k = 0; sec.has('enc_' + String(k).padStart(2, '0')) && k < 40; k++) {
            t.entries.push(parseTableEntry(sec.get('enc_' + String(k).padStart(2, '0')), mapIdx, isType))
        }
        tables.push(t)
    }
    const horiz = atoi(cfg.get('tile data')?.get('num_horizontal_tiles') ?? '0')
    const tiles = []
    for (let n = 0; cfg.has('tile ' + n); n++) {
        const sec = cfg.get('tile ' + n)
        const tile = {
            difficulty: atoi(sec.get('encounter_difficulty') ?? '0'),
            walkMask: (sec.get('walk_mask_name') ?? '').trim() || null,
            subtiles: [],
        }
        for (let column = 0; column < 6; column++) {
            tile.subtiles[column] = []
            for (let row = 0; row < 7; row++) {
                const c = new CStr(sec.get(`${row}_${column}`) ?? '')
                const name = c.token()
                const terrain = terrains.findIndex((t) => t.name === name)
                const fill = FILL_STRS.indexOf(c.token())
                const chance = [0, 1, 2].map(() => FREQ_STRS.indexOf(c.token()))
                const type = c.token()
                tile.subtiles[column][row] = { terrain, fill, chance, table: tables.findIndex((t) => t.name === type) }
            }
        }
        tiles.push(tile)
    }
    return { freq, terrains, tables, tiles, horiz }
}

// wmEvalSubConditional
function evalSub(a, op, b) {
    return op === 1 ? a === b : op === 2 ? a !== b : op === 3 ? a < b : op === 4 ? a > b : false
}

// wmEvalConditional: the last entry decides, a failing entry before an AND stops
export function evalCond(cond, env) {
    let matches = true
    for (let i = 0; i < cond.entries.length; i++) {
        const e = cond.entries[i]
        matches = true
        if (e.type === 'global') matches = evalSub(env.gvar(e.param), e.op, e.value)
        else if (e.type === 'rand') matches = !(randomBetween(0, 100) > e.param)
        else if (e.type === 'player') matches = evalSub(env.level, e.op, e.value)
        else if (e.type === 'days') matches = evalSub(Math.trunc(env.ticks / TICKS_PER_DAY), e.op, e.value)
        else if (e.type === 'time') matches = evalSub(Math.trunc(env.hour / 100), e.op, e.value)
        if (!matches && cond.logic[i] === 'and') break
    }
    return matches
}

function gameTimeHour(ticks) {
    // scripts.cc gameTimeGetHour
    return 100 * (Math.trunc(Math.trunc(ticks / 600) / 60) % 24) + (Math.trunc(ticks / 600) % 60)
}

/** The CE outcome of case `c` (page `r` gives inArea and the dude's getSkill / getStat values). */
export function expect(c, r, ce) {
    const none = { mapId: null, blink: null, detected: false, xp: 0, counters: [] }
    if (r.inArea) return none
    if (c.horrigan && Math.trunc(c.ticks / TICKS_PER_DAY) > 35) {
        return { ...none, mapId: MAP_IN_GAME_MOVIE1, blink: 'special' }
    }
    seeded(c.seed)
    const hour = gameTimeHour(c.ticks)
    const dayPart = hour >= 1800 || hour < 600 ? 2 : hour >= 1200 ? 1 : 0
    // wmFindCurSubTileFromPos
    const tile = ce.tiles[Math.trunc(c.y / WM_TILE_HEIGHT) * ce.horiz + (Math.trunc(c.x / WM_TILE_WIDTH) % ce.horiz)]
    const sub =
        tile.subtiles[Math.trunc((c.y % WM_TILE_HEIGHT) / WM_SUBTILE_SIZE)][
            Math.trunc((c.x % WM_TILE_WIDTH) / WM_SUBTILE_SIZE)
        ]
    let frequency = ce.freq[sub.chance[dayPart]] ?? 0
    if (frequency > 0 && frequency < 100) {
        const modifier = Math.trunc(frequency / 15)
        if (c.difficulty === 0) frequency -= modifier
        else if (c.difficulty === 2) frequency += modifier
    }
    const chance = randomBetween(0, 100)
    if (chance >= frequency) return none

    // wmRndEncounterPick
    const table = ce.tables[sub.table]
    const counters = table.entries.map((e, i) => (c.spent.some(([t, k]) => t === sub.table && k === i) ? 0 : e.counter))
    const env = { gvar: (g) => c.gvars[g] ?? 0, level: r.level, ticks: c.ticks, hour }
    const candidates = []
    let total = 0
    table.entries.forEach((e, i) => {
        let selected = evalCond(e.cond, env)
        if (counters[i] === 0) selected = false
        if (selected) {
            candidates.push(i)
            total += e.chance
        }
    })
    if (!candidates.length) return { skip: 'no candidate (CE reads candidates[-1])' }
    let roll = randomBetween(0, total) + (r.luk - 5)
    if (c.perks.includes('Explorer')) roll += 2
    if (c.perks.includes('Ranger')) roll += 1
    if (c.perks.includes('Scout')) roll += 1
    if (c.difficulty === 0) roll = Math.min(roll + 5, total)
    else if (c.difficulty === 2) roll = Math.max(roll - 5, 0)
    let index = 0
    for (; index < candidates.length; index++) {
        const e = table.entries[candidates[index]]
        if (roll < e.chance) break
        roll -= e.chance
    }
    if (index === candidates.length) index = candidates.length - 1
    const entryId = candidates[index]
    const entry = table.entries[entryId]
    const changed = []
    if (counters[entryId] > 0) changed.push([sub.table, entryId, counters[entryId] - 1])
    let mapId
    if (entry.map === -1) {
        const list = table.maps.length > 0 ? table.maps : (ce.terrains[sub.terrain]?.maps ?? [])
        if (!list.length) return { skip: 'no random map (CE randomBetween(0, -1))' }
        mapId = list[randomBetween(0, list.length - 1)]
    } else {
        mapId = entry.map
    }

    if (c.car) frequency -= DAY_PART_CAR_MODIFIERS[dayPart]
    let detected = false
    let xp = 0
    if (frequency > chance) {
        let outdoorsman = r.outdoorsman + (c.sensor ? 20 : 0)
        if (outdoorsman > 95) outdoorsman = 95
        outdoorsman += tile.difficulty
        if (randomBetween(1, 100) < outdoorsman) {
            detected = true
            xp = Math.max(0, 100 - outdoorsman)
        }
    } else {
        detected = true
    }
    return { mapId, blink: entry.special ? 'special' : 'random', detected, xp, counters: changed }
}

/** The GVARs the table conditions read, with the values they compare against. */
function conditionGvars(ce) {
    const out = new Map()
    for (const t of ce.tables) {
        for (const e of t.entries) {
            for (const x of e.cond.entries) {
                if (x.type !== 'global') continue
                if (!out.has(x.param)) out.set(x.param, new Set([0]))
                for (const v of [x.value - 1, x.value, x.value + 1]) out.get(x.param).add(v)
            }
        }
    }
    return [...out].map(([g, vs]) => [g, [...vs]])
}

export function makeCases(ce, n, seed) {
    const d = dice(seed)
    const rnd = d.int
    const pick = d.pick
    const gvars = conditionGvars(ce)
    const counted = []
    ce.tables.forEach((t, ti) => t.entries.forEach((e, ei) => e.counter > 0 && counted.push([ti, ei])))
    const cases = []
    for (let i = 0; i < n; i++) {
        cases.push({
            seed: rnd(1, 2 ** 30),
            x: rnd(3, WM_TILE_WIDTH * ce.horiz - 1),
            y: rnd(3, WM_TILE_HEIGHT * Math.trunc(ce.tiles.length / ce.horiz) - 1),
            ticks: rnd(0, 60) * TICKS_PER_DAY + rnd(0, TICKS_PER_DAY - 1),
            difficulty: rnd(0, 2),
            luk: rnd(1, 10),
            level: rnd(1, 30),
            perks: ['Explorer', 'Ranger', 'Scout'].filter(() => rnd(0, 3) === 0),
            outdoorsman: rnd(0, 150),
            sensor: rnd(0, 2) === 0,
            car: rnd(0, 2) === 0,
            gvars: Object.fromEntries(gvars.map(([g, vs]) => [g, pick(vs)])),
            spent: counted.filter(() => rnd(0, 2) === 0),
            horrigan: rnd(0, 19) === 0,
        })
    }
    return cases
}

export function compare(c, r, ce) {
    if (r.error) return [{ key: 'error', text: r.error.split('\n')[0] }]
    const e = expect(c, r, ce)
    if (e.skip) return []
    const out = []
    const where = `at ${c.x},${c.y} t=${c.ticks} seed ${c.seed}`
    for (const k of ['mapId', 'blink', 'detected', 'xp']) {
        if (e[k] !== r[k]) out.push({ key: k, text: `${k}: DH2 ${r[k]}, CE ${e[k]} (${where})` })
    }
    if (JSON.stringify(e.counters) !== JSON.stringify(r.counters)) {
        out.push({
            key: 'counters',
            text: `counters: DH2 ${JSON.stringify(r.counters)}, CE ${JSON.stringify(e.counters)} (${where})`,
        })
    }
    return out
}

async function play(cases, map) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.WORLDCHECK_PORT || 8140)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, map, 'lua')
        const results = []
        for (let i = 0; i < cases.length; i += 250) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.worldTry(cs), cases.slice(i, i + 250)),
                180000,
                'worldTry',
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
    const n = Number(opt('--cases', 5000))
    const seed = Number(opt('--seed', 1))
    const data = opt('--data', dataDir(path.join(here, '..'), undefined))
    const read = (f) => fs.readFileSync(path.join(data, 'data', 'data', f), 'utf8')
    const ce = readCeWorld(read('worldmap.txt'), read('maps.txt'))
    const cases = makeCases(ce, n, seed)
    const t0 = Date.now()
    const { results, pageErrors } = await play(cases, opt('--map', 'artemple'))
    const groups = new Map()
    let count = 0
    let rolled = 0
    let skipped = 0
    for (const r of results) {
        if (r.mapId !== null && r.mapId !== undefined) rolled++
        if (!r.error && expect(cases[r.case], r, ce).skip) skipped++
        for (const f of compare(cases[r.case], r, ce)) {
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
            if (args.includes('--verbose')) for (const f of g.slice(1, 3)) console.log(`    ${f.text}`)
        }
    }
    if (pageErrors.length) console.log(`page errors: ${pageErrors.slice(0, 5).join(' | ')}`)
    console.log(
        `worldcheck: ${results.filter((r) => !r.error).length}/${n} rolls (seed ${seed}, ${rolled} encounters, ` +
            `${skipped} CE-undefined skipped) in ${Math.round((Date.now() - t0) / 1000)} s, ` +
            `${count} mismatches in ${keys.length} groups`,
    )
    if (keys.length) process.exitCode = 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => {
        console.error(e)
        process.exit(2)
    })
}
