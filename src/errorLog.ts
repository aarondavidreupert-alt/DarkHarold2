// Error log: every error and warning the game produces (console.error / console.warn, uncaught
// exceptions, rejected promises, and dbgWarn calls even while their category is off), folded into
// one entry per kind of message with a count, the first / last game tick and the map. DH2 addition,
// no CE counterpart; for looking over regularly, not for players.
//
// Two copies:
//   - the game's log: what this game's timeline produced. It goes into every save (saveload.ts
//     `errorLog`), comes back with the load, and is emptied by NEW GAME (gameReset), so a save
//     carries the errors of the play that led to it and none from a timeline that was thrown away
//   - the all-time log in localStorage (`dh2.errorLog`): every game and session on this browser
//
// A leaf module (no imports): logger.ts and the save code call it without import cycles, and
// `npm test` loads it in Node. The game passes the map / tick through setErrorLogContext.

export type ErrorLevel = 'error' | 'warn' | 'uncaught' | 'rejection' | 'dbgwarn'

export interface ErrorEntry {
    level: ErrorLevel
    /** the dbgWarn category */
    category?: string
    /** the first message of this kind (shortened) */
    text: string
    /** the top of its stack, when there was one */
    stack?: string
    count: number
    firstTick?: number
    lastTick?: number
    /** the maps it happened on (the first few) */
    maps: string[]
    /** wall clock ms */
    firstAt: number
    lastAt: number
}

export interface SavedErrorLog {
    version: 1
    /** key → entry */
    entries: { [key: string]: ErrorEntry }
    /** kinds not kept once the log was full */
    dropped: number
}

export interface ErrorContext {
    map?: string
    tick?: number
}

const MAX_ENTRIES = 300
const MAX_TEXT = 400
const MAX_MAPS = 5
const LEVEL_ORDER: ErrorLevel[] = ['uncaught', 'rejection', 'error', 'warn', 'dbgwarn']

/** Messages that are expected and not worth a look (kept, but listed last by errorLogTable). */
const EXPECTED: RegExp[] = [
    /has no \w+: CE \(scripts\.cc scriptExecProc\) would run/, // SCR-11 notice (scripting.ts noteMissingProc)
]

/** Group key: the level, the category, the message with its numbers and quoted parts blanked,
 *  and the top stack frame without line numbers — one bug that repeats with other values is
 *  one entry. */
export function errorKey(level: ErrorLevel, text: string, stack?: string, category?: string): string {
    // a dbgWarn in a frame loop asks for the same key every frame
    if (stack === undefined) {
        const memo = `${level}|${category ?? ''}|${text}`
        let key = keyMemo.get(memo)
        if (key === undefined) {
            if (keyMemo.size > 2000) {
                keyMemo.clear()
            }
            keyMemo.set(memo, (key = groupKey(level, text, undefined, category)))
        }
        return key
    }
    return groupKey(level, text, stack, category)
}
const keyMemo = new Map<string, string>()

function groupKey(level: ErrorLevel, text: string, stack?: string, category?: string): string {
    const msg = text
        .split('\n')[0]
        .replace(/0x[0-9a-f]+/gi, '#')
        .replace(/\d+(\.\d+)?/g, '#')
        .replace(/"[^"]*"|'[^']*'/g, '"…"')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 200)
    const frame = (stack ?? '')
        .split('\n')
        .map((l) => l.trim())
        .find((l) => l.startsWith('at '))
        ?.replace(/:\d+:\d+\)?$/, '')
        .replace(/\?[^)\s]*/, '')
    return `${level}|${category ?? ''}|${msg}${frame ? '|' + frame : ''}`
}

export function isExpected(e: ErrorEntry): boolean {
    return EXPECTED.some((r) => r.test(e.text))
}

export class ErrorLog {
    entries = new Map<string, ErrorEntry>()
    dropped = 0
    /** bumped on every change (the all-time copy saves when it moved) */
    changes = 0

    note(level: ErrorLevel, text: string, ctx: ErrorContext = {}, stack?: string, category?: string, now = Date.now()) {
        const key = errorKey(level, text, stack, category)
        let e = this.entries.get(key)
        if (!e) {
            if (this.entries.size >= MAX_ENTRIES) {
                this.dropped++
                return
            }
            e = {
                level,
                text: text.slice(0, MAX_TEXT),
                count: 0,
                maps: [],
                firstAt: now,
                lastAt: now,
                firstTick: ctx.tick,
            }
            if (category) {
                e.category = category
            }
            if (stack) {
                e.stack = topFrames(stack)
            }
            this.entries.set(key, e)
        }
        e.count++
        e.lastAt = now
        e.lastTick = ctx.tick
        if (ctx.map && !e.maps.includes(ctx.map) && e.maps.length < MAX_MAPS) {
            e.maps.push(ctx.map)
        }
        this.changes++
    }

    clear(): void {
        this.entries.clear()
        this.dropped = 0
        this.changes++
    }

    toJSON(): SavedErrorLog {
        return { version: 1, entries: Object.fromEntries(this.entries), dropped: this.dropped }
    }

    /** Replace the contents with a saved log (an older save without one: empty). */
    restore(saved: SavedErrorLog | undefined | null): void {
        this.clear()
        if (!saved || saved.version !== 1) {
            return
        }
        for (const [k, e] of Object.entries(saved.entries ?? {})) {
            this.entries.set(k, { ...e, maps: [...(e.maps ?? [])] })
        }
        this.dropped = saved.dropped ?? 0
    }

    /** Add another log's counts (the all-time copy collects each session). */
    merge(saved: SavedErrorLog | undefined | null): void {
        if (!saved || saved.version !== 1) {
            return
        }
        for (const [k, e] of Object.entries(saved.entries ?? {})) {
            const mine = this.entries.get(k)
            if (!mine) {
                if (this.entries.size >= MAX_ENTRIES) {
                    this.dropped++
                    continue
                }
                this.entries.set(k, { ...e, maps: [...(e.maps ?? [])] })
                continue
            }
            mine.count += e.count
            mine.firstAt = Math.min(mine.firstAt, e.firstAt)
            mine.lastAt = Math.max(mine.lastAt, e.lastAt)
            for (const m of e.maps ?? []) {
                if (!mine.maps.includes(m) && mine.maps.length < MAX_MAPS) {
                    mine.maps.push(m)
                }
            }
        }
        this.dropped += saved.dropped ?? 0
        this.changes++
    }
}

function topFrames(stack: string): string {
    return stack
        .split('\n')
        .filter((l) => l.trim().startsWith('at '))
        .slice(0, 3)
        .map((l) => l.trim())
        .join('\n')
}

/** Rows for console.table / a report: the worst levels first, then the most frequent; expected
 *  messages last. */
export function errorLogTable(log: SavedErrorLog | undefined | null): {
    level: string
    count: number
    text: string
    maps: string
    ticks: string
}[] {
    const entries = Object.values(log?.entries ?? {})
    entries.sort(
        (a, b) =>
            Number(isExpected(a)) - Number(isExpected(b)) ||
            LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level) ||
            b.count - a.count,
    )
    return entries.map((e) => ({
        level: (e.category ? `${e.level}:${e.category}` : e.level) + (isExpected(e) ? ' (expected)' : ''),
        count: e.count,
        text: e.text.split('\n')[0].slice(0, 160),
        maps: e.maps.join(','),
        ticks: e.firstTick === undefined ? '' : `${e.firstTick}–${e.lastTick ?? ''}`,
    }))
}

// ─── The game's log and the all-time log ─────────────────────────────────────

export const gameErrorLog = new ErrorLog()
export const allTimeErrorLog = new ErrorLog()
const STORAGE_KEY = 'dh2.errorLog'
let context: () => ErrorContext = () => ({})
let suppressConsole = 0

export function setErrorLogContext(fn: () => ErrorContext): void {
    context = fn
}

function partText(p: unknown): string {
    if (p instanceof Error) {
        return p.message
    }
    if (typeof p === 'string') {
        return p
    }
    try {
        return JSON.stringify(p)?.slice(0, 300) ?? String(p)
    } catch {
        return String(p)
    }
}

/** Note one message in both logs. */
export function noteError(level: ErrorLevel, parts: unknown[], category?: string): void {
    let ctx: ErrorContext = {}
    try {
        ctx = context()
    } catch {
        // the game state is half built (boot)
    }
    const err = parts.find((p): p is Error => p instanceof Error)
    // console.error without an Error: where it was called from, past the logging wrappers
    const stack =
        err?.stack ??
        (level === 'error'
            ? new Error().stack
                  ?.split('\n')
                  .filter((l) => !/(errorLog|bugReport|logger)\.[jt]s/.test(l))
                  .join('\n')
            : undefined)
    const text = parts.map(partText).join(' ')
    gameErrorLog.note(level, text, ctx, stack, category)
    allTimeErrorLog.note(level, text, ctx, stack, category)
}

/** logger.ts dbgWarn: noted whether or not its category is on; the console copy it may print is
 *  not noted again. Only the format string (the first argument) goes in: cheap enough per frame. */
export function noteDbgWarn(category: string, args: unknown[], print: () => void): void {
    noteError('dbgwarn', [typeof args[0] === 'string' ? args[0] : partText(args[0])], category)
    suppressConsole++
    try {
        print()
    } finally {
        suppressConsole--
    }
}

/** An error thrown by code typed into the console or evaluated by an agent (its innermost frame is
 *  `<anonymous>`, no game file): not the game's — it filled the log with the agent's own aborts. */
function fromConsole(err: unknown): boolean {
    if (!(err instanceof Error) || !err.stack) {
        return false
    }
    const top = err.stack.split('\n').find((l) => /^\s*at /.test(l)) ?? ''
    return top.includes('<anonymous>') && !/\.js:\d/.test(top)
}

/** Patch console.error / console.warn and listen for uncaught errors; load the all-time log and
 *  write it back every few seconds while it changes (and when the page goes away). */
export function installErrorCapture(): void {
    if (typeof window === 'undefined') {
        return
    }
    const error = console.error.bind(console)
    const warn = console.warn.bind(console)
    console.error = (...args: unknown[]) => {
        if (!suppressConsole) {
            noteError('error', args)
        }
        error(...args)
    }
    console.warn = (...args: unknown[]) => {
        if (!suppressConsole) {
            noteError('warn', args)
        }
        warn(...args)
    }
    window.addEventListener('error', (e) => {
        if (!fromConsole(e.error)) {
            noteError('uncaught', [e.error ?? e.message])
        }
    })
    window.addEventListener('unhandledrejection', (e) => {
        if (!fromConsole(e.reason)) {
            noteError('rejection', [e.reason])
        }
    })
    try {
        allTimeErrorLog.restore(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'))
    } catch {
        // none yet, or unreadable: start over
    }
    let saved = allTimeErrorLog.changes
    const write = () => {
        if (allTimeErrorLog.changes === saved) {
            return
        }
        saved = allTimeErrorLog.changes
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(allTimeErrorLog))
        } catch {
            // storage full: the game's copy in the saves still has it
        }
    }
    setInterval(write, 10000)
    window.addEventListener('pagehide', write)
    // console commands: errorLog() this game's log, errorLog('all') every session's;
    // clearErrorLog('all') empties the all-time log (the game's is the save's)
    const w = window as unknown as Record<string, unknown>
    w.errorLog = (which?: 'all') => {
        const log = which === 'all' ? allTimeErrorLog : gameErrorLog
        console.table(errorLogTable(log.toJSON()))
        return log.dropped ? `${log.dropped} kinds not kept (log full)` : undefined
    }
    w.clearErrorLog = (which?: 'all') => (which === 'all' ? clearAllTimeErrorLog() : gameErrorLog.clear())
}

export function clearAllTimeErrorLog(): void {
    allTimeErrorLog.clear()
    try {
        localStorage.removeItem(STORAGE_KEY)
    } catch {
        // no storage
    }
}
