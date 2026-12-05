// Autocheck snapshots: the game state a save must carry, as plain data, and the difference between
// two of them. DH2 test tooling (npm run autocheck, src/autocheck.ts), no CE counterpart; what a
// save carries follows CE loadsave.cc (_obj_load_dude: the dude's tile, rotation and elevation;
// game.cc gameGlobalVars; map.cc the map's objects and map vars).
// Kept free of game imports so `npm test` can load it in Node.

/** An item as the snapshot reads it (Obj has these fields). */
export interface ItemLike {
    pid: number
    amount?: number
    inventory?: ItemLike[]
}

export interface ObjState {
    pid: number
    pos: [number, number]
    elevation: number
    /** critters only */
    dead?: boolean
}

export interface GameSnapshot {
    map: string
    elevation: number
    player: {
        pos: [number, number]
        orientation: number
        hp: number
        /** pid → amount over the inventory, the hands and the armor (bags included) */
        items: Record<string, number>
    }
    gvars: Record<string, number>
    /** script name → MVAR index → value */
    mvars: Record<string, Record<string, number>>
    /** uid → state, every object on every elevation (not the player) */
    objects: Record<string, ObjState>
}

export type Severity = 'fail' | 'warn'

export interface Mismatch {
    what: string
    before: unknown
    after: unknown
    severity: Severity
}

/** Add up item amounts by pid, into bags and other containers (CE item.cc itemGetTotalCaps walks
 *  them the same way for caps). */
export function countItems(items: Iterable<ItemLike | null | undefined>, into: Record<string, number> = {}) {
    for (const it of items) {
        if (!it || typeof it.pid !== 'number') {
            continue
        }
        into[it.pid] = (into[it.pid] ?? 0) + (it.amount ?? 1)
        if (it.inventory?.length) {
            countItems(it.inventory, into)
        }
    }
    return into
}

/** The keys whose values differ between two flat records (a missing key counts as 0, as an unset
 *  GVAR reads 0 in CE game.cc gameGetGlobalVar). */
export function diffRecords(a: Record<string, number>, b: Record<string, number>): string[] {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)])
    return [...keys]
        .filter((k) => (a[k] ?? 0) !== (b[k] ?? 0))
        .sort((x, y) => Number(x) - Number(y) || (x < y ? -1 : 1))
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * What changed between the state before a save and after loading it. The dude, the inventory, the
 * object list and alive / dead are a fail: CE restores them exactly. GVARs, MVARs and object
 * positions are a warning: CE runs map_enter_p_proc on a load (_SlotMap2Game), and a map script
 * may set a var or place critters there — check those by hand.
 */
export function diffSnapshots(a: GameSnapshot, b: GameSnapshot): Mismatch[] {
    const out: Mismatch[] = []
    const add = (what: string, before: unknown, after: unknown, severity: Severity = 'fail') =>
        out.push({ what, before, after, severity })
    if (a.map !== b.map) {
        add('map', a.map, b.map)
    }
    if (a.elevation !== b.elevation) {
        add('elevation', a.elevation, b.elevation)
    }
    if (!same(a.player.pos, b.player.pos)) {
        add('player tile', a.player.pos, b.player.pos)
    }
    if (a.player.orientation !== b.player.orientation) {
        add('player rotation', a.player.orientation, b.player.orientation)
    }
    if (a.player.hp !== b.player.hp) {
        add('player HP', a.player.hp, b.player.hp)
    }
    for (const pid of diffRecords(a.player.items, b.player.items)) {
        add(`player item pid ${pid}`, a.player.items[pid] ?? 0, b.player.items[pid] ?? 0)
    }
    for (const g of diffRecords(a.gvars, b.gvars)) {
        add(`GVAR ${g}`, a.gvars[g] ?? 0, b.gvars[g] ?? 0, 'warn')
    }
    const scripts = new Set([...Object.keys(a.mvars), ...Object.keys(b.mvars)])
    for (const s of [...scripts].sort()) {
        const va = a.mvars[s] ?? {},
            vb = b.mvars[s] ?? {}
        for (const i of diffRecords(va, vb)) {
            add(`MVAR ${s}[${i}]`, va[i] ?? 0, vb[i] ?? 0, 'warn')
        }
    }
    const uids = new Set([...Object.keys(a.objects), ...Object.keys(b.objects)])
    for (const uid of [...uids].sort((x, y) => Number(x) - Number(y))) {
        const oa = a.objects[uid],
            ob = b.objects[uid]
        if (!oa || !ob) {
            add(`object ${uid} ${oa ? 'missing after load' : 'new after load'}`, oa ?? null, ob ?? null)
            continue
        }
        if (oa.pid !== ob.pid) {
            add(`object ${uid} pid`, oa.pid, ob.pid)
        }
        if (!!oa.dead !== !!ob.dead) {
            add(`object ${uid} (pid ${oa.pid}) dead`, !!oa.dead, !!ob.dead)
        }
        if (!same(oa.pos, ob.pos) || oa.elevation !== ob.elevation) {
            add(`object ${uid} (pid ${oa.pid}) position`, [...oa.pos, oa.elevation], [...ob.pos, ob.elevation], 'warn')
        }
    }
    return out
}
