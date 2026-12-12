# Vierter Lauf — möglichst alle Quests (ab 2026-12-12)

Charakter: **Ada**, weiblich, 25. Kampfschwierigkeit: Normal (Voreinstellung).
SPECIAL: ST 5 · PE 7 · EN 6 · CH 6 · IN 10 · AG 10 · LK 4 — Traits: Gifted, Small Frame.
Tag-Skills: Small Guns (55), Science (50), Speech (40). HP 32, AP 10, Tragkraft 110.
Absicht: vielseitig — viele Skillpunkte (IN 10), Sprechen/Wissenschaft getaggt, später Feilschen, Reparieren,
Schlossknacken, Erste Hilfe und Arzt; Kleinwaffen als Kampffertigkeit.

Dev-Server: Port 8125 (Startkonfiguration `dh2-agent-4`), eigene IndexedDB. Exportierte Stände heißen
`r4_<nr>_<ort>` (in `<Hauptcheckout>/agent_saves/`). Agent-Helfer: `agent_saves/r4_helpers.js` im Worktree
(Kopie der Lauf-2-Helfer, gitignored).

Erstellung: Der Editor wurde per JS-Klicks auf seine Knöpfe bedient (die Klicks des Browser-Panes kamen auf der
1024×768-Seite nicht an). Einmal schloss Escape den ganzen Editor — das Geschlechter-Popup war schon zu, Escape
ging an den Editor (CE: Escape = Abbrechen), kein Fehler.

## Verlauf

## 1. Tempel, Arroyo, Ankunft in Klamath (2026-12-12)

**Tempel.** Fäuste gegen Ameisen und Skorpione, Gift (Stufe 6). Vor dem Tempel gibt es noch keinen Pip-Boy, also
kein Ruhen („You aren't wearing the pipboy!“, CE-treu) und der Weg ins Dorf ist gesperrt; das Heilpulver des Tempels
liegt bei den Skorpionen. Mit Neuladen durch. Schloss der Tür (108,55) mit Lockpick 17 beim ersten Versuch, die
Ladung an der versiegelten Tür zündete wegen des Fallen-Wurfs zu früh (CE halbiert die Zeit) — die Tür war trotzdem
weg. Cameron mit Sprechen überredet („Unfälle passieren…“), +600 XP.

**CA240.** Im Jagdgebiet stand im Log „The gecko sneers at 0“. `acgecko` `combat_p_proc` hängt `obj_name(source_obj)`
an, und CE ruft `combat_p_proc` nach einem Treffer mit `scriptSetObjects(sid, nullptr, defender)` (combat.cc
`_combat_attack_hit`). CE `opGetObjectName` meldet dann den Fehler und gibt den statischen `_strName` zurück (den
zuletzt gelesenen Namen, anfangs „<Critter>“); DH2 gab die Zahl 0 zurück. Behoben (`scripting/opcodes/objects.ts`).

**Arroyo.** Ältester (Flasche, 152 $, „Find Vic“), Hakunins Pflanzen (zwei Sporenpflanzen à 40 HP mit den Fäusten,
in Etappen mit Rückzug und Ruhen; +100 XP, Heilpulver, Level 2), Mynocs Speer (Feuerstein von Morlis gegen drei
Heilpulver — das dritte aus der Truhe beim Ältesten; Mynoc braucht keinen eigenen Speer, er gibt einen von sich).
Level 2: 20 Punkte in Sprechen (80 %). Nagors Hund Smoke angenommen, aber verschoben: im Jagdgebiet greifen zwei
Tough Geckos auf Sicht an (`acgecko` critter_p_proc), die kleinen Geckos folgen, mit Speer (Nahkampf 40 %) chancenlos.

**Klamath.** Aus Vics Haus Pipe Rifle, 24× 10 mm JHP, Stimpak. Whiskey Bobs Destille (Feuerholz, +100 XP, 50 $,
GVAR 198 = 5). Torr: Brahmin bewachen angenommen, aber „nicht jetzt“. Ardin: Smiley suchen (Höhlen markiert).

Ausschlüsse: „Rustle the brahmin“ (Duntons) gegen „Guard the brahmin“ — ich bewache. „Rescue Torr“ (GVAR 391) setzt
Ardin nur, wenn Torr verschwunden ist (`GVAR_TORR_MISSING`, gesetzt in `kctorr` am Ende des Viehdiebstahls oder in
`ian`), also nur auf dem Diebes-Weg erreichbar.


## 2. Den: Fred, Buch, Kirche, Smitty, Vic (2026-12-12)

Fred zahlt mit Speech den vollen Betrag ($200), Rebecca teilt, +200 XP (GVAR 371 → 2). Rebeccas Buch „The Lavender
Flower“ liegt in Den-Ost auf dem Friedhof: Aufheben warf `pickup_p_proc is not a function` — **CA241**, behoben (CE
`scriptExecProc` führt eine fehlende Prozedur nicht aus). Buch zurück: +300 XP, $80 (371 → 3). Laras Kirche: Tylers
Leute lassen mich mit Speech hinein (+500 XP), die Kisten (`dicrate`) zeigen Chemikalien (+500 XP); Lara zahlt $200
(454 → 2). Metzger erlaubt den Bandenkrieg (+200 XP, 454 → 3). Moms Essen an Smitty: +150 XP, ein Stimpak (450 → 3).
Smitty will einen Fuel Cell Controller für den Highwayman (550 = 1).

Vic: der Wachmann (`dcvicgrd`) lässt mich mit „he won't leave the room“ zu ihm; Vic nimmt das gefundene Radio, Metzger
sagt danach „he's finally gotten that damn radio to work“ und verlangt $1000, mit dem Angebot einer Frauenfigur $500.
Bezahlt, Vic frei (GVAR 100 = 2) und in der Gruppe. Achtung: die verschlossene Tür zu Vic zu benutzen, wenn der
Wachmann es sieht, ruft ihn (`test_use_tamper`, Timer 6) — im Lauf startete danach ein Kampf; neu geladen.

Level 3: Perk Swift Learner, 20 Punkte in Small Guns (95 %). Eigene Werkzeug-Notiz: die Charakterbild-Hilfe drückte
nach dem letzten Punkt weiter und stapelte 19 „Not enough skill points“-Meldungen (`[data-dialog]`), behoben im
Helfer.

Exklusiv: „Help Lara attack Tyler's gang“ gegen das Gegenstück für Tyler (Hinterhalt auf Lara, `dctyler` 454 = 5).
Ich nehme Laras Seite (Karma, Lara zahlt).

## 3. Den: Lara, Anna, Rebecca feindlich — Kindermörder-Ruf durch Querschläger (2026-12-12)

Lara: Tyler verrät im Gespräch die Party (454 → 5), Lara plant den Angriff (→ 6), ich gehe mit; Marc fällt, der Kampf
bleibt danach stehen, bis ich ihn mit Enter beende (keine Gegner mehr in Sicht — CE erlaubt das). Lara zahlt $300
(454 = 11, alle vier Lara-Einträge DONE).

Rebecca griff danach beim Ansprechen sofort an. Ursache: `GVAR_CHILDKILLER_REPUTATION` (GVAR 1) stand ab Save 35 auf 2.
In Den-Ost hatte mich ein Junkie angegriffen, während zwei Waisen neben ihm standen; danach waren beide Waisen tot und
ihr `destroy_p_proc` (dcorphan) lief mit `source_obj` = Spielerin — meine Fehlschüsse mit der Pipe Rifle haben sie
getroffen (CE: ein verfehlter Schuss kann einen anderen Critter auf der Schusslinie treffen). Kein DH2-Fehler, aber
teuer: `dcrebecc talk_p_proc` wird bei Kindermörder ≥ 2 feindlich, und der Ruf zieht durch das ganze Spiel. Ab Save 34
sauber neu gespielt (r4_35b …; die Speech-Probe beim Vic-Wächter misslang diesmal, Metzgers „Can I see him?“ und dann
„The door's locked. Could you open it?“ geht sicher). Werkzeug: `CK()` im Helfer liest GVAR 1; ein Watcher auf die
GVAR hat das bestätigt (der Wert bleibt 0 auf dem neuen Weg).

Anna: Geist nur 0–4 Uhr sichtbar (`dcanna`: `game_time_hour <= 400`). Anna (551 → 1), Mom nennt Joey, Joey gibt das
Medaillon nach „she'll come after you“, zurück an Anna: +250 XP (551 = 2).

Becky/Frankie: Frankie nimmt den Auftrag erst, nachdem Rebecca ihren Whiskeypreis genannt hat (Flag 131072 in
GVAR 445, `dcrebecc Node004`); 101 = 1. Die Destille steht auf Ebene 1 von denbus1 hinter Rebeccas verschlossener,
bewachter Tür (Lockpick 17 %) — zurückgestellt, bis Lockpick oder ein Werkzeug reicht.

Stand Den: Fred, Buch, Smittys Essen, Vic, Lara (4), Anna DONE; Smittys Autoteil (Fuel Cell Controller) offen;
Destille offen. Level 3, 4164 XP, $527, Vic in der Gruppe.

## 4. Klamath-Reste: Schlüssel gestohlen, Torr verpasst, Rattengott offen (2026-12-12)

Der Trapper-Town-Schlüssel fehlte nach Den. Eingegrenzt mit einem Inventar-Watcher (Save 38 → 39 nachgespielt):
nicht Mom, Frankie, Joey oder Anna — die Den-Waisen stehlen zufällige Gegenstände (`dcorphan`, Z. 628ff.:
`rm_mult_objs_from_inven(dude_obj, …)` auf ein zufälliges Inventarstück außer Händen und Rüstung). CE-Verhalten.
Nachgespielter Stand mit Schlüssel: r4_39b_den_done_key.

Der Schlüssel gehört zur Mall-Tür (`ksmalldr`, PID 298), nicht zu den Türen bei (142,104)/(145,109) (`zilckdor`:
nur Dietriche). Hinter der Mall: 16 Ratten, nicht feindlich; die Rattenhöhle (Eingang 2 von Klamath) hat keinen
Stadtkarten-Punkt (-1,-1). „Kill the rat god“ (390 = 1) bleibt offen.

„Guard the brahmin“: die Weide (klagraz, Eingang 4, ebenfalls -1,-1) erreicht man nur über Torrs ersten Dialog
(`kctorr Node007` → Option 404 → `Node020: load_map(14, 13)`). Ich hatte damals „später“ gewählt; danach gibt Torr in
Downtown nur noch Schwebetexte (`Node016`). Auf diesem Spielstand verloren — Spielerfehler, CE-Verhalten.

Agent-Notizen: `dh2agent.use(door)` blieb an der Mall-Tür ohne Wirkung (die Figur kam nicht an den Use-Punkt),
`obj.use(player)` direkt öffnete sie. Ein Kampf gegen nicht feindliche Critter muss mit `key('a')` begonnen werden.

## 5. Toxic Caves: Kampf hängt im Giftschleim (CA242, 2026-12-12)

Die Toxic Caves liegen nicht bei city.txt `world_pos` 330,107 — das ist die linke obere Ecke des Kreises in
Fensterkoordinaten (CE `wmMatchWorldPosToArea`); erreichbar mit Reiseziel (314,92). Kein Fehler.

Beim Gecko-Kampf auf Ebene 0 blieb der Kampf auf Vics Zug stehen: Er lief über einen `KTGoo`-Spatial,
`critter_dmg` rief `clearAnim()` auf und verwarf den Callback des Laufs, auf den der KI-Zug wartet. CE `_combat_turn`
wartet nur auf das Ende der Animationen. Fix: `critter_dmg` gibt den Callback an die Treffer-Reaktion weiter; ein tödlicher
Treffer lässt den Lauf stehen, damit `critterKill` den Zug nach dem Sturz beendet (`diedOnOwnWalk`, CA207). Ab
r4_44_toxcv_e0 nachgespielt: Der Kampf läuft durch.

## 6. Smiley zurückgestellt, Reise nach Modoc (2026-12-12)

Toxic Caves Ebene 1: 9 Goldgeckos, ohne Heilmittel und Rüstung auf Stufe 3 zu stark (HP 11 nach zwei Kämpfen).
Stimpak bei Maida 408 $ (Barter-Aufschlag), nicht bezahlbar. „Rescue Smiley“ (197 = 1) zurückgestellt; Stand
r4_48_toxcv_e1_full (Ebene 1, volle HP).

Klamath → Modoc direkt: Gebirge blockiert bei (737,221); unterwegs zweimal Räuber mit Jagdgewehren (8 Gegner,
16–19 Schaden aus 17 Feldern), regulär. Die Enclave-Szene `gammovie` (ECBdyGrd: Farmerfamilie erschossen, Eingabe
bis Sequenz 12 gesperrt) kommt nach jedem Neuladen wieder, weil der Save von davor ist; sie endet von selbst.
Route über Den (r4_49_den_hop) → Modoc klappte. Save r4_50_modoc (modmain).

Agent-Notizen: city.txt `world_pos` ist die linke obere Ecke des Ortskreises; die Stadtkarte braucht nach dem Klick
manchmal über 5 s, vorher stehen noch die Einstiegspunkte der letzten Stadt im DOM (auf neue Labels warten).

## 7. Modoc: Farrel, Geisterfarm, Karl (2026-12-12)

- Farrels Ratten (110 = 4): erledigt, Karma-Belohnung (Text „warm fuzzy feeling“). Elf Ratten in Wellen, nach jeder Welle
  im Garten gerastet. Ein Tod durch Gift/Ratte vorher (neu geladen).
- Cornelius' Uhr (Farrel-Auftrag angenommen): liegt in `modshit` hinter Geröll; `miShtRks`: „An explosive charge should
  easily clear this passage“ — Sprengstoff nötig, zurückgestellt.
- Geisterfarm (631): Jo → Farm (Reiseziel 974,233) → auf den Teppich (Spatial `mtRug`, Feld 16257) → Slag-Höhle →
  Vegeir „Yes“ → Slag Message → Jo („What can I do to help?“, ein Monat Frist). Pfähle untersucht: Attrappen
  (GVAR 120 = 1). Karl in Den Ost (GVAR 119 = 1). Nächster Schritt: Jo berichten.
- CA243 (offen, Performance): Weltkartenreise direkt von der Geisterfarm kriecht, weil die Brahmin-Timer der weiter
  geladenen Farm Dunghaufen (`zibrapoo`) stapeln — CE-Logik, aber in DH2 teuer. Umgehung: erst Modoc betreten.
- Agent-Notizen: `use()` weit weg tut nichts (CE-Pfadfinder bricht nach 2000 Knoten ab) → erst `goto`; `goto` im Kampf
  meldet „ok“ ohne Bewegung (im Kampf `walk` nutzen; Kandidat AG141); Räuber-/Wegelagerer-Begegnungen Den–Modoc
  sind auf Stufe 3 tödlich → bei Kampf neu laden.

## 8. Modoc: Jonny, Agent-Fixes (2026-12-12)

- AG141/AG142 (d44eb299): `goto` läuft im Kampf einen Zug weit (oder meldet Fehler), `use()` auf ein unerreichbares
  Ziel meldet „goto(uid) first“.
- Jonny (693 = 4, 128 = 2): Balthas → Laddie in die Party → bei Feld 17319 „Did Jonny fall down the well“ → Seil bei Jo
  (70 $; Dynamit 1400 $ zu teuer) → Brunnen öffnen (`use`), Seil anbinden, hinab (`modwell`) → BB-Gewehr; Balthas NICHT
  „Jonny ist tot“ sagen → Geisterfarm → `gstcav1` → `gstcav2`: Jonny (Vater = Balthas) → Vegeir in `gstcav1`
  (Handel mit Modoc bestätigt: **Sturmgewehr**) → Geleit nach Modoc → Balthas: Kampflederjacke, 2500 XP, Stufe 5.
- CA244 (behoben): die 13 Münzbeutel im Brunnen kamen doppelt ins Inventar (1 $ pro Beutel per Skript + der Beutel
  selbst). Im Spielstand r4_76 habe ich die 13 überzähligen Beutel aus dem Inventar entfernt (CE-Stand: 79 $), dann
  Balthas' Belohnung erneut abgeholt → r4_77/78.
- Karma −13 durch die Münzbeutel (CE-Skript: Geld aus dem Wunschbrunnen nehmen kostet Karma) — CE-Verhalten.

## 9. Vault City, erster Besuch (2026-12-12)

- Mr. Smith: Pflug (80) uneigennützig zugesagt („No problem. I'd like to help“, Geld abgelehnt). Harry will 800 $
  (600 verhandelt) — zu teuer, offen.
- Amanda (459): Joshua sitzt im Servant Allocation Center. Tagespass bei Wallace per Überzeugung (Speech 80:
  „urgent … First Citizen“-Kette, ohne Vic als Sklaven anzubieten). Barkus: „Ada's Syndrome“-Lüge → Joshua frei
  (Pip 2, +500 XP). Belohnung bei Amanda noch abholen.
- Bürgertest bei Gregory nicht bestanden: vcgreg verlangt IN > 8, PE > 8 und GL > 8 (Ada: PE 7, GL 4) — CE-Verhalten.
  Lynette: „another way“ → Gecko-Kraftwerk stilllegen (82 = 2). Plan: in Gecko reparieren statt sabotieren
  (guter Ausgang für beide Städte über McClure).
- Agent-Notiz: `load()` während ein Dialog offen ist, lädt nicht (busy) — vor dem Laden Dialog schließen.

## 10. Gecko, erster Besuch (2026-12-12)

- Harold: Kraftwerk leckt, Regler fehlt (82 = 5). Weil Lynettes Auftrag (82 = 2) schon angenommen war, setzt Harold
  `GVAR_GECKO_ASSIGNED` nicht (gcharold Node048 nur bei 82 = 0 oder 3) — Lynettes „I need a part“ entfällt; CE-Skriptlogik.
  Merke für einen späteren Lauf: erst Harold, dann Lynette.
- Gordon: Holodisk mit Wirtschaftsdaten für McClure (friedlicher Handel VC–Gecko).
- Skeeter: Brennstoffzellen-Regler (Smittys Auto) gegen Super-Werkzeugkasten (393 = 1). Den Kasten gibt Valerie im
  Vault (vcmainwk Node026) einen Tag nach Zange + Schraubenschlüssel (493); einen Schraubenschlüssel gibt es nur in
  Navarro / New Reno → Gecko-Kette wartet auf New Reno. Danach Plasmatransformator (160) → Festus' Formular → Regler.
- Percy: Woody suchen (616 = 1, im Den). Verkauft: Rohrgewehr, BB-Gewehr, 10-mm-Munition → 664 $.
- Kraftwerk: gelbe Zone per Karte aus dem offenen Spind (103,92) und `useItemOn(Karte, GSYDoor)`.
- Agent-Notizen: Ausgangsfelder unter einer Wand (Gecko 89,48) sind nicht betretbar — Helfer EXITTO überspringt sie;
  Dialog-Autopiloten mit Stichworten wählen oft Ablehnungen („help you out“) → gezielt per Index wählen.

## 11. Broken Hills, New Reno (2026-12-12)

- Broken Hills: Marcus' Vermisste (305: 2 → 5 über HtCorpse-Spatial in der Mine, Ebene 1, +500 XP; → 9 bei Marcus,
  +500 $). Mine voller Riesenameisen (je 12 HP). Zaius' Luftreiniger angenommen.
- Tod: Ada lief per `talkTo(Manson)` an die verschlossene Gefängnistür (hscrldr); der Bankwächter (hcbnkgrd) sieht das als
  Einbruchsversuch (MVAR_Lockpick_Attempt) und schießt — 82 Schaden, tot. CE-Skriptlogik. Manson/Frank sitzen in der Zelle.
- Agent-Notiz: Der Todesbildschirm (`#endgame-overlay`) endet bei verborgenem Browserbereich nicht (Escape wirkt nicht,
  load() verweigert) — Seite neu geladen. Prüfen, ob der Bildschirm an requestAnimationFrame hängt (gedrosselt).
- New Reno: Renesco gibt die Minenteile (Code „The canary's kicked the bucket“). Schraubenschlüssel: Eldridges
  Werkzeugbrett (niEldrLk) liegt in einem Hof, den Ada nur durch die verschlossene Hintertür (niEldDor) erreicht.
  `useSkill('Lockpick')` an dieser Tür meldet nur „locked“: Das decompilierte `use_skill_on_p_proc` von nielddor ruft
  sich selbst auf (recursion_guard) statt `def_use_skill_on_p_proc`. Vermutlich Fehler im Originalskript (zu prüfen:
  gleiche Bytecode-Aufrufe im .int, Verhalten in CE) — vorerst kein Bug-Eintrag.
- Vault 13 erfährt man über den Computer in Vault 15 (bscomp1, Science-Wurf).
- Broken Hills, Luftreiniger: Die unterste Minenebene (broken2 Ebene 2) erreicht man über das Ausgangsfeld (90,44) auf
  Ebene 0, nicht über die Leitern. Minenteile auf hspurify (40,69) → 302 = 8, +1500 XP, Stufe 6; Zaius schenkt eine
  Kampfschrotflinte. Doc Holiday verkauft Stimpaks (256 $ bei Barter 22).
- Agent-Notizen: Der Kampf-Helfer lud nicht nach („Out of ammo“ trotz Ersatzmunition) — Helfer lädt jetzt selbst nach
  (reine Helferfrage, `reload()` funktioniert). EXITTO bevorzugt jetzt Wege ohne verschlossene Tür (dh2agent.route
  plant durch verschlossene Türen, wenn sie kürzer sind, und goto bleibt dann davor stehen).

## 12. NCR, Vault 15 (2026-12-12)

- NCR: Buster greift nachts an (Laden 8–24 Uhr; scbuster timed_event: Personal_Enemy bei Abstand < 5) — CE-Skript,
  bis Mittag gewartet. Kampfschrotflinte bei Duppo gegen 9 × 5 mm JHP + 30 $ getauscht (Buster hätte nur 299 $ gezahlt).
- Vault 15: Dalia steht im einzigen Durchgang zum geheimen Vault-Eingang und geht erst nach Rebeccas Auftrag
  (293 | 1, bcdalia Node008 → Node011 → do_teleport). **AG143**: `talkTo(Chrissy)` erreichte die versteckte Chrissy der
  Siedlung (map_enter_p_proc blendet sie aus, bis sie entführt ist) und übersprang den Questanfang — behoben (onScreen,
  CE `_obj_intersects_with`). Richtiger Weg: Rebecca → „I'll try to help you“ (293 = 11) → Dalia „young girl's life“.
