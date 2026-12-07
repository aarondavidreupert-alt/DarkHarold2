// The lighting checker's in-page half (tools/lightcheck.mjs). On a map (entered by the runner) the
// floor light is built afresh the CE way — lightmap.ts bakeStaticLight + rebuildDynamicLight with the
// 'dh2' propagation (the CE port, object.cc _obj_adjust_light) and no moving-light smoothing (a DH2
// addition) — and reported per tile, with every object of the elevation as CE's light code reads it
// (tile, type, object flags, hidden, light distance and intensity, the wall proto's extendedFlags) in
// DH2's order, and per critter getObjectLightIntensity (combat/hitChance.ts, CE
// objectGetLightIntensity) with the ambient light DH2 used. Optional random light changes (seeded) give
// objects of the map other light distances and intensities first, as obj_set_light_level does
// (CE objectSetLight). Everything is put back and the light rebuilt.
import { world } from './state/world.js'
import { Config } from './config.js'
import type { Critter, Obj } from './object.js'
import * as Lightmap from './lightmap.js'
import { getObjectLightIntensity } from './combat/hitChance.js'
import * as GameTime from './gametime.js'
import { HEX_GRID_SIZE } from './geometry.js'

export interface LightObj {
    tile: number
    type: string
    flags: number
    hidden: boolean // visible === false (set_obj_visibility) — CE OBJECT_HIDDEN
    lightRadius: number
    lightIntensity: number
    wallFlags: number // the wall proto's extendedFlags
    pro: boolean
    player: boolean
}

export interface LightMap {
    elevation: number
    ambient: number
    objects: LightObj[]
    intensity: number[]
    critters: { index: number; light: number }[] // getObjectLightIntensity per critter (index into objects)
}

function lcg(seed: number): () => number {
    let s = seed >>> 0 || 1
    return () => {
        s = (Math.imul(s, 1103515245) + 12345) >>> 0
        return s / 4294967296
    }
}

export function lightTry(changes: number, seed: number): LightMap {
    const gMap = world.gMap!
    const p = world.player!
    const elevation = p.elevation
    const keep = { mode: Config.engine.lightPropagationMode, smooth: Config.engine.playerLightSmooth }
    const all = gMap.getObjects(elevation).filter((o: Obj) => o.position)
    const lights = all.map((o) => [o.lightRadius, o.lightIntensity] as const)
    const r = lcg(seed)
    try {
        Config.engine.lightPropagationMode = 'dh2'
        Config.engine.playerLightSmooth = 'ce'
        // CE objectSetLight: distance up to 8, an intensity above 0 lights, 0 turns it off
        for (let k = 0; k < changes && all.length; k++) {
            const o = all[Math.floor(r() * all.length)]
            const roll = r()
            const intensity = roll < 0.15 ? 0 : roll < 0.3 ? 1 + Math.floor(r() * 655) : 656 + Math.floor(r() * 70000)
            // a distance past 8 as a map may hold it (objectSetLight would clamp it)
            o.lightRadius = intensity > 0 ? Math.floor(r() * 11) : 0
            o.lightIntensity = intensity
        }
        // the objects as they are before the light is built (CE's light code clamps their values)
        const W = HEX_GRID_SIZE
        const objects: LightObj[] = all.map((o) => ({
            tile: o.position.y * W + o.position.x,
            type: o.type ?? '',
            flags: (o.flags ?? 0) >>> 0,
            hidden: o.visible === false,
            lightRadius: o.lightRadius ?? 0,
            lightIntensity: o.lightIntensity ?? 0,
            wallFlags: (o.pro?.extra?.extendedFlags ?? 0) >>> 0,
            pro: !!o.pro,
            player: o === p,
        }))
        Lightmap.bakeStaticLight()
        Lightmap.rebuildDynamicLight()
        const critters: LightMap['critters'] = []
        all.forEach((o, index) => {
            if (o.type === 'critter') {
                critters.push({ index, light: getObjectLightIntensity(o as Critter, o === p) })
            }
        })
        return {
            elevation,
            ambient: GameTime.getAmbientLight(),
            objects,
            intensity: Array.from(Lightmap.tile_intensity),
            critters,
        }
    } finally {
        all.forEach((o, k) => {
            o.lightRadius = lights[k][0]
            o.lightIntensity = lights[k][1]
        })
        Config.engine.lightPropagationMode = keep.mode
        Config.engine.playerLightSmooth = keep.smooth
        Lightmap.bakeStaticLight()
        Lightmap.rebuildDynamicLight()
    }
}
