import { world } from '../state/world.js'
import { view } from '../state/view.js'
import { services } from '../state/services.js'
import * as GameTime from '../gametime.js'
import { Obj } from '../object.js'
import { getZoom, SCREEN_HEIGHT, SCREEN_WIDTH, TileMap } from '../renderer.js'
import { tileToScreen, TILE_HEIGHT, TILE_WIDTH } from '../tile.js'
import { Config } from '../config.js'
import { Font } from '../formats/fon.js'
import { dbg } from '../logger.js'
import { WebGLRenderer } from './webglContext.js'
import { hexDistance } from '../geometry.js'
import { hexIsInFrontOf, hexIsToRightOf } from '../geometry/hexScreen.js'
import { getActiveScrollBarBounds } from './camera.js'
import { cycleTime } from '../colorCycle.js'
import type { FrameCell } from '../renderer.js'

declare module './webglContext.js' {
    interface WebGLRenderer {
        renderText(txt: string, x: number, y: number, align?: CanvasTextAlign, color?: string): void
        renderCanvas(canvas: HTMLCanvasElement, x: number, y: number): void
        renderScrollBorderOverlay(): void
        renderImage(imgPath: string, x: number, y: number, width: number, height: number): void
        renderFont(font: Font, x: number, y: number): void
        drawTileMap(tilemap: TileMap, offsetY: number): void
        renderRoof(roof: TileMap, hideSet?: Set<string> | null): void
        renderFloor(floor: TileMap): void
        renderObject(obj: Obj): void
        renderObjectOutlined(obj: Obj): void
        renderOutlinePass(objs: Obj[]): void
        renderFrame(
            imgPath: string,
            x: number,
            y: number,
            width: number,
            height: number,
            cell: FrameCell,
            lit?: boolean,
        ): void
        setRoofLighting(): void
    }
}

WebGLRenderer.prototype.renderText = function (
    txt: string,
    x: number,
    y: number,
    align: CanvasTextAlign = 'left',
    color?: string,
): void {
    const ctx = this.textCtx
    ctx.font = '16px "VT323", monospace'
    // Map common float-message palette names to CSS colors per CE:
    // white = normal damage, red = critter death, yellow = warnings.
    const colorMap: { [k: string]: string } = {
        white: '#FFFFFF',
        red: '#FF4444',
        yellow: '#FFFF44',
        green: '#00ff00',
    }
    ctx.fillStyle = color ? (colorMap[color] ?? color) : '#00ff00'
    ctx.textAlign = align
    ctx.strokeStyle = 'black'
    ctx.lineWidth = 2
    ctx.strokeText(txt, x, y)
    ctx.fillText(txt, x, y)
}

WebGLRenderer.prototype.renderCanvas = function (canvas: HTMLCanvasElement, x: number, y: number): void {
    this.textCtx.imageSmoothingEnabled = false
    this.textCtx.drawImage(canvas, x, y)
}

// Screen-parallel black border bars. These are axis-aligned rectangles filled
// on the 2D overlay canvas along whichever of the four screen edges falls
// outside the active scroll bounds — distinct from the diamond-shaped black
// "tile" area (which is just the WebGL clearColor showing where no floor tile
// is drawn). Source of the bounds is getActiveScrollBarBounds() in camera.ts.
WebGLRenderer.prototype.renderScrollBorderOverlay = function (): void {
    const b = getActiveScrollBarBounds()
    if (!b) {
        return
    }
    const cam = view.cameraPosition
    const z = getZoom()
    const ctx = this.textCtx

    // Project the world-space bar bounds to screen pixels.
    const leftEdge = (b.minX - cam.x) * z
    const rightEdge = (b.maxX - cam.x) * z
    const topEdge = (b.minY - cam.y) * z
    const botEdge = (b.maxY - cam.y) * z

    // Calibration mode: `window.borderDebug = true` renders the bars as
    // semi-transparent grey so the map shows through and you can see exactly
    // where the border sits while tuning window.scrollLimits. Default = solid black.
    ctx.fillStyle = window.borderDebug ? 'rgba(128,128,128,0.5)' : '#000000'

    // Clamp the inner cross-bars to the screen so top/bottom bars never draw
    // with negative width when a side bar already covers the whole edge.
    const innerL = Math.max(0, leftEdge)
    const innerR = Math.min(SCREEN_WIDTH, rightEdge)

    if (leftEdge > 0) {
        ctx.fillRect(0, 0, leftEdge, SCREEN_HEIGHT)
    }
    if (rightEdge < SCREEN_WIDTH) {
        ctx.fillRect(rightEdge, 0, SCREEN_WIDTH - rightEdge, SCREEN_HEIGHT)
    }
    if (topEdge > 0 && innerR > innerL) {
        ctx.fillRect(innerL, 0, innerR - innerL, topEdge)
    }
    if (botEdge < SCREEN_HEIGHT && innerR > innerL) {
        ctx.fillRect(innerL, botEdge, innerR - innerL, SCREEN_HEIGHT - botEdge)
    }
}

WebGLRenderer.prototype.drawTileMap = function (tilemap: TileMap, offsetY: number): void {
    const gl = this.gl
    this.gl.useProgram(this.tileShader)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.tileBuffer)
    gl.uniform1f(this.uNumFramesLocation, 1)
    gl.uniform1f(this.uFrameLocation, 0)
    gl.uniform1f(this.uNumRowsLocation, 1)
    gl.uniform1f(this.uRowLocation, 0)
    const z = getZoom()
    gl.uniform2f(this.uScaleLocation, 80 * z, 36 * z)
    // CE ref: cycle.cc colorCycleTicker — floor tiles animate palette entries 229-254 too.
    if (this.uCycleTime) {
        gl.uniform1f(this.uCycleTime, cycleTime())
    }

    // Roofs and fallback (unlit) floors are world geometry — react to
    // day/night + per-tile intensity like everything else on the map.
    this.setTileLighting(true)

    // Zoom-aware visible world bounds — zooming out shows more tiles.
    const viewW = SCREEN_WIDTH / z
    const viewH = SCREEN_HEIGHT / z

    for (let i = 0; i < tilemap.length; i++) {
        for (let j = 0; j < tilemap[0].length; j++) {
            const tile = tilemap[j][i]
            if (tile === 'grid000') {
                continue
            }
            const img = 'art/tiles/' + tile

            const scr = tileToScreen(i, j)
            scr.y += offsetY
            if (
                scr.x + TILE_WIDTH < view.cameraPosition.x ||
                scr.y + TILE_HEIGHT < view.cameraPosition.y ||
                scr.x >= view.cameraPosition.x + viewW ||
                scr.y >= view.cameraPosition.y + viewH
            ) {
                continue
            }

            // TODO: uses hack
            const texture = this.getTextureFromHack(img)
            if (!texture) {
                dbg('renderer', 'skipping tile without a texture: ' + img)
                continue
            }
            gl.activeTexture(gl.TEXTURE0)
            gl.bindTexture(gl.TEXTURE_2D, texture)
            // Palette colour cycling for floor tiles (water, shoreline...) — RD10.
            gl.activeTexture(gl.TEXTURE7)
            gl.bindTexture(gl.TEXTURE_2D, this.getCycleMaskTex(img))
            gl.activeTexture(gl.TEXTURE0)

            // draw — screen offset is zoomed world delta
            gl.uniform2f(this.offsetLocation, (scr.x - view.cameraPosition.x) * z, (scr.y - view.cameraPosition.y) * z)
            gl.drawArrays(gl.TRIANGLES, 0, 6)
        }
    }
}

// Roofs are sky-facing — lit by ambient sky light only, not by
// floor-level spotlights. Bind the zeroed roofDummyTexture on unit 5
// so the shader computes max(0, ambient) = ambient for every pixel.
WebGLRenderer.prototype.setRoofLighting = function (): void {
    const gl = this.gl
    gl.uniform1f(this.uTileAmbient, GameTime.getAmbientLightNormalized())
    gl.uniform2f(this.uTileCamera, view.cameraPosition.x, view.cameraPosition.y)
    if (this.uTileZoom) {
        gl.uniform1f(this.uTileZoom, getZoom())
    }
    gl.activeTexture(gl.TEXTURE5)
    gl.bindTexture(gl.TEXTURE_2D, this.roofDummyTexture)
    gl.activeTexture(gl.TEXTURE0)
}

WebGLRenderer.prototype.renderRoof = function (roof: TileMap, hideSet?: Set<string> | null): void {
    const gl = this.gl
    gl.useProgram(this.tileShader)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.tileBuffer)
    gl.uniform1f(this.uNumFramesLocation, 1)
    gl.uniform1f(this.uFrameLocation, 0)
    gl.uniform1f(this.uNumRowsLocation, 1)
    gl.uniform1f(this.uRowLocation, 0)
    const z = getZoom()
    gl.uniform2f(this.uScaleLocation, 80 * z, 36 * z)

    // Use ambient-only lighting for sky-facing roof tiles.
    this.setRoofLighting()

    // Egg-transparency on roofs: roof tiles that overlap the player's egg oval but
    // are NOT hidden by the under-building flood-fill (you're standing BEHIND a
    // building, not under it) get the same soft egg mask the walls get. hideSet
    // rules are untouched; the shader clips the fade to the egg oval's world rect,
    // so only fragments inside the oval are affected. Anchor mirrors renderObject's
    // wall egg. (Restored 2026-10-06; lost in b282cca.)
    let roofEggActive = false
    if (
        Config.ui.showEgg !== false &&
        Config.ui.roofEgg !== false &&
        usesEggMaskTexture() &&
        this.eggTexture &&
        this.eggWidth > 0 &&
        this.eggHeight > 0 &&
        this.uEggMode &&
        this.uEggCenter
    ) {
        const playerInfo = world.player ? this.objectRenderInfo(world.player) : null
        if (playerInfo) {
            const eggX = playerInfo.x + playerInfo.frameWidth / 2
            const eggY = playerInfo.y + playerInfo.frameHeight + 10
            gl.uniform1i(this.uEggMode, 1)
            gl.uniform2f(this.uEggCenter, eggX, eggY)
            gl.activeTexture(gl.TEXTURE6)
            gl.bindTexture(gl.TEXTURE_2D, this.eggTexture)
            gl.activeTexture(gl.TEXTURE0)
            roofEggActive = true
        }
    }

    const viewW = SCREEN_WIDTH / z
    const viewH = SCREEN_HEIGHT / z

    for (let i = 0; i < roof.length; i++) {
        for (let j = 0; j < roof[0].length; j++) {
            const tile = roof[j][i]
            if (tile === 'grid000') {
                continue
            }
            if (hideSet && hideSet.has(`${i},${j}`)) {
                continue
            }
            const img = 'art/tiles/' + tile

            const scr = tileToScreen(i, j)
            scr.y += -96
            if (
                scr.x + TILE_WIDTH < view.cameraPosition.x ||
                scr.y + TILE_HEIGHT < view.cameraPosition.y ||
                scr.x >= view.cameraPosition.x + viewW ||
                scr.y >= view.cameraPosition.y + viewH
            ) {
                continue
            }

            const texture = this.getTextureFromHack(img)
            if (!texture) {
                dbg('renderer', 'skipping roof tile without a texture: ' + img)
                continue
            }
            // the tile's own colour-cycle mask (unit 7, as drawTileMap): without it the roof used
            // whatever mask the last sprite left bound — a burning barrel's flames cycled on
            // every roof tile
            gl.activeTexture(gl.TEXTURE7)
            gl.bindTexture(gl.TEXTURE_2D, this.getCycleMaskTex(img))
            gl.activeTexture(gl.TEXTURE0)
            gl.bindTexture(gl.TEXTURE_2D, texture)

            gl.uniform2f(this.offsetLocation, (scr.x - view.cameraPosition.x) * z, (scr.y - view.cameraPosition.y) * z)
            gl.drawArrays(gl.TRIANGLES, 0, 6)
        }
    }

    // Restore non-egg state so later tileShader draws aren't left faded.
    if (roofEggActive && this.uEggMode) {
        gl.uniform1i(this.uEggMode, 0)
    }
}

WebGLRenderer.prototype.renderFloor = function (floor: TileMap): void {
    if (Config.engine.doFloorLighting) {
        if (this.floorLightingMode === 'gpu') {
            this.renderLitFloorGPU(floor)
        } else {
            this.renderLitFloorCPU(floor)
        }
    } else {
        this.drawTileMap(floor, 0)
    }
}

// CE ref: object.cc:4949 _obj_render() — walls/scenery that occlude the player
// are drawn with the "egg" transparency so the player is visible behind them.
// These are tunable at runtime via setEggAlpha() / setEggRadius() in the browser console.
const EGG_RADIUS = 8 // hex distance — walls farther than this are never faded
const EGG_ALPHA = 0.4 // outer/flat alpha (0 = fully transparent, 1 = fully opaque)

function getEggAlpha(): number {
    return Config.ui.eggAlpha ?? EGG_ALPHA
}
function getEggRadius(): number {
    return Config.ui.eggRadius ?? EGG_RADIUS
}

// CE ref: obj_types.h:81 — OBJECT_WALL_TRANS_END object flag bit.
const OBJECT_WALL_TRANS_END = 0x10000000

// CE ref: object.cc:4949 _obj_render() — the occlusion test branches into
// 4 different combinations of tileIsInFrontOf/tileIsToRightOf depending on
// bits in the wall/scenery's own extendedFlags (flags_ext, read from the
// .pro file — see proto.py readWall()/readScenery()).
//
// IMPORTANT: this is NOT a "distance from player" test, and no combination
// of these 4 cases can ever produce a symmetric circle around the player.
// tileIsInFrontOf/tileIsToRightOf are literally `dx <= dy * k` line tests in
// screen space — a fixed half-plane through the player, whose boundary is
// the NW-SE hex axis. That's deliberate: it's asking "is this wall between
// the isometric camera (always at a fixed diagonal angle) and the player",
// which is inherently one-sided. CE's real egg effect is camera-facing-only,
// not a radial bubble — confirmed correct for 'dh2-egg' mode.
//
// 'alpha' mode is a DH2 invention (not a CE feature) meant to behave like a
// symmetric "see-through bubble around me", so it must NOT reuse this
// directional test as its qualification gate — that's what was producing
// the NW-SE-axis cutoff and the "affects walls behind me too" complaint
// (the OR/AND combinations don't map cleanly to "in front of the camera"
// either). It uses a plain symmetric hexDistance check instead.
//
// Argument order matters for the CE cases — tileIsInFrontOf/tileIsToRightOf
// are NOT symmetric under swapping their arguments, so each case below
// mirrors CE's exact (object, dude) vs (dude, object) ordering.

export function isCEOccludingWall(obj: Obj, player: Obj): boolean {
    const extendedFlags: number = obj.pro?.extra?.extendedFlags ?? 0
    const objFlags: number = obj.flags ?? 0
    const frontObjDude = hexIsInFrontOf(obj.position, player.position)
    const rightObjDude = hexIsToRightOf(obj.position, player.position)
    const rightDudeObj = hexIsToRightOf(player.position, obj.position)

    // CE ref: object.cc:4956, "TODO: Probably wrong." — CE groups 0x8000000 (bit 27)
    // and 0x80000000 (bit 30-ish) together with fOD, but the two orientation types
    // need different predicates.
    //
    // Bit 30 (0x40000000 — DH2's corrected mask, CE used 0x80000000): NE-SW column
    // type (e.g. extFlags=0x40002000). fOD is FALSE for outside same-column players
    // (player and wall share hex-x; fOD tie-rounds false via dy>0, dx>0 → never
    // satisfies dx ≤ dy*−4), correctly suppressing the egg. CE ref: 4556 lighting.
    if ((extendedFlags & 0x40000000) !== 0) {
        let v = frontObjDude
        if (v && rightObjDude && (objFlags & OBJECT_WALL_TRANS_END) !== 0) {
            v = false
        }
        return v
    }
    // Bit 27 (0x8000000): E-W run type (e.g. extFlags=0x8002000). CE used fOD here
    // ("TODO: Probably wrong"). rDO also fails: the 4/3 tie only fires for walls at
    // the same hex-x as the player, leaving the east half of the run (smaller hex-x,
    // larger screen-x) always false regardless of player position.
    // These are SOUTH-FACE walls: the building interior is to the north (smaller y).
    // The camera looks from the north, so the wall sprite visually covers the player
    // whenever player.y < obj.y (player is inside/north of the wall). Verified:
    //   outside-south (player y > obj.y): false ✓  (wall stays opaque)
    //   outside-west  (player y = obj.y): false ✓  (same hex-y row)
    //   inside-north  (player y < obj.y): true  ✓  (wall vanishes to reveal player)
    // Integer comparison, no IEEE-754 tie. Keep CE's rOD&&WALL_TRANS_END override
    // for wall-run end tiles.
    if ((extendedFlags & 0x8000000) !== 0) {
        let v = player.position.y < obj.position.y
        if (v && rightObjDude && (objFlags & OBJECT_WALL_TRANS_END) !== 0) {
            v = false
        }
        return v
    }
    if ((extendedFlags & 0x10000000) !== 0) {
        return frontObjDude || rightDudeObj
    } else if ((extendedFlags & 0x20000000) !== 0) {
        return frontObjDude && rightDudeObj
    } else {
        // CE ref: object.cc:4973–4979, "TODO: Probably wrong." (line 4957).
        // extFlags=0x2000 is CE's new-wall/scenery default (proto.cc:952, 1007) and
        // carries no real orientation data. CE's rule is plain rightDudeObj.
        //
        // Same-hex-x walls (NE-SW column, e.g. extFlags=0x2000, obj.x=player.x):
        //   IEEE-754 tie — the dx/dy ratio between any two same-x positions is
        //   ALWAYS exactly 4/3 (Δsx=Δy*16, Δsy=Δy*12 → 16/12 = 4/3), so
        //   -48*1.3333333333333335 = -64.0 exactly and -64 <= -64 is true.
        //   rDO fires for outside-corner walls above the player. Gate with fOD
        //   to suppress: fOD=false for same-column outside-corner players. ✓
        //
        // Different-hex-x walls (NW-SE column, e.g. extFlags=0x2000, obj.x≠player.x):
        //   CE uses plain rightDudeObj (rDO) here — "TODO: Probably wrong" (object.cc:4957).
        //
        //   The geometric flaw: for any (obj.x, obj.y) where Δx=+1 and Δy < 0 relative to
        //   the player, the screen-space predicates (fOD, fDO, rOD, rDO) and Z-order are
        //   IDENTICAL whether the player is inside-east (should occlude) or outside-south
        //   (should not occlude). No local per-tile predicate can distinguish them. This is
        //   the root of CE's "TODO: Probably wrong" comment.
        //
        //   The available tradeoffs:
        //   (A) rightDudeObj (CE-authentic): all north-wall tiles in the column vanish,
        //       matching observed original game behaviour. Over-fires for players outside-south
        //       of the column (e.g. player y=116, wall y=111-114), but CE does too.
        //   (B) obj.x > player.x && fOD (Z-order correct): only tiles where wall draws on
        //       top of player (Z(wall)>Z(player)) vanish. Fixes corner-south firing but
        //       leaves north tiles (y < player.y) non-vanishing even when sprite overlap
        //       occurs due to tall NW-SE wall sprites extending southward.
        //
        //   Using CE-authentic rDO (option A) to preserve behind-wall transparency across
        //   the full column. The outside-south false-positive is a CE-known approximation.
        //
        // extFlags=0x0 (no upper bits): CE's plain rightDudeObj below — correct
        // for genuine interior NE-SW panel walls.
        if (extendedFlags === 0x2000) {
            if (obj.position.x === player.position.x) {
                return frontObjDude && rightDudeObj
            }
            return rightDudeObj
        }
        const frontDudeObj = hexIsInFrontOf(player.position, obj.position)
        let v = rightDudeObj
        if (v && frontDudeObj && (objFlags & OBJECT_WALL_TRANS_END) !== 0) {
            v = false
        }
        return v
    }
}

// Byte-for-byte literal port of CE's object.cc:4949 _obj_render_object() occlusion
// test, with none of the hand-tuned deviations in isCEOccludingWall() above (see
// wiki/extended_flags.md §8 for the audit). Kept as a separate, switchable mode
// ('ce-egg') so the literal CE behaviour and the hand-tuned one can be A/B'd
// against each other without losing either. Differences from isCEOccludingWall():
//   - bit 27 (0x8000000) and bit 31 (0x80000000) share ONE branch using fOD, per
//     CE's literal source — not split into two branches with a y-comparison swap.
//   - no extFlags===0x2000 special case in the default branch — plain rDO/fDO.
export function isCEOccludingWallLiteral(obj: Obj, player: Obj): boolean {
    const extendedFlags: number = obj.pro?.extra?.extendedFlags ?? 0
    const objFlags: number = obj.flags ?? 0
    const frontObjDude = hexIsInFrontOf(obj.position, player.position)
    const frontDudeObj = hexIsInFrontOf(player.position, obj.position)
    const rightObjDude = hexIsToRightOf(obj.position, player.position)
    const rightDudeObj = hexIsToRightOf(player.position, obj.position)

    if ((extendedFlags & 0x8000000) !== 0 || (extendedFlags & 0x80000000) !== 0) {
        let v = frontObjDude
        if (v && rightObjDude && (objFlags & OBJECT_WALL_TRANS_END) !== 0) {
            v = false
        }
        return v
    } else if ((extendedFlags & 0x10000000) !== 0) {
        return frontObjDude || rightDudeObj
    } else if ((extendedFlags & 0x20000000) !== 0) {
        return frontObjDude && rightDudeObj
    } else {
        let v = rightDudeObj
        if (v && frontDudeObj && (objFlags & OBJECT_WALL_TRANS_END) !== 0) {
            v = false
        }
        return v
    }
}

// DH2-original alternative (not CE-derived) — instead of branching on the
// proto's extendedFlags orientation bits (whose CE semantics are partly
// ambiguous; see wiki/extended_flags.md §8), this asks the question directly
// in screen space: does this object's drawn sprite rect actually overlap the
// player's, and would it really be painted on top of the player? The depth
// test reuses hexIsInFrontOf the same way Obj.ts's objectZCompare does for
// real draw-order sorting — "a in front of b" means a draws later, i.e. on
// top of b — so this stays consistent with whatever the engine actually
// paints over the player, rather than guessing from a per-wall flag.
// Simplified vs objectZCompare: no same-tile or ambiguous-order tie-break
// fallback (walls/scenery never share a player's exact tile in practice, and
// the ambiguous case is rare); when the depth test is inconclusive this
// errs toward NOT occluding rather than risk an incorrect see-through wall.
export function isBBoxOccludingWall(obj: Obj, player: Obj): boolean {
    if (!hexIsInFrontOf(obj.position, player.position)) {
        return false
    }
    return spriteOverlapsPlayer(obj, player)
}

// Does the object's drawn sprite rect overlap the player's?
function spriteOverlapsPlayer(obj: Obj, player: Obj): boolean {
    const renderer = services.renderer
    if (!renderer) {
        return false
    }
    const objInfo = renderer.objectRenderInfo(obj)
    const playerInfo = renderer.objectRenderInfo(player)
    if (!objInfo || !playerInfo) {
        return false
    }

    return (
        objInfo.x < playerInfo.x + playerInfo.frameWidth &&
        objInfo.x + objInfo.frameWidth > playerInfo.x &&
        objInfo.y < playerInfo.y + playerInfo.frameHeight &&
        objInfo.y + objInfo.frameHeight > playerInfo.y
    )
}

// 'dh2-egg', 'ce-egg', and 'bbox' all share the egg.png mask texture render
// path — they differ only in which objects qualify (isEggObject above), not
// in how a qualifying object is drawn.
function usesEggMaskTexture(): boolean {
    const mode = Config.ui.eggMode
    return mode === 'dh2-egg' || mode === 'ce-egg' || mode === 'bbox'
}

function isEggObject(obj: Obj): boolean {
    // 'beta' mode is a pure floor overlay — no wall transparency at all.
    if (Config.ui.eggMode === 'beta') {
        return false
    }

    if (obj.type !== 'scenery' && obj.type !== 'wall') {
        return false
    }
    const player = world.player
    if (!player) {
        return false
    }
    if (hexDistance(player.position, obj.position) > getEggRadius()) {
        return false
    }

    if (Config.ui.eggMode === 'dh2-egg') {
        // DH2: scenery (a hydrant, a sign, a door) only when it can hide the player — drawn
        // after him (a higher tile, Obj.ts objectZCompare) with its sprite over his. CE
        // object.cc _obj_render_object gives scenery the walls' rule, and for an unflagged
        // proto (extendedFlags 0x2000) that is plain tileIsToRightOf(dude, object) ("TODO:
        // Probably wrong"): it cut holes in things beside or behind the player.
        if (obj.type === 'scenery') {
            const tile = (p: { x: number; y: number }) => p.y * 200 + p.x
            if (tile(obj.position) <= tile(player.position) || !spriteOverlapsPlayer(obj, player)) {
                return false
            }
        }
        return isCEOccludingWall(obj, player)
    }
    if (Config.ui.eggMode === 'ce-egg') {
        return isCEOccludingWallLiteral(obj, player)
    }
    if (Config.ui.eggMode === 'bbox') {
        return isBBoxOccludingWall(obj, player)
    }

    // 'alpha' mode: symmetric radius only, no directional gate — see comment above.
    return true
}

// CE object.cc _obj_blend_table_init: the colour of each OBJECT_TRANS_* flag
// (_colorTable[x] of a 15-bit RGB) and its gray table (glass: _glassGrayTable).
const rgb555 = (c: number): [number, number, number] => [((c >> 10) & 31) / 31, ((c >> 5) & 31) / 31, (c & 31) / 31]
const TRANS_BLEND: { [flag: number]: { rgb: [number, number, number]; glassGray: boolean } | undefined } = {
    0x4000: { rgb: rgb555(31744), glassGray: false }, // OBJECT_TRANS_RED
    0x10000: { rgb: rgb555(25439), glassGray: false }, // OBJECT_TRANS_WALL
    0x20000: { rgb: rgb555(10239), glassGray: true }, // OBJECT_TRANS_GLASS
    0x40000: { rgb: rgb555(32767), glassGray: false }, // OBJECT_TRANS_STEAM
    0x80000: { rgb: rgb555(30689), glassGray: false }, // OBJECT_TRANS_ENERGY
}

WebGLRenderer.prototype.isEggTransparent = function (obj: Obj): boolean {
    return isEggObject(obj)
}

WebGLRenderer.prototype.renderObject = function (obj: Obj): void {
    const renderInfo = this.objectRenderInfo(obj)
    if (!renderInfo || !renderInfo.visible) {
        return
    }
    const z = getZoom()
    const egg = Config.ui.showEgg !== false && isEggObject(obj)
    // CE ref: item.cc:2460-2499 stealthBoyTurnOn() sets OBJECT_TRANS_GLASS on
    // the critter while active, rendering it semi-transparent (glass effect).
    const stealth = (obj as any).stealthActive === true
    // CE object.cc _obj_render_object: OBJECT_TRANS_RED / WALL / GLASS / STEAM / ENERGY
    // draw through _dark_translucent_trans_buf_to_buf — the sprite's gray step blends the
    // flag's colour over the background (force fields, windows, steam, laser wires).
    const trans = stealth ? null : TRANS_BLEND[((obj.flags ?? 0) >>> 0) & 0xfc000] // CE switches on the whole mask (TRANS_NONE included)

    if (stealth) {
        const gl = this.gl
        gl.useProgram(this.tileShader)
        if (this.uAlpha) {
            gl.uniform1f(this.uAlpha, Config.ui.stealthAlpha ?? 0.9)
        }
        if (this.uStealth) {
            gl.uniform1i(this.uStealth, Config.ui.stealthGrayscale !== false ? 1 : 0)
        }
        if (this.uTransGray) {
            gl.uniform1i(this.uTransGray, 0)
        }
        if (this.uTransQuant) {
            gl.uniform1i(this.uTransQuant, 0)
        }
        if (this.uStealthTint) {
            const t = Config.ui.stealthTint ?? [1.0, 1.0, 1.0]
            gl.uniform3f(this.uStealthTint, t[0], t[1], t[2])
        }
    } else if (trans) {
        const gl = this.gl
        gl.useProgram(this.tileShader)
        if (this.uStealth) {
            gl.uniform1i(this.uStealth, 1)
        }
        if (this.uTransGray) {
            gl.uniform1i(this.uTransGray, trans.glassGray ? 0 : 1)
        }
        if (this.uTransQuant) {
            gl.uniform1i(this.uTransQuant, 1)
        }
        if (this.uStealthTint) {
            gl.uniform3f(this.uStealthTint, trans.rgb[0], trans.rgb[1], trans.rgb[2])
        }
    }

    if (egg) {
        const gl = this.gl
        // Ensure tileShader is active — floor-lighting draws may leave
        // floorLightShader as the current program, which would cause
        // uniform1f/uniform1i calls below to target the wrong program and
        // silently do nothing (WebGL error, no state change).
        gl.useProgram(this.tileShader)
        if (this.uAlpha) {
            gl.uniform1f(this.uAlpha, getEggAlpha())
        }

        // Egg-mask mode: anchor the egg to the player's actual rendered foot
        // point (bottom-center of the sprite), not the raw hex position.
        // DH2's hexToScreen() already returns the bottom-center anchor (the
        // same point objectRenderInfo subtracts half-width/full-height from
        // to get the sprite's top-left draw position) — unlike CE's
        // tileToScreenXY which returns a tile *corner* and needs a +16/+8
        // fudge to reach the center. Adding that CE-style fudge here was
        // shifting the egg by half a hex tile (NW, since hexToScreen's +y
        // goes down/south and +x goes right/east). Deriving the anchor from
        // the player's own renderInfo also makes the egg track per-frame
        // walk-animation shift smoothly, instead of snapping per-hex.
        if (
            usesEggMaskTexture() &&
            this.eggTexture &&
            this.eggWidth > 0 &&
            this.eggHeight > 0 &&
            this.uEggMode &&
            this.uEggCenter
        ) {
            const playerInfo = this.objectRenderInfo(world.player!)
            if (playerInfo) {
                // Use frameWidth/frameHeight (this frame's actual trimmed
                // bounding box — what offsetX/offsetY were computed against
                // in objectRenderInfo), NOT uniformFrameWidth/Height (the
                // sprite-sheet's padded per-slot size). Reconstructing with
                // the uniform size left a residual offset of half the
                // padding delta whenever a frame's trimmed box differs from
                // the sheet's uniform slot size.
                // Vertical anchor is nudged down by one hex-side (~10px):
                // anchoring exactly at the feet made the egg's bottom edge
                // end right at the player's feet instead of extending a
                // bit below them.
                const eggX = playerInfo.x + playerInfo.frameWidth / 2
                const eggY = playerInfo.y + playerInfo.frameHeight + 10
                gl.uniform1i(this.uEggMode, 1)
                gl.uniform2f(this.uEggCenter, eggX, eggY)
                // Bind egg texture to unit 6
                gl.activeTexture(gl.TEXTURE6)
                gl.bindTexture(gl.TEXTURE_2D, this.eggTexture)
                gl.activeTexture(gl.TEXTURE0)
            }
        }
    }

    // Fix tall-sprite lighting: anchor world-Y so upper pixels don't sample unlit
    // hexes above the object's tile. World-X still varies per-fragment (horizontal
    // bilinear gradient). CE ref: object.cc:835 — one tile per object.
    // Three modes (Config.engine.objectLightingMode):
    //   'tile-y'  — inverse of shader's hex formula applied to obj.position,
    //               guaranteed to hit the correct tile in u_tileIntensity.
    //   'foot-y'  — bottom of sprite bounding box (world pixels).
    //   'off'     — full per-fragment (original path, dark tops on tall sprites).
    //               Uses NEAREST filter for this draw so bilinear bleed through
    //               walls is still suppressed; floor draws restore LINEAR.
    const mode = Config.engine.objectLightingMode
    if (this.uObjectBaseY) {
        const gl = this.gl
        gl.useProgram(this.tileShader)

        // Tile-centre world coords (parity-aware inverse of the shader hex_y
        // formula, see wiki/alignment.md §6): world_y = 12*ty + (11.25|5.25) + 6*tx;
        // world_x solved from hex_x = tx. Used by tile-y / tile-smooth / flat.
        const tx = obj.position.x
        const ty = obj.position.y
        const tileCenterY = 12 * ty + ((tx & 1) === 0 ? 11.25 : 5.25) + 6 * tx
        const tileCenterX = 32 * (150.0416667 - tx) + (4 / 3) * tileCenterY
        const foot = renderInfo.y + renderInfo.frameHeight

        let baseY = -1.0 // -1 = per-fragment ('off')
        let baseX = -1.0 // -1 = not flat
        let smoothPx = 0.0 // 0 = no blur
        let hardClamp = 0 // 1 = pin world_y exactly to baseY ('wall-clamp')
        if (mode === 'tile-y') {
            baseY = tileCenterY
        } else if (mode === 'foot-y') {
            baseY = foot
        } else if (mode === 'wall-clamp') {
            // Sample the floor light field along the foot row, per column, hard-pinned
            // (no ±6 band). Inherits the floor's interpolation via sampleTileLight.
            baseY = foot
            hardClamp = 1
        } else if (mode === 'flat') {
            // CE-faithful: whole sprite samples one tile centre.
            baseY = tileCenterY
            baseX = tileCenterX
        } else if (mode === 'foot-smooth') {
            baseY = foot
            smoothPx = Config.engine.objectLightSmoothPx ?? 12
        } else if (mode === 'tile-smooth') {
            baseY = tileCenterY
            smoothPx = Config.engine.objectLightSmoothPx ?? 12
        }
        gl.uniform1f(this.uObjectBaseY, baseY)
        if (this.uObjectBaseX) {
            gl.uniform1f(this.uObjectBaseX, baseX)
        }
        if (this.uObjectSmoothPx) {
            gl.uniform1f(this.uObjectSmoothPx, smoothPx)
        }
        if (this.uObjectHardClampY) {
            gl.uniform1i(this.uObjectHardClampY, hardClamp)
        }

        // Wall top-edge fade — walls only (fading a critter/item top would darken
        // its head). The fade reads the sprite's own alpha silhouette in the shader
        // (wallTopFadeFactor), so it follows the painted isometric top edge with no
        // slope/orientation input. The DEPTH is split per orientation because the
        // two building-wall directions want different amounts: E-W-run walls
        // (extendedFlags 0x8000000/0x40000000) use wallTopFadePx, the other
        // orientation uses wallTopFadePxNWSE. (If a whole orientation ends up in the
        // wrong bucket in-browser, flip the isEW test.) We also pass the v-step for
        // one art row (1 / sheet-height-texels = 1 / uniformFrameHeight, since the
        // frame spans the full 0..1 v range). See §8.
        if (this.uWallFadePx) {
            let fadePx = 0
            if (obj.type === 'wall') {
                const ef: number = obj.pro?.extra?.extendedFlags ?? 0
                const isEW = (ef & 0x8000000) !== 0 || (ef & 0x40000000) !== 0
                fadePx = isEW ? (Config.engine.wallTopFadePx ?? 12) : (Config.engine.wallTopFadePxNWSE ?? 12)
            }
            gl.uniform1f(this.uWallFadePx, fadePx)
            if (fadePx > 0 && this.uWallTexelStepV && renderInfo.uniformFrameHeight > 0) {
                gl.uniform1f(this.uWallTexelStepV, 1 / renderInfo.uniformFrameHeight)
            }
        }
    }

    // 'off' mode still uses per-fragment world-position sampling (u_objectBaseY = -1),
    // but switches tileIntensity to NEAREST for this draw to prevent bilinear
    // bleed across hex boundaries (light leak through walls).
    // 'tile-y'/'foot-y' fix world_y so horizontal LINEAR blending is intentional.
    if (mode === 'off' && this.tileIntensityTexture) {
        const gl = this.gl
        gl.activeTexture(gl.TEXTURE5)
        gl.bindTexture(gl.TEXTURE_2D, this.tileIntensityTexture)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
        gl.activeTexture(gl.TEXTURE0)
    }

    this.renderFrame(
        obj.art,
        (renderInfo.x - view.cameraPosition.x) * z,
        (renderInfo.y - view.cameraPosition.y) * z,
        renderInfo.uniformFrameWidth * z,
        renderInfo.uniformFrameHeight * z,
        renderInfo.cell,
        /*lit*/ true,
    )
    renderOutlineFill(
        this,
        obj,
        (renderInfo.x - view.cameraPosition.x) * z,
        (renderInfo.y - view.cameraPosition.y) * z,
        renderInfo.uniformFrameWidth * z,
        renderInfo.uniformFrameHeight * z,
        renderInfo.cell,
    )

    if (egg || stealth || trans) {
        const gl = this.gl
        if (this.uAlpha) {
            gl.uniform1f(this.uAlpha, 1.0)
        }
        if ((stealth || trans) && this.uStealth) {
            gl.uniform1i(this.uStealth, 0)
        }
        if (trans && this.uTransQuant) {
            gl.uniform1i(this.uTransQuant, 0)
        }
        if (egg && usesEggMaskTexture() && this.uEggMode) {
            gl.uniform1i(this.uEggMode, 0)
        }
    }
    if (this.uObjectBaseY) {
        this.gl.uniform1f(this.uObjectBaseY, -1.0)
        if (this.uObjectBaseX) {
            this.gl.uniform1f(this.uObjectBaseX, -1.0)
        }
        if (this.uObjectSmoothPx) {
            this.gl.uniform1f(this.uObjectSmoothPx, 0.0)
        }
        if (this.uObjectHardClampY) {
            this.gl.uniform1i(this.uObjectHardClampY, 0)
        }
        if (this.uWallFadePx) {
            this.gl.uniform1f(this.uWallFadePx, 0.0)
        }
    }
    if (mode === 'off' && this.tileIntensityTexture) {
        // Restore the filter the active interpolation mode wants (not a hardcoded
        // LINEAR, which would corrupt hex-lerp/column-center/off draws).
        this.applyTileIntensityFilter()
    }
}

WebGLRenderer.prototype.renderObjectOutlined = function (obj: Obj): void {
    this.renderObject(obj)
}

// CE outline colors (object.cc:4704 objectDrawOutline): OUTLINE_TYPE_HOSTILE =
// palette 243 (red), OUTLINE_TYPE_FRIENDLY = palette 229 (green). CE also
// cycles a few palette shades down the sprite height for a shimmer effect;
// DH2 uses one flat color per type as a documented simplification.
// 'blue' is a DH2 addition (no CE equivalent) — neutral critters not yet
// hostile and not on the player's team, so an unprovoked target can be
// spotted (even through walls) before attacking. See Combat.refreshHighlights().
const OUTLINE_COLORS: { [name: string]: [number, number, number] } = {
    red: [1, 0, 0],
    green: [0, 1, 0],
    yellow: [1, 1, 0],
    blue: [0.3, 0.6, 1],
    // OUTLINE_TYPE_32 (palette 61): a critter out of sight but within PER × 5 ([dh2] combat_outline=ce)
    unseen: [164 / 255, 136 / 255, 48 / 255],
}

function getOutlineFillAlpha(): number {
    return Config.ui.outlineFillAlpha ?? 0.2
}
function getOutlineBorderAlpha(): number {
    return Config.ui.outlineBorderAlpha ?? 0.5
}
/** [dh2] outline_through_walls (DH2 outlines only): the fill tint is drawn in the post-roof pass,
 *  over walls and roofs, instead of right after the sprite. */
function outlineFillThroughWalls(): boolean {
    return Config.ui.outlineThroughWalls && Config.ui.combatOutline === 'dh2'
}
// The see-through silhouette is stronger than the in-place tint: over a wall it is all there is
// of the critter.
const THROUGH_WALLS_FILL_ALPHA = 0.35

// CE ref: object.cc:874 _obj_render_post_roof() — combat outlines (and the
// item-pickup highlight) are drawn as a flat solid-color silhouette in a
// dedicated pass that runs AFTER walls/roofs for the frame, which is why
// they remain visible through occluding geometry. DH2 reuses the existing
// painter's-algorithm draw order (every quad is at the same GL depth=0 with
// depthFunc LEQUAL — see webglContext.ts init() — so later draws always win
// regardless of depth) by simply calling this after renderRoof() in
// renderer.ts's render().
//
// Three steps, giving fillAlpha/borderAlpha genuinely independent control
// (an earlier version stacked border-then-fill directly, which mathematically
// makes fillAlpha invisible whenever borderAlpha=1: compositing "outlineColor
// @ fillAlpha" over an already-fully-opaque same-color layer changes
// nothing, since alpha-blending a color over itself is a no-op regardless of
// alpha — see wiki/known_bugs.md CI14):
//  1. "border": the sprite's silhouette stamped at 4 cardinal 1px
//     screen-space offsets around its normal position, at borderAlpha. Since
//     a 1px shift barely changes which pixels are inside the silhouette,
//     these 4 stamps overlap almost entirely with the sprite's own
//     footprint — covering nearly the whole sprite, not just a thin edge
//     (a true 1px-only edge would need per-pixel neighbor sampling in the
//     shader, risking bleed across frames in the sprite atlas).
//  2. Punch-out: redraw the object NORMALLY (normal lit shader path, not
//     outline mode) at its unshifted position. This restores the interior
//     to the normal sprite, leaving only the border stamps' outermost 1px
//     sliver visible around the edge — turning step 1 from "near-total fill"
//     into an actual border.
//  3. "fill": one more outline-mode stamp at the unshifted position, at
//     fillAlpha, on top of the now-restored normal sprite. This is what
//     independently controls how much color washes over the interior,
//     regardless of what borderAlpha was set to.
// Net effect: borderAlpha=1, fillAlpha=0 → crisp opaque border only.
// borderAlpha=0, fillAlpha=0.5 → translucent fill only, no border. Both >0
// → a fill with a more solid border ring around it.
WebGLRenderer.prototype.renderOutlinePass = function (objs: Obj[]): void {
    const gl = this.gl
    if (!this.uOutlineMode || !this.uOutlineColor || !this.uOutlineAlpha) {
        return
    }
    const z = getZoom()
    const borderAlpha = getOutlineBorderAlpha()

    for (const obj of objs) {
        if (!obj.outline) {
            continue
        }
        const renderInfo = this.objectRenderInfo(obj)
        if (!renderInfo || !renderInfo.visible) {
            continue
        }

        const color = OUTLINE_COLORS[obj.outline] ?? OUTLINE_COLORS.red
        if (this.uCellTexel) {
            gl.uniform2f(this.uCellTexel, 1 / renderInfo.uniformFrameWidth, 1 / renderInfo.uniformFrameHeight)
        }
        const baseX = (renderInfo.x - view.cameraPosition.x) * z
        const baseY = (renderInfo.y - view.cameraPosition.y) * z
        const w = renderInfo.uniformFrameWidth * z
        const h = renderInfo.uniformFrameHeight * z

        // [dh2] outline_through_walls: the critter's silhouette in its outline colour, over walls
        // and roofs — translucent, so a critter standing in front still shows through it (the old
        // punch-out redrew the whole sprite here and covered it, CA95)
        if (outlineFillThroughWalls() && getOutlineFillAlpha() > 0) {
            gl.uniform1i(this.uOutlineMode, 1)
            gl.uniform3f(this.uOutlineColor, color[0], color[1], color[2])
            gl.uniform1f(this.uOutlineAlpha, Math.max(getOutlineFillAlpha(), THROUGH_WALLS_FILL_ALPHA))
            this.renderFrame(obj.art, baseX, baseY, w, h, renderInfo.cell, /*lit*/ false)
        }

        // Only the border pixels (mode 2): the sprite itself stays where the normal object
        // pass drew it, so a critter in front still covers one behind (before, a punch-out
        // redrew the whole sprite here, over everything — and the player was then redrawn
        // over everything to undo that, covering critters in front of them).
        if (borderAlpha > 0 && this.uOutlineShift) {
            gl.uniform1i(this.uOutlineMode, 2)
            gl.uniform3f(this.uOutlineColor, color[0], color[1], color[2])
            gl.uniform1f(this.uOutlineAlpha, borderAlpha)
            for (const [dx, dy] of [
                [-1, 0],
                [1, 0],
                [0, -1],
                [0, 1],
            ]) {
                gl.uniform2f(this.uOutlineShift, dx / renderInfo.uniformFrameWidth, dy / renderInfo.uniformFrameHeight)
                this.renderFrame(obj.art, baseX + dx * z, baseY + dy * z, w, h, renderInfo.cell, /*lit*/ false)
            }
            gl.uniform2f(this.uOutlineShift, 0, 0)
        }

        gl.uniform1i(this.uOutlineMode, 0)
        gl.uniform1f(this.uOutlineAlpha, 1.0)
    }
}

// DH2 outline fill (Config.ui.outlineFillAlpha; CE has none): a tint over the sprite, drawn
// right after it in the normal object pass, so whatever stands in front covers it too.
function renderOutlineFill(
    r: WebGLRenderer,
    obj: Obj,
    x: number,
    y: number,
    w: number,
    h: number,
    cell: FrameCell,
): void {
    const fillAlpha = getOutlineFillAlpha()
    // (with outline_through_walls the post-roof pass draws the fill instead)
    if (
        !obj.outline ||
        fillAlpha <= 0 ||
        outlineFillThroughWalls() ||
        !r.uOutlineMode ||
        !r.uOutlineColor ||
        !r.uOutlineAlpha
    ) {
        return
    }
    const gl = r.gl
    const color = OUTLINE_COLORS[obj.outline] ?? OUTLINE_COLORS.red
    gl.uniform1i(r.uOutlineMode, 1)
    gl.uniform3f(r.uOutlineColor, color[0], color[1], color[2])
    gl.uniform1f(r.uOutlineAlpha, fillAlpha)
    if (r.uCellTexel) {
        const z = getZoom()
        gl.uniform2f(r.uCellTexel, z / w, z / h) // w, h are the frame cell times the zoom
    }
    r.renderFrame(obj.art, x, y, w, h, cell, /*lit*/ false)
    gl.uniform1i(r.uOutlineMode, 0)
    gl.uniform1f(r.uOutlineAlpha, 1.0)
}

WebGLRenderer.prototype.renderFrame = function (
    imgPath: string,
    x: number,
    y: number,
    width: number,
    height: number,
    cell: FrameCell,
    lit = false,
): void {
    // TODO: uses hack
    const texture = this.getTextureFromHack(imgPath)
    if (!texture) {
        dbg('renderer', 'no texture for object')
        return
    }

    const gl = this.gl
    this.gl.useProgram(this.tileShader)

    // draw
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, texture)

    // Bind cycle mask to unit 7; update wall-clock time for shader animation.
    // CE ref: cycle.cc colorCycleTicker() — animated palette entries 229-254.
    gl.activeTexture(gl.TEXTURE7)
    gl.bindTexture(gl.TEXTURE_2D, this.getCycleMaskTex(imgPath))
    gl.activeTexture(gl.TEXTURE0)
    if (this.uCycleTime) {
        gl.uniform1f(this.uCycleTime, cycleTime())
    }

    gl.uniform1f(this.uNumFramesLocation, cell.columns)
    gl.uniform1f(this.uFrameLocation, cell.column)
    gl.uniform1f(this.uNumRowsLocation, cell.rows)
    gl.uniform1f(this.uRowLocation, cell.row)

    gl.uniform2f(this.offsetLocation, x, y)
    gl.uniform2f(this.uScaleLocation, width, height)

    this.setTileLighting(lit)

    gl.drawArrays(gl.TRIANGLES, 0, 6)
}

// a whole image as one cell (UI images, fullscreen art)
const WHOLE_IMAGE: FrameCell = { sx: 0, sy: 0, column: 0, row: 0, columns: 1, rows: 1 }

WebGLRenderer.prototype.renderImage = function (
    imgPath: string,
    x: number,
    y: number,
    width: number,
    height: number,
): void {
    // UI path — never darkened by ambient.
    this.renderFrame(imgPath, x, y, width, height, WHOLE_IMAGE, /*lit*/ false)
}

WebGLRenderer.prototype.renderFont = function (font: Font, x: number, y: number) {
    const texture = this.textures[font.filepath]
    const width = font.symbols.reduce((accumulator, sym) => accumulator + sym.width, 0)
    const gl = this.gl
    // FIXME: set up separate uniforms for this shader
    // this.gl.useProgram(this.fontShader)

    // draw
    gl.bindTexture(gl.TEXTURE_2D, texture)

    gl.uniform1f(this.uNumFramesLocation, 1)
    gl.uniform1f(this.uFrameLocation, 0)
    gl.uniform1f(this.uNumRowsLocation, 1)
    gl.uniform1f(this.uRowLocation, 0)

    gl.uniform2f(this.offsetLocation, x, y)
    gl.uniform2f(this.uScaleLocation, width, font.height)

    // Text is UI — keep ambient = 1 so letters stay legible at night.
    this.setTileLighting(false)

    gl.drawArrays(gl.TRIANGLES, 0, 6)
}
