// npm run animcheck — animations against fallout2-ce.
//   data: every FRM of art/imageMap.json against the original file in the Fallout 2 install (loose
//     data/, patch000.dat, critter.dat, master.dat; tools/dat2.mjs; DH2_FALLOUT2_DIR names the
//     install). Read as CE art.cc artRead / artReadHeader / artReadFrameData do: frames per second,
//     action frame, frame count, the per-rotation offsets (xOffsets / yOffsets) and every frame's
//     width, height and x / y shift, per rotation from dataOffsets[rotation] (art.cc artGetFrame) —
//     a FRM split by direction (.fr0 – .fr5) one file per rotation.
//   seq: the dude's actions in the game (src/animcheck.ts animSeqTry, on artemple): picking up an
//     item, using scenery, using an item on it, a skill on it, a script's use_obj on it
//     (interpreter_extra.cc opUseObject: by target_obj; an item as target_obj, a scenery's script)
//     — next to it, 4 hexes away (a walk) and 5 (a run), unarmed and with a spear drawn — and the same cut short (Critter.clearAnim, CE
//     reg_anim_clear) while walking or in the first static animation. Each recorded sequence is
//     matched with the one CE registers (ceSequence below: actions.cc actionPickUp,
//     _action_use_an_item_on_object, actionUseSkill; animation.cc _anim_set_end for the cut).
//
//   walk: the dude walking and running paths with turns (src/animcheck.ts walkOffsetTry), unarmed and
//     armed, to the end or cut short after a few hexes; obj->x / y along it as animation.cc
//     _object_move moves it (ceOffsetTrack), and the stand after it. The seq part's walks get the
//     same check.
//
//   swap: a weapon change in every rotation (src/animcheck.ts weaponSwapTry) — the change-hand
//     button (interface.cc interfaceBarSwapHandsAnimatePutAwayTakeOutSequence: ANIM_PUT_AWAY of the
//     old weapon, ANIM_TAKE_OUT of the new one or the unarmed stand fid), inven_unwield's put-away
//     (inventory.cc _invenUnwieldFunc) and the AI's wield (_invenWieldFunc); obj->x / y through it
//     and the stand after it (ceOffsetTrack).
//
//   node tools/animcheck.mjs [--parts data,seq,walk,swap] [--verbose] [--json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { boot, close, dataDir, startServer, waitForServer, withTimeout } from './gameBrowser.mjs'
import { masterDatPath, openDat } from './dat2.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

/** art.cc artReadHeader + artReadFrameData (big-endian): the header and each rotation's frames. */
export function parseFrm(buf) {
    const fps = buf.readInt16BE(4)
    const actionFrame = buf.readInt16BE(6)
    const frameCount = buf.readInt16BE(8)
    const xOffsets = []
    const yOffsets = []
    const dataOffsets = []
    for (let i = 0; i < 6; i++) {
        xOffsets.push(buf.readInt16BE(10 + 2 * i))
        yOffsets.push(buf.readInt16BE(22 + 2 * i))
        dataOffsets.push(buf.readInt32BE(34 + 4 * i))
    }
    const base = 62 // (the header: 4 + 2 + 2 + 2 + 12 + 12 + 24, then dataSize)
    const rotations = dataOffsets.map((off) => {
        const frames = []
        let at = base + off
        for (let f = 0; f < frameCount; f++) {
            const w = buf.readInt16BE(at)
            const h = buf.readInt16BE(at + 2)
            const size = buf.readInt32BE(at + 4)
            frames.push({ w, h, x: buf.readInt16BE(at + 8), y: buf.readInt16BE(at + 10) })
            at += 12 + size
        }
        return frames
    })
    return { fps, actionFrame, frameCount, xOffsets, yOffsets, rotations }
}

/** CE's view of an art: one file, or six (.fr0 – .fr5, each used for its own rotation). */
export function ceArt(files) {
    if (files.length === 1) {
        const a = parseFrm(files[0])
        return {
            fps: a.fps,
            frameCount: a.frameCount,
            actionFrames: [0, 1, 2, 3, 4, 5].map(() => a.actionFrame),
            offsets: a.xOffsets.map((x, r) => ({ x, y: a.yOffsets[r] })),
            frames: a.rotations,
        }
    }
    const parts = files.map(parseFrm)
    return {
        fps: parts[0].fps,
        frameCount: parts[0].frameCount,
        actionFrames: parts.map((a) => a.actionFrame),
        offsets: parts.map((a, r) => ({ x: a.xOffsets[r], y: a.yOffsets[r] })),
        frames: parts.map((a, r) => a.rotations[r]),
    }
}

/** The image map entry as the same shape (DH2 draws rotation r from direction r, or 0 when one). */
export function dh2Art(e) {
    const dir = (r) => (e.numDirections > 1 ? r : 0)
    const action = (r) => (Array.isArray(e.actionFrame) ? e.actionFrame[dir(r)] : e.actionFrame)
    return {
        fps: e.fps,
        frameCount: e.numFrames,
        actionFrames: [0, 1, 2, 3, 4, 5].map(action),
        offsets: [0, 1, 2, 3, 4, 5].map((r) => e.directionOffsets?.[r] ?? { x: 0, y: 0 }),
        frames: [0, 1, 2, 3, 4, 5].map((r) =>
            (e.frameOffsets?.[dir(r)] ?? []).map((f) => ({ w: f.w, h: f.h, x: f.x, y: f.y })),
        ),
    }
}

export function compareArt(name, ce, dh2) {
    const out = []
    const diff = (key, a, b) => out.push({ key, text: `${name}: CE ${a}, DH2 ${b}` })
    // (art.cc artGetFramesPerSecond: 0 is 10 — the pipeline writes 10 for a split FRM's 0)
    if ((ce.fps || 10) !== (dh2.fps || 10)) {
        diff('fps', ce.fps, dh2.fps)
    }
    if (ce.frameCount !== dh2.frameCount) {
        diff('frame count', ce.frameCount, dh2.frameCount)
        return out
    }
    for (let r = 0; r < 6; r++) {
        if (ce.actionFrames[r] !== dh2.actionFrames[r]) {
            diff('action frame', `${ce.actionFrames[r]} (rotation ${r})`, dh2.actionFrames[r])
        }
        if (ce.offsets[r].x !== dh2.offsets[r].x || ce.offsets[r].y !== dh2.offsets[r].y) {
            diff(
                'rotation offset',
                `${ce.offsets[r].x},${ce.offsets[r].y} (rotation ${r})`,
                `${dh2.offsets[r].x},${dh2.offsets[r].y}`,
            )
        }
        for (let f = 0; f < ce.frameCount; f++) {
            const a = ce.frames[r][f]
            const b = dh2.frames[r][f]
            if (!b || a.w !== b.w || a.h !== b.h || a.x !== b.x || a.y !== b.y) {
                diff(
                    'frame',
                    `${a.w}×${a.h} shift ${a.x},${a.y} (rotation ${r} frame ${f})`,
                    b ? `${b.w}×${b.h} shift ${b.x},${b.y}` : 'none',
                )
                break // (one per rotation)
            }
        }
    }
    return out
}

/** The originals as CE's db finds them: loose data/, patch000.dat, critter.dat, master.dat. */
export function openInstall(installDir) {
    const dats = ['patch000.dat', 'critter.dat', 'master.dat']
        .map((n) => path.join(installDir, n))
        .filter((p) => fs.existsSync(p))
        .map(openDat)
    return {
        read(name) {
            const loose = path.join(installDir, 'data', name)
            if (fs.existsSync(loose) && fs.statSync(loose).isFile()) {
                return fs.readFileSync(loose)
            }
            for (const d of dats) {
                const b = d.read(name)
                if (b) {
                    return b
                }
            }
            return null
        },
        close: () => dats.forEach((d) => d.close()),
    }
}

/**
 * The tokens CE's sequence gives (out of combat), in src/animcheck.ts's form: `walk` / `run`, a
 * static animation `anim:<DH2 name>`, `proc:<proc>@during|after` (the dude's static animation
 * still playing or not), `abort`, `idle`.
 *   actionPickUp (an item, not a container): animationRegisterRunToObject when
 *     objectGetDistanceBetween >= 5, else MoveToObject; forced _is_next_to; ANIM_MAGIC_HANDS_GROUND
 *     ('pickUp') and _obj_pickup on its action frame — pickup_p_proc during it. No weapon put away.
 *   _action_use_an_item_on_object: the same walk; a drawn weapon (fid weapon code ≠ 0) put away
 *     (ANIM_PUT_AWAY, 'weapon-holster'); with no item ANIM_MAGIC_HANDS_MIDDLE ('use'), _GROUND on
 *     scenery with extendedFlags 0x01, then _obj_use (delay −1: after it) — use_p_proc; with an item
 *     no animation, _obj_use_item_on — use_obj_on_p_proc; then the weapon taken out
 *     (animationRegisterTakeOutWeapon, 'weapon-draw').
 *   actionUseSkill: the walk, ANIM_MAGIC_HANDS_MIDDLE, _obj_use_skill_on after it — no weapon
 *     put away.
 *   Cut (animation.cc _anim_set_end): the steps not reached do not run unless forced — only
 *     _is_next_to is, and it says nothing when the target is not the dude — and the dude stands.
 * `c`: {action, distance, abort}; `weaponCode`: the dude's; `groundUse`: the scenery's extendedFlags & 1.
 */
export function ceSequence(c, weaponCode, groundUse = false) {
    const move = c.distance > 1 ? [c.distance >= 5 ? 'run' : 'walk'] : []
    const armed = weaponCode !== 0 && (c.action === 'use' || c.action === 'useOn' || c.action === 'useObj')
    const holster = armed ? ['anim:weapon-holster'] : []
    const draw = armed ? ['anim:weapon-draw'] : []
    const core = {
        pickup: ['anim:pickUp', 'proc:pickup_p_proc@during'],
        use: [groundUse ? 'anim:pickUp' : 'anim:use', 'proc:use_p_proc@after'],
        useOn: ['proc:use_obj_on_p_proc@after'],
        skill: ['anim:use', 'proc:use_skill_on_p_proc@after'],
        // interpreter_extra.cc opUseObject: _action_use_an_object(script->target, object) — the use
        // sequence above, by target_obj
        useObj: [groundUse ? 'anim:pickUp' : 'anim:use', 'proc:use_p_proc@after'],
        // (target_obj an item: animationRegisterMoveToObject finds no walk art — nothing happens)
        useObjItemTarget: [],
        // (a scenery's script: _obj_use(self, object) at once, nobody moves)
        useObjFromScenery: ['proc:use_p_proc@after'],
    }[c.action]
    if (c.action === 'useObjItemTarget') {
        return ['idle']
    }
    if (c.action === 'useObjFromScenery') {
        return [...core, 'idle']
    }
    const steps = [...move, ...holster, ...core, ...draw]
    if (c.abort === 'walk' && move.length) {
        return [...move, 'abort', 'idle']
    }
    if (c.abort === 'anim') {
        // (the first static animation; useOn unarmed has none — nothing to cut)
        const at = steps.findIndex((t) => t.startsWith('anim:'))
        if (at >= 0) {
            return [...steps.slice(0, at + 1), 'abort', 'idle']
        }
    }
    return [...steps, 'idle']
}

/** A recorded sequence in the reference's form: no leading idle (the action not begun yet), and an
 *  animation seen again after a proc inside it (it played on) counted once. */
export function normalizeTokens(tokens) {
    const out = []
    for (const t of tokens) {
        if (!out.length && t === 'idle') {
            continue
        }
        const prev = out[out.length - 1]
        if (t.startsWith('anim:') && prev?.startsWith('proc:') && prev.endsWith('@during')) {
            const lastAnim = [...out].reverse().find((x) => x.startsWith('anim:'))
            if (lastAnim === t) {
                continue
            }
        }
        if (prev !== t) {
            out.push(t)
        }
    }
    if (!out.length && tokens.includes('idle')) {
        out.push('idle') // (nothing happened: the dude only stood)
    }
    return out
}

/**
 * CE's obj->x / y along a recorded run (src/animcheck.ts OffsetSnap[]), from the art data of
 * art/imageMap.json (`directionOffsets[r]` = artGetRotationOffsets, `frameOffsets[r][f].x / .y` =
 * artGetFrameOffsets). Returns the first state where DH2's offset differs, or null.
 *   animation.cc _object_animate: a new fid — x += the old art's rotation offset + the start frame's
 *     delta (frame 0, or the last one reversed); the next frame — x += its delta; reversed —
 *     x −= the current frame's delta before stepping back.
 *   _dude_stand (the end of a sequence, a cut): objectSetLocation (x = 0) and frame 0, then with a
 *     weapon code in the fid the summed deltas of every ANIM_TAKE_OUT frame plus the unarmed stand
 *     art's rotation offset.
 *   A walk (animation.cc _object_move; DH2 Critter.shift): it starts at x = 0 on frame 0 plus that
 *     frame's delta (objectSetLocation, objectSetFrame(0)); each next frame (the cycle wraps) adds its
 *     delta for the current rotation; when x reaches that rotation's hex step (_off_tile /
 *     dword_51D984) the critter steps a hex, keeping x − the step, and turns to the next rotation. The
 *     last hex ends it on the hex centre (objectSetLocation), x = 0, and the next art change starts
 *     from there.
 */
const HEX_STEP_X = [16, 32, 16, -16, -32, -16] // tile.cc _off_tile
const HEX_STEP_Y = [-12, 0, 12, 12, 0, -12] // dword_51D984
const crossed = (r, x, y) => {
    const sx = HEX_STEP_X[r]
    const sy = HEX_STEP_Y[r]
    return (sx > 0 && sx <= x) || (sx < 0 && sx >= x) || (sy > 0 && sy <= y) || (sy < 0 && sy >= y)
}
export function ceOffsetTrack(snaps, imageMap) {
    const info = (art) => imageMap[art]
    const rot = (art, r) => info(art)?.directionOffsets?.[r] ?? { x: 0, y: 0 }
    const delta = (art, r, f) => info(art)?.frameOffsets?.[r]?.[f] ?? { x: 0, y: 0 }
    const stand = (s) => {
        const skin = s.art.charAt(s.art.length - 2)
        const base = s.art.slice(0, -2)
        if (!skin || skin === 'a' || !info(base + skin + 'c') || !info(base + 'aa')) {
            return { x: 0, y: 0 }
        }
        let x = 0
        let y = 0
        for (const f of info(base + skin + 'c').frameOffsets[s.orientation] ?? []) {
            x += f.x
            y += f.y
        }
        const so = rot(base + 'aa', s.orientation)
        return { x: x + so.x, y: y + so.y }
    }
    let x = null
    let w = null // the walk's obj->x / y
    for (let i = 0; i < snaps.length; i++) {
        const s = snaps[i]
        const p = snaps[i - 1]
        if (s.walking) {
            x = null
            if (!s.shift) {
                continue // (an older recording)
            }
            const at = (q) => `${q.art.split('/').pop()} f${q.frame} (rotation ${q.orientation}, tile ${q.tile})`
            if (!p?.walking) {
                if (s.frame !== 0) {
                    return `walk start ${at(s)}: CE starts on frame 0`
                }
                const f = delta(s.art, s.orientation, 0)
                w = { x: f.x, y: f.y }
            } else if (w === null || !p.shift) {
                w = { ...s.shift } // (frames skipped: start again from DH2's)
                continue
            } else {
                const n = info(s.art)?.numFrames ?? 1
                if (s.art === p.art && s.frame === p.frame && s.tile === p.tile && s.orientation === p.orientation) {
                    // (the same frame: only DH2's bookkeeping changed)
                } else if (s.art !== p.art || s.frame !== (p.frame + 1) % n) {
                    w = { ...s.shift } // (frames skipped)
                    continue
                } else {
                    const r = p.orientation
                    const f = delta(s.art, r, s.frame)
                    w = { x: w.x + f.x, y: w.y + f.y }
                    const step = crossed(r, w.x, w.y)
                    if (step) {
                        w = { x: w.x - HEX_STEP_X[r], y: w.y - HEX_STEP_Y[r] }
                    }
                    if (step !== (s.tile !== p.tile)) {
                        return `${at(p)} → ${at(s)}: CE ${step ? 'steps a hex' : 'stays on its hex'}, DH2 ${s.tile !== p.tile ? 'stepped' : 'stayed'}`
                    }
                }
            }
            if (w.x !== s.shift.x || w.y !== s.shift.y) {
                const from = p ? at(p) : 'start'
                return `walk ${from} → ${at(s)}: CE ${w.x},${w.y} — DH2 ${s.shift.x},${s.shift.y}`
            }
            continue
        }
        w = null
        const r = s.orientation
        if (!p) {
            x = { ...s.ceOff } // (the first state seen — a placed critter, objectSetLocation: taken as it is)
            continue
        }
        if (s.anim === 'idle' && s.frame === 0) {
            x = stand(s)
        } else if (x === null) {
            if (!p?.walking) {
                x = { ...s.ceOff } // (the first state seen: taken as it is)
                continue
            }
            const d = rot(p.art, r)
            const f = delta(s.art, r, s.frame)
            x = { x: d.x + f.x, y: d.y + f.y }
        } else if (s.art !== p.art) {
            const d = rot(p.art, r)
            const f = delta(s.art, r, s.frame)
            x = { x: x.x + d.x + f.x, y: x.y + d.y + f.y }
        } else if (s.frame === p.frame + 1) {
            const f = delta(s.art, r, s.frame)
            x = { x: x.x + f.x, y: x.y + f.y }
        } else if (s.frame === p.frame - 1) {
            const f = delta(p.art, r, p.frame)
            x = { x: x.x - f.x, y: x.y - f.y }
        } else if (s.frame !== p.frame) {
            x = { ...s.ceOff } // (frames skipped between two states: start again from DH2's)
            continue
        }
        if (x.x !== s.ceOff.x || x.y !== s.ceOff.y) {
            const from = p ? `${p.art.split('/').pop()} f${p.frame}` : 'start'
            return `${from} → ${s.art.split('/').pop()} f${s.frame} (rotation ${r}): CE ${x.x},${x.y} — DH2 ${s.ceOff.x},${s.ceOff.y}`
        }
    }
    return null
}

export function makeSeqCases(pro) {
    const sceneryOf = (ground) =>
        (0x2000000 |
            Object.values(pro.scenery).find(
                (p) => p?.extra?.subType === 5 && ((p.extra.extendedFlags ?? 0) & 1) === (ground ? 1 : 0) && p.pid,
            ).pid) >>>
        0
    const plain = sceneryOf(false)
    const ground = sceneryOf(true)
    const item = pro.items[19].pid
    const cases = []
    for (const action of ['pickup', 'use', 'useOn', 'skill']) {
        for (const distance of [1, 4, 5]) {
            // (7: a spear — artemple's dude, hmwarr, has spear art and no other weapon's)
            for (const weapon of [-1, 7]) {
                for (const abort of ['none', 'walk', 'anim']) {
                    if (abort === 'walk' && distance <= 1) {
                        continue
                    }
                    cases.push({ action, distance, weapon, abort, scenery: plain, item })
                }
            }
        }
    }
    for (const abort of ['none', 'anim']) {
        cases.push({ action: 'use', distance: 1, weapon: -1, abort, scenery: ground, item, groundUse: true })
    }
    // a script's use_obj (opUseObject)
    for (const distance of [1, 4, 5]) {
        for (const weapon of [-1, 7]) {
            for (const abort of ['none', 'walk', 'anim']) {
                if (abort === 'walk' && distance <= 1) {
                    continue
                }
                cases.push({ action: 'useObj', distance, weapon, abort, scenery: plain, item })
            }
        }
    }
    for (const action of ['useObjItemTarget', 'useObjFromScenery']) {
        cases.push({ action, distance: 4, weapon: -1, abort: 'none', scenery: plain, item })
    }
    // first, not checked: each animation once, so that its art is loaded (a first load shows the
    // stand frame while the image comes in)
    const warm = ['pickup', 'use', 'useOn', 'skill'].map((action) => ({
        action,
        distance: 1,
        weapon: 7,
        abort: 'none',
        scenery: plain,
        item,
        warmup: true,
    }))
    return [...warm, ...cases]
}

/** Walks with turns: targets off the six hex lines, so the path bends (src/animcheck.ts WalkCase). */
export function makeWalkCases() {
    const cases = []
    const targets = [
        [3, 4],
        [-5, 2],
        [-4, 3],
        [2, 6],
        [-6, -1],
        [1, -5],
        [-3, -4],
        [6, 2],
    ]
    for (const [dx, dy] of targets) {
        for (const run of [false, true]) {
            for (const weapon of [-1, 7]) {
                for (const cut of [0, 2]) {
                    cases.push({ dx, dy, run, weapon, cut })
                }
            }
        }
    }
    return cases
}

/** Weapon changes (src/animcheck.ts SwapCase) — 7: a spear, the only weapon artemple's dude has art for. */
export function makeSwapCases() {
    const kinds = [
        { left: -1, right: 7, active: 'rightHand', action: 'swap', weapon: -1 }, // spear → empty hand
        { left: -1, right: 7, active: 'leftHand', action: 'swap', weapon: -1 }, // empty hand → spear
        { left: 7, right: 7, active: 'rightHand', action: 'swap', weapon: -1 }, // spear → spear
        { left: -1, right: 7, active: 'rightHand', action: 'unwield', weapon: -1 },
        { left: -1, right: -1, active: 'rightHand', action: 'wield', weapon: 7 },
        { left: -1, right: 7, active: 'rightHand', action: 'wield', weapon: 7 },
        { left: -1, right: -1, active: 'rightHand', action: 'script', weapon: 7 },
    ]
    const cases = []
    for (const k of kinds) {
        for (let rotation = 0; rotation < 6; rotation++) {
            cases.push({ ...k, rotation })
        }
    }
    return cases
}

async function swapPart(root, note, port) {
    const data = dataDir(root, undefined)
    const imageMap = JSON.parse(fs.readFileSync(path.join(data, 'art', 'imageMap.json'), 'utf8'))
    const cases = makeSwapCases()
    const base = `http://localhost:${port}/`
    const server = await startServer(root, data, port)
    let s
    try {
        await waitForServer(base)
        s = await boot(base, 'artemple', 'lua')
        const results = await withTimeout(
            s.page.evaluate((c) => window.dh2check.weaponSwapTry(c), cases),
            900000,
            'weaponSwapTry',
        )
        for (const r of results) {
            const c = cases[r.case]
            const hands = `left ${c.left < 0 ? '—' : c.left}, right ${c.right < 0 ? '—' : c.right}, ${c.active}`
            const name = `${c.action}${c.weapon >= 0 ? ` ${c.weapon}` : ''} (${hands}, rotation ${c.rotation})`
            if (r.error) {
                note('swap: error', `${name}: ${r.error.split('\n')[0]}`)
                continue
            }
            const anims = new Set((r.offsets ?? []).filter((q) => q.anim !== 'idle').map((q) => q.art.slice(-2)))
            if (anims.size === 0) {
                note('swap: no animation recorded', name)
                continue
            }
            const off = ceOffsetTrack(r.offsets ?? [], imageMap)
            if (off) {
                note(`swap offset: ${c.action}`, `${name}: ${off}`)
            }
        }
        return cases.length
    } finally {
        if (s) {
            await close(s.browser)
        }
        server.kill()
    }
}

async function walkPart(root, note, port) {
    const data = dataDir(root, undefined)
    const imageMap = JSON.parse(fs.readFileSync(path.join(data, 'art', 'imageMap.json'), 'utf8'))
    const cases = makeWalkCases()
    const base = `http://localhost:${port}/`
    const server = await startServer(root, data, port)
    let s
    try {
        await waitForServer(base)
        s = await boot(base, 'artemple', 'lua')
        const results = await withTimeout(
            s.page.evaluate((c) => window.dh2check.walkOffsetTry(c), cases),
            900000,
            'walkOffsetTry',
        )
        for (const r of results) {
            const c = cases[r.case]
            const name = `${c.run ? 'run' : 'walk'} to ${c.dx},${c.dy}${c.weapon >= 0 ? ', armed' : ''}${c.cut ? `, cut after ${c.cut} hexes` : ''}`
            if (r.error) {
                note('walk: error', `${name}: ${r.error.split('\n')[0]}`)
                continue
            }
            if (!(r.offsets ?? []).some((q) => q.walking)) {
                note('walk: no walk recorded', name)
                continue
            }
            const off = ceOffsetTrack(r.offsets ?? [], imageMap)
            if (off) {
                note(`walk offset: ${c.run ? 'run' : 'walk'}${c.cut ? ' cut' : ''}`, `${name}: ${off}`)
            }
        }
        return cases.length
    } finally {
        if (s) {
            await close(s.browser)
        }
        server.kill()
    }
}

async function seqPart(root, note, port) {
    const data = dataDir(root, undefined)
    const pro = JSON.parse(fs.readFileSync(path.join(data, 'proto', 'pro.json'), 'utf8'))
    const imageMap = JSON.parse(fs.readFileSync(path.join(data, 'art', 'imageMap.json'), 'utf8'))
    const cases = makeSeqCases(pro)
    const base = `http://localhost:${port}/`
    const server = await startServer(root, data, port)
    let s
    try {
        await waitForServer(base)
        s = await boot(base, 'artemple', 'lua')
        const results = await withTimeout(
            s.page.evaluate((c) => window.dh2check.animSeqTry(c), cases),
            900000,
            'animSeqTry',
        )
        for (const r of results) {
            const c = cases[r.case]
            if (c.warmup) {
                continue
            }
            const name = `${c.action}${c.groundUse ? ' (ground scenery)' : ''} from ${c.distance}${c.weapon >= 0 ? ', armed' : ''}${c.abort !== 'none' ? `, cut in the ${c.abort}` : ''}`
            if (r.error) {
                note('seq: error', `${name}: ${r.error.split('\n')[0]}`)
                continue
            }
            if (c.abort !== 'none' && !r.aborted && ceSequence(c, r.weaponCode, c.groundUse).includes('abort')) {
                note('seq: cut point not reached', `${name}: ${r.tokens.join(' ')}`)
                continue
            }
            const want = ceSequence(c, r.weaponCode, c.groundUse).join(' ')
            const got = normalizeTokens(r.tokens).join(' ')
            if (want !== got) {
                note(`seq: ${c.action}${c.abort !== 'none' ? ' cut' : ''}`, `${name}: CE ${want} — DH2 ${got}`)
            }
            const off = ceOffsetTrack(r.offsets ?? [], imageMap)
            if (off) {
                note(`offset: ${c.action}${c.abort !== 'none' ? ' cut' : ''}`, `${name}: ${off}`)
            }
            if (c.action === 'pickup' && r.pickedUp !== (c.abort === 'none')) {
                note('seq: pickup result', `${name}: picked up ${r.pickedUp}`)
            }
        }
        return cases.filter((c) => !c.warmup).length
    } finally {
        if (s) {
            await close(s.browser)
        }
        server.kill()
    }
}

function dataPart(root, note) {
    const installDir = process.env.DH2_FALLOUT2_DIR || (masterDatPath() ? path.dirname(masterDatPath()) : null)
    if (!installDir) {
        note('data: no Fallout 2 install', 'skipped (set DH2_FALLOUT2_DIR)')
        return 0
    }
    const data = dataDir(root, undefined)
    const map = JSON.parse(fs.readFileSync(path.join(data, 'art', 'imageMap.json'), 'utf8'))
    const orig = openInstall(installDir)
    let n = 0
    try {
        for (const [key, e] of Object.entries(map)) {
            if (!key.startsWith('art/') || !e?.numFrames) {
                continue
            }
            let files = []
            const frm = orig.read(key + '.frm')
            if (frm) {
                files = [frm]
            } else {
                files = [0, 1, 2, 3, 4, 5].map((r) => orig.read(`${key}.fr${r}`))
                if (files.some((f) => !f)) {
                    continue // (DH2's own art, a mod's or the movies')
                }
            }
            n++
            let ce
            try {
                ce = ceArt(files)
            } catch (err) {
                note('data: unreadable', `${key}: ${err.message}`)
                continue
            }
            for (const f of compareArt(key, ce, dh2Art(e))) {
                note(`data: ${f.key} (${key.split('/')[1]})`, f.text)
            }
        }
    } finally {
        orig.close()
    }
    return n
}

async function main() {
    const args = process.argv.slice(2)
    const opt = (name, def) => {
        const i = args.indexOf(name)
        return i >= 0 ? args[i + 1] : def
    }
    const parts = opt('--parts', 'data,seq,walk,swap').split(',')
    const root = path.join(here, '..')
    const t0 = Date.now()
    const groups = new Map()
    const note = (key, text) => {
        if (!groups.has(key)) {
            groups.set(key, [])
        }
        groups.get(key).push(text)
    }
    const summary = []
    if (parts.includes('data')) {
        summary.push(`${dataPart(root, note)} FRMs against the originals`)
    }
    if (parts.includes('seq')) {
        summary.push(`${await seqPart(root, note, Number(opt('--port', 8183)))} action sequences`)
    }
    if (parts.includes('walk')) {
        summary.push(`${await walkPart(root, note, Number(opt('--port', 8183)) + 1)} walks`)
    }
    if (parts.includes('swap')) {
        summary.push(`${await swapPart(root, note, Number(opt('--port', 8183)) + 2)} weapon changes`)
    }
    const keys = [...groups.keys()].sort()
    if (args.includes('--json')) {
        console.log(JSON.stringify(Object.fromEntries(keys.map((k) => [k, groups.get(k)])), null, 1))
    } else {
        for (const k of keys) {
            const g = groups.get(k)
            console.log(`${k}: ${g.length}× — ${g[0]}`)
            if (args.includes('--verbose')) {
                for (const x of g.slice(1, 6)) {
                    console.log(`    ${x}`)
                }
            }
        }
    }
    console.log(
        `animcheck: ${summary.join(', ')} in ${Math.round((Date.now() - t0) / 1000)} s, ${keys.length} groups differ`,
    )
    if (keys.length) {
        process.exitCode = 1
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => {
        console.error(e)
        process.exit(2)
    })
}
