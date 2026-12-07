// tools/protocheck.mjs (the proto checker's CE reference) against fallout2-ce proto.cc protoRead /
// protoItemDataRead, critter.cc protoCritterDataRead and proto.cc protoGetDataMember.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readPro, ceDataMembers, pipelineFields } from '../tools/protocheck.mjs'

/** Big-endian .pro bytes: ints, with `{u8: n}` for a byte. */
function pro(...fields) {
    const parts = fields.map((f) => {
        if (typeof f === 'object') {
            return Buffer.from([f.u8])
        }
        const b = Buffer.alloc(4)
        b.writeInt32BE(f)
        return b
    })
    return Buffer.concat(parts)
}

// a misc item: pid, message id, fid, light distance / intensity, flags, extended flags, sid, type 5,
// material, size, weight, cost, inventory fid, the sound byte '0', then power pid, power type, charges
const misc = pro(516, 51600, 0x00000123, 0, 0, 8, 0x10, -1, 5, 1, 2, 3, 40, 0x07000045, { u8: 48 }, -1, 20, 7)

test('protoRead: an item, its sound byte and its misc data (big-endian)', () => {
    const p = readPro(misc)
    assert.equal(p.type, 0)
    assert.equal(p.messageId, 51600)
    assert.equal(p.itemType, 5)
    assert.equal(p.weight, 3)
    assert.equal(p.inventoryFid, 0x07000045)
    assert.equal(p.soundId, 48)
    assert.deepEqual(p.data, { powerTypePid: -1, powerType: 20, charges: 7 })
})

test('protoCritterDataRead: the damage type is optional (412-byte protos read normal, 0)', () => {
    const stats = (n, v) => Array.from({ length: n }, () => v)
    // header: pid, msg, fid, light distance, intensity, flags, extended flags, sid, head fid, AI, team
    const head = [0x01000010, 1600, 0x01000062, 0, 0, 0x20000000, 0x6000, -1, -1, 3, 1]
    const body = [2, ...stats(35, 5), ...stats(35, 0), ...stats(18, 10), 1, 60, 4]
    const short = readPro(pro(...head, ...body))
    assert.equal(short.data.damageType, 0)
    assert.equal(short.data.killType, 4)
    assert.equal(short.data.skills.length, 18)
    assert.equal(readPro(pro(...head, ...body, 6)).data.damageType, 6)
})

test('protoGetDataMember: an item answers 0-9, 11-15 and the weapon range only for weapons', () => {
    const msg = new Map([
        [51600, 'Gadget'],
        [51601, 'A gadget.'],
    ])
    const m = ceDataMembers(readPro(misc), msg)
    assert.equal(m[1], 'Gadget')
    assert.equal(m[2], 'A gadget.')
    assert.equal(m[13], 3)
    assert.equal(m[15], 0x07000045)
    assert.equal(10 in m, false)
    assert.equal(555 in m, false)
})

test('protoGetDataMember: tiles fall into the misc layout (left out); misc has no description', () => {
    const tile = readPro(pro(0x04000001, 100, 0x04000001, 0, 0, -1, 1))
    assert.deepEqual(ceDataMembers(tile, new Map()), {})
    const m = readPro(pro(0x05000001, 100, 0x05000009, 0, 0, 0x20000000, 0))
    const members = ceDataMembers(m, new Map([[100, 'Exit Grid']]))
    assert.equal(members[1], 'Exit Grid')
    assert.equal(2 in members, false)
    assert.equal(members[7], 0)
})

test('pipelineFields: the JSON matching the .pro gives no difference; a wrong field one', () => {
    const json = {
        pid: 516,
        textID: 51600,
        frmPID: 0x123,
        frmType: 0,
        lightDistance: 0,
        lightIntensity: 0,
        flags: 8,
        extra: {
            itemFlags: 0,
            actionFlags: 0,
            weaponFlags: 0,
            attackMode: 0x10,
            scriptID: -1,
            subType: 5,
            materialID: 1,
            size: 2,
            weight: 3,
            cost: 40,
            invFRM: 0x07000045,
            soundID: 48,
            powerTypePid: -1,
            powerType: 20,
            charges: 7,
        },
    }
    assert.deepEqual(pipelineFields(readPro(misc), json), [])
    json.extra.charges = 8
    assert.deepEqual(pipelineFields(readPro(misc), json), [['misc.charges', 7, 8]])
})
