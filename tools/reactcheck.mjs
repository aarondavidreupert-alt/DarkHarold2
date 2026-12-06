// Dialogue reaction checker (npm run reactcheck): the engine's part of NPC reactions against CE.
//   - interpreter_extra.cc _op_giq_option: intelligence = INT + Smooth Talker rank; an IQ test iq < 0
//     hides the option when -intelligence < iq, iq >= 0 when intelligence < iq;
//   - reaction.cc reactionTranslateValue as opStartGameDialog's head fidget: > 10 good, > -10 neutral,
//     else bad;
//   - game_dialog.cc _talk_to_critter_reacts: from each fidget, GAME_DIALOG_REACTION_GOOD (a1 = -1) and
//     _BAD (a1 = 1) play a transition and set the next fidget, NEUTRAL (0) and anything else nothing.
// Every INT 1–10 × Smooth Talker 0–3 × IQ test −12…12, the reactions −100…100 and every fidget × a1
// −3…3 (all combinations, no random cases); dh2check.reactTry (src/reactcheck.ts) runs the real opcode
// and the talking head's decision functions.
//
// Usage: node tools/reactcheck.mjs [--map M] [--json] [--verbose]
// Needs the extracted game data (local only, like npm run smoke).
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

// talkingHead.ts / game_dialog.cc: HEAD_ANIMATION_* and FIDGET_*
const VERY_GOOD = 0
const GOOD = 1
const GOOD_TO_NEUTRAL = 2
const NEUTRAL_TO_GOOD = 3
const NEUTRAL = 4
const NEUTRAL_TO_BAD = 5
const BAD_TO_NEUTRAL = 6
const BAD = 7
const VERY_BAD = 8

/** _op_giq_option: is the option added? */
export function ceGiqShown(int, smooth, iq) {
    const intelligence = int + smooth
    if (iq < 0) return !(-intelligence < iq)
    return !(intelligence < iq)
}

/** reactionTranslateValue → the head's fidget. */
export function ceFidget(value) {
    if (value > 10) return GOOD
    if (value > -10) return NEUTRAL
    return BAD
}

/** _talk_to_critter_reacts: [transition, next fidget] or null. */
export function ceReact(fidget, a1) {
    const v3 = a1 + 50
    if (v3 === 49) {
        if (fidget === GOOD) return [VERY_GOOD, GOOD]
        if (fidget === NEUTRAL) return [NEUTRAL_TO_GOOD, GOOD]
        if (fidget === BAD) return [BAD_TO_NEUTRAL, NEUTRAL]
    } else if (v3 === 51) {
        if (fidget === GOOD) return [GOOD_TO_NEUTRAL, NEUTRAL]
        if (fidget === NEUTRAL) return [NEUTRAL_TO_BAD, BAD]
        if (fidget === BAD) return [VERY_BAD, BAD]
    }
    return null
}

export function makeCases() {
    const cases = []
    for (let int = 1; int <= 10; int++)
        for (let smooth = 0; smooth <= 3; smooth++)
            for (let iq = -12; iq <= 12; iq++) cases.push({ kind: 'giq', int, smooth, iq })
    for (let value = -100; value <= 100; value++) cases.push({ kind: 'mood', value })
    for (const fidget of [GOOD, NEUTRAL, BAD, 0, 3])
        for (let a1 = -3; a1 <= 3; a1++) cases.push({ kind: 'react', fidget, a1 })
    return cases
}

export function compare(c, r) {
    if (r.error) return [{ key: 'error', text: r.error.split('\n')[0] }]
    if (c.kind === 'giq') {
        if (r.int !== c.int || r.smooth !== c.smooth) {
            return [
                { key: 'giq set-up', text: `INT ${r.int} / Smooth Talker ${r.smooth}, case ${c.int} / ${c.smooth}` },
            ]
        }
        const want = ceGiqShown(c.int, c.smooth, c.iq)
        return want === r.shown
            ? []
            : [{ key: 'giq_option', text: `INT ${c.int} + ${c.smooth}, iq ${c.iq}: DH2 ${r.shown}, CE ${want}` }]
    }
    if (c.kind === 'mood') {
        const want = ceFidget(c.value)
        return want === r.fidget
            ? []
            : [{ key: 'head fidget', text: `reaction ${c.value}: DH2 ${r.fidget}, CE ${want}` }]
    }
    const want = ceReact(c.fidget, c.a1)
    return JSON.stringify(want) === JSON.stringify(r.transition)
        ? []
        : [
              {
                  key: 'head reaction',
                  text: `fidget ${c.fidget}, a1 ${c.a1}: DH2 ${JSON.stringify(r.transition)}, CE ${JSON.stringify(want)}`,
              },
          ]
}

async function play(cases, map) {
    const { startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const root = path.join(here, '..')
    const port = Number(process.env.REACTCHECK_PORT || 8153)
    const server = await startServer(root, dataDir(root, undefined), port)
    let session = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, map, 'lua')
        const results = await withTimeout(
            session.page.evaluate((cs) => window.dh2check.reactTry(cs), cases),
            120000,
            'reactTry',
        )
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
    const cases = makeCases()
    const t0 = Date.now()
    const { results, pageErrors } = await play(cases, opt('--map', 'artemple'))
    const groups = new Map()
    for (const r of results) {
        for (const f of compare(cases[r.case], r)) {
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
        `reactcheck: ${results.length}/${cases.length} cases in ${Math.round((Date.now() - t0) / 1000)} s, ` +
            `${count} mismatches in ${keys.length} groups`,
    )
    if (count) process.exitCode = 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => {
        console.error(e)
        process.exit(2)
    })
}
