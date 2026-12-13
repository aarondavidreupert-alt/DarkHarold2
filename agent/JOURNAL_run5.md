# Fünfter Lauf — der böse Charakter (ab 2026-12-13)

Charakter: **Varek**, männlich, 25. Kampfschwierigkeit: Normal (Voreinstellung).
SPECIAL: ST 6 · PE 8 · EN 6 · CH 4 · IN 8 · AG 10 · LK 5 — Traits: Gifted, Bloody Mess.
Tag-Skills: Small Guns (55), Energy Weapons (30), Speech (30). HP 33, AP 10.
Absicht: Kampffigur mit Blick auf den Endkampf — Kleinwaffen bis zum Mittelteil, danach Energiewaffen
(Plasma / Pulsgewehr gegen Franks DT 20 / DR 70, Lauf 4 scheiterte daran). Reden für Made Man und die
bösen Dialogwege. Ziel: Karma deutlich negativ, Sklavenhändler, Mafia, böse Questvarianten, schlechte Endungen.

Dev-Server: Port 8127 (Startkonfiguration `dh2-agent-5`), eigene IndexedDB. Exportierte Stände heißen
`r5_<nr>_<ort>` (in `<Hauptcheckout>/agent_saves/`). Helfer: `agent_saves/r5_helpers.js` im Worktree
(Kopie der Lauf-4-Helfer, gitignored). Neue Fehlernummern ab **CA300 / AG170**.

Erstellung: Editor per JS-Ereignissen auf seinen Knöpfen (Plus/Minus brauchen `mousedown`).

## Verlauf

### 1. Tempel, Arroyo (Level 1–2)
- Ameisen / Skorpione mit Fäusten und Speer, Heilpulver, Gegengift. Versiegelte Tür mit dem Plastiksprengstoff
  gesprengt. Erster Versuch: vom eigenen Sprengsatz getötet — der Helfer hatte nach `drop()` nicht bewegt
  (Helferfehler, kein Spielfehler; der Timer-Code entspricht CE `_obj_use_explosive` / `_queue_do_explosion_`,
  ein misslungener Fallen-Wurf halbiert die Zeit).
- Cameron im Gespräch überredet. Ältester: Flasche, $152.
- **Ausgelassen:** Arroyos Nebenquests (Hund, Brunnen, Mynoc, Feargus) — kein böser Zweig, der Karma oder Ruf
  prüft; der Lauf spart sie aus.

### 2. Klamath (Level 2) — erste böse Tat
- Armdrücken bei den Duntons, Auftrag „Brahmin befreien": Torr mit einer Lüge weggelockt, die Duntons zahlen
  $50 + Dörrfleisch. **Karma 5 → −55** (kcdunton −60, wie im Skript), Klamath-Ruf −10. Vics Bücherregal und
  Kommode geplündert (Radio, Rohrgewehr, 10mm JHP, Stimpak).

### 3. Den — Sklavengilde (Level 2–3)
- Metzger: in die Gilde eingetreten (Tätowierung, GVAR 11 REPUTATION_SLAVER = 1, Den-Ruf +1, kein Karma).
- Sklavenjagd 1 (dnslvrun): erster Versuch frontal gegen fünf Speerkämpfer tot; zweiter Versuch mit erstem Schuss
  aus ~10 Feldern gewonnen. $1000 + 500 XP, **Karma −185** (Tötungen −30, Abschluss ≈ −100).
- Vic mit Radio + $1000 freigekauft (Vic in der Gruppe, unbewaffnet).
- Sklavenjagd 2: gewonnen, ein Sklavenjäger fiel, Bezahlung $1100 trotzdem. Level 3, Perk **Thief**.
  Karma −215.
- **Bug CA300** (beim Tod in Sklavenjagd 1): nach dem Tod des Spielers lief der Animations-Callback des
  Angreifers erneut in `doAITurn`, `combatOver` hatte den Zugzustand schon gelöscht → TypeError in der
  Frame-Schleife. CE `_combat_ai` setzt nach `_combat_over` nicht fort. Behoben (siehe known_bugs).

### 4. Den — Bandenkrieg auf Tylers Seite (Verrat an Lara)
- Laras Kette: Kirchenkisten gesehen (+500 XP), Metzgers Erlaubnis, Schwäche gefunden, Tyler im
  CH-Wurf-Gespräch, Lara „Give me a bit" (D-Day = nächster Morgen 6:00), dann bei Tyler verraten
  („It'll cost you" → GANG_TRAP 471 = 1).
- Kirchentür (dichcdor): Tyler schließt sie einmal auf, `map_enter_p_proc` sperrt sie bei jedem Betreten wieder —
  CE-Skriptverhalten, kein Fehler. Mit Lockpick 28 % nach mehreren Versuchen geöffnet.
- Erster Angriff mit 15 HP und ohne Ersatzmunition: tot. Danach geruht — und dabei den D-Day verpasst:
  `denbus1/2 map_update_p_proc` setzt GANGWAR = 8 und D_DAY = −1, sobald die Frist ohne Angriff verstreicht
  (CE-Skript, kein Fehler). Neu geladen, nur bis 1:00 geruht.
- Einkauf: Tubby hatte nachts keine Munition mehr (anderes Sortiment nach Zeitsprung), Flick verkaufte 2×
  10mm JHP ($391). Erste Hilfe / Doktor: +4 HP. Barter-API: `move('r<i>', 'rightInv')` legt Ware vom Tisch zurück.
- Angriff („Okay, let's do it" → GANGWAR 9): Laras Bande (Team 201) fiel komplett, Lara durch meinen Schuss.
  **Auffällig:** Meldung „You helped Lara's gang to win the battle", +1000 XP, GANGWAR = 10 statt 11 und
  **kein** Karma −50 / „You've successfully ambushed Lara's gang". Ursache im Originalskript: `dcg2grd`
  (Laras Wachen) ruft beim Tod des letzten Gang-2-Mitglieds `set_gangwar(10)` auf — die Belohnung des
  Hinterhalts (11) hängt nur am Tod der Gang 1. Das ist Vanilla-Skriptlogik, DH2 führt sie treu aus
  (kein DH2-Fehler; die Lua-Fassung entspricht dem .int). Tyler fiel im Gefecht, sein Lohn ($100) entfällt;
  seine Desert Eagle und $100 aus der Leiche geplündert.
- Ausrüstung: ich 10mm-Pistole (JHP), Vic die zweite 10mm-Pistole mit AP-Munition (Party-Barter über den
  Dialogknopf `dialogueBarterButton`).
- Stand: Level 3, Karma **−225** (Titel Wanderer → bei −250 Betrayer), Sklavenhändler 1, Den +1,
  Klamath −10, Arroyo 65. Save `r5_036_gangwar_done`.

### 5. Unterwegs, Modoc — die Slags
- Reise Den → Modoc: Höhlenbegegnung (Radskorpione, Sporenpflanze), Level 4 (+16 Punkte → Speech 82).
  Ein nicht feindlicher Radskorpion hielt den Kampf offen, bis ich ihn erschoss (Helfer greift nur Feindliche an).
- **Helferfehler:** der Reise-Helfer lud bei einer gefährlichen Begegnung ein veraltetes `r5_trav` (Klamath,
  Level 2). Behoben: `GO()` speichert `r5_trav` jetzt vor jeder Reise (nur auf einer lokalen Karte, CE erlaubt
  auf der Weltkarte kein Speichern).
- Kleine Gebiete betreten: der Reisepunkt muss im Kreis-Rechteck des Gebiets liegen (CE `wmMatchWorldPosToArea`,
  `withinArea` = world_pos .. world_pos + Größe); 990,248 (world_pos der Geisterfarm) liegt außerhalb → Wüste.
  Helfer `AREAPT` sucht die Mitte. Kein Fehler.
- Jo, Auftrag Geisterfarm: böser Zweig „Cut off your right pinky finger" → „[Letting him cut his finger off]"
  (mcjo Node992): **Karma −10 → −235**.
- Geisterfarm: Falltür (miTrpDor) erst nach einem Besuch der Höhle sichtbar; die Beschützer erscheinen nur
  0–5 Uhr (mcprotec). Nachts „I surrender" → Vegeir, Botschaft angenommen.
- Jo: Botschaft übergeben, dann „Let's attack now. The Slags have shown they can't be trusted." (Node991:
  SLAG_ATTACK = 1, Modoc +1, Kampf auf der Farm um 1:00). Zweimal versucht: 15 Slags / Beschützer mit je ~50 HP
  gegen die Modoc-Bauern, nachts (Trefferchance teils negativ), ich mit 48 HP und ohne Stimpaks → tot bzw. die
  Bauern fielen schneller. **Neu geladen vor dem Angriff.** Laut mcjo `talk_p_proc` gilt der Überfall auch als
  geschehen, wenn Jos Frist (GVAR 403 SLAUGHTER_SLAG_TIME, Tag 68) abläuft („We killed everyone. Even the
  children") — der böse Ausgang ohne eigenen Kampf. Prüfung bei der Rückkehr nach Tag 68.

### 6. Vault City — Sklavenhändler-Ruf
- Cassidy (vccasidy Node015): „Naw, I don't travel with slavers…" — verweigert den Beitritt wegen
  GVAR 11 = 1, wie im Skript. Grobe Antwort gewählt: Vault-City-Ruf −5. Allgemein senkt der Sklavenhändler-Ruf
  die Reaktion aller VC-Bürger um 25–50 (Reaktions-Include, `Slavery_Tolerant`).

### 7. Gecko — Kernschmelze (verschoben)
- Kraftwerk: Empfangswache beklaut (Thief): gelbe + rote Passkarte, Stimpak. Verschlossene Türen öffnen nur mit
  der Karte auf der Tür (`useItemOn`), wie in CE.
- Roboterterminal (gsterm): Codes A1546761 → 5B576005 → 35C76863, „Coolant Maintenance", dann fünf Befehle und
  „Turn Main Coolant Valve-Off". **Originalskript-Eigenheit:** `gcrobot checkerr` verlangt die Reihenfolge
  2-4-1-3-5 (sonst „Core Dumped"), `analyze_prog` im selben Skript prüft 2-4-1-5-3 — die Kernschmelze (Befehl 7)
  läuft mit der `checkerr`-Reihenfolge. Der Roboterweg kostet **kein Karma** (nur Hanks Weg −20), +550 XP,
  GECKO_MELTDOWN = 1, ENEMY_GECKO = 1.
- Danach ist ganz Gecko feindlich: zweimal auf dem Weg zum Ausgang von der Empfangswache getötet (Level 4,
  48 HP). Zurückgestellt bis zu besserer Ausrüstung; Stand `r5_048_robot_room` (Karten in der Tasche).

### 8. New Reno — Made Man der Salvatores
- Reise Gecko → New Reno; der Reise-Helfer lud wegen einer Räuberbegegnung `r5_trav` (Vault City), die
  Gecko-Passkarten gingen dabei verloren (unwichtig, Gecko ist zurückgestellt).
- Big Jesus Mordino nimmt nur mit CH > 5 (ncbigjes Node979/978) in die Familie auf — Varek hat CH 4.
  Daher Salvatore: Mason erst überzeugen (sonst Faustschlag 18 HP), dann Salvatore „I want to work for you".
- **Auftrag 1 – Lloyd:** töten *und* das Geld zurückbringen. Lloyd sitzt hinter einer verschlossenen Tür
  (newr1, Ebene 1). Erster Versuch: Lloyd gleich getötet (Karma −250) — dann fehlt eine Schaufel für sein Grab
  auf Golgotha (die einzige dort liegt in einem zugeschütteten Grab), und Salvatore ohne Geld = Alarm.
  Richtiger böser Weg (nclloyd): „Show me" → „I'm right behind you" → Lloyd gräbt auf Golgotha selbst, öffnet den
  Schacht, steigt hinab → **„HEY LLOYD, CATCH!" (Landmine in den Schacht, Node946, Karma −5)**. Lloyd stirbt
  unten (Ebene 1), seine Leiche hat eine Schaufel, die Fußkiste $1000. Achtung: „Get a move on, Lloyd"
  (Node940) lässt ihn mit dem Geld durch den Tunnel entkommen (ESCAPE = 6).
  Salvatore: genau 1000 abgeben (weniger = Alarm), er lässt einem die Hälfte.
- **Auftrag 2 – Tribut bei Renesco:** Renesco „kann nicht zahlen"; böse Variante: einschüchtern und ihm einen
  Zwangs-„Rabatt" abpressen, den Tribut selbst zahlen (TRIBUTE = 5). Ihn zu töten lässt den Auftrag scheitern
  (Mason: „You can't collect tribute from dead people"). Salvatore gibt 25 % zurück, +750 XP.
- **Auftrag 3 – Wache bei der geheimen Übergabe** (newrvb, Enclave-Soldaten in Power Armor, Mr. Handy): läuft
  nur über Schwebetexte (Timer-Kette in ncHSSal1/2 über die exportierten Kartenvariablen von newrvb); im Log
  steht nichts, GVAR 313 = 3 danach. Kein DH2-Fehler (geprüft: die Exporte stehen auf dem Kartenskript).
- **Made Man:** Salvatore nimmt Varek auf (Name „Whisper"; GVAR 230 NEW_RENO_MADE_MAN = 101, GVAR 591 = 1,
  „You have become a made man of the Salvatore family", +2000 XP). Mason gibt eine Laserpistole und nennt
  Rabatte bei Eldridge / Renesco / Cat's Paw.
- Geprüft gegen CE: die „Rabatte" bei Renesco (Laden über Dialog-Option) und Eldridge (Sonderlager) öffnen
  den Handel mit `gdialog_mod_barter(0)` — CE `game_dialog.cc gameDialogBarter` setzt den Modifikator dabei
  ebenso auf 0; der −50-Rabatt Renescos wirkt nur über den Barter-Knopf. Kein DH2-Fehler.
- Eldridges Sonderlager: Scharfschützengewehr ($6647) und Minigun — zu teuer. Gekauft: Leder-Rüstung (AC 25),
  bezahlt mit Desert Eagle + Rohrgewehr. Varek war bis hierhin ohne Rüstung unterwegs.
- Agenten-Werkzeug (kein Spielfehler): `goto` plant durch Eldridges verschlossene Hintertür (niEldDor bei
  134,116), obwohl ein türfreier Umweg existiert; mit Zwischenpunkt (100,140) erreichbar.
- Karma −240 (Titel „Betrayer"), New Reno +3. Stand `r5_063_made_man_armor` (Tag 62, Level 4).
