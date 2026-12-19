// render/scrollAreas.ts: which area's bbox gives the black border ([dh2] scroll_bounds=ce).
// CE ref: tile.cc tileSetCenter refuses a centre tile that holds a scroll blocker
// (object.cc _obj_scroll_blocking_at, misc pid 0x500000C), so the view centre cannot cross a
// blocker line (2 hexes thick: no hex step jumps it, tile.cc tileInit _dir_tile). The world
// positions come from hexToScreen, which test/hexGrid.test.mjs pins to tile.cc tileToScreenXY.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blockerAreas, blockerGroups, chooseRing } from '../js/render/scrollAreas.js'
import { hexToScreen } from '../js/geometry/hexScreen.js'

const W = 200

// A ring drawn as screen-axis lines, as the mappers drew San Francisco Chinatown's (sfchina,
// elevation 0): hex centres within 40 px (west / east) or 18 px (north / south) of the
// rectangle x 2144..5712, y 1007..2507 — at least two hexes thick. `gap` shortens the west and
// north sides and the open ends of the others; the south and east sides always meet in a V.
// gap 0 closes the ring; gap 400 leaves Chinatown's corners open: three groups, no closed area.
const X0 = 2144,
    X1 = 5712,
    Y0 = 1007,
    Y1 = 2507

function ring(gap) {
    const hexes = new Set()
    for (let k = 0; k < W * W; k++) {
        const p = hexToScreen(k % W, Math.trunc(k / W))
        const west = Math.abs(p.x - X0) <= 40 && p.y >= Y0 + gap && p.y <= Y1 - gap
        const east = Math.abs(p.x - X1) <= 40 && p.y >= Y0 + gap && p.y <= Y1 + 12
        const north = Math.abs(p.y - Y0) <= 18 && p.x >= X0 + gap && p.x <= X1 - gap
        const south = Math.abs(p.y - Y1) <= 18 && p.x >= X0 + gap && p.x <= X1 + 40
        if (west || east || north || south) {
            hexes.add(k)
        }
    }
    return hexes
}

// the free hexes whose centre lies inside the ring's sides
function inside(hexes) {
    const free = new Set()
    for (let k = 0; k < W * W; k++) {
        const p = hexToScreen(k % W, Math.trunc(k / W))
        if (!hexes.has(k) && p.x > X0 && p.x < X1 && p.y > Y0 && p.y < Y1) {
            free.add(k)
        }
    }
    return free
}

function bbox(hexes) {
    const b = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity }
    for (const k of hexes) {
        const p = hexToScreen(k % W, Math.trunc(k / W))
        b.minX = Math.min(b.minX, p.x)
        b.maxX = Math.max(b.maxX, p.x)
        b.minY = Math.min(b.minY, p.y)
        b.maxY = Math.max(b.maxY, p.y)
    }
    return b
}

function choose(hexes, player) {
    const { hexArea, areas } = blockerAreas(hexes)
    return { r: chooseRing(blockerGroups(hexes), hexArea, areas, player), areas }
}

test('closed ring: the border is the bbox of the free hexes inside it', () => {
    const hexes = ring(0)
    const { r, areas } = choose(hexes, { x: 61, y: 138 })
    assert.equal(areas.filter((a) => !a.open).length, 1)
    assert.deepEqual(r.box, bbox(inside(hexes)))
    assert.equal(r.area.open, false)
})

test('ring with gaps at the corners (Chinatown): the border is the bbox of all its sides', () => {
    const hexes = ring(400)
    const groups = blockerGroups(hexes)
    assert.equal(groups.length, 3) // west, north, and the south-east V
    // sfchina's saved player hex (61,138), near the V: only the V's bbox holds it, and before
    // CA270 the border was the V alone — Chinatown's north half lay behind the black border
    const s = hexToScreen(61, 138)
    assert.equal(groups.filter((g) => s.x >= g.minX && s.x <= g.maxX && s.y >= g.minY && s.y <= g.maxY).length, 1)
    for (const player of [
        { x: 61, y: 138 },
        { x: 100, y: 100 },
    ]) {
        const { r, areas } = choose(hexes, player)
        assert.equal(areas.filter((a) => !a.open).length, 0)
        assert.deepEqual(r.box, bbox(hexes))
        assert.equal(r.area, null)
    }
})

test('player outside a closed ring: the ring inside, not the stray group around the player', () => {
    // newrst: its ring and a second blocker group outside it
    const hexes = ring(0)
    const ringInside = bbox(inside(hexes))
    const stray = new Set()
    for (let k = 0; k < W * W; k++) {
        const p = hexToScreen(k % W, Math.trunc(k / W))
        if (Math.abs(p.y - 2800) <= 18 && p.x >= 4500 && p.x <= 5600) {
            hexes.add(k)
            stray.add(k)
        }
    }
    const sb = bbox(stray)
    assert.ok(sb.minY > ringInside.maxY) // the stray group lies south of the ring
    const { r } = choose(hexes, { x: 100, y: 170 }) // (5136, 2651): between the ring and the stray line
    assert.deepEqual(r.box, ringInside)
})

test('no blockers: no ring', () => {
    const { hexArea, areas } = blockerAreas(new Set())
    assert.equal(areas.length, 0)
    assert.equal(chooseRing([], hexArea, areas, { x: 100, y: 100 }), null)
})
