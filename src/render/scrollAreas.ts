// [dh2] scroll_bounds=ce: the scroll-blocker groups and the areas they split the hex
// grid into, and the choice of the area whose bbox gives the black border
// (camera.ts scrollRingBounds). Pure: no game state, so test/scrollAreas.test.mjs
// can load it in Node.
//
// CE ref: tile.cc tileSetCenter — a new centre tile holding a scroll blocker
// (object.cc _obj_scroll_blocking_at, misc pid 0x500000C) is refused, so the view
// centre stays in the blocker-free area it is in. CE has no border value; the border
// is where the original 640×380 view's edge is when its centre stands on the area's
// last free hex (wiki/scroll_clamping.md).

import { hexNeighbors } from '../geometry/hexGrid.js'
import { hexToScreen } from '../geometry/hexScreen.js'

export interface Box {
    minX: number
    maxX: number
    minY: number
    maxY: number
}

export interface Area extends Box {
    open: boolean // touches the grid's edge: no closed ring around it
}

const W = 200
const N = W * W

function grow(b: Box, x: number, y: number): void {
    b.minX = Math.min(b.minX, x)
    b.maxX = Math.max(b.maxX, x)
    b.minY = Math.min(b.minY, y)
    b.maxY = Math.max(b.maxY, y)
}

function emptyBox(): Box {
    return { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity }
}

// Blocker groups: blockers within 2 hexes of each other, each with the bbox of its
// hex centres (world px). `hexes` holds x + y * 200.
export function blockerGroups(hexes: Set<number>): Box[] {
    const groups: Box[] = []
    const seen = new Set<number>()
    for (const start of hexes) {
        if (seen.has(start)) {
            continue
        }
        seen.add(start)
        const g = emptyBox()
        const stack = [start]
        while (stack.length) {
            const k = stack.pop()!
            const hx = k % W,
                hy = (k / W) | 0
            const p = hexToScreen(hx, hy)
            grow(g, p.x, p.y)
            for (let dy = -2; dy <= 2; dy++) {
                for (let dx = -2; dx <= 2; dx++) {
                    const nx = hx + dx,
                        ny = hy + dy
                    if (nx < 0 || nx >= W || ny < 0 || ny >= W) {
                        continue
                    }
                    const n = nx + ny * W
                    if (hexes.has(n) && !seen.has(n)) {
                        seen.add(n)
                        stack.push(n)
                    }
                }
            }
        }
        groups.push(g)
    }
    return groups
}

// The areas the view centre can reach: the free hexes split by the blockers (hex
// neighbours), each with the bbox of its hex centres. hexArea: area index per hex,
// -1 = blocker (or no blockers on the elevation: no areas at all).
export function blockerAreas(hexes: Set<number>): { hexArea: Int32Array; areas: Area[] } {
    const hexArea = new Int32Array(N).fill(-1)
    const areas: Area[] = []
    if (hexes.size === 0) {
        return { hexArea, areas }
    }
    for (let start = 0; start < N; start++) {
        if (hexArea[start] !== -1 || hexes.has(start)) {
            continue
        }
        const id = areas.length
        const a: Area = { ...emptyBox(), open: false }
        hexArea[start] = id
        const stack = [start]
        while (stack.length) {
            const k = stack.pop()!
            const hx = k % W,
                hy = (k / W) | 0
            if (hx === 0 || hx === W - 1 || hy === 0 || hy === W - 1) {
                a.open = true
            }
            const p = hexToScreen(hx, hy)
            grow(a, p.x, p.y)
            for (const n of hexNeighbors({ x: hx, y: hy })) {
                if (n.x < 0 || n.x >= W || n.y < 0 || n.y >= W) {
                    continue
                }
                const nk = n.x + n.y * W
                if (hexArea[nk] === -1 && !hexes.has(nk)) {
                    hexArea[nk] = id
                    stack.push(nk)
                }
            }
        }
        areas.push(a)
    }
    return { hexArea, areas }
}

// The closed area at or next to hex (x, y) (a blocker hex: its neighbours, up to 3 hexes out).
export function closedAreaNear(hexArea: Int32Array, areas: Area[], x: number, y: number): Area | null {
    let ring = [{ x, y }]
    const seen = new Set<number>([x + y * W])
    for (let r = 0; r <= 3; r++) {
        for (const h of ring) {
            const id = hexArea[h.x + h.y * W]
            if (id >= 0 && !areas[id].open) {
                return areas[id]
            }
        }
        const next: { x: number; y: number }[] = []
        for (const h of ring) {
            for (const n of hexNeighbors(h)) {
                const k = n.x + n.y * W
                if (n.x < 0 || n.x >= W || n.y < 0 || n.y >= W || seen.has(k)) {
                    continue
                }
                seen.add(k)
                next.push(n)
            }
        }
        ring = next
    }
    return null
}

function unionBox(boxes: Box[]): Box {
    return {
        minX: Math.min(...boxes.map((g) => g.minX)),
        maxX: Math.max(...boxes.map((g) => g.maxX)),
        minY: Math.min(...boxes.map((g) => g.minY)),
        maxY: Math.max(...boxes.map((g) => g.maxY)),
    }
}

// Where the view centre can go (the hex-centre bbox the black border sits 320×190 px
// outside of), for a player at hex `player` (null: unknown):
// 1. the closed area at or next to the player — the ring's inside;
// 2. else (the player outside every ring, or no ring at all) the blocker groups whose
//    bbox holds the player (all of them when none does), and inside their bbox the
//    largest closed area — the ring's inside, which CE's centre cannot leave;
// 3. else, when the elevation has no closed area at all — a ring whose sides are
//    separate groups with gaps at the corners (San Francisco Chinatown, Broken Hills
//    elevation 1) — the bbox of all the groups: CE's centre cannot cross any side,
//    and the side groups whose bbox holds the player were only part of the ring
//    (Chinatown's south V hid its whole north half, known_bugs CA270);
// 4. else the bbox of the groups from step 2.
// `area` is the closed area chosen (null for steps 3 and 4). null without blockers.
export function chooseRing(
    groups: Box[],
    hexArea: Int32Array,
    areas: Area[],
    player: { x: number; y: number } | null,
): { box: Box; area: Area | null } | null {
    if (groups.length === 0) {
        return null
    }
    if (player && hexArea.length === N) {
        const a = closedAreaNear(hexArea, areas, player.x, player.y)
        if (a) {
            return { box: { minX: a.minX, maxX: a.maxX, minY: a.minY, maxY: a.maxY }, area: a }
        }
    }
    let around = groups
    if (player) {
        const s = hexToScreen(player.x, player.y)
        const holding = groups.filter((g) => s.x >= g.minX && s.x <= g.maxX && s.y >= g.minY && s.y <= g.maxY)
        if (holding.length) {
            around = holding
        }
    }
    const box = unionBox(around)
    // The blockers' own bbox is a hex wider than the area inside them and showed the exit
    // grids past the black border after a load on an encounter map.
    let best: Area | null = null
    for (const a of areas) {
        if (a.open || a.minX < box.minX || a.maxX > box.maxX || a.minY < box.minY || a.maxY > box.maxY) {
            continue
        }
        if (!best || (a.maxX - a.minX) * (a.maxY - a.minY) > (best.maxX - best.minX) * (best.maxY - best.minY)) {
            best = a
        }
    }
    if (best) {
        return { box: { minX: best.minX, maxX: best.maxX, minY: best.minY, maxY: best.maxY }, area: best }
    }
    if (!areas.some((a) => !a.open)) {
        return { box: unionBox(groups), area: null }
    }
    return { box, area: null }
}
