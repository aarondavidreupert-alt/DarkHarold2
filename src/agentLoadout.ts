// Agent API equipment overview — `dh2agent.loadout()` and the merchant price catalog
// `dh2agent.prices()` (known_bugs AG150). An aid for a scripted player, no game rule: it reads what
// the game itself uses, so an agent sees in one answer what a critter wears, holds and carries, and
// what is short before it sets out.
//
// Sources, all as combat and the inventory read them:
//   - armour: the worn armour (Critter.getEquippedArmor, CE inventory.cc critterGetArmor), AC with
//     the armour's bonus (Critter.armorClass, CE stat.cc critterGetStat(STAT_ARMOR_CLASS)), DT / DR
//     per damage type (Critter.damageThreshold / damageResistance, CE critterGetStat(STAT_DAMAGE_*))
//   - weapons: agentWeapons.ts weaponInfo (CE item.cc weaponGet*), an empty hand as its unarmed move
//     (unarmed.ts unarmedHandMode / unarmedAPCost, CE item.cc unarmedGetDamage, item.cc
//     weaponGetMeleeDamage adds the Melee Damage stat to the top)
//   - ammo: the stacks' rounds (weaponAmmo.ts ammoStackRounds, CE ammoGetQuantity) and which carried
//     guns take them (weaponCanBeReloadedWith, CE weaponCanBeReloadedWith)
//   - money: scripting.ts itemGetTotalCaps (CE item.cc itemGetTotalCaps); weight: Critter.
//     getInventoryWeight against the Carry stat (CE item.cc objectGetInventoryWeight, STAT_CARRY_WEIGHT)
//   - prices: the merchant's quote for one piece (uiBarter/quote.ts barterQuote, CE inventory.cc
//     _barter_compute_value) and what a piece fetches on the player's table (Obj.stackCost, CE
//     item.cc itemGetCost — the value the barter screen shows under that table)

import { Critter, Obj, objectIsWeapon } from './object.js'
import { itemGetTotalCaps } from './scripting.js'
import { weaponCanBeReloadedWith, ammoStackRounds } from './weaponAmmo.js'
import { unarmedHandMode, unarmedAPCost } from './unarmed.js'
import { barterQuote } from './uiBarter/quote.js'
import { weaponInfo, WeaponInfo } from './agentWeapons.js'
import globalState from './globalState.js'

/** CE proto_types.h PROTO_ID_STIMPACK / PROTO_ID_SUPER_STIMPACK / PROTO_ID_HEALING_POWDER */
const HEALING_PIDS: Record<number, string> = { 40: 'Stimpak', 144: 'Super Stimpak', 273: 'Healing Powder' }
const DAMAGE_TYPES = ['Normal', 'Laser', 'Fire', 'Plasma', 'Electrical', 'EMP', 'Explosive'] as const

/** the thresholds behind loadout().warnings: an agent's planning margin, not a game value */
export const LOADOUT_LIMITS = { minHealing: 3, minBursts: 3, weightShare: 0.9 }

interface HandInfo {
    hand: 'left' | 'right'
    active: boolean
    weapon: WeaponInfo | null
    /** an empty hand: its unarmed move as the attack */
    unarmed: { name: string; damage: [number, number]; ap: number; skill: number } | null
}

function handInfo(c: Critter, slot: 'leftHand' | 'rightHand'): HandInfo {
    const item = c[slot] as Obj | undefined
    const active = c.isPlayer ? (c.activeHand ?? 'leftHand') === slot : slot === 'rightHand'
    const hand = slot === 'leftHand' ? 'left' : 'right'
    if (item && objectIsWeapon(item)) {
        return { hand, active, weapon: weaponInfo(item, c), unarmed: null }
    }
    if (item) {
        return { hand, active, weapon: null, unarmed: null }
    }
    const mode = unarmedHandMode(c, slot)
    return {
        hand,
        active,
        weapon: null,
        unarmed: {
            name: mode.name,
            damage: [mode.minDmg + mode.bonusDamage, mode.maxDmg + mode.bonusDamage + c.getStat('Melee')],
            ap: c.isPlayer ? unarmedAPCost(c, mode, false) : mode.apCost,
            skill: c.getSkill('Unarmed'),
        },
    }
}

function carriedWeapons(c: Critter): Obj[] {
    const seen = new Set<Obj>()
    for (const w of [c.leftHand, c.rightHand, ...c.inventory] as (Obj | undefined)[]) {
        if (w && objectIsWeapon(w)) {
            seen.add(w)
        }
    }
    return [...seen]
}

/** One critter's equipment: armour, both hands, every weapon, ammo per type, healing, money,
 *  weight, and the warnings an agent should act on before it travels. */
export function loadoutOf(c: Critter): Record<string, unknown> {
    const armorObj = c.getEquippedArmor()
    const armor = armorObj
        ? {
              uid: armorObj.uid,
              name: armorObj.name,
              ac: c.getArmorAC(),
              dt: Object.fromEntries(DAMAGE_TYPES.map((t) => [t, c.damageThreshold(t)])),
              dr: Object.fromEntries(DAMAGE_TYPES.map((t) => [t, c.damageResistance(t)])),
          }
        : null
    const hands = [handInfo(c, 'leftHand'), handInfo(c, 'rightHand')]
    const weapons = carriedWeapons(c)
    const weaponList = weapons
        .map((w) => weaponInfo(w, c))
        .sort((a, b) => b.score - a.score)
        .map((w) => ({ uid: w.uid, name: w.name, where: w.where, score: w.score, best: w.best, ammo: w.ammo }))

    // ammo per proto: rounds and the carried guns that take it
    const ammo = new Map<number, { pid: number; name: string; rounds: number; fits: string[] }>()
    for (const a of c.inventory) {
        if (a.subtype !== 'ammo') {
            continue
        }
        const e = ammo.get(a.pid) ?? { pid: a.pid, name: a.name, rounds: 0, fits: [] }
        e.rounds += ammoStackRounds(a)
        for (const w of weapons) {
            if (weaponCanBeReloadedWith(w, a) && !e.fits.includes(w.name)) {
                e.fits.push(w.name)
            }
        }
        ammo.set(a.pid, e)
    }

    const healing: Record<string, number> = {}
    let healTotal = 0
    for (const it of c.inventory) {
        const n = HEALING_PIDS[it.pid]
        if (n) {
            healing[n] = (healing[n] ?? 0) + (it.amount ?? 1)
            healTotal += it.amount ?? 1
        }
    }

    const carried = c.getInventoryWeight()
    const carry = c.getStat('Carry')

    // warnings
    const warnings: string[] = []
    if (!armor) {
        warnings.push('no armor worn')
    }
    if (healTotal < LOADOUT_LIMITS.minHealing) {
        warnings.push(`only ${healTotal} healing items (Stimpak, Super Stimpak, Healing Powder)`)
    }
    const active = hands.find((h) => h.active)
    const held = active?.weapon
    if (held?.ammo) {
        const total = held.ammo.loaded + held.ammo.spare
        const burst = held.modes.find((m) => m.mode === 'burst')
        const per = burst ? burst.rounds : 1
        const shots = Math.floor(total / Math.max(1, per))
        if (shots < LOADOUT_LIMITS.minBursts * (burst ? 1 : 4)) {
            warnings.push(
                `${held.name}: ${total} rounds = ${shots} ${burst ? 'bursts' : 'shots'} left (${held.ammo.type ?? 'no ammo'})`,
            )
        }
    }
    if (!hands.some((h) => h.unarmed) && !weapons.some((w) => weaponInfo(w, c).attackType === 'melee')) {
        warnings.push('no free hand or melee weapon for weak foes (rounds only)')
    }
    if (carry > 0 && carried > carry * LOADOUT_LIMITS.weightShare) {
        warnings.push(`heavy: ${carried} of ${carry} lbs`)
    }

    return {
        uid: c.uid,
        name: c.name,
        hp: c.getStat('HP'),
        maxHp: c.getStat('Max HP'),
        ac: c.armorClass(),
        armor,
        hands,
        weapons: weaponList,
        ammo: [...ammo.values()],
        healing,
        money: itemGetTotalCaps(c),
        weight: { carried, carry },
        warnings,
    }
}

/** the player and every living party member */
export function partyLoadout(): Record<string, unknown>[] {
    const p = globalState.player
    if (!p) {
        return []
    }
    // the car's trunk is a party member too (CE party_member.cc), not a critter (AG152)
    const members = (globalState.gParty?.getPartyMembers() ?? []).filter(
        (m: Critter) => m.type === 'critter' && !m.dead,
    )
    return [p, ...members].map((c) => loadoutOf(c))
}

// ---- merchant price catalog ------------------------------------------------------------------

const CATALOG_KEY = 'dh2_agent_prices'

export interface PriceEntry {
    pid: number
    name: string
    subtype: string
    /** pieces on offer */
    amount: number
    /** what one piece costs the player now (the merchant's quote) */
    buy: number
    /** what one piece of it fetches on the player's table */
    sell: number
}

export interface MerchantPrices {
    merchant: string
    uid: number
    map: string
    /** game ticks when recorded */
    time: number
    items: PriceEntry[]
}

function readCatalog(): Record<string, MerchantPrices> {
    try {
        return JSON.parse(localStorage.getItem(CATALOG_KEY) ?? '{}') as Record<string, MerchantPrices>
    } catch {
        return {}
    }
}

/** Record the open barter's merchant inventory with its prices (replaces that merchant's entry). */
export function recordPrices(merchant: Critter, inventory: Obj[]): MerchantPrices {
    const items: PriceEntry[] = []
    for (const it of inventory) {
        const amount = it.amount ?? 1
        // one piece of the stack, as a lone piece on the table: the item with amount 1 (its
        // stackCost, CE itemGetCost, then counts one)
        const one = Object.create(it) as Obj
        one.amount = 1
        items.push({
            pid: it.pid,
            name: it.name,
            subtype: it.subtype ?? it.type,
            amount,
            buy: barterQuote(merchant, [one]),
            sell: one.stackCost(),
        })
    }
    const entry: MerchantPrices = {
        merchant: merchant.name,
        uid: merchant.uid,
        map: globalState.gMap?.name ?? '',
        time: globalState.gameTickTime,
        items,
    }
    const cat = readCatalog()
    cat[`${entry.map}/${merchant.uid}`] = entry
    try {
        localStorage.setItem(CATALOG_KEY, JSON.stringify(cat))
    } catch {
        // storage full: the entry is still returned
    }
    return entry
}

/** The recorded catalog, optionally only items whose name matches `re`, cheapest first. */
export function priceCatalog(
    re?: RegExp,
): { merchant: string; map: string; name: string; buy: number; amount: number }[] {
    const out: { merchant: string; map: string; name: string; buy: number; amount: number }[] = []
    for (const m of Object.values(readCatalog())) {
        for (const it of m.items) {
            if (!re || re.test(it.name)) {
                out.push({ merchant: m.merchant, map: m.map, name: it.name, buy: it.buy, amount: it.amount })
            }
        }
    }
    return out.sort((a, b) => a.buy - b.buy)
}
