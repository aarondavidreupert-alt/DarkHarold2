// Fallout 1's elevators (DH1, gameProfile.ts): fallout1-ce elevator.cc intotal (background,
// labels), btncnt, retvals and keytable, by elevator type (elevator.h). The first 8 are Fallout 2's
// first 8; 8..11 are Vault 13, the Necropolis and the Sierra base's two (wiki/fallout1.md).
import type { Elevator } from '../ceElevators.js'

export const F1_ELEVATORS: readonly Elevator[] = [
    // BROTHERHOOD_OF_STEEL_MAIN
    {
        type: 143,
        labels: -1,
        buttonCount: 4,
        levelLabels: '1234',
        buttons: [
            { mapID: 14, level: 0, tileNum: 18940 },
            { mapID: 14, level: 1, tileNum: 18936 },
            { mapID: 15, level: 0, tileNum: 21340 },
            { mapID: 15, level: 1, tileNum: 21340 },
        ],
    },
    // BROTHERHOOD_OF_STEEL_SURFACE
    {
        type: 143,
        labels: 150,
        buttonCount: 2,
        levelLabels: 'G1',
        buttons: [
            { mapID: 13, level: 0, tileNum: 20502 },
            { mapID: 14, level: 0, tileNum: 14912 },
        ],
    },
    // MASTER_UPPER
    {
        type: 144,
        labels: -1,
        buttonCount: 3,
        levelLabels: '123',
        buttons: [
            { mapID: 33, level: 0, tileNum: 12498 },
            { mapID: 33, level: 1, tileNum: 20094 },
            { mapID: 34, level: 0, tileNum: 17312 },
        ],
    },
    // MASTER_LOWER
    {
        type: 144,
        labels: 145,
        buttonCount: 2,
        levelLabels: '34',
        buttons: [
            { mapID: 34, level: 0, tileNum: 16140 },
            { mapID: 34, level: 1, tileNum: 16140 },
        ],
    },
    // MILITARY_BASE_UPPER
    {
        type: 146,
        labels: -1,
        buttonCount: 3,
        levelLabels: '123',
        buttons: [
            { mapID: 31, level: 0, tileNum: 14920 },
            { mapID: 31, level: 1, tileNum: 14920 },
            { mapID: 32, level: 0, tileNum: 12944 },
        ],
    },
    // MILITARY_BASE_LOWER
    {
        type: 146,
        labels: 147,
        buttonCount: 2,
        levelLabels: '34',
        buttons: [
            { mapID: 32, level: 0, tileNum: 24520 },
            { mapID: 32, level: 1, tileNum: 24520 },
        ],
    },
    // GLOW_UPPER
    {
        type: 146,
        labels: -1,
        buttonCount: 3,
        levelLabels: '123',
        buttons: [
            { mapID: 42, level: 0, tileNum: 22526 },
            { mapID: 42, level: 1, tileNum: 22526 },
            { mapID: 42, level: 2, tileNum: 22526 },
        ],
    },
    // GLOW_LOWER
    {
        type: 146,
        labels: 151,
        buttonCount: 3,
        levelLabels: '346',
        buttons: [
            { mapID: 42, level: 2, tileNum: 14086 },
            { mapID: 43, level: 0, tileNum: 14086 },
            { mapID: 43, level: 2, tileNum: 14086 },
        ],
    },
    // VAULT_13
    {
        type: 148,
        labels: -1,
        buttonCount: 3,
        levelLabels: '123',
        buttons: [
            { mapID: 6, level: 0, tileNum: 14104 },
            { mapID: 6, level: 1, tileNum: 22504 },
            { mapID: 6, level: 2, tileNum: 17312 },
        ],
    },
    // NECROPOLIS
    {
        type: 148,
        labels: -1,
        buttonCount: 3,
        levelLabels: '123',
        buttons: [
            { mapID: 9, level: 0, tileNum: 13704 },
            { mapID: 9, level: 1, tileNum: 23302 },
            { mapID: 9, level: 2, tileNum: 17308 },
        ],
    },
    // SIERRA_1
    {
        type: 148,
        labels: -1,
        buttonCount: 3,
        levelLabels: '123',
        buttons: [
            { mapID: 9, level: 0, tileNum: 13704 },
            { mapID: 9, level: 1, tileNum: 23302 },
            { mapID: 9, level: 2, tileNum: 17308 },
        ],
    },
    // SIERRA_2
    {
        type: 146,
        labels: 152,
        buttonCount: 3,
        levelLabels: '456',
        buttons: [
            { mapID: 43, level: 0, tileNum: 14130 },
            { mapID: 43, level: 1, tileNum: 14130 },
            { mapID: 43, level: 2, tileNum: 14130 },
        ],
    },
]

/** fallout1-ce elevator.cc elevator_select: the floor the gauge starts on — the map's first
 *  floor shifts the level when the floor that many on is used, and the Glow's lower elevator
 *  asked on map 42 steps back two (Fallout 2's Sierra / Military Base steps are not in it). */
export function f1ElevatorStartLevel(type: number, mapID: number, level: number): number {
    const buttons = F1_ELEVATORS[type]?.buttons ?? []
    const index = buttons.findIndex((b) => b.mapID === mapID)
    // retvals rows hold 4 entries, unused ones { 0, 0, -1 }: past the floors there is no tile
    if (index !== -1 && buttons[level + index] !== undefined) {
        level += index
    }
    if (type === F1_ELEVATOR_GLOW_LOWER && mapID === 42) {
        level -= 2
    }
    return level
}

/** fallout1-ce elevator.h ELEVATOR_GLOW_LOWER */
const F1_ELEVATOR_GLOW_LOWER = 7
