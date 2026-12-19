// Browser import, stage export_maps: every data/maps/*.map → maps/<name>.json +
// maps/<name>.images.json. A port of tools/fomap.py (exportMap, parseMap and everything it
// calls) and of tools/setup.py export_maps (the maps.txt rule: an unlisted map that fails
// is skipped quietly, a listed one is reported).
//
// fomap reads the .lst files as bytes and mixes bytes and str methods; the helpers below
// reproduce Python's exact semantics where they differ (os.path.splitext, bytes vs str
// split / strip whitespace, negative list indices, ascii decoding errors). fomap also keeps
// its map-script table (mapScriptPIDs) in a module global that is never cleared, so a map
// can see the entries of the maps converted before it in the same run: exportMaps keeps
// one table per run and walks the maps in the order Python's glob sees them on NTFS.
//
// Nothing here imports game or DOM code (worker / Node).

import { json, latin1, Sink, SourceFS } from './vfs.js'

export type Progress = (done: number, total: number, label: string) => void

// ---- Python semantics ----

/** Python `seq[i]`: a negative index counts from the end; out of range raises IndexError. */
function pyIndex<T>(list: T[], i: number): T {
    const j = i < 0 ? list.length + i : i
    if (j < 0 || j >= list.length) {
        throw new Error(`IndexError: list index ${i} out of range (${list.length})`)
    }
    return list[j]
}

/** bytes.decode('ascii'): raises on a byte ≥ 0x80. (The lst lines are kept as latin-1 strings.) */
function ascii(s: string): string {
    if (Array.from(s).some((c) => c.charCodeAt(0) > 0x7f)) {
        throw new Error(`UnicodeDecodeError: not ascii: ${JSON.stringify(s)}`)
    }
    return s
}

/** os.path.splitext(p)[0] (ntpath / genericpath._splitext, the pipeline runs on Windows). */
function stripExt(p: string): string {
    const sepIndex = Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/'))
    const dotIndex = p.lastIndexOf('.')
    if (dotIndex > sepIndex) {
        // a leading run of dots in the file name is not an extension
        for (let i = sepIndex + 1; i < dotIndex; i++) {
            if (p[i] !== '.') {
                return p.slice(0, dotIndex)
            }
        }
    }
    return p
}

// bytes.split() / bytes.strip(): ASCII whitespace; str.split() / str.strip() also \x1c-\x1f
// (and Unicode spaces, which an ascii-decoded string cannot hold)
const BYTES_WS = ' \t\n\r\x0b\x0c'
const STR_WS = BYTES_WS + '\x1c\x1d\x1e\x1f'

function pySplit(s: string, ws: string): string[] {
    const out: string[] = []
    let cur = ''
    for (const c of s) {
        if (ws.includes(c)) {
            if (cur) {
                out.push(cur)
                cur = ''
            }
        } else {
            cur += c
        }
    }
    if (cur) {
        out.push(cur)
    }
    return out
}

function pyRstrip(s: string, ws: string): string {
    let e = s.length
    while (e > 0 && ws.includes(s[e - 1])) {
        e--
    }
    return s.slice(0, e)
}

function pyStrip(s: string, ws: string): string {
    let b = 0
    while (b < s.length && ws.includes(s[b])) {
        b++
    }
    return pyRstrip(s.slice(b), ws)
}

/** `.split()[0]` (IndexError on a blank line). */
function firstWord(s: string, ws: string): string {
    return pyIndex(pySplit(s, ws), 0)
}

/** Python int(str) for a decimal string (surrounding whitespace, sign, '_' between digits). */
function pyInt(s: string): number {
    const t = pyStrip(s, STR_WS)
    if (!/^[+-]?\d+(_\d+)*$/.test(t)) {
        throw new Error(`ValueError: invalid literal for int(): ${JSON.stringify(s)}`)
    }
    return parseInt(t.replace(/_/g, ''), 10)
}

/** fomap readLst: the file's lines split on b'\n', each bytes.rstrip()'d. */
function parseLst(bytes: Uint8Array): string[] {
    const text = latin1(bytes)
    if (text === '') {
        return []
    }
    const lines = text.split('\n') // (the '\n' each line keeps is stripped below)
    if (lines[lines.length - 1] === '') {
        lines.pop() // a final '\n' ends the last line, it does not start another
    }
    return lines.map((l) => pyRstrip(l, BYTES_WS))
}

// ---- big-endian reader (fomap read16 / readU16 / read32 / readU32) ----

class Reader {
    pos = 0
    private view: DataView
    constructor(private buf: Uint8Array) {
        this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
    }
    private need(n: number): void {
        if (this.pos + n > this.buf.length) {
            throw new Error(`struct.error: unexpected end of the map at ${this.pos}`)
        }
    }
    /** f.read(n) whose result is discarded: past the end it reads short, no error */
    skip(n: number): void {
        this.pos = Math.min(this.pos + n, this.buf.length)
    }
    bytes(n: number): Uint8Array {
        const b = this.buf.subarray(this.pos, this.pos + n)
        this.pos += b.length
        return b
    }
    u16(): number {
        this.need(2)
        const v = this.view.getUint16(this.pos)
        this.pos += 2
        return v
    }
    i32(): number {
        this.need(4)
        const v = this.view.getInt32(this.pos)
        this.pos += 4
        return v
    }
    u32(): number {
        this.need(4)
        const v = this.view.getUint32(this.pos)
        this.pos += 4
        return v
    }
}

// ---- shared state (one per exportMaps run) ----

type ScriptTable = Map<number, string>[] // fomap mapScriptPIDs: per script type, pidID → name

interface LstFiles {
    tiles: string[]
    scenery: string[]
    proto_scenery: string[]
    items: string[]
    proto_items: string[]
    misc: string[]
    walls: string[]
    critters: string[]
    scripts: string[]
}

const LST_PATHS: Record<keyof LstFiles, string> = {
    tiles: 'art/tiles/tiles.lst',
    scenery: 'art/scenery/scenery.lst',
    proto_scenery: 'proto/scenery/scenery.lst',
    items: 'art/items/items.lst',
    proto_items: 'proto/items/items.lst',
    misc: 'art/misc/misc.lst',
    walls: 'art/walls/walls.lst',
    critters: 'art/critters/critters.lst',
    scripts: 'scripts/scripts.lst',
}

/** The .lst files, proto lookups and fomap's map-script table, kept across the maps of a run. */
export class MapContext {
    readonly mapScriptPIDs: ScriptTable = [0, 1, 2, 3, 4].map(() => new Map<number, string>())
    private lsts = new Map<string, Promise<string[]>>()
    private protoU32 = new Map<string, Promise<number>>()
    constructor(readonly src: SourceFS) {}

    readLst(path: string): Promise<string[]> {
        let p = this.lsts.get(path)
        if (!p) {
            p = this.src.read(path).then(parseLst)
            this.lsts.set(path, p)
        }
        return p
    }

    async lstFiles(): Promise<LstFiles> {
        const out = {} as LstFiles
        for (const k of Object.keys(LST_PATHS) as (keyof LstFiles)[]) {
            out[k] = await this.readLst(LST_PATHS[k])
        }
        return out
    }

    /** readU32 at `offset` of a data file (getProSubType: 0x20, getCritterProtoFID: 8). */
    proU32(path: string, offset: number): Promise<number> {
        const key = `${offset}:${path}`
        let p = this.protoU32.get(key)
        if (!p) {
            p = this.src.read(path).then((b) => {
                if (b.length < offset + 4) {
                    throw new Error(`struct.error: ${path} is too short`)
                }
                return new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(offset)
            })
            this.protoU32.set(key, p)
        }
        return p
    }
}

// ---- fomap ----

const SCRIPT_TYPE_COUNT = 5

function pidType(pid: number): number {
    return (pid >>> 24) & 0xff
}

function getNumLevels(elevationFlags: number): number {
    if (elevationFlags & 8) {
        return elevationFlags & 4 ? 1 : 2
    }
    return 3
}

function fromTileNum(tileNum: number): { x: number; y: number } {
    // Python % and // floor: an inventory item's position -1 is {x: 199, y: -1}
    return { x: ((tileNum % 200) + 200) % 200, y: Math.floor(tileNum / 200) }
}

function parseTiles(f: Reader, numLevels: number): { floor: number[][][]; roof: number[][][] } {
    const blank = () => Array.from({ length: 100 }, () => new Array<number>(100).fill(0))
    const floor = Array.from({ length: numLevels }, blank)
    const roof = Array.from({ length: numLevels }, blank)
    for (let level = 0; level < numLevels; level++) {
        for (let i = 0; i < 10000; i++) {
            const x = i % 100
            const y = Math.floor(i / 100)
            // reversed on the x axis because Fallout maps are normally reversed
            roof[level][y][99 - x] = f.u16()
            floor[level][y][99 - x] = f.u16()
        }
    }
    return { floor, roof }
}

interface Spatial {
    tileNum: number
    elevation: number
    range: number
    scriptID: number
    script: string
}

function parseMapScripts(f: Reader, scriptLst: string[], table: ScriptTable): { count: number; spatials: Spatial[] } {
    let totalScriptCount = 0
    const spatials: Spatial[] = []
    for (let scriptType = 0; scriptType < SCRIPT_TYPE_COUNT; scriptType++) {
        const scriptCount = f.i32()
        totalScriptCount += scriptCount
        if (scriptCount > 0) {
            let loop = scriptCount
            if (loop % 16) {
                loop = scriptCount + (16 - (scriptCount % 16))
            }
            let check = 0
            for (let i = 0; i < loop; i++) {
                const pid = f.u32()
                const type = pidType(pid)
                f.u32() // unk1
                let tileNum = 0
                let spatialRange = 0
                if (type === 1 || type === 2) {
                    tileNum = f.u32() // s_spatial / s_time
                }
                if (type === 1) {
                    spatialRange = f.u32()
                }
                f.u32() // unk2
                const scriptID = f.u32()
                f.u32() // unk3
                f.skip(4 * 11)
                const pidID = pid & 0xffff

                if (i < scriptCount) {
                    if (type === 1) {
                        // fomap: a range > 50 is garbage, not a script; an index past
                        // scripts.lst (newr1a / newr2a) is skipped as CE scriptGetScript fails
                        if (spatialRange <= 50 && scriptID < scriptLst.length) {
                            spatials.push({
                                tileNum: tileNum & 0xffff,
                                elevation: ((tileNum >>> 28) & 0xf) >> 1,
                                range: spatialRange,
                                scriptID,
                                script: stripExt(firstWord(ascii(pyIndex(scriptLst, scriptID)), STR_WS)),
                            })
                        }
                    }
                    if (scriptID > 0 && scriptID < scriptLst.length) {
                        // bytes: stripExt of the whole line, then its first word (the ext is
                        // dropped again when the table is read)
                        table[scriptType].set(pidID, firstWord(stripExt(scriptLst[scriptID]), BYTES_WS))
                    }
                }
                if (i % 16 === 15) {
                    check += f.u32()
                    f.i32() // unknown
                }
            }
            if (check !== scriptCount) {
                throw new Error(`script check failed (check=${check}, scriptCount=${scriptCount})`)
            }
        }
    }
    return { count: totalScriptCount, spatials }
}

// Critter animation IDs used by the FID → filename mapping (CE animation.h).
const ANIM_WALK = 1
const ANIM_DODGE_ANIM = 13
const ANIM_THROW_ANIM = 18
const ANIM_FALL_BACK = 20
const ANIM_ELECTRIFY = 27
const ANIM_BURNED_TO_NOTHING = 29
const ANIM_ELECTRIFIED_TO_NOTHING = 30
const ANIM_FIRE_DANCE = 33
const ANIM_PRONE_TO_STANDING = 36
const ANIM_BACK_TO_STANDING = 37
const ANIM_TAKE_OUT = 38
const ANIM_FIRE_CONTINUOUS = 47
const ANIM_FALL_BACK_SF = 48
const ANIM_ELECTRIFY_SF = 55
const ANIM_BURNED_TO_NOTHING_SF = 57
const ANIM_ELECTRIFIED_TO_NOTHING_SF = 58
const ANIM_CALLED_SHOT_PIC = 64
const WEAPON_ANIMATION_KNIFE = 1
const WEAPON_ANIMATION_SPEAR = 4
const WEAPON_ANIMATION_COUNT = 11

// Animations that CE redirects to the critter's alias art (critters.lst 2nd field).
const ALIASED_ANIMS = [
    ANIM_ELECTRIFY,
    ANIM_BURNED_TO_NOTHING,
    ANIM_ELECTRIFIED_TO_NOTHING,
    ANIM_ELECTRIFY_SF,
    ANIM_BURNED_TO_NOTHING_SF,
    ANIM_ELECTRIFIED_TO_NOTHING_SF,
    ANIM_FIRE_DANCE,
    ANIM_CALLED_SHOT_PIC,
]

const chr = (c: number) => String.fromCharCode(c)
const ord = (s: string) => s.charCodeAt(0)

/** CE art.cc _art_get_code(): [weaponCode, animCode], or null. */
function artGetCode(animation: number, weaponType: number): [string, string] | null {
    if (weaponType < 0 || weaponType >= WEAPON_ANIMATION_COUNT) {
        return null
    }
    if (animation >= ANIM_TAKE_OUT && animation <= ANIM_FIRE_CONTINUOUS) {
        if (weaponType === 0) {
            return null
        }
        return [chr(ord('d') + weaponType - 1), chr(ord('c') + animation - ANIM_TAKE_OUT)]
    }
    if (animation === ANIM_PRONE_TO_STANDING) {
        return ['c', 'h']
    }
    if (animation === ANIM_BACK_TO_STANDING) {
        return ['c', 'j']
    }
    if (animation === ANIM_CALLED_SHOT_PIC) {
        return ['n', 'a']
    }
    if (animation >= ANIM_FALL_BACK_SF) {
        return ['r', chr(ord('a') + animation - ANIM_FALL_BACK_SF)]
    }
    if (animation >= ANIM_FALL_BACK) {
        return ['b', chr(ord('a') + animation - ANIM_FALL_BACK)]
    }
    if (animation === ANIM_THROW_ANIM) {
        if (weaponType === WEAPON_ANIMATION_KNIFE) {
            return ['d', 'm']
        }
        if (weaponType === WEAPON_ANIMATION_SPEAR) {
            return ['g', 'm']
        }
        return ['a', 's']
    }
    if (animation === ANIM_DODGE_ANIM) {
        if (weaponType <= 0) {
            return ['a', 'n']
        }
        return [chr(ord('d') + weaponType - 1), 'e']
    }
    const animCode = chr(ord('a') + animation)
    if (animation <= ANIM_WALK && weaponType > 0) {
        return [chr(ord('d') + weaponType - 1), animCode]
    }
    return ['a', animCode]
}

/** CE art.cc artBuildFilePath() for OBJ_TYPE_CRITTER, with the artAliasFid() redirect. */
function getCritterArtPath(frmPID: number, critterLst: string[]): string {
    const rotation = (frmPID & 0x70000000) >>> 28
    const anim = (frmPID & 0x00ff0000) >>> 16
    const weaponType = (frmPID & 0x0000f000) >>> 12
    let idx = frmPID & 0x00000fff

    if (ALIASED_ANIMS.includes(anim)) {
        const fields = pyStrip(ascii(pyIndex(critterLst, idx)), STR_WS).split(',')
        if (fields.length > 1 && pyStrip(fields[1], STR_WS)) {
            idx = pyInt(fields[1])
        } else {
            // CE falls back to the vault-dweller art (hmjmps) when no alias is given
            const names = critterLst.map((l) => pyStrip(ascii(l).split(',')[0], STR_WS).toLowerCase())
            idx = names.indexOf('hmjmps')
            if (idx < 0) {
                throw new Error("ValueError: 'hmjmps' is not in list")
            }
        }
    }

    const code = artGetCode(anim, weaponType)
    if (code === null) {
        throw new Error(`no art code for anim=${anim} weapon=${weaponType}`)
    }
    let path = 'art/critters/' + pyStrip(ascii(pyIndex(critterLst, idx)).split(',')[0], STR_WS).toLowerCase()
    path += code[0] + code[1]
    path += rotation ? '.fr' + chr(rotation + 47) : '.frm'
    return path
}

/** fomap getCritterProtoFID: the FID in a critter's .pro (offset 8), or null. */
async function getCritterProtoFID(ctx: MapContext, protoPID: number): Promise<number | null> {
    let name: string
    try {
        const lst = await ctx.readLst('proto/critters/critters.lst')
        name = firstWord(ascii(pyIndex(lst, (protoPID & 0xffff) - 1)), STR_WS)
    } catch {
        return null // IndexError, OSError, UnicodeDecodeError
    }
    if (!ctx.src.has('proto/critters/' + name)) {
        return null // OSError
    }
    return ctx.proU32('proto/critters/' + name, 8)
}

type Json = Record<string, unknown>

async function parseItemObj(
    f: Reader,
    frmPID: number,
    protoPID: number,
    lst: LstFiles,
    ctx: MapContext,
): Promise<Json> {
    const item: Json = { type: 'item', artPath: 'art/items/' + ascii(stripExt(pyIndex(lst.items, frmPID & 0xffff))) }
    const subtype = await ctx.proU32('proto/items/' + ascii(pyIndex(lst.proto_items, (protoPID & 0xffff) - 1)), 0x20)
    if (subtype === 4) {
        item.subtype = 'ammo'
        item.ammoCount = f.u32()
    } else if (subtype === 3) {
        item.subtype = 'weapon'
        // CE proto.cc objectDataRead - weapon.ammoQuantity, weapon.ammoTypePid
        item.ammoQuantity = f.i32()
        item.ammoTypePid = f.i32()
    } else if (subtype === 1) {
        item.subtype = 'container'
    } else if (subtype === 0) {
        item.subtype = 'armor'
    } else if (subtype === 2) {
        item.subtype = 'drug'
    } else if (subtype === 5) {
        item.subtype = 'misc'
        // misc.charges (a money pile's amount); 0xCCCCCCCC = the mapper's "unset", left out
        const charges = f.i32()
        if (charges !== -0x33333334) {
            item.charges = charges
        }
    } else if (subtype === 6) {
        item.subtype = 'key'
        item.keyCode = f.i32() // CE key.keyCode
    }
    return item
}

interface MapState {
    ctx: MapContext
    lst: LstFiles
    fo1: boolean
}

async function parseObject(f: Reader, st: MapState): Promise<Json> {
    const { ctx, lst } = st
    f.skip(4) // separator
    const position = f.i32()
    f.skip(4 * 4)
    const frameNum = f.u32()
    const orientation = f.u32()
    let frmPID = f.u32()
    const flags = f.u32()
    f.u32() // elevation
    const protoPID = f.u32()
    const objType = (protoPID >>> 24) & 0xff
    f.skip(4)
    const lightRadius = f.u32()
    const lightIntensity = f.u32()
    f.skip(4)
    const mapPID = f.u32()
    const scriptID = f.i32()
    const numInventory = f.u32()
    // CE proto.cc objectDataRead: capacity, the items pointer, then data.flags for
    // non-critters (for critters the critter data's field_0)
    f.skip(4 * 2)
    let dataFlags: number | null = f.u32()
    if (objType === 1) {
        dataFlags = null
    }

    let extra: Json = {}
    let art: string | null = null
    let namedType = ''

    if (objType === 0) {
        extra = await parseItemObj(f, frmPID, protoPID, lst, ctx)
        namedType = 'item'
        art = extra.artPath as string
        delete extra.artPath
        delete extra.type
    } else if (objType === 3) {
        namedType = 'wall'
        art = 'art/walls/' + stripExt(ascii(pyIndex(lst.walls, frmPID & 0xffff)))
    } else if (objType === 1) {
        namedType = 'critter'
        if ((frmPID & 0xfff) >= lst.critters.length) {
            // a FID past critters.lst (UPU's reddown peasant): the proto's FID instead
            // (a deliberate deviation, wiki/upu_support.md)
            const protoFID = await getCritterProtoFID(ctx, protoPID)
            if (protoFID !== null && (protoFID & 0xfff) < lst.critters.length) {
                frmPID = protoFID
            }
        }
        art = stripExt(getCritterArtPath(frmPID, lst.critters))
        f.skip(4 * 4)
        extra.AInum = f.i32()
        extra.groupID = f.u32()
        f.skip(4)
        extra.hp = f.u32()
        f.skip(4 * 2)
    } else if (objType === 2) {
        namedType = 'scenery'
        art = 'art/scenery/' + stripExt(ascii(pyIndex(lst.scenery, frmPID & 0xffff)))
        const subtype = await ctx.proU32(
            'proto/scenery/' + ascii(pyIndex(lst.proto_scenery, (protoPID & 0xffff) - 1)),
            0x20,
        )
        if (subtype === 0) {
            extra.subtype = 'door'
            // CE door.openFlags: DOOR_FLAG_LOCKED 0x02000000, DOOR_FLAG_JAMMGED 0x04000000
            extra.openFlags = f.u32()
        } else if (subtype === 2) {
            extra.subtype = 'elevator'
            extra.type = f.u32()
            extra.level = f.u32()
        } else if (subtype === 1) {
            extra.subtype = 'stairs'
            extra.destination = f.i32()
            extra.destinationMap = f.i32()
        } else if (subtype === 3 || subtype === 4) {
            // ladder up / down
            if (!st.fo1) {
                // FO2 — CE proto.cc: ladder.destinationMap, then destinationBuiltTile
                extra.destinationMap = f.i32()
                extra.destination = f.i32()
            } else {
                extra.destination = f.i32()
            }
        } else {
            extra.subtype = 'generic'
        }
    } else if (objType === 5) {
        namedType = 'misc'
        art = 'art/misc/' + stripExt(ascii(pyIndex(lst.misc, frmPID & 0xffff)))
        // exit grids
        if ((protoPID & 0xffff) !== 1 && (protoPID & 0xffff) !== 12) {
            extra.exitMapID = f.i32()
            extra.startingPosition = f.i32()
            extra.startingElevation = f.i32()
            extra.startingOrientation = f.u32()
        }
    }

    const inventory: Json[] = []
    for (let n = 0; n < numInventory; n++) {
        const amount = f.u32()
        const invenObj = await parseObject(f, st)
        invenObj.amount = amount
        inventory.push(invenObj)
    }

    const obj: Json = {
        type: namedType,
        pid: protoPID,
        pidID: protoPID & 0xffff,
        frmPID,
        flags,
        position: fromTileNum(position),
        orientation,
        lightRadius,
        lightIntensity,
        inventory,
    }
    if (frameNum && extra.subtype === 'door') {
        obj.frame = frameNum // an open door's frame (CE objectIsOpen: frame != 0)
    }
    if (dataFlags && dataFlags !== 0xcccccccc) {
        obj.dataFlags = dataFlags // only when set (0xCCCCCCCC = unset, CE objectDataRead)
    }
    if (art) {
        obj.art = art.toLowerCase()
    }
    if (Object.keys(extra).length) {
        obj.extra = extra
        if ('subtype' in extra) {
            obj.subtype = extra.subtype
        }
    }

    // CE object.cc objectLoadAll: the object's script is the one its sid names; scriptIndex
    // is read only for the name (critterGetName) - exported as "nameScript"
    const lstName = (index: number): string | null => {
        if (index === -1 || (index & 0xffffff) >= lst.scripts.length) {
            return null
        }
        return stripExt(firstWord(ascii(lst.scripts[index & 0xffffff]), STR_WS))
    }

    if (mapPID !== 0xffffffff) {
        const scriptType = (mapPID >>> 24) & 0xff
        const scriptPID = mapPID & 0xffff
        const fromTable =
            scriptType < ctx.mapScriptPIDs.length ? ctx.mapScriptPIDs[scriptType].get(scriptPID) : undefined
        const scriptName = fromTable !== undefined ? stripExt(ascii(fromTable)) : lstName(scriptID)
        if (scriptName) {
            obj.script = scriptName
        }
    } else {
        const name = lstName(scriptID)
        if (name) {
            obj.nameScript = name
        }
    }
    return obj
}

async function parseMap(f: Reader, st: MapState): Promise<Json> {
    const { lst } = st
    const version = f.u32()
    let namedVersion: string
    if (version === 19) {
        namedVersion = 'FO1'
        st.fo1 = true
    } else if (version === 20) {
        namedVersion = 'FO2'
        st.fo1 = false
    } else {
        throw new Error('not a FO1 or FO2 map')
    }

    const rawName = ascii(latin1(f.bytes(16)))
    const nul = rawName.indexOf('\0')
    if (nul < 0) {
        throw new Error('ValueError: substring not found (map name)')
    }
    const mapName = rawName.slice(0, nul)
    const playerPosition = f.i32()
    const playerElevation = f.i32()
    const playerOrientation = f.i32()
    const numLocalVars = f.i32()
    const mapScriptID = f.i32()
    const elevationFlags = f.i32()
    const numLevels = getNumLevels(elevationFlags)
    f.i32() // unk1
    const numGlobalVars = f.i32()
    const mapID = f.i32()
    f.u32() // time
    f.skip(4 * 44)

    for (let i = 0; i < numGlobalVars; i++) {
        f.i32()
    }
    for (let i = 0; i < numLocalVars; i++) {
        f.i32()
    }

    const tiles = parseTiles(f, numLevels)
    const scripts = parseMapScripts(f, lst.scripts, st.ctx.mapScriptPIDs)

    f.u32() // the total object count
    const objects: Json[][] = []
    for (let level = 0; level < numLevels; level++) {
        const numObjects = f.u32()
        const objs: Json[] = []
        for (let n = 0; n < numObjects; n++) {
            objs.push(await parseObject(f, st))
        }
        objects.push(objs)
    }

    // CE square: the low 12 bits are the tile id, the top 4 bits flags
    const tileName = new Map<number, string>()
    const transformTile = (idx: number): string => {
        const id = idx & 0xfff
        let name = tileName.get(id)
        if (name === undefined) {
            name = stripExt(pyRstrip(ascii(pyIndex(lst.tiles, id)), STR_WS)).toLowerCase()
            tileName.set(id, name)
        }
        return name
    }
    const transformTileMap = (m: number[][]) => m.map((row) => row.map(transformTile))
    const tileFlags = (m: number[][]): Record<string, number> => {
        const out: Record<string, number> = {}
        m.forEach((row, y) =>
            row.forEach((v, x) => {
                if (v >> 12) {
                    out[`${x},${y}`] = v >> 12
                }
            }),
        )
        return out
    }

    const levels: Json[] = []
    for (let level = 0; level < numLevels; level++) {
        const t: Json = { floor: transformTileMap(tiles.floor[level]), roof: transformTileMap(tiles.roof[level]) }
        const roofFlags = tileFlags(tiles.roof[level])
        if (Object.keys(roofFlags).length) {
            t.roofFlags = roofFlags // none in the shipped maps; a mod map may set them
        }
        levels.push({
            tiles: t,
            spatials: scripts.spatials.filter((s) => s.elevation === level),
            objects: objects[level],
        })
    }

    // CE map.cc mapLoad: the header's scriptIndex (1-based in scripts.lst, 0 = none)
    let mapScript: string | null = null
    if (mapScriptID > 0 && mapScriptID <= lst.scripts.length) {
        mapScript = stripExt(firstWord(ascii(lst.scripts[mapScriptID - 1]), STR_WS)).toLowerCase()
    }

    return {
        version: namedVersion,
        mapID,
        name: mapName,
        script: mapScript,
        levels,
        startPosition: fromTileNum(playerPosition),
        startElevation: playerElevation,
        startOrientation: playerOrientation,
    }
}

/** fomap getImageList (unordered: Python's set). A roofFlags dict is iterated like a tile map,
 *  so its keys' characters land in the list too, as in fomap. */
function getImageList(map: Json): string[] {
    const images = new Set<string>()
    for (const level of map.levels as Json[]) {
        for (const tilemap of Object.values(level.tiles as Json)) {
            const rows = Array.isArray(tilemap) ? (tilemap as string[][]) : Object.keys(tilemap as Json)
            for (const row of rows) {
                for (const tile of row) {
                    images.add('art/tiles/' + tile)
                }
            }
        }
    }
    return Array.from(images)
}

/** fomap exportMap: the map JSON and its image list. `mapPath` is a SourceFS path
 *  ("maps/artemple.map"). Pass a MapContext to share the caches (and fomap's script table). */
export async function exportMap(
    src: SourceFS,
    mapPath: string,
    ctx: MapContext = new MapContext(src),
): Promise<{ map: unknown; images: string[] }> {
    const lst = await ctx.lstFiles()
    const f = new Reader(await src.read(mapPath))
    const map = await parseMap(f, { ctx, lst, fo1: false })
    return { map, images: getImageList(map) }
}

/** The map names data/data/maps.txt lists (lower case), or null without one (setup.py export_maps). */
async function listedMaps(src: SourceFS): Promise<Set<string> | null> {
    const bytes = await src.tryRead('data/maps.txt')
    if (!bytes) {
        return null
    }
    const listed = new Set<string>()
    for (const line of latin1(bytes).split(/\r\n|\r|\n/)) {
        const m = /^\s*map_name\s*=\s*(\S+)/i.exec(line)
        if (m) {
            listed.add(m[1].toLowerCase())
        }
    }
    return listed
}

/** NTFS directory order (upper-cased ordinal), the order Python's glob gave setup.py. */
function ntfsOrder(a: string, b: string): number {
    const A = a.toUpperCase()
    const B = b.toUpperCase()
    return A < B ? -1 : A > B ? 1 : 0
}

export interface MapsResult {
    /** map names written ("artemple") */
    converted: string[]
    /** listed in maps.txt (or no maps.txt) and not convertible */
    failed: string[]
    /** not in maps.txt and not convertible (the vanilla newr1a / newr2a): skipped quietly */
    skipped: string[]
}

/** setup.py export_maps: every maps/*.map (or the `only` ones) → maps/<name>.json + .images.json. */
export async function exportMaps(
    src: SourceFS,
    out: Sink,
    opts: { only?: string[]; progress?: Progress } = {},
): Promise<MapsResult> {
    const listed = await listedMaps(src)
    let files = src.list(/^maps\/[^/.][^/]*\.map$/).sort(ntfsOrder)
    if (opts.only) {
        const want = new Set(opts.only.map((n) => stripExt(n.toLowerCase().replace(/^.*[\\/]/, ''))))
        files = files.filter((p) => want.has(stripExt(p.slice('maps/'.length))))
    }
    const ctx = new MapContext(src)
    const result: MapsResult = { converted: [], failed: [], skipped: [] }
    for (let i = 0; i < files.length; i++) {
        const name = stripExt(files[i].slice('maps/'.length))
        opts.progress?.(i, files.length, name)
        let res
        try {
            res = await exportMap(src, files[i], ctx)
        } catch (e) {
            if (listed !== null && !listed.has(name)) {
                result.skipped.push(name)
            } else {
                console.warn(`map ${name}: ${e}`)
                result.failed.push(name)
            }
            continue
        }
        await out.write(`maps/${name}.json`, json(res.map))
        await out.write(`maps/${name}.images.json`, json(res.images))
        result.converted.push(name)
    }
    opts.progress?.(files.length, files.length, 'maps')
    return result
}
