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
            if (!moved && ap >= 1) {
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
        log.push(best.name.slice(0, 6) + '/' + best.mode + '@' + best.region + ':' + best.hit + (r.error ? ' ERR ' + r.error : ''))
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
