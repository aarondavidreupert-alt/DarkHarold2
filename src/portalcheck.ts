// The stairs / ladder / transition checker's in-page half (tools/portalcheck.mjs).
//   portalTry: what using stairs or a ladder makes (mapTransition.ts portalUse) and what the
//     transition then does from a given map and elevation (transitionPlan), per case;
//   portalWalk: the real thing for a few cases — the map entered, the dude next to the stairs or
//     ladder, its use run, and where he stands afterwards (map, tile, elevation, rotation).
import { world } from './state/world.js'
import { portalUse, transitionPlan, PortalUse, TransitionPlan } from './mapTransition.js'
import { enterMap, quiet, waitUntil } from './autocheck.js'
import { toTileNum } from './tile.js'
import globalState from './globalState.js'
import { Config } from './config.js'
import { hexNeighbors } from './geometry.js'

export interface PortalCase {
    stairs: boolean
    destination: number
    destinationMap: number
    currentMap: number
    currentElevation: number
}

export interface PortalResult {
    use: PortalUse
    plan: TransitionPlan | null
}

export function portalTry(cases: PortalCase[]): PortalResult[] {
    return cases.map((c) => {
        const use = portalUse(c.stairs, c.destination, c.destinationMap)
        return { use, plan: use.kind === 'transition' ? transitionPlan(use, c.currentMap, c.currentElevation) : null }
    })
}

export interface WalkCase {
    map: string
    elevation: number
    tile: number // the stairs' or ladder's tile
    pid: number
}

export interface WalkResult {
    status: 'ok' | 'skipped' | 'error'
    reason?: string
    map?: number
    tile?: number
    elevation?: number
    rotation?: number
}

export async function portalWalk(c: WalkCase): Promise<WalkResult> {
    try {
        if (!(await enterMap(c.map))) {
            return { status: 'error', reason: 'map did not load' }
        }
        const why = quiet()
        if (why) {
            return { status: 'skipped', reason: why }
        }
        const gMap = world.gMap!
        if (gMap.currentElevation !== c.elevation) {
            gMap.changeElevation(c.elevation, true)
        }
        const obj = (gMap.objects?.[c.elevation] ?? []).find((o) => o.pid === c.pid && toTileNum(o.position) === c.tile)
        if (!obj) {
            return { status: 'error', reason: 'no such object' }
        }
        const p = world.player!
        // next to it, as the walk to it would leave him (an action's use is adjacent); CE's arrival
        // standing ([dh2] ladder_down=ce: no backwards climb, which turns him)
        Config.ui.ladderDown = 'ce'
        const free = hexNeighbors(obj.position).find(
            (h) => gMap.blockingObjectAt(toTileNum(h), c.elevation, 0, p) === null,
        )
        p.position = free ?? hexNeighbors(obj.position)[0]
        const before = { map: gMap.mapID, tile: toTileNum(p.position), elevation: gMap.currentElevation }
        obj.use(p)
        // a ladder climbs first; a transition loads the map
        await waitUntil(
            () =>
                !globalState.isLoading &&
                (world.gMap!.mapID !== before.map ||
                    world.gMap!.currentElevation !== before.elevation ||
                    toTileNum(world.player!.position) !== before.tile),
            20000,
        )
        await waitUntil(() => !globalState.isLoading, 20000)
        await new Promise((r) => setTimeout(r, 500))
        return {
            status: 'ok',
            map: world.gMap!.mapID,
            tile: toTileNum(world.player!.position),
            elevation: world.gMap!.currentElevation,
            rotation: world.player!.orientation,
        }
    } catch (e) {
        return { status: 'error', reason: String((e as Error)?.stack ?? e) }
    }
}
