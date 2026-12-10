// The reload checker's in-page half (tools/reloadcheck.mjs, npm run reloadcheck). DH2 test tooling, no CE
// counterpart; installed with dh2check (src/autocheck.ts).
//
// One case: the player's inventory is laid out (ammo stacks with a top box, other items, more weapons,
// stacks of the same weapon) and a weapon is reloaded or unloaded through the player's own paths:
// - hud: the weapon in the active hand, the attack button in reload mode (ui.ts, CE interface.cc
//   _intface_item_reload / _intface_use_item), in combat with some AP or out of it;
// - drag: an ammo stack dropped on the weapon (uiInventory/dragdrop.ts tryLoadAmmoIntoWeapon, CE
//   inventory.cc _drop_ammo_into_weapon), the Move Items window answering a number of boxes;
// - unload: the item menu's Unload (uiInventory/panel.ts → itemMenu.ts unloadWeapon, CE inventory.cc
//   GAME_MOUSE_ACTION_MENU_ITEM_UNLOAD), the weapon in a hand or in the list.
// Reported: the weapon, the inventory list afterwards (pid, count, rounds, ammo type), the AP, the
// sounds and the message log.
import { world } from './state/world.js'
import { services } from './state/services.js'
import type { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { ActionPoints } from './combat/actionPoints.js'
import { tryLoadAmmoIntoWeapon, exitAllContainers } from './uiInventory/dragdrop.js'
import { unloadInventoryWeapon } from './uiInventory/itemMenu.js'
import { setAmountOverrides } from './uiBarter/swap.js'
import { uiDrawWeapon } from './uiHud.js'
import { skillLogSince } from './skillcheck.js'

/** An inventory entry: an ammo stack (`n` boxes, `q` rounds in the top one), a weapon (`q` loaded
 *  rounds of `t`), or another item. */
export interface InvEntry {
    pid: number
    n: number
    q?: number
    t?: number
}

export interface ReloadCase {
    path: 'hud' | 'drag' | 'unload'
    weapon: InvEntry // the weapon acted on (n > 1: a stack of it, in the list)
    where: 'hand' | number // the active hand, or its index in the list
    items: InvEntry[] // the list without the weapon
    stack: number // drag: the ammo entry's index in `items`
    boxes: number // drag: boxes the Move Items window answers
    combat: boolean
    ap: number
}

export interface ReloadResult {
    case: number
    error?: string
    hand?: InvEntry | null
    items?: InvEntry[]
    ap?: number | null
    sounds?: string[]
    log?: string[]
    loaded?: boolean // drag: tryLoadAmmoIntoWeapon's answer
}

const entry = (o: Obj): InvEntry => {
    const e: InvEntry = { pid: o.pid, n: o.amount ?? 1 }
    if (o.subtype === 'ammo' || o.subtype === 'weapon') {
        e.q = o.ammoQuantity ?? undefined
    }
    if (o.subtype === 'weapon') {
        e.t = o.ammoTypePid ?? undefined
    }
    return e
}

function make(e: InvEntry): Obj {
    const o = createObjectWithPID(e.pid) as Obj
    o.amount = e.n
    if (e.q !== undefined) {
        o.ammoQuantity = e.q
    }
    if (e.t !== undefined) {
        o.ammoTypePid = e.t
    }
    return o
}

export async function reloadTry(cases: ReloadCase[]): Promise<ReloadResult[]> {
    const p = world.player as Critter
    const out: ReloadResult[] = []
    const any = p as unknown as Record<string, unknown>
    const keep = {
        inventory: p.inventory,
        left: p.leftHand,
        right: p.rightHand,
        hand: any.activeHand,
        ap: p.AP,
        inCombat: world.inCombat,
    }
    const audio = services.audioEngine as unknown as Record<string, (...a: unknown[]) => void>
    const keepWeaponSfx = audio.playWeaponSfx
    const keepSfx = audio.playSfx
    let sounds: string[] = []
    audio.playWeaponSfx = (id: unknown, type: unknown) => {
        sounds.push(`weapon:${String(id)}:${String(type)}`)
    }
    audio.playSfx = (name: unknown) => {
        sounds.push(String(name))
    }
    exitAllContainers()
    try {
        for (let i = 0; i < cases.length; i++) {
            const c = cases[i]!
            try {
                sounds = []
                const inv = c.items.map(make)
                const w = make(c.weapon)
                p.leftHand = undefined
                p.rightHand = undefined
                any.activeHand = 'rightHand'
                if (c.where === 'hand') {
                    w.amount = 1
                    p.rightHand = w as never
                } else {
                    inv.splice(c.where, 0, w)
                }
                p.inventory = inv
                world.inCombat = c.combat
                if (c.combat) {
                    p.AP = new ActionPoints(p)
                    p.AP.combat = c.ap
                    p.AP.move = 0
                } else {
                    p.AP = null as never
                }
                const mark = skillLogSince(-1).seq
                let loaded: boolean | undefined
                if (c.path === 'hud') {
                    const ws = (w as unknown as { weapon?: { mode: string } }).weapon
                    if (!ws) {
                        throw new Error('no weapon state')
                    }
                    uiDrawWeapon() // (a weapon new in the hand starts on its primary action: uiHud.ts)
                    ws.mode = 'reload'
                    const button = document.getElementById('attackButtonContainer')!
                    if (button.classList.contains('weaponDisabled')) {
                        throw new Error('attack button disabled')
                    }
                    ;(button.onclick as () => void)()
                } else if (c.path === 'drag') {
                    const ammo = c.items[c.stack]!
                    if (ammo.n > 1) {
                        setAmountOverrides([c.boxes])
                    }
                    loaded = await tryLoadAmmoIntoWeapon(
                        inv.find((o) => o !== w && o.pid === ammo.pid)!,
                        w,
                    )
                    setAmountOverrides([])
                } else {
                    // uiInventory/panel.ts 'unload'
                    unloadInventoryWeapon(p.inventory, w, c.where !== 'hand')
                }
                out.push({
                    case: i,
                    hand: p.rightHand ? entry(p.rightHand as unknown as Obj) : null,
                    items: p.inventory.map(entry),
                    ap: c.combat ? p.AP!.combat : null,
                    sounds: sounds.slice(),
                    log: skillLogSince(mark).lines,
                    loaded,
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        }
    } finally {
        audio.playWeaponSfx = keepWeaponSfx
        audio.playSfx = keepSfx
        p.inventory = keep.inventory
        p.leftHand = keep.left
        p.rightHand = keep.right
        any.activeHand = keep.hand
        p.AP = keep.ap
        world.inCombat = keep.inCombat
        uiDrawWeapon()
    }
    return out
}
