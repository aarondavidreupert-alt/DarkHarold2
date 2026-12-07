// The inventory operation checker's in-page half (tools/invopcheck.mjs). Per case a fresh proto critter
// gets a seeded run of script operations — add_mult_objs_to_inven with a new object (an ammo stack
// with a part top box, a weapon with some rounds loaded, a misc item with charges, a drug, money
// with charges as a pile on the ground has), rm_mult_objs_from_inven of one of its stacks — as CE
// interpreter_extra.cc opAddMultipleObjectsToInventory / opRemoveMultipleObjectsFromInventory run
// item.cc itemAdd / itemRemove (_item_identical). Reported after every operation: the inventory as
// [pid, quantity, rounds (an ammo stack's top box, a weapon's load), charges], and what each
// rm_mult_objs_from_inven returned.
import type { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { Script } from './scripting.js'
import { ammoGetQuantity, ammoSetQuantity } from './weaponAmmo.js'

export interface InvOp {
    op: 'add' | 'remove'
    pid: number // add: the new object's pid
    qty: number
    rounds: number // add: an ammo object's top box / a weapon's load (-1: as created)
    charges: number // add: misc charges (-1: as created)
    index: number // remove: the stack
}

export interface InvCase {
    owner: number // critter pid
    ops: InvOp[]
}

export type InvEntry = [number, number, number, number]

export interface InvResult {
    case: number
    error?: string
    lists?: InvEntry[][]
    returns?: number[]
}

function entry(o: Obj): InvEntry {
    const rounds = o.subtype === 'ammo' || o.subtype === 'weapon' ? ammoGetQuantity(o) : 0
    return [o.pid, o.amount, rounds, o.miscCharges ?? 0]
}

export function invOpTry(cases: InvCase[]): InvResult[] {
    const script = Object.create(Script.prototype) as Script
    const out: InvResult[] = []
    cases.forEach((c, i) => {
        try {
            const owner = createObjectWithPID(c.owner) as Critter
            owner.inventory = []
            const lists: InvEntry[][] = []
            const returns: number[] = []
            for (const op of c.ops) {
                if (op.op === 'add') {
                    const item = createObjectWithPID(op.pid)
                    if (op.rounds >= 0) {
                        ammoSetQuantity(item, op.rounds)
                    }
                    if (op.charges >= 0) {
                        item.miscCharges = op.charges
                    }
                    script.add_mult_objs_to_inven(owner, item, op.qty)
                } else {
                    const stack = owner.inventory[op.index]
                    returns.push(stack ? script.rm_mult_objs_from_inven(owner, stack, op.qty) : -1)
                }
                lists.push(owner.inventory.map(entry))
            }
            out.push({ case: i, lists, returns })
        } catch (e) {
            out.push({ case: i, error: String((e as Error)?.stack ?? e) })
        }
    })
    return out
}
