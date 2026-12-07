// The item checker's in-page half (tools/itemcheck.mjs): uses an item the way the inventory
// does and reports what changed — drugs (objUseItemOn on the dude, CE proto_instance.cc
// _protinst_default_use_item → item.cc _item_d_take_drug), books and flares (Obj.use, CE
// _protinst_use_item → _obj_use_book / _obj_use_flare) and power cells on the car (CE
// _obj_use_power_on_car). The random generator is seeded per case; the CE reference is in
// tools/itemcheck.mjs.
import { world } from './state/world.js'
import { Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { objUseItemOn } from './useItemOn.js'
import * as Scripting from './scripting.js'
import { getGlobalVars, setGlobalVar } from './globalVars.js'
import { randomBetween, randomSeedExact } from './random.js'
import * as Worldmap from './worldmap/Worldmap.js'
import { STAT_NAME_BY_ID } from './statIds.js'

export interface ItemCase {
    kind: 'drug' | 'book' | 'flare' | 'cell'
    pid: number
    seed: number
    doses?: number // drugs: taken this many times in a row
    traits?: string[]
    perks?: string[]
    hp?: number
    poison?: number
    rads?: number
    skill?: string // books: the skill and its points
    points?: number
    tagged?: boolean
    int?: number
    lit?: boolean // flares: used a second time
    charge?: number // cells: the rounds left
    fuel?: number // cells: the car's fuel before
}

export interface ItemResult {
    case: number
    error?: string
    hp?: number
    poison?: number
    rads?: number
    stats?: Record<string, number> // the drug's stats (id → value) before / after
    statsBefore?: Record<string, number>
    events?: { ticks: number; tag: string }[] // queued for the dude or the item
    gvars?: Record<number, number> // GVARs that changed
    skillBefore?: number
    points?: number // the skill's points afterwards
    ticks?: number // game time passed
    pid?: number // the item's pid afterwards
    light?: [number, number]
    consumed?: boolean
    rc?: number | boolean
    fuel?: number
    maxHp?: number
}

function eventTag(u: unknown): string {
    return typeof u === 'string'
        ? u
        : (u as { type?: string } | null)?.type
          ? String((u as { type: string }).type)
          : '?'
}

export function itemTry(cases: ItemCase[]): ItemResult[] {
    const p = world.player!
    const keep = {
        base: { ...p.stats.baseStats },
        bonus: { ...p.stats.bonusStats },
        skills: { ...p.skills.baseSkills },
        tagged: p.skills.tagged.slice(),
        traits: (p.traits ?? []).slice(),
        perks: p.perks.slice(),
        poison: p.poisonLevel,
        rads: p.radiationLevel,
        inventory: p.inventory.slice(),
        time: world.gameTickTime,
        events: Scripting.timeEventList.slice(),
        gvars: { ...(getGlobalVars() as Record<number, number>) },
        fuel: Worldmap.getCarFuel(),
    }
    const out: ItemResult[] = []
    const reset = () => {
        p.stats.baseStats = { ...keep.base }
        p.stats.bonusStats = { ...keep.bonus }
        p.skills.baseSkills = { ...keep.skills }
        p.skills.tagged = keep.tagged.slice()
        p.traits = keep.traits.slice()
        p.perks = keep.perks.slice()
        p.poisonLevel = keep.poison
        p.radiationLevel = keep.rads
        p.inventory = keep.inventory.slice()
        world.gameTickTime = keep.time
        Scripting.timeEventList.length = 0
        Scripting.timeEventList.push(...keep.events)
        const now = getGlobalVars() as Record<number, number>
        for (const [g, v] of Object.entries(keep.gvars)) {
            if (now[Number(g)] !== v) {
                setGlobalVar(Number(g), v)
            }
        }
        Worldmap.setCarFuel(keep.fuel)
    }
    try {
        cases.forEach((c, i) => {
            try {
                reset()
                p.inventory = [] // no overload: STR drugs would change the AP through the carry weight
                // only this case's events: the dude's drug / withdrawal events and the item's
                for (let k = Scripting.timeEventList.length - 1; k >= 0; k--) {
                    if (Scripting.timeEventList[k].obj === p) {
                        Scripting.timeEventList.splice(k, 1)
                    }
                }
                const before = new Set(Scripting.timeEventList)
                const gvarsBefore = { ...(getGlobalVars() as Record<number, number>) }
                p.traits = (c.traits ?? []).slice()
                p.perks = (c.perks ?? []).slice()
                const item = createObjectWithPID(c.pid)
                const r: ItemResult = { case: i }
                if (c.kind === 'drug') {
                    p.stats.setBase('HP', c.hp ?? p.getStat('Max HP'))
                    p.poisonLevel = c.poison ?? 0
                    p.radiationLevel = c.rads ?? 0
                    const ex = item.pro!.extra
                    // the drug's stats and the ones the reference needs (Max HP, the resistances)
                    const ids = [...new Set([ex.stat0, ex.stat1, ex.stat2, 7, 31, 32])].filter(
                        (s: number) => s >= 0 && s < 33,
                    )
                    const read = () => Object.fromEntries(ids.map((s: number) => [s, p.getStat(STAT_NAME_BY_ID[s]!)]))
                    r.statsBefore = read()
                    randomSeedExact(c.seed)
                    randomBetween(0, 100) // the first draw after a seed is always 0..9: discarded (tools/combatcheck.mjs seeded)
                    const rcs: number[] = []
                    for (let d = 0; d < (c.doses ?? 1); d++) {
                        const dose = createObjectWithPID(c.pid)
                        p.inventory.push(dose)
                        rcs.push(objUseItemOn(p, p, dose))
                    }
                    r.rc = rcs.join(',') as unknown as number
                    r.hp = p.getStat('HP')
                    r.maxHp = p.getStat('Max HP')
                    r.poison = p.poisonLevel
                    r.rads = p.radiationLevel
                    r.stats = read()
                } else if (c.kind === 'book') {
                    const skill = c.skill!
                    p.skills.baseSkills[skill] = c.points!
                    p.skills.tagged = c.tagged ? [skill] : []
                    p.stats.setBase('INT', c.int!)
                    p.inventory.push(item)
                    r.skillBefore = p.getSkill(skill)
                    const t0 = world.gameTickTime
                    r.rc = item.use(p, false, true)
                    r.ticks = world.gameTickTime - t0
                    r.points = p.skills.baseSkills[skill]
                    r.consumed = !p.inventory.includes(item)
                } else if (c.kind === 'flare') {
                    p.inventory.push(item)
                    item.use(p, false, true)
                    if (c.lit) {
                        item.use(p, false, true)
                    }
                    r.pid = item.pid
                    r.light = [item.lightRadius ?? 0, item.lightIntensity ?? 0]
                } else {
                    const w = item as Obj & { ammoQuantity?: number }
                    w.ammoQuantity = c.charge
                    p.inventory.push(item)
                    Worldmap.setCarFuel(c.fuel!)
                    const car = createObjectWithPID(0x20003f1)
                    r.rc = objUseItemOn(p, car, item)
                    r.consumed = !p.inventory.includes(item) // _obj_use_item_on: rc 1 destroys it
                    r.fuel = Worldmap.getCarFuel()
                }
                r.events = Scripting.timeEventList
                    .filter((e) => !before.has(e))
                    .map((e) => ({ ticks: e.ticks, tag: eventTag(e.userdata) }))
                const after = getGlobalVars() as Record<number, number>
                r.gvars = {}
                for (const [g, v] of Object.entries(after)) {
                    if (gvarsBefore[Number(g)] !== v) {
                        r.gvars[Number(g)] = v
                    }
                }
                out.push(r)
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        reset()
    }
    return out
}
