/*
Copyright 2026 DarkHarold2 contributors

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

// Full-motion movies — port of fallout2-ce game_movie.cc gameMoviePlay() plus the
// subtitle (movie.cc movieLoadSubtitles/movieRenderSubtitles) and fade-effect
// (moviefx.cc, art/cuts/*.cfg) parts of the MVE player.
//
// The Interplay MVEs are converted by tools/convertMovies.py (export_movies stage)
// to art/cuts/<name>.webm plus art/cuts/<name>.json { fps } — the MVE timer rate,
// which is what .SVE subtitle and .CFG effect frame numbers count in.

import { UIMode } from './uiMode.js'
import { Config } from './config.js'
import { world } from './state/world.js'
import { uiState } from './state/uiState.js'
import { services } from './state/services.js'
import { dbg, dbgWarn } from './logger.js'
import { getFileText, parseIni, prefetchAssets } from './util.js'
import { assetUrl } from './modAssets.js'
import { isDh1 } from './gameProfile.js'
import * as Events from './events.js'

Events.on('loadMapPost', () => gameMovieFadeOut()) // CE map.cc mapLoad → gameMovieFadeOut

// CE game_movie.h MovieId / game_movie.cc:21 gMovieFileNames
export const MOVIE_IPLOGO = 0
export const MOVIE_INTRO = 1
export const MOVIE_ELDER = 2
export const MOVIE_VSUIT = 3
export const MOVIE_AFAILED = 4
export const MOVIE_ADESTROY = 5
export const MOVIE_CAR = 6
export const MOVIE_CARTUCCI = 7
export const MOVIE_TIMEOUT = 8
export const MOVIE_TANKER = 9
export const MOVIE_ENCLAVE = 10
export const MOVIE_DERRICK = 11
export const MOVIE_ARTIMER1 = 12
export const MOVIE_ARTIMER2 = 13
export const MOVIE_ARTIMER3 = 14
export const MOVIE_ARTIMER4 = 15
export const MOVIE_CREDITS = 16

// DH1 (Fallout 1, gameProfile.ts): fallout1-ce gmovie.h / gmovie.cc movie_list. A script's
// play_gmovie number indexes the running game's list.
export const F1_MOVIE_IPLOGO = 0
export const F1_MOVIE_INTRO = 2
export const F1_MOVIE_VEXPLD = 3
export const F1_MOVIE_CATHEXP = 4
export const F1_MOVIE_OVRINTRO = 5
export const F1_MOVIE_BOIL3 = 6
export const F1_MOVIE_WALKM = 8
export const F1_MOVIE_WALKW = 9
export const F1_MOVIE_BOIL1 = 11
export const F1_MOVIE_BOIL2 = 12
const F1_MOVIE_FILE_NAMES = [
    'iplogo',
    'mplogo',
    'intro',
    'vexpld',
    'cathexp',
    'ovrintro',
    'boil3',
    'ovrrun',
    'walkm',
    'walkw',
    'dipedv',
    'boil1',
    'boil2',
    'raekills',
]

const F2_MOVIE_FILE_NAMES = [
    'iplogo',
    'intro',
    'elder',
    'vsuit',
    'afailed',
    'adestroy',
    'car',
    'cartucci',
    'timeout',
    'tanker',
    'enclave',
    'derrick',
    'artimer1',
    'artimer2',
    'artimer3',
    'artimer4',
    'credits',
]

// The side files Fallout 2 ships for its movies (master.dat art/cuts/*.cfg,
// text/english/cuts/*.sve). CE simply tries to open them (moviefx.cc movieEffectsLoad,
// movie.cc movieLoadSubtitles) and carries on without; in the browser a missing file
// is a logged 404, so the others aren't requested at all.
const movieFileNames = (): string[] => (isDh1() ? F1_MOVIE_FILE_NAMES : F2_MOVIE_FILE_NAMES)

// Fallout 1's side files (master.dat art/cuts/*.cfg, text/english/cuts/*.sve)
const F1_MOVIES_WITH_EFFECTS = new Set(['cathexp', 'dipedv', 'intro', 'ovrintro', 'walkm', 'walkw'])
const F1_MOVIES_WITH_SUBTITLES = new Set(['boil1', 'boil2', 'boil3', 'intro', 'ovrintro'])

const F2_MOVIES_WITH_EFFECTS = new Set([
    'afailed',
    'artimer1',
    'artimer2',
    'artimer3',
    'artimer4',
    'credits',
    'derrick',
    'elder',
    'tanker',
    'timeout',
    'vsuit',
])
const F2_MOVIES_WITH_SUBTITLES = new Set([
    'afailed',
    'artimer1',
    'artimer2',
    'artimer3',
    'artimer4',
    'credits',
    'elder',
])
const moviesWithEffects = () => (isDh1() ? F1_MOVIES_WITH_EFFECTS : F2_MOVIES_WITH_EFFECTS)
const moviesWithSubtitles = () => (isDh1() ? F1_MOVIES_WITH_SUBTITLES : F2_MOVIES_WITH_SUBTITLES)

// CE game_movie.h GameMovieFlags
export const GAME_MOVIE_FADE_IN = 0x01
export const GAME_MOVIE_FADE_OUT = 0x02
export const GAME_MOVIE_STOP_MUSIC = 0x04
export const GAME_MOVIE_PAUSE_MUSIC = 0x08

const FADE = GAME_MOVIE_FADE_IN | GAME_MOVIE_FADE_OUT | GAME_MOVIE_PAUSE_MUSIC
// CE interpreter_extra.cc:3584 opPlayGameMovie flags[] — DERRICK (11) has no fade-out.
const F2_SCRIPT_MOVIE_FLAGS = [
    FADE,
    FADE,
    FADE,
    FADE,
    FADE,
    FADE,
    FADE,
    FADE,
    FADE,
    FADE,
    FADE,
    GAME_MOVIE_FADE_IN | GAME_MOVIE_PAUSE_MUSIC,
    FADE,
    FADE,
    FADE,
    FADE,
    FADE,
]

// fallout1-ce intextra.cc op_play_gmovie game_movie_flags[]
const FADE_IN_PAUSE = GAME_MOVIE_FADE_IN | GAME_MOVIE_PAUSE_MUSIC
const F1_SCRIPT_MOVIE_FLAGS = [
    FADE, // IPLOGO
    FADE, // MPLOGO
    FADE, // INTRO
    FADE_IN_PAUSE, // VEXPLD
    FADE_IN_PAUSE, // CATHEXP
    FADE, // OVRINTRO
    FADE_IN_PAUSE, // BOIL3
    FADE_IN_PAUSE, // OVRRUN
    FADE, // WALKM
    FADE, // WALKW
    FADE_IN_PAUSE, // DIPEDV
    FADE, // BOIL1
    FADE, // BOIL2
    FADE_IN_PAUSE, // RAEKILLS
]

/** The flags a script's play_gmovie plays a movie with (CE opPlayGameMovie flags[]). */
export function scriptMovieFlags(movie: number): number {
    return (isDh1() ? F1_SCRIPT_MOVIE_FLAGS : F2_SCRIPT_MOVIE_FLAGS)[movie] ?? 0
}

const MOVIE_W = 640
const MOVIE_H = 480
const FADE_MS = 500 // paletteFadeTo duration (palette.cc fades over ~60 steps)

let playing: Promise<void> | null = null

// Debug (story crawler): a movie ends as soon as it is asked for — the same as the
// player skipping it at once, without the real-time fade, video and uiMode switches.
// DH2 test tooling, not CE.
let skipAll = false
export function setGameMovieSkipAll(skip: boolean): void {
    skipAll = skip
}

export function gameMovieIsPlaying(): boolean {
    return playing !== null
}

// CE game_movie.cc:325 gameMovieIsSeen
export function gameMovieIsSeen(movie: number): boolean {
    return world.seenMovies.has(movie)
}

interface Subtitle {
    frame: number
    text: string
}
interface FadeEffect {
    frame: number
    type: 'in' | 'out'
    color: [number, number, number]
    steps: number
}

// CE movie.cc:559 movieLoadSubtitles — "frame:text" per line.
function loadSubtitles(name: string): Subtitle[] {
    if (!moviesWithSubtitles().has(name)) {
        return []
    }
    const lang = 'english'
    try {
        const text = getFileText(`data/text/${lang}/cuts/${name}.sve`)
        const out: Subtitle[] = []
        for (const raw of text.split('\n')) {
            const line = raw.replace(/\r$/, '')
            if (line === '') {
                break
            }
            const i = line.indexOf(':')
            if (i === -1) {
                continue
            }
            out.push({ frame: parseInt(line.slice(0, i), 10) || 0, text: line.slice(i + 1) })
        }
        return out
    } catch {
        return []
    }
}

// CE moviefx.cc movieEffectsLoad — art/cuts/<name>.cfg fade effects (colors 0-63).
function loadEffects(name: string): FadeEffect[] {
    if (!moviesWithEffects().has(name)) {
        return []
    }
    try {
        const ini = parseIni(getFileText(`data/art/cuts/${name}.cfg`))
        const frames = String(ini.info?.effect_frames ?? '')
            .split(',')
            .map((s) => parseInt(s, 10))
            .filter((n) => !isNaN(n))
        const out: FadeEffect[] = []
        for (const f of frames) {
            const sec = ini[String(f)]
            if (!sec) {
                continue
            }
            const c = String(sec.fade_color ?? '0,0,0')
                .split(',')
                .map((s) => parseInt(s, 10) || 0)
            out.push({
                frame: f,
                type: String(sec.fade_type).trim().toLowerCase() === 'out' ? 'out' : 'in',
                color: [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0],
                steps: parseInt(sec.fade_steps, 10) || 0,
            })
        }
        return out
    } catch {
        return []
    }
}

function loadFps(name: string): number {
    try {
        return JSON.parse(getFileText(`art/cuts/${name}.json`)).fps || 15
    } catch {
        return 15
    }
}

// CE game_movie.cc gGameMovieFaded / gameMovieFadeOut: after a movie that faded in and not
// out the screen stays black; a map load (map.cc mapLoad) or the main menu fades it back.
let fadedLayer: HTMLDivElement | null = null
export function gameMovieFadeOut(): void {
    const layer = fadedLayer
    if (!layer) {
        return
    }
    fadedLayer = null
    void fadeTo(layer, 0).then(() => layer.remove())
}

function makeFadeLayer(): HTMLDivElement {
    const el = document.createElement('div')
    Object.assign(el.style, {
        position: 'fixed',
        inset: '0',
        background: '#000',
        opacity: '0',
        zIndex: '10001',
        pointerEvents: 'none',
        transition: `opacity ${FADE_MS}ms linear`,
    })
    document.body.appendChild(el)
    return el
}

function fadeTo(layer: HTMLDivElement, opacity: number): Promise<void> {
    return new Promise((resolve) => {
        layer.style.opacity = String(opacity)
        setTimeout(resolve, FADE_MS)
    })
}

/**
 * CE game_movie.cc:144 gameMoviePlay. Resolves when the movie ends or is skipped
 * (any key / mouse click). Resolves immediately (CE returns -1) when the
 * converted movie is missing.
 */
export function gameMoviePlay(movie: number, flags: number): Promise<void> {
    if (playing) {
        return playing.then(() => gameMoviePlay(movie, flags))
    }
    const name = movieFileNames()[movie]
    if (name === undefined) {
        return Promise.resolve()
    }
    if (skipAll) {
        // what finish() does once the movie ends
        world.seenMovies.add(movie)
        if (movie === MOVIE_VSUIT && !isDh1()) {
            world.player?.updateNativeLook()
        }
        return Promise.resolve()
    }
    dbg('script', `[Movie] playing ${name}.mve (flags 0x${flags.toString(16)})`)

    // the side files first (loadSubtitles, loadEffects, loadFps read them synchronously): under the
    // browser import a synchronous request would miss the service worker (wiki/browser_import_plan.md)
    const sideFiles = [`art/cuts/${name}.json`]
    if (Config.ui.subtitles && moviesWithSubtitles().has(name)) {
        sideFiles.push(`data/text/english/cuts/${name}.sve`)
    }
    if (moviesWithEffects().has(name)) {
        sideFiles.push(`data/art/cuts/${name}.cfg`)
    }
    playing = prefetchAssets(sideFiles).then(
        () =>
            new Promise<void>((resolve) => {
                const audio = services.audioEngine as any
                const musicEl: HTMLAudioElement | undefined = audio?.musicAudio
                const musicWasPlaying = !!musicEl && !musicEl.paused
                const prevUiMode = uiState.uiMode
                const fadeLayer = makeFadeLayer()

                const screen = document.createElement('div')
                screen.id = 'gameMovieScreen' // ui.css: no cursor during a movie
                Object.assign(screen.style, {
                    position: 'fixed',
                    inset: '0',
                    background: '#000',
                    zIndex: '10000',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'none',
                })
                const box = document.createElement('div')
                Object.assign(box.style, {
                    position: 'relative',
                    width: MOVIE_W + 'px',
                    height: MOVIE_H + 'px',
                    background: '#000',
                    overflow: 'hidden',
                })
                const video = document.createElement('video')
                video.src = assetUrl(`art/cuts/${name}.webm`)
                video.preload = 'auto'
                video.playsInline = true
                // No browser chrome on the movie: Chrome otherwise overlays its own cast /
                // picture-in-picture buttons on <video>, and those layers could linger after
                // the element was removed (until the next repaint, e.g. a tab switch).
                video.controls = false
                video.disablePictureInPicture = true
                ;(video as any).disableRemotePlayback = true
                video.setAttribute('controlslist', 'nodownload nofullscreen noremoteplayback')
                Object.assign(video.style, {
                    position: 'absolute',
                    left: '0',
                    width: MOVIE_W + 'px',
                    top: '80px',
                    height: '320px',
                })
                const sub = document.createElement('div')
                // CE movie.cc:629 — subtitle strip centered between the movie's bottom and 480.
                Object.assign(sub.style, {
                    position: 'absolute',
                    left: '0',
                    width: MOVIE_W + 'px',
                    top: '408px',
                    textAlign: 'center',
                    color: '#fcfcfc',
                    font: '12px monospace',
                    textShadow: '1px 1px 0 #000',
                })
                const fx = document.createElement('div') // moviefx colour fades over the movie
                Object.assign(fx.style, { position: 'absolute', inset: '0', opacity: '0', pointerEvents: 'none' })
                box.append(video, fx, sub)
                screen.appendChild(box)

                // CE: subtitles only when the preference is on AND the .sve exists.
                const subtitles = Config.ui.subtitles ? loadSubtitles(name) : []
                const effects = loadEffects(name)
                const fps = loadFps(name)
                let subIdx = 0
                let finished = false

                // CE movie.cc movieStop/_movieClose: stop, release the stream, close the window
                // — in that order, every exit path (end, skip, error) through this one place.
                let resumeListener: (() => void) | null = null
                const finish = async () => {
                    if (finished) {
                        return
                    }
                    finished = true
                    video.removeEventListener('timeupdate', update)
                    video.pause()
                    video.removeAttribute('src') // release the media pipeline (and its overlay layers)
                    video.load()
                    document.removeEventListener('keydown', onInput, true)
                    screen.removeEventListener('mouseup', onInput, true)
                    if (resumeListener) {
                        document.removeEventListener('keydown', resumeListener, true)
                        screen.removeEventListener('mousedown', resumeListener)
                    }
                    world.seenMovies.add(movie) // CE gGameMoviesSeen[movie] = 1
                    // CE interpreter_extra.cc:4625 — the vault-suit movie changes the dude's look.
                    if (movie === MOVIE_VSUIT && !isDh1()) {
                        world.player?.updateNativeLook()
                    }
                    if (flags & GAME_MOVIE_FADE_OUT) {
                        fadeLayer.style.opacity = '1'
                    }
                    screen.remove()
                    uiState.uiMode = prevUiMode
                    if (flags & GAME_MOVIE_PAUSE_MUSIC && musicWasPlaying) {
                        musicEl!.play().catch(() => {})
                    }
                    if (flags & GAME_MOVIE_FADE_OUT) {
                        await fadeTo(fadeLayer, 0)
                    }
                    if (flags & GAME_MOVIE_FADE_IN && !(flags & GAME_MOVIE_FADE_OUT)) {
                        // CE gGameMovieFaded: the palette stays black until gameMovieFadeOut (the
                        // next map load) — e.g. DERRICK's FADE_IN-only flags
                        fadeLayer.style.opacity = '1'
                        fadedLayer?.remove()
                        fadedLayer = fadeLayer
                    } else {
                        fadeLayer.remove()
                    }
                    playing = null
                    resolve()
                }
                let awaitingGesture = false
                const onInput = (e: Event) => {
                    e.preventDefault()
                    e.stopPropagation()
                    if (awaitingGesture) {
                        return
                    } // this click/key only starts playback
                    void finish()
                }

                const update = () => {
                    if (finished) {
                        return
                    }
                    const frame = Math.floor(video.currentTime * fps)
                    while (subIdx < subtitles.length && frame >= subtitles[subIdx].frame) {
                        sub.textContent = subtitles[subIdx].text
                        subIdx++
                    }
                    // moviefx: fade in = from colour to clear, fade out = clear to colour, over fade_steps frames.
                    let alpha = 0
                    for (const ef of effects) {
                        if (frame < ef.frame) {
                            continue
                        }
                        const t = ef.steps > 0 ? Math.min(1, (frame - ef.frame) / ef.steps) : 1
                        alpha = ef.type === 'in' ? 1 - t : t
                        fx.style.background = `rgb(${ef.color.map((c) => Math.round((c * 255) / 63)).join(',')})`
                    }
                    fx.style.opacity = String(alpha)
                }
                // rAF for smooth fades; timeupdate as well so subtitles advance even when
                // rAF is throttled (background tab).
                const tick = () => {
                    if (!finished) {
                        update()
                        requestAnimationFrame(tick)
                    }
                }
                video.addEventListener('timeupdate', update)

                video.addEventListener('ended', () => void finish())
                video.addEventListener('error', () => {
                    if (finished) {
                        return
                    } // the teardown's own src removal
                    dbgWarn(
                        'script',
                        `[Movie] art/cuts/${name}.webm unavailable — run the export_movies pipeline stage`,
                    )
                    void finish()
                })

                const start = async () => {
                    if (flags & GAME_MOVIE_STOP_MUSIC) {
                        audio?.stopMusic?.()
                    } else if (flags & GAME_MOVIE_PAUSE_MUSIC && musicWasPlaying) {
                        musicEl!.pause()
                    }
                    if (flags & GAME_MOVIE_FADE_IN) {
                        await fadeTo(fadeLayer, 1)
                    }
                    // An error during the fade-in may already have finished the movie; don't
                    // put its window up afterwards (it would never be removed).
                    if (finished) {
                        return
                    }
                    // a movie brings its own palette: the black left by an earlier FADE_IN-only movie goes
                    if (fadedLayer) {
                        fadedLayer.remove()
                        fadedLayer = null
                    }
                    document.body.appendChild(screen)
                    fadeLayer.style.opacity = '0'
                    uiState.uiMode = UIMode.movie // modal: pauses tickGame (CE isoDisable)
                    document.addEventListener('keydown', onInput, true)
                    screen.addEventListener('mouseup', onInput, true)
                    // CE gameMoviesInit / backgroundSoundSetVolume → movieSetVolume: the music volume
                    // × 0.94 (under the master mix), nothing when the music is off
                    const musicOn = Config.engine.soundsEnabled && Config.engine.musicEnabled
                    video.volume = musicOn
                        ? Math.max(0, Math.min(1, (audio?.musicVolume ?? 1) * 0.94 * (audio?.masterVolume ?? 1)))
                        : 0
                    try {
                        await video.play()
                    } catch {
                        // Autoplay with sound needs a user gesture — wait for one click/key.
                        awaitingGesture = true
                        sub.textContent = '[click to play]'
                        const resume = () => {
                            if (resumeListener) {
                                document.removeEventListener('keydown', resumeListener, true)
                                screen.removeEventListener('mousedown', resumeListener)
                                resumeListener = null
                            }
                            if (finished) {
                                return
                            }
                            sub.textContent = ''
                            video.play().catch((): void => void finish())
                        }
                        // The click that starts playback must not also skip the movie: its
                        // mouseup (or the key's own keydown) is swallowed, input counts again after.
                        const armSkip = () =>
                            setTimeout(() => {
                                awaitingGesture = false
                            }, 0)
                        screen.addEventListener('mouseup', armSkip, { once: true, capture: true })
                        document.addEventListener('keyup', armSkip, { once: true, capture: true })
                        resumeListener = resume
                        screen.addEventListener('mousedown', resume)
                        document.addEventListener('keydown', resume, true)
                    }
                    requestAnimationFrame(tick)
                }
                void start()
            }),
    )
    return playing
}
