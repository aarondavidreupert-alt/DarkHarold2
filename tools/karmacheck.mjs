// Karma checker (npm run karmacheck): the character screen's karma folder against CE
// character_editor.cc characterEditorDrawKarmaFolder. The reference parses data/data/karmavar.txt and
// genrep.txt as CE karmaInit / genericReputationInit do (strtok on " \t,", '#' lines skipped, rows
// short of fields dropped, sorted by GVAR / by threshold high to low) and builds the folder:
//   - every karmavar entry in GVAR order: GVAR_PLAYER_REPUTATION as "Karma: N (title)" with the first
//     genrep threshold the karma reaches, the others (name) when their GVAR is not 0;
//   - "Reputation" and the town lines of gTownReputationEntries whose area is known (wmAreaIsKnown:
//     state known and visited), "map.msg 1500 + city: tier" (< -30 Vilified … >= 30 Idolized, with
//     card art and editor.msg 2000–2006 / + 100);
//   - "Addictions" and the addiction GVARs that are not 0 (editor.msg 1004 + i, art
//     gAddictionReputationFrmIds).
// Random cases (seeded, --cases N --seed S) set the karma near the genrep thresholds, the other karma
// GVARs, the town reputations near the tier limits, the addictions and the towns' state; dh2check.karmaTry
// (src/karmacheck.ts) reports DH2's lines and cards. Text comes from DH2's own editor.msg / map.msg
// (dh2check.karmaMessages), so the folder's logic is what is compared.
//
// Usage: node tools/karmacheck.mjs [--cases N] [--seed S] [--map M] [--json] [--verbose]
// Needs the extracted game data (local only, like npm run smoke).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { dice } from './combatcheck.mjs'
import { ceLines, atoi } from './endcheck.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

// character_editor.cc gTownReputationEntries { GVAR_TOWN_REP_*, CITY_* } (game_vars.h, worldmap.h)
export const TOWN_REPUTATION = [
    [47, 0],
    [48, 2],
    [49, 1],
    [50, 4],
    [51, 5],
    [52, 3],
    [53, 8],
    [54, 6],
    [55, 7],
    [56, 13],
    [57, 10],
    [59, 11],
    [61, 14],
    [63, 17],
    [64, 19],
    [65, 18],
    [66, 25],
    [294, 9],
    [308, 20],
]
// gAddictionReputationVars: NUKA_COLA, BUFF_OUT, MENTATS, PSYCHO, RADAWAY, ALCOHOL, ADDICT_JET, ADDICT_TRAGIC
export const ADDICTION_GVARS = [21, 22, 23, 24, 25, 26, 296, 295]
export const ADDICTION_FRM_IDS = [142, 126, 140, 144, 145, 52, 136, 149]

/** character_editor.cc karmaInit: [{gvar, art, name, description}] sorted by GVAR. */
export function parseKarmavar(text) {
    const out = []
    for (const t of ceLines(text)) {
        if (t.length < 4) continue
        out.push({ gvar: atoi(t[0]), art: atoi(t[1]), name: atoi(t[2]), description: atoi(t[3]) })
    }
    // qsort by gvar (no two entries share a GVAR in the shipped file)
    return out.sort((a, b) => a.gvar - b.gvar)
}

/** character_editor.cc genericReputationInit: [{threshold, name}] high → low. */
export function parseGenrep(text) {
    const out = []
    for (const t of ceLines(text)) {
        if (t.length < 2) continue
        out.push({ threshold: atoi(t[0]), name: atoi(t[1]) })
    }
    return out.sort((a, b) => b.threshold - a.threshold)
}

/** characterEditorDrawKarmaFolder's tier for a town reputation: [card art, editor.msg]. */
export function townTier(rep) {
    if (rep < -30) return [150, 2006]
    if (rep < -15) return [153, 2005]
    if (rep < 0) return [153, 2004]
    if (rep === 0) return [141, 2003]
    if (rep < 15) return [137, 2002]
    if (rep < 30) return [137, 2001]
    return [135, 2000]
}

/** characterEditorDrawKarmaFolder: the lines, each {kind, text, frmId, title, description}. */
export function ceKarmaFolder(karmavar, genrep, gvar, known, msg) {
    const e = (id) => msg.editor[id] ?? ''
    const lines = []
    const line = (kind, text, frmId, title, description) => lines.push({ kind, text, frmId, title, description })
    for (const k of karmavar) {
        if (k.gvar === 0) {
            const karma = gvar(0)
            const rep = genrep.find((r) => karma >= r.threshold)
            if (rep) line('string', `${e(125)}: ${karma} (${e(rep.name)})`, k.art, e(125), e(k.description))
        } else if (gvar(k.gvar) !== 0) {
            line('string', e(k.name), k.art, e(k.name), e(k.description))
        }
    }
    let heading = false
    for (const [g, city] of TOWN_REPUTATION) {
        if (!known(city)) continue
        if (!heading) {
            line('heading', e(4000), 48, e(4000), e(4100))
            heading = true
        }
        const [frm, id] = townTier(gvar(g))
        line('string', `${msg.map[1500 + city] ?? ''}: ${e(id)}`, frm, e(id), e(id + 100))
    }
    heading = false
    ADDICTION_GVARS.forEach((g, i) => {
        if (gvar(g) === 0) return
        if (!heading) {
            line('heading', e(4001), 53, e(4001), e(4101))
            heading = true
        }
        line('string', e(1004 + i), ADDICTION_FRM_IDS[i], e(1004 + i), e(1104 + i))
    })
    return lines
}

/** Random cases. */
export function makeCases(karmavar, genrep, n, seed) {
    const r = dice(seed)
    const karmaValues = genrep
        .flatMap((g) => [g.threshold - 1, g.threshold, g.threshold + 1])
        .filter((v) => Math.abs(v) < 1e9)
    const towns = [-31, -30, -16, -15, -1, 0, 1, 14, 15, 29, 30, 100, -100]
    const cases = []
    for (let i = 0; i < n; i++) {
        const gvars = {}
        gvars[0] = r.chance(0.7) ? r.pick(karmaValues) : r.int(-3000, 3000)
        for (const k of karmavar) if (k.gvar !== 0) gvars[k.gvar] = r.chance(0.3) ? r.int(1, 3) : 0
        for (const [g] of TOWN_REPUTATION) gvars[g] = r.chance(0.8) ? r.pick(towns) : r.int(-60, 60)
        for (const g of ADDICTION_GVARS) gvars[g] = r.chance(0.2) ? 1 : 0
        const areas = TOWN_REPUTATION.map(([, city]) => ({
            id: city,
            state: r.chance(0.6),
            visited: r.pick([0, 1, 2, 2]),
        }))
        cases.push({ gvars, areas })
    }
    return cases
}

/** One case's differences. */
export function compare(c, r, karmavar, genrep, msg) {
    if (r.error) return [{ key: 'error', text: r.error.split('\n')[0] }]
    const gvar = (g) => c.gvars[g] ?? 0
    const known = (id) => c.areas.some((a) => a.id === id && a.state && a.visited !== 0)
    const want = ceKarmaFolder(karmavar, genrep, gvar, known, msg)
    const got = r.lines ?? []
    const out = []
    const show = (l) => (l ? `${l.kind} "${l.text}" [${l.frmId}]` : '-')
    for (let i = 0; i < Math.max(want.length, got.length); i++) {
        const w = want[i]
        const g = got[i]
        const same =
            w &&
            g &&
            w.kind === g.kind &&
            w.text === g.text &&
            w.frmId === g.frmId &&
            w.title === g.title &&
            w.description === g.description
        if (!same) {
            out.push({
                key: w && g && w.text === g.text ? 'card' : 'line',
                text: `line ${i}: DH2 ${show(g)}, CE ${show(w)}`,
            })
            break
        }
    }
    return out
}

async function play(cases, map, editorIds, mapIds) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.KARMACHECK_PORT || 8152)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, map, 'lua')
        const msg = await session.page.evaluate((a) => window.dh2check.karmaMessages(a.e, a.m), {
            e: editorIds,
            m: mapIds,
        })
        const results = []
        for (let i = 0; i < cases.length; i += 500) {
            const part = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.karmaTry(cs), cases.slice(i, i + 500)),
                120000,
                'karmaTry',
            )
            for (const r of part) results.push({ ...r, case: r.case + i })
        }
        return { msg, results, pageErrors: session.errors }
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
    const karmavar = parseKarmavar(read('karmavar.txt'))
    const genrep = parseGenrep(read('genrep.txt'))
    const cases = makeCases(karmavar, genrep, Number(opt('--cases', 3000)), Number(opt('--seed', 1)))
    const editorIds = [125, 4000, 4100, 4001, 4101]
    for (const k of karmavar) editorIds.push(k.name, k.description)
    for (const g of genrep) editorIds.push(g.name)
    for (let id = 2000; id <= 2006; id++) editorIds.push(id, id + 100)
    for (let i = 0; i < 8; i++) editorIds.push(1004 + i, 1104 + i)
    const mapIds = TOWN_REPUTATION.map(([, city]) => 1500 + city)
    const t0 = Date.now()
    const { msg, results, pageErrors } = await play(cases, opt('--map', 'artemple'), editorIds, mapIds)
    const groups = new Map()
    for (const r of results) {
        for (const f of compare(cases[r.case], r, karmavar, genrep, msg)) {
            if (!groups.has(f.key)) groups.set(f.key, [])
            groups.get(f.key).push(f)
        }
    }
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
        `karmacheck: ${karmavar.length} karma entries, ${genrep.length} titles, ${results.length}/${cases.length} cases ` +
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
