// The dialogue reaction checker's in-page half (tools/reactcheck.mjs). Three engine decisions:
//   - giq_option (the opcode itself, scripting/opcodes/dialogue.ts; CE interpreter_extra.cc
//     _op_giq_option): whether the option is added for the player's INT, Smooth Talker rank and the
//     option's IQ test — the dialogue window's add is replaced by a recorder while it runs;
//   - the talking head's starting fidget from the speaker's reaction (talkingHead.ts fidgetForReaction,
//     CE reaction.cc reactionTranslateValue as opStartGameDialog uses it);
//   - the head's reaction to an option (talkingHead.ts reactionTransition, CE game_dialog.cc
//     _talk_to_critter_reacts): the transition and the fidget after it.
// The player's INT and Smooth Talker rank as DH2 reads them are reported for the reference.
// Everything is put back.
import { world } from './state/world.js'
import { Script, scriptingState } from './scripting.js'
import { uiPort } from './uiPort.js'
import { fidgetForReaction, reactionTransition } from './talkingHead.js'

export type ReactCase =
    | { kind: 'giq'; int: number; smooth: number; iq: number }
    | { kind: 'mood'; value: number }
    | { kind: 'react'; fidget: number; a1: number }

export interface ReactResult {
    case: number
    error?: string
    shown?: boolean // giq: the option was added
    int?: number // giq: INT as DH2 reads it
    smooth?: number // giq: Smooth Talker rank
    fidget?: number // mood
    transition?: [number, number] | null // react
}

export function reactTry(cases: ReactCase[]): ReactResult[] {
    const p = world.player!
    const keep = {
        int: p.stats.getBase('INT'),
        perks: p.perks.slice(),
        add: uiPort.uiAddDialogueOption,
        procs: scriptingState.dialogueOptionProcs,
        texts: scriptingState.dialogueOptionTexts,
        reactions: scriptingState.dialogueOptionReactions,
    }
    const out: ReactResult[] = []
    let added = 0
    uiPort.uiAddDialogueOption = () => {
        added++
    }
    try {
        cases.forEach((c, i) => {
            try {
                if (c.kind === 'giq') {
                    p.stats.setBase('INT', c.int)
                    p.perks = [
                        ...keep.perks.filter((x) => x !== 'Smooth Talker'),
                        ...new Array<string>(c.smooth).fill('Smooth Talker'),
                    ]
                    scriptingState.dialogueOptionProcs = []
                    scriptingState.dialogueOptionTexts = []
                    scriptingState.dialogueOptionReactions = []
                    added = 0
                    const self = { self_obj: p } as unknown as Script
                    Script.prototype.giq_option.call(self, c.iq, 0, 'option', () => {}, 50)
                    out.push({
                        case: i,
                        shown: added === 1 && scriptingState.dialogueOptionProcs.length === 1,
                        int: p.getStat('INT'),
                        smooth: p.perks.filter((x) => x === 'Smooth Talker').length,
                    })
                } else if (c.kind === 'mood') {
                    out.push({ case: i, fidget: fidgetForReaction(c.value) })
                } else {
                    out.push({ case: i, transition: reactionTransition(c.fidget, c.a1) })
                }
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        uiPort.uiAddDialogueOption = keep.add
        scriptingState.dialogueOptionProcs = keep.procs
        scriptingState.dialogueOptionTexts = keep.texts
        scriptingState.dialogueOptionReactions = keep.reactions
        p.stats.setBase('INT', keep.int)
        p.perks = keep.perks
    }
    return out
}
