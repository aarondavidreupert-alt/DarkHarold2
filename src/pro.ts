/*
Copyright 2014 darkf

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
*/

import { getLstJson } from './data.js'
import { assets } from './state/assets.js'
import { dbg } from './logger.js'

// Functions handling FO2 prototypes and lookups performed on them

function getPROType(pid: number) {
    const map: { [pid: number]: string } = {
        0: 'items',
        1: 'critters',
        2: 'scenery',
        3: 'walls',
        4: 'tiles',
        5: 'misc',
    }
    return map[(pid >> 24) & 0xff]
}

export function loadPRO(pid: number, pidID: number) {
    if (!assets.proMap) {
        return null
    }

    // use the proto/ .lst files to look up type/pid
    const type = getPROType(pid)
    const lsts: { [lst: string]: string } = {
        items: 'proto/items/items',
        critters: 'proto/critters/critters',
        scenery: 'proto/scenery/scenery',
        misc: 'proto/misc/misc',
        walls: 'proto/walls/walls',
    }
    const id = lsts[type] ? parseInt(getLstJson(lsts[type], pidID - 1)!.split('.')[0], 10) : pidID

    return assets.proMap[type][id]
}

export function getPROTypeName(type: number): 'item' | 'critter' | 'scenery' | 'wall' | 'tile' | 'misc' {
    // singular
    const map: { [type: number]: 'item' | 'critter' | 'scenery' | 'wall' | 'tile' | 'misc' } = {
        0: 'item',
        1: 'critter',
        2: 'scenery',
        3: 'wall',
        4: 'tile',
        5: 'misc',
    }
    return map[type]
}

export function getPROSubTypeName(type: number): string {
    const map: { [type: number]: string } = {
        0: 'armor',
        1: 'container',
        2: 'drug',
        3: 'weapon',
        4: 'ammo',
        5: 'misc',
        6: 'key',
    }
    return map[type]
}

export function makePID(type: number, pid: number) {
    return (type << 24) | pid
}

// Critter animations that CE redirects to the critter's alias art (critters.lst
// 2nd field — stored as `walk` in lut/lst/art_critters.json).
// CE ref: art.cc:904 artAliasFid()
export const ALIASED_CRITTER_ANIMS = [27, 29, 30, 55, 57, 58, 33, 64]

// The critter art lines whose knockdown and death FRMs (ANIM_FALL_BACK 20 – ANIM_FALL_FRONT_BLOOD 35)
// come one file per direction (.fr0 – .fr5, all six) instead of one .frm: listed from Fallout 2's
// critter.dat / master.dat / patch000.dat (the pipeline merges the six into one PNG, so the art map does
// not say). CE art.cc buildFid gives such an animation's fid the rotation bits (rotation + 1; else E,
// else NE when that file is missing) — Critter.ceFid. A mod's split FRMs are not known here.
export const DIRECTION_SPLIT_CRITTER_ART = new Set([
    'hapowr',
    'harobe',
    'hfcmbt',
    'hfjmps',
    'hflthr',
    'hfmaxx',
    'hfmetl',
    'hmbjmp',
    'hmbmet',
    'hmcmbt',
    'hmjmps',
    'hmlthr',
    'hmmaxx',
    'hmmetl',
    'mabrom',
    'maclaw',
    'maddog',
    'mafeye',
    'mahand',
    'mamant',
    'mamrat',
    'mamtn2',
    'mamtnt',
    'mamurt',
    'marobo',
    'mascrp',
    'masphn',
    'masrat',
    'mathng',
    'nablue',
    'nabrwn',
    'nachld',
    'naghul',
    'naglow',
    'napowr',
    'narobe',
    'nawhit',
    'nfbrlp',
    'nfmaxx',
    'nfmetl',
    'nfpeas',
    'nftrmp',
    'nfvred',
    'nmbpea',
    'nmbrlp',
    'nmbsnp',
    'nmdocc',
    'nmgrch',
    'nmlosr',
    'nmlthr',
    'nmmaxx',
    'nmpeas',
])

// Port of CE art.cc:544 _art_get_code(). Returns [weaponCode, animCode] or null.
export function artGetCode(animation: number, weaponType: number): [string, string] | null {
    const chr = (base: string, off: number) => String.fromCharCode(base.charCodeAt(0) + off)
    if (weaponType < 0 || weaponType >= 11) {
        return null
    }
    if (animation >= 38 && animation <= 47) {
        // ANIM_TAKE_OUT..ANIM_FIRE_CONTINUOUS
        if (weaponType === 0) {
            return null
        }
        return [chr('d', weaponType - 1), chr('c', animation - 38)]
    }
    if (animation === 36) {
        return ['c', 'h']
    } // ANIM_PRONE_TO_STANDING
    if (animation === 37) {
        return ['c', 'j']
    } // ANIM_BACK_TO_STANDING
    if (animation === 64) {
        return ['n', 'a']
    } // ANIM_CALLED_SHOT_PIC
    if (animation >= 48) {
        return ['r', chr('a', animation - 48)]
    } // FIRST_SF_DEATH_ANIM
    if (animation >= 20) {
        return ['b', chr('a', animation - 20)]
    } // FIRST_KNOCKDOWN_AND_DEATH_ANIM
    if (animation === 18) {
        // ANIM_THROW_ANIM
        if (weaponType === 1) {
            return ['d', 'm']
        } // knife
        if (weaponType === 4) {
            return ['g', 'm']
        } // spear
        return ['a', 's']
    }
    if (animation === 13)
    // ANIM_DODGE_ANIM
    {
        return weaponType <= 0 ? ['a', 'n'] : [chr('d', weaponType - 1), 'e']
    }
    const animCode = chr('a', animation)
    if (animation <= 1 && weaponType > 0) {
        return [chr('d', weaponType - 1), animCode]
    }
    return ['a', animCode]
}

// CE art.cc artCritterFidShouldRun: critters.lst's third column (a line without an alias
// runs) — the AI runs only critters it marks (combat_ai.cc:2424), ART-02
const shouldRunCache = new Map<string, boolean>()
export function critterArtShouldRun(art: string): boolean {
    const base = (art.split('/').pop() ?? '').slice(0, 6).toLowerCase()
    let run = shouldRunCache.get(base)
    if (run === undefined) {
        run = true
        for (let i = 1, e; (e = getLstJson('art/critters/critters', i)) !== null; i++) {
            if (e?.frm?.toLowerCase() === base) {
                run = e.walk === undefined || (e.run ?? 0) !== 0
                break
            }
        }
        shouldRunCache.set(base, run)
    }
    return run
}

// The critters.lst index of a critter art path's base (hmwarraa → hmwarr): CE keeps it in the fid
// (FID & 0xfff); DH2's dude has an art path only. 0 when not listed.
const artIndexCache = new Map<string, number>()
export function critterArtIndex(art: string): number {
    const base = (art.split('/').pop() ?? '').slice(0, 6).toLowerCase()
    let idx = artIndexCache.get(base)
    if (idx === undefined) {
        idx = 0
        for (let i = 1, e; (e = getLstJson('art/critters/critters', i)) !== null; i++) {
            if (e?.frm?.toLowerCase() === base) {
                idx = i
                break
            }
        }
        artIndexCache.set(base, idx)
    }
    return idx
}

// CE art.cc artAliasFid: the art base (art/critters/<name>) an aliased animation (electrify, burned /
// electrified to nothing, fire dance, the called-shot picture) is drawn from — the critters.lst alias
// of the critter's line, a line without one the tribal male's (artInit). npm run deathcheck.
export function critterAliasBase(base: string): string {
    const entry = getLstJson('art/critters/critters', critterArtIndex(base))
    const alias = typeof entry?.walk === 'number' ? entry.walk : critterArtIndex('hmwarr')
    const frm = getLstJson('art/critters/critters', alias)?.frm
    return frm ? 'art/critters/' + frm.toLowerCase() : base
}

// Port of CE art.cc:615 artBuildFilePath() for OBJ_TYPE_CRITTER (without extension).
// Previously threw "reindex(?)" / "0x14" etc. for death, dodge and throw animations.
function getCritterArtPath(frmPID: number) {
    dbg('object', 'FRM PID: ' + frmPID)
    let idx = frmPID & 0x00000fff
    const weaponType = (frmPID & 0x0000f000) >> 12
    const anim = (frmPID & 0x00ff0000) >> 16

    if (ALIASED_CRITTER_ANIMS.includes(anim)) {
        const alias = getLstJson('art/critters/critters', idx)?.walk
        if (typeof alias === 'number' && alias > 0) {
            idx = alias
        } else {
            // CE art.cc artInit: a line with no alias falls back to _art_vault_guy_num — the
            // tribal male (hmwarr), ART-01
            for (let i = 1, e; (e = getLstJson('art/critters/critters', i)) !== null; i++) {
                if (e.frm?.toLowerCase() === 'hmwarr') {
                    idx = i
                    break
                }
            }
        }
    }

    const code = artGetCode(anim, weaponType)
    if (code === null) {
        throw new Error(`getCritterArtPath: no art code for anim=${anim} weapon=${weaponType}`)
    }

    return 'art/critters/' + getLstJson('art/critters/critters', idx)!.frm.toLowerCase() + code[0] + code[1]
}

export function lookupInterfaceArt(idx: number) {
    return 'art/intrface/' + getLstJson('art/intrface/intrface', idx)!.toLowerCase()
}

export function lookupArt(frmPID: number) {
    const type = getPROType(frmPID)
    const pidID = frmPID & 0xffff

    if (type === 'critters') {
        return getCritterArtPath(frmPID)
    }

    const lsts: { [lst: string]: string } = {
        items: 'art/items/items',
        scenery: 'art/scenery/scenery',
        walls: 'art/walls/walls',
        tiles: 'art/tiles/tiles',
        misc: 'art/misc/misc',
    }
    const path = 'art/' + type + '/' + getLstJson(lsts[type], pidID)!

    return path.toLowerCase()
}
