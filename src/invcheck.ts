// The inventory checker's in-page half (tools/invcheck.mjs). Per case a carrier — the dude (raw STR,
// Small Frame, a Carry bonus as Strong Back gives it) or a critter made from a proto — gets an inventory
// (ammo stacks with a partial top box, weapons loaded or empty, containers with contents, power armor,
// hidden items) and maybe a wielded / worn item outside the list; then an item is offered to it, or to a
// bag in the dude's inventory. Reported is what DH2 works out:
//   - each entry's stackWeight and the carrier's getInventoryWeight (CE item.cc itemGetWeight /
//     objectGetInventoryWeight);
//   - Carry and the AP with and without the inventory (CE stat.cc critterGetStat: STAT_CARRY_WEIGHT,
//     the overload penalty on STAT_MAXIMUM_ACTION_POINTS);
//   - canCarry for the offered item (CE item.cc itemAttemptAdd: -6 too heavy or the bag full, -5 a
//     non-biped critter without CRITTER_BARTER).
// The STR values DH2 reads are reported for the reference. Everything is put back.
import { world } from './state/world.js'
import type { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'

export interface InvItem {
    pid: number
    amount: number
    rounds?: number // ammo: the top box's rounds; weapon: rounds loaded
    ammoPid?: number // weapon: the loaded ammo
    contents?: InvItem[] // container
}

export interface InvCase {
    carrier: number | null // critter pid, null = the dude
    str: number // the dude's raw STR
    smallFrame: boolean
    carryBonus: number // the dude's Carry bonus (Strong Back: 50 a rank)
    items: InvItem[]
    left: InvItem | null // wielded / worn outside the inventory list
    right: InvItem | null
    armor: InvItem | null
    add: InvItem
    addCount: number
    toBag: number // >= 0: the offered item goes into items[toBag] (a container), -1 the carrier
}

export interface InvResult {
    case: number
    error?: string
    weights?: number[] // stackWeight per inventory entry
    slotWeights?: (number | null)[] // left, right, armor
    addWeight?: number // the offered item's getWeight
    inventoryWeight?: number
    carry?: number
    strength?: number // getStat('STR')
    strengthBase?: number // stats.getBase('STR')
    ap?: number
    apEmpty?: number // the AP with the inventory and the slots taken away
    canCarry?: boolean
}

function make(it: InvItem): Obj {
    const o = createObjectWithPID(it.pid) as Obj & { ammoQuantity?: number; ammoTypePid?: number }
    o.amount = it.amount
    if (it.rounds !== undefined) {
        o.ammoQuantity = it.rounds
    }
    if (it.ammoPid !== undefined) {
        o.ammoTypePid = it.ammoPid
    }
    if (it.contents) {
        o.inventory = it.contents.map(make)
    }
    return o
}

type Slots = { leftHand?: Obj; rightHand?: Obj; armor?: Obj }

export function invTry(cases: InvCase[]): InvResult[] {
    const p = world.player!
    const ps = p as unknown as Slots
    const keep = {
        base: { ...p.stats.baseStats },
        bonus: { ...p.stats.bonusStats },
        traits: (p.traits ?? []).slice(),
        inventory: p.inventory,
        left: ps.leftHand,
        right: ps.rightHand,
        armor: ps.armor,
    }
    const out: InvResult[] = []
    try {
        cases.forEach((c, i) => {
            try {
                let carrier: Critter
                if (c.carrier === null) {
                    p.stats.baseStats = { ...keep.base }
                    p.stats.bonusStats = { ...keep.bonus, Carry: c.carryBonus }
                    p.traits = []
                    p.stats.setBase('STR', c.str)
                    p.setTraits(c.smallFrame ? ['Small Frame'] : [])
                    carrier = p
                } else {
                    carrier = createObjectWithPID(c.carrier) as Critter
                }
                const slots = carrier as unknown as Slots
                const items = c.items.map(make)
                carrier.inventory = items
                slots.leftHand = c.left ? make(c.left) : undefined
                slots.rightHand = c.right ? make(c.right) : undefined
                slots.armor = c.armor ? make(c.armor) : undefined
                const add = make(c.add)
                const into: Obj = c.toBag >= 0 ? items[c.toBag] : carrier
                const result: InvResult = {
                    case: i,
                    weights: items.map((o) => o.stackWeight()),
                    slotWeights: [slots.leftHand, slots.rightHand, slots.armor].map((o) => (o ? o.getWeight() : null)),
                    addWeight: add.getWeight(),
                    inventoryWeight: carrier.getInventoryWeight(),
                    carry: carrier.getStat('Carry'),
                    strength: carrier.getStat('STR'),
                    strengthBase: carrier.stats.getBase('STR'),
                    ap: carrier.getStat('AP'),
                    canCarry: into.canCarry(add, c.addCount),
                }
                const held = [carrier.inventory, slots.leftHand, slots.rightHand, slots.armor] as const
                carrier.inventory = []
                slots.leftHand = slots.rightHand = slots.armor = undefined
                result.apEmpty = carrier.getStat('AP')
                carrier.inventory = held[0]
                slots.leftHand = held[1]
                slots.rightHand = held[2]
                slots.armor = held[3]
                out.push(result)
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        p.stats.baseStats = keep.base
        p.stats.bonusStats = keep.bonus
        p.traits = keep.traits
        p.inventory = keep.inventory
        ps.leftHand = keep.left
        ps.rightHand = keep.right
        ps.armor = keep.armor
    }
    return out
}
