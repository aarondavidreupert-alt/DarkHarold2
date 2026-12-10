// npm run doorcheck — using and opening doors and containers against fallout2-ce. Seeded cases through
// dh2check.doorTry (src/doorcheck.ts): a door or a container of artemple, open or closed, locked,
// jammed, a stand-in script (none / runs / overrides), used by the player or another critter, or
// opened / closed by a script, maybe a critter in the doorway. The expected outcome follows CE:
//   - proto_instance.cc _obj_use_door: a locked door plays its locked sound and goes on (its script
//     decides); use_p_proc, and with scriptOverrides nothing more; an open door (frame != 0) with
//     something blocking its tile says "The doorway seems to be blocked." (597), else it closes
//     (the closed sound, _set_door_state_closed, _check_door_state: OBJECT_OPEN_DOOR off, frame 0);
//     a closed one opens (the open sound, the flags on, the last frame). Jammed plays no part;
//   - proto_instance.cc _obj_use_container: locked — the locked sound, "It is locked." (487) for the
//     dude, no script; use_p_proc (scriptOverrides: nothing more); the open or closed sound and
//     animation; for the dude "You search the %s." (485) when it was closed, "You close the %s."
//     (486) when open (CE reads the frame before the animation runs);
//   - proto_instance.cc objectOpen / objectClose → objectOpenClose (obj_open / obj_close): only from
//     closed (frame 0) / open; a locked object stays as it is, silently; else objectUnjamLock, the
//     sound and the toggle — no message, no script.
// The loot window DH2 opens for the player's container is not compared (CE opens it in the action
// layer, actions.cc, not in _obj_use_container).
//
//   npm run doorcheck -- [--cases 300] [--seed 1] [--port 8189] [--json] [--verbose]
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')

/** CE's outcome. `r` is what the page saw: the messages, the object's name and sound names. */
export function ceDoor(c, r) {
    const msg = (n) => r.msgs?.[n] ?? ''
    const sfx = (a) => r.sfx?.[a] ?? a
    const s = {
        log: [],
        sounds: [],
        scriptRan: false,
        open: c.open,
        locked: c.locked,
        jammed: c.jammed,
    }
    const toggle = () => {
        s.sounds.push(sfx(s.open ? 'closed' : 'open'))
        s.open = !s.open
    }
    const player = !c.npc
    if (c.how === 'use') {
        if (c.kind === 'door') {
            if (c.locked) {
                s.sounds.push(sfx('locked'))
            }
            if (c.script !== 'none') {
                s.scriptRan = true
            }
            if (c.script !== 'override') {
                if (c.open && c.blocked) {
                    s.log.push(msg(597))
                } else {
                    toggle()
                }
            }
        } else {
            if (c.locked) {
                s.sounds.push(sfx('locked'))
                if (player) {
                    s.log.push(msg(487))
                }
                return finish(c, s)
            }
            if (c.script !== 'none') {
                s.scriptRan = true
            }
            if (c.script !== 'override') {
                const was = c.open
                toggle()
                if (player) {
                    s.log.push(msg(was ? 486 : 485).replace('%s', r.name ?? ''))
                }
            }
        }
    } else if ((c.how === 'open') !== c.open && !c.locked) {
        // objectOpen from frame 0 / objectClose from an open frame → objectOpenClose
        s.jammed = false
        toggle()
    }
    return finish(c, s)
}

function finish(c, s) {
    if (c.kind === 'door') {
        s.passable = s.open
    }
    return s
}

export function describe(c) {
    return `${c.how} ${c.open ? 'open' : 'closed'} ${c.kind}${c.locked ? ', locked' : ''}${c.jammed ? ', jammed' : ''}${c.script !== 'none' ? `, script ${c.script}` : ''}${c.npc ? ', by a critter' : ''}${c.blocked ? ', doorway blocked' : ''}`
}

export function compare(c, r) {
    const label = describe(c)
    if (r.error) {
        return [{ key: 'error', text: `${label}: ${r.error.split('\n')[0]}` }]
    }
    const e = ceDoor(c, r)
    const out = []
    const diff = (key, want, got) => {
        if (JSON.stringify(want) !== JSON.stringify(got)) {
            out.push({ key, text: `${label}: ${key} CE ${JSON.stringify(want)}, DH2 ${JSON.stringify(got)}` })
        }
    }
    diff('log', e.log, r.log)
    // ('monitor' is the message window's beep, display_monitor.cc — rate-limited, not the object's)
    diff(
        'sounds',
        e.sounds,
        (r.sounds ?? []).filter((n) => n !== 'monitor'),
    )
    diff('scriptRan', e.scriptRan, r.scriptRan)
    diff('open', e.open, r.open)
    // DH2's own open flag must follow the frame
    diff('openFlag', e.open, r.openFlag)
    if (c.kind === 'door') {
        diff('passable', e.passable, r.passable)
    }
    diff('locked', e.locked, r.locked)
    diff('jammed', e.jammed, r.jammed)
    return out
}

function rng(seed) {
    let s = seed >>> 0
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0
        return s / 2 ** 32
    }
}

export function makeCases(n, seed) {
    const rand = rng(seed)
    const pick = (a) => a[Math.floor(rand() * a.length)]
    const cases = []
    for (let i = 0; i < n; i++) {
        const kind = rand() < 0.55 ? 'door' : 'container'
        cases.push({
            kind,
            how: pick(['use', 'use', 'use', 'open', 'close']),
            open: rand() < 0.45,
            locked: rand() < 0.3,
            jammed: rand() < 0.2,
            script: pick(['none', 'none', 'run', 'override']),
            npc: rand() < 0.25,
            blocked: kind === 'door' && rand() < 0.3,
        })
    }
    return cases
}

async function main() {
    const args = process.argv.slice(2)
    const arg = (name, d) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : d
    }
    const n = Number(arg('--cases', 300))
    const seed = Number(arg('--seed', 1))
    const port = Number(arg('--port', 8189))
    const { dataDir, startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const data = dataDir(root, arg('--data', process.env.AUTOCHECK_DATA))
    const cases = makeCases(n, seed)
    const t0 = Date.now()
    const server = await startServer(root, data, port)
    let session = null
    const results = []
    let msgs = null
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        for (let i = 0; i < cases.length; i += 100) {
            const r = await withTimeout(
                session.page.evaluate((cs) => window.dh2check.doorTry(cs), cases.slice(i, i + 100)),
                600000,
                'doorTry',
            )
            for (const x of r) {
                msgs = x.msgs ?? msgs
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
        for (const f of compare(cases[r.case], { ...r, msgs })) {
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
    console.log(
        `doorcheck: ${results.filter((r) => !r.error).length}/${n} cases (seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
