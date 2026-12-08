// The door and container checker's in-page half (tools/doorcheck.mjs, npm run doorcheck). DH2 test
// tooling, no CE counterpart; installed with dh2check (src/autocheck.ts).
//
// One case: a door or a container (put down beside the player on artemple), open or closed, maybe locked or jammed, with
// a stand-in script (none, a use_p_proc that runs, or one that overrides), used by the player or by
// another critter (Obj.use: CE proto_instance.cc _obj_use_door / _obj_use_container), or opened /
// closed by a script (obj_open / obj_close: CE objectOpen / objectClose → objectOpenClose), maybe
// with a critter standing in the doorway. Reported once the animation is done: the messages, the
// sounds, whether the script ran, open (the frame and DH2's open flag), the door's OBJECT_OPEN_DOOR
// flags, locked and jammed. The loot window is recorded, not opened.
import { world } from './state/world.js'
import { services } from './state/services.js'
import { assets } from './state/assets.js'
import type { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { Script } from './scripting.js'
import { uiPort } from './uiPort.js'
import { sfxBuildOpenName, SCENERY_SOUND_EFFECT } from './sfxNames.js'
import { getMessage } from './util.js'
import { hexInDirectionDistance } from './geometry/hexGrid.js'
import { skillLogSince } from './skillcheck.js'

export interface DoorCase {
    kind: 'door' | 'container'
    how: 'use' | 'open' | 'close' // Obj.use, obj_open, obj_close
    open: boolean
    locked: boolean
    jammed: boolean
    script: 'none' | 'run' | 'override'
    npc: boolean // used by another critter, not the player
    blocked: boolean // a critter in the doorway
}

export interface DoorResult {
    case: number
    error?: string
    log?: string[]
    sounds?: string[]
    scriptRan?: boolean
    open?: boolean // the frame (CE objectIsOpen)
    openFlag?: boolean // DH2's open
    passable?: boolean // a door's OBJECT_OPEN_DOOR flags
    locked?: boolean
    jammed?: boolean
    loot?: boolean
    name?: string
    sfx?: Record<string, string> // the object's open / closed / locked sound names
    msgs?: Record<string, string>
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const OBJECT_OPEN_DOOR = 0xa0000010

export async function doorTry(cases: DoorCase[]): Promise<DoorResult[]> {
    const p = world.player as Critter
    const map = world.gMap!
    // a door (scenery 2) and a container (item 42) put down beside the player, taken away after
    const door = createObjectWithPID(0x2000000 | 2) as Obj
    const box = createObjectWithPID(42) as Obj
    door.position = hexInDirectionDistance(p.position, 1, 2)
    box.position = hexInDirectionDistance(p.position, 4, 2)
    map.addObject(door)
    map.addObject(box)
    const out: DoorResult[] = []
    const save = (o: Obj) => ({
        open: o.open,
        locked: o.locked,
        jammed: o.jammed,
        frame: o.frame,
        flags: o.flags,
        script: o._script,
    })
    const restore = (o: Obj, s: ReturnType<typeof save>) => {
        o.open = s.open
        o.locked = s.locked
        o.jammed = s.jammed
        o.frame = s.frame
        o.flags = s.flags
        o._script = s.script
        o.anim = null
    }
    const keepDoor = save(door)
    const keepBox = save(box)
    const audio = services.audioEngine
    const keepAudio = { play: audio.playSfx, has: audio.hasSfx }
    const keepLoot = uiPort.uiLoot
    let sounds: string[] = []
    let loot: boolean
    audio.hasSfx = () => true
    // the object's sounds only (the map's ambient sounds and the critters' go on meanwhile)
    let current: Obj | null = null
    audio.playSfx = (name: string, source?: Obj | null) => {
        if (source === current) {
            sounds.push(name.toLowerCase())
        }
    }
    ;(uiPort as unknown as { uiLoot: (o: Obj) => void }).uiLoot = () => {
        loot = true
    }
    const script = new Script() as unknown as Record<string, unknown>
    try {
        for (let i = 0; i < cases.length; i++) {
            const c = cases[i]!
            const o = c.kind === 'door' ? door : box
            current = o
            let blocker: Critter | null = null
            let npc: Critter | null = null
            try {
                // the starting state: closed on frame 0, open on the last frame
                const frames = assets.imageInfo![o.art]?.numFrames ?? 1
                o.anim = null
                o.open = c.open
                o.frame = c.open ? Math.max(frames - 1, 1) : 0
                if (o.isDoor) {
                    const f = (o.flags ?? 0) >>> 0
                    o.flags = (c.open ? f | OBJECT_OPEN_DOOR : f & ~OBJECT_OPEN_DOOR) >>> 0
                }
                o.locked = c.locked
                o.jammed = c.jammed
                let scriptRan = false
                if (c.script === 'none') {
                    o._script = undefined
                } else {
                    const s = Object.create(script) as Record<string, unknown>
                    s.use_p_proc = function (this: Record<string, unknown>) {
                        scriptRan = true
                        if (c.script === 'override') {
                            this._didOverride = true
                        }
                    }
                    o._script = s as never
                }
                if (c.blocked) {
                    blocker = createObjectWithPID(0x1000000 | 9) as Critter
                    blocker.position = { ...o.position }
                    map.addObject(blocker)
                }
                sounds = []
                loot = false
                const mark = skillLogSince(-1).seq
                if (c.how === 'use') {
                    let source = p
                    if (c.npc) {
                        npc = createObjectWithPID(0x1000000 | 9) as Critter
                        npc.position = { ...p.position }
                        source = npc
                    }
                    o.use(source, undefined, false, false)
                } else {
                    const s = new Script() as unknown as Record<string, (x: Obj) => void>
                    s[c.how === 'open' ? 'obj_open' : 'obj_close']!(o)
                }
                for (let k = 0; k < 200 && o.anim; k++) {
                    await sleep(10)
                }
                await sleep(0)
                const name = (a: number) => sfxBuildOpenName(o, a).toLowerCase()
                out.push({
                    case: i,
                    log: skillLogSince(mark).lines,
                    sounds: sounds.slice(),
                    scriptRan,
                    open: (o.frame ?? 0) !== 0,
                    openFlag: !!o.open,
                    passable: o.isDoor ? ((o.flags ?? 0) & OBJECT_OPEN_DOOR) >>> 0 === OBJECT_OPEN_DOOR : undefined,
                    locked: !!o.locked,
                    jammed: !!o.jammed,
                    loot,
                    name: o.getName(),
                    sfx: {
                        open: name(SCENERY_SOUND_EFFECT.open),
                        closed: name(SCENERY_SOUND_EFFECT.closed),
                        locked: name(SCENERY_SOUND_EFFECT.locked),
                    },
                    msgs:
                        i === 0
                            ? Object.fromEntries([485, 486, 487, 597].map((n) => [n, getMessage('proto', n) ?? '']))
                            : undefined,
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            } finally {
                if (blocker) {
                    map.destroyObject(blocker)
                    map.drainRemovalQueue()
                }
            }
        }
    } finally {
        audio.playSfx = keepAudio.play
        audio.hasSfx = keepAudio.has
        ;(uiPort as unknown as { uiLoot: typeof keepLoot }).uiLoot = keepLoot
        restore(door, keepDoor)
        restore(box, keepBox)
        map.destroyObject(door)
        map.destroyObject(box)
        map.drainRemovalQueue()
    }
    return out
}
