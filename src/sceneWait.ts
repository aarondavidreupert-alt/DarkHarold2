// Scenes a script starts and CE waits for: play_gmovie, endgame_movie and the end slides block the
// script in CE (interpreter_extra.cc opPlayGameMovie / opEndgameMovie run the movie inside the
// opcode; scripts.cc runs the slides before the game loop goes on). DH2's VM does not block, so the
// script's next opcode runs at once — a METARULE_SIGNAL_END_GAME after a movie (Fallout 1's master /
// lt / childrn scripts, obj_dude after the ending) would reload the page before the movie played.
// The scenes are tracked here and metarule(13) waits until none is left. Node-safe (no imports).

const pending = new Set<Promise<unknown>>()

/** Tracks a scene until it settles; returns it. */
export function trackScene<T>(scene: Promise<T>): Promise<T> {
    pending.add(scene)
    const drop = () => {
        pending.delete(scene)
    }
    scene.then(drop, drop)
    return scene
}

/** Resolves once no tracked scene is running (one a scene starts on its way included). */
export async function scenesIdle(): Promise<void> {
    while (pending.size > 0) {
        await Promise.allSettled([...pending])
    }
}
