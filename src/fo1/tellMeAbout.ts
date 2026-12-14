// Fallout 1's "Tell me about" (DH1, gameProfile.ts): the word lookup of fallout1-ce gdialog.cc
// about_process_string, about_lookup_word and about_lookup_name. Node-safe: the messages come in
// as lookups (undefined: no such message).

export interface AboutSources {
    /** The dialogue target's script messages (null: it has no script). */
    target: ((id: number) => string | undefined) | null
    /** Message list 1: obj_dude.msg, the first script of scripts.lst. */
    dude: (id: number) => string | undefined
    /** The map's number (map_data.field_34). */
    mapIndex: number
    /** The target's name when it is a critter (critter_name), else null. */
    targetName: string | null
    /** roll_random(1, n) */
    roll: (n: number) => number
}

export interface AboutReply {
    list: 'target' | 'dude'
    id: number
}

const eqi = (a: string | undefined, b: string): boolean => a !== undefined && a.toLowerCase() === b.toLowerCase()
const usable = (s: string | undefined): boolean => s !== undefined && s.toLowerCase() !== 'error'

// One of the usable messages from..to-1, picked by roll_random(1, count); null when there is none.
function randomOf(get: (id: number) => string | undefined, from: number, to: number, roll: (n: number) => number) {
    const ids: number[] = []
    for (let id = from; id < to; id++) {
        if (usable(get(id))) {
            ids.push(id)
        }
    }
    return ids.length ? ids[roll(ids.length) - 1] : null
}

/** about_process_string: each word of the input (split on space, tab, '.' and ',') is looked up —
 *  about_lookup_word: the target's messages 1000–1099, then obj_dude.msg 600 × map + 1000…+1099,
 *  a match answers with the message 100 after it; about_lookup_name: the target's own name (the
 *  vanilla check compares the word with the speaker's name) answers with one of its 970–979. No
 *  word found: one of the target's 980–999, or of obj_dude.msg's when it has none (but a script).
 *  null: no answer (an empty input, or no script and no word). */
export function f1AboutReply(input: string, src: AboutSources): AboutReply | null {
    const words = input.split(/[ \t.,]+/).filter((w) => w !== '')
    for (const word of words) {
        if (src.target) {
            for (let id = 1000; id < 1100; id++) {
                if (eqi(src.target(id), word)) {
                    return { list: 'target', id: id + 100 }
                }
            }
        }
        const base = 600 * src.mapIndex + 1000
        for (let id = base; id < base + 100; id++) {
            if (eqi(src.dude(id), word)) {
                return { list: 'dude', id: id + 100 }
            }
        }
        if (src.targetName !== null && src.target && eqi(src.targetName, word)) {
            const id = randomOf(src.target, 970, 980, src.roll)
            if (id !== null) {
                return { list: 'target', id }
            }
        }
    }
    if (input === '' || !src.target) {
        return null
    }
    const own = randomOf(src.target, 980, 1000, src.roll)
    if (own !== null) {
        return { list: 'target', id: own }
    }
    const dude = randomOf(src.dude, 980, 1000, src.roll)
    return dude !== null ? { list: 'dude', id: dude } : null
}
