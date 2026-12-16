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
box waits for input), `endgame` (the ending slides or credits play — minutes; poll `observe().endgame`, the "continue playing?" box follows as a popup), `stalled` (an NPC's combat turn stood still for 8 s with the same AP — `settled.stalled` names it, its AP, animation and art: report it, `globalState.combat.nextTurn()` moves on) or `timeout` (15 s, something still runs), with `ms`. In a hidden tab (no `requestAnimationFrame`) the actions step the engine
themselves, so a background browser pane still plays; behind other windows (rAF only every ~200 ms) they step the
frames it missed, up to the clock.

| Call                                                 | What it does                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `observe({radius, log})`                             | mode (`UIMode` name), map, player (HP, AC, level, XP, weapon, conditions, `levelUp`: a level whose skill points and perk wait for the character screen — CE hands them out when it opens), nearby objects with uids, combat (AP, whose turn, combatants in view), the last log lines, the dialogue (reply + numbered options), `endgame: true` while the ending slides or credits play                                     |
| `minimap(radius)`                                    | ASCII map around the player: `@` you, `.` reachable, `#` blocked, `E` exit, `D` door, `i` item, `x` corpse, letters = critters/scenery (see `legend`)                                                                                                                                                                                                                                                                      |
| `inventory()`, `stats()`                             | what the inventory and character screens show                                                                                                                                                                                                                                                                                                                                                                              |
| `checkup()`                                          | the per-map review: level-up pending, weapons ranked by damage (and whether the best one is held), ammo left per gun and ammo no gun takes, armor worn vs. carried, healing items, caps, weight; `sell` lists spare weapons, unusable ammo and worse armor; `advice` says what to do                                                                                                                                       |
| `barter()`, `barterState()`                          | in a trader's dialogue: the Barter button; both inventories, both tables, `price` (what the merchant's table costs) and `offered`                                                                                                                                                                                                                                                                                          |
| `barterPut(uid, n?)`, `barterOffer()`, `barterEnd()` | move an item (or `n` of a stack, caps included) onto its owner's table or back; Offer (`accepted`); Talk (back to the dialogue). Overpaying gives nothing back: even it out with the merchant's caps                                                                                                                                                                                                                       |
| `lootAround(r, {containers})`                        | walk to every visible body within `r` hexes, Take All, Done; containers only with `containers: true` (in a shop or a home that is stealing)                                                                                                                                                                                                                                                                                |
| `endCombat()`                                        | the End Combat button: a fight that goes on after the enemy died (bystanders still in the combat list)                                                                                                                                                                                                                                                                                                                     |
| `flee()`                                             | leave through the nearest world-map exit, also in combat (a random encounter's map edge), turn by turn                                                                                                                                                                                                                                                                                                                     |
| `checkpoint(label, keep=4)`                          | a rotating save `cp_<label>`, keeping the last four                                                                                                                                                                                                                                                                                                                                                                        |
| `bestShot(uid)`                                      | the shot to take: eyes only at ≥ 60 % (a missed eye shot wastes the turn), else the unaimed mode with the best chance                                                                                                                                                                                                                                                                                                      |
| `walk(x, y, {run})`                                  | walk as a click on that hex does (`playerUse`); result has `reached`. While sneaking it walks (a run ends Sneak, CE `_dude_run`), otherwise it follows always-run; `{run: true/false}` decides. `goto` walks the same way                                                                                                                                                                                                  |
| `canSee(x, y, uid?)`                                 | who would see the player standing on that hex (default: where they stand) by the scripts' own `obj_can_see_obj` test (perception, sneak, straight line): `seenBy` with uids and distance; `uid` checks one critter. Nothing moves — for planning a sneak past a guard                                                                                                                                                      |
| `route(x, y)` / `route(uid)`                         | the route there over the whole elevation, without moving: `steps`, the `doors` on it (open, locked) and the first `lockedDoor`. Plans through closed doors; the game's path finder stops after 2000 nodes and treats a closed door as a wall for the player                                                                                                                                                                |
| `goto(x, y)` / `goto(uid)`                           | walk the route in stretches the game's path finder takes, opening closed doors on the way; next to an object for a uid (an object no route reaches: the nearest reachable hex within two, reported as `near`). A locked door is used once first (scripted gates open from the right side); stops with `arrived`, `blockedBy` (a locked door, `tried: 'use'`), `stopped` (dialogue, combat, another map) or `error` (stuck) |
| `use(uid)`                                           | click on an object: talk, open, pick up, loot a corpse — in combat: attack                                                                                                                                                                                                                                                                                                                                                 |
| `pickup(uid)`                                        | pick up an item from the ground                                                                                                                                                                                                                                                                                                                                                                                            |
| `examine(uid)`                                       | the action menu's Look: the description goes to the log (scripts may roll Perception or advance a quest there)                                                                                                                                                                                                                                                                                                             |
| `lootAll()`, `lootDone()`                            | in the loot screen: take everything / close it                                                                                                                                                                                                                                                                                                                                                                             |
| `elevator(level, mapID?)`                            | ride the elevator on this elevation: walks onto its spatial (through its door), presses the button of that elevation (or another map's floor); `error` lists the `floors` when there is none                                                                                                                                                                                                                               |
| `push(uid)`                                          | the action menu's Push: the critter steps one hex aside (companions, most NPCs). `goto` pushes whoever blocks its way                                                                                                                                                                                                                                                                                                      |
| `useItemOn(item, target)`                            | use an inventory item on an object (a key on a door): the use crosshair, then a click on the target                                                                                                                                                                                                                                                                                                                        |
| `useItem(uid)`, `drop(uid)`, `timerDone()`           | use an inventory item (e.g. arm an explosive), drop it, confirm the timer dialog                                                                                                                                                                                                                                                                                                                                           |
| `unwield(hand)`                                      | put what a hand holds back into the inventory (`'left'`, `'right'`, `'both'`); `observe().player.hands` shows both hands                                                                                                                                                                                                                                                                                                   |
| `wield(uid \| name)`                                 | put an inventory item in the active hand (armor: wear it); a name matches the first item whose name contains it                                                                                                                                                                                                                                                                                                            |
| `reload()`                                           | reload the active weapon (the weapon button's reload mode, then a click — CE has no reload key); `observe().player.ammo` and `observe().party[i].ammo` show loaded / capacity / spare                                                                                                                                                                                                                                      |
| `attackModes()`                                      | every attack both hands offer, as the item button cycles them (CE `interfaceCycleItemAction`): a weapon's `single` / `called` / `burst` or `secondary` / `secondaryCalled`, an empty hand's `primary` / `primaryAim` / `secondary` / `secondaryAim` move (its name: Hammer Punch, Snap Kick …), with AP cost and `active`                                                                                                  |
| `hitChances(uid)`                                    | in combat: to-hit and crit chance of every mode against that critter, aimed modes per location with the target's own location names (CE `calledShotSelectHitLocation`); `bad` is why the attack would be refused now (`outOfRange`, `notEnoughAp`, `noAmmo` …)                                                                                                                                                             |
| `attack(uid, {hand, mode, region})`                  | swap to the hand (hand button), cycle the item button to the mode, click the critter, pick the location in the called-shot window; omitted = current hand / mode, region `torso`                                                                                                                                                                                                                                           |
| `rest(until)`                                        | the Pip-Boy's rest: `'healed'`, `'party'`, `'morning'`, `'noon'`, `'evening'`, `'midnight'`, `'10m'`, `'30m'` or 1–6 hours; refused where CE refuses (enemies near, combat); `interrupted` when an encounter or event stops it                                                                                                                                                                                             |
| `talkTo(uid)`                                        | walk to a critter and talk (`goto` + `use`), stops at the dialogue                                                                                                                                                                                                                                                                                                                                                         |
| `leaveMap(toMap?)`                                   | walk to the nearest exit grid (to the world map, or the one leading to map `toMap`)                                                                                                                                                                                                                                                                                                                                        |
| `screenshot(name)`                                   | write the current view to `agent/shots/<name>.jpg`                                                                                                                                                                                                                                                                                                                                                                         |
| `errors(all?)`                                       | the game's error log (`src/errorLog.ts`, kept in each save): the kinds new or more frequent since the last call, worst first (`all`: every kind); check it after each stretch of play. Errors thrown by code you evaluate yourself (innermost frame `<anonymous>`) are not logged                                                                                                                                          |
| `worldmap()`, `worldTravel(x, y)`                    | world map: party position, destination, known places / travel there (a map click; waits for arrival or an encounter; `blocked` when masked terrain stops the walk). Opens the world map from a town map first                                                                                                                                                                                                              |
| `activeBarter`                                       | in barter / companion trade: `offerValue()`, `quote()`, `move(data, where, amount)`, `offer()`, `end()`                                                                                                                                                                                                                                                                                                                    |
| `clickId(id)`                                        | click a DOM button by id (fallback for screens without a helper)                                                                                                                                                                                                                                                                                                                                                           |
| `choose(i)`                                          | pick dialogue option `i`                                                                                                                                                                                                                                                                                                                                                                                                   |
| `popup(label)`                                       | answer the open popup box (`observe().popup`: text + buttons — `'YES'`, `'DONE'` …; the amount box by button id). While one is open, `walk`/`use`/`load` refuse, as the game blocks the map                                                                                                                                                                                                                                |
| `useSkill(name, uid?)`                               | Skilldex skill on an object (`'Lockpick'`, `'First Aid'` …); no uid: on the player (`'Sneak'`)                                                                                                                                                                                                                                                                                                                                                              |
| `key(k, {ctrl, shift})`                              | a key press from the focused element (reaches the open screen's keys and the hotkeys): `'a'` starts combat, `'Enter'` ends it, `' '` ends the turn …                                                                                                                                                                                                                                                                       |
| `endTurn()`                                          | end the player's turn and wait for it to come back (or combat to end); refused while a screen is open (the called-shot window, a box), as for a player                                                                                                                                                                                                                                                                     |
| `lastSettle()`                                       | timing of the last action's wait: ms, polls, why it ended (`still`, `screen`, `endgame`, `stalled`, `timeout`), `caughtUp` (frames the agent stepped because the window's frame loop ran slow)                                                                                                                                                                                                                             |
| `save(name)`                                         | normal save (shows in the in-game Load screen)                                                                                                                                                                                                                                                                                                                                                                             |
| `saveAndExport(name)`                                | save, then write it to `agent_saves/<name>.json`                                                                                                                                                                                                                                                                                                                                                                           |
| `listSaves()`, `exportedSaves()`                     | saves in IndexedDB / on disk                                                                                                                                                                                                                                                                                                                                                                                               |
| `importSave(file)`                                   | read an exported save back into IndexedDB; returns its id                                                                                                                                                                                                                                                                                                                                                                  |
| `load(id)`                                           | load a save (also from the main menu; waits for a background map load first)                                                                                                                                                                                                                                                                                                                                               |

## Per-map routine

Run `checkup()` on every new map (and after each fight that gave loot) and work through its `advice`
before moving on:

1. **Level-up** — open the character screen, spend the skill points on the combat skill of the weapon
   you use, pick the perk.
2. **Gear** — wield the best usable weapon, wear the best armor. For the level: leather armor (or a
   leather jacket) from the start, metal or combat armor by mid-game; a pistol at first, then a rifle or
   SMG once Small Guns is high.
3. **Ammo** — keep at least three reloads for the main gun; buy its caliber at every trader.
4. **Sell** — the `sell` list at the next trader (`talkTo`, `barter()`, `barterPut`, `barterOffer`), for
   armor, ammo and stimpaks.
5. **Healing** — out of combat always `rest('healed')`; stimpaks only when a fight is going wrong
   (HP below about a third). Keep three or more.
6. **Loot** — `lootAround()` after every fight, before leaving the map.
7. **Fights** — `bestShot(uid)` for every attack; a group you cannot beat (many enemies, low HP, no
   stimpaks): `flee()`. When the enemies are dead and combat goes on: `endCombat()`.
8. **Saves** — `checkpoint(label)` before world-map travel, a map change and a risky dialogue.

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

| Check      | What it does                                                                                                                                                                                        | Fails on                                                                                                                                                                                                                         |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `saveload` | every map in `maps.txt` with a `maps/<name>.json` (or `--maps`): enter it, save, load, compare the state before the save with the state right after the load (frame loop paused in between)         | player tile / rotation / elevation / HP, inventory counts, objects missing or new, alive ↔ dead. GVAR, MVAR and object-position changes are warnings: CE runs `map_enter_p_proc` on a load too                                   |
| `gvars`    | the story crawler over `--gvar-maps` (default its own maps), then each `--gvar-saves` save (loaded, then crawled on its map), with a watcher on every `set_global_var` (script and entry procedure) | a `…_COUNT` / `…_COUNTER` / `…_KILLED` GVAR going below 0, and writes by the same script instance and procedure right after it (known_bugs AG8). Story states going back or skipping steps are warnings                          |
| `barter`   | trades with the nearest NPC on `--barter-map` (default `klamall`) through the barter screen's `BarterControl`: a gift, caps for caps, a refused offer, part of an ammo stack, …                     | player + merchant item and money totals changing across `offer()`, an accepted offer moving anything but the two tables, a refused one moving anything, an item in both inventories, a merchant's hand changing to a traded item |
| `errors`   | the error log each exported save carries (`agent_saves/`, or `--error-saves a.json,b.json`; no browser)                                                                                             | never: lists only                                                                                                                                                                                                                |

After the checks the run lists the errors and warnings its games logged (`src/errorLog.ts`, one line
per kind with a count; `--all-errors` for all, `--json` keeps them). They are listed, not failed.

The rules that need no game data (`src/autocheck/snapshot.ts`, `src/autocheck/gvarRules.ts`) are
unit-tested in `npm test` (`test/autocheck.test.mjs`, `test/errorLog.test.mjs`). Exit code 1 when anything fails.

## Quest checker (`npm run questcheck`)

Plays every way the decompiled scripts offer through each quest in `quests.txt`, teleporting from
step to step: it sets the stats, skills, items and variables the way needs, forces the skill and
stat rolls on the way, picks the dialogue options by message number and checks that the quest GVAR
ends where the script sets it. Ways with a roll are played again (`--samples`, default 30) with the
dice free, and the share that gets through must fit CE's chance. Details: `wiki/autocrawler.md` §11.

```
npm run questcheck                                      # Arroyo and Klamath
npm run questcheck -- --locations all                  # every town (~25 min)
npm run questcheck -- --locations Modoc --verbose      # every way, also blocked / skipped, with reasons
npm run questcheck -- --quests 183,191 --samples 0 --json out.json
```

`window.dh2check.quest*` (`src/questcheck.ts`): `questFind(script)`, `questSetup({uid, gvars, lvars,
mvars, stats, skills, items, caps, rolls})`, `questTrigger(uid, entry, skill?, itemPid?)`,
`questChoose(list, msg)`, `questRolls()`, `questKeep(uid)` / `questRestore()`, `questEnd()`.

## Skill checker (`npm run skillcheck`)

Four checks (`--checks values,drugs,engine,ways`): every skill against CE's `skillGetValue` for random
stats, tags, traits, perks, difficulty and blindness; every drug taken and the clock moved past its
delayed effects (the SPECIAL stats must move as the proto says, the skills follow); the engine's own
skill uses (First Aid, Doctor: heal ranges, crippled limbs, three uses a day, time taken); and every
way a script reacts to a skill or an item used on its object (`use_skill_on_p_proc` /
`use_obj_on_p_proc`: lock, unlock, disarm, repair … with the Skilldex, lockpicks, expanded set,
electronic, Mk II, crowbar and other items), played with the rolls forced as the way needs, then
flipped, then sampled with free dice; a lock way also uses the object after. Details:
`wiki/autocrawler.md` §12.

```
npm run skillcheck                                     # all four (25–45 min)
npm run skillcheck -- --checks ways --scripts cidocwch,bssdor1 --verbose
npm run skillcheck -- --checks ways --skills Lockpick,Traps
npm run skillcheck -- --checks values,drugs,engine     # under a minute
```

`window.dh2check.skill*` (`src/skillcheck.ts`): `skillLockState(uid)`, `skillLockPrepare(uid, locked)`,
`skillOpenTry(uid)`, `skillLogSince(seq)`, `skillValues(cases)`, `skillDrug(pid)`, `skillUseOn(uid, skill)`,
`skillVars(uid, gvars, mvars)`, `skillMessage(list, n)`, `skillHeal(try)`, `skillWritesStart()` /
`skillWritesTake(uid)`.
