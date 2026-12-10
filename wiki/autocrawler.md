# AutoCrawler — Design Document

**Status:** Implemented (`src/autocrawler.ts`)  
**Scope:** Automated testing harness for dialogue and combat systems  
**Author:** Claude (research pass + implementation, 2026-05-27)

---

## 1. Concept

Two standalone crawler modules that exercise the engine's dialogue and combat
systems without any manual input. Neither requires image comparison or LLMs.
All assertions are pure state checks.

### 1.1 NPC Dialogue Crawler

For every NPC on a given map that has a `talk_p_proc`:

1. Teleport the player to an adjacent hex.
2. Call `Scripting.talk(npc._script, npc)` to trigger the NPC's talk procedure.
3. Wait for `globalState.uiMode === UIMode.dialogue`.
4. Collect all visible dialogue option buttons from the DOM.
5. Click through every option (one at a time, re-entering dialogue if the NPC
   loops), recording each reply text and option label.
6. Verify `globalState.uiMode === UIMode.none` when done.
7. Log any stuck state (uiMode never returned to `none`) or thrown exception.
8. If `globalState.inCombat` becomes true at any point, abort gracefully:
   call `Combat.forceEnd()`, log the NPC as "combat-triggering", and continue
   to the next NPC.

### 1.2 Combat Crawler

For every critter on the map that is alive and flagged or presumed hostile:

1. Teleport the player to an adjacent hex.
2. Set `critter.hostile = true` and call `Combat.start()` to enter combat.
3. Wait for `globalState.inCombat === true` and
   `globalState.combat.inPlayerTurn === true`.
4. Call `globalState.combat.nextTurn()` — this is "End Turn".
5. Wait for the AI to finish all its turns (poll until `inPlayerTurn` is true
   again, with a timeout).
6. Verify that `globalState.combat` is still non-null and not stuck in an
   infinite loop (turn counter is advancing).
7. Call `Combat.forceEnd()` to abort the encounter.
8. Log any stuck state, uncaught exception, or AI recursion bail-out.

### 1.3 Engine-Speed Operation

Both crawlers must run at engine speed — not real time. This depends on a
`step()` shim that drives `heart._tick` without waiting for
`requestAnimationFrame`. See §3.1 for the exact approach.

---

## 2. Code Findings

### 2.1 `src/heart.ts` — Tick / rAF Loop

`heart.ts` is a Love 2D–style shell. The game loop lives in `Heart._tick(time)`:

```
_tick(time: number) {
    // frame-rate gate (target 30 FPS)
    if (frameAccum >= targetTickTime) {
        heart.update(dt)   // <-- all game logic
        heart.draw()       // <-- renderer
    }
    window.requestAnimationFrame(heart._tick)  // <-- always re-schedules
}
```

**Key observations:**
- `heart._tick` is a plain method — it can be called directly with a synthetic
  timestamp.
- It always appends a new rAF at the end, so repeated direct calls accumulate
  parallel rAF loops. **Implemented fix:** `heart._stepOnly(time)` was added;
  it runs the same update/draw logic without re-scheduling rAF. `debug.step()`
  and `autocrawler.stepEngine()` both call `_stepOnly` — not `_tick`.
- `debug.step()` is exported from `src/debug.ts` and available in DevTools via
  `const { debug } = await import('./js/debug.js')`.

### 2.2 `src/globalState.ts` — Queryable State

All state the crawler needs is directly readable:

| Field | Type | Relevant for |
|---|---|---|
| `globalState.uiMode` | `UIMode` | Dialogue crawler — assert `UIMode.none` |
| `globalState.inCombat` | `boolean` | Both crawlers |
| `globalState.combat` | `Combat \| null` | Combat crawler — `inPlayerTurn`, `nextTurn()`, `forceEnd()` |
| `globalState.gMap` | `GameMap` | Map scan — `getObjects()` |
| `globalState.player` | `Player` | Teleport — set `player.position` |
| `globalState.currentElevation` | `number` | Filter objects to current elevation |
| `globalState.eventLog` | `EventLogEntry[]` | Structured log for post-run analysis |

`window.globalState` is available in the browser console.
`window.exportEventLog()` can dump the event log as JSON after a run.

### 2.3 `src/scripting.ts` — Dialogue Internals

The exported surface the crawler uses:

- `Scripting.talk(script, obj)` — sets `self_obj`, calls `script.talk_p_proc()`.
  Safe to call directly if (and only if) the object has `_script.talk_p_proc`.
- `Scripting.dialogueReply(id)` — fires option proc at index `id`, then either
  loops or calls `dialogueExit()`.
- `Scripting.dialogueEnd()` — equivalent to clicking [Done]; calls
  `dialogueExit()`.
- `Scripting.reenterDialogue()` — replays the current NPC's talk proc for
  NPCs that re-enter.

The VM halt cycle: `gsay_end()` sets `vm.halted = true`. `dialogueExit()`
resumes via `vm.pc = vm.popAddr(); vm.run()`. This means **dialogue is
asynchronous** — the VM pauses mid-execution and waits for `dialogueReply` or
`dialogueEnd` to be called from outside. The crawler must poll `uiMode` after
triggering talk, not assume synchronous completion.

Dialogue option accumulation: option procs live in the module-private array
`dialogueOptionProcs`. The DOM is the only public surface for reading options
— the crawler queries `#dialogueBoxTextArea` children and calls `.click()` on
them directly (no `data-id` attributes; each child element is a clickable div).

### 2.4 `src/debug.ts` — Existing Hooks

The `debug` object (available in DevTools via `import('./js/debug.js')`) offers:

- `debug.teleport(mapName)` — loads a new map.
- `debug.addXP`, `debug.setHP`, `debug.setKarma` — stat manipulation.
- `debug.combatLog()` — returns `globalState.eventLog`.
- `debug.giveItem(pid)` — inventory injection.

**What is missing for the crawler:**
- No "move player to tile" (must set `globalState.player.position` directly).
- No "trigger dialogue on object" (must call `Scripting.talk` directly).
- No "start combat against specific critter" (must set `.hostile` and call
  `Combat.start()`).
- No `step()` function.

All of these can be added to `debug.ts` without touching engine code.

### 2.5 `src/combat.ts` — Combat Start / End

- `Combat.start(forceTurn?)` — static factory. Guards against re-entry via the
  module-private `combatActive` bool; ignores a second call if already active.
  Builds the combatant list from `gMap.getObjects()`, enrolling all non-dead
  critters with a valid `teamNum`.
- `combat.end()` — only terminates if `numActive === 0`. The crawler should
  not rely on this; use `forceEnd()` instead.
- `combat.forceEnd()` — force-terminates regardless of active combatants.
  Resets `globalState.inCombat`, nulls `globalState.combat`, defers
  `combatActive = false` via `Promise.resolve().then(...)`.
- `combat.nextTurn()` — the "End Turn" action. When called on the player's
  turn, advances to the next critter and executes AI turns.
- `combat.inPlayerTurn` — true when it is the player's turn.
- `isCombatActive()` (exported) — safe external re-entry check.

The AI (`doAITurn`) is deeply callback-based: it fires walk animations that
call `doAITurn(depth+1)` on completion. **The AI turn does not complete
synchronously.** The crawler must poll `combat.inPlayerTurn` after calling
`nextTurn()`.

---

## 3. Feasibility Analysis

### 3.1 Is `step()` Feasible?

Yes, with caveats.

**Implemented `step()` approach (uses `_stepOnly`, not `_tick`):**

```typescript
// In debug.ts
function step(dtMs: number = (heart._targetTickTime ?? 33) + 1): void {
    if (!Config.engine.debug) return
    if (heart._lastTick === undefined) return
    heart._stepOnly(heart._lastTick + dtMs)
}
```

`heart._stepOnly` runs update/draw for one logical frame without calling
`requestAnimationFrame`, so repeated calls never spawn extra rAF loops.
Adding 1 ms over `_targetTickTime` guarantees the frame-rate accumulator
crosses the threshold on every call. `_dt` is clamped to `Math.max(0, ...)`
so synthetic steps that run ahead of real rAF timestamps cannot produce a
negative frame accumulator.

**The deeper catch — async operations:**  
Neither dialogue nor combat is synchronous. Walk animations, VM halts, and AI
turns all complete via callbacks or `setTimeout`. A single `step()` call only
advances the engine clock by one frame. For the crawler to observe state
changes from async operations (e.g., "wait until dialogue options appear"),
it must poll in a loop. The recommended pattern:

```typescript
async function waitFor(pred: () => boolean, timeoutMs = 5000): Promise<boolean> {
    const deadline = performance.now() + timeoutMs
    while (!pred()) {
        step()
        await new Promise(r => setTimeout(r, 0))  // yield to microtask queue
        if (performance.now() > deadline) return false
    }
    return true
}
```

This advances the engine one frame per iteration while yielding to let
callbacks fire. It is not "instant" (limited by event loop), but it is far
faster than real-time and does not depend on visual rendering.

### 3.2 Which Existing Hooks Are Reusable?

| Hook | Reuse as-is | Needs addition |
|---|---|---|
| `globalState.uiMode` | Yes — read directly | — |
| `globalState.inCombat` | Yes | — |
| `globalState.gMap.getObjects()` | Yes | — |
| `globalState.eventLog` | Yes | — |
| `window.exportEventLog()` | Yes | — |
| `Scripting.talk()` | Yes | — |
| `Scripting.dialogueReply()` | Yes | — |
| `Combat.start()` / `forceEnd()` | Yes | — |
| `debug.teleport()` | Yes | — |
| `debug.ts` — `step()` | No | Must add |
| `debug.ts` — `movePlayer(tileNum)` | No | Must add |
| `debug.ts` — `listTalkableNPCs()` | No | Must add |
| `debug.ts` — `runDialogueCrawler(mapName)` | No | Must add |
| `debug.ts` — `runCombatCrawler(mapName)` | No | Must add |

---

## 4. Edge Cases

### 4.1 NPC List Edge Cases

- **No `talk_p_proc`**: `Scripting.talk` calls `script.talk_p_proc()` directly.
  If the function is undefined, this will throw. Always guard:
  `if (!obj._script?.talk_p_proc) skip`.
- **Dead critters** (`critter.dead === true`): skip.
- **Player object** (`critter.isPlayer`): skip.
- **Wrong elevation**: `gMap.getObjects()` without arguments defaults to
  `this.currentElevation` (see `src/map.ts:85-87`), so only objects on the
  active elevation are returned — no extra elevation filter needed.
- **Missing `_script`**: objects without a script cannot talk.
- **Critters that go hostile on `talk_p_proc`**: some NPCs call
  `attack_complex` from their talk proc (e.g., territorial critters). Detect
  via `globalState.inCombat` immediately after calling `talk()`.
- **Infinite dialogue loops**: some NPCs' scripts never exhaust their option
  list. Track visited `(npcUID, optionLabel)` pairs and skip already-visited
  options. Apply a hard limit (e.g., 50 option-clicks per NPC).
- **INT-gated options** (`giq_option`): options only appear if player INT meets
  the threshold. The crawler should test with a known player INT value, not
  test exhaustively across all INT values.
- **Barter mode**: `gdialog_mod_barter` switches `uiMode` to `UIMode.barter`.
  The crawler should treat this as a valid terminal state (not a stuck state)
  and call `uiEndDialogue()` to exit.
- **Critters with no AI packet**: some critters have an `aiNum` that maps to
  nothing in `AI.TXT`. `new AI(critter)` throws. The combat crawler must
  catch this — such critters are not valid combat targets.

### 4.2 Combat Crawler Edge Cases

- **`combatActive` re-entry guard**: `Combat.start()` is a no-op if called
  while `combatActive === true`. The crawler must ensure `isCombatActive()`
  is false before starting a new encounter (i.e., the previous `forceEnd()`
  has settled — the `Promise.resolve().then(...)` deferred reset means there
  is a one-tick delay).
- **AI recursion bail-out**: `doAITurn` bails out at `Config.combat.maxAIDepth`
  and calls `nextTurn()`. This is already logged in `eventLog` with
  `action: 'ai-bailout'`. The crawler should check for bail-outs in the log.
- **Critters that die before attacking**: if a critter is at 1 HP and the
  player is adjacent, combat may end immediately. `combat.end()` checks
  `numActive === 0`; if true, it cleans up before `forceEnd()` is needed.
- **Team enrollment**: `Combat.start()` (player-initiated) enrolls all NPC
  teams on the map. A crawler triggering combat on critter A may pull
  critter B into the fight. The crawler should reset critter `.hostile` flags
  to false on non-target critters before calling `Combat.start()`.
- **Player death**: if player HP reaches 0 during a crawler combat, the engine
  will fire `critterDamage` on the player. There is no "respawn" hook. The
  crawler should run with player HP set to max via `debug.setHP()`.
- **Walk callbacks in `doAITurn`**: AI movement uses `walkTo(target, ...,
  callback)` where the callback fires after the animation completes. These
  animations are time-based. During crawler steps, they may not complete
  between `step()` calls. The poll-and-wait pattern handles this, but the
  timeout must be generous (recommend 10 s per AI turn).

---

## 5. Suggestions

### 5.1 Crawler Log Format

Each crawl run should produce a structured JSON report, parallel to
`globalState.eventLog` but crawler-specific:

```json
{
  "map": "artemple",
  "type": "dialogue",
  "timestamp": 1716777600000,
  "npcs": [
    {
      "uid": 42,
      "name": "Acolyte",
      "tileNum": 18040,
      "status": "ok",
      "optionsSeen": 3,
      "optionLabels": ["Tell me about the Overseer.", "Goodbye.", "[Done]"],
      "replies": ["The Overseer? He's..."],
      "durationMs": 210
    },
    {
      "uid": 77,
      "name": "Guard",
      "status": "combat-triggered",
      "durationMs": 44
    }
  ]
}
```

This can be downloaded as a file via the same Blob-URL trick used by
`window.exportEventLog()`.

### 5.2 Teleport Approach for Player Positioning

Rather than using `debug.teleport()` (which loads a whole new map), the
crawler should move the player within the loaded map by setting
`globalState.player.position` directly:

```typescript
globalState.player.position = fromTileNum(adjacentTile)
centerCamera(globalState.player.position)
```

`fromTileNum` is in `src/tile.ts`; `centerCamera` is in `src/renderer.ts`.

### 5.3 Dialogue Option Discovery

The crawler does not need to parse `dialogueOptionProcs` (module-private).
It can query DOM option buttons:

```typescript
const buttons = document.querySelectorAll('#dialogueOptions .dialogueOption')
// Each button has an onclick that calls Scripting.dialogueReply(id)
```

Alternatively, add a `Scripting.getDialogueOptionCount(): number` export that
returns `dialogueOptionProcs.length` — this avoids DOM coupling entirely.

### 5.4 Deterministic Random for Reproducibility

`src/scripting.ts` exports `Scripting.seed(n)` (module-private, not exported).
For reproducible crawler runs, expose `Scripting.setSeed(n)` and call it before
each crawl. This ensures combat outcomes (hit rolls, critical rolls) are
identical across runs, making regressions detectable.

### 5.5 Config Flags to Silence During Crawl

These `Config` flags reduce noise during a crawl run:

```typescript
Config.scripting.debugLogShowType.stub = false
Config.scripting.debugLogShowType.dialogue = false
Config.combat.difficultyModifier = 100   // neutral
```

Add a `crawlerMode: boolean` flag in `Config` that sets all of these in one
call.

---

## 6. Open Questions

1. **Frame-rate gating during `waitFor`**: `heart._tick` only calls
   `heart.update(dt)` if `_frameAccum >= _targetTickTime`. With `step()` always
   passing `_targetTickTime` as `dtMs`, this always opens the gate — but should
   the crawler care about the FPS counter being corrupted? (Probably not.)

2. **DOM availability**: `uiStartDialogue` and `uiEndDialogue` manipulate
   `document.getElementById('dialogueContainer')`. In a headless test context
   (no real browser), these will throw. The crawler as designed is
   **browser-only**. Is that acceptable, or should we add a headless mode with
   DOM stubs?

3. **Multi-elevation maps**: `gMap.getObjects()` appears to return all objects
   across all elevations. Should the crawler crawl all elevations, or only the
   current one? Changing elevation via `gMap.changeElevation(n, true)` is
   possible but may trigger map scripts.

4. **Scripted teleports / `move_to` during talk**: some NPCs call `move_to` on
   the player during their talk proc (e.g., escort scripts). This could move
   the player mid-crawl. Should the crawler save and restore player position
   after each NPC?

5. **Stuck VM detection**: the VM halts with `vm.halted = true` and only
   resumes when `dialogueReply` or `dialogueEnd` is called. If a script
   crashes before calling `gsay_end`, `uiMode` may be stuck at `UIMode.dialogue`
   with no options visible. The `waitFor` timeout covers this — but should we
   also check for `halted` with zero options as a distinct "no-options" stuck
   state?

6. **Spatial scripts**: some scripted triggers (spatial_p_proc) fire when the
   player enters a tile. Teleporting the player to an NPC's adjacent hex might
   trip spatial triggers. Should the crawler disable spatial scripts during a
   run?

---

## 7. Implementation Order

### Phase 0 — Infrastructure (no engine changes)

1. Add `step(dtMs?)` to `debug.ts` — calls `heart._tick` with a synthetic
   timestamp.
2. Add `movePlayer(tileNum: number)` to `debug.ts` — sets player position and
   centers camera.
3. Add `crawlerMode(on: boolean)` to `debug.ts` — sets Config flags to silence
   noise.
4. Write `waitFor(pred, timeoutMs)` as a local helper in the crawler module.

### Phase 1 — Map Scanner

5. Write `listTalkableNPCs(): Critter[]` — filters `gMap.getObjects()` for
   critters with `_script.talk_p_proc`, excluding dead, player, and
   wrong-elevation objects.
6. Write `listHostileCritters(): Critter[]` — same filter but for critters
   with a valid `aiNum` and no `talk_p_proc` (or explicitly flagged hostile).

### Phase 2 — NPC Dialogue Crawler

7. Implement the dialogue crawl loop: for each NPC, move player adjacent,
   call `Scripting.talk`, poll for `UIMode.dialogue`, drain options, verify
   `UIMode.none`.
8. Add structured logging to the crawler report format.
9. Handle barter-mode exit, combat-triggered NPCs, and looping dialogues.

### Phase 3 — Combat Crawler

10. Implement the combat crawl loop: for each target critter, move player
    adjacent, call `Combat.start()`, wait for player turn, call `nextTurn()`,
    poll for AI completion, call `forceEnd()`.
11. Add structured logging.
12. Handle `combatActive` re-entry delay, critter death, and bail-out
    detection.

### Phase 4 — Report Output

13. Implement JSON report serialization and download (reuse
    `exportEventLog`'s Blob-URL pattern).
14. Add a summary to the browser console: N NPCs tested, M stuck, K
    combat-triggered, etc.

---

## 8. Reference Points in fallout2-ce

- `src/game/dialog.cc` — `gDialogSayMessage`, `gDialogEnter`, `gDialogExit`:
  confirms the halt/resume pattern implemented in `gsay_end` / `dialogueExit`.
- `src/game/combat.cc` — `_combat`, `_combat_turn`, `_combat_input`:
  confirms the turn-based loop where player input is polled between turns;
  our `nextTurn()` maps to `_combat_turn_run`.

---

## 9. Replay of action recordings (2026-11-11)

`src/devConsole/recorder.ts` records a play session (README → "Action Recorder");
`src/autocrawler/replay.ts` (`autoCrawler.runReplay`, `replayRecording()`,
`npm run storycrawl -- --replay <file>`) replays it. The format is in `src/autocrawler/recording.ts`.

**Hooks.** The input paths call `recordAction()` (`src/actionLog.ts`, a leaf module with no imports,
so no import cycles; a no-op unless recording) with what the player asked for, before it runs:
`playerUse` (walk / use / skill, with the click's hex, run choice and Ctrl), `playerKeyAttack`,
the action menu (`uiContextMenu.ts` `objectActions`), `usePendingItemOn`, `dialogueReply`, the barter
screen (`bMove` / `bOffer` / `bEnd`), the inventory window (`inv`, `invMove`), `uiGetAmount` (an
`amount` entry after the action that asked), combat start / end turn / end combat / hit mode / swap
hands, the world map (`partyInitWalking`, `enterArea`, `enterWilderness`, `enterAreaEntrance`),
`save` / `load`, the loot window (`lMove` / `lTakeAll` / `lDone`), steal (`stMove`, `stDone`),
companion trade (`ctMove` / `ctOffer` / `ctEnd`), the perk dialog (`perk`, `perkTag`, `perkTraits`,
`perkBack`), the character screen (`charClose`: what Done / Cancel leaves on the dude), the Pip-Boy
rest (`rest`), `uiGetTimer` (a `timer` entry, like `amount`). Windows the replay does not import
register a handler per entry type (`setReplayControl` in `actionLog.ts`): the loot, steal and trade
windows while they are open, the perk dialog, character screen and rest once; the replay runs an
entry it has no case for through `getReplayControl`. `notifyMapReady()` (end of a map load, before `map_enter_p_proc`; after a save's
map is restored) gives a `map` entry and renames the map's objects; `notifyFrame()` (each logical
frame, `heart.ts`) feeds the frame-time track.

**Automatic pieces** (`[dh2] record_actions=1`, default). `saveload.ts` load() ends with
`notifyGameLoaded({ name, timestamp })` (after the load procs, as the game is about to run again):
the recorder ends the piece it had and begins one whose `parent` is that save. `init.ts`
startNewGame calls `notifyNewGame()`; at the first map's `notifyMapReady` the recorder queues a
microtask (after the load callback ran map_enter_p_proc) and begins a piece with a snapshot of the
game as `start`. `save()` stores `recordingForSave()` — the piece so far with its end state — as
`save.recording`. `replaySave` resolves `parent` to the stored save (by name and timestamp) and runs
the piece with it as `start`; the end check is the state the save was made in. `replayHistory`
follows the parents back and replays each piece (each starts with its own load, as the player's
did). A replay calls `setReplaying(true)`: nothing records, and the current piece ends. A NEW GAME
piece's replay sets the GVARs / MVARs back to the snapshot's after loading it (a game load reruns
map_enter_p_proc with the load flag; artemple's script counts entries in GVAR 104). The cached-map
load path (`mapLoader.ts` enterCached with every image already loaded) now notifies too.
**Whole chain in every save.** `notifyGameLoaded` passes the loaded save; the recorder's history for
the new piece is that save's `history` plus its `recording` (or, for a save without one, a root
piece: no actions, `start` = the save, `end` = the game as the load left it). The added piece is
packed in the background (`packJson`: JSON → CompressionStream gzip → base64) and appended as a
chunk; older chunks are copied as strings, never re-packed. `save()` stores `history`
(`SaveHistory { chunks, pending?, count, minutes }`). `replayHistory` unpacks the chunks
(`historyPieces`) and replays each piece from its `start`, else its real parent save, else the
replayed state: after a root piece that is the root save itself (its replay ran the load procedures
on top), after any other piece the game at its end — the moment the next piece's parent save was
made. Checked (2026-11-11): base → second → third → fourth, then base / second / third deleted:
`replayHistory('fourth')` replays all four pieces with 0 divergences, as with the saves present.
`devConsole/gameSize.ts`: `gameSize()` / `saveSize()`. `devConsole/bugReport.ts`: `exportBugReport(note)`
packs the game now (a save with its piece), its parent saves (up to 8, by `parent` refs), the
console log (errors / warnings captured from page load) and settings into one `.dh2bug.json.gz`;
`importBugReport()` stores the saves (parents under their own names, so the piece's `parent`
resolves) and sets `__recording` — checked in a fresh browser profile: the piece replays with 0
divergences.

**Entry.** `{ t, ms, f, k, pl, el?, mp?, gv?, cb?, rn?, wx?, wy?, ...payload }`: milliseconds and
frames since the start, game ticks since the start, player tile, elevation / map when changed, the
GVARs changed since the entry before, in combat, random draws since the entry before (information),
the party's world-map position. Objects are `o: "pid@tile[:elevation][~n]"` (`ObjectLabels`: named
where they stood when the map finished loading, later objects where they are first referenced; the
player is `dude`), items `ip: pid`.

**Replay.** Loads the start snapshot (`loadSnapshot`: `putSave` + `load`, as the recorder's start
did), pauses the frame loop and replaces `performance.now()` with a virtual clock: each step is one
frame at the recorded frame time (`frames`: 0.1 ms, two base-64 characters a frame). Before each
entry: step to its frame; wait for the window it needs (dialogue, barter, called shot, world map at
the recorded party position) or, for a combat entry, the player's idle turn; a wait past the
recorded frame moves the frame offset (map loads re-sync the same way); check map, elevation,
player tile, combat, GVARs; reseed the RNG (`entrySeed(seed, index)`), pin `gameTickTime`, preset
the recorded Move Items quantities (`setAmountOverrides`), and run the action through the same
function the input handler called. The report lists every divergence (`{ i, t, what, recorded,
replayed }`) and the first one; `stopOnDivergence` ends there.

**Per-frame clock (2026-11-14).** The game logic reads `gameNow()` (`src/frameClock.ts`), set by `heart.ts` at the start of each logical
frame: `tickGame` (10 Hz tick, critter-script loop), critter / object animations, projectile flight, the explosion window, the
VM's timed procedures, sfall `get_uptime`. The recorder stores that per-frame time (`notifyFrame` reads `gameNow()`); the replay's
virtual `performance.now()` is what `heart.ts` hands to `setFrameTime`, so a replayed frame's logic sees the recorded time.
`resetLoopSchedule` also restarts the fidget ticker and the dude's idle timer (`resetFidgetSchedule`). The replay snaps the player
to the recorded tile within `snapTolerance` (default 2) before each action, keeping a walk under way; stepping to a recorded frame
never times out (`stepTimeoutMs` is for condition waits); `{ draw: false }` skips drawing (100× faster headless). Checked: fresh
recordings with hostile ants placed near the player (critter-started combat), replayed with `snapTolerance: 0, tileTolerance: 0`:
VM 0 divergences, 0 drift, identical random draws; Lua 0 divergences, 0 drift, but in one draw-traced run combat started a few
frames earlier in the replay (open). The user's den save (recorded before the change) still diverges at entry 18, where a rat
notices the player earlier in the replay.

**Limits.** Time read inside a frame is not recorded (the game reads `performance.now()` many times
a frame; real time moves between the reads, the virtual clock does not), so critter heartbeats can
draw a few more or fewer random numbers between two actions and a walk can end a hex off. The
per-action reseed keeps that from building up; tile differences within `tileTolerance` (default 1)
count as `tileDrift`. Checked headless (Arroyo, 2026-11-11): walks, talk with four dialogue picks,
and a fight (attack button, attack, end turn) replay with 0 divergences on both backends; walks
give an occasional one-hex drift. A second session (perk pick, character screen Done, a ten-minute
rest, loot Take All / Done, a steal attempt that gets caught, dynamite with its timer set) replays
with 0 divergences. Automatic mode (2026-11-11): save, load (a piece starts), walk, save, page
reload, `replaySave` 0 divergences; a second piece and `replayHistory` 0 divergences (1 hex drift);
NEW GAME through the main menu, a few walks, save, `replaySave` 0 divergences. Companion trade is hooked but untested (no companion in Arroyo); bags opened
inside the loot / steal windows are not recorded.

---

## 10. Gameplay invariant checks (`npm run autocheck`, 2026-12-05)

`tools/autocheck.mjs` runs three checks headless through `window.dh2check` (`src/autocheck.ts`):
a save / load round trip on every map in `maps.txt` (player, inventory, GVARs, MVARs, every object),
a GVAR watcher during the story crawler and exported saves (`globalVars.ts setGvarWatcher`, tagged
with the writing script and its entry procedure: counters below 0, story states going back or
skipping), and barter conservation across `BarterControl.offer()`. Usage and the fail / warn rules:
`agent/README.md` → "Automated checks". First run found known_bugs AG10–AG13 (fixed the same day).

---

## 11. Quest checker (`npm run questcheck`, 2026-12-06)

`tools/questcheck.mjs` plays the ways through each quest headless. `tools/questgraph.mjs` reads
`data/data/quests.txt` (as CE pipboy.cc `questInit`), the decompiled scripts (`data/scripts/*.lua`) and
the maps; `src/autocheck/questGraph.ts` turns each script into procedures with their calls, dialogue
options (`giq_option` / `gsay_option`) and GVAR writes, each with its `if` conditions, and finds the
shortest chains from an entry procedure (`talk_p_proc`, `use_obj_on_p_proc`, `destroy_p_proc` …) to every
`set_global_var` of the quest's GVAR. The conditions on the way become requirements: GVARs, LVARs,
MVARs, SPECIAL (IQ from `giq_option` too, CE interpreter_extra.cc `_op_giq_option`), skills, items,
caps, the map (`cur_map_index`), the item or skill used, and skill / stat rolls.

Each way is played in the browser (`src/questcheck.ts`, `window.dh2check.quest*`): the player is put
next to the object running the script, the requirements are set, the rolls on the way are forced to
the outcome the way needs (`util.ts setRollHook`, seen by `skillUse.ts skillRoll` and `do_check`), the
entry runs through the engine (talk, use, Skilldex; other procedures directly) and the options are
picked by message number. A `gsay_message` on the way gets its [Done]; a set after `gsay_end` (the tail
of `talk_p_proc`) is read after the dialogue closes the normal way (`events.ts dialogueExit` resumes the
procedure). The GVAR must end at the value the script sets. A way with a roll is then played
`--samples` times (default 30) with the dice free, for two tests: each needed roll's own outcome must
fit the chance CE gives for the chance it was rolled at (random.cc `randomRoll`, stat.cc `statRoll`;
99 % Wilson interval — a miss is rolled 3× as often again and judged on all), and every run whose
rolls came out right must get through. `blocked`: the way stopped and had conditions the checker
cannot set (script locals, game time, tile distances); not a finding. Between ways the GVARs, MVARs,
every scripted object's LVARs, the clock and the player's items, SPECIAL and skills go back to how they
were; a target an earlier way removed gets a fresh load of its map.

Pilot (Arroyo, Klamath, Modoc; 252 s): 449 ways — 163 ok, 0 fail, 181 blocked, 105 skipped
(contradicting conditions on one path, objects spawned later, map scripts). The Modoc Speech rolls
got through 10–15 of 30 times against 40 %. Only 49 of the 2137 ways in the game test a roll on the
path; the GECK (480) and Karl (108) quests have no `set_global_var` reachable from an entry procedure.

All towns (`--locations all`, 1477 s): 110 quests, 1670 ways — 636 ok, 6 fail, 727 blocked, 301
skipped, 0 error. Dice: 17 roll tests, 507 rolls (Speech at 20 % and 40 %, Repair at 24 %), all
consistent with CE. No game bug found. The 6 fails are checker gaps, still open:
- Gordon (Gecko, 5 ways): the dialogue closes right after it opens in the full sweep only; with
  `--locations Gecko` all five pass. Something an earlier town's way leaves behind and the reset
  between ways does not cover yet.
- Marge (Redding, Node014 through Node003): the way needs `MVAR_Bar_Brawl ≠ 0`; set without a brawl
  on the map, her dialogue closes at once.
Quests sharing a GVAR (two Pip-Boy lines of one quest) are played once.

## 12. Skill checker (`npm run skillcheck`, 2026-12-06)

`tools/skillcheck.mjs` runs four checks headless (`--checks values,drugs,engine,ways`, default all):

- **values**: 82 seeded characters (SPECIAL, tags incl. Tag!, traits, perks, difficulty, blindness) —
  every skill must equal CE's `skill.cc skillGetValue` (`src/autocheck/skillGraph.ts ceSkillValue`:
  default + stat modifier × stats + points, tagged ×2 + 20, trait / perk / difficulty modifiers for the
  dude, cap 300; stats through `critterGetStat`).
- **drugs**: every drug in `proto/pro.json` used on the player, the clock moved past each delayed effect
  (withdrawal events dropped); the SPECIAL stats must move as the proto says (clamped 1–10) and the
  skills follow. Drugs with random effects are skipped.
- **engine**: CE `skill.cc skillUse` on the player — First Aid (roll at skill + critical chance, heal
  4h+1 … 10h+5, 1800 s), Doctor (one roll per crippled limb, then the HP roll at the bare skill, heal
  4h+4 … 10h+10, 3600 s), three uses a day (`skillGetFreeUsageSlot`), Healer ranks; Traps / Science /
  Repair without a script give messages 551–553.
- **ways**: `tools/skillgraph.mjs` lists, for every decompiled script with a `use_skill_on_p_proc` or
  `use_obj_on_p_proc`, each way to an effect the checker can read back — `obj_lock` / `obj_unlock` of
  `self_obj`, `set_local_var` / `set_map_var` / `set_global_var` to a constant (karma GVARs skipped),
  `display_msg(message_str(list, n))` — with the skill or item, the lock state, the LVAR / stat / skill
  / GVAR tests and the `roll_vs_skill` / `do_check` rolls on the path (a roll stored in a script var
  and read in a called procedure is followed). Lockpicking is script work: CE's `skillUse` does nothing
  for `SKILL_LOCKPICK`; the tools are only `obj_pid(obj_being_used_with)` tests (84 Lockpicks, 410
  Expanded, 77 Electronic, 411 Mk II, 20 Crowbar). Each way is played on its object with skill 50: the
  rolls forced as the way needs (every effect must show; the chance must be skill + the script's
  modifier), then flipped (no effect may show, unless a sibling way with those rolls has it), then a
  sample with free dice (`--samples`, the share of successes against CE's chance, 99 % Wilson
  interval). Var effects count when written during the play (`skillWritesStart` / `skillWritesTake`),
  so a var set before a `load_map`, reset at once by another script or overwritten later still shows. A
  lock way then uses the object: a locked container must stay shut (CE `_obj_use_container`); a locked
  door only when its `use_p_proc` tests `obj_is_locked(self_obj)` — CE `_obj_use_door` does not test
  the lock, the scripts do. Guarded doors (`caught_tamper`) are tried sneaking at Sneak 100.

Full run (lua, 2576 s): values 82 × 18 ok; drugs 24 ok, 4 skipped; engine 23 ok; 267 scripts, 3141
ways — 1659 ok, 0 fail, 658 blocked (conditions the checker cannot set: object PIDs, karma, game
state), 824 skipped (object not on a map, spawned later); 127 ways sampled, 2564 free rolls, all
consistent with CE. Notes: 30 unlocked objects stayed shut on use (their scripts refuse for other
reasons), 3 locked `viharwch` doors open (vanilla script without a lock test, as in CE).

Game bugs it found, fixed: AG14 (blindness did not lower PER skills), AG15 (a script without its `.msg`
file stopped at the first `message_str` — vanilla SIMbox), AG16 (`obj_pid(dude_obj)` undefined and
`party_member_obj` not finding the player — SIClsDor opened while locked; 113 such calls).

The Lockpick modifiers the scripts give, as the run tallies them: most doors −20 with the Skilldex, 0
with Lockpicks and +20 with the Expanded Set; the electronic picks are tested on 60 ways (electronic
doors, −60 … +30). `--per-script`, `--skills`, `--scripts`, `--sample-ways` and `--skill` narrow a run.

## 13. Script lint (`npm run scriptlint`, 2026-12-06)

`tools/scriptlint.mjs` reads the decompiled scripts, scripts.lst, the dialog .msg files (DH2's CE-port
parser, `data.ts parseMsgFile`), `proto/pro.json` and the maps, without a browser (3 s):

- **msg**: every `message_str` / `gsay_reply` / `gsay_message` / `gsay_option` / `giq_option` with a
  constant list and number — list n is scripts.lst row n−1, blank rows counted (CE scripts.cc) — must
  find its .msg file and line; CE shows "Error" otherwise (AG15).
- **lvar**: LVAR indices against the row's `local_vars=` (CE `_scr_find_str_run_info`): with 0, CE
  ignores the writes and reads −1 (AG17); past the count, CE writes into the next script's LVARs.
- **pid**: every used `PID_*` constant must have a proto.
- **script**: every scripts.lst row and every map / object script must have a .lua.
- **case**: a dialog or script file whose name is not lower case (DH2 asks in lower case; a
  case-sensitive server would miss it).

Decompiled scripts that scripts.lst does not list (192, e.g. abel, the test scripts) never run and are
skipped. Vanilla run: 504 findings — 448 msg (336 lines missing in 28 scripts' .msg, simbox without a
.msg), 16 lvar, 0 pid, 40 scripts.lst rows without a .int (test scripts, cut content), 0 case. They are
the vanilla data's own gaps and stay in `tools/scriptlintBaseline.json`; the run fails on a new one.
`--update` rewrites the baseline, `--verbose` lists all, `--json` writes them.

## 14. Map exits (`npm run exitcheck`, 2026-12-06)

`tools/exitcheck.mjs` collects every way into a map: exit grids (misc objects with `exitMapID`; −1 town
map, −2 / 0 world map are skipped), the random start points of maps.txt, the elevators a map's elevator
stub (0x200050D) names (CE scripts.cc `scriptsRequestElevator`; the first table entries are Fallout 1's
and unused) and the switched-on entrances of city.txt. Each must name a map in maps.txt whose file
exists, an elevation the map has and a tile on the grid; it must not land on a hex an object blocks (CE
object.cc `_obj_blocking_at`: a critter, scenery or wall without NO_BLOCK / HIDDEN, multi-hex objects
next to it — not checked for elevators, CE `_obj_attempt_placement` moves off a blocked hex) or on
another exit grid (CE `objectSetLocation` sends the dude on, AG18). A tile of −1 / 0, and the maps 19
(Modoc B&B) and 37 (v15ent), take the map's start, which the map script may move (`override_map_start`).

`--play` walks each exit grid in the browser (`dh2check.exitTry`: `Player.move` onto the grid) and
compares the map, elevation and tile DH2 ends on with CE's `mapHandleTransition` (the transition tile
after the load, so a script's `override_map_start` does not win, CA141).

Vanilla run: 407 ways in, 9 findings, all the data's own (in `tools/exitcheckBaseline.json`): maps.txt
names `07desert` for Coast Encounter 12 and a missing `dsrt13`; coast3 has random start points on
elevations it lacks; city5's first start point and the Military Base / Special Guardian encounter starts
stand on a blocking hex; the ncr2 → ncr1 strip lands on a grid back (AG18, fixed: the dude takes that grid too, as in CE, and `--play` expects the second hop). `--play`: 117 grids (one
per destination) walked in 184 s, all where CE puts the dude.

## 15. Combat formulas (`npm run combatcheck`, 2026-12-06)

`tools/combatcheck.mjs` makes random attacks from `proto/pro.json` (seeded, `--cases N --seed S`): any
weapon with ammo of its caliber (or a punch), primary or secondary mode, the player (random PER, STR,
LUK, AGI, perks, One Hander, Finesse) or a critter as attacker, on the player's team or not, a target
critter with or without armor, distance 1–45, hit location, light level (the tier edges), blindness,
knock-down, a multi-hex target, combat difficulty, critical multiplier and DAM_BYPASS.
`dh2check.combatTry` (`src/combatcheck.ts`) sets each attack up on the map and returns DH2's
`getHitChance` and `Combat.damageAgainst` (random generator seeded per case). `tools/ceCombat.mjs`
computes CE's numbers from the raw protos: `combat.cc attackDetermineToHit`, `attackCompute`'s
critical chance, `attackComputeDamage` (vanilla formula), `item.cc weaponGetSkillForHitMode` /
`weaponGetDamage` and `stat.cc critterGetStat` for the target's AC, DT and DR (armor in, clamped). Taken
from the page as inputs: the attacker's skill values, melee damage and critical chance (the stat and
skill layers, `npm run skillcheck`), the critters in the line of fire and the ambient light. PER and
STR are checked against CE too (blindness −5).

First run: DT / DR with armor were not clamped (AG20). Since: 25 000 cases (seeds 1 and 7), 0
mismatches, in under a minute. A mismatch prints as `field group: n× — example`; `--baseline FILE`
and `--update` keep known groups.

## 16. Perks, traits and level-up (`npm run perkcheck`, 2026-12-06)

`tools/perkcheck.mjs` builds random characters (seeded, `--cases N --seed S`): raw SPECIAL, up to two
traits, up to 16 perks taken one by one (some twice, some past their max rank), level 1–30, skill
points, tagged skills, and an XP gain. `dh2check.perkTry` (`src/perkcheck.ts`) applies them as the game
does (`Player.setTraits`, `applyPerk`) and reports the stats, the perks `getValidPerks` offers and the
level-up (`addExperience`, then `editorUpdateLevel`). The reference reads CE's perk table from the CE
source (`raw/fallout2-ce/src/perk.cc` `gPerkDescriptions`, `perk_defs.h` for the ids; `--ce DIR`) and
follows `stat.cc critterGetStat` (the dude's live Gain perks, the overload AP penalty, clamping),
`critterUpdateDerivedStats`, `trait.cc traitGetStatModifier`, `perk.cc perkCanAdd` / `perkAddEffect`,
`pcAddExperienceWithOptions` and `characterEditorUpdateLevel`. The skill values (for skill
requirements) and the inventory weight come from the page.

First run: three max ranks and 16 minimum levels in perks.data.ts (AG21), Kamikaze's AC (AG22) and a
blocking request per perk in the level-up dialog (AG23). Since: 30 000 characters (seeds 1–3), 0
mismatches, 30 s each 10 000.

## 17. Item use (`npm run itemcheck`, 2026-12-06)

`tools/itemcheck.mjs` makes random uses (seeded, `--cases N --seed S`): any drug of `proto/pro.json` taken
one to four times in a row (start HP, poison and radiation level, Chem Reliant / Chem Resistant, Flower
Child), a skill book (skill points, tagged or not, INT, Comprehension), a flare (lit once or twice) and a
power cell on the car (charge, fuel). `dh2check.itemTry` (`src/itemcheck.ts`) uses the item as the
inventory does (`objUseItemOn` for drugs and the car, `Obj.use` for books and flares), with an empty
inventory and the random generator seeded, and reports HP, poison, radiation, the drug's stats, the
queued events, the addiction GVARs, the skill points, the game time, the flare's pid and light and the
car's fuel. The reference reads CE's drug descriptions (`gDrugDescriptions`), books (`booksInitVanilla`)
and proto ids from the CE source and the GVAR numbers from `vault13.gam`, and follows `item.cc
_item_d_take_drug` / `_perform_drug_effect` / `_drug_effect_allowed` / `_insert_drug_effect`, `critter.cc
critterAdjustHitPoints` / `critterAdjustPoison` / `critterAdjustRadiation`, `proto_instance.cc
_obj_use_book` / `_obj_use_flare` / `_obj_use_power_on_car` and `worldmap.cc wmCarFillGas`. The SPECIAL
effects of drugs are `npm run skillcheck`'s.

Vanilla run: 13 000 uses (seeds 1 and 2), 0 mismatches, in about 30 s — no DH2 fault found here.

## 18. World map encounters (`npm run worldcheck`, 2026-12-06)

`tools/worldcheck.mjs` makes random encounter rolls (seeded, `--cases N --seed S`): a world position, a
game time (day 0–60, any hour), the difficulty, LK, level, the Explorer / Ranger / Scout perks,
Outdoorsman, a motion sensor, the car, a value for every GVAR a table condition reads (0 or the compared
value ± 1), spent counters and, in one case of twenty, Frank Horrigan not met yet. `dh2check.worldTry`
(`src/worldcheck.ts`) sets that up and calls `rndEncounterOccurred` once per case (the real-time roll
timer is passed with `[dh2] encounter_interval` one game hour back, `encounter_rate` 100 = CE), then
puts everything back. It reports the map, the blinking icon, whether the party spotted the encounter, the
XP for it and the counters that changed. The reference reads `worldmap.txt` and `maps.txt` on its own, as
CE's C code does (`wmConfigInit`, `wmParseEncounterTableIndex`, `wmParseEncounterSubEncStr`,
`wmParseConditional` / `wmParseSubConditional` and `string_parsers.cc`, one cursor over the line, so an
entry like `Chance:1%,Special,If(...)` loses its condition as in CE). It follows `worldmap.cc
wmRndEncounterOccurred`, `wmRndEncounterPick`, `wmEvalConditional` and `wmFindCurSubTileFromPos`. Whether
the party stands in an area and the dude's Outdoorsman / LK / level come from the page, because
skillcheck / perkcheck cover those.
Cases where CE's behaviour is undefined are skipped. That is no candidate entry (`candidates[-1]`), or no
random map (`randomBetween(0, -1)`).

Seeding: right after `randomSeedExact`, the first `randomBetween` is always in the bottom tenth of its
range. CE seeds once from the clock and then draws 100 000 times (`randomValidatePrerandom`), so the
game never sees this. Every checker therefore discards one draw after its per-case seed, in the page and
in the reference (`seeded` in `tools/combatcheck.mjs`). combatcheck and itemcheck were rerun with this
fix: still 0 mismatches.

Vanilla run: 20 000 rolls, 2 890 encounters, 0 mismatches, in about 40 s. No DH2 fault found here. Two
deliberate errors planted in the reference (luck − 4, `>=` in Rand) gave 15 mismatches in 5 groups.

## 19. Companions (`npm run partycheck`, 2026-12-06)

`tools/partycheck.mjs` makes random parties (seeded, `--cases N --seed S`). Each has one to five
companions from `party.txt`, mostly ones with level data, sometimes one without (Doc, the car trunk …),
each with a level-up state (level, PC level-ups seen, isEarly). They get a PC level and a run of 1–12 PC
level-ups. `dh2check.partyTry` (`src/partycheck.ts`) creates the companions, runs `Party.incLevels` once
per PC level and reports each companion's state, SPECIAL, skills and HP before and after.
`dh2check.partySupports` reports the options `partyMemberSupports` allows each companion. The reference
reads `party.txt` the CE way (`partyMembersInit`: options through `strParseStrFromList`, `level_pids`
through `strParseInt`). It then follows `_partyMemberIncLevels`: `memberIndex` is searched from 1 and
not reset, there is the early roll, and a stage that does not load ends the call. It also follows
`_partyMemberCopyLevelInfo`: SPECIAL base and bonus and the skill points of the stage proto, and HP set
to the maximum HP, which is not copied. `partyMemberSupports*` is checked against the CE key lists, read
from `combat_ai.cc`. SPECIAL is `critterGetStat`'s (clamped 1–10); the skills are `skillGetValue`
(skillcheck's `ceSkillValue`). Companions as created are checked against their own proto too.
Skipped: a sixth level-up of Sulik / Goris / Vik / Dogmeat reads `level_pids[6]`, past the array
(SFALL raised the cap to 6), which is undefined in CE.

Found and fixed: AG24 and AG25.
- AG24: every critter built from a proto had charisma 5. `pro.json` says `CHR`, DH2 reads `CHA`.
  Speech and Barter of every NPC were wrong with it, and a companion level-up set CHA to 1.
- AG25: the last level-up step of a companion did not end the call as in CE.

Vanilla run: 8000 parties (seeds 1 and 2), 0 mismatches, in about 30 s.

## 20. Barter prices (`npm run bartercheck`, 2026-12-06)

`tools/bartercheck.mjs` makes random merchant tables (seeded, `--cases N --seed S`): one to six entries
from `proto/pro.json`. These are plain items, ammo stacks with a partial top box, weapons loaded with ammo
of their caliber, caps, and containers with contents. Each table gets the merchant's and the dude's
Barter, Master Trader, a `gdialog_set_barter_mod` (including the values where the multiplier is exactly
0) and the merchant's reaction (LVAR 0 at the tier edges, or no script). `dh2check.barterTry`
(`src/bartercheck.ts`) prices the table with `barterQuote` (`src/uiBarter/quote.ts`, the barter screen's
price) and reports each entry's `stackCost`. The reference follows `item.cc itemGetCost` /
`objectGetCost` / `itemGetTotalCaps`, `inventory.cc _barter_compute_value` and `inventoryOpenTrade`'s
reaction modifier (`reaction.cc reactionTranslateValue`). The Barter values are `getSkill`'s
(skillcheck covers those).

Found and fixed: AG26. With a multiplier of exactly 0, CE charges only the caps on the table. DH2 used
0.01 there, so 261 of the 5 000 cases cost too much.

Vanilla run: 5 000 tables, 0 mismatches, in about 12 s.

## 21. World map travel (`npm run travelcheck`, 2026-12-06)

`tools/travelcheck.mjs` makes random walks (seeded, `--cases N --seed S`) from a start outside the
walk masks. Some are short hops, some long trips and some straight along an axis. Each walk is on foot
or in the car. A car gets a full, partly full, low or empty tank and the four upgrade GVARs (blower,
fuel cell regulator, New Reno upgrade, super car). Each walk also gets Pathfinder 0–2, Scout, the
terrain counter and the time fraction left by an earlier walk, and a frame limit (1–400).

`dh2check.travelTry` (`src/travelcheck.ts`) starts the walk with `partyInitWalking` and runs it with
`walkFrame`. `walkFrame` is the walk of one `wmWorldMapFunc` frame, split out of
`updateWorldmapPlayer`. The page reports the position after each frame, the end state (walking,
distance, line delta, terrain counter, time fraction, car, fuel), the game time passed and every subtile
no longer unknown. All subtiles start unknown, and the queued events are held off while the walks run.

The reference reads worldmap.txt (terrain difficulty, fill, `walk_mask_name`) and the `.msk` files.
It ports `wmPartyInitWalking`, `wmPartyWalkingStep`, `wmWorldPosInvalid` (with its bit quirk),
the car part of `wmWorldMapFunc` with `wmCarUseGas`, and `wmSubTileMarkRadiusVisited` with
`wmMarkSubTileOffsetVisitedFunc` and the fills. It also ports `wmGameTimeIncrement` with the sfall
Pathfinder fix. Three things are not compared:

- the healing once a real second;
- the encounter roll (`npm run worldcheck`);
- the area after running out of gas. CE matches the mouse's world position there (`worldX`,
  `worldY`), so the car can end up in the town under the cursor. DH2 uses the party's position.

Found and fixed: AG27. In the car with an empty tank, DH2 walked at foot speed and never left the car;
CE takes the car's steps and runs out of gas in the first frame. With several step groups in one frame
(`[dh2] worldmap_fps`), DH2 also counted every group's game time after the walk had ended, and the car
took all the groups' steps before the fuel ran out. Each group is now one CE frame.

A planted-error run (super car −80 %, blower +2 steps, Scout radius 1 in the reference) gave 488
mismatches in 10 groups out of 500 walks.

Vanilla run: 3 000 walks (176 000 frames), 0 mismatches, in about 23 s.

## 22. Rests (`npm run restcheck`, 2026-12-06)

`tools/restcheck.mjs` makes random rests (seeded, `--cases N --seed S`). Each case gets a start time
(before day 60), the map update event 1–600 ticks away, SPECIAL, Fast Metabolism / Chem Reliant, Flower
Child, hit points, poison, radiation with or without the daily radiated flag, sometimes an addiction
whose withdrawal is on its way (an addictive drug from pro.json, its perk and GVAR), and a rest option
(pipboy.msg 302–315). Radiation of 400 or more forces SPECIAL ≥ 7 and hit points ≥ 70 % so the rest
does not kill.

`dh2check.restTry` (`src/restcheck.ts`) sets the dude up, clears the queue, sets the clocks
(`setQueueClocks`), applies poison (`critterAdjustPoison`) and the addiction, seeds the random
generator and runs `restOptionSteps` (`src/rest.ts`, the generator the Pip-Boy animates) to the end.
`map_update_p_proc` is not run (the map's scripts would draw from the generator). It reports the
clock, hit points, poison, radiation, the flag, SPECIAL and Healing Rate, the GVAR, the queued events
and the map update / midnight times; everything is put back.

The reference ports `pipboyRest` with its frame loop, `_ClacTime`, `_Check4Health`, `_AddHealth`, the
queue (`queueAddEvent` after equal times, `queueProcessEvents`), `critterAdjustPoison` and
`poisonEventProcess`, the midnight event with `_check_rads`, `radiationEventProcess` /
`_process_rads` / `_clear_rad_damage`, `withdrawalEventProcess` and `critterGetStat` with the trait
and perk modifiers. "Until healed" skips the case when the Healing Rate is 0 (CE rests forever).

Found and fixed: AG28 (the rest fired every due event each frame; CE fires the queue only up to its
head + 1 per frame) and AG29 (trait modifiers after the stat limits).

A planted-error run gave 859 mismatches out of 1 000 rests.

Vanilla run: 3 000 rests, 0 mismatches.

## 23. Combat AI (`npm run aicheck`, 2026-12-06)

`tools/aicheck.mjs` makes random NPCs (seeded, `--cases N --seed S`): a critter from pro.json (mostly
bipeds), an AI packet's `best_weapon` (or unset), `area_attack_mode`, `secondary_freq`,
`called_freq` and `min_to_hit`, INT, STR, 0–12 action points, sometimes crippled arms, up to five
weapons (loaded or empty) and two ammo stacks, maybe one weapon in the right hand, and a defender 1–25
hexes away (sometimes multihex), the combat difficulty and the called shot's hit mode.

`dh2check.aiTry` (`src/aicheck.ts`) builds the attacker and defender off the map, with a combat
object for the safety checks, and reports three decisions, each from a fresh set-up and a seeded
random generator: `Combat.aiSearchInvenWeap` (and whether it took the hand's weapon away),
`aiPickHitMode` for the hand's weapon and `aiCalledShot`. It also reports the inputs the
reference takes: skills, INT / STR / PER, the defender's armor class, the critters in the line of fire,
the ambient light and the attacker's art names.

The reference ports `_ai_search_inven_weap`, `_ai_best_weapon`, `_ai_can_use_weapon`, `aiHaveAmmo`
(with its unwielding), `_ai_pick_hit_mode` (with `statRoll`), `_ai_called_shot` with `critterCanAim`
and CE's swapped `_determine_to_hit` call, `weaponGetDamageRadius`, the attacker's own-blast part of
`_combat_safety_invalidate_weapon`, `_art_get_code` and `itemGetType` (the Shiv is misc). Hit chances
come from `tools/ceCombat.mjs toHit` (combatcheck's port). Not compared: blasts catching other critters
and team-mates in the line of fire (the defender stands alone), a Shiv in hand (a listed divergence,
wiki/ai_behavior.md §10), the target choice (`_ai_danger_source`), distance preferences, fleeing and
drug use — those act through animations and the map.

Found and fixed: AG30 (best_weapon keys), AG31 (the secondary attack without `_ai_can_use_weapon`) and
AG32 (the called shot's swapped to-hit call).

A planted-error run (best-weapon damage margin 3, INT for called shots 4 on normal, the blast radius
INT rule from 3) gave 12 mismatches in 2 groups out of 1 000 NPCs; the blast-radius change was not hit
(an explosive, INT below 5 and a defender within 3 hexes are rare together).

Vanilla run: 3 000 NPCs, 0 mismatches, in about 14 s.

## 24. The car on local maps (`npm run carcheck`, 2026-12-06)

`tools/carcheck.mjs` finds every map whose decompiled script places the car
(`create_object_sid(PID_DRIVABLE_CAR, tile, elevation, 304)`, 44 maps) and enters each twice, with a
full tank and an empty one (`--only a,b`, `--fuel N`). The party arrives the way CE's world map lets
it out of the car (`worldmap.cc wmWorldMapFunc`: `isInCar` off, `currentCarAreaId` the area of
city.txt holding the map, as `wmMatchAreaContainingMapIdx`), with the trunk in the party,
`GVAR_PLAYER_GOT_CAR` set, `GVAR_CAR_PLACED_TILE` 0 and the Den's car-driven flag.

`dh2check.carTry` (`src/carcheck.ts`) reports the cars, blocking hexes and the trunk on the map, the
trunk's tile before the map loaded, `GVAR_CAR_PLACED_TILE` and `car_current_town`, then uses the car
and reports whether the party is in it, the world map open, `CITY_CAR_OUT_OF_GAS` and the message.

Compared: one car on a tile and elevation the script names; the trunk at
`tile_num_in_direction(tile_num_in_direction(car, 5, 2), 4, 1)` (`tile.cc tileGetTileInDirection`),
visible, with blocking hexes NE and E of it — hidden when the car is on another elevation;
`car_current_town` unchanged; with fuel, using the car puts the party in it and opens the world map
(`wmCarGiveToParty`), with an empty tank nothing happens (`METARULE3_CAR_OUT_OF_FUEL` in `zsdrvcar`).

A trunk that already stands at its spot gets no new blocking hexes, as in CE: `party_member.cc
_partyMemberSyncPosition` moves only critters, so the trunk (an item) keeps its tile from the last map,
and `zicrtrnk` / the map script skip the parking when a trunk is there. That happens on an unsaved map
(`saved=No`: the random encounter maps, gammovie) entered again, and on cave7 after cave6, whose car
stands on the same tile. Maps where no car appears are listed, not counted: raiders1 moves the car to
elevation 0 only from elevation 1 (its `map_enter_p_proc`), so a fresh entry has none.

Fuel, speed, the car's travel and running out of gas on the world map are `npm run travelcheck` (§21).

Vanilla run: 88 map entries, 87 with the car, 0 mismatches, in about 2 minutes. No DH2 bug found.

## 25. Endings (`npm run endcheck`, 2026-12-06)

`tools/endcheck.mjs` parses `data/data/endgame.txt` and `enddeath.txt` as CE does (`endgame.cc
endgameEndingInit` / `endgameDeathEndingInit`: strtok on ` 	,`, a line whose first non-blank is `#`
skipped, the voice-over name losing one trailing blank, a slide's direction 1 by default — an inline
comment makes it `atoi("#")` = 0, which only a panning slide would use) and compares DH2's
`lut/endgame.json` and `lut/enddeath.json` field by field. Then random cases (seeded, `--cases N --seed S`):
the endgame GVARs at a value of the table, 0 or another, the areas the death table names (3, 16, 22)
known or not and visited 0 / 1 / 2, the player's level, `GVAR_MODOC_SHITTY_DEATH` and the reason (death or
timeout).

`dh2check.endTry` (`src/endcheck.ts`) sets them and reports the slides (`endgame.ts slideshowEntries`, split
out of `playSlideshow`), the death ending (`setupDeathEnding`, seeded) and the areas and level as DH2 holds
them. The reference ports `endgamePlaySlideshow`'s selection and `endgameSetupDeathEnding` with
`endgameDeathEndingValidate`, `wmAreaIsKnown` (state known and `visitedState` != 0), the forced entry 12 and
CE's walk whose index counts enabled entries but indexes the whole table. Not compared: the rendering,
the narrator and subtitles (`wiki/endgame.md` §3–4).

Found and fixed: AG33 (death endings read an area as known before its first visit).

Vanilla run: 52 slides, 18 death endings, 3 000 cases, 0 mismatches, in about 14 s.

## 26. Karma and reputation (`npm run karmacheck`, 2026-12-06)

Karma and town reputations are GVARs the scripts move; the engine's own part is the character screen's
karma folder. `tools/karmacheck.mjs` parses `data/data/karmavar.txt` and `genrep.txt` as CE
`character_editor.cc karmaInit` / `genericReputationInit` do (sorted by GVAR, thresholds high to low)
and builds `characterEditorDrawKarmaFolder`'s lines: the karma with the first title its value reaches,
the other karmas whose GVAR is set, "Reputation" and the towns of `gTownReputationEntries` that are known
(`wmAreaIsKnown`) with their tier (< −30 … ≥ 30), "Addictions" and the set addiction GVARs, each with its
card (art, title, description).

Random cases (seeded, `--cases N --seed S`) put the karma around the title thresholds, set the other
karma GVARs, the town reputations around the tier limits, the addictions and the towns' state and visits.
`dh2check.karmaTry` (`src/karmacheck.ts`) reports DH2's folder (`uiCharacter/folders.ts karmaFolder`); the
text comes from DH2's own `editor.msg` / `map.msg` (`dh2check.karmaMessages`), so the folder's logic is
compared, not the message parser. The GVAR and city numbers of the town and addiction tables were checked
against `game_vars.h` / `worldmap.h`. Not compared: reaction to karma in dialogue (`npm run reactcheck`)
and the scripts' own karma changes.

A planted-error run (Hated from −15 instead of −16) gave 135 mismatches in 300 cases.

Vanilla run: 17 karma entries, 9 titles, 3 000 cases, 0 mismatches, in about 16 s. No DH2 bug found.

## 27. Dialogue reactions (`npm run reactcheck`, 2026-12-06)

NPC reactions are mostly the scripts' own (LVAR 0, the `Reaction.h` macros — the same in both script
backends, `npm run parity`). The engine decides three things, and `tools/reactcheck.mjs` checks every
combination (no random cases):

- `giq_option` (`interpreter_extra.cc _op_giq_option`): INT 1–10 × Smooth Talker 0–3 × IQ test −12…12.
  `dh2check.reactTry` (`src/reactcheck.ts`) runs the real opcode with the dialogue window's add replaced
  by a recorder;
- the talking head's starting fidget from the speaker's reaction −100…100 (`reaction.cc
  reactionTranslateValue` as `opStartGameDialog` uses it; `talkingHead.ts fidgetForReaction`);
- the head's reaction to an option (`game_dialog.cc _talk_to_critter_reacts`; `talkingHead.ts
  reactionTransition`): every fidget × `a1` −3…3, the transition played and the fidget after it.

The two head functions were split out of `start_gdialog` and `talkToCritterReacts`, which call them.
The reaction's other engine uses are checked elsewhere: the barter price modifier
(`npm run bartercheck`) and the −3 when the dude hits a critter (`combat/whoHitMe.ts`).

A planted-error run (the dull option hidden from −intelligence ≤ iq) gave 39 mismatches.

Vanilla run: 1 236 cases, 0 mismatches, in about 3 s. No DH2 bug found.

## 28. Path finding (`npm run pathcheck`, 2026-12-06)

`tools/pathcheck.mjs` picks random maps (seeded, `--maps N --seed S`, or `--only a,b`) and on each runs
`--cases` paths through `dh2check.pathTry` (`src/pathcheck.ts`): the player or one of the map's critters from
its tile to a goal 1–25 hexes away, the goal free or not (CE's `a5`), in combat or not, with DH2's walking
path finder (`map/pathfinder.ts pathfinderFindPath`). The page reports the rotations and every object of
the elevation as CE's blocking test reads it (type, object flags, hidden, an open door, a dead critter, the
door's lock and walk-through flag, goo pids). `[dh2] walk_limit` (the map border, a DH2 addition) is off.

The reference builds the blocking itself (`object.cc _obj_blocking_at` with OBJECT_MULTIHEX neighbours;
`OBJECT_OPEN_DOOR` includes `OBJECT_NO_BLOCK`, `critterKill` sets it) and ports `canUseDoor` and
`pathfinderFindPath` — the estimate from `tile.cc tileToScreenXY` around the view's centre (`tileSetCenter`
makes its column even, so the positions are the same wherever the camera is: 50 000 random tile pairs and
centres agree with DH2's `hexToScreen`), the costs, the node limits and `tileGetTileInDirection`'s edge stop.
Compared: path or none, the length, the cost (the rotations walked with CE's costs), and the route (a
different route at the same cost is listed apart, not counted).

Not compared: `_obj_ai_blocking_at` (the AI's pass-one-critter test), the straight path
(`_make_straight_path_func`, an open low gap in `wiki/pathfinding.md` §8), walking itself (AP, animation).

A planted-error run (the turn cost 12 instead of 10) gave 22 mismatches and 17 other routes in 500 paths.

Vanilla run: 15 maps, 3 000 paths, 0 mismatches (and no other route), in about 28 s. No DH2 bug found.

## 29. Inventory weight (`npm run invcheck`, 2026-12-06)

`tools/invcheck.mjs` makes seeded cases (`--cases N --seed S`) and runs them through `dh2check.invTry`
(`src/invcheck.ts`): a carrier — the dude with raw ST 1–10, Small Frame or not and a Carry bonus as Strong
Back gives it, or a critter made from a proto (bipeds; non-bipeds with and without CRITTER_BARTER) — gets an
inventory of any item of `proto/pro.json` (ammo stacks with a partial top box, weapons loaded with ammo of
their caliber or empty, bags with contents, the four power armors, hidden items) and maybe a wielded / worn
stack in DH2's slots; then an item (1–20 of it) is offered to the carrier or to a bag in the dude's inventory.

The page reports each entry's `stackWeight`, the slots' `getWeight`, `getInventoryWeight`, Carry, the AP
with and without the load, and `canCarry`. The reference follows CE:
- `item.cc itemGetWeight` (hidden 0, power armor halved, a bag plus its contents, a loaded weapon plus ammo
  weight × ((rounds − 1) / box quantity + 1)) and `objectGetInventoryWeight` (weight × quantity; CE keeps the
  wielded and worn items in the list, flagged, so a DH2 slot counts as such an entry, its stack whole);
- `stat.cc`: 25 × ST + 25 (a proto critter keeps its proto's value), Small Frame −10 × base ST, the bonus,
  the range 0–999; `critterGetStat`'s AP penalty −(−remaining / 40 + 1);
- `item.cc itemAttemptAdd`: -5 for a non-biped without CRITTER_BARTER (the sfall fix), -6 past the carry
  weight, and for a bag -6 when its size reaches `maxSize` or when the critter carrying it
  (`object.cc objectGetOwner`, the top of the owner chain) would go past its carry weight.

Found and fixed: a bag did not check the weight of the critter carrying it (known_bugs AG34).

Planted-error runs: without the AG34 fix 169 mismatches, the AP penalty without its `+ 1` 624.

Vanilla run: 3 000 cases, 0 mismatches, in about 8 s.

Not compared: the inventory window's own weight line and barter's table weight (`uiBarter/screen.ts`), which
read the same `getInventoryWeight` / Carry.

## 30. Lighting (`npm run lightcheck`, 2026-12-06)

`tools/lightcheck.mjs` picks random maps (seeded, `--maps N --seed S`, or `--only a,b`). On each,
`dh2check.lightTry` (`src/lightcheck.ts`) rebuilds DH2's floor light (`lightmap.ts bakeStaticLight` +
`rebuildDynamicLight`, the `dh2` propagation, no moving-light smoothing — a DH2 addition) twice: with the
map's own lights, and after `--changes` random light changes (distance 0–10, intensity 0, 1–655 or up to
70 000, as `obj_set_light_level` / CE `objectSetLight` and the maps can set them). It reports every tile,
every object of the elevation (tile, type, flags, hidden, light distance and intensity before the build, the
wall proto's `extendedFlags`) and `getObjectLightIntensity` per critter with the ambient light DH2 used.

The reference is CE `object.cc _obj_rebuild_all_light`: every tile 655, then the objects tile by tile in
CE's list order (`_obj_insert`: flat objects first) through `_obj_adjust_light`. The 36-entry
`_light_distance`, the `v28` cone and the 36-case `_light_blocked` switch are read from
`raw/fallout2-ce/src/object.cc` and run as CE wrote them (`_light_blocked` keeps its values between objects,
like CE's static array); the source test (`OBJECT_LIGHTING`, intensity above 0, not hidden), the clamps,
the blocking walk (`OBJECT_LIGHT_THRU`, the wall proto's `extendedFlags` per arm, opaque objects for the E,
SE and SW arms) and `_obj_light_table_init` (around tileInit's centre 20100) are ported. `OBJECT_LIGHTING` is
the map's flag, or objectSetLight's (intensity above 0) for a changed light and for the dude, who is also
`OBJECT_LIGHT_THRU` (`object.cc objectInit`).

Found and fixed (known_bugs AG35): DH2 lit only lights of distance > 0 and intensity > 655 — a distance-0
light (a lamp lighting its own tile, e.g. in ncr1 and reddown) and a weak scripted light stayed dark; with
CE's test instead, objects created with DH2's old "no light" default (intensity 655) and map lamps without
`OBJECT_LIGHTING` (rndexcow) lit up, so new objects now start without light (CE) and a map's unlit lamps
load with none.

A planted-error run (the old source test) gave 34 mismatches on 30 maps.

Vanilla run: 30 maps, 378 lights, 2.4 million tiles, 0 mismatches, in about 62 s.

Not compared: the `derived` and `naive` propagation modes (DH2 debug alternatives), the moving-light
smoothing, the day/night ambient curve (`[dh2] day_night_cycle`, a DH2 addition: the ambient light is taken
as DH2 has it), and the shading drawn from the intensities (`[dh2] light_shading`).

## 31. Status effects (`npm run statuscheck`, 2026-12-06)

`tools/statuscheck.mjs` makes seeded cases (`--cases N --seed S`) of five kinds and runs them through
`dh2check.statusTry` (`src/statuscheck.ts`):
- **results** — `combat/results.ts setNewResults` on a proto critter with old flags, END 1–10 and queued
  events, given new flags (knocked out / down, cripples, blind, dead, lose turn, and flags that are not kept);
  CE `_set_new_results`: nothing for CRITTER_INVULNERABLE, DEAD clears the critter's queue, a knock-out
  replaces its knockout event (sfall) with one in 10 × (35 − 3 × END) ticks, the kept flags;
- **wake** — `knockoutEventProcess` in and out of combat (CE: knocked down, up at once outside combat);
- **standup** — `combatStandup` (CE `_combat_standup`: 3 AP, 1 for the dude with Quick Recovery, not
  below 0);
- **turn** — `Combat.turnSkipped` (CE `_combat_turn`: KNOCKED_OUT / DEAD / LOSE_TURN skip, LOSE_TURN used
  up);
- **badshot** — `Combat.checkBadShot` for an attacker with crippled arms or not, a weapon (two-handed or
  not, loaded or empty) or none, 0–10 AP, a defender 1–30 hexes away, dead or not; the facts DH2 reads (cost,
  range, distance, ammo, line of fire) are reported and CE's order applied to them (dead, both arms, one arm
  with a two-handed weapon, AP, range, ammo, line of fire).

Poison, radiation and withdrawal over time are `npm run restcheck`'s (§22), drugs `npm run itemcheck`'s
(§17), blindness and a prone target in the to-hit `npm run combatcheck`'s (§15), the critical tables' flags
`npm run combatcheck`'s too.

Planted-error runs: the AP and range checks swapped 115 mismatches, LOSE_TURN not kept 125.

Vanilla run: 3 000 cases (1 149 bad shots, 737 results, 388 wakes, 367 turns, 359 stand-ups), 0 mismatches,
in about 7 s. No DH2 bug found.

## 32. Criticals and fumbles (`npm run critcheck`, 2026-12-06)

`tools/critcheck.mjs` reads CE's critical tables straight from `raw/fallout2-ce/src` (the tables as
`criticalsInit` leaves them, with its sfall fixes; `_cf_table`, `_attack_subtype`) and makes seeded cases
(`--cases N --seed S`) for `dh2check.critTry` (`src/critcheck.ts`):
- **hit** — `Combat.computeCriticalHit` for a defender kind, hit location, Better Criticals and weapon;
  CE `attackComputeCriticalHit`: the roll, the row, the flags, the multiplier, the message, the stat check;
- **fail** — `Combat.computeCriticalFailure` for an attacker, Luck, weapon, ammo, rounds and the day;
  CE `attackComputeCriticalFailure`: `_cf_table` row, Jinxed, the flags (lose ammo, hit self, hurt self,
  lose turn, …), AP, rounds and the self-damage calls.
Both sides use the same RNG (`randomSeedExact`). Vanilla run: 3 000 cases, 0 mismatches. A planted error
was found.

## 33. Burst fire (`npm run burstcheck`, 2026-12-06)

`tools/burstcheck.mjs` ports `tile.cc`'s screen geometry (`tileToScreenXY`, `tileFromScreenXY`,
`tileNumBeyond`, `tileGetRotationTo`, `tileDistance`) and CE `combat.cc _compute_spray`: the rounds split
into the centre and the two side lines, each line's end tile and the rolls on it. `dh2check.burstTry`
(`src/burstcheck.ts`) runs `Combat.computeSpray` with the to-hit and the line walk stubbed and records each
line. Cases stay off the map edge (CE's `tileDistance` loops on a wrapped row).

Found AG37 (the side lines started one pixel below CE's hex centre). After the fix: 3 000 bursts, 0
mismatches; 50 000 random `tileNumBeyond` lines, 0 differ.

## 34. Spatial scripts (`npm run spatialcheck`, 2026-12-06)

On every map whose levels have spatials (27 maps, 280 spatials) `dh2check.spatialTry`
(`src/spatialcheck.ts`) swaps each spatial's `spatial_p_proc` for a recorder and moves a critter on, inside,
at and just past each radius, on its elevation and others: a walk step, a knockback (straight move) or a
placement, hidden or flat at times. Expected (CE `scripts.cc scriptsExecSpatialProc`, run only from
`animation.cc _object_move`): no spatial for a straight move or a placement, a hidden or flat mover, a tile
below 10; else the spatials of the mover's elevation whose tile is the mover's or whose radius is not 0 and
`tileDistance` ≤ radius, in order, with the mover as `source_obj`.

Found AG38 (spatials ran on placement). After the fix: 5 400 moves, 0 mismatches.

## 35. Pip-Boy STATUS page (`npm run pipcheck`, 2026-12-06)

The quest and holodisk tables are read from `data/data/quests.txt` / `holodisk.txt` as CE `pipboy.cc
questInit` / `holodiskInit` do and compared with DH2's (`dh2check.pipTexts`). Then seeded GVAR states:
`dh2check.pipTry` (`src/pipcheck.ts`) zeroes every quest and holodisk GVAR, sets the case's, renders
`renderStatusTab` into a detached element and clicks each location. Expected (CE
`pipboyWindowRenderQuestLocationList`, `pipboyWindowHandleStatus`): a location for each run of quests that
has one at or past its display threshold; its list numbered from 1, struck through at the completed
threshold; the holodisks whose GVAR is not 0, in file order. Texts are DH2's own `.msg` lines.

Vanilla run: 500 pages, 0 mismatches. A planted error was found.

## 36. Hotkeys (`npm run hotkeycheck`, 2026-12-06)

Static, no browser, a second: `tools/hotkeycheck.mjs` reads the `case KEY_…:` groups of CE `game.cc
gameHandleKey` and the cases of `src/hotkeys.ts gameHandleKey` (its Ctrl switch, the skill digits, the main
switch), maps CE's key names to the browser keys DH2 compares and CE's calls to DH2's (`ACTIONS`; F6 / F7
and Z take another argument, `QUICK`). Reported: a CE key DH2 does not handle, a key only DH2 has, a key
with another action. CE's arrow keys scroll the map; DH2 scrolls through the `[keys]` defaults in
`src/keyBindings.ts`, which are checked instead.

Run: 49 CE keys, 45 DH2 keys (the arrows elsewhere), 0 findings.

## 37. Explosions (`npm run explcheck`, 2026-12-07)

`tools/explcheck.mjs` (in-page `src/explcheck.ts`) throws grenades, fires rockets and explodes `DAM_EXPLODE`
critical failures through `Combat.computeExplosionOnExtras`, and sets off scripted explosions through
`Obj.explosionBlast`, on seeded RNG, against CE `combat.cc _compute_explosion_on_extras` (the ring walk with
`while (extrasLength < 6)` before each tile, blocking, the attacker's backwash) and `actions.cc actionExplode` /
`_compute_explosion_damage`. Found and fixed AG39. Run: 0 of 3000 differ.

## 38. Revisited maps (`npm run agecheck`, 2026-12-07)

`tools/agecheck.mjs` (`src/agecheck.ts`) puts living and dead critters with items and jammed locks on all
three elevations, sets the clock and the map's last visit, and runs `mapLoadSavedAging` against CE
`map.cc mapLoadSaved` / `_map_age_dead_critters` (healing, fleeing, the piles of the dead with their random
frames, dropped items, unjamming, the RNG draws), with `maps.txt`'s `dead_bodies_age` parsed as
`wmMapInit`. Found and fixed AG40. Run: 0 of 2000 differ.

## 39. Kill experience (`npm run xpcheck`, 2026-12-07)

`tools/xpcheck.mjs` (`src/xpcheck.ts`): a victim dies from an attack by the dude, his teammate, an enemy or
its own teammate (intended or not, its `destroy_p_proc` overriding or not): `noteHit` and `Combat.perish`
against CE `combat.cc _apply_damage` (who hit it, the INT roll for a teammate) and `_damage_object` (the
experience and the kill counter); and `Combat.giveExps` against `_combat_give_exps` (the message with its
random prefix). Found and fixed AG41. Run: 0 of 3000 differ.

## 40. Combat sequence (`npm run seqcheck`, 2026-12-07)

`tools/seqcheck.mjs` (`src/seqcheck.ts`): `Combat.combatSequence` against CE `combat.cc _combat_sequence`
(the dead leave, then the knocked-out and disengaging; `_compare_faster` by Sequence, then Luck; the clock
+ 50 ticks — CE's qsort leaves ties to the C library, so the sorted keys are compared) and
`Combat.sequenceInit` against `_combat_sequence_init` (the order, both who-hit-me's with the INT roll).
Found and fixed AG42. Run: 0 of 3000 differ.

## 41. Combat messages (`npm run logcheck`, 2026-12-07)

`tools/logcheck.mjs` (`src/logcheck.ts`) builds random attacks — either side the dude or a proto critter
of either gender, alive or dead, the critter hit instead, both sides' flags and damage, the hit location,
the critical message, up to three extras, the weapon (its strength against the dude's ST and Weapon
Handling), brief or verbose messages — calls `Combat.combatDisplay` and reads the message window back by
line number, against CE `combat.cc _combat_display`, `combatCopyDamageAmountDescription`,
`combatAddDamageFlagsDescription` and `hitLocationGetName` (`combat.msg`; the art alias from
`critters.lst` as `artInit` reads it). CE keeps one text buffer through the function and a missing
message leaves it as it was; the reference does the same. Found and fixed AG43. Run: 0 of 3000 differ.

## 42. Deaths (`npm run deathcheck`, 2026-12-07)

`tools/deathcheck.mjs` (`src/deathcheck.ts`), the violence level set per case:
- pick: `pickDeath` against CE `actions.cc _pick_death` / `_check_death` (the Molotov, Pyromaniac,
  Flameboy, `CRITTER_SPECIAL_DEATH`, Bloody Mess, melee / thrown / single-shot / other attacks, the side
  hit);
- corpse: `critterKill` without animation against `critter.cc critterKill` (a fall's single frame, the
  death frame through `_obj_fix_violence_settings`, without art the blood fall; hit points, `DAM_DEAD`,
  `itemDestroyAllHidden`);
- drop: `critterKill` animated as script damage does it against `actions.cc actionDamage` →
  `_show_death` (everything carried drops after electrified / exploded to nothing, unless
  `CRITTER_SPECIAL_DEATH` or `CRITTER_NO_DROP`).

The victim's `staticAnimation` calls back at once, so a kill ends inside the call. `artExists` is a file
in `art/critters/` (`art.cc artBuildFilePath`, `_art_get_code`, `artAliasFid`'s aliased animations).
Found and fixed AG44 and AG45. Run: 0 of 3000 differ.

## 43. Perception (`npm run perccheck`, 2026-12-07)

`tools/perccheck.mjs` (`src/perccheck.ts`): an observer (PER, facing, multihex) and a target (the dude
sneaking with Sneak working or not, or a critter; multihex; an active Stealth Boy) near the dude, on the
same elevation or not, in combat or not: `isWithinPerception` and `obj_can_hear_obj` against CE
`combat_ai.cc isWithinPerception` (`objectGetDistanceBetween`, `actions.cc _can_see`) and
`interpreter_extra.cc opObjectCanHearObject`. `obj_can_see_obj`'s straight path is not covered. Found and
fixed AG46. Run: 0 of 3000 differ.

## 44. Action points (`npm run apcheck`, 2026-12-07)

`tools/apcheck.mjs` (`src/apcheck.ts`): `Weapon.getAttackAPCost` for every weapon proto's primary and
secondary attack (the dude with Fast Shot, Bonus HtH Attacks, Bonus Rate of Fire, or a critter; aimed or
not), `getReloadAPCost`, and `unarmedAPCost` for the 14 unarmed moves, against CE `item.cc
weaponGetActionPointCost` (`_attack_subtype`, `weaponGetRange`) and `combat.cc unarmedInitVanilla`. Run: 0
of 3000 differ.

<!-- audited: 2026-12-07 -->

## 45. Line of sight (`npm run sightcheck`, 2026-12-07)

`tools/sightcheck.mjs` (`src/sightcheck.ts`): the map's objects are swapped for an observer, a target
(multihex or not) and up to 12 critters, scenery, walls and items with random `OBJECT_HIDDEN`,
`OBJECT_NO_BLOCK`, `OBJECT_MULTIHEX`, `OBJECT_SHOOT_THRU` and `OBJECT_LIGHT_THRU` flags around the line
between them. Compared: the first obstacle of `GameMap.straightPathObstacle` against CE `animation.cc
_make_straight_path_func` (a6 16) with `object.cc _obj_blocking_at` (the screen geometry is burstcheck's
port of `tile.cc`), and `obj_can_see_obj` against `interpreter_extra.cc opObjectCanSeeObject` (DH2's
`isWithinPerception`, which perccheck checks, and the obstacle is the target), with `[dh2]
sight_through=ce`. One object a tile, so a tile list's order is not tested. Run: 0 of 3000 differ; with
the line's `− 1` centre fix (AG37) or the `OBJECT_NO_BLOCK` test taken out it finds 78 and 424.

<!-- audited: 2026-12-07 -->

## 46. Deep save / load (`npm run savecheck`, 2026-12-07)

`tools/savecheck.mjs` (`src/savecheck.ts`): per map (12 by default, `--all` for maps.txt) seeded changes
as play makes them — about 12 % of the living critters killed (not one in an animation), 8 % of the
objects hidden, unscripted doors locked and jammed (a door script sets its lock in `map_enter_p_proc`),
critters turned, LVARs set past the ones scripts use, script timers added (tagged userdata ≥ 900000),
the dude given a 10mm pistol with part of its rounds, three boxes of ammo with a part top box and a
leather jacket worn. A deep snapshot (every object's pid, tile, elevation, orientation, flags,
visibility, art, name, doors, light, script, LVARs, inventory with loaded ammo and charges; a critter's
HP, injury flags, hands and corpse pose; the dude; GVARs, MVARs, the tagged timers) is compared after a
save and a load (CE `loadsave.cc` keeps all of it) and after leaving for another map and coming back
(CE `map.cc`'s map cache; script timers go, `_queue_leaving_map`). Left out on the way back: what map
scripts do on entry (GVARs, MVARs, objects they create or destroy, a scripted object's visibility,
flags and LVARs, scenery they move) and where living critters walk. Found AG47–AG50. Run: 0 fields
differ on the 12 maps; with `injuryFlags` taken out of the saved fields it finds them on arvillag.

## 47. Inventory operations (`npm run invopcheck`, 2026-12-07)

`tools/invopcheck.mjs` (`src/invopcheck.ts`): 3000 seeded cases of 3–12 operations on a fresh proto
critter — `add_mult_objs_to_inven` of a new object (an ammo box with a part top box, a weapon with some
rounds, a misc item or money with charges, a drug; counts −1, 0, 1, 2, 3, 5) and
`rm_mult_objs_from_inven` of one of its stacks. The inventory after each operation ([pid, quantity,
rounds, charges]) and what each remove returned are compared with CE `interpreter_extra.cc
opAddMultipleObjectsToInventory` / `opRemoveMultipleObjectsFromInventory` and `item.cc itemAdd` /
`itemRemove` / `_item_identical` (a scripted proto's objects have their own sids and never stack).
Found AG51. Run: 0 of 3000 differ; with money's exception taken out of `approxEq` it finds 460.

<!-- audited: 2026-12-07 -->

## 48. Protos against the originals (`npm run protocheck`, 2026-12-07)

`tools/protocheck.mjs` (`src/protocheck.ts`) reads the original `.pro` files as CE's database finds
them (`db.cc`: the install's loose `data/` folder, then `patch000.dat`, then `master.dat`;
`tools/dat2.mjs` reads DAT2, `DH2_FALLOUT2_DIR` names the install) and parses them as CE `proto.cc
protoRead` / `protoItemDataRead` / `protoSceneryDataRead` and `critter.cc protoCritterDataRead` do
(big-endian; a critter's damage type optional). Two comparisons: every field of `proto/pro.json` (the
pipeline's output; checker 6 of the known-bugs list for protos) and `proto_data(pid, member)` for every
proto and every member `protoGetDataMember` answers, the name and description from the `pro_*.msg` the
message id names (tiles, which fall into the misc layout, and misc's description, typed as an int, left
out). Run: 7650 protos, 0 differences. A weapon's `soundID` in `pro.json` is its `soundCode` (the
weapon sound), not the item's sound byte, which CE reads only for containers; misc protos' odd charges
(516: 695727660) are in the originals. With `proto_data`'s weight member off by one it finds 531.

<!-- audited: 2026-12-07 -->

## 49. Maps against the originals (`npm run mapfilecheck`, 2026-12-07)

`tools/mapfilecheck.mjs` reads every converted map's original `.map` (the install, as protocheck finds
it) as CE `map.cc mapLoad` does: `mapHeaderRead`, the map variables, `_square_load`, `scripts.cc
scriptLoadAll` (16-script extents; a spatial script's tile and radius) and `object.cc objectLoadAll`
(`objectRead`, `proto.cc objectDataRead` by the proto's type, the inventory recursively). Compared with
`maps/*.json`: the entrance, every floor and roof square (the JSON's rows run mirrored), the spatials,
and per object pid, fid, flags, tile, rotation, light, script, critter HP / AI packet / team, weapon
ammo, misc charges, key, door, stairs, elevator and exit-grid data, and the inventory. First run: everything matched but the scripts of 153 objects on 35 maps (AG52: `fomap.py` took the script from `scriptIndex` when the sid was −1; CE `objectLoadAll` attaches one only by the sid). After the fix and a re-run of `export_maps`: 153 maps, 0 differences.

<!-- audited: 2026-12-07 -->

## 50. Stairs, ladders and transitions (`npm run portalcheck`, 2026-12-07)

`tools/portalcheck.mjs` (`src/portalcheck.ts`, `src/mapTransition.ts`): every stairs and ladder object of
the converted maps (101) and 2000 seeded cases (destination map 0 / −1 / −2 / this map / the Modoc B&B
and Squat A maps, tile 0 / −1, elevations 0–3, every rotation) go through `portalUse` and
`transitionPlan` against CE `proto_instance.cc useStairs` (another map when `destinationMap > 0`) /
`useLadderUp` / `useLadderDown` (when `!= 0`), `obj_types.h builtTileGetTile` / `GetElevation` /
`GetRotation` and `map.cc mapSetTransition` / `mapHandleTransition` (town map, world map, a reload or
not, the dude placed or the map's entrance). Then a few are used for real (`--walks N`, default 8): the
dude next to it, `[dh2] ladder_down=ce`, and where he stands afterwards. Found AG53. Run: 0 differences
(12 walks); with the builtTile's rotation dropped it finds 445 cases and 2 walks.

<!-- audited: 2026-12-07 -->

## 51. Combat turns (`npm run turncheck`, 2026-12-07)

`tools/turncheck.mjs` (`src/turncheck.ts`): 2000 seeded fake combats (as seqcheck's) of the dude and one
to three proto critters, hostile or not, knocked out / down or losing the turn, with AP spent, the
dude's HtH Evade and Bonus Move ranks and a weapon or nothing in each hand (brass knuckles and the
other `WEAPON_ANIMATION_NONE` weapons included). Checked: the AP `Combat.setMoveAll` gives at a round's
start and the dude's free move (CE `combat.cc _combat_set_move_all`, `_combat_turn`: 2 × Bonus Move),
`Combat.unusedApAC` while it is someone's turn (`stat.cc critterGetStat(STAT_ARMOR_CLASS)`: the AP,
twice plus Unarmed / 12 for the dude with HtH Evade and no weapon by its proto's animation code), and
`Combat.turnSkipped` (`_combat_turn`: knocked out, dead or losing the turn; `DAM_LOSE_TURN` cleared).
Run: 0 of 2000 differ; with Unarmed / 10 it finds 228.

<!-- audited: 2026-12-07 -->

## 52. Stealing (`npm run stealcheck`, 2026-12-07)

`tools/stealcheck.mjs` (`src/stealcheck.ts`): 3000 seeded attempts, stealing or planting, by the dude
(Pickpocket or not) or a proto critter on a proto critter, a party member or not, with any proto item,
steal count 1–12, both rotations, the target knocked down / out or not, before or after the first day
(criticals) and a seeded d100 stream. `skillUse.ts performSteal` against CE `skill.cc
skillsPerformStealing`: the modifier (`1 − _gStealCount`, −4 × `itemGetSize`, −25 for
`actions.cc _is_hit_from_front`, skipped for the dude with Pickpocket; +20 knocked down / out), the
chance capped at 95, the dude's automatic critical success on a party member, and the catch roll
(the target's Steal − the modifier; none after a critical, caught at once after a critical failure),
each roll through `random.cc randomRoll` / `randomTranslateRoll` with the case's d100 values. Run: 0 of
3000 differ; facing 4 apart treated as behind, or the party test on the thief, finds 199.

<!-- audited: 2026-12-07 -->

## 53. The event queue (`npm run queuecheck`, 2026-12-07)

`tools/queuecheck.mjs` (`src/queuecheck.ts`): 3000 seeded cases of one to eight timed events on four
owner critters (delays 0 to two days), the clock moved in one to four steps (1 tick to three days) by
`game_time_advance` (`GameTime.advanceTicksByDay`), by another clock jump (`GameTime.advanceTicks`: a
book, First Aid / Doctor, a combat round, world map travel) or by a rest (`moveClock` +
`queueProcessEvents`). An event that runs may take its owner's events off the queue, queue new ones
(delay 0 included) and stop the processing (`queueBail`); the midnight and map update events are moved
out of the way. Checked against CE `queue.cc queueAddEvent` (after the events of the same time),
`queueProcessEvents` (the head while due, new events included, until a handler returns 1),
`queueRemoveEvents` and `interpreter_extra.cc opGameTimeAdvance` (a day at a time, then the rest):
which events run, in what order and at what game time, and which are left. Found AG54 (1364 of 3000
differed: every clock jump ran only the events due before it, at its end time, ignoring a stop).
Run: 0 of 3000 differ; with ties run last in, first out it finds 1769.

<!-- audited: 2026-12-07 -->

## 54. Art fids, pids and carried items (`npm run fidcheck`, 2026-12-07)

`tools/fidcheck.mjs` (`src/fidcheck.ts`): two parts.
- Every object of nine maps (artemple, arvillag, klamall, denbus1, modmain, vctycocl, redment, ncr1,
  sfchina: about 22600) through the scripts' `obj_art_fid`, `art_anim` and `obj_pid`, against the fid
  and pid the map file gives it (CE `map.cc mapLoad` → `objectRead`; the JSON's `frmPID`, which
  mapfilecheck checks against the `.map` files). A critter that is playing a script's animation when
  sampled is left out, since CE's fid follows that animation too. `obj_is_carrying_obj_pid` is checked
  for every item in the inventory tree against `inventory.cc objectGetCarriedQuantityByPid` over the map
  JSON's inventory. Only objects that have no script of their own and can be found by pid and tile are
  checked.
- 600 seeded dudes: armor or none, any weapon or misc item in either hand, either hand active,
  standing, walking or running (`Critter.walkTo`). Checked against `art.cc buildFid(OBJ_TYPE_CRITTER,
  …)`, using the armor proto's art for the dude's gender or the unarmored line (`inventory.cc
  _adjust_fid`), ANIM_STAND / ANIM_WALK / ANIM_RUNNING, and the active hand weapon's animation code.
- 96 critters killed by the dude at each rotation (`fidDeathTry`, added 2026-12-07), half of them on art
  lines whose knockdown and death FRMs come one file per direction. Checked: the corpse's rotation bits,
  per `buildFid` as `actions.cc` calls it (rotation + 1). The expectation is whether the art file for
  that rotation (`.fr<rotation − 1>`) is in the Fallout 2 install's `critter.dat` / `patch000.dat`
  (`tools/dat2.mjs`; `DH2_FALLOUT2_DIR`). Without an install, this part is skipped. Without the rotation
  bits, 3 groups differ.

Found AG55: `obj_art_fid` returned the map's fid as loaded, and 0 for the dude, so the 20 trap scripts'
`art_anim(obj_art_fid(dude_obj)) == 19` (a running dude does not spot the trap) never held. With the
old `frmPID` behaviour, all 600 dude cases differ. Run: 0 groups differ.

<!-- audited: 2026-12-07 -->

## 55. Proc dispatch (`npm run proccheck`, 2026-12-07)

`tools/proccheck.mjs` (`src/proccheck.ts`): a probe script, whose every proc records its self_obj,
source_obj, target_obj and fixed_param, is put on a scenery object, an item and critters next to the
dude. Before each action their source, target and fixed param are set to stale markers, because CE keeps
a script's source, target and fixed param until `scriptSetObjects` / `scriptSetFixedParam` change them.
Then the engine's own paths run:
- using the scenery, and using the item from the inventory;
- picking the item up, and dropping it (a critter's `is_dropping_p_proc` too);
- looking at and examining the scenery;
- Lockpick on the scenery, and the item used on the scenery;
- a push and a spatial;
- a script's `critter_dmg`, a kill by the dude, `kill_critter` and `destroy_object`.

The procs run, their order and what each saw are checked against CE's call sites (`proto_instance.cc`
`_obj_use` / `_obj_pickup` / `_obj_drop` / `_obj_look_at` / `_obj_examine` / `_obj_use_skill_on` /
`_protinst_use_item_on`, `actions.cc actionPush` / `actionDamage`, `scripts.cc scriptsCheckSpatials`,
`combat.cc _damage_object`, `critter.cc critterKill`, `object.cc objectDestroy`). Found AG56 (12
actions differed). Run: 0 of 15 differ; a use without the target set finds 2.

<!-- audited: 2026-12-07 -->

## 56. Elevators (`npm run elevatorcheck`, 2026-12-07)

`tools/elevatorcheck.mjs` (`src/elevatorcheck.ts`) covers every elevator stub on the maps (scenery
0x200050D: 14 maps, 103 floors). Fallout 2's elevator scripts (ZSElev01 / ZSElev02) all ask
`metarule(METARULE_ELEVATOR, −1)`, so the stub always gives the type. For each floor of the stub's
type, the dude stands next to the stub on its elevation and the doors there are set open. Then a
script's request runs (`scripting.ts requestElevator`) and the floor's button is pressed.

Checked against CE:
- `scripts.cc scriptsRequestElevator`: the stub search, which gives the type and the level.
- `elevator.cc elevatorSelectLevel`: the start floor (computed by `ceStart`) and
  `gElevatorSoundEffects`.
- `scripts.cc scriptsHandleRequests`: the floor's map transition, or the elevation, tile and
  ROTATION_SE, and which door is shut.

Found AG59. Run: 0 groups differ. Without the stub's level or the rotation, 7 groups differ.

<!-- audited: 2026-12-07 -->

## 57. Flag constants and flag intrinsics (`npm run flagcheck`, 2026-12-07)

`tools/flagcheck.mjs` (`src/flagcheck.ts`) has two parts.
- Constants: every `#define` and enum member in CE's headers (`obj_types.h`, `proto_types.h`,
  `combat_defs.h`, the `*_defs.h` files, `interpreter_extra.cc`'s enums and others: 737 names) against
  any constant of the same name in `src/`. That is RV12's kind of bug (OBJECT_HIDDEN tested as
  0x01000000). 155 of them are named in `src/`, and all match. This part needs `raw/fallout2-ce`.
- Intrinsics: every object of the nine fidcheck maps (about 22600) through `obj_type` (the fid's
  type), `obj_item_subtype`, `obj_is_open` (`objectIsOpen`: frame != 0), `obj_is_locked` (a door's
  open flags or a container's data flags in the map file; objects with a script of their own are
  left out) and `critter_state`.

Found AG58: `obj_is_open` was DH2's open flag, not the frame. Run: 0 groups differ.

<!-- audited: 2026-12-07 -->

## 58. Animations and action sequences (`npm run animcheck`, 2026-12-07)

`tools/animcheck.mjs` (`src/animcheck.ts`) has four parts (`--parts data,seq,walk,swap`).
- data: every FRM in `art/imageMap.json` against the original file in the Fallout 2 install. The
  originals come from loose `data/`, `patch000.dat`, `critter.dat` and `master.dat`
  (`DH2_FALLOUT2_DIR` names the install). It compares what CE's `art.cc` reads: frames per second
  (0 = 10), the action frame, the frame count, the per-rotation offsets, and each frame's size and
  shift. A FRM split by direction (`.fr0` – `.fr5`) is one file per rotation. 12715 FRMs.
- seq: the dude's actions on artemple, through the player's own entry points:
  - the action: picking up an item, using scenery (also one with extendedFlags 0x01), using an item
    on it, a skill on it, or a script's `use_obj` on it (from a critter's script, with an item as
    target_obj, from a scenery's script);
  - the distance: next to it, 4 hexes (a walk) or 5 hexes (a run);
  - the hands: unarmed or with a spear drawn;
  - the cut: none, or cut short (`Critter.clearAnim`, CE `reg_anim_clear`) while walking or in the
    first static animation.

  The animations, the procs (and whether the magic hands were still playing) and the sounds are
  recorded as tokens. They are matched with the sequence CE registers in `actions.cc` and with
  what `animation.cc _anim_set_end` keeps after a cut: only forced callbacks (`_is_next_to`), then
  the dude stands.

Found AG60:
- `use_p_proc` ran during the animation, not after it;
- no weapon was put away or taken out;
- the run threshold was wrong;
- the AP for a use-on in combat were taken late;
- a ground pickup played a sound.

Then AG61: `use_obj` from a critter's script used the object at once (now
`interpreter_extra.cc opUseObject`'s sequence, by target_obj).

- offset (in the seq runs): every settled change of the dude's art, frame and CE offset
  (`Critter.ceOff`, CE obj->x/y, `animOffsetModel` 'ce') is recorded. It is matched with obj->x/y
  computed from the art data as `animation.cc _object_animate` does: at an art change, the old
  art's rotation offset plus the start frame's delta; at each frame, its delta; at `_dude_stand`, 0,
  or with a weapon the summed take-out deltas plus the stand art's rotation offset; a walk ends on
  the hex centre. Found AG63: a stand between the steps of one action. 84 sequences.
- walk (2026-12-08): the dude walks or runs to 8 targets that need turns, unarmed or with the
  spear, whole or cut after 2 hexes (64 walks). Each frame's walk offset (`Critter.shift`) is
  matched with `animation.cc _object_move`: it starts at 0 on frame 0 plus that frame's delta; each
  next frame (the cycle wraps) adds its delta for the current rotation; when the offset reaches that
  rotation's hex step (`tile.cc _off_tile`, `dword_51D984`) the critter steps a hex, keeps the rest
  and turns. A step DH2 takes on another frame is a mismatch too. The seq runs check their walks the
  same way. A planted error (the rest dropped at a hex step) shows in 4 groups.
  A walk or run that ends checks the stand after it too (with the spear: the take-out deltas plus
  the stand's rotation offset).
- swap (2026-12-08): a weapon change in each of the six rotations (42 changes):
  - the change-hand button (`interface.cc interfaceBarSwapHandsAnimatePutAwayTakeOutSequence`):
    spear to empty hand, empty hand to spear, spear to spear;
  - `inven_unwield`'s put-away (`_invenUnwieldFunc`);
  - the AI's wield that waits, from an empty hand and over a drawn spear (`_invenWieldFunc`);
  - a script's animated wield.

  obj->x/y through the put-away, the take-out and the stand after it are checked with the same
  model. Found AG83.
- Found AG81: while the next step's art loaded for the first time, DH2 showed the stand for a
  frame (one fetch, ~10 ms): CE goes on from the last step's frame.

Run: 0 groups differ (seq 84 sequences, walk 64 walks, swap 42 weapon changes).

<!-- audited: 2026-12-07 -->

## 59. Combat animations (`npm run combatanimcheck`, 2026-12-08)

`tools/combatanimcheck.mjs` (`src/combatanimcheck.ts`) has one critter attack another on artemple
through `Combat.attack`, with the outcome forced: `attackCompute` is replaced by one that sets the
case's hit, critical flag, the defender's results (none, knocked down, knocked out, on fire, dead),
damage and knockback. The attack runs in a fight (`world.combat`, `world.inCombat`), as
`applyDamage` and the knocked-out wake-up expect. Seeded cases vary:
- the weapon: unarmed (an NPC kicks 1 time in 4), thrusting and swinging melee weapons, single-shot
  guns without a visible projectile (bullets) and with one (lasers, plasma), from critters whose art
  has the weapon's animations;
- the outcome: a hit with each result, knockback 0–6, a miss, a critical miss;
- the violence level 0–3, the side hit (the defender facing the attacker or turning its back), and a
  critter one hex ahead of or behind the defender (for `_pick_fall`).

Recorded: every art the two critters start (its file code), every sound of theirs and the weapon's
(`hasSfx` answers yes, so a missing file is still heard), the attacker's frame when the dodge starts,
and the defender's end — dead, flat and not blocking, hexes slid, money dropped. The map facts the
reference needs (blocked hexes beside the defender, the first blocked hex in the knockback direction,
the facings) are reported too.

The CE reference follows `actions.cc`: `_action_melee` (the attack, the hit or contact sound, the
dodge timed so that both action frames meet; a critical miss takes the hit branch),
`_action_ranged` (point, attack, unpoint; a projectile's flying and HIT sounds; without one a
silent dodge on a plain miss and no HIT sound), `_show_damage` (the attacker's own damage for a
critical miss), `_show_damage_to_object` with `_pick_death` (`deathcheck.mjs`, the normal and the
maximum blood tables), `actionKnockdown`, `_pick_fall`, `_action_blood` and `_show_death`. Art
existence comes from the art files (`art.cc _art_get_code`, `artAliasFid`), action frames from
`art/imageMap.json` per rotation. Cases CE would cancel whole (an art missing for a registered
animation) are not generated.

Found:
- AG64: a critter that lived through a fire dance kept its alias art line;
- AG65: a knockback's stand-up and a dying slide's blood pool played twice;
- AG66: an attacker's critical failure showed no reaction (or cut the attack animation);
- AG67: the melee dodge started one dodge action frame late, and a critical melee miss was dodged;
- AG68: ranged sounds (`cmbtflx`, no flying sound, no HIT sound for a projectile that missed, a HIT
  sound for bullets) and a dodge on a critical ranged miss.

Offsets (2026-12-08): both critters' art, frame and CE offset (obj->x/y) are recorded through the
attack and matched with animcheck's model (§58: `_object_animate`, `_dude_stand`; a critter as
placed is taken as it is). Found AG81 (the stand shown while the next art loads) and AG82 (a corpse
after a knockback slide froze one frame early).

Run (300 attacks, seed 1, ~17 min): 89 deaths, 70 misses, 0 mismatches. With offsets: 60 attacks
seed 1 and 300 attacks seed 2, 0 mismatches.

## 60. Healing skills (`npm run healcheck`, 2026-12-08)

`tools/healcheck.mjs` (`src/healcheck.ts`) has the player use First Aid, Doctor, Repair, Traps or
Science through `skillUse` (what the Skilldex runs once the target's `use_skill_on_p_proc` has not
overridden), or a medical kit through `objUseItemOn`, on artemple. Seeded cases vary the target
(the player, an NPC, a robot from the protos), the HP missing, the damage flags (eye, arms, legs),
a dead target, Healer ranks, the skill's three usage slots filled hours ago (1 to 48, 24.5 among
them), a party member better at the skill (its own best skill or not), combat for the kits, and the
rolls (forced success, failure, critical either way, or free dice). The roll hook reports each
roll's chance and critical chance (`RollEvent.critChance`) and who made it.

Compared with a port of CE's `skill.cc skillUse` (with `skillRoll`, `skillGetFreeUsageSlot`,
`skillUpdateLastUse`, `_show_skill_use_messages`), `party_member.cc partyMemberGetBestInSkill` /
`partyMemberGetBestSkill` and `proto_instance.cc _protinst_use_item_on`: rc, the rolls, the damage
flags left, the HP healed (in CE's random range, capped), the game time, XP, the slots, the message
log and whether the kit could be used up. CE quirks the reference keeps: the dead take no time
(CE's `break` leaves the switch before it), First Aid's dead messages are only debug prints, every
flag roll after a Doctor success gives the XP again, a blinded player's later rolls see again.

Found: nothing — DH2's `skillUse` already matched. Run (600 uses each, seeds 1–3, ~6 s): 0
mismatches. Two bugs planted in `js/skillUse.js` (Doctor's time per attempt, the party member's
best-skill test) were caught.

## 61. Reloading and unloading (`npm run reloadcheck`, 2026-12-08)

`tools/reloadcheck.mjs` (`src/reloadcheck.ts`) lays out the player's inventory — ammo stacks (a few
boxes, the top one part-used) of the weapon's caliber and of others, a drug, another weapon, another
one of the same weapon (empty, or with other rounds) — and acts on a weapon through the player's own
paths, on artemple:
- `hud`: the weapon in the active hand, the attack button in reload mode (`ui.ts`), in combat with
  0–4 AP or out of it;
- `drag`: an ammo stack dropped on the weapon (`dragdrop.ts tryLoadAmmoIntoWeapon`), the Move Items
  window answering a number of boxes (`setAmountOverrides`);
- `unload`: the item menu's Unload (`itemMenu.ts unloadInventoryWeapon`, as `panel.ts` calls it).
The weapon is in the hand or in the list, alone or in a stack of two. The Solar Scorcher (light)
is left out.

Compared with a port of CE's `item.cc weaponAttemptReload` / `weaponCanBeReloadedWith` /
`weaponReload` / `weaponUnload` / `itemAdd` / `itemRemove` / `_item_identical`, `interface.cc
_intface_use_item` / `_intface_item_reload` (the AP: 2, 1 for a fast-reload weapon, spent only when
something loaded) and `inventory.cc _drop_ammo_into_weapon` and the UNLOAD action: the weapon, the
whole list afterwards (order, counts, top boxes, rounds and ammo types), the AP, the sounds (READY)
and the message log.

Found:
- AG69: unloading or drag-reloading one weapon of a stack acted on the whole stack; CE splits one
  off and adds it back (an identical stack, else the end of the list).

Run (400 cases each, seeds 1–3, ~5 s): 0 mismatches. Planted: the weapon stacking test
(`WeaponObj.approxEq`) made a stack of a loaded and an empty pistol — caught (51 cases).

## 62. Explosive timers (`npm run trapcheck`, 2026-12-08)

`tools/trapcheck.mjs` (`src/trapcheck.ts`) puts dynamite or plastic explosives in the player's hand or
inventory list (one, a stack, maybe already armed and ticking, maybe a spare of the same and a drug
beside it) and uses it as the player does — from the hand on the interface bar (`Obj.use`) or from
the inventory window (`Obj.use` fromInventory) — on artemple. The Set Timer window answers 10–180
seconds or Cancel (`setTimerOverrides`), the Traps roll is forced, sometimes with Demolition Expert or a
party member better at Traps. Explosions are recorded, not run (`Obj.explode`), and a combat the
dropped explosive would start is recorded too (`Combat.start`).

Compared with a port of CE's `proto_instance.cc _obj_use_explosive` (590 / 589, `explosiveActivate`,
the roll and the event: 10 × seconds, a failure at half, a critical failure at 0, rc 2 always),
`_obj_use_item` (out of the hand, `itemReplace`, at the feet), `inventory.cc` ITEM_USE (one off the
list and back with `itemAdd`) and `queue.cc explosionFailureEventProcess`: the messages, the rolls,
where every explosive ends up (hand, list position, the ground at the player's feet) with its pid
and queued explosion, the inventory list, the explosions at once and their damage range.

Found:
- AG70: an explosive used from the hand stayed there after Cancel or when ticking, and an armed one
  took a spare into the hand;
- AG71: an armed explosive in a hand went off at its stale position and stayed in the hand.

Run (300 uses each, seeds 1–2, ~12 s): 0 mismatches. Planted: the bar no longer taking it out of the
hand — caught (107).

<!-- audited: 2026-12-08 -->

## 63. Sneak (`npm run sneakcheck`, 2026-12-08)

`tools/sneakcheck.mjs` (`src/sneakcheck.ts`) sets the player's Sneak skill (around each of CE's retry
thresholds), sneaking or not (its event queued), sometimes Silent Running, Silent Death or a party
member better at Sneak, and does one thing on artemple: Sneak from the skilldex (`skillUse`), the
queued sneak event firing, leaving the map (the event's leave-map proc), the run command
(`stopSneakToRun`), a running `walkTo` (the move art is withheld so nothing moves; the player carries
nothing — the boot inventory overloads it), or Silent Death's condition (`Combat.silentDeathApplies`)
for the two rotations and who-hit-me. The Sneak roll is forced.

Compared with a port of CE's `critter.cc` `dudeEnableState` / `dudeDisableState` / `sneakEventProcess`
/ `_critter_sneak_clear`, `skill.cc skillRoll` (the party member best at Sneak), `animation.cc`
`_dude_run` / `animationRegisterRunToTile` and `combat.cc attackCompute` (`actions.cc
_is_hit_from_front`): sneaking and working afterwards, the rolls, the queued sneak events' delays,
whether the walk ran, whether Silent Death applied. (CE keeps `_sneak_working` when Sneak goes off;
DH2 clears it — nothing reads it while not sneaking.)

Found nothing: DH2 already matched CE.

Run (300 and 500 cases, seeds 1 and 7, ~4 s): 0 mismatches. Planted: run ending Sneak despite Silent
Running and Silent Death ignoring who-hit-me — caught (45); the 135 threshold as `>=` — caught
(14, seed 3, 1500 cases; the default is 600).

<!-- audited: 2026-12-08 -->

## 64. Doors and containers (`npm run doorcheck`, 2026-12-08)

`tools/doorcheck.mjs` (`src/doorcheck.ts`) puts a door (scenery 2) and a container (item 42) down
beside the player on artemple (which has neither), and in each case sets one open or closed (frame
and DH2's open flag, a door's `OBJECT_OPEN_DOOR` flags), maybe locked or jammed, with a stand-in
script (none, a `use_p_proc` that runs, one that overrides), maybe a critter in the doorway, then uses
it as the player or another critter does (`Obj.use`) or opens / closes it as a script does
(`obj_open` / `obj_close`). The checker waits until the animation is done and records only the object's
own sounds (the map's ambient sounds go on, and the message window's rate-limited `monitor` beep is
left out). The loot window is recorded, not opened, and not compared (CE opens it in the action
layer).

Compared with a port of CE's `proto_instance.cc` `_obj_use_door` (the locked sound, the script, 597 for
a blocked doorway, the toggle), `_obj_use_container` (locked: the sound, 487, no script; 485 / 486 by
the frame before the animation) and `objectOpen` / `objectClose` → `objectOpenClose` (only from the
right frame; locked: nothing; `objectUnjamLock`): the messages, the sounds, whether the script ran,
open (the frame and DH2's flag), passable, locked and jammed.

Found nothing: DH2 already matched CE.

Run (300 cases each, seeds 1 and 2, ~2 min each — the door animation is waited for): 0 mismatches.
Planted: no doorway check and `obj_open` ignoring the lock — caught (75).

<!-- audited: 2026-12-08 -->

## 65. Drugs, addiction and withdrawal (`npm run drugcheck`, 2026-12-08)

`tools/drugcheck.mjs` (`src/drugcheck.ts`) sets up the player (SPECIAL 5, carrying nothing — the boot
inventory overloads it and CE's `critterGetStat` takes AP off for that) or another critter, a drug of
the protos, doses of it still queued, the player's addiction GVAR, a withdrawal of it or of another
drug pending or running (started through DH2's own event), Chem Reliant / Chem Resistant / Flower
Child, and seeds the RNG on both sides. Then one action: take the drug (`useDrug`), let a queued dose
wear off, fire the withdrawal's start or end, or leave the map. Poison and radiation drugs only appear
in withdrawal and leave cases (radcheck follows those levels).

Compared with a port of CE `item.cc` — `_item_d_take_drug` (the Jet antidote, `_item_wd_clear_all`,
`_drug_effect_allowed`'s dose limit, the addiction roll with the traits and Flower Child),
`_perform_drug_effect` (stat0 -2's random amount, the bonus layer, HP through `critterAdjustHitPoints`,
the gained / lost / "Nothing happens." / succumbs messages from `critterGetStat` before and after),
`_insert_drug_effect`, `withdrawalEventProcess` / `performWithdrawalStart` / `performWithdrawalEnd`
(the perks read from `perk.cc` `gPerkDescriptions`, a week halved by Chem Reliant and Flower Child,
Jet's never ending) and `queue.cc _queue_leaving_map`: the messages, the bonus layer's changes, HP,
death, the queued doses and withdrawals, the addiction GVARs and the ADDICT indicator.

Found and fixed (known_bugs AG74): the Jet antidote removed the Jet withdrawal events. CE leaves them
queued, so a withdrawal that hasn't started yet still starts.

Run (1000 cases each, seeds 1–4, ~7 s each): 0 mismatches. Planted: the dose limit off by one,
Chem Resistant's shorter doses, a shorter withdrawal week, Jet's withdrawal ending — all caught.

<!-- audited: 2026-12-08 -->

## 66. Radiation and poison (`npm run radcheck`, 2026-12-08)

`tools/radcheck.mjs` (`src/radcheck.ts`) runs every case on a stand-in for the player: a fresh critter
set as `world.player` for the case. The radiation and poison functions act on the dude only, and a
radiation death here doesn't trigger the real player's death scene (its dialog is closed after the
run). The case sets SPECIAL, earlier sickness on the bonus layer, HP, the radiation and poison levels,
Radiation / Poison Resistance, `CRITTER_RADIATED`, Geiger counters in the hands (on or off), queued
radiation events and the poison event, and seeds the RNG on both sides. Then one action:
`critterAdjustRadiation`, `adjustPoison`, the poison event, the midnight check (`checkRads`) or the
earliest radiation event.

Compared with a port of CE `critter.cc` — `critterAdjustRadiation`, `critterAdjustPoison`,
`poisonEventProcess`, `_critter_check_rads` (`statRoll` on EN), `radiationEventProcess` and
`_process_rads` (`gRadiationEffectPenalties`, whose row 0 is empty: level 1 changes nothing): the
messages, both levels, the flag, the queued radiation and poison events, the bonus layer's changes, HP
and death.

Found and fixed:
- known_bugs AG75: a sickness that took a primary stat below 1 never killed. DH2 checked the clamped
  stat; CE checks base + bonus.
- known_bugs AG76: the midnight check took the last radiation event queued as the old level, and a
  sickness undid the queued recoveries in the order they were queued. CE goes by the queue's time order.
- known_bugs AG77: with a Geiger counter in each hand, DH2 listened to the left one. CE checks
  `critterGetItem2`, the right hand.

Run (1000 cases each, seeds 1 and 2, ~6 s each): 0 mismatches. Planted: each of the three fixes
undone, and a different poison delay — all caught.

<!-- audited: 2026-12-08 -->

## 67. Character creation (`npm run charcheck`, 2026-12-08)

`tools/charcheck.mjs` (`src/charcheck.ts`) makes every case's character on a fresh `Player`, reset as
a new game resets it (`resetForNewGame`; CE `_ResetPlayer`):
- every `premade/*.gcd` (blank, Narg, Mingan, Chitsa, player, demo) read by `parseGcd` and applied as
  the character selector does (CE `_proto_dude_init` → `gcdLoad`);
- random characters as the creator's DONE hands them over: 35 SPECIAL points within the creator's
  limits (base 1–10, with the trait modifier at most 10), up to two traits, three tagged skills, a
  name, age and sex (`Player.applyCreationStats`).

Compared with a port of CE: `gcdLoad` reads the whole `.gcd` itself (base and bonus stats, name, tags,
traits); `protoCritterDataResetStats`' defaults and the EMP DR of 100; `critterUpdateDerivedStats`;
`critterGetStat` with `traitGetStatModifier` and `gStatDescriptions`' limits (the age plus the game
time's years); full HP; level 1, no experience, karma, skill points or perks. Every stat 0–35 but the
unused `STAT_UNARMED_DAMAGE`, plus name, gender, tagged skills and traits. The level-ups after
creation are perkcheck's (§16), the skills skillcheck's.

Found and fixed:
- known_bugs AG78: a female character's Gender stat was 0. DH2 kept the gender in `player.gender`
  only; CE keeps it in `baseStats[STAT_GENDER]`, which the examine lines read.

Run (300 cases seed 1, 1000 cases seed 2, ~5 s each): 0 mismatches. Planted: Bruiser's AP −1 instead
of −2, the premade's age +1, 3 skill points left at creation, a perk kept from before — all caught.

<!-- audited: 2026-12-08 -->

## 68. Every figure's animation offsets (`npm run figcheck`, 2026-12-09)

`tools/figcheck.mjs` (`src/figcheck.ts`) takes every critter art line in `critters.lst` (through the
first critter proto that uses it) with every weapon type it has a take-out FRM for (`art.cc
_art_get_code` ANIM_TAKE_OUT), and places each one as an NPC on artemple. Twelve run at once, each
in its own free spot. In all six rotations each one plays:
- its single animations from the stand, each one ended by the stand (`animation.cc _anim_set_end`:
  `_dude_stand`). Unarmed: magic hands, dodge, hits, punch, kick, throw. With a weapon: dodge, hits,
  throw, parry, thrust, swing, point, unpoint, the shots, and a put-away followed by a take-out;
- the two falls with their stand-up (`actions.cc actionKnockdown`: ANIM_FALL_BACK →
  ANIM_BACK_TO_STANDING, ANIM_FALL_FRONT → ANIM_PRONE_TO_STANDING);
- then a walk and a run with turns (`_object_move`) and the stand after them.

Only animations whose FRM exists are played. obj->x/y and the walk offset along the whole run are
matched with animcheck's model (§58: `_object_animate`, `_object_move`, `_dude_stand`). Deaths
are combatanimcheck's (§59). A figure with nothing but a stand and its deaths (`mabos2`) is skipped.
`--only <art name>,…` runs only the named figures.

Run (~60 min): 91 figures, 326 figure × weapon type combinations, 20163 animations and walks,
0 groups differ. As a counter-test, the old art's rotation offset was left out at an art change:
8 runs show it, out of 2 figures.

combatanimcheck `--all` (2026-12-09) is the same idea for attacks. It picks one weapon for each
weapon type, attack and projectile, and every attacker art line attacks once with each weapon it
has art for, with a seeded outcome. Run (seed 3, 341 attacks): 0 offset mismatches. One knockback
stand-up was missed under load: the checker's quiet wait (600 ms) was shorter than the stand-up
art's first fetch, so the wait is now 1.2 s. Rerun after that: 341/341, 0 mismatches.

<!-- audited: 2026-12-09 -->
