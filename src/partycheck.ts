// The companion checker's in-page half (tools/partycheck.mjs): a party of companions from party.txt
// with a given level-up state goes through a run of PC level-ups (Party.incLevels, CE
// party_member.cc _partyMemberIncLevels → _partyMemberCopyLevelInfo), the random generator seeded
// per case; each member's level-up state, SPECIAL, skills and HP are reported. Also the options
// party.txt allows each companion (partyMemberSupports, CE partyMemberSupportsDisposition / …).
// The CE reference is in tools/partycheck.mjs. The party and the dude's level are put back.
import { world } from './state/world.js'
import { Critter } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { Party, partyMemberSupports, PartyMemberLevelUpInfo } from './party.js'
import { randomBetween, randomSeedExact } from './random.js'
import { SKILL_NAMES } from './skills.js'

export interface PartyCase {
    seed: number
    members: { pid: number; index: number; info: PartyMemberLevelUpInfo }[] // index: party.txt's
    pcLevel: number // before the first level-up
    levelUps: number
}

export interface PartyMemberState {
    info: PartyMemberLevelUpInfo
    special: number[] // getStat STR … LUK
    skills: number[] // getSkill, SKILL_NAMES order
    hp: number
    maxHp: number
}

export interface PartyResult {
    case: number
    error?: string
    before?: PartyMemberState[]
    after?: PartyMemberState[]
}

const SPECIAL = ['STR', 'PER', 'END', 'CHA', 'INT', 'AGI', 'LUK']

function state(c: Critter, party: Party, index: number): PartyMemberState {
    const info = { ...(party.levelUpInfo[index] ?? { level: 0, numLevelUps: 0, isEarly: 0 }) }
    if (c.type !== 'critter') {
        return { info, special: [], skills: [], hp: 0, maxHp: 0 } // the car trunk (party.txt member 25)
    }
    return {
        info,
        special: SPECIAL.map((s) => c.getStat(s)),
        skills: SKILL_NAMES.map((s) => c.getSkill(s)),
        hp: c.getStat('HP'),
        maxHp: c.getStat('Max HP'),
    }
}

export function partyTry(cases: PartyCase[]): PartyResult[] {
    const p = world.player!
    const keepLevel = p.stats.getBase('Level')
    const out: PartyResult[] = []
    try {
        cases.forEach((c, i) => {
            try {
                const party = new Party()
                const members = c.members.map((m) => {
                    const critter = createObjectWithPID(m.pid) as Critter
                    party.party.push(critter)
                    party.levelUpInfo[m.index] = { ...m.info }
                    return critter
                })
                const before = members.map((m, k) => state(m, party, c.members[k].index))
                randomSeedExact(c.seed)
                randomBetween(0, 100) // the first draw after a seed is always 0..9: discarded (tools/combatcheck.mjs seeded)
                for (let k = 1; k <= c.levelUps; k++) {
                    p.stats.setBase('Level', c.pcLevel + k)
                    party.incLevels()
                }
                out.push({
                    case: i,
                    before,
                    after: members.map((m, k) => state(m, party, c.members[k].index)),
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        p.stats.setBase('Level', keepLevel)
    }
    return out
}

/** partyMemberSupports for every option of every party.txt key, per companion pid. */
export function partySupports(
    pids: number[],
    options: Record<string, string[]>,
): Record<number, Record<string, string[]>> {
    const out: Record<number, Record<string, string[]>> = {}
    for (const pid of pids) {
        const c = { pid } as unknown as Critter
        out[pid] = Object.fromEntries(
            Object.entries(options).map(([key, values]) => [key, values.filter((v) => partyMemberSupports(c, key, v))]),
        )
    }
    return out
}
