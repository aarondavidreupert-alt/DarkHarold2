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

### 2. Arroyo, Klamath, Den (Level 1)

- Taschendiebstahl: erster Versuch von vorn erwischt (das Ziel hatte sich umgedreht). CE `skill.cc
  skillsPerformStealing`: −25 % von vorn (`_is_hit_from_front`, Drehungsunterschied nicht 0/1/5), −4 × Größe,
  +20 bei Bewusstlosen; Steal nutzt den rohen Skill (der Sneak-Bonus +30 gilt nur in `skillRoll`). Der Dieb dreht
  sich nicht zum Ziel (`actions.cc actionUseSkill`). Danach Helfer `PICK`: hinter das Ziel schleichen, einen Schritt
  in seiner Blickrichtung — Junkie im Den bestohlen (+9 $, +10 XP, Steal-XP steigt je Erfolg um 10). DH2 = CE.
- Obst bei einem Arroyo-Dorfbewohner hineingelegt: erwischt, keine Reaktion (sein Skript hat kein `pickup_p_proc`-
  Verhalten). Randnotiz: DH2 `uiSteal.ts` ruft `pickup_p_proc` vor dem Schließen des Fensters, CE danach — kein
  sichtbarer Unterschied, kein Eintrag.
- Den, Vics Haus: Inhalt geplündert (Flaschen, Radio, Karten). **Nicht schleichbar** (CE-Skriptdesign): Vics Zellentür
  (`divicdor`, Wache 3 Felder daneben hört PE 6), Beckys Tür (`direbdor`: das einzige erreichbare Feld (62,85) liegt neben
  der Türwache) und die Kirchentür (`dichcdor`: `obj_can_see_obj(Wache, Tür)` — die Wache sieht die *Tür*, Schleichen
  zählt da nicht; der Versuch setzt die Gang feindlich, neu geladen).
- Weltkarte: Räuber-Begegnung durch Schleichen zum Kartenrand verlassen; eine Wegelagerer-Höhle begann mit Kampf beim
  Betreten (neu geladen). Outdoorsman-Frage „Do you wish to encounter it?“ → NEIN (Helfer `STRAV`).

### 3. Modoc, Geisterfarm (Level 1 → 3)

- Jos Auftrag (Geisterfarm). Der Höhleneingang ist kein Objekt, sondern ein Spatial-Skript unter dem Teppich im
  Farmhaus (`mtrug`, Tile 16257, `load_map(25)`); die Falltüren (`mitrpdor`) werden erst nach dem ersten Höhlenbesuch
  sichtbar (GVAR 402 | 32). Sturz in die Höhle 3 Schaden.
- Slags: friedlich zu Vegeir gebracht, Brief für Jo. Pfähle untersucht (PE-Wurf: Attrappen, GVAR 120). Vegeir: Karl
  wurde nur verjagt → Karl betrunken im Den (denbus2), erzählt seine Geschichte. Jo: Karl + Attrappen → Frieden,
  **+3500 XP ohne Kampf**, Stufe 3. Jo kennt das GECK nicht, verweist auf Gecko.
- Unterwegs die Horrigan-Szene (gammovie, nach Tag 35) — läuft über `ecbdygrd`-Zeitereignisse, endet von selbst.
- Gefundener DH2-Fehler **CA340** (behoben, 7dba4cf4): Während das Begegnungssymbol blinkt (1,4 s) bzw. die
  Begegnungskarte vorgeladen wird, nahm die Weltkarte noch Klicks an; ein Klick auf das Gebiet lud dessen Karte und
  die Begegnung wurde darin aufgebaut (6 Gottesanbeterinnen auf der Geisterfarm). CE `wmWorldMapFunc` liest bis zum
  `mapLoadById` keine Eingabe. Im Spiel geprüft: erzwungene Begegnung + Klick während des Blinkens → Begegnungskarte.
- Agent-Notiz: Mein `ENTER`-Helfer griff versteckte Eingangs-Hotspots des zuletzt gezeigten Stadtplans (DOM bleibt
  verborgen stehen) — Helfer filtert jetzt sichtbare Hotspots. Stufenaufstieg: Enter im Perk-Dialog wählt den ersten
  Eintrag (Awareness) — so gewollt, kein Fehler.
- Skills Stufe 3: Sneak 69, Lockpick 58, Steal 60.

### 4. Vault 15, Vault 13 (Level 3 → 5)

- **Chrissy befreit, ohne Kampf.** Phil (PE 7, „Vault 15 Shack Key“) erzwingt das Gespräch, sobald er mich sieht
  (`bcphil` `canSeeDude`); von vorn sah er mich auf 7 Felder (Sichtkegel PE×5 = 35, schleichend ÷4 ≈ 8) — CE-korrekt.
  Bestehlen geht nicht: daneben hört er immer (PE 7 ÷ 4 ≥ 1), das Gespräch startet. Die Überredung ist ein
  Speech-Wurf (15 %), sonst feindlich. **Der Weg:** Die Türen (`bssdor1`) setzen bei jeder Benutzung
  `MVAR_Khans_Check`; Phil würfelt nach 4 Prüfungen `do_check(PE, −(Schleichen×Sneak)+50)` = −19 → schleichend
  scheitert er immer. Nördlich über (90,84)…(74,86) zur Hütte, Hüttentür und Zellentür geknackt (je +25 XP),
  Chrissy folgt; nördlich zurück zum Ausgang. Rebecca +2500 XP, Zeke gibt die Schlüsselkarte.
- Aufzugstür (`BSelev`) mit der Karte: +2500 XP, Stufe 4. Unten der Wächter: „The name's… Pat“ ist ein Speech-Wurf
  ohne Bonus; RNG neu pro Laden (Aktionsrekorder, Seed = Uhrzeit) → nach 11 Ladevorgängen gelungen. Ebene 2:
  Computer (`BSComp1`) beim zweiten Versuch → Vault 13 auf der Karte. Die Wachen sind durch den Bluff friedlich.
- **Gestorben, Spielerfehler (kein DH2-Fehler):** Der Rückweg mit dem Aufzug nach v15sent beendet das Schleichen —
  CE `mapLoad` → `_map_save_in_game(true)` → `_queue_leaving_map` → `_critter_sneak_clear`, DH2 gleich
  (`queueLeavingMap`, im Spiel für Ausgangsgitter *und* Aufzug zwischen Karten geprüft). Phil (seit Chrissys Flucht
  feindlich, GVAR 293 | 4096) sah mich ungeschleicht im Kegel → Kampf, Flucht, tot. Lösung: nach jedem Kartenwechsel
  sofort Sneak (und neu würfeln, bis `sneakWorking`); so unbemerkt hinaus. Ein Schleichwurf scheitert bei Sneak 85 zu
  15 % und gilt dann 400 Ticks (`sneakEventProcess`) — DH2 = CE.
- **Vault 13:** Gruthar spricht beim *ersten* Treffen jeden an, der ihm auf < 9 Felder in Sicht kommt — Schleichen
  zählt da nicht (`ocgrutha critter_p_proc`, `LVAR_Talked_Gruthar == 0`). „I'll respect your wish for privacy“ →
  er bringt mich hinaus (v13ent). Danach greift `checkFunction`: schleichend erst nach `checkThresh` Prüfungen ein
  Sneak-Wurf (−30). Wieder hinein, sofort schleichen → unbemerkt zum Aufzug (104,68), Ebene 2.
- Lager Ebene 2: sieben Schließfächer geknackt (je +25 XP), **GECK**, **NavCom-Teile**, Kampfrüstung (angelegt),
  Kampfschrotflinte, Wasserchip, Stimpaks, Doktortasche, Granaten, Plastiksprengstoff. Stufe 5, kein Kampf.
- DH2-Fehler **CA341** (behoben, f6c1b045): Steal auf einen Behälter meldete „There is nothing to steal.“ — CE kennt
  den Text nicht: `inventoryOpenStealing` → `inventoryOpenLooting` öffnet bei einem geschlossenen Behälter stumm
  nichts, bei jedem anderen Gegenstand das normale Plündern-Fenster; Szenerie lehnt `_action_use_skill_on` stumm ab.
  Im Spiel geprüft (verschlossenes Schließfach: keine Meldung).
- Skills Stufe 5: Sneak 85, Lockpick 66, Steal 68.

### 5. Arroyo zerstört, Reise nach San Francisco (Level 5)

- Vault 13 → New Reno → Redding → Den → Arroyo in Etappen, in jeder Stadt gespeichert. Arroyo zerstört (ardead):
  Hakunins Traumgespräch, Navarro und San Francisco auf der Karte.
- Redding → SF war die zäheste Strecke des Laufs: zwischen (590,840) und (600,1070) begannen fast alle Begegnungen
  im Kampf (Feuergeckos, Zentauren + Floater, Aliens, Todeskrallen) — alle neu geladen, nichts ausgefochten.
  Geprüft, kein DH2-Fehler: CE `wmSetupRandomEncounter` startet beim Laden nur dann einen Kampf, wenn genau zwei
  Gruppen sich bekämpfen; den Hinterhalt auf den Spieler lösen die Skripte der Kreaturen aus, die ihn sehen. Da
  jeder Kartenwechsel das Schleichen beendet (CE `_queue_leaving_map`), sehen sie ihn auf der Begegnungskarte sofort.
- Agent-Helfer (keine Spielfehler): `STRAV` speicherte nach dem Wegschleichen nie (der Modus war da schon
  „Weltkarte“) — jetzt wird in der Begegnungskarte vor dem Wegschleichen gespeichert; Schleichen ist dort die erste
  Aktion. Ein Wegpunkt weiter westlich (450,960) umgeht den Engpass bei (591,931) zum Teil.

### 6. San Francisco, Navarro (Level 5 → 6)

- SF (sfchina): Matt (BoS) über die Fragenkette → Auftrag Vertibird-Pläne (GVAR 565 = 3, Navarro bekannt).
  Agent-Notiz: Von sfchina führt `leaveMap` nach sfchina2; zur Weltkarte nur der Ausgang -2 von sfchina.
- Reise SF → Navarro: Enclave-Patrouille bei (212,907), Geckos, Aliens — neu geladen; über die Küste (coast8,
  Hubologen, weggeschlichen) angekommen.
- Navarro: Chris' Rekrutenlüge ist ein Speech-Wurf −10, einmal pro Spielstand (`LVAR_Attempted_Lie`) → beim 11. Laden
  gelungen, +1500 XP, Passwort. Torwache: „new recruit“ + Passwort → eingelassen, ohne Kampf.
- **DH2-Fehler CA342** (behoben, 2542e703): Die Minen im Wald (`cimine`) rufen `game_ui_disable()` und `explosion()`,
  aber nie `game_ui_enable()`. In DH2 blieb die Eingabe danach für immer gesperrt (HP 12, festgefroren). CE
  `actionExplode` sperrt selbst und gibt am Ende von `_report_explosion` wieder frei (`gameUiDisable`/`gameUiEnable`
  sind ein einfacher Schalter). `Obj.explode` macht das jetzt auch. Im Spiel geprüft: Explosion → gesperrt → frei.
  Danach über Wegpunkte durch eine minenfreie Schneise (x≈103) gegangen; die Spielroute wurde vor jedem Stück gegen
  die 20 Minenfelder geprüft.
- **Basisalarm (GVAR 511) — kein DH2-Fehler.** Beim ersten Versuch stand der Kommandant mit „This base is on alert“
  da. Nachverfolgt mit einem Hook auf `set_global_var(511)`: Der Alarm kommt vom Skript der Kommandantentür
  (`csopen` `use_p_proc` → `signal_critter`: Alarm, solange `MVAR_Pass` = 0). Die Wegsuche öffnete die Tür beim
  Vorbeischleichen. CE-gleich; Chris' Funkgerät (`TriggerRadio`) ruft im Skript niemand auf.
- Quartiermeister sagt immer „I'm busy“: `ccqmstr` Node007 setzt `LVAR_Suited_Up = 1` und prüft danach auf 0 —
  Fehler im Originalskript, VM und Lua gleich. Die Fortgeschrittene Powerrüstung (90 lb) liegt im Waffenkammer-Spind
  (117,56); alles abgelegt, Rüstung angezogen (ST 5 → 9), alles wieder aufgehoben.
- Computer (ccNComp): Hacken ist Science −50 (Science 22 → unmöglich, Fehlschlag = Alarm). Passwort „Snookie“ vom
  Koch (Klatsch über die Grunts) → `NAVARRO_FOB = 1`.
- Türwache (ccDrGrd): die Speech-Option (−20) ist mit Speech 15 unmöglich. Stattdessen der Putzkolonnen-Weg:
  „Hi, I'm new here“ → „Nobody sees him?“ (`Secure_Clean`), außer Sicht gehen (`Left_Perception_Range`, nur in
  `critter_p_proc`, also nicht während der Rast), 2 h rasten, „I'm here to clean“ → `MVAR_Pass = 1`, „Go on in“.
- Schließfach des Kommandanten (cicmdwch): Lockpick −75 im Skript (Lockpick 78 → 3 %), jede Benutzung würfelt
  zusätzlich Sneak −20 gegen den Blick des Kommandanten (erster Fang Warnung, zweiter Alarm + Angriff).
  Ladeschleife direkt am Schließfach.
- Schließfach nach 161 Versuchen offen (2,2 % je Versuch: Lockpick −75 und nicht beim Sneak −20 erwischt; die Würfe
  per Hook geprüft, gleichverteilt). Beim Öffnen nicht erwischt → **Tanker-FOB**. Hinaus durch die Minenschneise.
- Rückreise nach SF: Enclave-Patrouillen (mountn1/2 um 200–290 / 880–980) beginnen fast immer im Kampf; einmal beim
  Wegschleichen gestorben. Über die Küste (230,980 → 300,1050 → 380,1150) angekommen.

### 7. Tanker (Level 6 → 7)

- Aufbau (aus den Objekt-Zielen gelesen): Ebene 0 Deck, Ebene 1 Laderaum mit 16 Aliens, Ebene 2 Brücke. Die Treppe
  auf Deck (58,106) führt direkt auf die Brücke, nicht durch den Laderaum. NavCom-Rechner (Ebene 0, 116,69) nur über
  die Leiter (124,83) — deren Südseite liegt hinter der FOB-Tür.
- Status am Brückenrechner (363 Bit 1). Ron Meyers redet erst ab Reaktionsstufe 2 (CH 5 reicht nicht).
- **Laderaum, kein DH2-Fehler:** `fcmonst` greift jeden an, den es sieht — auch Suze (`i_suze_obj`, gesetzt in Suzes
  `map_enter_p_proc`, das auch beim Laden läuft). Sieht ein Alien Suze, beginnt der Kampf für die ganze Ebene (CE
  `attack_complex` → `_combat`). CE `_combat_should_end` endet nur, wenn alle Kämpfer im Team des Spielers sind;
  der Spieler beendet mit Enter (`combatAttemptEnd`). Die Aliens haben Suze getötet — ich nicht; der Badger-Weg zum
  Treibstoff ist damit zu.
- **Vergiftete Spielstände (CE-gleich):** `see_time` in `fcmonst` ist eine Skriptvariable, nach dem Laden 0 → jedes
  Alien schaut sofort. Steht beim Speichern eines in Sichtweite, beginnt jedes Laden im Kampf. Agent-Helfer
  `SAFESAVE` (speichern, zurückladen, prüfen) und `HOPS3` (Etappen à 3 Felder, Rückfall auf den letzten sauberen Stand).
- FOB am Terminal (Bit 2, +2000 XP, die Tür öffnet), Leiter → NavCom eingebaut (Bit 4, +2000 XP, Stufe 7).
  Perk Silent Running, 32 Punkte in Science (22 → 54) für das Turm-Terminal der Bohrinsel (qiturtrm: Science ≥ 100
  oder Glück ≥ 8 oder der Präsidentenschlüssel).
- Treibstoff: Shi-Chemierechner (fschesta): Hacken = erst Science −110, sonst Science +100 (sicher) → „Direct fuel to
  Poseidon tanker“ (Bit 8).

### 8. Treibstoff, Abfahrt, Bohrinsel (Level 7 → 9)

- Zurück durch den Laderaum (HOPS3; ein Tough Alien saß auf der direkten Linie, der Umweg über die Leiter (83,105)
  zum Deck ging). Shi-Chemierechner in sfchina2 (133,91): „Activate station“ → das Hacken gelang im ersten Wurf →
  „Fuel and derivatives“ → „Direct fuel to Poseidon tanker“ → Tanker 363 = 15, FALLOUT_2 = 7. Kein Wachmann hat
  reagiert (fcshigrd greift nur an, wenn schon feindlich oder SF-Flag 1).
- Brückenrechner „Go.“ → encdock. Level 9: Ghost, Science 86.
- **Bohrinsel ohne Kampf durch Verkleidung:** die Advanced Power Armor aus Navarro ist auf der Bohrinsel die Tarnung —
  qcgengrd und qcsecbot greifen nur an, wenn der Spieler *keine* Powerrüstung trägt (oder Gefolge hat). encfite →
  encdet → enctrp (Elektroboden: 14 Schaden auf dem Weg, G.E.C.K. an die Tür 228959, +2500 XP) → encpres.
- **Turm-Terminal (qiturtrm) braucht den Präsidentenschlüssel immer:** Science ≥ 100 (oder Glück ≥ 8) öffnet nur die
  Benutzerliste; „Counter Insurgency“ (Node021a) fragt `obj_is_carrying_obj_pid(dude_obj, 495)`.
- **Richardson trägt den Schlüssel in der Hand** — CE nimmt Hand- und Rüstungsgegenstände für das ganze Stehlen aus der
  Liste (CA249). Diebes-Weg: Plastiksprengstoff schärfen (60 s; Traps 18 %, der Wurf misslang → halbe Zeit), im
  Stehlfenster **unterpflanzen** (Steal, beim ersten Versuch erwischt → Kampf, nachgeladen; beim zweiten gelungen),
  zur Tür gehen. CE queue.cc `_queue_do_explosion_`: die Ladung geht am Feld des Besitzers hoch (`objectGetOwner`).
  Richardson (55 HP) starb, kein Kampf, der Schlüssel fiel zu Boden. +110 XP.
- **CA343 (behoben):** beim ersten Versuch ging die Ladung „vorzeitig“ los, ohne Schaden, und blieb geschärft in
  Richardsons Inventar. Das Tauschen zwischen zwei Inventaren (`uiSwapItem` → `_uiAddItem`) legte eine **Kopie** ab
  (neue uid), das Zeitereignis hing am alten Objekt. CE `itemAdd` legt das Objekt selbst ab.
- Murray (qcmurray): mit Powerrüstung Node004 → 005 → 006 → 008 → zwei Speech-Würfe ohne Abzug (Speech 15 → je ~15 %).
  Reaktor sprengen (qireactr: Schadensart 6) geht nicht mehr, der Sprengstoff ist verbraucht.
- Murray: meine erste Schleife lud 40-mal nichts, weil der missglückte Dialog offen blieb und `load` im Dialog
  verweigert wird (Agent-Helferfehler, kein AG: die API meldet es). Mit Dialog-Ende vorher: Versuch 10 gelang
  (zwei Speech-Würfe zu 15 %), Reaktor aus, +12500 XP → Stufe 11, Science 100, Rest in Lockpick (108).
- Countdown: 10 Spielminuten ab Murray (encfite `map_update_p_proc`, danach `METARULE_SIGNAL_END_GAME`).

### 9. Frank und Abspann (Level 11)

- encrctr → encpres → encgd (die Treppe ist jetzt offen) → encfite. Frank (110,90), Granites Trupp (Team 192)
  sichtbar. Mit HOPS4 (sauberer Stand = kein Kampf und kein Dialog nach dem Laden; Franks erstes Sehen öffnet seinen
  Dialog, qcfrank `critter_p_proc`) ungesehen zum Turm-Terminal (119,105).
- Terminal: Log On → List users (Science 100) → Presidential Passkey → Counter Insurgency → Activate (Schlüssel im
  Inventar) → TURRET_HELP_PLAYER 578 = 1. Die Türme greifen Frank sofort an (qcturret `countdown == 10`).
- **Kampf erzwungen:** Franks Tod ist die einzige Bedingung für den Ausgang (encfite `map_update_p_proc`:
  `set_exit_grids` und die Tür 16719 erst bei FRANK_DEAD ≠ 0). Granite schließt sich nur bei Speech −75 an
  (unmöglich mit 15). Ich habe in jedem Zug nur die Runde beendet.
  - Versuch 1: Granites Trupp zerstörte die sieben Türme in 6 Runden, Frank 712/999 HP → neu geladen.
  - Versuch 2 (2. Lauf der Schleife ab r6_98_terminal): drei kritische Feuerstöße, **Frank nach 3 Runden tot**
    (FRANK_DEAD = 1). Wie in Lauf 4 bleibt ein Torso (qcfrank `destroy_p_proc`, 1 HP) für die Sterbeszene — kein Bug.
  - Kampf ging weiter (Trupp gegen die übrigen Türme); die Tür (119,83) war schon entriegelt, im Zug geöffnet,
    zum Ausgang → sfdock: `map_exit_p_proc` FRANK_DEAD 1 → 2, ARROYO_RETURN_GECK = 1, Film 11,
    `endgame_slideshow`, sfdock setzt FRANK_DEAD = 3. „Sieg im Kampf“ +10000 XP, Stufe 12.
- **End-Dias liefen (≈ 2 Minuten), danach der Abspann** (CE endgame.cc `endgamePlayMovie`: akiss, Credits). **Lauf 6 ist am Ziel.**

## Stealth-Bilanz

**Ohne Kampf gelöst (Schleichen, Stehlen, Schlösser, Verkleidung, Reden):**
- Arroyo-Tempel, Klamath, Den, Modoc, Vault City, Gecko (siehe Abschnitte 1–4).
- Vault 15/13: Vault-13-Ort per Computer, Navcom-Teile; G.E.C.K. aus Vault 13.
- Navarro: Ursache des Alarms gefunden (Kommandantenbüro, `csOpen`), Passwort vom Koch, Reinigungstrupp-Ausweis,
  APA selbst aus dem Spind, Schloss −75 (FOB) — ohne einen Schuss.
- Tanker: Status, FOB, NavCom durch den Laderaum mit 16 Aliens — keiner hat mich gesehen (vergiftete Stände
  verworfen). Treibstoff per Hack am Shi-Rechner.
- Bohrinsel: APA als Verkleidung (Wachen, Roboter), Elektroboden, G.E.C.K.-Tür, **Richardson mit untergeschobenem
  Sprengstoff** (ohne Kampf, Schlüssel), Murray überredet (Reaktor aus), Turm-Terminal ungesehen.

**Kampf erzwungen (immer mit Grund):**
- Zufallsbegegnungen, aus denen kein Weg führte (alle neu geladen, wo möglich ausgewichen; Liste in localStorage
  `r6combats`).
- Enclave-Patrouillen bei Navarro (beginnen im Kampf; einmal gestorben).
- Tanker: die Aliens griffen Suze an (CE `attack_complex` → globaler Kampf); Suze starb.
- Plant-Versuch an Richardson erwischt (1×, neu geladen).
- **Frank Horrigan**: der Ausgang öffnet sich nur nach seinem Tod; die Türme kämpften, ich nicht.

**Stealth-Mechanik gegen CE:**
- Sneak-Wahrnehmung (÷4 bei gelungenem Schleichen, Blickrichtung × 5), `_sneak_working` gespeichert,
  Stehlen/Unterpflanzen (Roll, Erwischen → `pickup_p_proc`), Handgegenstände nicht stehlbar (CA249),
  Schlösser, Licht — CE-gleich, soweit getestet.
- **CA343 (behoben):** ein im Stehlfenster verschobener Gegenstand wurde kopiert — eine untergeschobene,
  geschärfte Ladung ging nie beim Besitzer hoch. Jetzt wie CE `itemAdd`.
- CA340–CA342 (frühere Abschnitte) betrafen Navarro-Minen und Spielzustand, nicht die Schleich-Regeln selbst.
- Skriptverhalten, das wie ein Fehler aussah, aber CE ist: Navarro-Quartiermeister (Originalskript-Fehler),
  vergiftete Speicherstände (`see_time` nicht gespeichert), Franks Torso, verriegelte Tür bis `map_update`.
