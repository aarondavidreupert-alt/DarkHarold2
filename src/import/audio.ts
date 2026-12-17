// Browser import, stage export_audio: sound/sfx/*.acm → audio/sfx/<name>.wav (mono, as CE
// plays them) and sound/music/*.acm → audio/music/<name>.wav (the header's channel layout).
// A port of tools/convertAudio.py main (convertSfxDir, convertMusicDir), tools/acmMono.py
// convertAcmMono and tools/acmDecoder.py decode, itself a port of CE's sound_decoder.cc
// (soundDecoderInit, ReadBands, ReadBand_Fmt*, untransform_all, soundDecoderDecode).
//
// CE ref: game_sound.cc — only the background music is played stereo (soundSetChannels(sound, 3));
// sound effects are one mono stream whatever the ACM header claims, so an SFX is the decoded
// sample stream read as one channel at the header's rate (acmMono.py).
//
// The bit reader feeds zeros past the end of the file, as CE's soundDecoderReadNextChunk does,
// so every file decodes to its header's sample count.

import { Sink, SourceFS } from './vfs.js'

export type Progress = (done: number, total: number, label: string) => void

export interface DecodedACM {
    channels: number
    rate: number
    samples: Int16Array
}

export class AcmError extends Error {}

const ACM_MAGIC = 0x032897
const SCALE_OFS = 32768 // _AudioDecoder_scale0 sits in the middle of a 64K-short table

// init_pack_tables
const PACK3_3 = new Uint8Array(32)
const PACK5_3 = new Uint16Array(128) // up to 4 + 4 * 8 + 4 * 64 = 292
const PACK11_2 = new Uint8Array(128)
for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
        for (let m = 0; m < 3; m++) {
            PACK3_3[i + j * 3 + m * 9] = i + j * 4 + m * 16
        }
    }
}
for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 5; j++) {
        for (let m = 0; m < 5; m++) {
            PACK5_3[i + j * 5 + m * 25] = i + j * 8 + m * 64
        }
    }
}
for (let i = 0; i < 11; i++) {
    for (let j = 0; j < 11; j++) {
        PACK11_2[i + j * 11] = i + j * 16
    }
}

/** The LSB-first bit stream of soundDecoderRequireBits / DropBits, zero past EOF. */
class BitReader {
    private buf = 0
    private cnt = 0
    constructor(
        private data: Uint8Array,
        private bp: number,
    ) {}
    /** the next n (≤ 16) bits without consuming them */
    peek(n: number): number {
        while (this.cnt < n) {
            const b = this.bp < this.data.length ? this.data[this.bp] : 0
            this.bp++
            this.buf |= b << this.cnt
            this.cnt += 8
        }
        return this.buf & ((1 << n) - 1)
    }
    skip(n: number): void {
        this.buf >>>= n
        this.cnt -= n
    }
    take(n: number): number {
        const v = this.peek(n)
        this.buf >>>= n
        this.cnt -= n
        return v
    }
}

/** (samples, channels, rate) from the ACM header, or null (acmMono.py acmHeader). */
export function acmHeader(bytes: Uint8Array): { samples: number; channels: number; rate: number } | null {
    if (bytes.length < 12) {
        return null
    }
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    if ((dv.getUint32(0, true) & 0xffffff) !== ACM_MAGIC) {
        return null
    }
    return { samples: dv.getUint32(4, true), channels: dv.getUint16(8, true), rate: dv.getUint16(10, true) }
}

/** Decodes ACM bytes: the header's sample count of 16-bit samples in stream order
 * (interleaved L/R for stereo music). acmDecoder.py decode. */
export function decodeACM(bytes: Uint8Array): DecodedACM {
    return decodeInto(bytes, 0)
}

/** decodeACM with `room` spare bytes before the samples in their buffer (the WAV header). */
function decodeInto(data: Uint8Array, room: number): DecodedACM {
    if (data.length < 14) {
        throw new AcmError('file too short')
    }
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength)
    const magic = dv.getUint32(0, true)
    const fileCnt = dv.getUint32(4, true)
    const channels = dv.getUint16(8, true)
    const rate = dv.getUint16(10, true)
    if ((magic & 0xffffff) !== ACM_MAGIC || magic >>> 24 !== 1) {
        throw new AcmError('not an ACM file')
    }
    const word = dv.getUint16(12, true)
    const levels = word & 0x0f
    const rows = word >> 4 // samples_per_subband
    const cols = 1 << levels // subbands
    const total = rows * cols
    const out = new Int16Array(new ArrayBuffer(room + fileCnt * 2), room, fileCnt)
    if (total === 0) {
        return { channels, rate, samples: out }
    }

    const rd = new BitReader(data, 14)
    const step = Math.max(1, ((2048 / cols) | 0) - 2) // block_samples_per_subband
    const scale = new Int16Array(65536)
    const samples = new Int32Array(total)
    // prev_samples: one (even, odd) wrap pair per level, sub_len wide
    const wrapE: Int32Array[] = []
    const wrapO: Int32Array[] = []
    for (let subLen = cols >> 1; subLen >= 1 && levels; subLen >>= 1) {
        wrapE.push(new Int32Array(subLen))
        wrapO.push(new Int32Array(subLen))
    }

    let pos = 0
    while (pos < fileCnt) {
        const ok = readBands(rd, samples, rows, cols, levels, scale)
        if (ok && levels) {
            untransformAll(samples, rows, cols, step, wrapE, wrapO)
        }
        const n = Math.min(total, fileCnt - pos)
        for (let i = 0; i < n; i++) {
            out[pos + i] = samples[i] >> levels // the Int16Array store keeps the low 16 bits
        }
        pos += n
    }
    return { channels, rate, samples: out }
}

/** ReadBands: the block's scale table, then one coded column per subband. False when a band
 * reader returns 0 (ReadBand_Fail, ReadBand_Fmt31). */
function readBands(
    rd: BitReader,
    s: Int32Array,
    rows: number,
    cols: number,
    levels: number,
    scale: Int16Array,
): boolean {
    const pwr = rd.take(4)
    const val = rd.take(16)
    const count = 1 << pwr
    // written through an unsigned short*, read through short*: the stores wrap at 16 bits
    for (let k = 0; k < count; k++) {
        scale[SCALE_OFS + k] = k * val
        scale[SCALE_OFS - 1 - k] = -(k + 1) * val
    }
    const O = SCALE_OFS
    for (let col = 0; col < cols; col++) {
        const fmt = rd.take(5)
        let r = 0
        let i = col
        switch (fmt) {
            case 0:
                for (; r < rows; r++, i += cols) {
                    s[i] = 0
                }
                break
            case 3:
            case 4:
            case 5:
            case 6:
            case 7:
            case 8:
            case 9:
            case 10:
            case 11:
            case 12:
            case 13:
            case 14:
            case 15:
            case 16: {
                // ReadBand_Fmt3_16: fmt-wide codes, base = scale0 - 2^(fmt-1)
                const base = O - (1 << (fmt - 1))
                for (; r < rows; r++, i += cols) {
                    s[i] = scale[base + rd.take(fmt)]
                }
                break
            }
            case 17: {
                const p1 = scale[O + 1]
                const m1 = scale[O - 1]
                while (r < rows) {
                    const v = rd.peek(3)
                    if (!(v & 1)) {
                        rd.skip(1)
                        s[i] = 0
                        r++
                        i += cols
                        if (r < rows) {
                            s[i] = 0
                            r++
                            i += cols
                        }
                    } else if (!(v & 2)) {
                        rd.skip(2)
                        s[i] = 0
                        r++
                        i += cols
                    } else {
                        rd.skip(3)
                        s[i] = v & 4 ? p1 : m1
                        r++
                        i += cols
                    }
                }
                break
            }
            case 18: {
                const p1 = scale[O + 1]
                const m1 = scale[O - 1]
                for (; r < rows; r++, i += cols) {
                    const v = rd.peek(2)
                    if (!(v & 1)) {
                        rd.skip(1)
                        s[i] = 0
                    } else {
                        rd.skip(2)
                        s[i] = v & 2 ? p1 : m1
                    }
                }
                break
            }
            case 19: {
                const t0 = scale[O - 1]
                const t1 = scale[O]
                const t2 = scale[O + 1]
                const t3 = scale[O + 2]
                const t = [t0, t1, t2, t3]
                while (r < rows) {
                    const v = PACK3_3[rd.take(5)]
                    s[i] = t[v & 3]
                    r++
                    i += cols
                    if (r < rows) {
                        s[i] = t[(v >> 2) & 3]
                        r++
                        i += cols
                    }
                    if (r < rows) {
                        s[i] = t[v >> 4]
                        r++
                        i += cols
                    }
                }
                break
            }
            case 20: {
                const m2 = scale[O - 2]
                const m1 = scale[O - 1]
                const p1 = scale[O + 1]
                const p2 = scale[O + 2]
                while (r < rows) {
                    const v = rd.peek(4)
                    if (!(v & 1)) {
                        rd.skip(1)
                        s[i] = 0
                        r++
                        i += cols
                        if (r < rows) {
                            s[i] = 0
                            r++
                            i += cols
                        }
                        continue
                    }
                    if (!(v & 2)) {
                        rd.skip(2)
                        s[i] = 0
                    } else {
                        rd.skip(4)
                        s[i] = v & 8 ? (v & 4 ? p2 : p1) : v & 4 ? m1 : m2
                    }
                    r++
                    i += cols
                }
                break
            }
            case 21: {
                const m2 = scale[O - 2]
                const m1 = scale[O - 1]
                const p1 = scale[O + 1]
                const p2 = scale[O + 2]
                for (; r < rows; r++, i += cols) {
                    const v = rd.peek(3)
                    if (!(v & 1)) {
                        rd.skip(1)
                        s[i] = 0
                    } else {
                        rd.skip(3)
                        s[i] = v & 4 ? (v & 2 ? p2 : p1) : v & 2 ? m1 : m2
                    }
                }
                break
            }
            case 22: {
                const t = new Int32Array(8)
                for (let k = 0; k < 8; k++) {
                    t[k] = scale[O + k - 2]
                }
                while (r < rows) {
                    const v = PACK5_3[rd.take(7)]
                    s[i] = t[v & 7]
                    r++
                    i += cols
                    if (r < rows) {
                        s[i] = t[(v >> 3) & 7]
                        r++
                        i += cols
                    }
                    if (r < rows) {
                        s[i] = t[v >> 6]
                        r++
                        i += cols
                    }
                }
                break
            }
            case 23: {
                // k = 0..3 → -3, -2, 2, 3
                const t = [scale[O - 3], scale[O - 2], scale[O + 2], scale[O + 3]]
                const p1 = scale[O + 1]
                const m1 = scale[O - 1]
                while (r < rows) {
                    const v = rd.peek(5)
                    if (!(v & 1)) {
                        rd.skip(1)
                        s[i] = 0
                        r++
                        i += cols
                        if (r < rows) {
                            s[i] = 0
                            r++
                            i += cols
                        }
                        continue
                    }
                    if (!(v & 2)) {
                        rd.skip(2)
                        s[i] = 0
                    } else if (!(v & 4)) {
                        rd.skip(4)
                        s[i] = v & 8 ? p1 : m1
                    } else {
                        rd.skip(5)
                        s[i] = t[(v >> 3) & 3]
                    }
                    r++
                    i += cols
                }
                break
            }
            case 24: {
                const t = [scale[O - 3], scale[O - 2], scale[O + 2], scale[O + 3]]
                const p1 = scale[O + 1]
                const m1 = scale[O - 1]
                for (; r < rows; r++, i += cols) {
                    const v = rd.peek(4)
                    if (!(v & 1)) {
                        rd.skip(1)
                        s[i] = 0
                    } else if (!(v & 2)) {
                        rd.skip(3)
                        s[i] = v & 4 ? p1 : m1
                    } else {
                        rd.skip(4)
                        s[i] = t[(v >> 2) & 3]
                    }
                }
                break
            }
            case 26: {
                // k = 0..7 → -4..-1, 1..4
                const t = new Int32Array(8)
                for (let k = 0; k < 8; k++) {
                    t[k] = scale[O + (k >= 4 ? k + 1 : k) - 4]
                }
                while (r < rows) {
                    const v = rd.peek(5)
                    if (!(v & 1)) {
                        rd.skip(1)
                        s[i] = 0
                        r++
                        i += cols
                        if (r < rows) {
                            s[i] = 0
                            r++
                            i += cols
                        }
                        continue
                    }
                    if (!(v & 2)) {
                        rd.skip(2)
                        s[i] = 0
                    } else {
                        rd.skip(5)
                        s[i] = t[(v >> 2) & 7]
                    }
                    r++
                    i += cols
                }
                break
            }
            case 27: {
                const t = new Int32Array(8)
                for (let k = 0; k < 8; k++) {
                    t[k] = scale[O + (k >= 4 ? k + 1 : k) - 4]
                }
                for (; r < rows; r++, i += cols) {
                    const v = rd.peek(4)
                    if (!(v & 1)) {
                        rd.skip(1)
                        s[i] = 0
                    } else {
                        rd.skip(4)
                        s[i] = t[(v >> 1) & 7]
                    }
                }
                break
            }
            case 29: {
                const t = new Int32Array(16)
                for (let k = 0; k < 16; k++) {
                    t[k] = scale[O + k - 5]
                }
                while (r < rows) {
                    const v = PACK11_2[rd.take(7)]
                    s[i] = t[v & 0x0f]
                    r++
                    i += cols
                    if (r < rows) {
                        s[i] = t[v >> 4]
                        r++
                        i += cols
                    }
                }
                break
            }
            case 31: {
                // ReadBand_Fmt31 (Russian localisations): raw 16-bit samples, already transformed
                const n = rows * cols
                for (let k = 0; k < n; k++) {
                    s[k] = (((rd.take(16) ^ 0x8000) - 0x8000) << levels) | 0
                }
                return false
            }
            default:
                return false
        }
    }
    return true
}

/** juggle() of untransform_subband0 / untransform_subband over one level: rows of the
 * (count × len) matrix at `off` in pairs, each output from the old values of the previous
 * pair (wrap = the pair before the first, updated to the last old pair). */
function juggle(a: Int32Array, off: number, count: number, len: number, we: Int32Array, wo: Int32Array): void {
    // column by column, the wrap pair in locals (the block is a few KB: the stride stays in cache)
    const end = off + count * len
    const pair = len * 2
    for (let c = 0; c < len; c++) {
        let pe = we[c]
        let po = wo[c]
        for (let e = off + c; e < end; e += pair) {
            const E = a[e]
            const Od = a[e + len]
            a[e] = 2 * po + pe + E
            a[e + len] = 2 * E - po - Od
            pe = E
            po = Od
        }
        we[c] = pe
        wo[c] = po
    }
}

/** untransform_all: per chunk of `step` rows, subband0 (+1 on the first column of each
 * half-row), then the deeper subbands, each halving sub_len. */
function untransformAll(
    a: Int32Array,
    rows: number,
    cols: number,
    step: number,
    wrapE: Int32Array[],
    wrapO: Int32Array[],
): void {
    for (let row = 0; row < rows; row += step) {
        const n = Math.min(step, rows - row)
        const off = row * cols
        let subLen = cols >> 1
        let subCount = n * 2
        const we0 = wrapE[0]
        const wo0 = wrapO[0]
        juggle(a, off, subCount, subLen, we0, wo0)
        // untransform_subband0 keeps its wrap pair as shorts
        for (let c = 0; c < subLen; c++) {
            we0[c] = (we0[c] << 16) >> 16
            wo0[c] = (wo0[c] << 16) >> 16
        }
        for (let k = 0, i = off; k < subCount; k++, i += subLen) {
            a[i] = a[i] + 1
        }
        let level = 1
        while (subLen > 1) {
            subLen >>= 1
            subCount <<= 1
            juggle(a, off, subCount, subLen, wrapE[level], wrapO[level])
            level++
        }
    }
}

const WAV_HEADER = 44

/** A 16-bit PCM WAV of a buffer from decodeInto(…, WAV_HEADER) (acmDecoder.py write_wav). */
function wavFile(samples: Int16Array, rate: number, channels: number): Uint8Array {
    const bytes = new Uint8Array(samples.buffer, samples.byteOffset - WAV_HEADER, WAV_HEADER + samples.byteLength)
    const dv = new DataView(bytes.buffer, bytes.byteOffset, WAV_HEADER)
    const pcm = samples.byteLength
    dv.setUint32(0, 0x46464952, true) // RIFF
    dv.setUint32(4, 36 + pcm, true)
    dv.setUint32(8, 0x45564157, true) // WAVE
    dv.setUint32(12, 0x20746d66, true) // "fmt "
    dv.setUint32(16, 16, true)
    dv.setUint16(20, 1, true)
    dv.setUint16(22, channels, true)
    dv.setUint32(24, rate, true)
    dv.setUint32(28, rate * channels * 2, true)
    dv.setUint16(32, channels * 2, true)
    dv.setUint16(34, 16, true)
    dv.setUint32(36, 0x61746164, true) // data
    dv.setUint32(40, pcm, true)
    if (!LITTLE_ENDIAN) {
        for (let i = WAV_HEADER; i < bytes.length; i += 2) {
            const t = bytes[i]
            bytes[i] = bytes[i + 1]
            bytes[i + 1] = t
        }
    }
    return bytes
}

const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1

/** A sound effect as CE plays it: the decoded stream as one channel at the header's rate
 * (22050 when it gives none), or null when it does not decode (acmMono.py convertAcmMono). */
export function sfxWav(acm: Uint8Array): Uint8Array | null {
    const header = acmHeader(acm)
    const rate = header && header.rate > 0 ? header.rate : 22050
    let d: DecodedACM
    try {
        d = decodeInto(acm, WAV_HEADER)
    } catch (e) {
        if (e instanceof AcmError) {
            return null
        }
        throw e
    }
    return d.samples.length ? wavFile(d.samples, rate, 1) : null
}

/** Music keeps the header's layout: the decoded stream is interleaved L/R
 * (convertAudio.py convertMusicDir). Null when it does not decode. */
export function musicWav(acm: Uint8Array): Uint8Array | null {
    let d: DecodedACM
    try {
        d = decodeInto(acm, WAV_HEADER)
    } catch (e) {
        if (e instanceof AcmError) {
            return null
        }
        throw e
    }
    return wavFile(d.samples, d.rate, Math.max(1, d.channels))
}

export async function convertAudio(
    src: SourceFS,
    out: Sink,
    opts: { progress?: Progress } = {},
): Promise<{ files: number; bytes: number }> {
    const sfx = src.list(/^sound\/sfx\/[^/]+\.acm$/)
    if (!sfx.length) {
        // convertAudio.main: "need SFX/" — nothing converted, music neither
        return { files: 0, bytes: 0 }
    }
    const music = src.list(/^sound\/music\/[^/]+\.acm$/)
    const tasks = [...sfx.map((p) => ({ p, music: false })), ...music.map((p) => ({ p, music: true }))]
    let files = 0
    let bytes = 0
    for (let i = 0; i < tasks.length; i++) {
        const { p, music: isMusic } = tasks[i]
        const base = p.slice(p.lastIndexOf('/') + 1, -4)
        const dir = isMusic ? 'music' : 'sfx'
        opts.progress?.(i, tasks.length, `${dir}/${base}`)
        const acm = await src.read(p)
        const wav = isMusic ? musicWav(acm) : sfxWav(acm)
        if (!wav) {
            console.warn(`could not decode ${p}`)
            continue
        }
        await out.write(`audio/${dir}/${base}.wav`, wav)
        files++
        bytes += wav.length
    }
    opts.progress?.(tasks.length, tasks.length, 'audio')
    return { files, bytes }
}
