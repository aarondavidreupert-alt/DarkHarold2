// npm run sneakcheck — Sneak against fallout2-ce. Seeded cases through dh2check.sneakTry
// (src/sneakcheck.ts): the player sneaking or not, a Sneak value, Silent Running / Silent Death, a
// party member better at Sneak, then one action. The expected outcome follows CE:
//   - critter.cc dudeToggleState / dudeEnableState: on — sneakEventProcess at once; dudeDisableState:
//     off — queueRemoveEventsByType(gDude, EVENT_TYPE_SNEAK), _sneak_working kept as it was
//     (DH2 clears it; dudeIsSneaking needs both, so nothing reads it — not compared off);
//   - critter.cc sneakEventProcess: skillRoll(gDude, SKILL_SNEAK, 0) (skill.cc: the party member best
//     at Sneak rolls if it is its own best skill); a success sets _sneak_working and queues the next
//     event in 600 ticks, a failure clears it and queues it sooner the higher the skill (> 250: 100,
//     > 200: 120, > 170: 150, > 135: 200, > 100: 300, > 80: 400, else 600);
//   - queue.cc _queue_leaving_map → _critter_sneak_clear: Sneak off, the event gone;
//   - animation.cc _dude_run: Sneak off unless PERK_SILENT_RUNNING; animationRegisterRunToTile: the
//     dude sneaking without Silent Running walks (Sneak stays on);
//   - combat.cc attackCompute: Silent Death — the perk, !actions.cc _is_hit_from_front (rotation
//     difference 0, 1 or 5), sneaking, and the defender's whoHitMe not the dude.
//
//   npm run sneakcheck -- [--cases 600] [--seed 1] [--port 8188] [--json] [--verbose]
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')

/** critter.cc sneakEventProcess: the next event's delay. */
export function sneakDelay(sneak, passed) {
    if (passed) {
        return 600
    }
    if (sneak > 250) {
        return 100
    }
    if (sneak > 200) {
        return 120
    }
    if (sneak > 170) {
        return 150
    }
    if (sneak > 135) {
        return 200
    }
    if (sneak > 100) {
        return 300
    }
    if (sneak > 80) {
        return 400
    }
    return 600
}

/** CE's outcome. `r` is what the page saw: its Sneak values (the skill caps), the helper's best skill. */
export function ceSneak(c, r) {
    const s = { sneaking: c.sneaking, working: c.sneaking, rolls: [], events: c.sneaking ? [600] : [] }
    const sneak = r.userSneak ?? c.sneak
    const eventProcess = () => {
        // skill.cc skillRoll(gDude, SKILL_SNEAK, 0): the party member best at it, if its own best
        const helperRolls = c.helper > 0 && r.helperSneak > sneak && r.helperBest === 'Sneak'
        s.rolls.push({ chance: helperRolls ? r.helperSneak : sneak, player: !helperRolls })
        const passed = c.roll === 'S' || c.roll === 'C'
        s.working = passed
        s.events.push(sneakDelay(sneak, passed))
    }
    const disable = () => {
        s.sneaking = false
        s.working = false // (DH2's; CE keeps _sneak_working, unread while not sneaking)
        s.events = []
    }
    switch (c.action) {
        case 'toggle':
            if (c.sneaking) {
                disable()
            } else {
                s.sneaking = true
                eventProcess()
            }
            break
        case 'event':
            if (c.sneaking) {
                s.events = []
                eventProcess()
            }
            break
        case 'leave':
            if (c.sneaking) {
                disable()
            }
            break
        case 'run':
            if (!c.silentRunning) {
                disable()
            }
            break
        case 'walk':
            s.ran = !(c.sneaking && !c.silentRunning)
            break
        case 'silentDeath': {
            const diff = Math.abs(c.rot - c.defRot)
            const fromFront = diff !== 0 && diff !== 1 && diff !== 5
            s.applies = c.silentDeath && !fromFront && c.sneaking && !c.hitMe
            break
        }
    }
    return s
}

export function describe(c) {
    const extra =
        c.action === 'silentDeath'
            ? ` rot ${c.rot}/${c.defRot}${c.hitMe ? ', hit me' : ''}${c.silentDeath ? ', Silent Death' : ''}`
            : ''
    return `${c.action}: ${c.sneaking ? 'sneaking' : 'not sneaking'}, Sneak ${c.sneak}, roll ${c.roll}${c.silentRunning ? ', Silent Running' : ''}${c.helper ? `, helper +${c.helper}` : ''}${extra}`
}

export function compare(c, r) {
    const label = describe(c)
    if (r.error) {
        return [{ key: 'error', text: `${label}: ${r.error.split('\n')[0]}` }]
    }
    const e = ceSneak(c, r)
    const out = []
    const diff = (key, want, got) => {
        if (JSON.stringify(want) !== JSON.stringify(got)) {
            out.push({ key, text: `${label}: ${key} CE ${JSON.stringify(want)}, DH2 ${JSON.stringify(got)}` })
        }
    }
    diff('sneaking', e.sneaking, r.sneaking)
    diff('working', e.working, r.working)
    diff('rolls', e.rolls, r.rolls)
    diff('events', e.events, r.events)
    if (c.action === 'walk') {
        diff('ran', e.ran, r.ran)
    }
    if (c.action === 'silentDeath') {
        diff('applies', e.applies, r.applies)
    }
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
        cases.push({
            action: pick(['toggle', 'toggle', 'event', 'leave', 'run', 'walk', 'silentDeath', 'silentDeath']),
            sneaking: rand() < 0.6,
            // the delay thresholds and either side of them
            sneak: pick([20, 80, 81, 100, 101, 135, 136, 170, 171, 200, 201, 250, 251, 290]),
            roll: pick(['S', 'F', 'C', 'X']),
            silentRunning: rand() < 0.3,
            silentDeath: rand() < 0.6,
            helper: rand() < 0.2 ? pick([5, 40]) : 0,
            rot: Math.floor(rand() * 6),
            defRot: Math.floor(rand() * 6),
            hitMe: rand() < 0.25,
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
    const n = Number(arg('--cases', 600))
    const seed = Number(arg('--seed', 1))
    const port = Number(arg('--port', 8188))
    const { dataDir, startServer, waitForServer, boot, close, withTimeout } = await import('./gameBrowser.mjs')
    const data = dataDir(root, arg('--data', process.env.AUTOCHECK_DATA))
    const cases = makeCases(n, seed)
    const t0 = Date.now()
    const server = await startServer(root, data, port)
    let session = null
    let results = []
    try {
        const base = `http://localhost:${port}/`
        await waitForServer(base)
        session = await boot(base, 'artemple', 'lua')
        results = await withTimeout(
            session.page.evaluate((cs) => window.dh2check.sneakTry(cs), cases),
            600000,
            'sneakTry',
        )
    } finally {
        if (session) {
            await close(session.browser)
        }
        server.kill()
    }
    const groups = new Map()
    let count = 0
    for (const r of results) {
        for (const f of compare(cases[r.case], r)) {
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
        `sneakcheck: ${results.filter((r) => !r.error).length}/${n} cases (seed ${seed}) in ${Math.round((Date.now() - t0) / 1000)} s, ${count} mismatches in ${keys.length} groups`,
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
