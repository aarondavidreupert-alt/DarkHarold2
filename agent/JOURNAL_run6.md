# Sechster Lauf — der Schleicher (ab 2026-12-14)

Charakter: **Shade**, männlich, 25. Kampfschwierigkeit: Normal (Voreinstellung).
SPECIAL: ST 5 · PE 8 · EN 6 · CH 5 · IN 8 · AG 10 · LK 6 — Traits: Gifted, Small Frame.
Tag-Skills: Sneak (45), Lockpick (38), Steal (40). Small Guns 35, Unarmed 50. HP 32, AP 10, Tragkraft 100.
Absicht: Kämpfe vermeiden, wo das Spiel einen Schleichweg bietet; Schlösser knacken, Questgegenstände und
Schlüssel stehlen. Perks später: Thief, Silent Running, Ghost, Harmless.

Dev-Server: Port 8129 (Startkonfiguration `dh2-agent-6`), eigene IndexedDB. Exportierte Stände heißen
`r6_<nr>_<ort>` (in `<Hauptcheckout>/agent_saves/`). Helfer: `agent_saves/r6_helpers.js` im Worktree (Kopie der
Lauf-5-Helfer plus Schleich-Helfer `SN`/`SF`/`REROLL`/`DUEL`, gitignored). Fehlernummern: **CA340–CA359,
AG190–AG209**.

Erstellung: Editor per JS (Hauptmenü-Knöpfe per `onclick`, Plus/Minus per `onmousedown`, Name über das Popup).

## Schleichen in CE — was geprüft wird

- `combat_ai.cc isWithinPerception`: vorne (`_can_see`, Blickrichtung ±1) PE × 5 Felder, sonst „Hören“ PE (im Kampf
  PE × 2). Schleichen mit gelungenem Wurf (`dudeIsSneaking`) ÷ 4 (bei Sneak > 120 noch −1), mit misslungenem Wurf
  × 2/3. Kein Licht, keine Sichtlinie (die prüft erst `obj_can_see_obj`). DH2 `src/perception.ts` entspricht dem.
- `critter.cc sneakEventProcess`: Sneak-Wurf beim Einschalten und dann alle 600 Ticks (60 s Spielzeit); misslungen bei
  hohem Skill früher neu. Aus- und wieder Einschalten würfelt sofort neu (`dudeEnableState`) — der Lauf nutzt das
  (`REROLL` im Helfer), wie ein CE-Spieler es könnte.
- Kartenwechsel beendet das Schleichen (`queue.cc _queue_leaving_map` → `_critter_sneak_clear`), Rennen auch
  (`animation.cc _dude_run`, außer mit Silent Running). DH2 ebenso.
- Kampf schiebt die Uhr pro Runde um 5 s vor (`combat.cc _combat_sequence` → `gameTimeAddSeconds(5)`): ein Zünder
  läuft also auch im Kampf ab. DH2 ebenso.

## Verlauf

### 1. Tempel der Prüfungen (Level 1)

- Ebene 0: zwei umherstreifende Ameisen liefen trotz Schleichen heran (Wurf misslungen, Sicht 10 × 2/3 = 6 Felder) →
  Kampf erzwungen. Tür (108,55) beim ersten Lockpick-Versuch offen (+25 XP).
- Ebene 1: Plastiksprengstoff im Topf neben drei Ameisen; beim Plündern griff eine an. Ladung an der versiegelten Tür
  (`AIBkDor`, 122,71): Weglaufen per Rennen beendete das Schleichen, zwei Ameisen sahen mich. Der Zünder ging mitten
  im Kampf hoch („inept handling“, halbe Zeit) — CE-treu (s. o.).
- Heilpulver aus der Truhe (80,100) zwischen zwei Skorpionen: mit gelungenem Schleichwurf (`REROLL`) bis auf 4 Felder
  heran, unentdeckt (Skorpion PE 2: vorne 10 ÷ 4 = 2 Felder).
- Ebene 2: zwischen zwei Ameisen auf 5 Feldern durchgeschlichen; beim zweiten Mal lief eine Ameise direkt heran.
- **Cameron — Kampf erzwungen.** Rede-Weg nur mit getaggtem Speech (`actemvil Node003` →
  `METARULE_SKILL_CHECK_TAG 14`). Die Nordtür (`AITemDor`) hat Lockpick −90 und `map_update_p_proc` verriegelt sie
  neu, solange `MVAR_Passed_Fighting` ≠ 2. Zweimal verloren (11 bzw. 19 HP, mit Punch 3 AP). Mit **Strong Kick**
  (CE `combat.cc`: Unarmed 40, AG 6, +5 Schaden, 4 AP) in drei Runden gewonnen, +300 XP.
