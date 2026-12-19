// Fallout 1's world map tables (DH1, src/worldmap/fo1/): fallout1-ce worldmap.cc and
// worldmap_walkmask.cc, generated from the vendored source (raw/fallout1-ce) 2026-12-14 � the exe
// compiles them in (Fallout 1 has no worldmap.txt / city.txt). Node-safe: no imports.

/** worldmap.h City: 12 towns, then the special town-map slots 12..14 */
export const F1_TOWN_COUNT = 12
export const F1_TOWN_VAULT_13 = 0
export const F1_TOWN_BROTHERHOOD = 7
export const F1_TOWN_MILITARY_BASE = 8
export const F1_TOWN_CATHEDRAL = 11
export const F1_TOWN_SPECIAL_12 = 12
export const F1_TOWN_SPECIAL_13 = 13
export const F1_TOWN_SPECIAL_14 = 14

/** worldmap.h TerrainType */
export const F1_TERRAIN_DESERT = 0
export const F1_TERRAIN_MOUNTAIN = 1
export const F1_TERRAIN_CITY = 2
export const F1_TERRAIN_COAST = 3

/** worldmap.cc: the map is 1400 � 1500 px, 28 � 30 squares of 50 px */
export const F1_WM_WIDTH = 1400
export const F1_WM_SQUARE = 50
export const F1_WM_COLUMNS = 28
export const F1_WM_ROWS = 30
/** worldmap.cc VIEWPORT_MAX_X / _Y (the 450 � 442 view) */
export const F1_VIEWPORT_MAX_X = 950
export const F1_VIEWPORT_MAX_Y = 1058

/** worldmap.cc BttnYtab: the town buttons (x 508) and labels (x 531), by town */
export const F1_TOWN_BUTTON_Y: readonly number[] = [61, 88, 115, 143, 171, 200, 228, 256, 283, 310, 338, 367]

/** worldmap.cc OceanSeeXTable: per row, the columns west of it seen as sea once the party is there */
export const F1_OCEAN_SEE_X: readonly number[] = [
    0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 2, 3, 4, 5, 5, 5, 5, 8, 11, 12, 14, 14, 17, 18, 19, 19, 20, 20, 20, 21,
]

/** worldmap.cc SpclEncRange: the d100 ranges of the six special encounters */
export const F1_SPECIAL_RANGES: readonly (readonly [number, number])[] = [
    [1, 30],
    [31, 50],
    [51, 70],
    [71, 80],
    [81, 90],
    [91, 100],
]

/** worldmap.cc WorldTerraTable[row][column]: 0 desert, 1 mountain, 2 city, 3 coast */
export const F1_TERRAIN: readonly (readonly number[])[] = [
    [1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0],
    [1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0, 0],
    [1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 1, 0, 0, 0, 0],
    [1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0],
    [1, 1, 1, 1, 2, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0, 0, 0, 0, 0],
    [3, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 2, 2],
    [3, 3, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0, 2, 0],
    [3, 3, 3, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 1, 1, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0],
    [3, 3, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [3, 3, 3, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [3, 3, 3, 3, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [3, 3, 3, 3, 3, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0],
    [3, 3, 3, 3, 3, 3, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 2, 2, 0, 0, 0, 0, 0],
    [3, 3, 3, 3, 3, 3, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0],
    [3, 3, 3, 3, 3, 3, 2, 2, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0],
    [3, 3, 3, 3, 3, 3, 3, 3, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 0, 0, 0, 2, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 2, 2, 0, 2, 2, 2, 2, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0],
    [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 2, 2, 2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0],
    [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 2, 2, 3, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0],
    [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0],
    [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 0, 0, 1, 1, 1, 1, 1, 0, 0, 0],
    [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 2, 1, 1, 1, 1, 1, 0, 0, 0],
    [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 2, 1, 1, 1, 1, 1, 0, 0, 0],
    [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 1, 1, 1, 1, 1, 0, 0, 0],
    [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 1, 1, 1, 1, 1, 0, 0],
    [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 1, 0, 0, 0, 0, 0, 0],
    [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 0, 0, 0, 1, 0, 0, 0],
    [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 0, 0, 0, 0, 0, 0, 0],
]

/** worldmap.cc WorldEcountChanceTable[row][column]: the encounter level 0..3 */
export const F1_ENCOUNTER_CHANCE: readonly (readonly number[])[] = [
    [3, 3, 3, 3, 3, 3, 3, 3, 3, 2, 2, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 3],
    [3, 3, 3, 3, 3, 3, 3, 3, 3, 2, 2, 1, 1, 1, 0, 0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3],
    [3, 3, 3, 3, 3, 3, 3, 3, 3, 2, 2, 2, 1, 1, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 3, 3],
    [3, 3, 3, 3, 3, 3, 3, 3, 3, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 3, 3],
    [3, 3, 3, 3, 3, 3, 3, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2],
    [2, 2, 2, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 2, 2, 2],
    [2, 2, 2, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 2, 2, 2],
    [2, 2, 2, 2, 2, 2, 2, 2, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 2, 2, 2],
    [2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 2, 2],
    [2, 2, 2, 2, 2, 1, 1, 2, 2, 1, 1, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2],
    [2, 2, 2, 2, 2, 1, 1, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2],
    [2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2],
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 2, 2, 2, 2, 1, 2, 1, 1, 1, 1, 2, 2],
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 2],
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 2, 2],
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 2],
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1],
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 2],
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 2, 2, 2],
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 2, 2, 2],
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 2, 2, 2],
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 2, 2],
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1],
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 3, 3, 3],
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3],
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3],
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3],
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3],
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3],
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3],
]

/** worldmap.cc WorldEcounTable[row][column]: GVAR_WORLD_TERRAIN for the encounter map */
export const F1_ENCOUNTER_TERRAIN: readonly (readonly number[])[] = [
    [11, 11, 11, 11, 11, 11, 11, 11, 11, 2, 2, 2, 2, 2, 2, 4, 4, 4, 2, 2, 5, 5, 5, 0, 0, 0, 0, 0],
    [11, 11, 11, 11, 11, 11, 11, 11, 11, 2, 2, 2, 2, 2, 2, 4, 4, 4, 4, 5, 5, 5, 5, 5, 0, 0, 0, 0],
    [11, 11, 11, 11, 11, 11, 11, 11, 11, 0, 2, 2, 2, 2, 2, 4, 4, 4, 4, 2, 5, 5, 5, 5, 2, 0, 0, 0],
    [11, 11, 11, 11, 11, 11, 11, 11, 11, 0, 0, 2, 2, 2, 2, 2, 4, 4, 4, 2, 0, 0, 6, 6, 2, 0, 0, 0],
    [11, 11, 11, 11, 11, 11, 11, 11, 11, 0, 0, 0, 2, 2, 2, 2, 4, 4, 2, 2, 0, 0, 6, 6, 2, 0, 0, 0],
    [11, 11, 11, 11, 11, 11, 11, 11, 11, 0, 0, 0, 2, 2, 2, 2, 0, 0, 0, 2, 2, 0, 2, 0, 0, 0, 0, 0],
    [15, 2, 2, 2, 2, 2, 0, 0, 0, 0, 0, 0, 0, 2, 2, 2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0],
    [15, 15, 2, 2, 2, 0, 0, 0, 0, 0, 10, 10, 10, 2, 2, 2, 2, 0, 0, 0, 2, 0, 2, 0, 0, 0, 0, 0],
    [15, 15, 15, 2, 0, 0, 0, 0, 0, 10, 10, 10, 10, 2, 0, 2, 2, 0, 0, 0, 2, 2, 2, 0, 0, 0, 0, 0],
    [15, 15, 15, 0, 0, 0, 0, 0, 0, 10, 10, 10, 10, 2, 2, 2, 7, 7, 7, 7, 0, 0, 0, 0, 0, 0, 0, 0],
    [15, 15, 15, 15, 0, 0, 0, 0, 0, 10, 10, 10, 10, 2, 2, 2, 7, 7, 7, 7, 0, 0, 0, 0, 0, 0, 0, 0],
    [15, 15, 15, 15, 15, 0, 0, 0, 0, 0, 10, 10, 10, 0, 2, 2, 7, 7, 7, 7, 7, 9, 9, 9, 9, 0, 0, 0],
    [15, 15, 15, 15, 15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 2, 0, 8, 8, 0, 9, 9, 9, 9, 9, 0, 0, 0],
    [15, 15, 15, 15, 15, 15, 0, 2, 0, 0, 0, 0, 0, 0, 2, 14, 8, 8, 8, 0, 9, 9, 9, 9, 9, 0, 0, 0],
    [15, 15, 15, 15, 15, 15, 0, 2, 0, 0, 0, 0, 0, 0, 14, 14, 8, 8, 8, 0, 9, 9, 9, 9, 9, 0, 0, 0],
    [15, 15, 15, 15, 15, 15, 1, 1, 1, 3, 1, 1, 1, 1, 1, 14, 8, 8, 8, 8, 8, 9, 9, 9, 9, 10, 1, 1],
    [15, 15, 15, 15, 15, 15, 15, 15, 1, 1, 3, 3, 3, 13, 13, 13, 13, 13, 13, 13, 13, 1, 9, 9, 9, 1, 1, 1],
    [15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 1, 1, 13, 13, 13, 13, 13, 13, 13, 13, 1, 1, 1, 1, 1, 1, 1],
    [15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 13, 13, 13, 13, 13, 13, 13, 13, 13, 13, 3, 1, 1, 1, 1, 1, 1],
    [15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 13, 13, 13, 13, 13, 13, 13, 3, 1, 1, 1, 1, 1, 1],
    [15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 13, 13, 15, 13, 13, 13, 3, 3, 3, 1, 1, 1, 1],
    [15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 1, 1, 3, 3, 3, 3, 3, 1, 1, 1],
    [15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 1, 1, 3, 3, 3, 3, 3, 1, 1, 1],
    [15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 1, 3, 3, 3, 3, 3, 1, 1, 1],
    [15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 1, 3, 3, 3, 12, 12, 12, 12, 1],
    [15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 3, 3, 3, 12, 12, 12, 12, 1],
    [15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 3, 3, 12, 12, 12, 12, 1],
    [15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 3, 12, 12, 12, 12, 12, 1],
    [15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 1, 12, 12, 3, 1, 1, 1],
    [15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 1, 1, 1, 1, 1, 1, 1],
]

/** worldmap.cc city_location: each town's square (column, row) */
export const F1_CITY_LOCATION: readonly (readonly [number, number])[] = [
    [16, 1], // VAULT 13
    [25, 1], // VAULT 15
    [21, 1], // SHADY SANDS
    [17, 10], // JUNKTOWN
    [22, 3], // RAIDERS
    [22, 13], // NECROPOLIS
    [17, 14], // THE HUB
    [12, 9], // BROTHERHOOD
    [3, 1], // MILITARY BASE
    [24, 25], // THE GLOW
    [15, 18], // BONEYARD
    [15, 20], // CATHEDRAL
]

/** worldmap.cc cityXgvar: the GVAR that marks each town known (1) */
export const F1_CITY_GVAR: readonly number[] = [67, 70, 68, 71, 69, 72, 73, 74, 78, 76, 75, 77]

/** worldmap.cc ElevXgvar: per town, the GVARs that mark its town-map entrances known (0 ends) */
export const F1_ENTRANCE_GVARS: readonly (readonly number[])[] = [
    [558, 559, 560, 561, 0, 0, 0],
    [562, 563, 564, 565, 0, 0, 0],
    [566, 567, 568, 0, 0, 0, 0],
    [569, 570, 571, 0, 0, 0, 0],
    [572, 0, 0, 0, 0, 0, 0],
    [573, 574, 575, 0, 0, 0, 0],
    [576, 577, 578, 579, 580, 581, 0],
    [582, 583, 584, 585, 586, 0, 0],
    [587, 588, 589, 590, 591, 0, 0],
    [592, 593, 0, 0, 0, 0, 0],
    [594, 595, 596, 597, 598, 0, 0],
    [599, 600, 0, 0, 0, 0, 0],
]

/** worldmap.cc xlate_town_table: the town of each of the 66 maps (map.h order) */
export const F1_MAP_TOWN: readonly number[] = [
    1, 1, 1, 5, 5, 5, 0, 1, 1, 5, 3, 3, 3, 7, 7, 7, 2, 11, 11, 1, 1, 1, 1, 1, 4, 2, 2, 9, 10, 10, 8, 8, 8, 11, 11, 0, 6,
    6, 6, 6, 6, 6, 9, 9, 10, 10, 10, 11, 8, 1, 1, 1, 1, 1, 1, 7, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0,
]

/** worldmap.cc RandEnctNames[terrain]: the maps a drop or a random encounter loads (null: none) */
export const F1_RANDOM_MAPS: readonly (readonly (string | null)[])[] = [
    ['DESERT1.MAP', 'DESERT2.MAP', 'DESERT3.MAP'],
    ['MOUNTN1.MAP', 'MOUNTN2.MAP', null],
    ['CITY1.MAP', null, null],
    ['COAST1.MAP', 'COAST2.MAP', null],
]

/** worldmap.cc spcl_map_name: the six special encounters */
export const F1_SPECIAL_MAPS: readonly string[] = [
    'FOOT.MAP',
    'TALKCOW.MAP',
    'USEDCAR.MAP',
    'TARDIS.MAP',
    'FSAUSER.MAP',
    'COLATRUK.MAP',
]

export interface F1HotSpot {
    x: number
    y: number
    /** GVAR_LOAD_MAP_INDEX for the map's scripts (the entrance) */
    mapIndex: number
    map: string
}

/** worldmap.cc TownHotSpots: each town map's entrances (the list ends at the first x or y 0) */
export const F1_TOWN_HOTSPOTS: readonly (readonly F1HotSpot[])[] = [
    // VAULT 13
    [
        { x: 202, y: 303, mapIndex: 0, map: 'V13ENT.MAP' },
        { x: 271, y: 282, mapIndex: 1, map: 'VAULT13.MAP' },
        { x: 292, y: 237, mapIndex: 2, map: 'VAULT13.MAP' },
        { x: 309, y: 204, mapIndex: 3, map: 'VAULT13.MAP' },
    ],
    // VAULT 15
    [
        { x: 68, y: 250, mapIndex: 0, map: 'VAULTENT.MAP' },
        { x: 107, y: 209, mapIndex: 1, map: 'VAULTBUR.MAP' },
        { x: 298, y: 187, mapIndex: 2, map: 'VAULTBUR.MAP' },
        { x: 135, y: 290, mapIndex: 3, map: 'VAULTBUR.MAP' },
    ],
    // SHADY SANDS
    [
        { x: 158, y: 192, mapIndex: 1, map: 'SHADYW.MAP' },
        { x: 270, y: 253, mapIndex: 2, map: 'SHADYE.MAP' },
        { x: 314, y: 217, mapIndex: 3, map: 'SHADYE.MAP' },
    ],
    // JUNKTOWN
    [
        { x: 400, y: 317, mapIndex: 3, map: 'JUNKENT.MAP' },
        { x: 304, y: 257, mapIndex: 2, map: 'JUNKKILL.MAP' },
        { x: 200, y: 279, mapIndex: 1, map: 'JUNKCSNO.MAP' },
    ],
    // RAIDERS
    [{ x: 241, y: 398, mapIndex: 1, map: 'RAIDERS.MAP' }],
    // NECROPOLIS
    [
        { x: 398, y: 265, mapIndex: 3, map: 'HOTEL.MAP' },
        { x: 239, y: 224, mapIndex: 2, map: 'HALLDED.MAP' },
        { x: 79, y: 207, mapIndex: 1, map: 'WATRSHD.MAP' },
    ],
    // THE HUB
    [
        { x: 238, y: 78, mapIndex: 1, map: 'HUBENT.MAP' },
        { x: 205, y: 172, mapIndex: 3, map: 'HUBDWNTN.MAP' },
        { x: 128, y: 138, mapIndex: 5, map: 'HUBHEIGT.MAP' },
        { x: 306, y: 137, mapIndex: 2, map: 'HUBOLDTN.MAP' },
        { x: 272, y: 238, mapIndex: 4, map: 'HUBWATER.MAP' },
        { x: 125, y: 216, mapIndex: 0, map: 'DETHCLAW.MAP' },
    ],
    // BROTHERHOOD
    [
        { x: 172, y: 167, mapIndex: 1, map: 'BROHDENT.MAP' },
        { x: 254, y: 194, mapIndex: 2, map: 'BROHD12.MAP' },
        { x: 136, y: 263, mapIndex: 3, map: 'BROHD12.MAP' },
        { x: 280, y: 306, mapIndex: 4, map: 'BROHD34.MAP' },
        { x: 161, y: 373, mapIndex: 5, map: 'BROHD34.MAP' },
    ],
    // MILITARY BASE
    [{ x: 197, y: 83, mapIndex: 0, map: 'MBENT.MAP' }],
    // THE GLOW
    [
        { x: 340, y: 149, mapIndex: 0, map: 'GLOWENT.MAP' },
        { x: 334, y: 195, mapIndex: 1, map: 'GLOW1.MAP' },
    ],
    // BONEYARD
    [
        { x: 276, y: 239, mapIndex: 3, map: 'LAADYTUM.MAP' },
        { x: 229, y: 195, mapIndex: 4, map: 'LABLADES.MAP' },
        { x: 179, y: 185, mapIndex: 5, map: 'LAFOLLWR.MAP' },
        { x: 346, y: 114, mapIndex: 1, map: 'LAGUNRUN.MAP' },
        { x: 285, y: 159, mapIndex: 2, map: 'LARIPPER.MAP' },
    ],
    // CATHEDRAL
    [
        { x: 86, y: 328, mapIndex: 0, map: 'CHILDRN1.MAP' },
        { x: 229, y: 313, mapIndex: 1, map: 'CHILDRN1.MAP' },
    ],
    // SPECIAL 12 (crater)
    [{ x: 235, y: 301, mapIndex: 0, map: 'CHILDEAD.MAP' }],
    // SPECIAL 13 (crater)
    [{ x: 106, y: 64, mapIndex: 0, map: 'MBDEAD.MAP' }],
    // SPECIAL 14
    [{ x: 172, y: 167, mapIndex: 0, map: 'BRODEAD.MAP' }],
]

/** worldmap_walkmask.cc WALKMASK_MASK_DATA (1500 rows of 133 bytes, a bit per pixel, x < 1064) as
 *  alternating runs of clear and set bits, varint-coded, base64 */
const WALKMASK_RUNS =
    '4LgSAqYIA6UIBKQIBqIIBqIIB6EICKAICKAICZ8ICp4IC50IDJwIDZsIDpoID5kID5kIEJgIEJgIEZcIEpYIE5UIFJQIFJQIFJQIFJQIFZMIFZMIFZMIFpIIF5EIGJAIGY8IGo4IG40IHIwIHYsIHooIH4kIH4kIIIgIIIgIIYcIIoYII4UIJIQIJYMIJoIIJ4EIKf8HKv4HK/0HL/kHMPgHMfcHMvYHNPQHNPQHNfMHNfMHNvIHNvIHN/EHN/EHOPAHOe8HOe8HOe8HOe8HOe8HOe8HOu4HOu4HOu4HOu4HOu4HO+0HO+0HPesHPesHPuoHPuoHP+kHP+kHP+kHP+kHP+kHP+kHP+kHP+kHP+kHP+kHPuoHPuoHPOwHO+0HO+0HO+0HOu4HOu4HOu4HOe8HOe8HOe8HOu4HOu4HO+0HO+0HPOwHPesHPuoHP+kHQecHReMHRuIHSOAHSd8HS90HTdsHT9kHUtYHVNQHVtIHV9EHV9EHV9EHWNAHWc8HXMwHYccHY8UHZMQHZsIHZ8EHab8HbLwHbroHb7kHcLgHcbcHcbcHcrYHcrYHcrYHcrYHcrYHcrYHcbcHcLgHbroHbbsHbbsHbLwHa70Har4Hab8HZ8EHZcMHY8UHYccHXsoHXsoHXcsHXMwHW80HW80HW80HWs4HWc8HWc8HWc8HWc8HWc8HWc8HWc8HWs4HW80HXMwHXcsHcLgHcrYHcrYHc7UHc7UHdLQHdbMHdbMHdbMHdbMHdbMHdbMHdbMHdbMHdbMHdbMHdbMHdbMHdbMHdbMHdbMHdrIHd7EHd7EHd7EHd7EHd7EHeLAHeLAHea8Hea8Hea8Hea8Hea8Hea8Hea8Hea8Hea8Hea8Hea8Heq4Heq4Heq4Heq4Heq4He60He60He60HfasHf6kHf6kHggGmB4QBpAeEAaQHhgGiB4cBoQeKAZ4HigGeB44BmgeRAZcHkwGVB5UBkweXAZEHmgGOB5sBjQedAYsHngGKB58BiQegAYgHoQGHB6IBhgeiAYYHowGFB6QBhAelAYMHpQGDB6YBggenAYEHpwGBB6gBgAeoAYAHqQH/BqkB/wapAf8GqQH/BqoB/gaqAf4GqgH+BqoB/garAf0GqwH9BqwB/AauAfoGrgH6Bq8B+QavAfkGsAH4BrIB9ga0AfQGtQHzBrYB8ga3AfEGuAHwBrgB8Aa6Ae4GugHuBrwB7Aa+AeoGvgHqBr8B6Qa/AekGwQHnBsIB5gbEAeQGyAHgBsoB3gbLAd0GzAHcBs0B2wbNAdsGzgHaBs4B2gbRAdcG0QHXBtIB1gbTAdUG0wHVBtQB1AbUAdQG1QHTBtUB0wbVAdMG1QHTBtUB0wbVAdMG1gHSBtYB0gbWAdIG1gHSBtYB0gbXAdEG1wHRBtcB0QbXAdEG2AHQBtgB0AbYAdAG2AHQBtgB0AbYAdAG2AHQBtgB0AbYAdAG1wHRBtcB0QbXAdEG1wHRBtYB0gbWAdIG1gHSBtYB0gbWAdIG1gHSBtYB0gbWAdIG1wHRBtcB0QbXAdEG2AHQBtgB0AbYAdAG2QHPBtkBzwbaAc4G2gHOBtoBzgbaAc4G3AHMBtwBzAbeAcoG3gHKBuAByAbiAcYG5AHEBuQBxAblAcMG5gHCBucBwQbqAb4G7QG7BvABuAbyAbYG8wG1BvUBswb5Aa8G/AGsBv0BqwaAAqgGgQKnBoMCpQaEAqQGhQKjBoYCogaHAqEGhwKhBokCnwaKAp4GigKeBowCnAaNApsGjQKbBo4CmgaPApkGjwKZBpACmAaQApgGkAKYBpACmAaQApgGkAKYBpACmAaQApgGkAKYBo8CmQaPApkGjwKZBo8CmQaOApoGjgKaBo4CmgaOApoGjQKbBo0CmwaNApsGjAKcBowCnAaMApwGjAKcBowCnAaMApwGjAKcBowCnAaMApwGiwKdBosCnQaLAp0GiwKdBosCnQaKAp4GigKeBokCnwaJAp8GiQKfBokCnwaJAp8GiQKfBokCnwaJAp8GiQKfBokCnwaJAp8GiQKfBokCnwaJAp8GiQKfBooCngaKAp4GigKeBosCnQaLAp0GiwKdBosCnQaLAp0GiwKdBosCnQaLAp0GjAKcBo0CmwaNApsGjQKbBo0CmwaOApoGjgKaBo8CmQaPApkGkAKYBpEClwaRApcGkQKXBpEClwaRApcGkQKXBpIClgaSApYGkgKWBpIClgaSApYGkgKWBpIClgaSApYGkgKWBpIClgaSApYGkgKWBpIClgaSApYGkgKWBpEClwaRApcGkQKXBpEClwaRApcGkQKXBpEClwaRApcGkQKXBpEClwaRApcGkQKXBpACmAaQApgGkAKYBpACmAaQApgGkAKYBpACmAaQApgGkAKYBpACmAaPApkGjgKaBo4CmgaNApsGjAKcBosCnQaKAp4GiQKfBocCoQaGAqIGhgKiBoYCogaGAqIGhQKjBoUCowaEAqQGhAKkBoQCpAaEAqQGhAKkBoUCowaGAqIGhwKhBogCoAaKAp4GiwKdBo8CmQaRApcGkgKWBpMClQaVApMGlwKRBpkCjwaaAo4GmwKNBpwCjAadAicP1QWeAiQS1AWgAiAfyQWiAhwiyAWjAholxgWkAhgnxQWkAhYqxAWlAhUrwwWlAhUswgWmAhMtwgWnAhIuwQWnAhEvwQWoAhAvwQWpAg4xwAWqAgo1vwXqAr4F6wK9Be4CugXvArkF8QK3BfICtgX3ArEF+AKwBfwCrAWAA6gFggOmBYcDoQWIA6AFiwOdBYwDnAWOA5oFkAOYBZMDlQWVA5MFlwORBZkDjwWdA4sFnwOJBaADiAWkA4QFsgP2BLQD9AS1A/MEtwMqCb4EvwMgDrsExAMZE7gEyAMVF7QEygMRG7IE+AOwBPkDrwT8A6wE/wOpBIAEqASCBKYEhASkBIkEnwSLBJ0EjAScBI4EmgSQBJgEkQSXBJIElgSUBJQElASUBJUEkwSWBJIEmASQBJsEjQScBIwEnQSLBJ0EiwSeBIoEngSKBJ8EiQSgBIgEoQSHBKEEhwSiBIYEowSFBKUEgwSmBIIEpwSBBKgEgASpBP8DqQT/A6oE/gOqBP4DqwT9A6sE/QOrBP0DqwT9A6wE/AOsBPwDrQT7A60E+wOuBPoDrgT6A64E+gOvBPkDsAT4A7AE+AOwBPgDsQT3A7EE9wOxBPcDsQT3A7IE9gOzBPUDtARYBpYDtQRVCZUDtgRTDJMDtwRRDZMDuARPDpMDuQRNEJIDvARHE5IDvgRFE5IDvgRDFZIDvwRCFpEDwQQ+GZADwgQ8GpADwwQ6G5ADxAQ4HJADxAQ2H48DxQQ1H48DxgQzIY4DxwQyIY4DyAQwIo4DygQuIo4D0AQoIo4D0QQnIo4D0gQmIo4D0gQmIo4D0gQmI40D0wQlJIwD1AQkJIwD1QQiJYwD1gQhJosD1gQgJ4sD1gQfKIsD2AQcKYsD2AQbKosD2QQaK4oD2gQZK4oD2wQXLYkD3AQVM4QD4QQON4ID5gQIOoADqwX9Aq8F+QKwBfgCsQX3ArYF8gLIBeACywXdAs0F2wLPBdkC0AXYAtEF1wLSBdYC2QXPAtoFzgLcBcwC3gXKAt8FyQLhBccC4gXGAuIFxgLjBcUC4wXFAuMFxQLjBcUC4wXFAuMFxQLjBcUC4wXFAuMFxQLjBcUC4wXFAuMFxQLiBcYC4gXGAuIFxgLhBccC4QXHAuEFxwLhBccC4AXIAuAFyALgBcgC4AXIAuAFyALfBckC3wXJAt8FyQLfBckC3wXJAt8FyQLfBckC3wXJAt8FyQLfBckC3wXJAt8FyQLgBcgC4AXIAuAFyALgBcgC4AXIAuAFyALgBcgC4AXIAuEFeQzCAeEFeA7BAeIFdhDAAeIFdRK/AeIFdRO+AeIFcxa9AeIFcxe8AeIFcRu6AeMFcBy5AeUFbCC3AeUFayG3AecFZiW2AecFYym1AegFYCu1AegFXi21AeoFVDW1AesFST+1AewFO0y1AewFOk21Ae0FL1a2Ae8FKlm2AfAFKFm3AfcFIFq3AfkFHVu3AfoFF1+4Af4FEGG5Af8FCGi5AYAGBWq5AYEGA2q6Ae0GuwHtBrsB7Aa8AewGvAHrBr0B6ga+AegGwAHnBsEB5QbDAeIGxgHfBskB3gbKAd4GygHdBssB3AbMAdsGzQHaBs4B2gbOAdoGzgHZBs8B2QbPAdkGzwHaBs4B2gbOAdoGzgHaBs4B2gbOAdsGzQHbBs0B2wbNAdsGzQHcBswB3AbMAdwGzAHdBssB3QbLAd0GywHdBssB3QbLAd0GywHdBssB3QbLAd0GywHdBssB3QbLAd0GywHdBssB3gbKAd8GyQHfBskB3wbJAd8GyQHfBskB3wbJAd8GyQHfBskB4AbIAeEGxwHlBsMB5QbDAesGvQH1BrMB9waxAfgGsAH6Bq4B/AasAf0GqwH+BqoB/wapAYEHpwGCB6YBgwelAYQHpAGFB6MBhgeiAYcHoQGHB6EBiQefAYwHnAGPB5kBkAeYAZEHlwGRB5cBkQeXAZEHlwGSB5YBkweVAZQHlAGVB5MBmAeQAZoHjgGbB40BnAeMAZ0HiwGdB4sBngeKAZ8HiQGgB4gBoQeHAaIHhgGjB4UBoweFAaUHgwGlB4MBpgeCAacHgQGnB4EBqAeAAakHf6kHf6oHfqsHfasHfasHfawHfKwHfKwHfK4Heq4Heq8Hea8HebAHeLEHd7EHd7IHdrIHdrMHdbMHdbMHdbQHdLQHdLQHdLQHdLQHdLQHdLQHdLUHc7YHcrcHcbcHcbgHcLkHb7oHbroHbrsHbbsHbbsHbbsHbbsHbbwHbLwHbL0Ha70Ha70Ha74Har4Har8HacAHaMEHZ8EHZ8IHZsMHZcMHZcMHZcMHZcMHZcMHZcQHZMUHY8YHYsYHYsYHYsYHYsYHYscHYcgHYMkHX8sHXcwHXMwHXM0HW84HWs8HWdEHV9EHV9MHVdUHU9cHUdgHUNgHUNgHUNgHUNgHUNkHT9kHT9oHTtoHTtsHTdsHTdwHTNwHTNwHTNwHTNwHTN0HS90HS90HS94HSuAHSOEHR+EHR+EHR+IHRuIHRuIHRuIHRuIHRuIHRuIHRuMHReMHReMHReMHReMHReMHReMHReQHROQHROQHROUHQ+UHQ+UHQ+UHQ+YHQucHQekHP+kHP+oHPusHPesHPesHPewHPO0HO+0HO+4HOvIHNvIHNvMHNfQHNPUHM/UHM/cHMfcHMfkHL/kHL/kHL/oHLvsHLfwHLPwHLP0HK/4HKv8HKf8HKYAIKIIIJoIIJoMIJYUII4cIIYcIIYgIIIgIIIkIH4oIHooIHosIHYwIHIwIHI0IG44IGo4IGo4IGo8IGY8IGY8IGY8IGY8IGY8IGZAIGJEIF5EIF5IIFpIIFpIIFpIIFpIIFpIIFpIIFpIIFpIIFpEIF5AIGI8IGY0IG4wIHIsIHYoIHooIHooIHooIHooIHokIH4kIH4kIH4kIH4gIIIgIIIgIIIgIIIgIIIcIIYcIIYcIIYYIIocIIYcIIYcIIYcIIYcIIYcIIYcIIYcIIYcIIYcIIYgIIIkIH4kIH4oIHooIHosIHYsIHYwIHIwIHI0IG44IGo4IGpAIGJAIGJAIGJEIF5IIFpMIFZMIFZMIFZMIFZQIFJQIFJUIE5UIE5UIE5UIE5YIEpYIEpYIEpYIEpYIEpYIEpYIEpcIEZcIEZcIEZgIEJgIEJkID5kID5kID5gIEJgIEJgIEJgIEJkID5kID5kID5kID5kID5oIDpsIDZsIDZwIDJwIDJ0IC50IC54ICp4ICp4ICp4ICp8ICZ8ICZ8ICaAICKEIB6EIB6EIB6EIB6EIB6EIB6EIB6EIB6EIB6EIB6EIB6EIB6EIB6EIB6EIB6EIB6EIB6EIB6EIB6AICJ8ICZ4ICp4ICp4ICp0IC50IC5wIDJsIDZsIDZoIDpkID5kIDw=='

let walkmask: Uint8Array | null = null

/** The walk mask as WALKMASK_MASK_DATA bytes: row-major, 133 a row. */
export function f1WalkMask(): Uint8Array {
    if (walkmask) {
        return walkmask
    }
    const bin = atob(WALKMASK_RUNS)
    const out = new Uint8Array(1500 * 133)
    let bit = 0
    let value = 0
    for (let i = 0; i < bin.length;) {
        let run = 0
        let shift = 0
        for (;;) {
            const b = bin.charCodeAt(i++)
            run |= (b & 0x7f) << shift
            shift += 7
            if ((b & 0x80) === 0) {
                break
            }
        }
        if (value) {
            for (let k = 0; k < run; k++) {
                out[(bit + k) >> 3] |= 0x80 >> ((bit + k) & 7)
            }
        }
        bit += run
        value ^= 1
    }
    walkmask = out
    return out
}
