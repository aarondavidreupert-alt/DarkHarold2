// The proto checker's in-page half (tools/protocheck.mjs): proto_data(pid, member) for each pair, as a
// script calls it (CE interpreter_extra.cc opGetProtoData → proto.cc protoGetDataMember).
import { Script } from './scripting.js'

export function protoTry(pairs: [number, number][]): unknown[] {
    const script = Object.create(Script.prototype) as Script
    return pairs.map(([pid, member]) => {
        try {
            return script.proto_data(pid, member)
        } catch (e) {
            return 'error: ' + String((e as Error)?.message ?? e)
        }
    })
}
