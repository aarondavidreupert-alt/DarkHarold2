// Agent API — `window.dh2agent`: lets a scripted player (an LLM agent driving the
// browser, or a human in DevTools) read the game state as a player sees it and act
// through the same code paths as the mouse and keyboard. DH2 addition, no CE
// counterpart. Enabled with `#agent` in the URL (play.html#agent) or `Config.engine.debug`.
//
// Fair play: observe() reports what the screen shows — nearby visible objects, the
// HUD numbers, the message log, the dialogue window, hit chances as the combat
// cursor shows them. It never reports GVARs/LVARs, script internals, hidden objects
// or enemy HP (FO2 shows only the "almost dead" style descriptions on examine).
//
// Saves: save(name) writes a normal save to the game's IndexedDB (it shows up in the
// in-game Load screen); exportSave(id) PUTs that record to /agent_saves/<name>.json,
// which agent/server.py writes to disk. importSave(file) reads one back into IndexedDB.

import { Config } from './config.js'
import { objCanSeeObj } from './scripting.js'
import { heart } from './heart.js'
import { centerCamera } from './renderer.js'
import { hexDistance, hexNeighbors, hexToScreen, Point } from './geometry.js'
import { blockingMap } from './map/pathfinder.js'
import { walkBorderBounds } from './render/camera.js'
import globalState from './globalState.js'
import { Critter, Obj, WeaponObj } from './object.js'
import { forgetMoveClick, playerUse } from './playerUse.js'
import { beginUseItemOn, usePendingItemOn } from './useItemOn.js'
import { getSave, putSave, saveMetaList, save as gameSave, load as gameLoad, deleteSave, SaveGame } from './saveload.js'
import { Skills, SKILL_NAMES } from './skills.js'
import { UIMode } from './uiMode.js'
import { uiState } from './state/uiState.js'
import { hideMainMenu } from './uiMainMenu.js'
import { stealLists } from './uiSteal.js'
import { getReplayControl } from './actionLog.js'
import { setGameMovieSkipAll } from './gameMovie.js'
import { performObjectAction } from './uiContextMenu.js'
import { elevatorFloors } from './uiElevator.js'
import { invenWield, invenUnwield, scriptHand } from './inventoryWield.js'
import { ammoGetCapacity, ammoGetQuantity, ammoStackRounds, weaponCanBeReloadedWith } from './weaponAmmo.js'
import { uiDrawWeapon } from './hudRefresh.js'
import { agentRest } from './uiPipBoy.js'
import { restHealableParty } from './rest.js'
import { activeBarter, barterMerchantNow } from './uiBarter.js'
import { loadoutOf, partyLoadout, priceCatalog, recordPrices } from './agentLoadout.js'
import { agentNotices, sellWarning, weaponsOf } from './agentWeapons.js'
import { uiPort } from './uiPort.js'
import { isDh1 } from './gameProfile.js'
import { f1AgentInput, f1AgentWorld } from './worldmap/fo1/F1Worldmap.js'
import { gameErrorLog, isExpected } from './errorLog.js'
import { unarmedActions, unarmedSelectedAction, unarmedAPCost } from './unarmed.js'
import {
    getWorldmapPlayer,
    areaCenter,
    subTileVisitedState,
    withinArea,
    partyInitWalking,
} from './worldmap/Worldmap.js'

const VIEW_RADIUS = 22 // hexes — roughly what fits on the 640x380 iso view around the player

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

function modeName(): string {
    return UIMode[globalState.uiMode] ?? String(globalState.uiMode)
}

function textOf(id: string): string {
    const el = document.getElementById(id)
    return el ? (el.textContent ?? '').replace(/\s+/g, ' ').trim() : ''
}

function messageLog(n: number): string[] {
    const items = Array.from(document.querySelectorAll('#displayLog li'))
    return items
        .slice(-n)
        .map((li) => (li.textContent ?? '').trim())
        .filter(Boolean)
}

function dialogueOptions(): HTMLElement[] {
    const area = document.getElementById('dialogueBoxTextArea')
    return area ? (Array.from(area.children) as HTMLElement[]) : []
}

// CE object.cc _obj_intersects_with: a hidden object (OBJECT_HIDDEN, set_obj_visibility 1) is never under
// the mouse, so the player can't talk to, use or attack it. The agent talked to a hidden Torr (AG120).
function byUid(uid: number): Obj | null {
    const objs = globalState.gMap?.getObjects() ?? []
    return objs.find((o: Obj) => o.uid === uid && o.visible !== false) ?? null
}

// The object as the mouse finds it: a hidden one (OBJECT_HIDDEN, DH2 `visible === false`) is never
// under the cursor (CE object.cc _obj_intersects_with), so the player can't use, talk to, look at,
// attack or pick it up (AG143: talkTo reached Vault 15's Chrissy while her map_enter_p_proc hid her)
function onScreen(uid: number): Obj | null {
    const o = byUid(uid)
    return o && o.visible !== false ? o : null
}

function healthWord(c: Critter): string | undefined {
    // CE obj_examine: the dude sees a coarse health description, not numbers
    const hp = c.getStat('HP'),
        max = c.getStat('Max HP') || hp || 1
    if (c.dead) {
        return 'dead'
    }
    const f = hp / max
    return f >= 1
        ? 'unhurt'
        : f >= 0.75
          ? 'slightly wounded'
          : f >= 0.5
            ? 'wounded'
            : f >= 0.25
              ? 'seriously wounded'
              : 'almost dead'
}

function describeObj(o: Obj): Record<string, unknown> {
    const p = globalState.player!
    const d: Record<string, unknown> = {
        uid: o.uid,
        type: o.type,
        name: o.name || o.subtype || o.type,
        pos: [o.position.x, o.position.y],
        dist: hexDistance(p.position, o.position),
    }
    if (o.type === 'critter') {
        const c = o as Critter
        d.health = healthWord(c)
        if (globalState.gParty?.isPartyMember(c)) {
            d.party = true
        }
        if (c._script?.talk_p_proc !== undefined && !c.dead) {
            d.talk = true
        }
        if (globalState.inCombat && !c.dead && c !== p) {
            try {
                d.hitChance = globalState.combat!.getHitChance(p, c, 'torso')
            } catch {
                /* no weapon state */
            }
        }
    } else if (o.type === 'item') {
        if (o.amount > 1) {
            d.amount = o.amount
        }
    } else if (o.type === 'scenery') {
        if (o.subtype === 'door') {
            d.door = o.open ? 'open' : o.locked ? 'locked' : 'closed'
        }
        if (o.subtype) {
            d.subtype = o.subtype
        }
    } else if (o.type === 'misc' && o.extra?.exitMapID !== undefined) {
        const e = o.extra
        d.exit = { toMap: e.exitMapID, elevation: e.exitElevation, tile: e.exitTileNum }
    }
    return d
}

function isInteresting(o: Obj): boolean {
    if (o === globalState.player || o.visible === false) {
        return false
    }
    if (o.type === 'critter' || o.type === 'item') {
        return true
    }
    if (o.type === 'misc') {
        return o.extra?.exitMapID !== undefined
    }
    if (o.type === 'scenery') {
        return !!(
            o._script ||
            o.subtype === 'door' ||
            o.subtype === 'ladder' ||
            o.subtype === 'stairs' ||
            o.subtype === 'elevator' ||
            o.inventory?.length
        )
    }
    return false
}

/** What the player sees right now. `radius` limits the object list (hexes). */
// A weapon's rounds as the HUD's ammo bar shows them, and the rounds of ammo in the inventory
// that would reload it (CE weaponCanBeReloadedWith) — so the agent sees an empty gun before
// the next fight, not after it
function weaponAmmoInfo(c: Critter, w: Obj | null | undefined): Record<string, unknown> | null {
    if (!w || ammoGetCapacity(w) <= 0) {
        return null
    }
    // spare: rounds that reload it now; laterSpare: the same caliber of another ammo type,
    // which CE item.cc weaponCanBeReloadedWith takes only once the weapon is empty
    let spare = 0
    let laterSpare = 0
    const caliber = w.pro?.extra?.caliber ?? -1
    for (const a of c.inventory) {
        if (a.subtype !== 'ammo') {
            continue
        }
        if (weaponCanBeReloadedWith(w, a)) {
            spare += ammoStackRounds(a)
        } else if ((a.pro?.extra?.caliber ?? -2) === caliber) {
            laterSpare += ammoStackRounds(a)
        }
    }
    return { loaded: ammoGetQuantity(w), capacity: ammoGetCapacity(w), spare, laterSpare }
}

function endgameShowing(): boolean {
    return !!document.getElementById('endgame-overlay')
}

/**
 * Who would see the player standing on (x, y) — default where the player stands: every living
 * critter on the elevation that is not in the party, or only `uid`, by the scripts' own test
 * (obj_can_see_obj: perception, the sneak tiers, a straight line; scripting.ts objCanSeeObj). For
 * sneaking past a guard whose script reacts on sight. Nothing in the game moves.
 */
function canSee(x?: number, y?: number, uid?: number): Record<string, unknown> {
    const p = globalState.player
    const gMap = globalState.gMap
    if (!p || !gMap) {
        return { error: 'no game' }
    }
    const tile = { x: x ?? p.position.x, y: y ?? p.position.y }
    const party = globalState.gParty
    const watchers = (gMap.getObjects() as Obj[]).filter(
        (o): o is Critter =>
            o.type === 'critter' &&
            o !== p &&
            !(o as Critter).dead &&
            (uid === undefined ? !party?.isPartyMember(o as Critter) : o.uid === uid),
    )
    const here = p.position
    p.position = tile
    try {
        const seenBy = watchers
            .filter((c) => objCanSeeObj(c, p))
            .map((c) => ({
                uid: c.uid,
                name: c.name,
                pos: [c.position.x, c.position.y],
                dist: hexDistance(c.position, tile),
            }))
        return { tile: [tile.x, tile.y], sneaking: !!p.isSneaking, seen: seenBy.length > 0, seenBy }
    } finally {
        p.position = here
    }
}

function observe(opts: { radius?: number; log?: number } = {}): Record<string, unknown> {
    const p = globalState.player
    // notices first: the urgent hints (a level-up, a better or empty weapon, a sale of a good
    // gun) an agent overlooked deep in the answer (AG145, AG146; agentWeapons.ts)
    const out: Record<string, unknown> = {
        notices: p && globalState.gMap ? agentNotices() : [],
        mode: modeName(),
        loading: !!globalState.isLoading,
        inCombat: !!globalState.inCombat,
    }
    // the perk dialog covers the character screen (CE characterEditorShow runs perkDialogShow at once when the
    // screen opens with a free perk): skill points wait for the pick — pickPerk(name) (AG149)
    const perkRows = document.querySelectorAll<HTMLElement>('#perk-modal-overlay [data-perk]')
    if (perkRows.length) {
        out.perkDialog = [...perkRows].map((r) => r.dataset.perk)
    }
    if (!p || !globalState.gMap) {
        return out
    }
    const r = opts.radius ?? VIEW_RADIUS
    const cond = p as unknown as Record<string, unknown>
    out.map = { name: globalState.gMap.name, elevation: globalState.currentElevation }
    out.player = {
        name: p.name,
        pos: [p.position.x, p.position.y],
        facing: p.orientation,
        hp: p.getStat('HP'),
        maxHp: p.getStat('Max HP'),
        ac: p.getStat('AC') + p.getArmorAC(), // as the character sheet (CE critterGetStat with the armor)
        level: p.stats.get('Level'),
        xp: p.stats.get('Experience'),
        weapon: p.equippedWeapon?.name ?? 'unarmed',
        ammo: weaponAmmoInfo(p, p.equippedWeapon),
        activeHand: p.activeHand,
        // both hands, as the HUD's item button swaps them: scripts check either hand for a
        // drawn weapon (Broken Hills' Steve: "Put your weapons away"), not only the active one
        hands: {
            left: (p.leftHand as Obj | undefined)?.name ?? null,
            right: (p.rightHand as Obj | undefined)?.name ?? null,
        },
        anim: p.anim,
        sneaking: !!p.isSneaking,
        conditions: [
            'crippledLeftArm',
            'crippledRightArm',
            'crippledLeftLeg',
            'crippledRightLeg',
            'isBlinded',
            'poisonLevel',
            'radiationLevel',
        ]
            .filter((k) => cond[k])
            .map((k) => `${k}${typeof cond[k] === 'number' ? '=' + cond[k] : ''}`),
        pendingPerk: !!p.pendingPerkPick,
        // CE characterEditorUpdateLevel: a level's skill points and perk are handed out when
        // the character screen opens — 'open the character screen' until then
        levelUp:
            (p.stats.getBase('Level') > (p.editorLastLevel ?? 1) && 'open the character screen') ||
            (p.skills.skillPoints > 0 && `${p.skills.skillPoints} skill points to spend`) ||
            (p.pendingPerkPick && 'a perk to pick') ||
            null,
    }
    // the party members: a companion out of rounds fights with its fists (CE ai: no reload
    // without ammo), and its health decides when to rest. The car's trunk travels in the
    // party too (CE party_member.cc: the members are any objects; the critter ones are
    // checked by PID_TYPE == OBJ_TYPE_CRITTER) — it has no stats, so it is left out (AG152)
    const onMap = globalState.gMap.getObjects() as Obj[]
    out.party = (globalState.gParty?.getPartyMembers() ?? [])
        .filter((m: Obj) => m.type === 'critter')
        .map((m: Critter) => ({
            uid: m.uid,
            name: m.name,
            hp: m.getStat('HP'),
            maxHp: m.getStat('Max HP'),
            dead: !!m.dead,
            weapon: m.equippedWeapon?.name ?? 'unarmed',
            ammo: weaponAmmoInfo(m, m.equippedWeapon),
            here: onMap.includes(m),
        }))
    if (globalState.inCombat && globalState.combat) {
        const c = globalState.combat
        out.combat = {
            playerTurn: !!c.inPlayerTurn,
            ap: p.AP?.getAvailableCombatAP(),
            moveAp: p.AP?.getAvailableMoveAP(),
            combatants: c.combatants
                .filter(
                    (x: Critter) =>
                        !x.dead && x !== p && x.visible !== false && hexDistance(p.position, x.position) <= r,
                )
                .map((x: Critter) => x.uid),
        }
    }
    const near = (globalState.gMap.getObjects() as Obj[])
        .filter((o) => isInteresting(o) && hexDistance(p.position, o.position) <= r)
        .sort((a, b) => hexDistance(p.position, a.position) - hexDistance(p.position, b.position))
    // An exit is a row of exit-grid hexes: report the nearest hex of each destination once.
    const exits = new Map<string, Record<string, unknown>>()
    const objects: Record<string, unknown>[] = []
    for (const o of near) {
        const e = o.extra
        if (o.type === 'misc' && e?.exitMapID !== undefined) {
            const k = `${e.exitMapID}/${e.exitElevation}`
            const seen = exits.get(k)
            if (seen) {
                seen.hexes = (seen.hexes as number) + 1
                continue
            }
            const d = describeObj(o)
            d.hexes = 1
            exits.set(k, d)
            objects.push(d)
        } else {
            objects.push(describeObj(o))
        }
    }
    out.objects = objects
    out.log = messageLog(opts.log ?? 8)
    // floating text over critters' heads (barks such as "Please fix the well."): on screen, not in the log
    const floats = (uiState.floatMessages ?? [])
        .filter((f) => !f.obj || !p || hexDistance(f.obj.position, p.position) <= r)
        .map((f) => `${f.obj?.name ?? '?'}: ${f.msg}`)
    if (floats.length) {
        out.floats = floats
    }
    if (globalState.uiMode === UIMode.loot) {
        // the loot window's item slots (ui_loot.ts drawInventory: img title + amount text)
        const slots = (id: string) =>
            Array.from(document.querySelectorAll(`#${id} img`)).map((img) => {
                const amount = (img.parentElement?.textContent ?? '').trim()
                return (
                    (img.getAttribute('title') ?? '?') +
                    (amount && amount !== '1' && amount !== 'x1' ? ` x${amount.replace(/^x/, '')}` : '')
                )
            })
        out.loot = { container: slots('lootBoxRight'), mine: slots('lootBoxLeft') }
    }
    const pop = openPopup()
    if (pop) {
        out.popup = pop
    }
    if (uiState.gameUIDisabled) {
        out.inputDisabled = true // a scripted scene runs: CE gameUiDisable
    }
    if (endgameShowing()) {
        // the ending slides or the credits (endgame.ts, #endgame-overlay) play for minutes; the
        // "continue playing?" box comes after them as a popup
        out.endgame = true
    }
    if (globalState.uiMode === UIMode.dialogue) {
        out.dialogue = {
            reply: textOf('dialogueBoxReply'),
            options: dialogueOptions().map((el, i) => `${i}: ${(el.textContent ?? '').replace(/^[-•]\s*/, '').trim()}`),
        }
    }
    return out
}

function inventory(): Record<string, unknown> {
    const p = globalState.player!
    return {
        armor: p.armor?.name ?? null,
        leftHand: p.leftHand?.name ?? null,
        rightHand: p.rightHand?.name ?? null,
        items: p.inventory.map((o: Obj) => ({
            uid: o.uid,
            name: o.name,
            subtype: o.subtype,
            amount: o.amount ?? 1,
        })),
    }
}

function stats(): Record<string, unknown> {
    const p = globalState.player!
    const special = ['STR', 'PER', 'END', 'CHA', 'INT', 'AGI', 'LUK']
    return {
        special: Object.fromEntries(special.map((s) => [s, p.getStat(s)])),
        skills: Object.fromEntries(SKILL_NAMES.map((s: string) => [s, p.getSkill(s)])),
        traits: p.traits.slice(),
        perks: p.perks.slice(),
    }
}

// checkup(): the review an agent runs once per map, before it moves on — level-up, the
// gear for its level, what to sell, the ammo it burns, healing. Only what the inventory
// and character screens show (item names, the proto stats the examine text gives, cost).
const HEALING_PIDS = new Set([40, 144, 273]) // Stimpak, Super Stimpak, Healing Powder (F2)
const PID_CAPS = 41

function avgDamage(w: Obj): number {
    const e = w.pro?.extra ?? {}
    return ((e.minDmg ?? 0) + (e.maxDmg ?? 0)) / 2
}

function checkup(): Record<string, unknown> {
    const p = globalState.player!
    const inv = p.inventory as Obj[]
    const all: Obj[] = [...inv, ...[p.leftHand, p.rightHand, p.armor].filter((o): o is Obj => !!o)]
    const str = p.getStat('STR')
    const advice: string[] = []
    const sell: { uid: number; name: string; amount: number; value: number; why: string }[] = []

    // level-up: CE characterEditorUpdateLevel hands out the points when the screen opens
    const level = p.stats.getBase('Level')
    const levelUp =
        (level > (p.editorLastLevel ?? 1) && 'open the character screen') ||
        (p.skills.skillPoints > 0 && `${p.skills.skillPoints} skill points to spend`) ||
        (p.pendingPerkPick && 'a perk to pick') ||
        null
    if (levelUp) {
        advice.push(`level-up: ${levelUp}`)
    }

    // weapons: usable ones (enough STR) ranked by average damage; the wielded one should lead
    const weapons = all
        .filter((o) => o.subtype === 'weapon')
        .map((w) => {
            const e = w.pro?.extra ?? {}
            return {
                uid: w.uid,
                name: w.name,
                dmg: `${e.minDmg ?? 0}-${e.maxDmg ?? 0}`,
                avg: avgDamage(w),
                range: e.maxRange1 ?? 0,
                ap: e.APCost1 ?? 0,
                minST: e.minST ?? 0,
                held: w === p.leftHand || w === p.rightHand,
                ammo: weaponAmmoInfo(p, w),
                obj: w,
            }
        })
        .sort((a, b) => b.avg - a.avg)
    const usable = weapons.filter(
        (w) => w.minST <= str && (!w.ammo || w.ammo.loaded || w.ammo.spare || w.ammo.laterSpare),
    )
    const best = usable[0]
    if (best && !best.held) {
        advice.push(`wield ${best.name} (avg ${best.avg} dmg) — better than what you hold`)
    }
    for (const w of weapons) {
        const a = w.ammo as { loaded: number; capacity: number; spare: number; laterSpare: number } | null
        if (w === best && a && a.loaded + a.spare + a.laterSpare < 3 * a.capacity) {
            advice.push(`${w.name}: ${a.loaded + a.spare + a.laterSpare} rounds left (< 3 reloads) — buy ammo`)
        }
        if (w !== best && !w.held && w.obj.stackCost() > 0) {
            sell.push({
                uid: w.uid,
                name: w.name,
                amount: w.obj.amount ?? 1,
                value: w.obj.stackCost(),
                why: 'spare weapon',
            })
        }
    }

    // ammo nobody's gun takes (CE weaponCanBeReloadedWith, by caliber)
    const calibers = new Set(weapons.map((w) => w.obj.pro?.extra?.caliber).filter((c) => c !== undefined && c > 0))
    const ammo = inv
        .filter((o) => o.subtype === 'ammo')
        .map((o) => ({
            uid: o.uid,
            name: o.name,
            rounds: ammoStackRounds(o),
            fits: calibers.has(o.pro?.extra?.caliber),
        }))
    for (const a of ammo.filter((a) => !a.fits)) {
        const o = inv.find((i) => i.uid === a.uid)!
        sell.push({ uid: a.uid, name: a.name, amount: o.amount ?? 1, value: o.stackCost(), why: 'no weapon for it' })
    }

    // armor: the worn one against the best in the pack (AC, then DR Normal)
    const armorRank = (o: Obj) => (o.pro?.extra?.AC ?? 0) + 2 * (o.pro?.extra?.stats?.['DR Normal'] ?? 0)
    const armors = all.filter((o) => o.subtype === 'armor').sort((a, b) => armorRank(b) - armorRank(a))
    if (!p.armor) {
        advice.push(armors[0] ? `wear ${armors[0].name}` : 'no armor — buy or loot one (leather armor or better)')
    } else if (armors[0] && armors[0] !== p.armor) {
        advice.push(`wear ${armors[0].name} — better than ${p.armor.name}`)
    }
    for (const a of armors.slice(1).filter((a) => a !== p.armor)) {
        sell.push({ uid: a.uid, name: a.name, amount: 1, value: a.stackCost(), why: 'worse armor' })
    }

    // healing: rest instead of drugs out of combat; stimpaks are for a fight going wrong
    const healing = inv
        .filter((o) => HEALING_PIDS.has(o.pid))
        .map((o) => ({ uid: o.uid, name: o.name, amount: o.amount ?? 1 }))
    const hp = p.getStat('HP')
    const maxHp = p.getStat('Max HP') || 1
    const stimpaks = healing.reduce((n, h) => n + h.amount, 0)
    if (!globalState.inCombat && hp < maxHp) {
        advice.push(`HP ${hp}/${maxHp}: rest('healed') — keep stimpaks for combat`)
    }
    if (stimpaks < 3) {
        advice.push(`${stimpaks} healing items — buy stimpaks (want 3+)`)
    }

    const caps = inv.filter((o) => o.pid === PID_CAPS).reduce((n, o) => n + (o.amount ?? 1), 0)
    const weight = p.getInventoryWeight()
    const carry = p.getStat('Carry')
    if (weight > carry * 0.9) {
        advice.push(`carrying ${weight}/${carry} lbs — sell or drop`)
    }
    if (sell.length) {
        advice.push(`sell at the next trader: ${sell.map((s) => s.name).join(', ')}`)
    }

    return {
        level,
        xp: p.stats.get('Experience'),
        // stat.cc pcGetExperienceForLevel: level * (level + 1) / 2 * 1000 for the next one
        xpNext: Math.floor(((level + 1) * level) / 2) * 1000,
        levelUp,
        hp,
        maxHp,
        caps,
        weight: `${weight}/${carry}`,
        armor: p.armor ? { name: p.armor.name, ac: p.armor.pro?.extra?.AC ?? 0 } : null,
        weapons: weapons.map((w) => ({
            uid: w.uid,
            name: w.name,
            dmg: w.dmg,
            range: w.range,
            ap: w.ap,
            minST: w.minST,
            held: w.held,
            ammo: w.ammo,
        })),
        ammo,
        healing,
        sell,
        advice,
    }
}

// A hidden tab gets no requestAnimationFrame, so the game would stand still while an
// agent drives it from a background browser pane. When the rAF loop has not ticked
// for a while, step the engine by hand (as the story crawler's stepEngine does).
function rafStalled(): boolean {
    return heart._lastTick !== undefined && performance.now() - heart._lastTick > 250 && !heart.paused
}

function pump(frames = 8): void {
    if (!rafStalled()) {
        return
    }
    const dt = (heart._targetTickTime ?? 33) + 1
    for (let i = 0; i < frames; i++) {
        heart._stepOnly((heart._lastTick ?? 0) + dt)
    }
}

// A macrotask without setTimeout: a hidden tab clamps timers to one a second (Chrome's
// intensive throttling: one a minute), so settle()'s loop of sleep(0) took its whole 15 s
// timeout per action in a background pane. MessageChannel messages are not throttled.
const yieldChannel = new MessageChannel()
const yieldQueue: (() => void)[] = []
yieldChannel.port1.onmessage = () => yieldQueue.shift()?.()
function yieldNow(): Promise<void> {
    return new Promise<void>((r) => {
        yieldQueue.push(r)
        yieldChannel.port2.postMessage(0)
    })
}

// A window behind others still gets requestAnimationFrame, but seldom (each frame ~200 ms
// apart): the game ran at a fifth of its speed while the agent waited (a scripted scene took
// minutes). Step the frames the slow loop missed, up to now — never ahead of the clock, so
// the next rAF frame sees dt 0.
let caughtUp = 0
function catchUp(): void {
    const last = heart._lastTick
    const dt = heart._targetTickTime ?? 33
    if (last === undefined || heart.paused || performance.now() - last < 2 * dt) {
        return
    }
    const now = performance.now()
    for (let t = last + dt; t <= now; t += dt) {
        heart._stepOnly(t)
        caughtUp++
    }
}

// play.html#agent: keep the frames going while the page is in the background, also between
// agent calls (the agent's own waits are plain timers; a scripted walk or a world-map journey
// runs on its own). rAF stops in a hidden pane and timers there are clamped, but a worker's
// timer is not, and its messages wake the page. Each message steps the frames rAF missed, at
// most 30 (a second) — after a longer stall the game resumes instead of racing. DH2 test
// tooling, not CE.
let backgroundClock: Worker | null = null
function startBackgroundClock(): void {
    if (backgroundClock || typeof Worker === 'undefined') {
        return
    }
    const src = 'setInterval(() => postMessage(0), 33)'
    backgroundClock = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })))
    backgroundClock.onmessage = () => {
        const last = heart._lastTick
        const dt = heart._targetTickTime ?? 33
        if (last === undefined || heart.paused) {
            return
        }
        const now = performance.now()
        if (now - last < 3 * dt) {
            return // rAF is running
        }
        let t = Math.max(last + dt, now - 30 * dt)
        heart._lastTick = t - dt
        for (; t <= now; t += dt) {
            heart._stepOnly(t)
            caughtUp++
        }
    }
}

async function tick(ms: number): Promise<void> {
    if (rafStalled()) {
        pump(Math.max(1, Math.round(ms / 33)))
        await yieldNow()
    } else {
        // not setTimeout: a pane behind other windows throttles timers even when not
        // document.hidden (each 100 ms wait took about 5 s)
        const end = performance.now() + ms
        while (performance.now() < end) {
            await yieldNow()
            catchUp()
        }
    }
}

/** Resolves once the player stands still and no animation/script is running (or timeout). */
// The last settle(): how long, how many polls, why it ended (agent timing diagnostics)
let lastSettle: Record<string, unknown> = {}
// an NPC standing on its turn this long with nothing changing is reported (settle → stalled)
const STALL_MS = 8000

async function settle(timeoutMs = 15000): Promise<Record<string, unknown>> {
    const t0 = performance.now()
    const caught0 = caughtUp
    await tick(120)
    let still = 0
    let polls = 0
    let why = 'timeout'
    // An NPC turn that neither acts nor ends (known_bugs CA199): the same combatant with the same
    // AP, standing, for STALL_MS — reported as `stalled` instead of a silent timeout
    let turnKey = ''
    let turnSince = performance.now()
    let stalled: Record<string, unknown> | null = null
    while (performance.now() - t0 < timeoutMs) {
        polls++
        const c = globalState.inCombat ? globalState.combat : null
        const who = c && !c.inPlayerTurn ? (c.combatants[c.whoseTurn] as Critter | undefined) : undefined
        if (who) {
            const k = `${who.uid}/${c!.whoseTurn}/${who.AP?.getAvailableCombatAP()}/${who.anim}/${who.position.x},${who.position.y}`
            if (k !== turnKey) {
                turnKey = k
                turnSince = performance.now()
            } else if (!who.inAnim() && performance.now() - turnSince > STALL_MS) {
                stalled = {
                    uid: who.uid,
                    name: who.name,
                    ap: who.AP?.getAvailableCombatAP(),
                    anim: who.anim,
                    art: who.art,
                    ms: Math.round(performance.now() - turnSince),
                }
                why = 'stalled'
                break
            }
        } else {
            turnKey = ''
        }
        const p = globalState.player
        const busy =
            globalState.isLoading ||
            (p && p.inAnim()) ||
            (globalState.inCombat && globalState.combat && !globalState.combat.inPlayerTurn)
        still = busy ? 0 : still + 1
        // a screen over the map (loot, dialogue, barter, inventory, a popup box): the game
        // waits for the player, there is nothing to settle. The dude's use animation opened
        // the loot screen at its action frame and stays unfinished while it is up (it held
        // every container open for the whole 15 s timeout)
        const m = globalState.uiMode
        if (!globalState.isLoading && (m !== UIMode.none || openPopup())) {
            why = 'screen'
            break
        }
        if (endgameShowing()) {
            why = 'endgame' // minutes of slides and credits: poll observe().endgame instead
            break
        }
        if (still >= 3) {
            why = 'still'
            break
        }
        await tick(100)
    }
    lastSettle = {
        ms: Math.round(performance.now() - t0),
        polls,
        why,
        stalled: rafStalled(),
        hidden: document.hidden,
        // frames the agent stepped because the window's frame loop ran slow (behind other windows)
        caughtUp: caughtUp - caught0,
        anim: globalState.player?.inAnim() ?? null,
    }
    // Scroll the view to the player, as a human would before the next move (screenshots)
    if (globalState.player && !globalState.isLoading) {
        centerCamera(globalState.player.position)
    }
    // every action reports how its wait ended: 'still' (the player stands), 'screen' (a
    // screen or box waits for input) or 'timeout' (something still runs)
    return { ...observe(), settled: { why, ms: lastSettle.ms, ...(stalled ? { stalled } : {}) } }
}

/** Pick a perk in the open perk dialog: a click on the line, then on the selected line again, which is DONE
 *  (CE character_editor.cc perkDialogHandleInput; uiCharacter/perkModal.ts). AG149. */
function pickPerk(name: string): Promise<Record<string, unknown>> {
    const row = [...document.querySelectorAll<HTMLElement>('#perk-modal-overlay [data-perk]')].find(
        (r) => r.dataset.perk === name,
    )
    if (!row) {
        return Promise.resolve({ error: `no perk ${name} in the perk dialog`, ...observe() })
    }
    return act(() => {
        row.click()
        row.click()
    })
}

/** Drag the `slot`-th item image of the loot / steal window (`observe().loot` order) to the other side, as the
 *  mouse does (uiInventory/dragdrop.ts makeDraggable). In the steal window (uiSteal.ts, CE inventory.cc
 *  inventoryOpenStealing: no 'Take All', drag only) a drag from the target is a steal attempt, `plant` drags one of
 *  the thief's items to the target; both roll Steal (CE skill.cc skillsPerformStealing). AG148. */
function lootDrag(slot: number, plant = false): Promise<Record<string, unknown>> {
    const from = document.getElementById(plant ? 'lootBoxLeft' : 'lootBoxRight')
    const to = document.getElementById(plant ? 'lootBoxRight' : 'lootBoxLeft')
    const img = from?.querySelectorAll('img')[slot]
    if (globalState.uiMode !== UIMode.loot || !img || !to) {
        return Promise.resolve({ error: `no loot slot ${slot}`, ...observe() })
    }
    return act(() => {
        const a = img.getBoundingClientRect()
        const b = to.getBoundingClientRect()
        const x0 = a.left + a.width / 2
        const y0 = a.top + a.height / 2
        const x1 = b.left + b.width / 2
        const y1 = b.top + b.height / 2
        img.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: x0, clientY: y0, bubbles: true }))
        window.dispatchEvent(new MouseEvent('mousemove', { clientX: x1, clientY: y1, bubbles: true }))
        window.dispatchEvent(new MouseEvent('mouseup', { button: 0, clientX: x1, clientY: y1, bubbles: true }))
        // the browser follows a real release with a click on the common ancestor of the press and the
        // release; the drag end waits for it (dragdrop.ts swallows it), else it eats the next click —
        // the Move Items window's ALL button (AG170)
        const common = img.closest('#lootBox') ?? document.body
        common.dispatchEvent(new MouseEvent('click', { button: 0, clientX: x1, clientY: y1, bubbles: true }))
    })
}

function act(fn: () => void, timeoutMs?: number): Promise<Record<string, unknown>> {
    try {
        fn()
    } catch (e) {
        return Promise.resolve({ error: String(e), ...observe() })
    }
    return settle(timeoutMs)
}

// A modal box on screen: a uiDialog box (alert, yes/no, text input — uiDialog.ts marks its overlay with
// the message and its buttons with their labels) or the barter / inventory amount box (uiBarter/swap.ts).
function openPopup(): { text: string; buttons: string[] } | null {
    const boxes = Array.from(document.querySelectorAll<HTMLElement>('[data-dialog]')).filter((el) => el.isConnected)
    const box = boxes[boxes.length - 1]
    if (box) {
        const buttons = Array.from(box.querySelectorAll<HTMLElement>('[data-button]')).map((b) => b.dataset.button!)
        return { text: box.dataset.dialog ?? '', buttons }
    }
    const mult = document.getElementById('moveMultOverlay')
    if (mult && mult.offsetParent !== null && getComputedStyle(mult).visibility !== 'hidden') {
        return { text: 'move how many?', buttons: ['moveMultAllBtn', 'moveMultDoneBtn', 'moveMultCancelBtn'] }
    }
    return null
}

/** Click a button of the open popup by its label ('YES', 'DONE' …) or, for the amount box, its id. */
function popup(label: string): Promise<Record<string, unknown>> {
    const box = Array.from(document.querySelectorAll<HTMLElement>('[data-dialog]')).pop()
    const btn =
        box?.querySelector<HTMLElement>(`[data-button="${CSS.escape(label)}"]`) ??
        (openPopup() ? document.getElementById(label) : null)
    if (!btn) {
        return Promise.resolve({ error: `no popup button ${label}`, ...observe() })
    }
    return act(() => btn.click())
}

// A player can't click the map or open Load while a dialogue, barter or a popup box is up (CE
// gdialog.cc and dbox.cc run their own input loops); scripts' dialogue nodes would be skipped or run
// against the reloaded state, and a box left open keeps uiMode on dialog.
function busy(loading = false): Record<string, unknown> | null {
    const m = globalState.uiMode
    // The death screen or the ending (CE showDeath / endgamePlaySlideshow: modal, input only ends
    // them). A load under the death screen came back to the main menu when that screen ended later
    if (endgameShowing()) {
        return { error: 'the death screen or the ending is showing: key("Escape") ends it (or wait)', ...observe() }
    }
    // CE gameUiDisable (a scripted scene, e.g. ecbdygrd's): the map ignores the player's clicks
    // and keys until the script calls game_ui_enable — leaving the map early strands the flag
    if (uiState.gameUIDisabled && !loading) {
        return { error: 'the game has disabled input (a scripted scene): settle() and wait', ...observe() }
    }
    if (openPopup() || m === UIMode.dialog) {
        return { error: 'popup open: answer it with popup(label) first', ...observe() }
    }
    return m === UIMode.dialogue || m === UIMode.barter
        ? { error: 'dialogue open: choose an option first', ...observe() }
        : null
}

async function walk(x: number, y: number, opts: { run?: boolean } = {}): Promise<Record<string, unknown>> {
    const b = busy()
    if (b) {
        return b
    }
    // Walk or run as asked; by default walk while sneaking — a run ends Sneak (CE _dude_run), and
    // [dh2] always-run (Config.engine.doAlwaysRun, back on after every reload) or a second click
    // on the same tile (a double click) made every agent move a run
    const p = globalState.player
    const run = opts.run ?? (p?.isSneaking ? false : !!Config.engine.doAlwaysRun)
    const o = await act(() => {
        const always = Config.engine.doAlwaysRun
        Config.engine.doAlwaysRun = run
        if (!run) {
            forgetMoveClick()
        }
        try {
            playerUse(null, { hex: { x, y } })
        } finally {
            Config.engine.doAlwaysRun = always
        }
    })
    const pos = globalState.player?.position
    return { reached: !!pos && pos.x === x && pos.y === y, ...o }
}

/**
 * ASCII map of the hexes around the player (rows = y, columns = x, x falling to the
 * right so the picture is roughly the screen turned 30°). Only what the screen shows:
 * '@' you, '.' reachable floor, '#' blocked, ' ' not reachable from here, 'E' exit,
 * 'D' door, 'i' item, a-z critters / usable scenery (listed in `legend` with uids).
 */
function minimap(radius = 12): {
    rows: string[]
    legend: Record<string, string>
    xRange: [number, number]
    yRange: [number, number]
} {
    const p = globalState.player!
    const W = 200
    const { block } = blockingMap(p, globalState.currentElevation)
    const reach = new Set<number>([p.position.y * W + p.position.x])
    const queue: Point[] = [p.position]
    while (queue.length) {
        const c = queue.shift()!
        for (const n of hexNeighbors(c)) {
            const k = n.y * W + n.x
            if (n.x < 0 || n.y < 0 || n.x >= W || n.y >= W || reach.has(k) || block.has(k)) {
                continue
            }
            if (hexDistance(p.position, n) > radius + 4) {
                continue
            }
            reach.add(k)
            queue.push(n)
        }
    }
    const marks = new Map<number, string>()
    const legend: Record<string, string> = {}
    let letter = 0
    for (const o of globalState.gMap!.getObjects() as Obj[]) {
        if (!isInteresting(o) || hexDistance(p.position, o.position) > radius) {
            continue
        }
        const k = o.position.y * W + o.position.x
        const e = o.extra
        if (o.type === 'misc' && e?.exitMapID !== undefined) {
            marks.set(k, 'E')
            continue
        }
        if (o.type === 'scenery' && o.subtype === 'door') {
            marks.set(k, 'D')
            legend.D = (legend.D ? legend.D + ', ' : '') + `door ${o.uid}`
            continue
        }
        if (o.type === 'item') {
            marks.set(k, 'i')
            legend.i = (legend.i ? legend.i + ', ' : '') + `${o.name} ${o.uid}`
            continue
        }
        if (o.type === 'critter' && (o as Critter).dead) {
            marks.set(k, 'x')
            continue
        }
        // letters for critters/scenery, skipping the ones that mark items and corpses
        while (letter < 26 && 'ix'.includes(String.fromCharCode(97 + letter))) {
            letter++
        }
        if (letter >= 26) {
            continue
        }
        const ch = String.fromCharCode(97 + letter++)
        marks.set(k, ch)
        legend[ch] = `${o.name || o.subtype || o.type} ${o.uid}`
    }
    const rows: string[] = []
    for (let y = p.position.y - radius; y <= p.position.y + radius; y++) {
        let row = ''
        for (let x = p.position.x + radius; x >= p.position.x - radius; x--) {
            const k = y * W + x
            if (x === p.position.x && y === p.position.y) {
                row += '@'
            } else if (marks.has(k)) {
                row += marks.get(k)
            } else if (block.has(k)) {
                row += '#'
            } else if (reach.has(k)) {
                row += '.'
            } else {
                row += ' '
            }
        }
        rows.push(row)
    }
    return {
        rows,
        legend,
        xRange: [p.position.x + radius, p.position.x - radius],
        yRange: [p.position.y - radius, p.position.y + radius],
    }
}

/** Use / talk to / open / pick up / (in combat) attack the object with this uid. */
function use(uid: number): Promise<Record<string, unknown>> {
    const o = onScreen(uid)
    if (!o) {
        return Promise.resolve({ error: `no object ${uid}` })
    }
    const b = busy()
    if (b) {
        return Promise.resolve(b)
    }
    // CE gmouse.cc → actionUseObject: the dude walks there on the game's own path finder, which
    // gives up past 2000 nodes (pathfinder.cc) — a far click then does nothing at all. Tell the
    // agent so instead of answering as if the use happened (AG142).
    const p = globalState.player!
    const before = { x: p.position.x, y: p.position.y, mode: globalState.uiMode, open: o.open, log: uiLogLength() }
    return act(() => playerUse(o)).then((r) => {
        const now = globalState.player?.position
        const unchanged =
            !!now &&
            now.x === before.x &&
            now.y === before.y &&
            globalState.uiMode === before.mode &&
            o.open === before.open &&
            uiLogLength() === before.log
        if (unchanged && o.position && hexDistance(now!, o.position) > 1) {
            return {
                error: 'nothing happened: the game path finder found no way there (too far, CE gives up past 2000 nodes) — goto(uid) first',
                ...r,
            }
        }
        return r
    })
}

function uiLogLength(): number {
    return document.getElementById('displayLog')?.childElementCount ?? 0
}

// The agent's route planner: a breadth-first search over the whole elevation on the blocking
// the path finder and minimap() use, with doors passable and critters ignored (they move).
// DH2 agent tool — CE pathfinderFindPath stops after 2000 nodes and treats a closed door as a
// wall for the dude, so a click far away or behind a door gets no path, and an agent walking
// by clicks stood around guessing waypoints.
interface RouteDoor {
    uid: number
    pos: [number, number]
    open: boolean
    locked: boolean
    step: number
}

function planRoute(to: Point, blockCritters = false): { path: Point[]; doors: RouteDoor[] } | null {
    const p = globalState.player
    if (!p) {
        return null
    }
    const W = 200
    const elevation = globalState.currentElevation
    const { block } = blockingMap(p, elevation)
    const doorAt = new Map<number, Obj>()
    for (const o of globalState.gMap!.getObjects(elevation) as Obj[]) {
        if (o.type === 'scenery' && o.subtype === 'door' && o.position) {
            doorAt.set(o.position.y * W + o.position.x, o)
        }
    }
    // [dh2] walk_limit: no step from inside the black map border to outside it (pathfinder.ts)
    const border = Config.ui.walkLimitToBorder ? walkBorderBounds() : null
    const inside = (x: number, y: number): boolean => {
        if (!border) {
            return true
        }
        const s = hexToScreen(x, y)
        return s.x >= border.minX && s.x <= border.maxX && s.y >= border.minY && s.y <= border.maxY
    }
    const start = p.position.y * W + p.position.x
    const goal = to.y * W + to.x
    const parent = new Int32Array(W * W).fill(-1)
    parent[start] = start
    const queue: number[] = [start]
    for (let qi = 0; qi < queue.length && parent[goal] === -1; qi++) {
        const t = queue[qi]
        const c = { x: t % W, y: Math.trunc(t / W) }
        for (const n of hexNeighbors(c)) {
            if (n.x < 0 || n.y < 0 || n.x >= W || n.y >= W) {
                continue
            }
            const k = n.y * W + n.x
            if (parent[k] !== -1) {
                continue
            }
            const o = block.get(k)
            if (o && k !== goal && !doorAt.has(k) && (blockCritters || o.type !== 'critter')) {
                continue
            }
            if (border && inside(c.x, c.y) && !inside(n.x, n.y)) {
                continue
            }
            parent[k] = t
            queue.push(k)
        }
    }
    if (parent[goal] === -1) {
        return null
    }
    const tiles: number[] = []
    for (let t = goal; t !== start; t = parent[t]) {
        tiles.push(t)
    }
    tiles.push(start)
    tiles.reverse()
    const path = tiles.map((t) => ({ x: t % W, y: Math.trunc(t / W) }))
    const doors: RouteDoor[] = []
    tiles.forEach((t, step) => {
        const d = doorAt.get(t)
        if (d) {
            doors.push({ uid: d.uid, pos: [d.position.x, d.position.y], open: !!d.open, locked: !!d.locked, step })
        }
    })
    return { path, doors }
}

function routeTarget(a: number, b?: number): { to: Point; obj: Obj | null } | { error: string } {
    if (b === undefined) {
        const o = byUid(a)
        return o ? { to: o.position, obj: o } : { error: `no object ${a}` }
    }
    return { to: { x: a, y: b }, obj: null }
}

/** The route to a hex (`route(x, y)`) or an object (`route(uid)`) without moving: its length
 *  and the doors on it, closed or locked ones included. */
function route(a: number, b?: number): Record<string, unknown> {
    const t = routeTarget(a, b)
    if ('error' in t) {
        return t
    }
    const r = planRoute(t.to)
    if (!r) {
        return { error: 'no route (walls all round, or another elevation)' }
    }
    const lockedDoor = r.doors.find((d) => !d.open && d.locked) ?? null
    return { steps: r.path.length - 1, doors: r.doors, lockedDoor }
}

/** Walk to a hex or next to an object along route(): long walks in stretches the game's path
 *  finder takes, closed doors opened on the way. Stops at a locked door (`blockedBy`), when a
 *  dialogue, combat or another map interrupts, or when the walk stops getting closer. */
// goto's combat turn (AG141): one walk along the planned route, as far as the move AP reach
async function combatStretch(a: number, b?: number): Promise<Record<string, unknown>> {
    const p = globalState.player!
    if (!globalState.combat?.inPlayerTurn) {
        return { error: 'in combat and not your turn: endTurn() / wait', ...observe() }
    }
    const t = routeTarget(a, b) as { to: Point; obj: Obj | null }
    const r = planRoute(t.to, true) ?? planRoute(t.to)
    if (!r) {
        return { error: 'no route', ...observe() }
    }
    const last = t.obj ? r.path.length - 2 : r.path.length - 1
    const ap = p.AP?.getAvailableMoveAP() ?? 0
    const door = r.doors.find((d) => !d.open && d.step <= last)
    const end = Math.min(last, ap, door ? door.step - 1 : last)
    if (end <= 0) {
        return {
            error: ap <= 0 ? 'in combat: no move AP left — endTurn()' : 'in combat: no step possible',
            ...observe(),
        }
    }
    const here = { ...p.position }
    const w = r.path[end]
    await walk(w.x, w.y)
    const now = globalState.player!.position
    if (now.x === here.x && now.y === here.y) {
        return { error: 'in combat: the walk did not start (blocked)', ...observe() }
    }
    const arrived = t.obj ? hexDistance(now, t.to) <= 1 : now.x === t.to.x && now.y === t.to.y
    return { stopped: 'combat', walked: hexDistance(here, now), arrived, ...observe() }
}

async function goto(a: number, b?: number, maxStretches = 40): Promise<Record<string, unknown>> {
    const t0 = routeTarget(a, b)
    if ('error' in t0) {
        return t0
    }
    // An object no route reaches (an elevator stub in the wall, a terminal behind a counter):
    // the nearest hex within two of it that a route reaches instead (CE uses objects from the
    // next hex; the caller sees `near`).
    if (t0.obj && !planRoute(t0.to)) {
        const here = globalState.player!.position
        const ring = [...hexNeighbors(t0.to), ...hexNeighbors(t0.to).flatMap((n) => hexNeighbors(n))]
            .filter((h, i, all) => all.findIndex((q) => q.x === h.x && q.y === h.y) === i)
            .filter((h) => !(h.x === t0.to.x && h.y === t0.to.y))
            .sort(
                (x, y) => hexDistance(x, t0.to) - hexDistance(y, t0.to) || hexDistance(x, here) - hexDistance(y, here),
            )
        const alt = ring.find(
            (h) =>
                planRoute(h) !== null &&
                !blockingMap(globalState.player!, globalState.currentElevation).block.has(h.y * 200 + h.x),
        )
        if (!alt) {
            return { error: 'no route', ...observe() }
        }
        const r = await goto(alt.x, alt.y, maxStretches)
        return r.arrived ? { ...r, near: hexDistance(alt, t0.to) } : r
    }
    const map0 = `${globalState.gMap?.name}/${globalState.currentElevation}`
    let stuck = 0
    const triedLocked = new Set<number>()
    for (let i = 0; i < maxStretches; i++) {
        const blocked = busy()
        if (blocked) {
            return blocked
        }
        if (globalState.inCombat) {
            // AG141: in combat a goto said nothing and stood still. A player's combat move is one
            // walk paid with move AP (CE combat: gmouse.cc → _dude_move): walk along the route as far
            // as the AP go, once, and say how far it got
            if (i > 0) {
                return { stopped: 'combat', ...observe() }
            }
            return combatStretch(a, b)
        }
        if (`${globalState.gMap?.name}/${globalState.currentElevation}` !== map0) {
            return { stopped: 'map changed', ...observe() }
        }
        const t = routeTarget(a, b) as { to: Point; obj: Obj | null }
        const here = globalState.player!.position
        if (t.obj ? hexDistance(here, t.to) <= 1 : here.x === t.to.x && here.y === t.to.y) {
            return { arrived: true, ...observe() }
        }
        const r = planRoute(t.to)
        if (!r) {
            return { error: 'no route', ...observe() }
        }
        // an object's own hex is the goal of the search; stop next to it
        const last = t.obj ? r.path.length - 2 : r.path.length - 1
        const door = r.doors.find((d) => !d.open && d.step <= last)
        const end = door ? door.step - 1 : last
        if (end <= 0 && door) {
            // a locked door may open on use: a script's use_p_proc (Vault City's gate VIEntDor
            // opens from inside, a guard's door for a citizen) — try once, then report it
            if (door.locked && triedLocked.has(door.uid)) {
                return { blockedBy: door, ...observe() }
            }
            if (door.locked) {
                triedLocked.add(door.uid)
                await use(door.uid)
                if (!byUid(door.uid)?.open) {
                    return { blockedBy: { ...door, tried: 'use' }, ...observe() }
                }
                continue
            }
            await use(door.uid)
            if (!byUid(door.uid)?.open) {
                return { error: `door ${door.uid} did not open`, blockedBy: door, ...observe() }
            }
            continue
        }
        let moved = false
        for (const len of [16, 8, 3]) {
            const w = r.path[Math.min(end, len)]
            await walk(w.x, w.y)
            const now = globalState.player!.position
            if (now.x !== here.x || now.y !== here.y) {
                moved = true
                break
            }
            if (globalState.uiMode !== UIMode.none) {
                break
            }
        }
        if (!moved) {
            if (globalState.uiMode !== UIMode.none) {
                return { stopped: modeName(), ...observe() }
            }
            // A critter in a doorway or corridor blocks the walk (CE _obj_blocking_at: critters
            // block the dude's path too). Next to it: push it aside, as the action menu's Push
            // (CE actions.cc actionPush — companions and most NPCs). Else around all critters if
            // there is a way, else two hexes aside so a companion follows and clears the way.
            const critters = (globalState.gMap!.getObjects() as Obj[]).filter(
                (c) => c.type === 'critter' && c !== globalState.player && !(c as Critter).dead,
            )
            const blocker = r.path
                .slice(1, 5)
                .map((h) => critters.find((m) => m.position.x === h.x && m.position.y === h.y))
                .find((m) => m !== undefined)
            if (blocker && stuck < 3) {
                stuck++
                if (hexDistance(here, blocker.position) <= 1) {
                    await act(() => performObjectAction(blocker, 'push'))
                    const after = blocker.position
                    if (!r.path.slice(1, 5).some((q) => q.x === after.x && q.y === after.y)) {
                        continue
                    }
                }
                const alt = planRoute(t.to, true)
                const side = hexNeighbors(here)
                    .flatMap((n) => hexNeighbors(n))
                    .find(
                        (h) =>
                            hexDistance(h, here) === 2 &&
                            !r.path.slice(0, 6).some((q) => q.x === h.x && q.y === h.y) &&
                            globalState.gMap!.recalcPath(here, h).length > 0,
                    )
                const w = alt ? alt.path[Math.min(alt.path.length - 1, 8)] : side
                if (w) {
                    await walk(w.x, w.y)
                }
                continue
            }
            if (++stuck >= 2) {
                return {
                    error: 'stuck: the walk does not get closer',
                    at: here,
                    next: r.path[1],
                    blocker: blocker ? { uid: blocker.uid, name: blocker.name } : null,
                    ...observe(),
                }
            }
        } else {
            stuck = 0
        }
    }
    return { error: 'gave up after maxStretches', ...observe() }
}

/** Ride an elevator on this elevation to `level` (an elevation of this map) or, with `mapID`,
 *  to that map's floor: walks onto the elevator's spatial (opening its door on the way, as a
 *  click inside it does), then presses the floor's button on the panel (CE elevator.cc). */
async function elevator(level: number, mapID?: number): Promise<Record<string, unknown>> {
    const blocked = busy()
    if (blocked) {
        return blocked
    }
    const el = globalState.currentElevation
    const here = globalState.player!.position
    const spatials = ((globalState.gMap!.getSpatials(el) ?? []) as { position?: Point; script?: string }[])
        .filter((sp) => sp.position && /elev/i.test(sp.script ?? ''))
        .sort((x, y) => hexDistance(x.position!, here) - hexDistance(y.position!, here))
    const sp = spatials.find((x) => planRoute(x.position!) !== null)
    if (!sp) {
        return { error: spatials.length ? 'no route to the elevator' : 'no elevator on this elevation', ...observe() }
    }
    if (!elevatorFloors()) {
        const g = await goto(sp.position!.x, sp.position!.y)
        if (!g.arrived && !elevatorFloors()) {
            return { error: 'did not reach the elevator', goto: g.error ?? g.stopped ?? g.blockedBy, ...observe() }
        }
        for (let i = 0; i < 20 && !elevatorFloors(); i++) {
            await tick(100)
        }
    }
    const floors = elevatorFloors()
    if (!floors) {
        return { error: 'the elevator panel did not open', ...observe() }
    }
    const map = mapID ?? globalState.gMap!.mapID
    const idx = floors.findIndex((f) => f.mapID === map && f.level === level)
    if (idx < 0) {
        return { error: `no floor ${level}${mapID !== undefined ? ' on map ' + mapID : ''}`, floors, ...observe() }
    }
    document.getElementById('elevatorButton' + (idx + 1))!.click()
    const t0 = performance.now()
    while (performance.now() - t0 < 20000 && (globalState.isLoading || globalState.currentElevation !== level)) {
        await tick(100)
    }
    return settle()
}

/** Push a critter one hex aside — the action menu's Push (CE actions.cc actionPush: party
 *  members and NPCs whose script allows it). */
function push(uid: number): Promise<Record<string, unknown>> {
    const blocked = busy()
    if (blocked) {
        return Promise.resolve(blocked)
    }
    const o = onScreen(uid)
    if (!o || o.type !== 'critter') {
        return Promise.resolve({ error: `no critter ${uid}` })
    }
    return act(() => performObjectAction(o, 'push'))
}

/** Use an inventory item on an object (a key on a door, rope on a well…): the use crosshair
 *  on that item, then a click on the target (CE game_mouse.cc, actions.cc
 *  _action_use_an_item_on_object: walks next to it first). */
function useItemOn(itemUid: number, targetUid: number): Promise<Record<string, unknown>> {
    const blocked = busy()
    if (blocked) {
        return Promise.resolve(blocked)
    }
    const item = invItem(itemUid)
    const target = onScreen(targetUid)
    if (!item || !target) {
        return Promise.resolve({ error: !item ? `no inventory item ${itemUid}` : `no object ${targetUid}` })
    }
    return act(() => {
        beginUseItemOn(item)
        usePendingItemOn(target)
    })
}

function clickId(id: string): Promise<Record<string, unknown>> {
    const el = document.getElementById(id)
    if (!el) {
        return Promise.resolve({ error: `no element #${id}` })
    }
    return act(() => el.click())
}

/** Reload the weapon in hand — what the HUD's weapon button does in its reload mode (CE
 *  interface.cc _intface_use_item, RELOAD: box after box, the AP in combat only when something
 *  loaded). The key 'r' is not CE's reload. */
function reload(): Promise<Record<string, unknown>> {
    const blocked = busy()
    if (blocked) {
        return Promise.resolve(blocked)
    }
    const w = globalState.player?.equippedWeapon
    if (!w?.weapon || ammoGetCapacity(w) <= 0) {
        return Promise.resolve({ error: 'no weapon that takes ammo in hand', ...observe() })
    }
    if (ammoGetQuantity(w) >= ammoGetCapacity(w)) {
        return Promise.resolve({ error: 'already full', ...observe() })
    }
    w.weapon.mode = 'reload'
    return clickId('attackButtonContainer')
}

// ─── Attack modes, hit chances, aimed attacks ────────────────────────────────
// DH2 agent tool: what the player sees and does with the item buttons — B swaps the active hand,
// a right-click on the item button cycles its actions (CE interface.cc interfaceCycleItemAction:
// a weapon's single / aimed / burst or secondary / secondary aimed, an empty hand's primary /
// aimed / secondary / secondary aimed move), and an aimed attack opens the called-shot window
// with a chance per location (CE combat.cc calledShotSelectHitLocation).

type AgentHand = 'left' | 'right'
const HIT_REGIONS = ['torso', 'head', 'eyes', 'groin', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg']

interface AttackMode {
    hand: AgentHand
    mode: string
    name: string
    aimed: boolean
    ap: number
    active: boolean
}

function handSlot(hand: AgentHand): 'leftHand' | 'rightHand' {
    return hand === 'right' ? 'rightHand' : 'leftHand'
}

/** The weapon item in a hand, null for an empty hand (or the fist stub), undefined for another item. */
function handWeapon(hand: AgentHand): WeaponObj | null | undefined {
    const item = globalState.player![handSlot(hand)]
    if (!item || item.pid === undefined) {
        return null
    }
    return item.weapon ? item : undefined
}

function activeAgentHand(): AgentHand {
    return globalState.player?.activeHand === 'rightHand' ? 'right' : 'left'
}

/** The selected mode of a hand: a weapon's mode name, or an empty hand's action. */
function selectedMode(hand: AgentHand): string | null {
    const item = handWeapon(hand)
    if (item) {
        return item.weapon!.mode
    }
    return item === null ? unarmedSelectedAction(globalState.player!, handSlot(hand)) : null
}

/** Run fn with `hand` active and `mode` selected, then put both back (no animation, no redraw). */
function withMode<T>(hand: AgentHand, mode: string, fn: () => T): T {
    const p = globalState.player!
    const slot = handSlot(hand)
    const item = handWeapon(hand)
    const prevHand = p.activeHand
    const prevWeaponMode = item?.weapon?.mode
    const prevIdx = [uiState.punchModeIdx, uiState.kickModeIdx]
    try {
        p.activeHand = slot
        if (item?.weapon) {
            item.weapon.mode = mode
        } else {
            const idx = ['primary', 'primaryAim', 'secondary', 'secondaryAim'].indexOf(mode)
            if (slot === 'rightHand') {
                uiState.kickModeIdx = idx
            } else {
                uiState.punchModeIdx = idx
            }
        }
        return fn()
    } finally {
        p.activeHand = prevHand
        if (item?.weapon && prevWeaponMode !== undefined) {
            item.weapon.mode = prevWeaponMode
        }
        ;[uiState.punchModeIdx, uiState.kickModeIdx] = prevIdx
    }
}

/** Every attack the item buttons offer, both hands: mode id, name, aimed, AP cost. */
function attackModes(): AttackMode[] {
    const p = globalState.player
    if (!p) {
        return []
    }
    const out: AttackMode[] = []
    for (const hand of ['left', 'right'] as AgentHand[]) {
        const slot = handSlot(hand)
        const item = handWeapon(hand)
        const active = activeAgentHand() === hand
        const current = selectedMode(hand)
        if (item) {
            const w = item.weapon!
            for (const mode of w.attackModes()) {
                const ap = withMode(hand, mode, () => w.getAttackAPCost(p, undefined, w.isCalled()))
                const aimed = mode === 'called' || mode === 'secondaryCalled'
                out.push({ hand, mode, name: `${item.name} ${mode}`, aimed, ap, active: active && current === mode })
            }
        } else if (item === null) {
            for (const a of unarmedActions(p, slot)) {
                out.push({
                    hand,
                    mode: a.action,
                    name: a.mode.name + (a.aiming ? ' (aimed)' : ''),
                    aimed: a.aiming,
                    ap: unarmedAPCost(p, a.mode, a.aiming),
                    active: active && current === a.action,
                })
            }
        }
    }
    return out
}

/** The to-hit (and crit) chance of every attack mode against a critter: aimed modes per location,
 *  with the target's own location names (an ant's antennae); `bad` is why the attack would be
 *  refused now (out of range, AP, no ammo — CE _combat_check_bad_shot), else 'ok'. */
function hitChances(uid: number): Record<string, unknown> {
    const p = globalState.player
    const t = onScreen(uid)
    if (!p || !t || t.type !== 'critter') {
        return { error: `no critter ${uid}` }
    }
    const combat = globalState.combat
    if (!combat) {
        return { error: 'not in combat' }
    }
    const target = t as Critter
    const modes = attackModes().map((m) =>
        withMode(m.hand, m.mode, () => {
            const chance = (region: string) => {
                const c = combat.getHitChance(p, target, region)
                return { hit: c.hit, crit: c.crit }
            }
            const row: Record<string, unknown> = { ...m, bad: combat.checkBadShot(p, target, m.aimed) }
            if (m.aimed) {
                const regions: Record<string, unknown> = {}
                for (const r of HIT_REGIONS) {
                    regions[r] = { ...chance(r), name: combat.hitLocationName(target, r) ?? r }
                }
                row.regions = regions
            } else {
                Object.assign(row, chance('torso'))
            }
            return row
        }),
    )
    return { target: describeObj(target), modes }
}

/** Attack a critter as the player would: swap to `hand` (the hand button), cycle the item button
 *  to `mode` (an id from attackModes()), click the critter, and for an aimed mode pick `region`
 *  in the called-shot window. Omitted options keep the current hand / mode; region defaults to
 *  the torso. */
async function attack(
    uid: number,
    opts: { hand?: AgentHand; mode?: string; region?: string } = {},
): Promise<Record<string, unknown>> {
    const b = busy()
    if (b) {
        return b
    }
    const o = onScreen(uid)
    if (!o || o.type !== 'critter') {
        return { error: `no critter ${uid}` }
    }
    if ((o as Critter).dead) {
        // playerUse on a corpse loots it: a fight loop aiming at the nearest critter opened the loot screen
        return { error: `${o.name} is dead`, ...observe() }
    }
    if (!globalState.inCombat || !globalState.combat?.inPlayerTurn) {
        return { error: 'not your turn in combat', ...observe() }
    }
    const region = opts.region ?? 'torso'
    if (!HIT_REGIONS.includes(region)) {
        return { error: `region must be one of ${HIT_REGIONS.join(', ')}` }
    }
    if (opts.hand && opts.hand !== activeAgentHand()) {
        await clickId('handSwapButton')
        if (opts.hand !== activeAgentHand()) {
            return { error: 'could not swap hands', ...observe() }
        }
    }
    const hand = activeAgentHand()
    if (opts.mode !== undefined) {
        const offered = attackModes().filter((m) => m.hand === hand)
        if (!offered.some((m) => m.mode === opts.mode)) {
            return { error: `mode ${opts.mode} not offered`, modes: offered.map((m) => m.mode) }
        }
        const button = document.getElementById('attackButtonContainer')
        for (let i = 0; i < 8 && selectedMode(hand) !== opts.mode; i++) {
            button?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
        }
        if (selectedMode(hand) !== opts.mode) {
            return { error: `could not select mode ${opts.mode}`, ...observe() }
        }
    }
    return act(() => {
        playerUse(o)
        if (globalState.uiMode === UIMode.calledShot) {
            document.getElementById(`calledShot-${region}-label`)?.click()
        }
    })
}

/** Rest as the Pip-Boy's alarm clock does (CE pipboy.cc): `until` 'healed', 'party' (until the
 *  party is healed), 'morning', 'noon', 'evening', 'midnight', '10m', '30m' or 1–6 hours.
 *  Refused where CE refuses it (hostiles about: "You cannot rest at this location!"). */
const REST_OPTIONS: Record<string, number> = {
    '10m': 0,
    '30m': 1,
    morning: 8,
    noon: 9,
    evening: 10,
    midnight: 11,
    healed: 12,
    party: 13,
}
async function rest(until: string | number = 'party'): Promise<Record<string, unknown>> {
    const blocked = busy()
    if (blocked) {
        return blocked
    }
    let option = typeof until === 'number' ? (until >= 1 && until <= 6 ? until + 1 : -1) : (REST_OPTIONS[until] ?? -1)
    // the alarm clock lists "until the party is healed" only with a hurt party member
    if (option === 13 && !restHealableParty().some((m: Critter) => m.getStat('HP') < m.getStat('Max HP'))) {
        option = 12
    }
    if (option < 0) {
        return { error: `rest: unknown "${String(until)}"`, ...observe() }
    }
    const r = await agentRest(option)
    if (!r.ok) {
        return { error: r.why, ...observe() }
    }
    return { rested: true, interrupted: !!r.interrupted, ...(await settle(5000)) }
}

/** The map view as a JPEG, written by agent/server.py to agent/shots/<name>.jpg (the canvas
 *  only — the HUD and the windows are DOM above it). */
async function screenshot(name: string): Promise<Record<string, unknown>> {
    const canvas = heart.canvas as HTMLCanvasElement | undefined
    if (!canvas) {
        return { error: 'no canvas' }
    }
    if (globalState.player && !globalState.isLoading) {
        centerCamera(globalState.player.position)
    }
    heart.draw?.() // the drawing buffer is read in the same task as it is drawn
    // the black scroll border and floating text are on the 2D overlay canvas
    // (render/webglDraw.ts renderScrollBorderOverlay): put it over the WebGL picture
    const shot = document.createElement('canvas')
    shot.width = canvas.width
    shot.height = canvas.height
    const ctx = shot.getContext('2d')!
    ctx.drawImage(canvas, 0, 0)
    const overlay = document.getElementById('textOverlay') as HTMLCanvasElement | null
    if (overlay && overlay.width > 0 && overlay.height > 0) {
        ctx.drawImage(overlay, 0, 0, shot.width, shot.height)
    }
    const blob = await new Promise<Blob | null>((r) => shot.toBlob(r, 'image/jpeg', 0.85))
    if (!blob) {
        return { error: 'the canvas gave no image' }
    }
    const file = name.replace(/[^A-Za-z0-9_-]/g, '_') + '.jpg'
    try {
        const res = await fetch(`agent_shots/${file}`, { method: 'PUT', body: blob })
        return (await res.json()) as Record<string, unknown>
    } catch (e) {
        return { error: `no agent server (${String(e)})` }
    }
}

/** Walk to the nearest hex of an exit grid and through it: to the world map (default), or to
 *  map `toMap` (an exit's exitMapID, as observe() lists the exits). Tries the nearest hexes of
 *  that grid in turn. */
async function leaveMap(toMap?: number): Promise<Record<string, unknown>> {
    const blocked = busy()
    if (blocked) {
        return blocked
    }
    const p = globalState.player
    const gm = globalState.gMap
    if (!p || !gm) {
        return { error: 'no map' }
    }
    const startMap = gm.name
    const startEl = globalState.currentElevation
    const hexes = (gm.getObjects() as Obj[])
        .filter((o) => {
            const id = o.extra?.exitMapID
            return id !== undefined && (toMap === undefined ? id < 0 : id === toMap)
        })
        .map((o) => o.position)
        .sort((u, v) => hexDistance(p.position, u) - hexDistance(p.position, v))
    if (hexes.length === 0) {
        return {
            error: toMap === undefined ? 'no exit to the world map here' : `no exit to map ${toMap}`,
            ...observe(),
        }
    }
    const gone = () =>
        globalState.uiMode === UIMode.worldMap ||
        globalState.gMap?.name !== startMap ||
        globalState.currentElevation !== startEl
    if (globalState.inCombat) {
        // in combat a player walks toward the exit turn by turn: a click on the exit hex moves as
        // far as the AP allow (CE animation.cc _check_move), then the turn ends
        for (let turn = 0; turn < 12 && globalState.inCombat && !gone(); turn++) {
            if (!globalState.combat?.inPlayerTurn) {
                await settle(15000)
                continue
            }
            const before = `${p.position.x},${p.position.y}`
            // the nearest exit hex from where the player stands now (the fight moves them around)
            const near = hexes
                .slice()
                .sort((u, v) => hexDistance(p.position, u) - hexDistance(p.position, v))
                .slice(0, 30)
            const target = near.find((h) => gm.recalcPath(p.position, h).length > 0) ?? near[0]
            await walk(target.x, target.y)
            if (gone()) {
                break
            }
            if (`${p.position.x},${p.position.y}` === before && turn > 0) {
                return { error: 'cannot move toward the exit in combat', ...observe() }
            }
            if (globalState.inCombat && globalState.combat?.inPlayerTurn) {
                await endTurn()
            }
        }
        if (gone()) {
            return { left: true, ...observe() }
        }
        if (globalState.inCombat) {
            return { error: 'still in combat after 12 turns', ...observe() }
        }
    }
    let tried = 0
    for (let i = 0; i < hexes.length && tried < 6; i += 3, tried++) {
        await goto(hexes[i].x, hexes[i].y)
        await settle(3000)
        if (
            globalState.uiMode === UIMode.worldMap ||
            globalState.gMap?.name !== startMap ||
            globalState.currentElevation !== startEl
        ) {
            return { left: true, ...observe() }
        }
        if (globalState.inCombat) {
            // combat started on the way: go on turn by turn (the combat branch above returns)
            return leaveMap(toMap)
        }
    }
    return { error: 'no exit hex reached', ...observe() }
}

/** Walk up to a critter and talk to it; refuses when combat starts on the way (use() would then
 *  attack). */
async function talkTo(uid: number): Promise<Record<string, unknown>> {
    const o = onScreen(uid)
    if (!o) {
        return { error: `no object ${uid} on screen` }
    }
    // CE actions.cc actionTalk: out of combat the dude talks from where he stands when the critter is
    // under 9 hexes and the line to it is free (else he runs up first). The game's own click does that
    // (playerUse → approachToTalk), so try it before the agent's goto: a walk-up first loses that
    // time (AG151: Granite on the oil rig's deck, the turret countdown started the fight on the way)
    const p = globalState.player
    if (!globalState.inCombat && p && o.position && hexDistance(p.position, o.position) < 9) {
        const r = await use(uid)
        if (globalState.uiMode === UIMode.dialogue || globalState.inCombat) {
            return r
        }
    }
    const g = await goto(uid)
    if (globalState.inCombat) {
        return { error: 'combat started on the way', goto: g.error ?? null, ...observe() }
    }
    return use(uid)
}

function invItem(uid: number): Obj | null {
    return globalState.player?.inventory.find((o: Obj) => o.uid === uid) ?? null
}

/** Use an inventory item on yourself, as the inventory's Use action (ui_inventory/panel.ts):
 *  drugs, books, explosives (opens the timer dialog — answer it with timerDone()). */
function useItem(uid: number): Promise<Record<string, unknown>> {
    const blocked = busy()
    if (blocked) {
        return Promise.resolve(blocked)
    }
    const o = invItem(uid)
    if (!o) {
        return Promise.resolve({ error: `no inventory item ${uid}` })
    }
    // The player opens the inventory to use an item: in combat that costs 4 AP (2 with Quick Pockets),
    // refused with too few (CE inventory.cc inventoryOpen; uiInventory/panel.ts showInventory)
    const p = globalState.player!
    if (globalState.inCombat && p.AP) {
        const cost = Math.max(0, 4 - 2 * (p.hasPerk('Quick Pockets') ? 1 : 0))
        if (cost > p.AP.getAvailableCombatAP()) {
            return Promise.resolve({ error: 'not enough action points to use the inventory', ...observe() })
        }
        p.AP.subtractCombatAP(cost)
    }
    return act(() => {
        o.use(p, undefined, true) // the inventory window's Use (uiInventory/panel.ts): an armed explosive stays in it
    })
}

/** Drop an inventory item at your feet (the inventory's Drop action). */
function drop(uid: number): Promise<Record<string, unknown>> {
    const blocked = busy()
    if (blocked) {
        return Promise.resolve(blocked)
    }
    const o = invItem(uid)
    if (!o) {
        return Promise.resolve({ error: `no inventory item ${uid}` })
    }
    return act(() => {
        o.drop(globalState.player!)
    })
}

/** Confirm the timer / quantity dialog (ui_barter/swap.ts uiGetTimer, uiGetAmount). */
function timerDone(): Promise<Record<string, unknown>> {
    return clickId('moveMultDoneBtn')
}

/** Pick up an item from the ground (the action menu's Get, ui_contextmenu.ts). */
function pickup(uid: number): Promise<Record<string, unknown>> {
    const blocked = busy()
    if (blocked) {
        return Promise.resolve(blocked)
    }
    const o = onScreen(uid)
    if (!o || o.type !== 'item') {
        return Promise.resolve({ error: `no item ${uid}` })
    }
    // CE pathfinderFindPath stops after 2000 nodes: an item far away gets no walk and stays where
    // it lies, as a click on it would — say so instead of a quiet observe() (AG116)
    return act(() => o.pickup(globalState.player!)).then((r) =>
        (globalState.gMap!.getObjects() as Obj[]).includes(o)
            ? { error: `item ${uid} not picked up (no path within reach?): goto() near it first`, ...r }
            : r,
    )
}

/** Examine an object (the action menu's Look, CE _obj_examine: its description_p_proc runs — a
 *  script may roll Perception or set a GVAR there); the lines go to the message log. */
function examine(uid: number): Promise<Record<string, unknown>> {
    const blocked = busy()
    if (blocked) {
        return Promise.resolve(blocked)
    }
    const o = onScreen(uid)
    if (!o) {
        return Promise.resolve({ error: `no object ${uid}` })
    }
    return act(() => performObjectAction(o, 'look'))
}

function choose(i: number): Promise<Record<string, unknown>> {
    const opts = dialogueOptions()
    if (globalState.uiMode !== UIMode.dialogue || !opts[i]) {
        return Promise.resolve({ error: `no dialogue option ${i}`, ...observe() })
    }
    return act(() => opts[i].click())
}

/** In the steal window (uiSteal.ts): drag the target's item `name` to the thief, or with `plant` the thief's item
 *  to the target, as the mouse does. This is the same attempt the action recorder replays: the amount box for a
 *  stack (`popup`), then CE skillsPerformStealing. CE has no Take All while stealing (inventory.cc
 *  _setup_inventory), so the agent had no way to steal (AG122). */
function steal(name: string, plant = false): Promise<Record<string, unknown>> {
    const lists = stealLists()
    const control = getReplayControl('stMove')
    if (!lists || !control) {
        return Promise.resolve({ error: 'no steal window open' })
    }
    // the target's hand items and worn armor are not in the window (CE inventoryOpenLooting, _gIsSteal)
    const item = (plant ? lists.thief : lists.target).find(
        (o) => (o.name ?? '').toLowerCase() === name.toLowerCase() && (plant || ((o.flags ?? 0) & 0x7000000) === 0),
    )
    if (!item) {
        return Promise.resolve({ error: `no ${name} to ${plant ? 'plant' : 'steal'}` })
    }
    return act(() => {
        void control({ t: 'stMove', ip: item.pid, plant: plant || undefined })
    })
}

function useSkill(skill: string, uid?: number): Promise<Record<string, unknown>> {
    const blocked = busy()
    if (blocked) {
        return Promise.resolve(blocked)
    }
    const idx = SKILL_NAMES.findIndex((s: string) => s.toLowerCase() === skill.toLowerCase())
    // no target: the player (Sneak toggles on the dude, as the skilldex button does)
    const o = uid === undefined ? globalState.player : onScreen(uid)
    if (idx < 0) {
        return Promise.resolve({ error: `unknown skill ${skill}; one of ${SKILL_NAMES.join(', ')}` })
    }
    if (!o) {
        return Promise.resolve({ error: `no object ${uid}` })
    }
    return act(() => {
        globalState.skillMode = (idx + 1) as Skills
        globalState.uiMode = UIMode.useSkill
        playerUse(o)
    })
}

/** Press a key as the keyboard would (hotkeys.ts): ' ' ends the turn, 'Enter' ends combat, 'a' starts combat, … */
function key(k: string, mods: { ctrl?: boolean; shift?: boolean } = {}): Promise<Record<string, unknown>> {
    return act(() => {
        // `code` as the physical key gives it: the skill hotkeys 1–8 are read from `code`
        // (hotkeys.ts DIGIT_CODES, so Shift+digit works too), and without it '1' did nothing
        const code = /^[0-9]$/.test(k) ? 'Digit' + k : /^[a-z]$/i.test(k) ? 'Key' + k.toUpperCase() : undefined
        const init = { key: k, code, ctrlKey: !!mods.ctrl, shiftKey: !!mods.shift, bubbles: true, cancelable: true }
        // From the focused element, as a real key press: it bubbles through document (the
        // character screen's and dialog boxes' listeners) up to window (the hotkeys)
        const target = document.activeElement ?? document.body
        target.dispatchEvent(new KeyboardEvent('keydown', init))
        target.dispatchEvent(new KeyboardEvent('keyup', init))
    })
}

function endTurn(): Promise<Record<string, unknown>> {
    if (!globalState.inCombat || !globalState.combat?.inPlayerTurn) {
        return Promise.resolve({ error: 'not your turn', ...observe() })
    }
    // A screen still open (the called-shot window, a box): the player cannot end the turn
    // under it (CE combat.cc calledShotSelectHitLocation runs its own modal input loop, so
    // _combat_input never sees the end-turn key while the window is up); ending it
    // here ran the next turns with the frame loop paused by that screen — combat stood still
    if (globalState.uiMode !== UIMode.none) {
        return Promise.resolve({ error: `a screen is open (${modeName()})`, ...observe() })
    }
    return act(() => globalState.combat!.nextTurn(), 60000)
}

// ─── Saves ────────────────────────────────────────────────────────────────────

// The save index (saveload.ts saveMetaList) and single records: a long game's saves hold
// every visited map each (130 saves of 20–36 MB), and reading all of them to list them or
// to export one crashed the page (out of memory).
async function listSaves(): Promise<{ id?: number; name: string; map: string; when: string }[]> {
    const metas = await new Promise<{ id?: number; name: string; currentMap: string; timestamp: number }[]>((r) =>
        saveMetaList(r),
    )
    return metas
        .map((s) => ({ id: s.id, name: s.name, map: s.currentMap, when: new Date(s.timestamp).toISOString() }))
        .sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
}

function save(name: string, slot = -1): Promise<number> {
    // CE main.cc mainLoop: once the dude is DAM_DEAD the same pass sets up the death ending and
    // quits to the death scene, so no save exists of a dead dude. A save during the death
    // animation (combat already over) loaded a dead Ada (AG144)
    if (globalState.player?.dead) {
        return Promise.reject(new Error('cannot save: the player is dead (CE death scene)'))
    }
    if (globalState.inCombat) {
        return Promise.reject(new Error('cannot save in combat (CE)'))
    }
    // CE main.cc mainLoop: the dude's death ends the game (showDeath, back to the main menu) — there is
    // no save after it. The agent saved during the death scene, and the save loaded a dead player (AG119).
    if (globalState.player?.dead) {
        return Promise.reject(new Error('cannot save: the player is dead (CE)'))
    }
    // CE worldmap.cc wmWorldMapFunc's input loop has no save key: a save from the world map
    // loaded on the last local map, with the party far away on the world map (AG98)
    if (globalState.uiMode === UIMode.worldMap) {
        return Promise.reject(new Error('cannot save on the world map (CE)'))
    }
    // CE game.cc gameUiDisable (a scripted scene) turns the keyboard and the interface bar off:
    // no save menu. A save made then stored the disabled input, and its load stranded it (CA246)
    if (uiState.gameUIDisabled) {
        return Promise.reject(new Error('cannot save during a scripted scene (CE gameUiDisable): settle() first'))
    }
    // CE game.cc gameHandleKey is the only place the save keys (F4, F6) are read: a dialogue, barter, loot,
    // inventory or other window runs its own input loop without them. The agent saved in the middle of a
    // dialogue with Chris in Navarro (AG121).
    if (globalState.uiMode !== UIMode.none) {
        return Promise.reject(new Error(`cannot save with a window open (${UIMode[globalState.uiMode]}) (CE)`))
    }
    return new Promise((r) => gameSave(name, slot, r))
}

function fileName(name: string): string {
    return name.replace(/[^A-Za-z0-9_.-]+/g, '_').slice(0, 100) + '.json'
}

async function exportSave(id: number): Promise<unknown> {
    const s = await new Promise<SaveGame | null>((r) => getSave(id, r))
    if (!s) {
        throw new Error(`no save ${id}`)
    }
    const res = await fetch(`agent_saves/${fileName(`${s.name}`)}`, { method: 'PUT', body: JSON.stringify(s) })
    return res.json()
}

/** Save to IndexedDB, then export the record to disk. Returns { id, export }. */
async function saveAndExport(name: string): Promise<unknown> {
    const id = await save(name)
    return { id, export: await exportSave(id) }
}

async function exportedSaves(): Promise<unknown> {
    return (await fetch('agent_saves/')).json()
}

/** Read an exported save back into IndexedDB (as a new slot). Returns its id. */
async function importSave(file: string): Promise<number> {
    const res = await fetch(`agent_saves/${file}`)
    if (!res.ok) {
        throw new Error(`cannot read ${file}: ${res.status}`)
    }
    const s: SaveGame = await res.json()
    // saveload.ts putSave: the game's own connection (database version 2) and the save index
    // entry; opening 'darkfo' at version 1 here failed with a VersionError and never resolved (AG36)
    return new Promise((r) => putSave(s, (id) => r(id)))
}

async function load(idOrName: number | string): Promise<Record<string, unknown>> {
    const b = busy(true)
    if (b) {
        return b
    }
    // A save's name works too (listSaves); a name gameLoad doesn't know loaded nothing and
    // returned the current state as if it had (AG97).
    let id = idOrName
    if (typeof id === 'string') {
        const name = id
        const hit = (await listSaves()).filter((s) => s.name === name).pop()
        if (hit?.id === undefined) {
            return { error: `no save named ${name}` }
        }
        id = hit.id
    }
    // From the main menu, as its Load Game button does (ui_mainmenu.ts handleButton)
    // Wait for a map load in progress (the main menu's background map): its image
    // callbacks would count into the save's asset counter and the load never ends.
    const t0 = performance.now()
    while (globalState.isLoading && performance.now() - t0 < 30000) {
        await tick(100)
    }
    if (globalState.uiMode === UIMode.mainMenu) {
        hideMainMenu()
    }
    // CE has no Load on the world map (wmWorldMapFunc takes no save keys); the agent's load
    // from there left the world map open over the loaded map, and the next click on it entered
    // a town entrance (AG106)
    if (globalState.uiMode === UIMode.worldMap) {
        uiPort.uiCloseWorldMap()
    }
    gameLoad(id)
    await sleep(500)
    return settle(60000)
}

// Put an inventory item in the active hand (or wear armor) — what dragging it onto the hand
// slot in the inventory screen does (CE _invenWieldFunc via inventoryWield.ts invenWield).
// Reload afterwards with key('r') (the normal reload of the weapon in hand).
// `item`: the uid, or the item's name as inventory() lists it (the first match)
function wield(item: number | string): Record<string, unknown> {
    const blocked = busy()
    if (blocked) {
        return blocked
    }
    const p = globalState.player
    const found = p?.inventory.find((o) => (typeof item === 'number' ? o.uid === item : o.name === item))
    if (!p || !found) {
        return { error: 'not in inventory', ...observe() }
    }
    invenWield(p, found, scriptHand(p))
    uiDrawWeapon()
    return observe()
}

/** Take the item out of a hand back into the inventory (the inventory screen's drag from the
 *  hand slot; CE inventory.cc). `hand`: 'left', 'right' or 'both' (default). */
function unwield(hand: 'left' | 'right' | 'both' = 'both'): Record<string, unknown> {
    const blocked = busy()
    if (blocked) {
        return blocked
    }
    const p = globalState.player
    if (!p) {
        return { error: 'no player' }
    }
    for (const h of hand === 'both' ? (['leftHand', 'rightHand'] as const) : ([`${hand}Hand`] as const)) {
        invenUnwield(p, h)
    }
    uiDrawWeapon()
    return observe()
}

// The world map as the screen shows it: the party marker, its destination, and the places
// drawn on the map (known areas: the circles and labels a player sees).
function worldmap(): Record<string, unknown> {
    if (isDh1()) {
        return f1AgentWorld() // Fallout 1's world map (worldmap/fo1/F1Worldmap.ts)
    }
    const wp = getWorldmapPlayer()
    const areas = Object.values(globalState.mapAreas ?? {})
        // what the screen shows: refreshAreaMarkers draws every known city (CE worldmap.cc
        // wmInterfaceDrawCircleOverlay for state != CITY_STATE_UNKNOWN) and the fog hides the
        // ones on an unknown subtile — a city the party passed near is listed before its first visit
        .filter((a) => a.state === true && subTileVisitedState(a.worldPosition.x, a.worldPosition.y) !== 0)
        .map((a) => ({ id: a.id, name: a.name, center: areaCenter(a), visited: a.visitedState === 2 }))
    return {
        open: globalState.uiMode === UIMode.worldMap,
        party: wp ? { x: Math.round(wp.x), y: Math.round(wp.y) } : null,
        target: wp?.target ?? null,
        here: wp ? (withinArea(wp)?.name ?? null) : null,
        areas,
    }
}

// A click on the world map at (x, y) (Worldmap.ts onclick → partyInitWalking); waits until the
// party stops (arrived, or an encounter / the map took over) or `timeoutMs` passes.
async function worldTravel(x: number, y: number, timeoutMs = 35000): Promise<Record<string, unknown>> {
    if (isDh1()) {
        return f1Travel({ kind: 'clickAt', x: Math.trunc(x), y: Math.trunc(y) }, timeoutMs)
    }
    if (globalState.uiMode !== UIMode.worldMap) {
        return { error: 'world map not open', ...worldmap() }
    }
    // a town map still open (the view after leaving a city) holds the party: walk on the world
    // view, as a player switches to it with the view button first (uiWorldmap.ts)
    const town = document.getElementById('areamap')
    if (town && town.style.visibility !== 'hidden' && town.style.display !== 'none') {
        document.getElementById('worldmapViewButton')?.click()
    }
    partyInitWalking(Math.trunc(x), Math.trunc(y))
    // CE wmPartyWalkingStep ends a walk at the first step into walk-masked terrain (water,
    // impassable mountains): say so instead of returning as if the party had arrived
    if (!getWorldmapPlayer()?.target) {
        const wp = getWorldmapPlayer()
        if (wp && (wp.x !== Math.trunc(x) || wp.y !== Math.trunc(y))) {
            return { blocked: true, ...worldmap() }
        }
    }
    const t0 = performance.now()
    while (performance.now() - t0 < timeoutMs) {
        await tick(200)
        // a spotted encounter (CE wmRndEncounterOccurred: Outdoorsman roll) asks YES / NO on
        // the world map: hand the box to the caller (popup('YES') / popup('NO'))
        const pop = openPopup()
        if (pop) {
            return { encounter: pop, ...worldmap() }
        }
        const wp = getWorldmapPlayer()
        if (globalState.uiMode !== UIMode.worldMap || !wp?.target) {
            break
        }
    }
    if (globalState.uiMode !== UIMode.worldMap) {
        return { left: true, ...(await settle(30000)) }
    }
    const wp = getWorldmapPlayer()
    const blockedOnWay = !!wp && !wp.target && (Math.abs(wp.x - x) > 1 || Math.abs(wp.y - y) > 1)
    return blockedOnWay ? { blocked: true, ...worldmap() } : worldmap()
}

// Fallout 1 (DH1): the world map and town map windows take a player's clicks through
// f1AgentInput (F1Worldmap.ts) — a click on the world (on the party: the drop button), a town
// button, the town / world toggle, a town map entrance. Waits until the party stops, the window
// shows a town map, or a map loads (an encounter, a town).
async function f1Travel(
    input: Parameters<typeof f1AgentInput>[0],
    timeoutMs = 60000,
): Promise<Record<string, unknown>> {
    if (!f1AgentInput(input)) {
        return { error: 'world map not open', ...f1AgentWorld() }
    }
    // stopped for 3 s: arrived (an encounter or a town blinks and loads after the party stops)
    const t0 = performance.now()
    let still = 0
    while (performance.now() - t0 < timeoutMs) {
        await tick(200)
        const w = f1AgentWorld()
        if (!w.open || w.townMap) {
            break
        }
        still = w.moving ? 0 : still + 200
        if (still >= 3000) {
            break
        }
    }
    if (!f1AgentWorld().open) {
        return { left: true, ...(await settle(30000)) }
    }
    return f1AgentWorld()
}

/** DH1: press a town button (travel there; at the town: its town map or, on the first visit, the
 *  town itself). */
function worldTown(town: number): Promise<Record<string, unknown>> {
    return f1Travel({ kind: 'town', town })
}

/** DH1: the town / world toggle (the world map's town map, or back to the world). */
function worldToggle(): Promise<Record<string, unknown>> {
    return f1Travel({ kind: 'toggle' })
}

/** DH1: an entrance on the open town map (`worldmap().townMap.entrances[i].section`). */
function worldEnter(section: number): Promise<Record<string, unknown>> {
    return f1Travel({ kind: 'section', section })
}

/** DH1: the drop button (a click on the party): the town here, or the terrain map. */
function worldDrop(): Promise<Record<string, unknown>> {
    const w = f1AgentWorld() as { party: { x: number; y: number } }
    return f1Travel({ kind: 'clickAt', x: w.party.x, y: w.party.y })
}

// ─── Error log ────────────────────────────────────────────────────────────────

// The game's error log (src/errorLog.ts, kept in each save) as the agent reads it between actions:
// the kinds that are new or happened again since the last call, worst first, expected ones left out.
let errorsSeen = new Map<string, number>()
function errors(all = false): { level: string; count: number; added: number; text: string; maps: string }[] {
    const order = ['uncaught', 'rejection', 'error', 'warn', 'dbgwarn']
    const rows: { level: string; count: number; added: number; text: string; maps: string }[] = []
    const seen = new Map<string, number>()
    for (const [key, e] of Object.entries(gameErrorLog.toJSON().entries)) {
        seen.set(key, e.count)
        const added = e.count - (errorsSeen.get(key) ?? 0)
        if (isExpected(e) || (!all && added <= 0)) {
            continue
        }
        rows.push({
            level: e.category ? `${e.level}:${e.category}` : e.level,
            count: e.count,
            added,
            text: e.text.split(/\r?\n/)[0].slice(0, 160),
            maps: e.maps.join(','),
        })
    }
    errorsSeen = seen
    rows.sort(
        (a, b) => order.indexOf(a.level.split(':')[0]) - order.indexOf(b.level.split(':')[0]) || b.added - a.added,
    )
    return rows
}

// ---- Trading, looting, fleeing, checkpoints, aimed shots (the per-map routine's tools) ----

function barterRow(o: Obj): Record<string, unknown> {
    return { uid: o.uid, name: o.name, amount: o.amount ?? 1, value: o.stackCost() }
}

/** The open barter screen as the player sees it: both inventories, both tables, the merchant's
 *  price for their table (CE _barter_compute_value) and the value of the player's offer. */
function barterState(): Record<string, unknown> {
    const b = activeBarter
    if (!b || globalState.uiMode !== UIMode.barter) {
        return { error: 'no barter screen: in a dialogue with a trader, barter() opens it' }
    }
    return {
        mine: b.playerInventory().map(barterRow),
        theirs: b.merchantInventory().map(barterRow),
        myTable: b.list('l').map(barterRow),
        theirTable: b.list('r').map(barterRow),
        price: b.quote(),
        offered: b.offerValue(),
    }
}

/** The dialogue window's Barter button (CE gameDialogBarterButtonUpMouseUp). */
async function barter(): Promise<Record<string, unknown>> {
    if (globalState.uiMode !== UIMode.dialogue) {
        return { error: 'no dialogue open: talkTo(trader) first' }
    }
    await clickId('dialogueBarterButton')
    await settle(3000)
    return barterState()
}

/** Move `amount` (default all) of an item onto its owner's table, or from a table back into the
 *  inventory — what a drag in the barter screen does. */
function barterPut(uid: number, amount?: number): Record<string, unknown> {
    const b = activeBarter
    if (!b) {
        return barterState()
    }
    // A count below 1 moved a negative amount (Math.min(-n, stack)) and left a negative stack in
    // the inventory; to take something back, pass the uid of the item on the table
    if (amount !== undefined && (!Number.isInteger(amount) || amount < 1)) {
        return { error: `amount must be a whole number of 1 or more, not ${amount}`, ...barterState() }
    }
    const find = (l: Obj[]) => l.find((o) => o.uid === uid)
    const mine = find(b.playerInventory())
    const theirs = find(b.merchantInventory())
    if (mine || theirs) {
        const o = (mine ?? theirs)!
        b.put(mine ? 'player' : 'merchant', o, Math.min(amount ?? o.amount ?? 1, o.amount ?? 1))
        return barterState()
    }
    for (const [list, to] of [
        ['l', 'leftInv'],
        ['r', 'rightInv'],
    ] as const) {
        const idx = b.list(list).findIndex((o) => o.uid === uid)
        if (idx >= 0) {
            const o = b.list(list)[idx]
            void b.move(list + idx, to, Math.min(amount ?? o.amount ?? 1, o.amount ?? 1))
            return barterState()
        }
    }
    return { error: `no item ${uid} in the barter screen`, ...barterState() }
}

/** The Offer button: true when the merchant accepts (CE _barter_attempt_transaction). */
async function barterOffer(): Promise<Record<string, unknown>> {
    const b = activeBarter
    if (!b) {
        return barterState()
    }
    const ok = b.offer()
    await settle(1500)
    return { accepted: ok, ...barterState() }
}

/** The Talk button: back to the dialogue. */
async function barterEnd(): Promise<Record<string, unknown>> {
    activeBarter?.end()
    return settle(3000)
}

/** Loot every visible body within `radius` hexes: walk to it, open it (the same click as
 *  use()), Take All, Done. Containers only with `containers: true` — in a shop or a home that
 *  is stealing, which the owner's script may answer. Locked ones are reported, not opened. */
async function lootAround(radius = 15, opts: { containers?: boolean } = {}): Promise<Record<string, unknown>> {
    const p = globalState.player
    if (!p || globalState.inCombat) {
        return { error: 'not in combat: finish the fight first' }
    }
    const blocked = busy()
    if (blocked) {
        return blocked
    }
    const targets = (globalState.gMap!.getObjects() as Obj[]).filter(
        (o) =>
            o.inventory?.length > 0 &&
            o.visible !== false &&
            hexDistance(p.position, o.position) <= radius &&
            ((o.type === 'critter' && (o as Critter).dead) || (!!opts.containers && o.subtype === 'container')),
    )
    targets.sort((a, b) => hexDistance(p.position, a.position) - hexDistance(p.position, b.position))
    const done: Record<string, unknown>[] = []
    for (const o of targets) {
        if (o.locked) {
            done.push({ uid: o.uid, name: o.name, skipped: 'locked' })
            continue
        }
        await use(o.uid)
        if (globalState.uiMode !== UIMode.loot) {
            done.push({ uid: o.uid, name: o.name, skipped: messageLog(1)[0] ?? 'did not open' })
            if (globalState.inCombat) {
                break
            }
            continue
        }
        const before = p.inventory.length
        await clickId('lootBoxTakeAllButton')
        await clickId('lootBoxDoneButton')
        done.push({ uid: o.uid, name: o.name, took: p.inventory.length - before })
    }
    return { looted: done, ...observe() }
}

/** The End Combat button (CE combatAttemptEnd): ends a fight with nobody left who wants it,
 *  e.g. after the enemy died but bystanders stay in the combat list (combat.msg 103 if not). */
async function endCombat(): Promise<Record<string, unknown>> {
    if (!globalState.inCombat) {
        return { error: 'not in combat' }
    }
    if (!globalState.combat?.inPlayerTurn) {
        await settle(15000)
    }
    await key('Enter')
    return settle(5000)
}

/** Leave the map through the nearest exit to the world map, also in combat (a random
 *  encounter's map edge), turn by turn — leaveMap() with the fleeing spelled out. */
function flee(): Promise<Record<string, unknown>> {
    return leaveMap()
}

/** A rotating save: keeps the last `keep` saves named cp_*, deleting the oldest. Call it before
 *  world map travel, a map change and a risky dialogue. */
async function checkpoint(label: string, keep = 4): Promise<Record<string, unknown>> {
    const saves = (await listSaves()).filter((s) => s.name.startsWith('cp_'))
    const id = await save(`cp_${label}`)
    for (const s of saves.slice(0, Math.max(0, saves.length + 1 - keep))) {
        if (s.id !== undefined) {
            await new Promise<void>((r) => deleteSave(s.id!, () => r()))
        }
    }
    return { id, kept: Math.min(keep, saves.length + 1) }
}

/** The shot to take at a critter: an aimed shot at the eyes only when it hits clearly more often
 *  than not (≥ 60 %: an eye shot that misses wastes the turn), else the best unaimed mode. */
function bestShot(uid: number): Record<string, unknown> {
    const h = hitChances(uid) as { error?: string; modes?: Record<string, unknown>[] }
    if (h.error || !h.modes) {
        return h
    }
    // checkBadShot says 'ok' for a shot that can be taken (CE combatCheckBadShot 0)
    const rows = h.modes.filter((m) => !m.bad || m.bad === 'ok')
    for (const m of rows.filter((m) => m.aimed)) {
        const eyes = (m.regions as Record<string, { hit: number }>).eyes
        if (eyes.hit >= 60) {
            return { hand: m.hand, mode: m.mode, region: 'eyes', hit: eyes.hit, ap: m.ap }
        }
    }
    const plain = rows.filter((m) => !m.aimed).sort((a, b) => (b.hit as number) - (a.hit as number))[0]
    if (plain) {
        return { hand: plain.hand, mode: plain.mode, region: 'torso', hit: plain.hit, ap: plain.ap }
    }
    const bad = h.modes.map((m) => m.bad).find((b) => b && b !== 'ok')
    return { error: `no shot: ${bad ?? 'none'}${bad === 'dead' ? '' : ' — move closer'}` }
}

export function installAgentApi(): void {
    const api = {
        skipMovies: (on = true) => setGameMovieSkipAll(on),
        lootAll: () => clickId('lootBoxTakeAllButton'),
        lootDone: () => clickId('lootBoxDoneButton'),
        // steal(slot) from run 4 (AG148) and steal(name[, plant]) from run 3 (AG122) share the name
        steal: (what: number | string, plant = false) =>
            typeof what === 'number' ? lootDrag(what) : steal(what, plant),
        plant: (slot: number) => lootDrag(slot, true),
        lootTake: (slot: number) => lootDrag(slot),
        pickPerk: (name: string) => pickPerk(name),
        clickId,
        popup,
        useItem,
        useItemOn,
        drop,
        timerDone,
        worldmap,
        worldTravel,
        worldTown,
        worldToggle,
        worldEnter,
        worldDrop,
        wield,
        unwield,
        reload,
        attackModes,
        hitChances,
        attack,
        rest,
        screenshot,
        errors,
        leaveMap,
        talkTo,
        observe,
        canSee,
        minimap,
        inventory,
        stats,
        checkup,
        barter,
        barterState,
        barterPut,
        barterOffer,
        barterEnd,
        lootAround,
        flee,
        endCombat,
        checkpoint,
        bestShot,
        settle,
        lastSettle: () => lastSettle,
        walk,
        route,
        goto,
        push,
        elevator,
        use,
        pickup,
        examine,
        choose,
        useSkill,
        key,
        endTurn,
        listSaves,
        save,
        exportSave,
        saveAndExport,
        exportedSaves,
        importSave,
        load,
        deleteSave,
        object: (uid: number) => {
            const o = byUid(uid)
            return o ? describeObj(o) : null
        },
        /** the open barter or companion-trade screen's trade logic (uiBarter/screen.ts BarterControl), else null */
        get activeBarter() {
            const b = activeBarter
            if (!b) {
                return null
            }
            // the merchant's prices go into the catalog each time an agent looks at the trade (AG150)
            const merchant = barterMerchantNow()
            if (merchant) {
                recordPrices(merchant, b.merchantInventory())
            }
            // put() of a weapon onto the player's table that beats one in use returns the warning
            // (AG146): the sale stays allowed
            return {
                ...b,
                put: (side: 'player' | 'merchant', item: Obj, amount: number) => {
                    b.put(side, item, amount)
                    return side === 'player' && b.quote() > 0 ? sellWarning(item) : null
                },
            }
        },
        /** the equipment of the player (or the party member `uid`; 'party' = everyone): armour with
         *  DT / DR, both hands, weapons, ammo per type, healing, money, weight and warnings
         *  (agentLoadout.ts, AG150) */
        loadout: (uid?: number | 'party') => {
            if (uid === 'party') {
                return partyLoadout()
            }
            const p = globalState.player
            const c =
                uid === undefined || uid === null
                    ? p
                    : (globalState.gParty?.getPartyMembers() ?? []).find((m: Critter) => m.uid === uid)
            return c ? loadoutOf(c) : { error: `no party member ${uid}` }
        },
        /** the merchants' prices seen in trades so far (a regex filters item names), cheapest first */
        prices: (re?: RegExp | string) => priceCatalog(typeof re === 'string' ? new RegExp(re, 'i') : re),
        /** every weapon of the player (or the party member `uid`), best first, with skill, damage,
         *  AP per mode, range, rounds and a rough damage-per-AP score (agentWeapons.ts, AG146) */
        weapons: (uid?: number, opts: { target?: number } = {}) => {
            const p = globalState.player
            const c =
                uid === undefined || uid === null
                    ? p
                    : (globalState.gParty?.getPartyMembers() ?? []).find((m: Critter) => m.uid === uid)
            // target: score against that critter's DT / DR for each weapon's damage type
            const t = opts.target === undefined ? undefined : (byUid(opts.target) as Critter | null)
            if (opts.target !== undefined && (!t || t.type !== 'critter')) {
                return { error: `no critter ${opts.target}` }
            }
            return c ? weaponsOf(c, t ?? undefined) : { error: `no party member ${uid}` }
        },
        help: () =>
            'observe({radius,log}) — its notices come first; weapons(uid?,{target}) canSee(x,y,uid?) minimap(r) inventory() stats() checkup() barter() barterPut(uid,n) barterOffer() barterEnd() lootAround(r,{containers}) flee() endCombat() checkpoint(label) bestShot(uid) walk(x,y,{run}) use(uid) pickup(uid) choose(i) popup(label) useSkill(name,uid?) ' +
            'errors(all?) wield(uid or name) unwield(hand) reload() attackModes() hitChances(uid) attack(uid,{hand,mode,region}) rest(until) screenshot(name) leaveMap(toMap?) talkTo(uid) worldTravel(x,y) — observe() lists the party and the rounds; ' +
            'key(k,{ctrl,shift}) endTurn() save(name) saveAndExport(name) listSaves() exportSave(id) ' +
            'exportedSaves() importSave(file) load(id or name) — actions return a promise of observe() after the game settles',
    }
    ;(window as unknown as { dh2agent: typeof api }).dh2agent = api
}

if (typeof window !== 'undefined' && (Config.engine.debug || /(^|[#&])agent(=1)?(&|$)/.test(location.hash))) {
    installAgentApi()
    if (/(^|[#&])agent(=1)?(&|$)/.test(location.hash)) {
        startBackgroundClock()
    }
    // Fair play: the spatial-trigger debug labels (Config.ui.showSpatials) name hidden traps
    Config.ui.showSpatials = false
    // play.html#agent&nomovies — an agent cannot watch the movies; skip them all
    if (/(^|[#&])nomovies(&|$)/.test(location.hash)) {
        setGameMovieSkipAll(true)
    }
}
