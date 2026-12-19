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

### 9. Broken Hills — Verschwörung angenommen, Ausbruch ausgelassen
- Jacob (hcjacob) gibt den bösen Auftrag: Manson und Franc aus dem Gefängnis holen (Verschwörung gegen die
  Mutanten). Angenommen.
- Die Befreiung (hscrldr) verlangt, dass die Wache Varek nicht sieht (`obj_can_see_obj(Guard_Ptr)`), oder
  BH_JAIL = 6 — das gibt nur das Gespräch mit der Gefängniswache hcBnkGrd, und das braucht CH ≥ 7 (Varek: 4).
- Die Wachen (100 HP, Minigun, 88 Schaden pro Salve) greifen nachts (vor 6:00 / ab 18:00) oder mit Waffe in der
  Hand an (hcBnkGrd Node011/Node012 → LVAR_Hostile 2) — dreimal daran gestorben. CE-Skriptlogik, wie in Lauf 4.
  Den Zellenschlüssel zu stehlen misslang („caught").
- **Ausgelassen:** der Ausbruch und damit die Mutanten-Seite von Broken Hills. Begründung: Varek fehlt CH und
  Sneak, die Wachen töten in einer Runde.
- Agent-Notiz: Begleiter blockieren Wege wie in CE (Vic stand in einer Einfeld-Lücke bei 95,102).

### 10. NCR, Vault 15 — Weg in die Vault
- NCR: Ankunft nach Tod durch vier Marauders (neu geladen). Die Torwache hatte keinen Dialog zum Sklaven-Tattoo;
  NCR-Ruf bleibt 0 (kein Besuch bei den Sklavenhändlern in NCR).
- Vault 15: Die Vault-Tür im Squat (BIEntDr) hat Lockpick −200 (`roll_vs_skill(.., -220 + 20)`) — mit 36 % nicht
  zu knacken. Richtiger Weg wie in Lauf 4: Rebecca („I'll try to help you", 293 = 11) → Dalia („young girl's
  life") geht aus dem Durchgang → geheimer Eingang (v15sent): Phil per Rede („if we fight, one of us will die")
  gibt den Hüttenschlüssel → Chrissy befreit und zurückgebracht (293 = 671, **Karma +20**, unvermeidbar auf diesem
  Weg) → Zeke gibt die Schlüsselkarte (PID 373) → BSelev-Tür (Falle 15 Schaden, +2500 XP) → Aufzug → Vault 15.
  Bit 256 von GVAR 293 entriegelt danach auch BIEntDr im Squat.
- Vault 15, Ebene 2: Wache per Bluff „The name's… Pat" umgangen; BSComp1 nach dem zweiten Science-Wurf (30 %):
  Vault 13 auf der Karte.
- Agent-Notiz: `elevator(level)` nimmt den nächsten Aufzug; im Squat führt BIEntDr zu einer Leiter, nicht zu einem
  Ausgangsfeld. Ein Ausgangsfeld unter Szenerie ist nicht betretbar (v15ent 64,99) — Nachbarfeld derselben Reihe.

### 11. Vault 13 — Gruthar spürt das Böse, GECK per Sneak und Lockpick
- **Karma-Konsequenz:** Gruthar verweigert den Zutritt: „I can sense the evil in you" (ocgrutha Node008:
  `GVAR_PLAYER_REPUTATION < 0` oder Kinderm. ≥ 2 usw. → Text 140, nur „bullet lobotomy" / gehen). Danach
  teleportiert er Varek zum Eingang (Node030 NodeTeleport). Ein guter Charakter bekäme stattdessen den
  Computer-Auftrag (Lauf 4). CE-Skriptverhalten, korrekt umgesetzt.
- **Böser Weg:** ocgrutha `critter_p_proc` → `checkFunction`: mit Sneak gibt es 49 Prüfungen frei, erst dann einen
  Sneak-Wurf (−30). Sneak endet beim Kartenwechsel (CE `_critter_sneak_clear`), daher direkt nach dem Betreten
  von vault13 Taste 1 → am Gruthar vorbei zum Aufzug (106,68) → Ebene 2 ohne Gespräch.
- Lagerraum Ebene 2 (keine Alarmskripte an den Schließfächern): GECK (101,102), **Kampfrüstung** (AC 30 mit
  AG 10), Kampfschrotflinte, Wasserchip, 4 Stimpaks + Super-Stimpak, Doktortasche, Puls-/Plasmagranaten,
  Plastiksprengstoff, **NavCom-Teile** (das Fach klemmte einmal; CE entklemmt einmal pro Spieltag —
  `objectUnjamAll`, DH2 gameTick — also bis zum Morgen gerastet). GECK genommen: +4000 XP, Level 6.
  GVAR 233 (VAULT13_FOUND_GECK) bleibt 0 — wie in Lauf 4, setzt nur Gruthar.
- Arroyo-Ruf fiel zwischen Tag ~62 und ~85 von 65 auf 35 (noch nicht untersucht).

### 12. Reise Vault 13 → Arroyo (Level 6, 58 HP)
- Die Gegend um Vault 13 ist für Level 6 tödlich: Todeskrallen-Rudel, Feuergeckos (Name im Spiel „Gecko"),
  Nachtwandler/Zentauren („Remnants of the Master's army"), Aliens. Vier Tode, bevor ein Reise-Wächter half
  (prüft alle 100 ms die Begegnungskarte und lädt `r5_trav` sofort; Feuergeckos greifen an, ehe eine Schleife
  mit 2,5 s Wartezeit reagiert). Auf der Weltkarte lässt sich nicht speichern — wie in CE (worldmap.cc kennt
  keine Speichertaste).
- Vic fehlte einmal nach einer Reise: er war in einer Begegnung gefallen, die Varek überlebte, und der danach
  gespeicherte Reise-Stand hielt das fest. Mit einem Beobachter (Gruppe bei jedem Kartenwechsel) nachgeprüft:
  kein Verlust beim Kartenwechsel selbst, kein DH2-Fehler.
- Agent-Notizen: Ein `navigate` zur selben URL lädt die Seite nicht neu (nur der Hash) — alte Hintergrundschleifen
  liefen weiter; `location.reload()` nehmen. Der Reise-Stand muss vor dem ersten Schritt auf einer lokalen Karte
  gespeichert werden, sonst lädt die Schleife einen alten Stand mitten im Kampf. Gottesanbeterinnen haben kein
  hostile-Flag: der Kampf läuft, bis man sie angreift — Gegner über `combatants` statt `hostile` wählen.
- Der direkte Weg nach Arroyo führt durch die tödliche Südwüste; über den Bogen nach Norden (NCR → Mitte → Den)
  kam Varek durch. Eine gelungene Outdoorsman-Probe fragt „Do you wish to encounter: …" — mit NO umgangen
  (CE worldmap.cc, das Popup blockierte die Reiseschleife, bis es beantwortet war).
- **Arroyo (ardead, Tag 132):** zerstört, Hakunin erzählt vom Überfall der Enclave; die Leute sind nach Süden
  verschleppt. Das GECK kommt zu spät — wie in CE, unabhängig vom Karma. Stand `r5_084_arroyo_dead`
  (Level 6, 58 HP, XP 18494, Karma −220, Vic dabei).
- Arroyo-Ruf 35 (Start 50, zwischendurch 65): die −5/−8-Abzüge der Dorfbewohner-Skripte (acvillgr u. a.) kommen
  nur mit Karma −10 beim Töten durch den Spieler; das Karma blieb −220, die Ursache ist also eine andere. Offen.

### 13. San Francisco, Navarro, Tanker (Tage 132–188)

- **Reise Arroyo → SF** mit GUARD/MYTRAV (Gecko-, Merc-/Hubologen-Begegnungen neu geladen). Matt (fcfmatt) gibt den
  Navarro-Auftrag (565 = 3). Vic wartet in Chinatown, weil die Navarro-Wachen bei einem Begleiter Alarm schlagen.
- **Navarro, ganz ohne Kampf:** Chris über „Ich will zur Enclave“ angelogen (ccchris Node018 → 019a, Speech −10,
  +1500 XP; mein erster Versuch über „Navarro? Du lügst“ endete im Funkspruch, neu geladen). Torwache: „Sheepshead“.
  Drill Sergeant (ccdrill Node009 → Node011, INT-Antwort) → MVAR_Get_Armor. Der Quartiermeister sagt nur „busy“: Das
  ist das Originalskript (ccqmstr Node007 setzt `LVAR_Suited_Up` = 1 unmittelbar vor der Prüfung auf 0), kein DH2-Bug.
  Die **Fortgeschrittene Powerrüstung** liegt im Spind (117,56) hinter dem Quartiermeister, erreichbar von (117,57); zu
  schwer (90 lb bei 103/175), erst Ballast abgelegt → AC 40, ST 10.
  Techniker (CcATech) → MVAR_Plans, Quincy („von Raul geschickt“) gibt den Spind frei → **Vertibird-Pläne** (+3500 XP).
  Rechnerpasswort „Snookie“ vom Analysten (cccomp2 Node005, Speech −10, zweiter Versuch) → Computer → GVAR_NAVARRO_FOB = 1
  (Hacken wäre Science −50 → Alarm). Türwächter des Kommandanten (ccdrgrd Node007, Speech −20, zweiter Versuch) schließt
  den Spind auf → **Tanker-FOB**. Dazu aus unbewachten Spinden: 10mm SMG, Kampfschrotflinte, Plasmagewehr/-pistole,
  Granaten, Plastiksprengstoff, Guns and Bullets (bei Small Guns > 91 „nichts Neues“, wie CE), Big Book of Science.
  Keine Alarmauslösung, kein Toter in Navarro.
- Navarro hat mehrere getrennte Aufzüge: der vom Kasernenraum (80,117) führt nur in einen abgeschlossenen Raum
  auf Ebene 1; zum Quartiermeister geht der nördliche (104,51 ↔ 108,51).
- **Matt** nimmt die Pläne (Node020, INT ≥ 4): +20000 XP, Karma −220 → **−190** (+30 Quest, Node028-Variante für
  INT ≤ 3 hätte zusätzlich NavCom und Treibstoff erledigt). Stufe 10, Small Guns 145, Speech 102.
  Das Stufe-9-Perk wählte mein Level-up-Helfer automatisch (Awareness) — mein Fehler, kein Spielfehler.
- Verkauf bei Mai Da Chiang (Barter 6: Preise sehr hoch) → 8841 $, 10mm JHP. Lao Chous P90c liegt auf einem Tisch; CE
  handelt dessen Inhalt nur, wenn man **den Tisch benutzt** (filaotbl `use_p_proc` → `i_lao_table_swap`), nicht beim
  Ansprechen. HK P90c für 12021 $ (mit Granaten/Wasserchip), Rangfolge P90c 15,7 / SMG 6.
- **Tanker:** Statusabfrage (363 = 1), Badgers Auftrag (Suze). Laderaum Ebene 1: 16 Aliens/Zentauren/Floater
  (~2500 HP). Mit Powerrüstung meist „hit for no damage“, aber Kritiker gehen durch; die SMG schafft gegen Tough Aliens
  nur ~2,2 Schaden/AP (`weapons(…, {target})`). Ein Durchbruch zur Leiter (124,83) endete eingekesselt bei (117,79) mit
  Varek tot (Spielstand davor `r5_104_badger`). Der NavCom-Rechner auf Ebene 0 ist nur über diese Leiter erreichbar
  (wie CE, geprüft per Route).
- **Treibstoff ohne Suze:** fsempter (Emperor-Rechner der Shi) „::hack::“ = Science-Probe ohne Abzug (44 %), bei
  Science < 115 mit `SAN_FRAN_SHIHACKED` und −10 Karma, dann „Direct fuel to Poseidon tanker“. Der Rechner (Shi-Tempel
  Ebene 1, 74,100) liegt hinter einem Kraftfeld; noch nicht gelöst. AHS-9 (fcoz9) gibt NavCom + Treibstoff nur im
  Dumm-Dialog (INT ≤ 3); der normale Weg (Emperor töten) endet mit seinem Verrat (Node020).
- **CA301** (behoben): Untergrund von Navarro nachts zu dunkel (User-Meldung) — siehe known_bugs.

### Stand (Tag 188)
Varek Stufe 10, 78 HP, Fortgeschrittene Powerrüstung, HK P90c, 0 $, 4 Stimpaks + 1 Super. Karma **−190**,
Sklavenhalter-Ruf 1, Made Man. GVAR 363 = 1 (Status), Navarro-FOB 512 = 2, BoS 565 = 4. Vic wartet auf dem Tanker
(Ebene 0). Spielstände: `r5_106_p90c` (Chinatown, P90c), `r5_104_badger` (Tanker vor dem Laderaum),
`r5_108_shi_forcefield` (Shi-Tempel Ebene 1).
Offen bis zum Abspann: Kraftfeld zum Emperor-Rechner (Treibstoff) oder Suze, NavCom durch den Alien-Laderaum,
Bohrinsel, Frank Horrigan.

### 14. Tanker zu Ende (Tage 188–206)
- **Vorräte:** Lao Chous Geld zweimal gestohlen (12111 $ / 8547 $, Speicherstand-Wiederholung). Dabei **AG170**
  gefunden und behoben: `steal()` eines Stapels nahm nur ein Stück, weil `lootDrag` nach dem Loslassen keinen
  Klick schickte und dragdrop.ts deshalb den nächsten echten Klick (ALL im Mengenfenster) schluckte.
  Barter 6: 10mm-JHP-Packung ~338 $, Super-Stimpak 1634 $. Die Waffentische füllen sich in `map_enter_p_proc`
  nach 2–4 Tagen wieder auf (figuntbl, wie CE).
- **10mm AP ist gegen Tough Aliens nutzlos** (DT 12 / DR 40: „hit for no damage“), **10mm JHP-Feuerstöße** machen
  ~60. Die 16 Kreaturen im Laderaum fielen vom Treppenabsatz aus (Feuerstoß, Nachladen, Heilen auf Ebene 0). Die
  letzten vier hat Varek gesucht. Ein Kampf blieb mit fernen Aliens hängen, die Varek nicht sahen; Enter beendete ihn
  (CE `combatAttemptEnd`), +2200 XP.
- **Auf dem Tanker kann man nicht rasten** („You cannot rest at this location!“, wie CE). Wer die Karte verlässt,
  findet die Aliens wieder geheilt (CE-Kartenalterung).
- Suze gerettet (BADGER = 32). FOB-Terminal (Bit 2, +2000 XP) → Leiter → NavCom (Bit 4, +2000 XP) →
  Treibstoff-Hack durch Badger, einen Tag Rast am Dock (Bit 8). **363 = 15.** Brückenrechner „Go“ → Bohrinsel.
- Stufen 11 und 12: Science 44 → 76. Das Stufe-12-Perk wählte wieder mein Helfer per Enter (Action Boy), kein
  Spielfehler. **Charakterbildschirm** (wie in Lauf 4 beobachtet): solange ein Perk offen ist, lassen sich die
  Skillpunkte erst nach Schließen und erneutem Öffnen verteilen. Nicht gegen CE geprüft; notiert, nicht geändert.

### 15. Bohrinsel (Tag 206)
- encdock → encfite → **encgd** (+15000 XP, Stufe 13, Speech 118) → encdet → **enctrp** (Elektroboden-Rätsel). Mein
  erster Versuch starb auf dem Boden, weil der Helfer nach einem Terminal ohne Weg weiterlief. Gelöst per
  Breitensuche über die Wirkung der neun Terminals (qipzltrm Term1–9: welche Tür sie öffnen und schließen).
  Reihenfolge T2, T3, T1, T7, T8, T9 → Ausgang. G.E.C.K. auf die Tür (qigeckdr), +2500 XP.
- **encpres:** Präsident Richardson mit einem Feuerstoß getötet (175 Schaden), **Presidential Access Key** aus der
  Leiche (CE-Weg, keine Diebstahl-Abkürzung). Der ganze Stab griff an (Wachen mit Gauss/Puls, ~47 Schaden pro Runde).
  Flucht im Kampf über die zwei vorher geöffneten Türen zur Reaktortreppe (3 Runden, Super-Stimpaks).
- **Turm-Terminal (qiturtrm) braucht Science ≥ 100** (oder Glück ≥ 8) für die Benutzerliste. Varek hatte 76. Der
  Schlüssel aktiviert „Counter Insurgency“ nur am Terminal vor dem Deck (encfite, 119,105), nicht im Reaktor.
- **Countdown:** Murrays Abschaltung (qcmurray Node013, +12500 XP) und Sprengstoff am Reaktor (qireactr
  `damage_p_proc`, +10000 XP, unabhängig von Murray, weil es an `MVAR_Reactor_Off` hängt) starten zehn Spielminuten
  (encretr `map_update_p_proc`, GVAR 498). Das Big Book of Science (einem Wissenschaftler gestohlen) danach zu lesen
  kostet 11 − IN = 3 Stunden → Explosion, Spielende, Hauptmenü. **Wie CE**, kein Fehler. Bei Science 92 hätte es
  ohnehin nichts gebracht ((100 − 92) / 10 = 0).
- **Weg, der trug:**
  1. Murray: Reaktor ab, Stufe 14, Science 92.
  2. Plastiksprengstoff am Reaktor: +10000 XP, Stufe 15. Gegen „inept handling“ zündete er früh, Varek war schon weg.
  3. Perk **Mr. Fixit** (+10) → Science 102. Die 16 Punkte gingen in Energy Weapons (62).
  4. Treppe nach encpres, dann encgd, dann encfite.
- **Frank-Mechanik (qcfrank, CE-gleich):**
  - Frank (PE 10) spricht den Spieler an, sobald er ihn sieht, auf bis zu 50 Felder durch die offene Tür (CE
    `isWithinPerception`: PE × 5 im Sichtkegel).
  - Danach schließt und verriegelt er die Tür (80,96) (Kachel 19280) und greift nur noch an, wenn er den Spieler sieht.
  - Steht Varek dabei im Eingangsraum, beginnt nie ein Kampf, und das Turm-Terminal liegt unerreichbar dahinter.
  - Die Tür lässt sich nicht knacken: QIEndDor hat kein `use_skill_on_p_proc`, und CE `skillUse` hat für Lockpick
    keine Engine-Wirkung.
  - Ein Versuch ohne Türme: Kampf vor dem Gespräch begonnen, Varek im Raum, Franks Gespräch kam beim nächsten
    Kampfende. Granites Trupp und die feindlichen Türme brachten Frank auf 516 HP, dann war der Trupp tot.
- **Sieg:**
  1. Granite per Speech: zweiter Versuch, alle vier in Team 0.
  2. **Schleichen** auf dem Deck: Wer die Karte verlässt, hört auf zu schleichen (CE `_critter_sneak_clear`). An- und
     Ausschalten würfelt sofort neu, bis `sneakWorking` gilt; Franks Sicht sinkt damit auf 50 / 4 = 12 Felder.
  3. Über Wegpunkte mit ≥ 18 Feldern Abstand unbemerkt zum Terminal (119,105): Log On → Benutzerliste →
     Presidential Passkey → Counter Insurgency → Activate (**578 = 1**).
  4. Die sechs Türme (Team 0) und Granites Trupp töten Frank in sieben Runden (809 → 0 HP). Varek wich nur aus,
     99 HP am Ende.
  5. FRANK_DEAD 499 = 1 → Ausgang (Karte 136) → sfdock, Enddias, Abspann.

### 16. Enddias (Abgleich mit qcfrank `Endgame_Info`, CE `endgamePlaySlideshow`)
Zehn Dias, genau die Einträge aus `lut/endgame.json`, deren GVAR passt:

| Ort | GVAR = Wert | Ende |
| --- | --- | --- |
| Arroyo | 408 = 1 | Neuanfang mit dem G.E.C.K. |
| Modoc | 409 = 2 | |
| Den | 410 = 4 | DEN_FLAG_1 Bit 1 nicht gesetzt, Mordino-Bedingung nicht erfüllt: Metzgers Sklavenhandel wächst (das böse Den-Ende) |
| Vault City | 411 = 2 | Gecko-Kraftwerk nie repariert (GVAR 9 < 9): Strahlung und Umzug in die NCR als Bürger zweiter Klasse |
| New Reno | 412 = 6 | Mordino-Herrschaft durch Jet |
| Broken Hills | 419 = 3 | Rassenkrieg |
| NCR | 420 = 2 | |
| Vault 15 | 421 = 2 | |
| San Francisco | 423 = 3, 425 = 1 | |

Die Werte folgen aus den Skriptbedingungen, die ich nachgerechnet habe (Den, Vault City, Broken Hills). Die Engine
zeigt nur die Tabelle an. Abweichungen von CE habe ich nicht gefunden. Abspann und „Continue playing?“ liefen. Im
ersten Durchgang beendete Escape die Dias, den Abspann und den Dialog (Nein → Hauptmenü, wie CE).
Im zweiten liefen alle zehn Dias und der ganze Abspann (~11 Minuten), danach „Continue playing?“ → Ja → Varek steht
auf sfdock (`r5_154_after_credits`).

## Bilanz (Ende, Tag 206)
- **Karma −140** → Titel **Wanderer** (GVAR 41; Grenze zu Betrayer bei −250). Verlauf: Start 0, Sklaverei und
  Verrat in Den/Modoc bis ~−200, Navarro-Pläne −220 → −190, nach dem Tanker −170, Richardson/Granite/Frank → −140.
  Trotz böser Wege blieb Varek über −250. Positives Karma aus erledigten Hauptquests (Pläne, Suze, Granite +25)
  gleicht es aus, wie in CE (jede Quelle über `GVAR_PLAYER_REPUTATION`).
- Rufe: Sklavenhändler (11) = 1, Bad Monster = 1, Childkiller 0, Berserker 0, Champion 0, Made Man (Salvatore).
- Stadtruf (GVAR 47–62):

  | Ort | Ruf |
  | --- | --- |
  | Arroyo | 35 |
  | Klamath | −10 |
  | Den | 1 |
  | Vault City | −5 |
  | New Reno | 3 |
  | San Francisco | 2 |
  | Enclave | 2 |
  | übrige | 0 |

- Begleiter: Vic blieb auf dem Tanker. Kein Begleiter verließ Varek wegen Karma (geprüft habe ich das Verlassen
  nicht gezielt; Vic war der einzige Begleiter).
- Endkampf-Bauplan, der Frank schlug: Small Guns 145 für alles bis zum Tanker. Für Frank selbst zählten
  **Science ≥ 100 (Türme)**, **Speech ~120 (Granite)** und **Schleichen** am Deck. Mit 10mm JHP macht Varek gegen
  Frank (DT 20 / DR 70) keinen Schaden. Seine Schwachstelle ist Elektrizität (DT 15 / DR 20: Pulswaffen).
- Gefundene und behobene Fehler: **CA301** (Navarro-Untergrund zu dunkel), **AG170** (Agent-Diebstahl eines
  Stapels). Spielstände: `r5_141` (Reaktor-Ebene mit Schlüssel), `r5_143` (Stufe 14), `r5_149` (Mr. Fixit),
  `r5_151_granite_sneak`, `r5_152_turrets_on`, `r5_153_frank_dead`.
