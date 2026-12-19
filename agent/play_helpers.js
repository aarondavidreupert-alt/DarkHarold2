// Page helpers for an agent run (agent/README.md). After every page load or death:
//   await import('/agent/play_helpers.js?' + Date.now())
// They only call window.dh2agent's player actions. A JS tool call ends after ~45 s, so long
// actions run in the background: bg(promise), then read window._bg.
/* global dh2agent, globalState */
const w = window
const api = () => w.dh2agent

w.wait = (ms) => new Promise((r) => setTimeout(r, ms))
w.bg = (p) => {
    w._bg = 'pending'
    p.then(
        (v) => (w._bg = v),
        (e) => (w._bg = 'ERR ' + e),
    )
}

// F1 starts on 5 December 2161; one game day is 864000 ticks
w.gdate = () => {
    const t = w.globalState.gameTickTime
    const d = Math.floor(t / 864000)
    const dt = new Date(Date.UTC(2161, 11, 5 + d))
    return dt.toISOString().slice(0, 10) + ' ' + (Math.floor(t / 36000) % 24) + 'h'
}

w.FOES =
    /Raider|Mutant|Scorp|Rat|Mantis|Dog|Thug|Bandit|Deathclaw|Ghoul|Robot|Lieutenant|Nightkin|Spore|Gecko|Molerat|Gunner|Ranger/i
w.FRIENDS = /Caravan|Cow|Hub Police|Keri|Demetre|Brahmin/i
w.isFoe = (x) => x.type === 'critter' && x.health !== 'dead' && w.FOES.test(x.name) && !w.FRIENDS.test(x.name)

// Rough average damage per hit for Max (STR 10, Heavy Handed, Bonus HtH Damage: +11 in melee)
w.AVG_DMG = { none: 12, 'Brass Knuckles': 14, 'Spiked Knuckles': 18, 'Power Fist': 29, 'Hunting Rifle': 14 }

// The attack with the most expected damage per AP: hit% x damage / AP. Eyes only from 60 %.
w.pick = (uid, ap) => {
    const h = api().hitChances(uid)
    if (h.error || !h.modes) {
        return null
    }
    let best = null
    for (const m of h.modes) {
        if ((m.bad && m.bad !== 'ok') || m.ap > ap) {
            continue
        }
        const held = api().observe({ radius: 0 }).player.hands[m.hand] ?? 'none'
        const dmg = w.AVG_DMG[held] ?? 14
        const cands = []
        if (m.aimed) {
            const e = m.regions?.eyes
            if (e && e.hit >= 60) {
                cands.push({ region: 'eyes', hit: e.hit, dmg: dmg * 1.5 })
            }
        } else {
            cands.push({ region: 'torso', hit: m.hit, dmg })
        }
        for (const c of cands) {
            const s = (c.hit * c.dmg) / m.ap
            if (!best || s > best.s) {
                best = { s, hand: m.hand, mode: m.mode, region: c.region, hit: c.hit, ap: m.ap }
            }
        }
    }
    return best
}

w.stim = async () => {
    const inv = await api().inventory()
    const arr = inv.items ?? inv.inventory ?? inv
    const st = Array.isArray(arr) ? arr.find((i) => /Stimpak/.test(i.name)) : null
    if (st) {
        await api().useItem(st.uid)
        return true
    }
    return false
}

// One player turn: a stimpak below stimAt of max HP, then attacks while AP last.
w.myTurn = async (stimAt = 1 / 3) => {
    const log = []
    const o = await api().observe({ radius: 0 })
    if (o.player.hp < o.player.maxHp * stimAt && (await w.stim())) {
        log.push('stim')
    }
    let moved = false
    for (let k = 0; k < 6; k++) {
        const q = await api().observe({ radius: 40 })
        if (!q.inCombat || !q.combat?.playerTurn) {
            break
        }
        const ap = q.combat.ap
        // only critters in this combat: a neutral guard of a foe's kind is no target
        const inFight = new Set(q.combat?.combatants ?? [])
        const foes = q.objects.filter((x) => w.isFoe(x) && (!inFight.size || inFight.has(x.uid)))
        if (!foes.length) {
            log.push('nofoes')
            break
        }
        let best = null
        for (const f of foes) {
            const b = w.pick(f.uid, ap)
            if (b && (!best || b.s > best.s)) {
                best = { ...b, uid: f.uid, name: f.name }
            }
        }
        if (!best) {
            const a = q.player.ammo
            if (a && a.loaded < a.capacity && ap >= 2 && a.spare > 0) {
                await api().reload()
                log.push('reload')
                continue
            }
            // out of reach (a melee weapon, a foe further away): walk at the nearest foe once
            // w.hold = true: stand ground (a crowd of foes, allies that tank)
            if (!moved && ap >= 1 && !w.hold) {
                moved = true
                const near = foes.slice().sort((a, b) => a.dist - b.dist)[0]
                await api().walk(near.pos[0], near.pos[1])
                log.push('approach')
                continue
            }
            log.push('noshot')
            break
        }
        const r = await api().attack(best.uid, { hand: best.hand, mode: best.mode, region: best.region })
        log.push(
            best.name.slice(0, 6) +
                '/' +
                best.mode +
                '@' +
                best.region +
                ':' +
                best.hit +
                (r.error ? ' ERR ' + r.error : ''),
        )
    }
    const q = await api().observe({ radius: 0 })
    if (q.inCombat && q.combat?.playerTurn) {
        await api().endTurn()
    }
    return { log, hp: q.player.hp, nofoes: log.includes('nofoes') }
}

// Whole fight; the log in window._flog. Ends combat when no foe is left (bystanders).
w.fight = async (n = 30, minHp = 0, stimAt = 1 / 3) => {
    w._flog = []
    for (let i = 0; i < n; i++) {
        const o = await api().observe({ radius: 0 })
        if (!o.inCombat) {
            w._flog.push('END')
            break
        }
        if (!o.combat?.playerTurn) {
            await w.wait(700)
            i--
            continue
        }
        const r = await w.myTurn(stimAt)
        w._flog.push(JSON.stringify(r.log) + ' hp' + r.hp)
        if (r.nofoes) {
            await api().endCombat()
            w._flog.push('ENDED')
            break
        }
        if (r.hp < minHp) {
            w._flog.push('LOWHP')
            break
        }
    }
    return w._flog
}

w.foeCount = async () => (await api().observe({ radius: 40 })).objects.filter(w.isFoe).length

export default 'play helpers loaded'

// Travel to town button n (DH1 world map) until a map whose name matches re loads. Weak encounters are
// fought; more than one super mutant / deathclaw / floater returns 'danger' (reload the last save).
// With w.tripSave set, each quiet stop on the way is saved under that name.
w.townTrip = async (n, re, max = 8) => {
    w._tlog = []
    for (let i = 0; i < max; i++) {
        const o = await dh2agent.observe({ radius: 40 })
        if (o.mode !== 'worldMap') {
            if (re.test(o.map.name)) return 'in ' + o.map.name
            const crit = o.objects.filter((x) => x.type === 'critter' && x.health !== 'dead')
            w._tlog.push(o.map.name + ' ' + crit.map((f) => f.name.slice(0, 12)).join(','))
            if (o.inCombat) {
                if (crit.filter((x) => /Mutant|Deathclaw|Floater/.test(x.name)).length > 1) return 'danger'
                await w.fight(30, 0, 0.35)
                const q = await dh2agent.observe({ radius: 0 })
                if (q.player.hp <= 0) return 'dead'
                if (q.inCombat) await dh2agent.endCombat()
            }
            if (w.tripSave) await dh2agent.save(w.tripSave)
            const l = await dh2agent.leaveMap()
            if (l.error) {
                w._tlog.push('leave ' + l.error)
                return 'stuck'
            }
            continue
        }
        const t = await dh2agent.worldTown(n)
        w._tlog.push('wt ' + JSON.stringify(t.party) + ' tm ' + !!t.townMap + ' left ' + !!t.left)
        if (t.townMap) return 'town'
    }
    return 'max'
}

// Level-up: open the character screen, put the waiting skill points into `skill` (a click on its
// row, then the + button once per point, as a player does), close it with Enter (DONE).
// `count`: the points to spend (default: all free points)
w.levelUp = async (skill = 'Small Guns', count = Infinity) => {
    await api().key('c')
    await w.wait(800)
    const row = [...document.querySelectorAll('div')].find((d) => d.onclick && d.firstChild?.textContent === skill)
    if (!row) {
        await api().key('Enter')
        return 'no row ' + skill
    }
    row.onclick()
    const plus = [...document.querySelectorAll('div')].find((d) => /splsoff|splson/.test(d.style.backgroundImage))
    // a level reached since the last visit adds its points as the screen opens
    for (let i = 0; i < 15 && globalState.player.levelUpAvailable; i++) await w.wait(100)
    const n = Math.min(count, globalState.player.skills.skillPoints)
    for (let i = 0; i < n && plus; i++) {
        plus.onmousedown()
        plus.onmouseup()
        await w.wait(60)
    }
    await w.wait(300)
    await api().key('Enter')
    await w.wait(600)
    return (await api().stats()).skills[skill]
}

// Dialogue shortcuts: D() the open dialogue in one line, C(k) choose option k and show the next.
w.D = async (n = 160) => {
    const o = await api().observe({ radius: 0 })
    if (!o.dialogue) {
        return 'none ' + (o.inCombat ? 'COMBAT' : '')
    }
    return o.dialogue.reply.slice(0, n) + ' || ' + o.dialogue.options.map((s) => s.slice(0, 60)).join(' | ')
}
w.C = async (k) => {
    await api().choose(k)
    await w.wait(700)
    return w.D()
}

// Leave the map through its exit (to map `id`), fighting whatever starts a combat on the way.
w.leaveFight = async (id) => {
    const from = globalState.gMap?.name
    const log = []
    for (let i = 0; i < 8; i++) {
        const l = await api().leaveMap(id)
        const o = await api().observe({ radius: 0 })
        log.push(l.error ?? o.mode)
        if (o.mode === 'worldMap' || o.map.name !== from) {
            return log
        }
        if (o.inCombat) {
            await w.fight(30, 0, 0.4)
            const q = await api().observe({ radius: 0 })
            log.push('fought hp' + q.player.hp)
            if (q.player.hp <= 0) {
                return log
            }
            if (q.inCombat) {
                await api().endCombat()
            }
        }
    }
    return log
}

// Walk the F1 world map to (x, y): an encounter on the way is fought (more than one mutant,
// deathclaw or floater: 'danger') and left. Log in window._ct.
w.coordTrip = async (x, y, max = 8) => {
    w._ct = []
    for (let i = 0; i < max; i++) {
        const o0 = await api().observe({ radius: 0 })
        if (o0.mode !== 'worldMap') {
            const o = await api().observe({ radius: 40 })
            const foes = o.objects.filter(w.isFoe)
            w._ct.push('enc ' + o.map.name + ' ' + foes.map((f) => f.name).join(','))
            if (foes.filter((f) => /Mutant|Deathclaw|Floater/.test(f.name)).length > 1) {
                return 'danger'
            }
            if (o.inCombat || foes.length) {
                await w.fight(30, 0, 0.4)
                const q = await api().observe({ radius: 0 })
                if (q.player.hp <= 0) {
                    return 'dead'
                }
                if (q.inCombat) {
                    await api().endCombat()
                }
                await api().lootAround(10, {})
            }
            await w.leaveFight()
            continue
        }
        const r = await api().worldTravel(x, y, 60000)
        w._ct.push(JSON.stringify({ e: r.encounter?.text?.slice(0, 30), left: r.left, p: r.party }))
        if (r.encounter) {
            await api().popup('YES')
            await w.wait(2000)
            continue
        }
        if (r.left) {
            continue
        }
        if (r.party && Math.abs(r.party.x - x) <= 2 && Math.abs(r.party.y - y) <= 2) {
            return 'arrived'
        }
    }
    return 'max'
}

// Hunt one critter: walk at it by the route planner (goto), attack in reach, fight the combat.
w.hunt = async (uid, maxSteps = 10) => {
    const log = []
    const find = () => globalState.gMap.getObjects().find((x) => x.uid === uid)
    for (let i = 0; i < maxSteps; i++) {
        let o = await api().observe({ radius: 0 })
        if (o.player.hp <= 0) {
            return log.concat('dead')
        }
        if (o.inCombat) {
            await w.fight(30, 0, 0.4)
            o = await api().observe({ radius: 0 })
            log.push('fight hp' + o.player.hp)
            if (o.player.hp <= 0) {
                return log.concat('dead')
            }
            if (o.inCombat) {
                await api().endCombat()
            }
            const t = find()
            if (!t || t.dead) {
                return log.concat('killed')
            }
            continue
        }
        const t = find()
        if (!t || t.dead) {
            return log.concat('gone')
        }
        const d = Math.max(Math.abs(t.position.x - o.player.pos[0]), Math.abs(t.position.y - o.player.pos[1]))
        if (d <= 6) {
            const r = await api().attack(uid, {})
            log.push('attack ' + (r.error ?? ''))
            if (!r.error) {
                continue
            }
        }
        const g = await api().goto(uid)
        log.push('goto ' + (g.error ?? g.stopped ?? (g.arrived ? 'A' : '?')))
        if (g.error) {
            return log.concat('stuck')
        }
    }
    return log
}

// Dialogue by the script's graph: reads data/scripts/<script>.lua and the dialog .msg, maps each
// shown option to its giq_option target, never picks one whose node sets Hostile = 1 (or calls
// such a node without options of its own), prefers `prefer` targets, then nodes not seen yet.
// Returns the visited nodes; game text stays out of the result.
w.talkGraph = async (uid, script, opts = {}) => {
    const { prefer = [], avoid = [], steps = 25, end = /end$/ } = opts
    const { assetUrl } = await import('/js/modAssets.js')
    // the extracted files keep DOS line ends
    const get = async (path) => (await (await fetch(assetUrl(path))).text()).replace(/\r\n/g, '\n')
    const lua = (await get(`data/scripts/${script.toLowerCase()}.lua`)).replace(/--[^\n]*/g, '')
    const funcs = {}
    for (const m of lua.matchAll(/function (\w+)\(\)([\s\S]*?)\nend\n/g)) funcs[m[1]] = m[2]
    const fileM = lua.match(/start_gdialog\((\d+)/) || lua.match(/message_str\((\d+)/)
    const target = {}
    for (const b of Object.values(funcs)) {
        for (const m of b.matchAll(/giq_option\((-?\d+), \d+, (\d+), (\w+)/g)) target[m[2]] = m[3]
    }
    const hostile = (n, seen = new Set()) => {
        if (seen.has(n) || !funcs[n]) return false
        seen.add(n)
        const b = funcs[n]
        if (/Hostile = 1|attack\(dude_obj|attack_complex\(dude_obj/.test(b)) return true
        if (/giq_option/.test(b)) return false
        const calls = [...b.matchAll(/\b(\w+)\(\)/g)].filter((c) => funcs[c[1]]).map((c) => c[1])
        // a skill roll picks one branch: hostile only when every branch is
        if (/roll_vs_skill|do_check/.test(b)) return calls.length > 0 && calls.every((c) => hostile(c, new Set(seen)))
        return calls.some((c) => hostile(c, seen))
    }
    // message_str(n, …) reads the dialog .msg of scripts.lst entry n, not the script's own name
    const Scripting = await import('/js/scripting.js')
    const msgName = opts.msg || (fileM ? Scripting.getScriptName(+fileM[1]) : script).toLowerCase()
    const msgText = await get(`data/text/english/dialog/${msgName}.msg`)
    const byText = new Map()
    for (const m of msgText.matchAll(/\{(\d+)\}\{[^}]*\}\{([^}]*)\}/g)) {
        const t = m[2].replace(/\s+/g, ' ').trim()
        if (!byText.has(t)) byText.set(t, [])
        byText.get(t).push(m[1])
    }
    const seen = new Set()
    const path = []
    if (!(await api().observe({ radius: 0 })).dialogue) {
        await Promise.race([api().talkTo(uid), w.wait(25000)])
        await w.wait(1000)
    }
    for (let i = 0; i < steps; i++) {
        const o = await api().observe({ radius: 0 })
        if (!o.dialogue) break
        const cands = o.dialogue.options.map((s, k) => {
            const t = s
                .replace(/^\d+[.:]\s*/, '')
                .replace(/\s+/g, ' ')
                .trim()
            const ids = byText.get(t) || []
            const tg = ids.map((id) => target[id]).find(Boolean) || null
            return { k, tg }
        })
        // an option the graph does not know: stop rather than guess
        if (
            cands.some(
                (c) => !c.tg && !/^\[?Done\]?$|^\[.*\]$/.test(o.dialogue.options[c.k].replace(/^\d+[.:]\s*/, '')),
            )
        ) {
            path.push('unknown')
            break
        }
        const ok = cands.filter((c) => !c.tg || (!hostile(c.tg) && !avoid.includes(c.tg)))
        const score = (c) =>
            (c.tg && prefer.includes(c.tg) ? 100 - prefer.indexOf(c.tg) : 0) +
            (c.tg && !seen.has(c.tg) && !end.test(c.tg) ? 10 : 0) +
            (c.tg && end.test(c.tg) ? 1 : 0)
        if (!ok.length) {
            path.push('nosafe')
            break
        }
        const pick = ok.slice().sort((a, b) => score(b) - score(a))[0]
        if (pick.tg) seen.add(pick.tg)
        path.push(pick.tg || '?' + pick.k)
        await api().choose(pick.k)
        await w.wait(800)
    }
    return { file: fileM?.[1], path }
}

// Walk waypoint by waypoint (the pathfinder gives up on long routes, as CE's does). A dialogue
// that opens on the way runs through talkGraph (`talk[name]` = its options); a fight on the way
// runs through fight(). Returns a short log.
w.walkWp = async (pts, talk = {}) => {
    const log = []
    for (const t of pts) {
        for (let k = 0; k < 4; k++) {
            const r = await Promise.race([api().goto(t[0], t[1]), w.wait(30000).then(() => ({ error: 'timeout' }))])
            const o = await api().observe({ radius: 0 })
            if (o.dialogue) {
                const S = await import('/js/scripting.js')
                const d = S.scriptingState.currentDialogueObject
                const tg = await w.talkGraph(d.uid, (d._script?.scriptName || '').toLowerCase(), talk[d.name] || {})
                log.push(d.name + ':' + tg.path.join('>'))
                continue
            }
            if (o.inCombat) {
                await w.fight(40, 0, 0.4)
                log.push('fight hp' + (await api().observe({ radius: 0 })).player.hp)
                if (globalState.player.dead) return log
                continue
            }
            const p = globalState.player.position
            log.push(t.join(',') + '->' + p.x + ',' + p.y + (r?.error ? ' ' + r.error : ''))
            break
        }
    }
    return log
}

// Breadth-first route over the hexes of this elevation, unbounded (the game's pathfinder gives up
// after a while), around blocking objects and around `avoid` = [{x, y, r}] (a spatial's radius
// plus a margin). Returns the hexes from the start (excluded) to the goal, or null.
w.bfsRoute = async (goal, avoid = [], start = globalState.player.position) => {
    const pf = await import('/js/map/pathfinder.js')
    const g = await import('/js/geometry.js')
    const { block } = pf.blockingMap(globalState.player, globalState.currentElevation)
    const W = 200
    // a closed door that is not locked opens on the way (goto opens it)
    const isDoor = (o) => o?.type === 'scenery' && o.subtype === 'door' && !o.locked
    const bad = (p) =>
        p.x < 0 ||
        p.y < 0 ||
        p.x >= W ||
        p.y >= W ||
        (block.has(p.y * W + p.x) && !isDoor(block.get(p.y * W + p.x)) && !(p.x === goal.x && p.y === goal.y))
    const near = (p) => avoid.some((a) => g.hexDistance(p, a) <= a.r)
    const from = new Map([[start.y * W + start.x, -1]])
    const q = [start]
    while (q.length) {
        const c = q.shift()
        if (c.x === goal.x && c.y === goal.y) break
        for (const n of g.hexNeighbors(c)) {
            const k = n.y * W + n.x
            if (from.has(k) || bad(n) || near(n)) continue
            from.set(k, c.y * W + c.x)
            q.push(n)
        }
    }
    const gk = goal.y * W + goal.x
    if (!from.has(gk)) return null
    const route = []
    for (let k = gk; k !== start.y * W + start.x; k = from.get(k)) route.unshift({ x: k % W, y: Math.floor(k / W) })
    return route
}

// Walk a bfsRoute in pieces of `step` hexes (each piece a short goto).
w.walkRoute = async (route, step = 8) => {
    const log = []
    for (let i = step - 1; i < route.length + step - 1; i += step) {
        const t = route[Math.min(i, route.length - 1)]
        const r = await Promise.race([api().goto(t.x, t.y), w.wait(20000).then(() => ({ error: 'timeout' }))])
        const p = globalState.player.position
        if (r?.error || p.x !== t.x || p.y !== t.y) log.push(`${t.x},${t.y}->${p.x},${p.y} ${r?.error ?? ''}`)
        if ((await api().observe({ radius: 0 })).inCombat) {
            log.push('combat')
            break
        }
    }
    return log
}

// Shoot `uid` with the right-hand weapon's single mode until it dies or combat ends: reloads with
// reload(), ends the turn when the AP run out. Returns a short log.
w.duel = async (uid, maxSteps = 60) => {
    const log = []
    for (let t = 0; t < maxSteps; t++) {
        const o = await dh2agent.observe({ radius: 0 })
        const k = globalState.gMap.getObjects().find((x) => x.uid === uid)
        if (!o.inCombat || !k || k.dead) {
            log.push('end dead=' + k?.dead)
            break
        }
        if (!globalState.combat?.inPlayerTurn) {
            await wait(400)
            continue
        }
        const hc = await dh2agent.hitChances(uid)
        const m = (hc.modes || []).find((m) => m.hand === 'right' && m.mode === 'single')
        if (m && (!m.bad || m.bad === 'ok')) {
            await dh2agent.attack(uid, { hand: 'right', mode: 'single' })
            log.push('shot k' + k.getStat('HP'))
            await wait(900)
            continue
        }
        if (m && m.bad === 'noAmmo' && log[log.length - 1] !== 'reload') {
            await dh2agent.reload()
            log.push('reload')
            await wait(800)
            continue
        }
        log.push('end:' + m?.bad)
        await Promise.race([dh2agent.endTurn(), wait(15000)])
        await wait(800)
    }
    return log
}
