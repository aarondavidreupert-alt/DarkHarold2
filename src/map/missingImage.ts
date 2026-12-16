// An image of a map's image list that can't be loaded (a missing file) still counts as done, or
// the load would wait for it forever (isLoading stays set, input is blocked). It stays undrawn, as
// missing art in CE (art.cc art_ptr_lock returns null and the draw is skipped).
import { dbgWarn } from '../logger.js'
import { assets } from '../state/assets.js'

export function missingMapImage(file: string): void {
    dbgWarn('map', `missing map image ${file}.png`)
    assets.loadingAssetsLoaded++
}
