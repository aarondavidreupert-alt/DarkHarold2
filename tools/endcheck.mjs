// Endgame checker (npm run endcheck): the victory slideshow and the death ending against CE.
// The reference parses data/data/endgame.txt and enddeath.txt as CE endgame.cc endgameEndingInit /
// endgameDeathEndingInit do (strtok on " \t,", a line whose first non-blank is '#' skipped, the
// voice-over name losing one trailing blank, an endgame.txt direction defaulting to 1) and compares
// DH2's lut/endgame.json and lut/enddeath.json with it. Then random cases (seeded, --cases N
// --seed S): the endgame GVARs at a value of the table or another, the world map areas the death
// table names known or not and visited or not, the player's level, MODOC_SHITTY_DEATH and the reason
// (death / timeout). dh2check.endTry (src/endcheck.ts) reports the slides and the death ending; the
// reference works them out:
//   - endgamePlaySlideshow: every entry whose GVAR equals its value, in order;
//   - endgameSetupDeathEnding: GVAR_MODOC_SHITTY_DEATH on a death forces entry 12; otherwise
//     endgameDeathEndingValidate (gvar < value, wmAreaIsKnown = state known and visitedState != 0,
//     the level), chance = randomBetween(0, total) and the walk whose index counts enabled entries
//     only but indexes the whole table.
//
// Usage: node tools/endcheck.mjs [--cases N] [--seed S] [--map M] [--json] [--verbose]
// Needs the extracted game data (local only, like npm run smoke).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice, seeded } from './combatcheck.mjs'
import { randomBetween } from '../js/random.js'

const here = path.dirname(fileURLToPath(import.meta.url))

/** The tokens of each data line, as CE's fileReadString + strtok(" \t,") loop sees them. */
export function ceLines(text) {
    const out = []
    for (const raw of text.split(/\n/)) {
        // dfile text mode drops the '\r'; fileReadString keeps the '\n', which strtok does not split on
        const str = raw.replace(/\r$/, '') + '\n'
        const ch = str.replace(/^\s+/, '')
        if (ch.startsWith('#')) continue
        const toks = ch.split(/[ \t,]+/).filter((t) => t.length)
        out.push(toks)
    }
    return out
}

/** The voice-over name: CE removes one trailing blank (the '\n' of the last token). */
function voice(tok) {
    return /\s$/.test(tok) ? tok.slice(0, -1) : tok
}

/** CE atoi: leading blanks, a sign, digits; anything else 0. */
export function atoi(s) {
    const m = /^\s*([+-]?\d+)/.exec(s)
    return m ? Number(m[1]) : 0
}

/** endgame.cc endgameEndingInit. */
export function parseEndgame(text) {
    const out = []
    for (const t of ceLines(text)) {
        if (t.length < 4) continue
        out.push({
            gvar: atoi(t[0]),
            value: atoi(t[1]),
            artNum: atoi(t[2]),
            voiceOverBaseName: voice(t[3]),
            direction: t.length > 4 ? atoi(t[4]) : 1,
        })
    }
    return out
}

/** endgame.cc endgameDeathEndingInit. */
export function parseEnddeath(text) {
    const out = []
    for (const t of ceLines(text)) {
        if (t.length < 7) continue
        out.push({
            gvar: atoi(t[0]),
            value: atoi(t[1]),
            worldAreaKnown: atoi(t[2]),
            worldAreaNotKnown: atoi(t[3]),
            minLevel: atoi(t[4]),
            percentage: atoi(t[5]),
            voiceOverBaseName: voice(t[6]),
        })
    }
    return out
}

const GVAR_MODOC_SHITTY_DEATH = 491

/** endgame.cc endgamePlaySlideshow: the voice-overs played. */
export function ceSlides(table, gvar) {
    return table.filter((e) => gvar(e.gvar) === e.value).map((e) => e.voiceOverBaseName)
}

/** worldmap.cc wmAreaIsKnown. */
function areaKnown(areas, id) {
    const a = areas.find((x) => x.id === id)
    return !!a && a.visited !== 0 && a.state
}

/** endgame.cc endgameSetupDeathEnding (+ endgameDeathEndingValidate); randomBetween seeded by the caller. */
export function ceDeath(table, gvar, areas, level, reason) {
    let percentage = 0
    const enabled = table.map((e) => {
        if (e.gvar !== -1 && gvar(e.gvar) >= e.value) return false
        if (e.worldAreaKnown !== -1 && !areaKnown(areas, e.worldAreaKnown)) return false
        if (e.worldAreaNotKnown !== -1 && areaKnown(areas, e.worldAreaNotKnown)) return false
        if (level < e.minLevel) return false
        percentage += e.percentage
        return true
    })
    let selected = 0
    if (reason === 0 && gvar(GVAR_MODOC_SHITTY_DEATH) !== 0) selected = 12
    else {
        const chance = randomBetween(0, percentage)
        let accum = 0
        for (let i = 0; i < table.length; i++) {
            if (!enabled[i]) continue
            accum += table[i].percentage
            if (accum >= chance) break
            selected++
        }
    }
    return 'narrator/' + table[selected].voiceOverBaseName
}

/** Random cases over the GVARs and areas the tables name. */
export function makeCases(endgame, enddeath, n, seed) {
    const r = dice(seed).next
    const pick = (a) => a[Math.floor(r() * a.length)]
    const gvars = [...new Set(endgame.map((e) => e.gvar))]
    const values = new Map(gvars.map((g) => [g, [...new Set(endgame.filter((e) => e.gvar === g).map((e) => e.value))]]))
    const areaIds = [...new Set(enddeath.flatMap((e) => [e.worldAreaKnown, e.worldAreaNotKnown]).filter((a) => a >= 0))]
    const cases = []
    for (let i = 0; i < n; i++) {
        const g = {}
        for (const gv of gvars) {
            const roll = r()
            g[gv] = roll < 0.6 ? pick(values.get(gv)) : roll < 0.8 ? 0 : Math.floor(r() * 20)
        }
        g[GVAR_MODOC_SHITTY_DEATH] = r() < 0.1 ? 1 : 0
        cases.push({
            gvars: g,
            areas: areaIds.map((id) => ({ id, state: r() < 0.5, visited: pick([0, 0, 1, 2]) })),
            level: r() < 0.3 ? 1 + Math.floor(r() * 9) : 1 + Math.floor(r() * 40),
            reason: r() < 0.8 ? 0 : 2,
            seed: 1 + Math.floor(r() * 0x7ffffffe),
        })
    }
    return cases
}

const fields = {
    endgame: ['gvar', 'value', 'artNum', 'voiceOverBaseName', 'direction'],
    enddeath: ['gvar', 'value', 'worldAreaKnown', 'worldAreaNotKnown', 'minLevel', 'percentage', 'voiceOverBaseName'],
}

/** DH2's converted table against CE's parse: a list of differences. */
export function compareTable(name, ce, dh2) {
    const out = []
    if (!Array.isArray(dh2)) return [{ key: `${name} table`, text: `lut/${name}.json missing` }]
    if (ce.length !== dh2.length) out.push({ key: `${name} table`, text: `DH2 ${dh2.length} entries, CE ${ce.length}` })
    for (let i = 0; i < Math.min(ce.length, dh2.length); i++) {
        for (const f of fields[name]) {
            // the direction only steers a panning slide (art 327)
            if (f === 'direction' && ce[i].artNum !== 327) continue
            if (ce[i][f] !== dh2[i][f]) {
                out.push({ key: `${name} ${f}`, text: `entry ${i}: DH2 ${dh2[i][f]}, CE ${ce[i][f]}` })
            }
        }
    }
    return out
}

/** One case's differences. */
export function compare(c, r, endgame, enddeath) {
    if (r.error) return [{ key: 'error', text: r.error.split('\n')[0] }]
    const gvar = (g) => c.gvars[g] ?? 0
    const out = []
    const slides = ceSlides(endgame, gvar)
    if (slides.join(' ') !== (r.slides ?? []).join(' ')) {
        out.push({ key: 'slides', text: `DH2 ${r.slides?.join(' ')}, CE ${slides.join(' ')}` })
    }
    if (r.level !== c.level) out.push({ key: 'level', text: `DH2 ${r.level}, case ${c.level}` })
    seeded(c.seed)
    const death = ceDeath(enddeath, gvar, r.areas, r.level, c.reason)
    if (death !== r.death) {
        const areas = r.areas.map((a) => `${a.id}:${a.state ? 'on' : 'off'}/${a.visited}`).join(' ')
        out.push({ key: 'death ending', text: `DH2 ${r.death}, CE ${death} (level ${r.level}, areas ${areas})` })
    }
    return out
}

async function play(cases, map) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.ENDCHECK_PORT || 8151)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, map, 'lua')
        const tables = await session.page.evaluate(() => window.dh2check.endTables())
        const results = []
        for (let i = 0; i < cases.length; i += 500) {
            const part = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.endTry(cs), cases.slice(i, i + 500)),
                120000,
                'endTry',
            )
            for (const r of part) results.push({ ...r, case: r.case + i })
        }
        return { tables, results, pageErrors: session.errors }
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
    const data = dataDir(path.join(here, '..'), undefined)
    const read = (f) => fs.readFileSync(path.join(data, 'data', 'data', f), 'latin1')
    const endgame = parseEndgame(read('endgame.txt'))
    const enddeath = parseEnddeath(read('enddeath.txt'))
    const cases = makeCases(endgame, enddeath, Number(opt('--cases', 3000)), Number(opt('--seed', 1)))
    const t0 = Date.now()
    const { tables, results, pageErrors } = await play(cases, opt('--map', 'artemple'))
    const groups = new Map()
    const add = (f) => {
        if (!groups.has(f.key)) groups.set(f.key, [])
        groups.get(f.key).push(f)
    }
    compareTable('endgame', endgame, tables.endgame).forEach(add)
    compareTable('enddeath', enddeath, tables.enddeath).forEach(add)
    for (const r of results) compare(cases[r.case], r, endgame, enddeath).forEach(add)
    const keys = [...groups.keys()].sort()
    let count = 0
    keys.forEach((k) => (count += groups.get(k).length))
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
            if (args.includes('--verbose')) for (const f of g.slice(1, 40)) console.log(`    ${f.text}`)
        }
    }
    if (pageErrors.length) console.log(`page errors: ${pageErrors.slice(0, 5).join(' | ')}`)
    console.log(
        `endcheck: ${endgame.length} slides, ${enddeath.length} death endings, ${results.length}/${cases.length} cases ` +
            `in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
    )
    if (count) process.exitCode = 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => {
        console.error(e)
        process.exit(2)
    })
}
