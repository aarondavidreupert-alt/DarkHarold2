// The figure checker's in-page half (tools/figcheck.mjs): every critter art line with every weapon
// type it has art for, as an NPC on artemple. Each runs, in all six rotations, its single
// animations from the stand (dodge, hits, punch, kick, throw, magic hands, the weapon's take-out,
// put-away, attacks, point / unpoint), each followed by the stand CE's _anim_set_end puts up
// (_dude_stand), the two falls with their stand-up (actionKnockdown: ANIM_FALL_BACK →
// ANIM_BACK_TO_STANDING, ANIM_FALL_FRONT → ANIM_PRONE_TO_STANDING), then walks and runs with turns
// (animation.cc _object_move) and the stand after them. The critter's art, frame, CE offset
// (obj->x/y) and walk offset are recorded throughout (animcheck.ts recordOffsets) and matched in
// Node with animcheck's model (tools/animcheck.mjs ceOffsetTrack). Several critters run at once,
// each in its own free spot.
import { world } from './state/world.js'
import type { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { fromTileNum, toTileNum } from './tile.js'
import { hexDistance, hexInDirectionDistance } from './geometry.js'
import { recordOffsets } from './animcheck.js'
import type { OffsetSnap } from './animcheck.js'
import { services } from './state/services.js'

export interface FigCase {
    pid: number // critter pid (its art line)
    weapon: number // weapon pid in the right hand, −1 unarmed
    anims: number[][] // chains of CE anim ids, each played from the stand and ended with the stand
    walks: { dx: number; dy: number; run: boolean }[]
}
export interface FigResult {
    case: number
    error?: string
    offsets?: OffsetSnap[]
    art?: string
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Runs `cases`, `parallel` at a time, each critter in its own free spot. */
export async function figOffsetTry(cases: FigCase[], parallel = 12): Promise<FigResult[]> {
    const gMap = world.gMap!
    const elev = gMap.currentElevation
    const audio = services.audioEngine as unknown as Record<string, unknown>
    const keepAudio = { playSfx: audio.playSfx, playSfxByName: audio.playSfxByName }
    audio.playSfx = () => {}
    audio.playSfxByName = () => {}
    const free = (t: { x: number; y: number }) =>
        t.x >= 25 && t.y >= 25 && t.x < 175 && t.y < 175 && !gMap.blockingObjectAt(toTileNum(t), elev, 0, null)
    // spots with 7 hexes free all round, 16 hexes apart, away from the map's critters
    const spots: { x: number; y: number }[] = []
    for (let k = 0; k < 40000 && spots.length < parallel; k++) {
        const t = fromTileNum((k * 211) % 40000)
        if (!free(t) || spots.some((s) => hexDistance(s, t) < 16)) {
            continue
        }
        let ok = true
        for (let r = 0; r < 6 && ok; r++) {
            for (let s = 1; s <= 7 && ok; s++) {
                ok = free(hexInDirectionDistance(t, r, s))
            }
        }
        const near = gMap
            .getObjects(elev)
            .some((o) => o.type === 'critter' && o.position && hexDistance(o.position, t) <= 10)
        if (ok && !near) {
            spots.push(t)
        }
    }
    if (spots.length === 0) {
        throw new Error('no free spot')
    }
    const out: FigResult[] = []
    const runOne = async (i: number, spot: { x: number; y: number }) => {
        const c = cases[i]!
        let critter: Critter | null = null
        let recorder: { stop: () => OffsetSnap[] } | null = null
        try {
            critter = createObjectWithPID(c.pid) as Critter
            critter._script = null
            critter.position = { ...spot }
            critter.elevation = elev
            critter.orientation = 0
            gMap.addObject(critter, elev)
            const a = critter as unknown as Record<string, unknown>
            a.activeHand = 'rightHand'
            a.leftHand = undefined
            a.rightHand = undefined
            if (c.weapon >= 0) {
                const w = createObjectWithPID(c.weapon) as Obj
                critter.inventory.push(w)
                a.rightHand = w
            }
            critter.holstered = false
            critter.setIdleArt?.()
            critter.clearAnim()
            await sleep(0)
            recorder = recordOffsets(critter)
            const self = critter
            const settle = async () => {
                for (let t = 0, idleFor = 0; t < 400 && idleFor < 4; t++) {
                    await sleep(25)
                    idleFor = (self.anim ?? 'idle') === 'idle' && !self.inAnim() ? idleFor + 1 : 0
                }
            }
            for (let r = 0; r < 6; r++) {
                self.orientation = r
                self.setIdleArt?.()
                self.clearAnim()
                for (const chain of c.anims) {
                    await new Promise<void>((done) => {
                        const next = (k: number) => {
                            if (k >= chain.length) {
                                self.clearAnim() // (_anim_set_end: _dude_stand)
                                done()
                                return
                            }
                            self.staticAnimation('anim:' + chain[k], () => next(k + 1))
                        }
                        next(0)
                    })
                    await settle()
                }
            }
            for (const w of c.walks) {
                self.clearAnim()
                const target = { x: spot.x + w.dx, y: spot.y + w.dy }
                let walked = false
                self.walkTo(target, w.run, () => (walked = true))
                for (let t = 0; t < 600 && !walked; t++) {
                    await sleep(25)
                }
                await settle()
            }
            const offsets = recorder.stop()
            recorder = null
            out.push({ case: i, offsets, art: self.getBase() })
        } catch (e) {
            out.push({ case: i, error: String((e as Error)?.stack ?? e) })
        } finally {
            recorder?.stop()
            if (critter) {
                critter.clearAnim()
                gMap.removeObject(critter)
            }
        }
    }
    try {
        let next = 0
        await Promise.all(
            spots.map(async (spot) => {
                while (next < cases.length) {
                    await runOne(next++, spot)
                }
            }),
        )
    } finally {
        audio.playSfx = keepAudio.playSfx
        audio.playSfxByName = keepAudio.playSfxByName
    }
    return out.sort((x, y) => x.case - y.case)
}
