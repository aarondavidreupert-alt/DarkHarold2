// Fallout 1's map table (DH1, gameProfile.ts). Fallout 1 has no data/data/maps.txt: the map
// numbers are text/english/game/map.msg entries 0..MAP_COUNT-1 (fallout1-ce map.cc
// map_get_name_idx), each map's music is compiled in (worldmap.cc CityMusic, played by
// PlayCityMapMusic), and every map's dead bodies age (map.cc map_age_dead_critters: no
// MAP_DEAD_BODIES_AGE flag). A map is kept when it is left only if the automap table has it
// (F1_UNSAVED_MAPS).

/** fallout1-ce map.h MAP_COUNT */
export const F1_MAP_COUNT = 66

/** The maps Fallout 1 does not keep when they are left: fallout1-ce map.cc map_save_in_game
 *  erases their .SAV ("Not saving RANDOM encounter map.") when automap.cc YesWriteIndex says
 *  no, i.e. their defam row is -1 (every row is -1 or 0 on all three elevations). The next
 *  visit loads the map file again, as a first visit: the caravan maps' carenctr places the
 *  caravan only then. */
export const F1_UNSAVED_MAPS: ReadonlySet<number> = new Set([
    0, // DESERT1
    1, // DESERT2
    2, // DESERT3
    19, // CITY1
    20, // COAST1
    21, // COAST2
    22, // COLATRUK
    23, // FSAUSER
    49, // MOUNTN1
    50, // MOUNTN2
    51, // FOOT
    52, // TARDIS
    53, // TALKCOW
    54, // USEDCAR
    56, // DESCRVN1
    57, // DESCRVN2
    58, // MNTCRVN1
    59, // MNTCRVN2
    60, // VIPERS
    61, // DESCRVN3
    62, // MNTCRVN3
    63, // DESCRVN4
    64, // MNTCRVN4
    65, // HUBMIS1
])

/** fallout1-ce worldmap.cc CityMusic, by map number */
export const F1_CITY_MUSIC: readonly string[] = [
    '07desert', // DESERT1
    '07desert', // DESERT2
    '07desert', // DESERT3
    '14necro', // HALLDED
    '14necro', // HOTEL
    '14necro', // WATRSHD
    '06vault', // VAULT13
    '13carvrn', // VAULTENT
    '13carvrn', // VAULTBUR
    '14necro', // VAULTNEC
    '12junktn', // JUNKENT
    '12junktn', // JUNKCSNO
    '12junktn', // JUNKKILL
    '04brthrh', // BROHDENT
    '04brthrh', // BROHD12
    '04brthrh', // BROHD34
    '13carvrn', // CAVES
    '11chilrn', // CHILDRN1
    '11chilrn', // CHILDRN2
    '11chilrn', // CITY1
    '07desert', // COAST1
    '07desert', // COAST2
    '07desert', // COLATRUK
    '07desert', // FSAUSER
    '05raider', // RAIDERS
    '15shady', // SHADYE
    '15shady', // SHADYW
    '09glow', // GLOWENT
    '10labone', // LAADYTUM
    '16follow', // LAFOLLWR
    '08vats', // MBENT
    '08vats', // MBSTRG12
    '08vats', // MBVATS12
    '02mstrlr', // MSTRLR12
    '02mstrlr', // MSTRLR34
    '06vault', // V13ENT
    '01hub', // HUBENT
    '13carvrn', // DETHCLAW
    '01hub', // HUBDWNTN
    '01hub', // HUBHEIGT
    '01hub', // HUBOLDTN
    '01hub', // HUBWATER
    '09glow', // GLOW1
    '09glow', // GLOW2
    '10labone', // LABLADES
    '10labone', // LARIPPER
    '10labone', // LAGUNRUN
    '08vats', // CHILDEAD
    '08vats', // MBDEAD
    '07desert', // MOUNTN1
    '07desert', // MOUNTN2
    '07desert', // FOOT
    '07desert', // TARDIS
    '07desert', // TALKCOW
    '07desert', // USEDCAR
    '08vats', // BRODEAD
    '07desert', // DESCRVN1
    '07desert', // DESCRVN2
    '07desert', // MNTCRVN1
    '07desert', // MNTCRVN2
    '07desert', // VIPERS
    '07desert', // DESCRVN3
    '07desert', // MNTCRVN3
    '07desert', // DESCRVN4
    '07desert', // MNTCRVN4
    '01hub', // HUBMIS1
]
