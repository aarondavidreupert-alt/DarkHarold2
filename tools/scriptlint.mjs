// Static script lint (DH2 tooling, `npm run scriptlint`): reads the decompiled scripts
// (data/scripts/*.lua), scripts.lst, the dialog .msg files, the protos and the maps of an install
// and reports what a script asks for that the data does not have:
//   msg     a message_str / gsay_reply / gsay_option / giq_option / gsay_message whose .msg file
//           or line is missing (CE scripts.cc _scr_get_msg_str_speech: nullptr / "Error")
//   lvar    an LVAR index at or past the script's local_vars= in scripts.lst (CE scripts.cc
//           scriptSetLocalVar has no bound: the write lands in the next script's LVARs), and
//           LVAR writes in a script with local_vars=0 (CE ignores them)
//   pid     a PID_* constant whose proto is not in proto/pro.json
//   script  a scripts.lst entry or a map / proto script without a decompiled .lua
//   case    a file DH2 asks for in lower case that exists only in another case (a case-sensitive
//           web server would not find it)
// Vanilla data has gaps of its own; the report lists them all, `--baseline` keeps the known ones.
//
//   node tools/scriptlint.mjs [--data <checkout>] [--checks msg,lvar,pid,script,case] [--json out]
//                             [--baseline file] [--update] [--verbose]

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './gameBrowser.mjs'
import { parseMsgFile } from '../js/data.js'

const here = path.dirname(fileURLToPath(import.meta.url))

/** scripts.lst rows: name (without .int) and local_vars count, by 0-based index. */
export function readScriptsLst(text) {
    return text.split(/\r?\n/).map((l) => {
        const name = l
            .split(/[\s;]/)[0]
            .replace(/\.int$/i, '')
            .toLowerCase()
        const m = /local_vars\s*=\s*(\d+)/i.exec(l)
        return { name, localVars: m ? Number(m[1]) : null }
    })
}

/** `local NAME = <int>` constants of a decompiled script. */
export function scriptConstants(src) {
    const consts = {}
    for (const m of src.matchAll(/^local (\w+) = (-?\d+)\b/gm)) consts[m[1]] = Number(m[2])
    return consts
}

function argsAt(src, start) {
    // the argument list of the call whose '(' is at src[start]
    let depth = 0
    const args = []
    let cur = ''
    for (let i = start; i < src.length; i++) {
        const ch = src[i]
        if (ch === '(') {
            depth++
            if (depth === 1) continue
        } else if (ch === ')') {
            depth--
            if (depth === 0) {
                args.push(cur.trim())
                return args
            }
        } else if (ch === ',' && depth === 1) {
            args.push(cur.trim())
            cur = ''
            continue
        } else if (ch === '"') {
            const end = src.indexOf('"', i + 1)
            cur += src.slice(i, end + 1)
            i = end
            continue
        }
        cur += ch
    }
    return args
}

const value = (expr, consts) => {
    if (/^-?\d+$/.test(expr)) return Number(expr)
    if (expr in consts) return consts[expr]
    return null
}

// the calls that name a message: [function, index of the list arg, index of the number arg]
const MSG_CALLS = [
    ['message_str', 0, 1],
    ['gsay_reply', 0, 1],
    ['gsay_message', 0, 1],
    ['gsay_option', 0, 1],
    ['giq_option', 1, 2],
]

/** The constant message references of a script: [{list, num, line}]. */
export function messageRefs(src, consts) {
    const out = []
    for (const [fn, li, ni] of MSG_CALLS) {
        const re = new RegExp(`\\b${fn}\\(`, 'g')
        for (const m of src.matchAll(re)) {
            const args = argsAt(src, m.index + fn.length)
            const list = value(args[li] ?? '', consts)
            const num = value(args[ni] ?? '', consts)
            if (list === null || num === null) continue
            out.push({ list, num, line: src.slice(0, m.index).split('\n').length, fn })
        }
    }
    return out
}

/** The constant LVAR indices a script reads and writes: {reads: Set, writes: Set}. */
export function lvarRefs(src, consts) {
    const reads = new Set()
    const writes = new Set()
    for (const [fn, set] of [
        ['local_var', reads],
        ['set_local_var', writes],
    ]) {
        for (const m of src.matchAll(new RegExp(`\\b${fn}\\(`, 'g'))) {
            const v = value(argsAt(src, m.index + fn.length)[0] ?? '', consts)
            if (v !== null) set.add(v)
        }
    }
    return { reads, writes }
}

/** Files of a folder by lower-case name → the name on disk. */
function dirIndex(dir) {
    const idx = new Map()
    try {
        for (const f of fs.readdirSync(dir)) idx.set(f.toLowerCase(), f)
    } catch {
        // no folder
    }
    return idx
}

export function lint(dataRoot, checks) {
    const findings = []
    const add = (kind, key, text) => findings.push({ kind, key, text })
    const scriptsDir = path.join(dataRoot, 'data/scripts')
    const dialogDir = path.join(dataRoot, 'data/text/english/dialog')
    const lst = readScriptsLst(fs.readFileSync(path.join(scriptsDir, 'scripts.lst'), 'latin1'))
    const luaIdx = dirIndex(scriptsDir)
    const msgIdx = dirIndex(dialogDir)
    const msgCache = new Map()
    const msgOf = (name) => {
        if (!msgCache.has(name)) {
            const f = msgIdx.get(`${name}.msg`)
            msgCache.set(
                name,
                f
                    ? new Set(parseMsgFile(fs.readFileSync(path.join(dialogDir, f), 'latin1'), name).map((e) => e.num))
                    : null,
            )
        }
        return msgCache.get(name)
    }
    let pro = null
    try {
        pro = JSON.parse(fs.readFileSync(path.join(dataRoot, 'proto/pro.json'), 'utf8'))
    } catch {
        // no protos
    }
    const PRO_TYPES = ['items', 'critters', 'scenery', 'walls', 'tiles', 'misc']
    const hasProto = (pid) => {
        const t = PRO_TYPES[(pid >>> 24) & 0xff]
        return !!t && !!pro?.[t]?.[String(pid & 0xffffff)]
    }

    const listed = new Set(lst.map((r) => r.name))
    const scripts = [...luaIdx.keys()].filter((f) => f.endsWith('.lua')).sort()
    let orphans = 0
    for (const f of scripts) {
        const name = f.replace(/\.lua$/, '')
        // a .int that scripts.lst does not list never runs (abel, the test scripts …)
        if (!listed.has(name)) {
            orphans++
            continue
        }
        const src = fs.readFileSync(path.join(scriptsDir, luaIdx.get(f)), 'utf8')
        const consts = scriptConstants(src)
        if (checks.includes('msg')) {
            const seen = new Set()
            for (const r of messageRefs(src, consts)) {
                const k = `${r.list}:${r.num}`
                if (seen.has(k)) continue
                seen.add(k)
                if (r.list <= 0 || r.num < 0) continue // (0,0) / (-1,-1) / (-2,-2): CE's special lists
                const row = lst[r.list - 1]
                if (!row) {
                    add(
                        'msg',
                        `${name} ${k}`,
                        `${name}:${r.line} ${r.fn}(${r.list}, ${r.num}): no script ${r.list} in scripts.lst`,
                    )
                    continue
                }
                const msgs = msgOf(row.name)
                if (msgs === null) {
                    add(
                        'msg',
                        `${name} ${row.name}.msg`,
                        `${name}:${r.line} ${r.fn}(${r.list}, ${r.num}): no ${row.name}.msg`,
                    )
                } else if (!msgs.has(r.num)) {
                    add(
                        'msg',
                        `${name} ${k}`,
                        `${name}:${r.line} ${r.fn}(${r.list}, ${r.num}): ${row.name}.msg has no line ${r.num}`,
                    )
                }
            }
        }
        if (checks.includes('lvar')) {
            const row = lst.find((x) => x.name === name)
            const { reads, writes } = lvarRefs(src, consts)
            const n = row?.localVars
            if (row && n !== null) {
                const over = [...new Set([...reads, ...writes])].filter((v) => v >= n).sort((a, b) => a - b)
                if (n === 0 && writes.size) {
                    add(
                        'lvar',
                        `${name} none`,
                        `${name}: writes LVARs ${[...writes].sort((a, b) => a - b).join(', ')} with local_vars=0 (CE ignores the writes)`,
                    )
                } else if (over.length) {
                    add(
                        'lvar',
                        `${name} over`,
                        `${name}: LVARs ${over.join(', ')} at or past local_vars=${n} (CE: the next script's LVARs)`,
                    )
                }
            }
        }
        if (checks.includes('pid') && pro) {
            for (const [k, v] of Object.entries(consts)) {
                if (!k.startsWith('PID_') || v <= 0) continue
                if (!new RegExp(`\\b${k}\\b`).test(src.slice(src.indexOf('\nfunction ')))) continue // unused
                if (!hasProto(v)) add('pid', `${name} ${k}`, `${name}: ${k} = ${v} has no proto`)
            }
        }
    }

    if (checks.includes('script')) {
        lst.forEach((row, i) => {
            if (row.name && !luaIdx.has(`${row.name}.lua`))
                add('script', `lst ${row.name}`, `scripts.lst ${i}: ${row.name} has no .lua`)
        })
        for (const f of fs.readdirSync(path.join(dataRoot, 'maps'))) {
            if (!f.endsWith('.json') || f.endsWith('.images.json')) continue
            let m
            try {
                m = JSON.parse(fs.readFileSync(path.join(dataRoot, 'maps', f), 'utf8'))
            } catch {
                continue
            }
            const map = f.replace(/\.json$/, '')
            const names = new Set()
            if (m.script) names.add(String(m.script).toLowerCase())
            for (const lv of m.levels ?? [])
                for (const o of lv.objects ?? []) if (o.script) names.add(String(o.script).toLowerCase())
            for (const s of names) {
                if (!luaIdx.has(`${s.replace(/\.int$/, '')}.lua`))
                    add('script', `map ${map} ${s}`, `map ${map}: script ${s} has no .lua`)
            }
        }
    }

    if (checks.includes('case')) {
        for (const [lower, real] of msgIdx)
            if (lower !== real) add('case', `dialog ${real}`, `data/text/english/dialog/${real}: DH2 asks for ${lower}`)
        for (const [lower, real] of luaIdx)
            if (lower !== real && lower.endsWith('.lua'))
                add('case', `scripts ${real}`, `data/scripts/${real}: DH2 asks for ${lower}`)
    }
    return { findings, orphans }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2)
    const opt = (n, d) => {
        const i = args.indexOf(n)
        return i >= 0 ? args[i + 1] : d
    }
    const data = path.resolve(
        opt('--data', process.env.AUTOCHECK_DATA ?? dataDir(path.join(here, '..'), undefined) ?? path.join(here, '..')),
    )
    const checks = (opt('--checks', 'msg,lvar,pid,script,case') ?? '').split(',')
    const t0 = Date.now()
    const { findings, orphans } = lint(data, checks)
    const baseFile = opt('--baseline', null)
    let known = new Set()
    if (baseFile && fs.existsSync(baseFile)) known = new Set(JSON.parse(fs.readFileSync(baseFile, 'utf8')))
    const fresh = findings.filter((f) => !known.has(`${f.kind} ${f.key}`))
    const byKind = {}
    for (const f of findings) byKind[f.kind] = (byKind[f.kind] ?? 0) + 1
    for (const kind of checks) {
        const list = (args.includes('--verbose') ? findings : fresh).filter((f) => f.kind === kind)
        process.stdout.write(
            `${kind}: ${byKind[kind] ?? 0} findings${known.size ? `, ${fresh.filter((f) => f.kind === kind).length} new` : ''}\n`,
        )
        for (const f of list.slice(0, args.includes('--verbose') ? Infinity : 40)) process.stdout.write(`  ${f.text}\n`)
    }
    const out = opt('--json', null)
    if (out) fs.writeFileSync(out, JSON.stringify(findings, null, 1))
    if (baseFile && args.includes('--update')) {
        fs.writeFileSync(baseFile, JSON.stringify(findings.map((f) => `${f.kind} ${f.key}`).sort(), null, 1) + '\n')
    }
    process.stdout.write(`(${orphans} decompiled scripts not in scripts.lst skipped)\n`)
    process.stdout.write(
        `scriptlint: ${findings.length} findings (${((Date.now() - t0) / 1000).toFixed(1)} s)${known.size ? `, ${fresh.length} new` : ''}\n`,
    )
    process.exitCode = known.size && fresh.length ? 1 : 0
}
