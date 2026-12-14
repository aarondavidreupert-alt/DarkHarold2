/*
Copyright 2015 darkf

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

import { addFloatMessage } from './floatText.js'
import { world } from './state/world.js'
import { dbg } from './logger.js'
import { Critter, deserializeObj, SerializedObj } from './object.js'
import { arrayIncludes, arrayRemove, getFileText, getMessage, getRandomInt, parseIni } from './util.js'
import { SkillSet } from './char.js'
import { loadPRO } from './pro.js'
import { fo1Rules } from './rules/ruleSet.js'
import { uiLog } from './messageLog.js'
import * as Scripting from './scripting.js'
import * as Events from './events.js'
import { AiPacket, Disposition, findCompanionPacketForDisposition, getAiPacket } from './aiPackets.js'

// Party member system for DarkFO

// CE ref: party_member.cc PartyMemberDescription (level fields) — parsed from
// data/data/party.txt `[Party Member N]` sections. N is CE's member index.
interface PartyMemberLevelDesc {
    index: number
    pid: number
    levelMinimum: number
    levelUpEvery: number
    levelPids: number[]
    // CE partyMembersInit: the dispositions / Custom values party.txt allows (option tokens)
    options: { [iniKey: string]: Set<string> }
}

const PARTY_OPTION_KEYS = [
    'disposition',
    'area_attack_mode',
    'run_away_mode',
    'best_weapon',
    'distance',
    'attack_who',
    'chem_use',
]

// CE ref: party_member.cc:61 PartyMemberLevelUpInfo
export interface PartyMemberLevelUpInfo {
    level: number // party member level
    numLevelUps: number // PC level-ups observed with this member in the party
    isEarly: number // last level-up came early via the probability roll
}

const PARTY_MEMBER_MAX_LEVEL = 6 // CE party_member.cc:45 (SFALL fix: was 5)

let partyDescs: PartyMemberLevelDesc[] | null = null

function loadPartyDescs(): PartyMemberLevelDesc[] {
    if (partyDescs) {
        return partyDescs
    }
    partyDescs = []
    // rules_party=fo1: Fallout 1 has no party.txt (fallout1-ce party.cc: no level-up info, no
    // combat-control options) — none read, nothing missing
    if (fo1Rules('party')) {
        return partyDescs
    }
    try {
        const ini = parseIni(getFileText('data/data/party.txt'))
        for (const section of Object.keys(ini)) {
            const m = section.match(/^Party Member (\d+)$/)
            if (!m) {
                continue
            }
            const sec = ini[section]
            const levelPids = String(sec.level_pids ?? '-1')
                .split(',')
                .map((x: string) => parseInt(x.trim(), 10))
                .filter((x: number) => !isNaN(x) && x !== -1)
                .slice(0, PARTY_MEMBER_MAX_LEVEL)
            partyDescs.push({
                index: parseInt(m[1], 10),
                pid: parseInt(sec.party_member_pid, 10),
                levelMinimum: parseInt(sec.level_minimum ?? '0', 10) || 0,
                levelUpEvery: parseInt(sec.level_up_every ?? '0', 10) || 0,
                levelPids,
                options: Object.fromEntries(
                    PARTY_OPTION_KEYS.map((k) => [
                        k,
                        new Set(
                            String(sec[k] ?? '')
                                .split(',')
                                .map((x: string) => x.trim())
                                .filter((x: string) => x),
                        ),
                    ]),
                ),
            })
        }
    } catch (e) {
        dbg('party', `party.txt not loaded: ${e}`)
    }
    return partyDescs
}

// CE party_member.cc partyMemberSupportsDisposition / …AreaAttackMode / …RunAwayMode /
// …BestWeapon / …Distance / …AttackWho / …ChemUse: whether party.txt lists the value for
// this companion (a critter party.txt doesn't know allows everything).
export function partyMemberSupports(critter: Critter, iniKey: string, value: string): boolean {
    const desc = loadPartyDescs().find((d) => d.pid === critter.pid)
    if (!desc) {
        return true
    }
    return desc.options[iniKey]?.has(value) ?? true
}

// CE party_member.cc gPartyMemberPids — the critters party.txt lists (possible companions).
export function isPartyMemberPid(pid: number): boolean {
    return loadPartyDescs().some((d) => d.pid === pid)
}

export class Party {
    // party members
    party: Critter[] = []

    // CE ref: party_member.cc:61 _partyMemberLevelUpInfoList, keyed by party.txt index.
    levelUpInfo: { [memberIndex: number]: PartyMemberLevelUpInfo } = {}

    // CE ref: party_member.cc:375 partyMemberAdd. CE has NO engine-side follower
    // cap — the CHA-based limit lives in the scripts (party.h macros), which already
    // check it (incl. Magnetic Personality) before calling party_add. The old DH2 cap
    // here could veto a recruit the script had approved. CE only rejects duplicates
    // (same object or same pid) and a hard table limit.
    addPartyMember(obj: Critter) {
        if (this.party.some((m) => m === obj || m.pid === obj.pid)) {
            return
        }
        if (this.party.length >= loadPartyDescs().length + 20) {
            return
        }
        dbg('party', `party member ${obj.name ?? obj.pid} added`)
        this.party.push(obj)
        // CE: critterSetTeam(object, 0) — party members join the player's team.
        const player = world.player as Critter | null
        if (player) {
            obj.teamNum = player.teamNum
        }
        // CE partyMemberAdd: queueRemoveEventsByType(object, EVENT_TYPE_SCRIPT) — the recruit's
        // pending script timers are dropped
        const list = Scripting.timeEventList
        for (let i = list.length - 1; i >= 0; i--) {
            if (list[i].obj === obj && list[i].script) {
                list.splice(i, 1)
            }
        }
        Events.emit('partyChanged', { obj }) // CE partyMemberAdd → _gdialogUpdatePartyStatus
    }

    // CE ref: party_member.cc:1454 _partyMemberIncLevels — called once per PC level-up
    // (stat.cc:789). Each member with level data advances on every `level_up_every`th
    // PC level, or earlier with probability 100*levelMod/level_up_every (then skips
    // until the cycle completes).
    incLevels(): void {
        const player = world.player as Critter | null
        // rules_party=fo1: fallout1-ce stat_pc_add_experience levels no companion up
        if (!player || fo1Rules('party')) {
            return
        }
        const pcLevel = player.getStat('Level')
        for (const obj of this.party) {
            if (obj.type !== 'critter') {
                continue
            }
            const desc = loadPartyDescs().find((d) => d.pid === obj.pid)
            if (!desc || desc.levelUpEvery === 0) {
                continue
            }
            if (pcLevel < desc.levelMinimum) {
                continue
            }
            const info = (this.levelUpInfo[desc.index] ??= { level: 0, numLevelUps: 0, isEarly: 0 })
            if (info.level >= desc.levelPids.length) {
                continue
            }

            info.numLevelUps++
            const levelMod = info.numLevelUps % desc.levelUpEvery
            if (info.isEarly !== 0) {
                if (levelMod === 0) {
                    info.isEarly = 0
                }
                continue
            }
            if (levelMod !== 0 && getRandomInt(0, 100) > Math.trunc((100 * levelMod) / desc.levelUpEvery)) {
                continue
            }

            info.level++
            if (levelMod !== 0) {
                info.isEarly = 1
            }
            // CE indexes level_pids by the new level (level_pids[0] is the base form).
            // A stage that does not load (level_pids[level_pids_num], the last step) ends the whole
            // call, as CE's `return -1`: the members after this one miss this PC level (AG25).
            if (!copyLevelInfo(obj, desc.levelPids[info.level])) {
                return
            }

            const name = obj.name ?? ''
            const fmt = getMessage('misc', 9000) // "%s has gained in some abilities."
            if (fmt) {
                uiLog(fmt.replace('%s', name))
            }
            const individual = getMessage('misc', 9000 + 10 * desc.index + info.level - 1)
            if (individual) {
                addFloatMessage({
                    msg: individual.replace('%s', name),
                    obj,
                    startTime: window.performance.now(),
                    color: 'white',
                })
            }
            dbg('party', `${name} reached party level ${info.level}`)
        }
    }

    // Remove a party member without destroying them — they remain on the map as
    // a normal NPC. CE ref: party.cc partyMemberRemove. Use this for dialogue
    // "leave my party" hooks.
    dismissPartyMember(obj: Critter): boolean {
        if (!arrayIncludes(this.party, obj)) {
            return false
        }
        arrayRemove(this.party, obj)
        return true
    }

    removePartyMember(obj: Critter) {
        dbg('party', `party member ${obj.name ?? obj.pid} removed`)
        if (!arrayRemove(this.party, obj)) {
            throw Error('Could not remove party member')
        }
        Events.emit('partyChanged', { obj }) // CE partyMemberRemove → _gdialogUpdatePartyStatus
    }

    getPartyMembers(): Critter[] {
        return this.party
    }

    getPartyMembersAndPlayer(): Critter[] {
        return [<Critter>world.player].concat(this.party)
    }

    isPartyMember(obj: Critter) {
        return arrayIncludes(this.party, obj)
    }

    getPartyMemberByPID(pid: number) {
        return this.party.find((obj) => obj.pid === pid) || null
    }

    serialize(): SerializedObj[] {
        return this.party.map((obj) => obj.serialize())
    }

    serializeLevels(): { [memberIndex: number]: PartyMemberLevelUpInfo } {
        return JSON.parse(JSON.stringify(this.levelUpInfo))
    }

    deserializeLevels(data: { [memberIndex: number]: PartyMemberLevelUpInfo } | undefined): void {
        this.levelUpInfo = data ? JSON.parse(JSON.stringify(data)) : {}
    }

    deserialize(objs: SerializedObj[]): void {
        this.party.length = 0
        for (const obj of objs) {
            const member = <Critter>deserializeObj(obj)
            if (!member.dead) {
                this.party.push(member)
            } // saves from before critterKill removed the dead
        }
    }
}

// CE ref: party_member.cc:1563 _partyMemberCopyLevelInfo — the member takes the
// SPECIAL (base + bonus) and skills of the next-stage proto and is healed to the
// new max HP; equipped armor/weapon stay equipped.
function copyLevelInfo(critter: Critter, stagePid: number | undefined): boolean {
    if (stagePid === undefined || stagePid === -1) {
        return false
    }
    const stage = loadPRO(stagePid, stagePid & 0xffff)
    if (!stage?.extra?.baseStats) {
        return false
    }
    const special = ['STR', 'PER', 'END', 'CHA', 'INT', 'AGI', 'LUK']
    for (const s of special) {
        const key = s === 'CHA' ? 'CHR' : s // proto/pro.json's name (AG24)
        const base = stage.extra.baseStats[key as keyof typeof stage.extra.baseStats] ?? 0
        const bonus = stage.extra.bonusStats?.[key as keyof typeof stage.extra.baseStats] ?? 0
        critter.stats.setBase(s, base + bonus)
    }
    // CE copies only SPECIAL (0-6) and skills; Max HP isn't copied (the arrays are
    // assigned directly, so critterUpdateDerivedStats never runs).
    const tagged = critter.skills?.tagged ?? []
    const points = critter.skills?.skillPoints ?? 0
    const skills = SkillSet.fromPro(stage.extra.skills)
    skills.tagged = tagged
    skills.skillPoints = points
    critter.skills = skills
    critter.stats.setBase('HP', critter.getStat('Max HP'))
    return true
}

// ── Companion behavior control (party member control/customization screens) ──
//
// CE ref: game_dialog.cc partyMemberControlWindowInit/partyMemberCustomization-
// WindowInit — the in-game "control" panel (5 disposition presets: Berserk,
// Aggressive, Defensive, Coward, Custom) and the 6-category "custom" sub-screen
// (area_attack_mode, run_away_mode, best_weapon, distance, attack_who, chem_use).
// See wiki/companion_party.md §8 for the full verified mechanics writeup.

/**
 * Switch a companion to a named disposition preset (Berserk/Aggressive/
 * Defensive/Coward) or to 'custom' (opens the door for per-field overrides
 * via setCompanionCustomSetting). Returns false if this companion has no
 * disposition-variant packets authored in ai.txt at all (ordinary NPCs
 * promoted to the party via scripts rather than scripted as companions).
 * CE ref: combat_ai.cc:903 aiSetDisposition.
 */
export function setCompanionDisposition(critter: Critter, disposition: Disposition): boolean {
    const currentPacket = critter.ai?.packet ?? getAiPacket(critter.aiNum)
    const newPacket = findCompanionPacketForDisposition(currentPacket, disposition)
    if (!newPacket) {
        return false
    }

    critter.aiNum = newPacket.packetNum

    // A named preset uses its authored values as-is; the Custom settings stay for a later switch
    // back (CE aiSet* writes them into the CUSTOM packet itself, which aiSave keeps). The AI
    // applies them only while the custom packet is in use (customOverridesFor).
    if (critter.ai) {
        critter.ai.packet =
            disposition === 'custom' && critter.customAiOverrides
                ? { ...newPacket, ...critter.customAiOverrides }
                : newPacket
    }

    return true
}

export type CustomAiCategory = 'areaAttackMode' | 'runAwayMode' | 'bestWeapon' | 'distance' | 'attackWho' | 'chemUse'

/**
 * Apply one field override from the 6-category Custom screen. Switches the
 * companion onto its 'custom' packet first if it isn't already there.
 * Overrides are stored on Critter.customAiOverrides (persisted with the
 * save — see SERIALIZED_CRITTER_PROPS) and merged onto the base packet by
 * AI's constructor, so they survive AI re-creation across combats.
 * Returns false if this companion has no 'custom' packet authored in ai.txt.
 */
export function setCompanionCustomSetting<K extends CustomAiCategory>(
    critter: Critter,
    category: K,
    value: AiPacket[K],
): boolean {
    let packet = critter.ai?.packet ?? getAiPacket(critter.aiNum)
    if (packet.disposition !== 'custom') {
        const customPacket = findCompanionPacketForDisposition(packet, 'custom')
        if (!customPacket) {
            return false
        }
        critter.aiNum = customPacket.packetNum
        packet = customPacket
    }

    critter.customAiOverrides = { ...critter.customAiOverrides, [category]: value }
    if (critter.ai) {
        critter.ai.packet = { ...packet, ...critter.customAiOverrides }
    }

    return true
}

/** Read the companion's currently-effective AI packet (base + custom overrides
 *  merged), for UI display purposes — mirrors the merge AI's constructor does. */
export function getCompanionEffectivePacket(critter: Critter): AiPacket {
    const base = critter.ai?.packet ?? getAiPacket(critter.aiNum)
    const custom = customOverridesFor(critter, base)
    return custom ? { ...base, ...custom } : base
}

/** The companion's Custom settings, when its packet is the custom one (PTY-06). */
function customOverridesFor(critter: Critter, packet: AiPacket): Partial<AiPacket> | null {
    return packet.disposition === 'custom' ? critter.customAiOverrides : null
}

// the one party (CE gPartyMembers); set here, not in globalState.ts, so that module stays a leaf
world.gParty = new Party()
