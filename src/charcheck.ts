// The character creation checker's in-page half (tools/charcheck.mjs, npm run charcheck). DH2 test
// tooling, no CE counterpart; installed with dh2check (src/autocheck.ts).
//
// Every case makes a new character on a fresh Player (CE _ResetPlayer: nothing of the dude before
// is left), set as world.player for the case:
//   - gcd: a premade/*.gcd file read by parseGcd and applied as the character selector does
//     (uiCharSelect applyToPlayer; CE character_selector.cc characterSelectorWindowRefresh →
//     proto.cc _proto_dude_init → critter.cc gcdLoad);
//   - build: what the character creator's DONE hands over (SPECIAL, traits, tagged skills, name,
//     age, sex; CE character_editor.cc characterEditorShow in creation mode) through
//     Player.applyCreationStats.
// Reported: every CE stat 0..35 DH2 has (getStat; STAT_UNARMED_DAMAGE has no DH2 stat), level,
// experience, karma, unspent skill points, perks, name, gender, the tagged skills, the traits and
// the game time (CE critterGetStat adds its years to the age).
import { world } from './state/world.js'
import { Player } from './player.js'
import { StatSet, SkillSet } from './char.js'
import { parseGcd } from './premade.js'
import { STATS } from './uiCharacter.js'
import { STAT_NAME_BY_ID } from './statIds.js'
import { getFileBinarySync } from './util.js'

export interface CharCase {
    kind: 'gcd' | 'build'
    file: string // gcd: premade/<file>.gcd
    special: number[] // build: the seven base values the creator ends with (before trait modifiers)
    traits: string[]
    tagged: string[]
    name: string
    age: number
    sex: 'Male' | 'Female'
}

export interface CharResult {
    case: number
    error?: string
    stats?: Record<string, number> // by CE stat id
    level?: number
    experience?: number
    karma?: number
    skillPoints?: number
    perks?: number
    name?: string
    gender?: string
    tagged?: string[]
    traits?: string[]
    ticks?: number
}

export function charTry(cases: CharCase[]): CharResult[] {
    const real = world.player
    const out: CharResult[] = []
    try {
        for (let i = 0; i < cases.length; i++) {
            const c = cases[i]!
            try {
                // the new game's dude (gameReset.ts → resetForNewGame; CE _ResetPlayer, _inven_reset_dude)
                const p = new Player()
                p.resetForNewGame()
                world.player = p
                const stats = new StatSet()
                const skills = new SkillSet()
                if (c.kind === 'gcd') {
                    // as uiCharSelect applyToPlayer
                    const g = parseGcd(getFileBinarySync(`data/premade/${c.file}.gcd`))
                    for (const s of STATS) {
                        stats.setBase(s, g.special[s]!)
                    }
                    for (const t of g.tagged) {
                        skills.tag(t)
                    }
                    p.applyCreationStats(stats, skills, g.name, g.age, g.sex, g.traits)
                } else {
                    STATS.forEach((s, k) => stats.setBase(s, c.special[k]!))
                    for (const t of c.tagged) {
                        skills.tag(t)
                    }
                    p.applyCreationStats(stats, skills, c.name, c.age, c.sex, c.traits.slice())
                }
                const r: CharResult = { case: i, stats: {} }
                STAT_NAME_BY_ID.forEach((name, id) => {
                    if (name && id <= 35) {
                        r.stats![id] = p.getStat(name)
                    }
                })
                r.level = p.getStat('Level')
                r.experience = p.getStat('Experience')
                r.karma = p.getStat('Karma')
                r.skillPoints = p.skills.skillPoints
                r.perks = p.perks.length
                r.name = p.name
                r.gender = p.gender
                r.tagged = p.skills.tagged.slice()
                r.traits = (p.traits ?? []).slice()
                r.ticks = world.gameTickTime
                out.push(r)
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            } finally {
                world.player = real
            }
        }
    } finally {
        world.player = real
    }
    return out
}
