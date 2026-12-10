// Copyright 2014-2022 darkf
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import { assets } from './state/assets.js'
import { Config } from './config.js'
import { dbg } from './logger.js'
import { parsePNGCycleMask } from './colorCycle.js'
import { assetUrl } from './modAssets.js'

// CE ref: cycle.cc — cycling palette entries only appear in tiles, scenery, and misc art.
// Critters, interfaces, items, heads, and skilldex never use indices 229-254.
function mightHaveCyclingPixels(art: string): boolean {
    return art.startsWith('art/tiles/') || art.startsWith('art/scenery/') || art.startsWith('art/misc/')
}

// Art that failed to load (missing PNG) — not requested again.
const failedArt = new Set<string>()

// Art whose load failed, with the onError callbacks still waiting on it.
const errorQueue: { [art: string]: (() => void)[] } = {}

/** `onError` runs instead of `callback` when the PNG cannot be loaded (now, or once it fails): a
 *  caller whose continuation waits on the image (a critter's static animation, the AI turn behind
 *  it) must not wait forever (known_bugs CA199). */
export function lazyLoadImage(art: string, callback?: (x: HTMLImageElement) => void, onError?: () => void) {
    if (failedArt.has(art)) {
        if (onError) {
            onError()
        }
        return
    }
    if (assets.images[art] !== undefined) {
        if (callback) {
            callback(assets.images[art])
        }
        return
    }

    if (assets.lazyAssetLoadingQueue[art] !== undefined) {
        if (callback) {
            assets.lazyAssetLoadingQueue[art].push(callback)
        }
        if (onError) {
            ;(errorQueue[art] ??= []).push(onError)
        }
        return
    }

    if (Config.engine.doLogLazyLoads) {
        dbg('renderer', `lazy loading ${art}...`)
    }

    assets.lazyAssetLoadingQueue[art] = callback ? [callback] : []
    if (onError) {
        errorQueue[art] = [onError]
    }

    const img = new Image()
    img.onload = function () {
        assets.images[art] = img
        const callbacks = assets.lazyAssetLoadingQueue[art]
        if (callbacks !== undefined) {
            for (let i = 0; i < callbacks.length; i++) {
                callbacks[i](assets.images[art])
            }
        }
        delete assets.lazyAssetLoadingQueue[art]
        delete errorQueue[art]
    }
    // A missing file must not stay "loading" forever (mapFade waits on this queue).
    img.onerror = function () {
        failedArt.add(art)
        delete assets.lazyAssetLoadingQueue[art]
        const failed = errorQueue[art] ?? []
        delete errorQueue[art]
        for (const f of failed) {
            f()
        }
    }
    img.src = assetUrl(art + '.png')

    ensureCycleMask(art)
}

// Fetch the cycle mask for art that might use animated palette entries (229-254).
// Async; cycle mask textures upload lazily on first draw after this resolves.
// Must also be called by loaders that bypass lazyLoadImage (map preload, save load) —
// otherwise floor tiles (water, shoreline) never get a mask and never cycle (RD10).
const cycleMaskInFlight = new Set<string>()

export function ensureCycleMask(art: string): void {
    if (!mightHaveCyclingPixels(art) || assets.cycleMasks[art] !== undefined || cycleMaskInFlight.has(art)) {
        return
    }
    cycleMaskInFlight.add(art)
    parsePNGCycleMask(art + '.png').then((mask) => {
        cycleMaskInFlight.delete(art)
        assets.cycleMasks[art] = mask // null = no cycling pixels
    })
}

/**
 * Promise-returning variant of lazyLoadImage. Resolves to true if the image
 * loaded successfully (and imageInfo is populated), false on 404/error.
 */
export function artExists(art: string): Promise<boolean> {
    return new Promise((resolve) => {
        lazyLoadImage(art, (img) => {
            resolve(img !== null && assets.imageInfo![art] !== undefined)
        })
    })
}
