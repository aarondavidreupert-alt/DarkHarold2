# DH2 Agent Interface

Lets a scripted player — an LLM agent driving the browser, or you in DevTools — play DarkHarold2
through `window.dh2agent` (`src/agentApi.ts`). DH2 addition; the game itself never depends on it.

## Start

```
python agent/server.py --port 8124 --fallback <main checkout> --saves <main checkout>/agent_saves
```

then open `http://localhost:8124/play.html#agent&nomovies`.

- `--fallback`: where files missing from `--root` (default `.`) are served from. A git worktree has the
  code but not the extracted assets, so point it at the checkout that has `art/`, `maps/`, `proto/` …
- `--saves`: where exported saves go (default `<fallback>/agent_saves`, gitignored).
- `#agent` installs `window.dh2agent` (also on with `Config.engine.debug`); `#nomovies` skips every movie
  (an agent cannot watch them). Use the hash, not `?agent`: the query string is read as a map name.
- `.claude/launch.json` has this as the `dh2-agent` configuration.

## API

Every action returns a promise of `observe()` taken once the game has settled (player idle, no AI turn
running, not loading). Its `settled` field says how the wait ended: `still` (the player stands), `screen` (a screen or
box waits for input) or `timeout` (15 s, something still runs), with `ms`. In a hidden tab (no `requestAnimationFrame`) the actions step the engine
themselves, so a background browser pane still plays; behind other windows (rAF only every ~200 ms) they step the
frames it missed, up to the clock.

| Call | What it does |
|------|--------------|
| `observe({radius, log})` | mode (`UIMode` name), map, player (HP, AC, level, XP, weapon, conditions, `levelUp`: a level whose skill points and perk wait for the character screen — CE hands them out when it opens), nearby objects with uids, combat (AP, whose turn, combatants in view), the last log lines, the dialogue (reply + numbered options) |
| `minimap(radius)` | ASCII map around the player: `@` you, `.` reachable, `#` blocked, `E` exit, `D` door, `i` item, `x` corpse, letters = critters/scenery (see `legend`) |
| `inventory()`, `stats()` | what the inventory and character screens show |
| `walk(x, y)` | walk as a click on that hex does (`playerUse`); result has `reached` |
| `route(x, y)` / `route(uid)` | the route there over the whole elevation, without moving: `steps`, the `doors` on it (open, locked) and the first `lockedDoor`. Plans through closed doors; the game's path finder stops after 2000 nodes and treats a closed door as a wall for the player |
| `goto(x, y)` / `goto(uid)` | walk the route in stretches the game's path finder takes, opening closed doors on the way; next to an object for a uid (an object no route reaches: the nearest reachable hex within two, reported as `near`). A locked door is used once first (scripted gates open from the right side); stops with `arrived`, `blockedBy` (a locked door, `tried: 'use'`), `stopped` (dialogue, combat, another map) or `error` (stuck) |
| `use(uid)` | click on an object: talk, open, pick up, loot a corpse — in combat: attack |
| `pickup(uid)` | pick up an item from the ground |
| `examine(uid)` | the action menu's Look: the description goes to the log (scripts may roll Perception or advance a quest there) |
| `lootAll()`, `lootDone()` | in the loot screen: take everything / close it |
| `elevator(level, mapID?)` | ride the elevator on this elevation: walks onto its spatial (through its door), presses the button of that elevation (or another map's floor); `error` lists the `floors` when there is none |
| `push(uid)` | the action menu's Push: the critter steps one hex aside (companions, most NPCs). `goto` pushes whoever blocks its way |
| `useItemOn(item, target)` | use an inventory item on an object (a key on a door): the use crosshair, then a click on the target |
| `useItem(uid)`, `drop(uid)`, `timerDone()` | use an inventory item (e.g. arm an explosive), drop it, confirm the timer dialog |
| `unwield(hand)` | put what a hand holds back into the inventory (`'left'`, `'right'`, `'both'`); `observe().player.hands` shows both hands |
| `wield(uid \| name)` | put an inventory item in the active hand (armor: wear it); a name matches the first item whose name contains it |
| `reload()` | reload the active weapon (the weapon button's reload mode, then a click — CE has no reload key); `observe().player.ammo` and `observe().party[i].ammo` show loaded / capacity / spare |
| `rest(until)` | the Pip-Boy's rest: `'healed'`, `'party'`, `'morning'`, `'noon'`, `'evening'`, `'midnight'`, `'10m'`, `'30m'` or 1–6 hours; refused where CE refuses (enemies near, combat); `interrupted` when an encounter or event stops it |
| `talkTo(uid)` | walk to a critter and talk (`goto` + `use`), stops at the dialogue |
| `leaveMap(toMap?)` | walk to the nearest exit grid (to the world map, or the one leading to map `toMap`) |
| `screenshot(name)` | write the current view to `agent/shots/<name>.jpg` |
| `worldmap()`, `worldTravel(x, y)` | world map: party position, destination, known places / travel there (a map click; waits for arrival or an encounter; `blocked` when masked terrain stops the walk). Opens the world map from a town map first |
| `activeBarter` | in barter / companion trade: `offerValue()`, `quote()`, `move(data, where, amount)`, `offer()`, `end()` |
| `clickId(id)` | click a DOM button by id (fallback for screens without a helper) |
| `choose(i)` | pick dialogue option `i` |
| `popup(label)` | answer the open popup box (`observe().popup`: text + buttons — `'YES'`, `'DONE'` …; the amount box by button id). While one is open, `walk`/`use`/`load` refuse, as the game blocks the map |
| `useSkill(name, uid)` | Skilldex skill on an object (`'Lockpick'`, `'First Aid'` …) |
| `key(k, {ctrl, shift})` | a key press from the focused element (reaches the open screen's keys and the hotkeys): `'a'` starts combat, `'Enter'` ends it, `' '` ends the turn … |
| `endTurn()` | end the player's turn and wait for it to come back (or combat to end); refused while a screen is open (the called-shot window, a box), as for a player |
| `lastSettle()` | timing of the last action's wait: ms, polls, why it ended (`still`, `screen`, `timeout`), `caughtUp` (frames the agent stepped because the window's frame loop ran slow) |
| `save(name)` | normal save (shows in the in-game Load screen) |
| `saveAndExport(name)` | save, then write it to `agent_saves/<name>.json` |
| `listSaves()`, `exportedSaves()` | saves in IndexedDB / on disk |
| `importSave(file)` | read an exported save back into IndexedDB; returns its id |
| `load(id)` | load a save (also from the main menu; waits for a background map load first) |

## Fair play

`observe()` reports what the screen shows: objects within ~22 hexes that are not hidden, coarse health
words instead of enemy HP, hit chances as the combat cursor shows them. No GVARs, LVARs or script
internals. The minimap uses the blocking data the pathfinder uses — the walls you see on screen.

## Saves

Saves are ordinary IndexedDB records (origin `localhost:8124`), exported as JSON (a few MB each: every
visited map is in it). To continue elsewhere: start the server, `await dh2agent.importSave('<file>.json')`,
then `dh2agent.load(id)`. Saving in combat is refused, as in CE.

## Automated checks (`npm run autocheck`)

`tools/autocheck.mjs` drives the game headless (Playwright, like `npm run smoke` / `storycrawl`) through
`window.dh2check` (`src/autocheck.ts`, installed with `#agent` or `#dev`) and prints a pass/fail line per
item and a summary. It starts `agent/server.py` itself; in a worktree without the extracted data it
serves the data from the main checkout (`--data <checkout>` or `AUTOCHECK_DATA` to name another).

```
npm run autocheck                                   # saveload, gvars, barter
npm run autocheck -- --checks saveload --maps artemple,denbus1 --json out.json
npm run autocheck -- --checks gvars --gvar-saves 54_den_lara.json   # exported saves in agent_saves/
```

| Check | What it does | Fails on |
|-------|--------------|----------|
| `saveload` | every map in `maps.txt` with a `maps/<name>.json` (or `--maps`): enter it, save, load, compare the state before the save with the state right after the load (frame loop paused in between) | player tile / rotation / elevation / HP, inventory counts, objects missing or new, alive ↔ dead. GVAR, MVAR and object-position changes are warnings: CE runs `map_enter_p_proc` on a load too |
| `gvars` | the story crawler over `--gvar-maps` (default its own maps), then each `--gvar-saves` save (loaded, then crawled on its map), with a watcher on every `set_global_var` (script and entry procedure) | a `…_COUNT` / `…_COUNTER` / `…_KILLED` GVAR going below 0, and writes by the same script instance and procedure right after it (known_bugs AG8). Story states going back or skipping steps are warnings |
| `barter` | trades with the nearest NPC on `--barter-map` (default `klamall`) through the barter screen's `BarterControl`: a gift, caps for caps, a refused offer, part of an ammo stack, … | player + merchant item and money totals changing across `offer()`, an accepted offer moving anything but the two tables, a refused one moving anything, an item in both inventories, a merchant's hand changing to a traded item |
| `errors` | the error log each exported save carries (`agent_saves/`, or `--error-saves a.json,b.json`; no browser) | never: lists only |

After the checks the run lists the errors and warnings its games logged (`src/errorLog.ts`, one line
per kind with a count; `--all-errors` for all, `--json` keeps them). They are listed, not failed.

The rules that need no game data (`src/autocheck/snapshot.ts`, `src/autocheck/gvarRules.ts`) are
unit-tested in `npm test` (`test/autocheck.test.mjs`, `test/errorLog.test.mjs`). Exit code 1 when anything fails.
