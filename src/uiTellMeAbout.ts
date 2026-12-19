// DH1: Fallout 1's "Tell me about" in dialogue — fallout1-ce gdialog.cc talk_to_pressed_about (the
// ASK ABOUT button at 593,116, key A), about_init / about_loop / about_process_input (the box:
// lsgbox.frm under the dialogue at 356, title misc.msg 6000, DONE / CANCEL dbox.msg 100 / 103 at
// 34,58 and 160,58, the typed text at 22,32 in at most 244 px with a blinking '_'), and
// about_process_string (src/fo1/tellMeAbout.ts). Escape or Cancel closes it and puts the reply
// that was there back.

import { world } from './state/world.js'
import { services } from './state/services.js'
import * as Scripting from './scripting.js'
import { Critter } from './object.js'
import { assetUrl } from './modAssets.js'
import { getMessage, getProtoMsg, getRandomInt } from './util.js'
import { isTalkingHeadActive, startLips } from './talkingHead.js'
import { f1AboutReply } from './fo1/tellMeAbout.js'
import { f1ReactionGet, f1ReactionLevel } from './rules/fo1/barter.js'
import { $id } from './uiDom.js'
import { dbg } from './logger.js'

const GREEN = '#3cf800' // colorTable[992]
const TITLE = '#907824' // colorTable[18979]
const INPUT_WIDTH = 244

let box: HTMLDivElement | null = null

/** Whether the "Tell me about" box is open (the dialogue keys wait). */
export function tellMeAboutOpen(): boolean {
    return box !== null
}

// reaction.cc reaction_get for the dialogue target (sets its LVARs 0–2 the first time)
function reactionOf(target: Critter): number {
    const player = world.player
    const lvars = (target as unknown as { _script?: { lvars?: number[] } })._script?.lvars ?? null
    if (!player) {
        return -1
    }
    return f1ReactionGet(
        lvars,
        {
            charisma: player.getStat('CHA'),
            presenceRanks: player.perks.filter((p) => p === 'Presence').length,
            cultOfPersonality: player.hasPerk('Cult of Personality'),
        },
        (n) => Number(Scripting.getGlobalVar(n)),
    )
}

function messagesOf(name: string | undefined | null): ((id: number) => string | undefined) | null {
    if (!name) {
        return null
    }
    const key = name.toLowerCase()
    if (Scripting.scriptMessages[key] === undefined) {
        try {
            Scripting.loadMessageFile(key)
        } catch {
            return () => undefined
        }
    }
    return (id) => Scripting.scriptMessages[key]?.[id]
}

/** gdialog.cc talk_to_pressed_about: a critter whose reaction is not bad, outside map 35, opens the box;
 *  on map 35 proto.msg 904 is shown instead; otherwise nothing happens. */
export function uiTellMeAbout(target: Critter | undefined): void {
    if (!target || target.type !== 'critter' || box) {
        return
    }
    if (f1ReactionLevel(reactionOf(target)) === 0) {
        return
    }
    if (world.gMap?.mapID === 35) {
        $id('dialogueBoxReply').textContent = getProtoMsg(904) ?? ''
        return
    }
    openBox(target)
}

function openBox(target: Critter): void {
    const container = $id('dialogueContainer')
    const $reply = $id('dialogueBoxReply')
    const $dialogue = $id('dialogueBox')
    const restoreReply = $reply.textContent ?? ''
    const restoreVisibility = $dialogue.style.visibility
    $dialogue.style.visibility = 'hidden' // gdialog_hide

    box = document.createElement('div')
    box.id = 'tellMeAboutBox'
    box.style.cssText = `position: absolute; left: ${(640 - 290) / 2}px; top: 356px; width: 290px; height: 85px;
        background-image: url('${assetUrl('art/intrface/lsgbox.png')}'); z-index: 20;
        font-family: 'Fallout Font 1', monospace; font-size: 11px;`
    const label = (text: string, x: number, y: number, w: number, align = 'left') => {
        const el = document.createElement('div')
        el.style.cssText = `position: absolute; left: ${x}px; top: ${y}px; width: ${w}px; color: ${TITLE};
            text-align: ${align}; white-space: pre;`
        el.textContent = text
        box!.appendChild(el)
        return el
    }
    label(getMessage('misc', 6000) ?? '', 0, 7, 290, 'center')
    label(getMessage('dbox', 100) ?? '', 56, 57, 100)
    label(getMessage('dbox', 103) ?? '', 181, 57, 100)
    const input = document.createElement('div')
    input.style.cssText = `position: absolute; left: 22px; top: 32px; width: ${INPUT_WIDTH}px; height: 14px;
        color: ${GREEN}; white-space: pre; overflow: hidden;`
    box.appendChild(input)

    let text = ''
    let cursor = '_'
    const draw = () => {
        input.textContent = text + cursor
    }
    const fits = (s: string) => {
        const probe = document.createElement('span')
        probe.style.cssText = 'visibility: hidden; position: absolute; white-space: pre;'
        probe.textContent = s
        input.appendChild(probe)
        const w = probe.offsetWidth
        probe.remove()
        return w < INPUT_WIDTH
    }
    const blink = window.setInterval(() => {
        cursor = cursor === '_' ? ' ' : '_'
        draw()
    }, 333)

    const close = () => {
        window.clearInterval(blink)
        window.removeEventListener('keydown', onKey, true)
        box?.remove()
        box = null
        // about_loop: the reply from before, the dialogue window back (gdialog_unhide)
        $reply.textContent = restoreReply
        $dialogue.style.visibility = restoreVisibility
    }
    const submit = () => {
        const reply = f1AboutReply(text, {
            target: messagesOf(target._script?.scriptName),
            dude: messagesOf(Scripting.getScriptName(1)) ?? (() => undefined),
            mapIndex: world.gMap?.mapID ?? 0,
            targetName: target.name ?? null,
            roll: (n) => getRandomInt(1, n),
        })
        dbg('dialogue', `Tell me about "${text}": ${reply ? `${reply.list} ${reply.id}` : 'no answer'}`)
        if (reply) {
            const name = (reply.list === 'target' ? target._script?.scriptName : Scripting.getScriptName(1)) ?? ''
            $reply.textContent = messagesOf(name)?.(reply.id) ?? ''
            $reply.scrollTop = 0
            // scr_get_msg_str_speech(…, 1): the speech of the reply, with a talking head
            const audio = Scripting.scriptMessageAudio[name.toLowerCase()]?.[reply.id]
            if (audio && isTalkingHeadActive()) {
                startLips(audio)
            }
        }
        text = '' // about_reset_string
        draw()
    }
    const button = (x: number, onClick: () => void) => {
        const b = document.createElement('div')
        b.style.cssText = `position: absolute; left: ${x}px; top: 58px; width: 15px; height: 16px; cursor: pointer;
            background-image: url('${assetUrl('art/intrface/lilredup.png')}');`
        b.onmousedown = () => {
            b.style.backgroundImage = `url('${assetUrl('art/intrface/lilreddn.png')}')`
            services.audioEngine?.playSfxByName?.('ib1p1xx1') // gsound_red_butt_press
        }
        b.onmouseup = b.onmouseleave = () => {
            b.style.backgroundImage = `url('${assetUrl('art/intrface/lilredup.png')}')`
        }
        b.onclick = onClick
        box!.appendChild(b)
    }
    button(34, submit) // KEY_RETURN
    button(160, close) // KEY_ESCAPE

    // about_process_input: the box takes every key while it is open
    function onKey(e: KeyboardEvent): void {
        e.preventDefault()
        e.stopPropagation()
        if (e.key === 'Escape') {
            close()
        } else if (e.key === 'Enter') {
            submit()
        } else if (e.key === 'Backspace') {
            text = text.slice(0, -1)
            draw()
        } else if (e.key.length === 1 && text.length < 126 && fits(text + e.key + '_')) {
            text += e.key
            draw()
        }
    }
    window.addEventListener('keydown', onKey, true)
    container.appendChild(box)
    draw()
}
