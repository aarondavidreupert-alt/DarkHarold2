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

import { perkNameById } from './perks.js'
import { SkillSet, StatSet } from './char.js'
import { dbg } from './logger.js'
import { getMessage } from './util.js'
import * as Events from './events.js'
import { Point } from './geometry.js'
import { world } from './state/world.js'
import { services } from './state/services.js'
import { Critter, createObjectWithPID, Obj, WeaponObj } from './object.js'
import { centerCamera } from './renderer.js'
import { fromTileNum } from './tile.js'
import { MapTransition, transitionPlan } from './mapTransition.js'
import { drawHP, updateIndicatorBar } from './hudRefresh.js'
import { uiWorldMap } from './ui.js'
import { uiLog } from './messageLog.js'
import { isDh1 } from './gameProfile.js'
import { fo1Rules } from './rules/ruleSet.js'
import { F1_LEVEL_MAX, F1_PERKS_MAX, f1NightPersonModifier, f1SkillPointsAfterLevel } from './rules/fo1/character.js'
import { getHourMilitary } from './gametime.js'

/** The level cap: CE 99; rules_character=fo1: fallout1-ce PC_LEVEL_MAX 21. */
export function levelMax(): number {
    return fo1Rules('character') ? F1_LEVEL_MAX : 99
}

// Contains the Player class and relevant initialization logic

// CE proto.cc _proto_dude_init: the dude proto has DR EMP 100
const newPlayerStats = () => new StatSet({ AGI: 8, INT: 8, STR: 8, CHA: 8, HP: 100, 'DR EMP': 100 })
const newPlayerSkills = () => new SkillSet(undefined, undefined, 10) // Start off with 10 skill points

export class Player extends Critter {
    name = 'Player'

    // CE ref: proto.cc _proto_dude_init → _obj_inven_free — a new game's dude has an
    // empty inventory and nothing equipped (the debug kit above is for ?<map> starts);
    // anything the Chosen One carries is given by the game's scripts.
    // CE ref: game.cc gameReset — statsReset / skillsReset / perksReset / traitsReset /
    // critterReset / _inven_reset_dude for the dude: the next character starts from a
    // clean slate (no XP, perks, traits, conditions or items of the previous game).
    resetForNewGame(): void {
        this.stats = newPlayerStats()
        this.skills = newPlayerSkills()
        this.perks = []
        this.traits = []
        this.pendingPerkPick = false
        this.levelUpAvailable = false
        this._script = undefined // a new obj_dude at the next map entry (Scripting.ensureDudeScript)
        if (this.dead) {
            this.anim = 'idle'
            this.frame = 0
        }
        this.dead = false
        this.crippledLeftArm = this.crippledRightArm = false
        this.crippledLeftLeg = this.crippledRightLeg = false
        this.isBlinded = false
        this.poisonLevel = 0
        this.radiationLevel = 0
        this.radiated = false
        this.addictions = []
        this.addictedState = false
        this.injuryFlags = 0 // CE combat.results (cripples, blind, knocked out/down)
        this.isSneaking = false
        this.sneakWorking = false
        this.stealthActive = false
        // CE object.cc objectsInit: gDude->flags |= OBJECT_LIGHT_THRU (his body casts no light shadow)
        this.flags = ((this.flags ?? 0) | 0x20000000) >>> 0
        this.resetInventoryForNewGame()
    }

    resetInventoryForNewGame(): void {
        this.inventory = []
        this.leftHand = undefined
        this.rightHand = undefined
        this.armor = null
        this.activeHand = 'leftHand'
        this.updateNativeLook()
    }

    // CE trait.cc traitsSetSelected (Mutate!). CE applies trait SPECIAL modifiers live
    // (traitGetStatModifier); DH2 keeps Gifted (+1 all), Bruiser (+2 ST) and Small Frame
    // (+1 AG) in the base, so they come off and go on here.
    setTraits(traits: string[]): void {
        const SPECIALS = ['STR', 'PER', 'END', 'CHA', 'INT', 'AGI', 'LUK']
        const special = (t: string[], sign: 1 | -1) => {
            if (t.includes('Gifted')) {
                for (const st of SPECIALS) {
                    this.stats.modifyBase(st, sign)
                }
            }
            if (t.includes('Bruiser')) {
                this.stats.modifyBase('STR', 2 * sign)
            }
            if (t.includes('Small Frame')) {
                this.stats.modifyBase('AGI', sign)
            }
        }
        special(this.traits ?? [], -1)
        this.traits = traits.slice(0, 2)
        special(this.traits, 1)
    }

    // CE ref: proto.cc:847 _proto_dude_update_gender — the unarmored look is tribal
    // (hmwarr / hfprim) until the VSUIT movie has been seen, then the vault jumpsuit
    // (hmjmps / hfjmps), by gender. With armor on, only the look to restore changes.
    updateNativeLook(): void {
        const MOVIE_VSUIT = 3 // gameMovie.ts
        const female = this.gender === 'female'
        // DH1: fallout1-ce proto.cc proto_dude_update_gender — always the vault jumpsuit
        // (art_vault_person_nums)
        const vaultSuit = isDh1() || world.seenMovies?.has(MOVIE_VSUIT)
        const look = vaultSuit ? (female ? 'hfjmps' : 'hmjmps') : female ? 'hfprim' : 'hmwarr'
        const art = 'art/critters/' + look + 'aa'
        const self = this as any
        if (this.armor) {
            self._baseArt = art
        } else {
            this.art = art
            self._baseArt = null
            this.setIdleArt() // CE keeps the fid's weapon code: stand with the weapon in hand
        }
    }

    // CE ref: stat.cc critterGetStat → trait.cc traitGetStatModifier for the dude.
    // The SPECIAL parts (Gifted, Bruiser STR, Small Frame AGI) are baked into the
    // base stats at creation (applyCreationStats); the derived ones apply here.
    getStat(stat: string): number {
        let value = super.getStat(stat)
        const t = this.traits ?? []
        const perk = (id: number) => {
            const n = perkNameById(id)
            return !!n && this.perks.includes(n)
        }
        // CE critterGetStat (critter == gDude): the live perk modifiers. (Gain <SPECIAL>
        // raises the base when taken — perkApplyEffect — so the derived stats follow.)
        switch (stat) {
            case 'STR':
                // PERK_ADRENALINE_RUSH: +1 below half HP
                if (perk(79) && this.getStat('HP') < Math.trunc(this.getStat('Max HP') / 2)) {
                    value = Math.min(10, value + 1)
                }
                break
            case 'CHA': {
                // PROTO_ID_MIRRORED_SHADES in either hand: +1
                const shades = this.leftHand?.pid === 433 || this.rightHand?.pid === 433
                if (shades) {
                    value = Math.min(10, value + 1)
                }
                break
            }
            case 'Max HP':
                if (perk(108)) {
                    value += 2
                } // PERK_ALCOHOL_RAISED_HIT_POINTS
                if (perk(109)) {
                    value += 4
                } // _II
                if (perk(110)) {
                    value -= 2
                } // PERK_ALCOHOL_LOWERED_HIT_POINTS
                if (perk(111)) {
                    value -= 4
                } // _II
                if (perk(112)) {
                    value += 2
                } // PERK_AUTODOC_RAISED_HIT_POINTS
                if (perk(113)) {
                    value += 4
                } // _II
                if (perk(114)) {
                    value -= 2
                } // PERK_AUTODOC_LOWERED_HIT_POINTS
                if (perk(115)) {
                    value -= 4
                } // _II
                break
            case 'DR Normal':
            case 'DR Explosive':
                if (perk(74)) {
                    value += 5
                } // PERK_DERMAL_IMPACT_ARMOR
                else if (perk(75)) {
                    value += 10
                } // PERK_DERMAL_IMPACT_ASSAULT_ENHANCEMENT
                break
            case 'DR Laser':
            case 'DR Fire':
            case 'DR Plasma':
                if (perk(76)) {
                    value += 5
                } // PERK_PHOENIX_ARMOR_IMPLANTS
                else if (perk(77)) {
                    value += 10
                } // PERK_PHOENIX_ASSAULT_ENHANCEMENT
                break
            case 'DR Radiation':
            case 'DR Poison':
                if (perk(78)) {
                    value += 10
                } // PERK_VAULT_CITY_INOCULATIONS
                break
        }
        const withTrait = (mod: number) => this.stats.clampStat(stat, this.stats.getUnclamped(stat) + mod)
        switch (stat) {
            // rules_character=fo1: fallout1-ce trait_adjust_stat, Night Person (live, by the hour)
            case 'PER':
            case 'INT':
                return fo1Rules('character') && t.includes('Night Person')
                    ? withTrait(f1NightPersonModifier(getHourMilitary()))
                    : value
            case 'AP':
                return Math.max(fo1Rules('character') ? 0 : 1, t.includes('Bruiser') ? value - 2 : value) // clamped like CE critterGetStat (fallout1-ce stat_data: from 0)
            case 'AC':
                // CE trait.cc: Kamikaze −critterGetBaseStat(AC) — the AG part; Dodger's bonus stays
                return t.includes('Kamikaze')
                    ? Math.max(0, value - (this.stats.get('AC') - this.stats.getBonus('AC')))
                    : value
            // CE critterGetStat: the trait's modifier comes before the stat's limits (a radiation
            // bonus far below 0 leaves Fast Metabolism's +2 nothing to add to)
            case 'Melee':
                return t.includes('Heavy Handed') ? withTrait(4) : value
            // CE trait.cc: Small Frame −10 × critterGetBaseStat(ST) — the raw base, without the
            // traits' own +ST (Bruiser +2, Gifted +1) or any bonus
            case 'Carry':
                return t.includes('Small Frame')
                    ? value -
                          10 *
                              (this.stats.getBase('STR') -
                                  (t.includes('Bruiser') ? 2 : 0) -
                                  (t.includes('Gifted') ? 1 : 0))
                    : value
            case 'Sequence':
                return t.includes('Kamikaze') ? withTrait(5) : value
            case 'Healing Rate':
                return t.includes('Fast Metabolism') ? withTrait(2) : value
            case 'Critical Chance':
                return t.includes('Finesse') ? withTrait(10) : value
            case 'Better Criticals':
                return t.includes('Heavy Handed') ? withTrait(-30) : value
            // CE trait.cc: Fast Metabolism −critterGetBaseStat (the 2·EN / 5·EN part only); Rad-X's
            // bonus and the Inoculations stay
            case 'DR Radiation':
            case 'DR Poison':
                return t.includes('Fast Metabolism')
                    ? Math.max(0, value - (this.stats.get(stat) - this.stats.getBonus(stat)))
                    : value
        }
        return value
    }

    isPlayer = true
    isSneaking = false
    // CE ref: critter.cc:149 _sneak_working — true when the last periodic sneak roll passed.
    // Set by the sneak-event timer in skillUse.ts. Used by isWithinPerception (÷4 path).
    sneakWorking = false
    art = 'art/critters/hmjmpsaa'

    stats = newPlayerStats()
    skills = newPlayerSkills()

    teamNum = 0

    position = { x: 94, y: 109 }
    orientation = 3
    gender = 'male'
    // the ?<map> shortcut's test kit (a new game resets it: resetInventoryForNewGame). F2 item
    // numbers — DH1 (Fallout 1's item list) starts the shortcut with none.
    leftHand?: WeaponObj = isDh1() ? undefined : <WeaponObj>createObjectWithPID(9) // 10mm SMG
    armor: Obj | null = null
    activeHand: 'leftHand' | 'rightHand' = 'leftHand'

    inventory = isDh1()
        ? []
        : [
              // Money
              createObjectWithPID(41).setAmount(5000),

              // Armor
              createObjectWithPID(2), // Leather Jacket
              createObjectWithPID(3), // Leather Armor
              createObjectWithPID(28), // Combat Armor

              // Weapons
              createObjectWithPID(9), // 10mm SMG       (ammo: 10mm JHP/AP)
              createObjectWithPID(15), // Hunting Rifle  (ammo: .223 FMJ)
              createObjectWithPID(23), // Laser Rifle    (ammo: Micro Fusion Cell)

              // Ammo
              createObjectWithPID(29).setAmount(10), // 10mm JHP (boxes)
              createObjectWithPID(34).setAmount(10), // .223 FMJ (boxes)
              createObjectWithPID(39).setAmount(10), // Micro Fusion Cell (PROTO_ID_MICRO_FUSION_CELL, boxes)

              // Drugs & chems
              createObjectWithPID(40).setAmount(5), // Stimpak
              createObjectWithPID(144).setAmount(2), // Super Stimpak
              createObjectWithPID(110).setAmount(3), // Psycho
              createObjectWithPID(87).setAmount(3), // Buffout
              createObjectWithPID(53).setAmount(3), // Mentats
              createObjectWithPID(259).setAmount(3), // Jet
              createObjectWithPID(48).setAmount(3), // Rad-Away
              createObjectWithPID(260), // Jet Antidote

              // Misc items
              (() => {
                  const o = createObjectWithPID(52)
                  o.miscCharges = 200
                  return o
              })(), // Geiger Counter I
              (() => {
                  const o = createObjectWithPID(54)
                  o.miscCharges = 50
                  return o
              })(), // Stealth Boy I
          ]

    lightRadius = 4
    lightIntensity = 65536

    traits: string[] = []

    toString() {
        return 'The Dude'
    }

    // FO2-CE ref: stat.cc pcGetExperienceForLevel()
    // XP required to *reach* a given level: level * (level - 1) / 2 * 1000
    static xpForLevel(level: number): number {
        return Math.floor((level * (level - 1)) / 2) * 1000
    }

    // CE stat.cc pcSetExperience (pcSetStat with less XP): the level follows the XP down, no
    // level-up pending, and the HP the lost levels gave come off (END / 2 + 2, + 4 per
    // Lifegiver rank, a level) — from the current and the maximum HP.
    setExperienceLower(xp: number): void {
        const oldLevel = this.stats.get('Level')
        this.stats.setBase('Experience', xp)
        if (fo1Rules('character')) {
            return // fallout1-ce stat.cc stat_pc_set: the experience only, the level stays
        }
        let level = 1
        do {
            level += 1
        } while (xp >= Player.xpForLevel(level) && level < levelMax())
        const newLevel = level - 1
        this.stats.setBase('Level', newLevel)
        this.levelUpAvailable = false
        const hpPerLevel =
            Math.trunc(this.stats.getBase('END') / 2) + 2 + 4 * this.perks.filter((p) => p === 'Lifegiver').length
        const deltaHp = (oldLevel - newLevel) * hpPerLevel
        this.stats.modifyBase('HP', -deltaHp)
        this.stats.modifyBase('Max HP', -deltaHp)
        drawHP(this.getStat('HP'))
    }

    addExperience(xp: number) {
        // CE ref: stat.cc:735 pcAddExperienceWithOptions — Swift Learner: +5% per rank.
        const swiftRanks = this.perks.filter((p) => p === 'Swift Learner').length
        xp += Math.trunc((swiftRanks * 5 * xp) / 100)
        this.stats.modifyBase('Experience', xp)

        // FO2-CE ref: stat.cc — loop handles gaining multiple levels at once
        const totalXP = this.stats.get('Experience')
        let currentLevel = this.stats.get('Level')

        // fallout1-ce stat_pc_add_experience: up to PC_LEVEL_MAX (levelMax)
        while (currentLevel < levelMax()) {
            const xpForNextLevel = Player.xpForLevel(currentLevel + 1)
            if (totalXP < xpForNextLevel) {
                break
            }

            this.stats.modifyBase('Level', 1)
            currentLevel++
            this.levelUpAvailable = true // CE stat.cc:764 DUDE_STATE_LEVEL_UP_AVAILABLE
            updateIndicatorBar() // CE dudeEnableState → indicatorBarRefresh: LEVEL lights at once

            services.audioEngine.playSfxByName('levelup')
            // CE stat.cc:757 — stat.msg 600 "You have gone up a level."
            const lvlMsg = getMessage('stat', 600)
            if (lvlMsg) {
                uiLog(lvlMsg)
            }

            // (the skill points and the free perk come when the character screen opens:
            // editorUpdateLevel)

            // CE stat.cc pcAddExperienceWithOptions — HP per level: base END (with traits,
            // not drugs) / 2 + 2, + 4 per Lifegiver rank
            let hpGain = Math.floor(this.stats.getBase('END') / 2) + 2
            hpGain += this.perks.filter((p) => p === 'Lifegiver').length * 4 // CE: perkGetRank(LIFEGIVER) * 4
            this.stats.modifyBase('Max HP', hpGain)
            this.stats.modifyBase('HP', hpGain)

            dbg('object', `Level up! Now level ${currentLevel}. Gained ${hpGain} HP.`)

            // CE ref: stat.cc:789 — party members may level with the player.
            world.gParty?.incLevels()
        }
    }

    // CE character_editor.cc gCharacterEditorLastLevel: the level the character screen last
    // saw (saved with the game)
    editorLastLevel = 1

    // CE characterEditorUpdateLevel, when the character screen opens (not in creation): for
    // each level since the last opening, 5 + 2 × base INT (with traits, not drugs) + 2 per
    // Educated rank + 5 with Skilled, − 5 with Gifted, the unspent total within 0..99; and
    // a free perk every 3rd level (4th with Skilled) while fewer than 37 perks are taken.
    // True when the level changed.
    editorUpdateLevel(): boolean {
        const level = this.stats.getBase('Level')
        if (level === this.editorLastLevel || level > levelMax()) {
            return false
        }
        if (fo1Rules('character')) {
            // fallout1-ce editor.cc UpdateLevel
            for (let next = this.editorLastLevel + 1; next <= level; next++) {
                this.skills.skillPoints = f1SkillPointsAfterLevel(
                    this.skills.skillPoints,
                    this.stats.getBase('INT'),
                    this.perks.filter((p) => p === 'Educated').length,
                    this.traits.includes('Gifted'),
                )
                if (new Set(this.perks).size < F1_PERKS_MAX && next % (this.traits.includes('Skilled') ? 4 : 3) === 0) {
                    this.pendingPerkPick = true
                }
            }
            this.editorLastLevel = level
            return true
        }
        for (let next = this.editorLastLevel + 1; next <= level; next++) {
            let sp = this.skills.skillPoints + 5 + 2 * this.stats.getBase('INT')
            sp += 2 * this.perks.filter((p) => p === 'Educated').length
            if (this.traits.includes('Skilled')) {
                sp += 5
            }
            if (this.traits.includes('Gifted')) {
                sp = Math.max(0, sp - 5)
            }
            this.skills.skillPoints = Math.min(99, sp)
            if (new Set(this.perks).size < 37 && next % (this.traits.includes('Skilled') ? 4 : 3) === 0) {
                this.pendingPerkPick = true
            }
        }
        this.editorLastLevel = level
        return true
    }

    // Set to true when a perk pick is available (at character screen)
    pendingPerkPick = false
    // CE DUDE_STATE_LEVEL_UP_AVAILABLE: the LEVEL indicator, set on a level-up and cleared
    // when the character screen opens
    levelUpAvailable = false

    // FO2-CE ref: editor.cc editorRun() — apply character-creation choices to player.
    // Called by showCharacterCreator() DONE handler after validation passes.
    applyCreationStats(
        stats: StatSet,
        skills: SkillSet,
        name: string,
        age: number,
        sex: 'Male' | 'Female',
        traits: string[],
    ): void {
        const SPECIALS = ['STR', 'PER', 'END', 'CHA', 'INT', 'AGI', 'LUK']

        // Apply chosen SPECIAL bases
        for (const s of SPECIALS) {
            this.stats.setBase(s, stats.getBase(s))
        }

        // Apply trait SPECIAL modifiers (FO2-CE ref: trait.cc)
        this.traits = traits
        if (traits.includes('Gifted')) {
            for (const s of SPECIALS) {
                this.stats.modifyBase(s, 1)
            }
        }
        if (traits.includes('Bruiser')) {
            this.stats.modifyBase('STR', 2)
        }
        if (traits.includes('Small Frame')) {
            this.stats.modifyBase('AGI', 1)
        }

        // No clamp here: CE keeps the base and the trait part apart, and only the total is
        // capped at 10 (StatSet.get) — so a 10 + Gifted is still 10 after Mutate! drops Gifted

        // Max HP is derived (skills.ts: 15 + 2×END + STR on a base of 0); a fresh
        // character starts at full HP (CE _proto_dude_init: critterAdjustHitPoints).
        this.stats.setBase('Max HP', 0)
        const maxHp = this.stats.get('Max HP')
        this.stats.setBase('HP', maxHp)

        // CE stat.cc pcStatsReset: a new character has no unspent skill points; the first
        // ones come with level 2 (characterEditorUpdateLevel).
        skills.skillPoints = 0

        // Apply skills and tags
        this.skills.baseSkills = Object.assign({}, skills.baseSkills)
        this.skills.tagged = skills.tagged.slice()
        this.skills.skillPoints = skills.skillPoints
        this.skills.hasTagPerk = skills.hasTagPerk

        // Identity
        this.name = name
        this.stats.setBase('Age', age)
        this.gender = sex.toLowerCase()
        // CE keeps the dude's gender in baseStats[STAT_GENDER] (gcdLoad, the creator's sex button):
        // critterGetStat(STAT_GENDER) reads it, e.g. the examine lines (AG78)
        this.stats.setBase('Gender', sex === 'Female' ? 1 : 0)

        this.updateNativeLook() // CE _proto_dude_init → _proto_dude_update_gender
        dbg(
            'object',
            `[CharCreator] Applied: ${name}, ${sex}, age ${age}, traits [${traits.join(', ')}], HP ${maxHp}, SP ${skills.skillPoints}`,
        )
    }

    move(position: Point, curIdx?: number, signalEvents: boolean = true, spatials = signalEvents): boolean {
        if (!super.move(position, curIdx, signalEvents, spatials)) {
            return false
        }

        if (signalEvents) {
            Events.emit('playerMoved', position)
        }

        return !this.checkExitGrid()
    }

    /** CE object.cc objectSetLocation: the dude set down on an exit grid starts its transition
     *  (mapSetTransition, handled by mapHandleTransition). Walking calls it from move; a map
     *  transition's own placement calls it too (AG18). True when a transition started. */
    checkExitGrid(): boolean {
        const objs = world.gMap!.objectsAtPosition(this.position)
        for (let i = 0; i < objs.length; i++) {
            if (objs[i].type === 'misc' && objs[i].extra && objs[i].extra.exitMapID !== undefined) {
                // walking on an exit grid
                // todo: exit grids are likely multi-hex (maybe have a set?)
                // CE object.cc (dude on an exit grid) → map.cc mapSetTransition / mapHandleTransition:
                // map 0 → -2; -1 the town map, -2 the world map; another map — or this one at the
                // current elevation — is (re)loaded; then a tile other than -1 / 0 places the dude
                // there with the grid's elevation and rotation (not on the Modoc B&B / Squat A maps:
                // the header start).
                const ex = objs[i].extra
                const exitMapID = Number(ex.exitMapID)
                this.runTransition({
                    map: Number.isFinite(exitMapID) ? exitMapID : -2,
                    tile: Number(ex.startingPosition ?? -1),
                    elevation: Number(ex.startingElevation) || 0,
                    rotation: Number(ex.startingOrientation) || 0,
                })
                return true
            }
        }

        return false
    }

    /** CE map.cc mapSetTransition / mapHandleTransition (an exit grid, stairs or a ladder to a map,
     *  src/mapTransition.ts): map 0 → -2; -1 the town map, -2 the world map; another map — or this
     *  one at the current elevation — is (re)loaded; then a tile other than -1 / 0 places the dude
     *  there with the transition's elevation and rotation (not on the Modoc B&B / Squat A maps: the
     *  header start). `afterPlace` runs once he stands there (DH2: the climb down a ladder). */
    runTransition(t: MapTransition, afterPlace?: () => void): void {
        this.clearAnim()
        const gMap = world.gMap!
        const plan = transitionPlan(t, gMap.mapID, gMap.currentElevation)
        // CE mapSetTransition in combat: _game_user_wants_to_quit ends the fight first
        if (world.inCombat && plan.action !== 'stay') {
            world.combat?.forceEnd()
            world.inCombat = false
        }
        dbg('map', `transition -> map ${t.map} elevation ${t.elevation} @ ${t.tile}: ${plan.action}`)
        if (plan.action === 'townmap' || plan.action === 'worldmap') {
            // CE map.cc mapHandleTransition: -1 → wmTownMap(), -2 → wmWorldMap(); both call
            // worldmap.cc wmWorldMapFunc, which ignores its argument — the world view in both
            // cases, not the town map (CA187). DH1: fallout1-ce map.cc map_check_state opens the town
            // map first for -1 (town_map, then world_map)
            uiWorldMap(isDh1() && plan.action === 'townmap')
        } else if (plan.action === 'load') {
            const position = plan.place ? fromTileNum(t.tile) : undefined
            gMap.loadMapByID(
                t.map,
                position,
                plan.place ? t.elevation : undefined,
                plan.place ? t.rotation : undefined,
                afterPlace,
            )
            Events.emit('mapTransition', t.map) // CE mapHandleTransition → wmTeleportToArea
        } else if (plan.place) {
            // same map, another elevation: no reload. CE objectSetLocation sets the dude's tile
            // first, then mapSetElevation → _partyMemberSyncPosition places the party around it
            // (map.cc:383) — the new tile and rotation must be in place before changeElevation's
            // placeParty, or the party lands at the old tile's coordinates on the new elevation.
            const position = fromTileNum(t.tile)
            this.position = position
            this.orientation = t.rotation
            gMap.changeElevation(t.elevation, true)
            this.move(position, undefined, true, false) // objectSetLocation: no spatial (AG38)
            centerCamera(this.position)
            afterPlace?.()
        }
    }
}
