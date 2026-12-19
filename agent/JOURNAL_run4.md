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
- Vault 15, weiter: Im geheimen Eingang (v15sent) gibt der Räuber Phil per Überredung („if we fight, one of us will die“)
  den Zellenschlüssel heraus; Chrissy befreit und zu Rebecca gebracht (293 = 671). Zeke gibt danach auf „Where is the vault
  entrance?“ die geheime V15-Schlüsselkarte (PID 373, bczeke Node008); sie öffnet die gefallene Aufzugstür (BSelev, Falle
  13 Schaden). Im Vault: Bluff „The name's… Pat“ beim Wächter. Der Aufzug bei (104,66) fährt zu Ebene 2; BSComp1 (130,105)
  verrät Vault 13 (Science 90 %).
- Agent-Notiz: Ausgangsfelder mit blockierender Szenerie (v15ent 64,99) sind nicht betretbar — ein freies Feld derselben
  Ausgangsreihe nehmen. `route()` ignoriert Figuren (Dalia im Durchgang), der Wegfinder des Spiels nicht.

## 13. Vault 13 (2026-12-12)

- Gruthar (ocjoseph am Eingang, ohne Waffe): GECK-Frage → „not exactly sure“ → „You don't know me well enough…“ → Vertrauen;
  Computerauftrag angenommen (487 = 1). +2000 XP fürs Finden. Achtung: ein Stichwort-Autopilot wählte „Sorry, I have no
  idea how to fix such a thing“ — Gruthar schickt Ada dann hinaus (v13ent); per Index gewählt neu geladen.
- Computer (OSComptr, Ebene 2 62,115) braucht das Sprachmodul (PID 356): Eldridge (New Reno) verkauft es für 3000 $, frei liegt
  eins im Vault-City-Tresor (vctyvlt Ebene 1, Kiste 109,131) hinter der verklemmten Tresortür (vivltdor: ST ≥ 8, mit Brechstange
  ST ≥ 7; Ada ST 5). Gruthar gibt das GECK erst nach der Reparatur (GVAR_GRUTHAR_DSTATUS 3 → ocgrutha Node018/Node999a).
- Goris tritt der Gruppe bei (alle Fragen gestellt, dann „joining me?“). Vic fehlt seit dem Minenkampf in Broken Hills
  (r4_119 hat ihn noch, r4_121 nicht; Kartenwechsel selbst verliert ihn nicht — vermutlich im Kampf gefallen).
- Lagerraum Ebene 2: Schließfächer per Lockpick (35 %, mehrere Versuche) → Kampfrüstung (angezogen), 4 Stimpaks + Super-Stimpak,
  Doktortasche, Wasserchip, **NavCom-Teile** (für den Tanker), Puls- und Plasmagranaten, Plastiksprengstoff. Das GECK-Fach
  (117846) bleibt zu, damit Gruthar es übergeben kann.
- New-Reno-Türskripte: nibishdr, nielddor, nimyrdor, nisaldor, niwridor rufen in `use_skill_on_p_proc` sich selbst auf
  (alle Den-Türen rufen `def_use_skill_on_p_proc`) — gemeinsames Muster der Originalskripte, kein Dekompilierfehler;
  Lockpick an diesen Türen wirkt in DH2 nicht (Lua: recursion_guard). Kein Bug-Eintrag.
- New Reno (2. Besuch): Eldridge bietet das Sprachmodul nur im Dialog an („Three thousand bucks. Take it or leave it.“,
  nur Bargeld; nceldrid), es steht nicht im Tauschbestand. Renesco: Kampfschrotflinte, Lederjacke, Flammenwerferbrennstoff
  gegen 277 $ + 7 Stimpaks (Ada jetzt 444 $). Kein Buffout im Angebot.
- **Entscheidung Vault 13:** 3000 $ fehlen, und der Vault-City-Tresor braucht ST 8 (Ada 5; Buffout + Brechstange nicht
  greifbar). Darum nimmt Ada den GECK selbst aus dem Fach (Lockpick). Gruthar meldet ihn dann als fehlend (ocgrutha Node019,
  keine Feindschaft). Computerauftrag 487 bleibt 1 (reicherer Zweig: Sprachmodul einbauen → 487 = 2, +10 Karma,
  GECK von Gruthar). Nachholbar, falls später Geld da ist.
- Agent-Notiz: Ein Klick auf `worldmapTarget` neben einer Stadt lädt eine Wüstenkarte (desert1); Stadtkarten mit mehreren
  Eingängen über `ENTER(/Label/)` (Beschriftungen wie „Commercial Row“ = newr3). Eldridges Laden: von Westen (104,133) her,
  nicht über die verschlossene Hintertür (route() wählt sie, weil sie kürzer ist).
- GECK aus dem Fach 117846 genommen (Lockpick, 20 Versuche): +4000 XP (obj_dude, GVAR_GAVE_GECK_EXP), Stufe 7.
  GVAR_VAULT13_FOUND_GECK (233) bleibt 0 — gesetzt wird sie nur von Gruthar (ocgrutha Node999a); CE-Skriptlogik.
- Agent-Notiz: Ein Fallback-Save für SAFEHOP muss auf einer Karte mit Weltkarten-Ausgang liegen (vault13 hat keinen —
  v13ent nehmen). Harmlose Begegnungen (Reisender) setzt SAFEHOP fort, nur Kampf lädt neu.

## 14. Arroyo, Navarro (erster Besuch) (2026-12-12)

- Reise V13 → Arroyo mit dem neuen Helfer TF (Begegnungen auskämpfen, Stimpaks ab 60 %), ohne Neuladen.
- Arroyo zerstört (ardead): Hakunin erzählt vom Überfall; die Dorfbewohner sind nach Süden gebracht, Ziel Navarro
  (Navarro auf der Karte).
- Unterwegs nach Navarro: drei Enclave-Patrouillen (je 150 HP, Powerrüstung), Ada auf 4 HP → Super-Stimpak, Save aus Arroyo
  geladen. Helfer TF2 lädt bei Enclave/Todeskrallen/Supermutanten neu, statt zu kämpfen.
- Navarro: Alle Wege in die Basis setzen Wissen aus San Francisco voraus. Chris' Beitrittslüge und die Falltür brauchen
  GVAR_SAN_FRAN_FLAGS bzw. die Shi- oder Hubologen-Whirly-Variablen (ccchris Node001/Node008/Node017). Die Ausrede beim Türwächter
  des Kommandanten („security detail“, ccdrgrd Node003 → Node007) setzt GVAR_NAVARRO_FOB = 1 voraus. Der FOB liegt im Spind
  des Kommandanten (Ebene 1, 73,84; ciCmdWch: nimmt man ihn unter dessen Augen, folgt Alarm). Darum zuerst nach San
  Francisco (472,1322), wie in CE vorgesehen.

## 15. San Francisco, Navarro, Tanker — Stopp an den Tanker-Aliens (2026-12-12)

- SF entdeckt; Matt (BoS, fcfmatt) gibt den Navarro-Auftrag (565 = 3, 361 Bit 33554432).
- Navarro: Chris überlistet (Speech, +1500 XP), Goris vor dem Tor geparkt, als Rekrut eingelassen („Sheepshead“), Dornan →
  Fortgeschrittene Powerrüstung aus dem Spind (RK 40), Techniker/Quincy → Vertibird-Pläne (+3500 XP), Computer → FOB = 1,
  Türwächter (Speech) → Kommandant, Tanker-FOB aus seinem Spind. Gespeichert r4_170.
- Matt nimmt die Pläne (fcfmatt Node020-Variante, Antwort 193): 565 = 4, 361 Bit 8388608, +20000 XP, Stufe 11. Diese
  Variante setzt GVAR_SAN_FRAN_TANKER nicht (nur Node028 täte das) — Treibstoff und NavCom bleiben Tankeraufgaben.
- Tanker: Statusabfrage am Brückenrechner (Ebene 2, 94,87) → 363 = 1. Badger (fcbadger) leitet den Shi-Treibstoff um
  (Node033 → Node034a, nach einem Tag Node035: 363 | 8, +5000 XP), will aber erst seine Freundin Suze zurück
  (Ebene 1, 54,67). Die NavCom-Teile nimmt nur der Rechner auf Feld 13916 (Ebene 0, 116,69, fstnkcmp `use_obj_on_p_proc`),
  erreichbar nur über die Leiter (124,83) von Ebene 1.
- **Ebene 1 des Tankers: 16 Aliens, Zentauren, Floater (~2500 HP).** Sobald Ada auftaucht, tritt die ganze Ebene in den
  Kampf ein. Mit dem Sturmgewehr (95 %, ~43 Schaden pro Feuerstoß, ein Feuerstoß pro Runde) und 11–16 Stimpaks verliert Ada
  jeden Versuch (fünf Tode, mit und ohne Goris, über Treppe und Leiter, mit Rückzug und Ruhe). Goris fällt dabei.
- Geprüft und CE-treu (kein Bug): (1) Ankunft per Leiter auf (84,105) steht auf einer NO_BLOCK-Wand ohne SHOOT_THRU —
  CE `_make_straight_path_func` prüft das Startfeld, `_obj_shoot_blocking_at` meldet die Wand: „Your aim is blocked“ auch
  auf angrenzende Gegner. (2) Kill-XP erst am Kampfende (combat.cc `_combat_exps` → `_combat_give_exps`). (3) Inventar im
  Kampf kostet 4 AP. (4) Die Avenger-Minigun ist Big Guns (Ada 10 % → 35 % Trefferchance) — mein Fehlkauf, neu geladen.
- Navarro wurde beim Wiederbesuch feindlich: die Wachen (ccgrdpa `critter_p_proc`) schlagen Alarm, sobald Ada einen
  Begleiter dabeihat (`METARULE_PARTY_COUNT` ≥ 1 — Rekruten kommen allein). Allein (Goris „wait here“) blieb die Basis
  ruhig; aus den Spinden des Quartiermeisters (Ebene 1, ohne Wächter) Plasmagewehr, Kampfschrotflinte, Zellen, Granaten.
  Der Spind in Quincys Raum (77,68) ist bewacht (ciQunWch) → Alarm. Goris bleibt in Navarro (am Tor), denn ihn vor den
  Wachen wieder aufzunehmen löst Alarm aus.
- Beute bei Mai Da Chiang (Red 888 Guns) zu Geld gemacht (Händler hat nur 5998 $); 16 Stimpaks beim Tanker-Händler.
- Reisetode: zweimal starb Ada in Bergbegegnungen (mountn1/mountn2) zwischen SF und Navarro; einmal speicherte der
  Reisehelfer währenddessen einen Spielstand mit toter Ada → **AG144** (behoben, CE main.cc mainLoop).
- **CA246** (behoben): Ein Save während Chris' Funkszene (`game_ui_disable`) lud mit gesperrter Eingabe.
- Neueste Spielstände: r4_188_tanker_ready (Tanker Ebene 0, 363 = 1, Badger-Auftrag, Stufe 11, 82 HP, 3602 $, 16 Stimpaks,
  Small Guns 155 %, Dodger) — der Stand vor den Aliens. r4_170_navarro_done (Navarro ruhig, Goris dabei).

### Stand der Hauptquest
Ohne die Tanker-Aliens kein NavCom (363 Bit 4) und kein Treibstoff über Badger (Bit 8; der Shi-Weg über den Emperor-Rechner
setzt Shi-Zugang voraus) — damit keine Bohrinsel, kein Abspann. Möglichkeiten: (a) anderswo stärker werden (Gecko-Reaktor,
New Reno, Stufen; Toughness, Bonus Rate of Fire ab Stufe 15; 5mm-AP-Munition, eine Small-Guns-Waffe mit mehr Schaden),
(b) Begleiter (Sulik, Marcus, Cyberdog …) mitnehmen, (c) den Lauf hier beenden.

## 16. Agent-API: Hinweise und Waffen-Rangfolge (2026-12-12)

Auf Bitte der Elternsitzung (der User sah schlecht bewaffnete Testfiguren und spät verteilte Level-ups). Die Nummern
AG143/AG144 aus der Bitte waren schon vergeben, daher **AG145** (Hinweise) und **AG146** (Waffen):
- `observe()` beginnt jetzt mit `notices`: Level-up, offene Skillpunkte, Perk, bessere Waffe im Gepäck (Ada und
  Begleiter, ab 25 % besser), Begleiter ohne Munition, Verkauf einer Waffe, die besser ist als die schwächste getragene.
- `dh2agent.weapons(uid?)`: Waffenliste mit Skill und Wert, Schaden, AP je Modus, Reichweite, Munition und einer
  Rangfolge nach erwartetem Schaden pro AP. Gerechnet wird mit dem Skillwert (≤ 95 %) als Trefferchance, dem
  Feuerstoß-Anteil nach CE `_compute_spray` (Mitte, bei nahem Ziel auch die Seitenlinien; ein Getroffener nimmt Kugeln,
  bis eine fehlgeht) und der Schadensformel des Spiels mit Munitionsmultiplikator, -divisor und DR-Modifikator,
  gemittelt über Leder- und Kampfrüstung.
- `activeBarter.put('player', Waffe)` gibt eine Warnung zurück, wenn die Waffe besser ist als die schwächste getragene
  (Teil von AG146; das Verkaufen bleibt erlaubt). Regel für mich: keine Kampfschrotflinte, kein Scharfschützengewehr und
  keine Waffe verkaufen, die besser ist als eine getragene. Lieber einem Begleiter geben.
- Händische Prüfung (Skill 95, 10mm JHP / Schrot / .223 FMJ): 10mm SMG 6.0, Kampfschrotflinte 3.7, .223 Pistol 3.7,
  Scharfschützengewehr 2.9, Jagdgewehr 1.9, Schrotflinte 1.8, 10mm-Pistole 1.2, 9mm Mauser 0.8. Die Kampfschrotflinte
  liegt klar über Pistolen, Jagdgewehr und Schrotflinte, aber unter der 10mm SMG. Nach CE `_compute_spray` trifft ein
  3-Schuss-Stoß auf entferntes Ziel nur mit der Mittelkugel (Mitte = 3/3 = 1, davon eine fürs Hauptziel). Erst aus der
  Nähe laufen die Seitenlinien durchs Ziel (2,8 Treffer). Die 10 Schuss der SMG liefern dagegen 2,8 bzw. 9 Treffer.
  Gegen hohe DT dreht sich das: bei Kampfrüstung bringt 10mm JHP pro Treffer kaum noch Schaden.
- `weapons(uid, {target})` rechnet gegen die DT/DR eines Ziels. Gegen die Tanker-Aliens (DT 6 / DR 40 normal, Feuer
  DT 0 / DR 5): HK P90c mit 10mm JHP 11,9, FN FAL 5,6, H&K G11 5,5, 10mm SMG mit JHP 4,3, H&K CAWS 4,1,
  Sturmgewehr mit 5mm JHP 3,7 (5mm JHP: DR-Modifikator +35, also nur ~4,5 Schaden pro Treffer), 10mm AP und 5mm AP 0.
  Mai Da Chiang hat keine P90c. Gekauft: 10mm SMG + 8 Packungen 10mm JHP, dafür das Plasmagewehr (Energy Weapons 10 %)
  in Zahlung gegeben (keine Verkaufswarnung). Spielstand r4_189_smg (sfchina, SMG in der Hand, 2218 $).
- Fazit Tanker: Auch die beste hier kaufbare Waffe bringt nur ~16 % mehr Schaden gegen die Aliens. Die verlorenen
  Versuche brachen nach ~260 von ~2500 Gegner-HP ab. Erst eine P90c, Bonus Rate of Fire oder deutlich mehr Stufen
  ändern das Bild.

## 17. Stärker werden: HK P90c (2026-12-12)

- Auf Wunsch des Users wird Ada für den Tanker stärker gemacht. `weapons(…, {target: Alien})` zeigt die HK P90c als
  beste erreichbare Waffe. Mai Da Chiangs Tische (figuntbl) und Lao Chous Tische (filaotbl) legen sie beim Nachfüllen
  (alle 2–4 Tage) mit 55 % Wahrscheinlichkeit aus. Ada ruht 5 Tage und betritt Chinatown neu → P90c ×2 auf Tisch 134014.
- **CA247** (behoben): Nach dem Laden stand `i_gun_merchant` auf −1, weil der Kartenskript sfchina erst nach den
  Objektskripten startete. Die Tische öffneten sich darum als Behälter, und Mais Bestand geriet durcheinander.
  CE startet den Kartenskript zuerst (map.cc mapLoad, scripts.cc scriptsExecStartProc).
- **CA248** (behoben): Ein Händler mit leerer Hand behält seine erste Waffe zurück. CE nimmt nur ein Stück
  (`itemRemove(…, 1)`), DH2 nahm den ganzen Stapel, also beide P90c.
- **AG147** (behoben): `save()` speicherte mitten im Handel (r4_191 ist so ein kaputter Stand, nicht benutzen).
- Gekauft: HK P90c für Geld, Sturmgewehr, 17 Packungen 5mm JHP und 2 Plastiksprengstoff. Rangfolge jetzt
  P90c 15,7, SMG 6,0. Spielstand r4_192_p90c (sfchina, 469 $).

## 18. Tanker: Suze, Badger, Fob, NavCom (2026-12-12/13)

- **Suzes Tod ist kein Bug.** Die Aliens im Laderaum (Skript fcmonst, `critter_p_proc`) greifen `i_suze_obj` per
  `attack_complex` an, sobald einer sie sieht. DH2s `aiDangerSource` stimmt mit CE `_ai_danger_source`
  (combat_ai.cc) überein. Abhilfe: schnell zu Suze laufen und nur mit Einzelschüssen feuern, solange sie hinter dem
  Ziel steht (Feuerstöße trafen sie). Spielstände r4_200–209.
- 10mm-AP-Munition (Divisor 2) richtet gegen Aliens (DT 6) praktisch nichts aus, nur JHP taugt. Mehrmals ging die
  Munition aus. Dagegen halfen Käufe bei Mai Da Chiang (r4_201–205), dazu verkauften Sprengstoff, AP und Kleinkram.
- Badger hackt die Shi-Rechner (Treibstoff, 363 Bit 8). Fob am Terminal 155690 (Bit 2, +2000 XP). Die Tür 155663
  öffnet nur ein Timer, und der läuft im Kampf nicht. Ada flieht deshalb über die Treppe nach Ebene 0, der Kampf endet,
  und die Tür geht auf. NavCom eingebaut (Bit 4, +2000 XP) → **363 = 15**. Rechner auf der Brücke „Go“ → encdock.
- Spielstände r4_210–222 (Stufe 14 auf encdock).

## 19. Bohrinsel: Reaktor, Türme, Frank (2026-12-13)

- Weg: encdock → encfite (Frank, Granite und die Patrouille unsichtbar, solange der Reaktor läuft) → encgd (+15000 XP
  beim Betreten; die Treppe nach encpres ist bis zur Reaktorabschaltung zu) → zurück nach encfite → Treppe 159921 →
  encdet (die Ältesten: „zerstöre die Maschine“) → Treppe 165073 → enctrp (Elektroboden qipzltrm, Rechteck
  x 90–120 / y 87–117, alle 10 Ticks 20–40 Schaden; rennend 0–8 Schaden; die Tür 166860 sprengt der G.E.C.K., Skript
  qigeckdr) → Treppe 166938 → encpres → Reaktortreppe 167290 → encrctr.
- **Ausschluss Curling ↔ Murray.** Dr. Curlings Toxin-Pfad (qccurlng Node045, +5000 XP) setzt ALARM = 2. Danach
  redet Murray nicht mehr (qcmurray: ALARM > 0 → nur Float), und den Reaktor zerstört dann nur Explosionsschaden
  (qireactr). Ada hatte keinen Sprengstoff mehr. Gewählt ist darum der Murray-Weg: Reaktor abschalten (qcmurray
  Node006→008→008a→009→009a→011→013, zwei Speech-Würfe ohne Abzug; Speech 82 brauchte je 1–2 Versuche, +12500 XP).
  Der Toxin-Zweig (r4_232–237) ist eine Sackgasse ohne Sprengstoff, verworfen.
- **Granite** (qcgranit) schließt sich nur nach einem Speech-Wurf mit −75 an (Node011a; ein zweiter mit −100). Bei Speech
  82 sind das etwa 7 %. Der Versuch scheiterte, und ich habe ihn nicht wiederholt.
- **Presidential Access Key.** Richardson (encpres) trägt ihn in der Hand. Der erste Weg zum Abspann (r4_239–247) hat
  ihn **gestohlen**, über ein gefälschtes Drop-Ereignis „r0“ auf das Stehlfenster. Das ist **kein CE-Weg**: CE nimmt
  Hand- und Rüstungsgegenstände des Opfers für das ganze Stehlen aus dem Inventar (inventory.cc inventoryOpenLooting,
  `_gIsSteal`), DH2 zeichnete sie nur nicht. → **CA249** (behoben: der Drop verweigert sie). Dazu **AG148**: Die
  Agent-API konnte gar nicht stehlen (kein „Take All“ beim Stehlen, wie CE), daher jetzt `dh2agent.steal(slot)` /
  `plant(slot)` / `lootTake(slot)`, die per Mausereignis ziehen wie die Maus.
- Erster Abspann (mit gestohlenem Schlüssel): Turm-Terminal qiturtrm bei (119,105) auf encfite → Log On → List users →
  Presidential Passkey → Counter Insurgency → Activate (578 TURRET_HELP_PLAYER = 1). Danach Murray, Flucht über
  encpres/encgd aufs Deck. Die sieben Türme (schwere Doppel-Miniguns, qcturret) töteten Frank in vier Runden.
  Ausgang (Karte 136) → encfite `map_exit_p_proc`: FRANK_DEAD 1 → 2, ARROYO_RETURN_GECK = 1, Film 11,
  `endgame_slideshow` → Dias (Arroyo, Vault City, Den …) → Abspann. sfdock setzte FRANK_DEAD = 3. **Der Abspann
  lief.**
- **Legitimer Weg** (ab r4_238): Ada tötet Richardson mit einem Feuerstoß (55 HP, kritisch 116) und nimmt den Schlüssel
  aus der Leiche. Die Roboter im Raum feuerten in zwei Runden nicht. Über die Reaktortreppe nach encrctr (r4_248),
  Terminal (r4_251/252), Murray (r4_253/254), Deck (r4_255). Die Türme verloren aber die nächsten vier Kämpfe gegen
  Frank (er blieb bei 392–786 HP, danach starb Ada). Der Sieg im ersten Abspann war also Glück. Ada (P90c, 10mm JHP)
  macht gegen Frank (DT 20 / DR 70) 0 Schaden.

## 20. Quest-Bilanz (Abgleich mit data/data/quests.txt über QSTAT, Stand nach dem ersten Abspann)

110 Einträge in quests.txt: **31 erledigt**, 12 offen, 67 nie angenommen (Orte nicht oder nur kurz besucht: Redding,
New Reno größtenteils, Sierra-Depot, Militärbasis, Gecko-Rest, San-Francisco-Nebenquests, Raiders, Ghost Farm-Rest …).

Erledigt (GVAR = Wert): Arroyo — Pflanzen 9 = 7, Flint 183 = 3, **G.E.C.K. 480 = 1**, Vic finden 619 = 2.
Den — Vic freikaufen 100 = 2, Annas Medaillon 551 = 2, Fred / Dereks Buch 371 = 3, Moms Essen 450 = 4, Laras vier
Bandenkrieg-Schritte 454 = 11. Klamath — Destille 198 = 5. Modoc — Jonny (beide) 693 = 4, Farrels Nager 110 = 8,
Geisterfarm / Slags / Jo (drei) 631 = 5. Vault City — Joshua 459 = 3. Broken Hills — Luftreiniger repariert 302 = 9,
Vermisste 305 = 9, „Sprengen“ 304 = 8 (durch die Reparatur geschlossen). Vault 15 — Chrissy 473 = 2.
San Francisco — Treibstoff 532, NavCom 533, Fob 534, Suze 536 (je 2), Vertibird-Pläne 565 = 4. Navarro — Fob 512 = 2.

Offen und warum:
- Smoke (191 = 1): im Jagdgebiet zwei Gegner zu stark für Stufe 2, danach nicht zurückgekehrt.
- Smittys Autoteil (550 = 1): den Fuel Cell Controller gibt Skeeter nur gegen den Super-Werkzeugkasten (393 = 1), und
  den hat Valerie in Vault City nicht herausgegeben (Abschnitt 10). Ohne Auto zu Fuß gereist.
- Smiley (197 = 1), Rattengott (390 = 1), Brahmin bewachen (182 = 1): Klamath zurückgestellt; die Weide erreicht man
  nur über Torrs ersten Dialog (Abschnitt 4).
- Cornelius' Uhr (106 = 4): liegt hinter Geröll, das nur Sprengstoff räumt (miShtRks).
- Pflug für Mr. Smith (80 = 4): Harry wollte 800 $.
- Gecko-Kraftwerk (82 = 5, Vault City und Gecko): Regler gefunden, aber die Reparatur nicht abgeschlossen.
- Super-Werkzeugkasten (393 = 1), Woody (616 = 1): nicht weiterverfolgt.
- Vault-13-Rechner (487 = 1): 3000 $ fehlten, der Tresor in Vault City braucht ST 8 (Abschnitt 13).

Ausschlüsse (gewählt / verworfen): Guard vs. Rustle the brahmin (bewachen); Broken Hills reparieren vs. sprengen
(reparieren); Lynettes Kraftwerk-Sabotage vs. Reparatur (Reparatur geplant); Murray-Abschaltung vs. Curlings Toxin
(Murray, weil ohne Sprengstoff nur dieser Weg den Reaktor stoppt).

## 21. Legitimer Endkampf: 15 Versuche, kein Sieg (2026-12-13)

- Ab r4_255_encgd_legit (Schlüssel aus Richardsons Leiche, Türme auf Adas Seite, Reaktor aus) liefen 15 Kämpfe auf
  encfite. Ada wartete jeweils ab, die Türme schossen auf Frank. In allen 15 waren am Ende die Türme zerstört, Frank
  hatte noch 240–786 HP (Median ~600, drei knappe: 343, 257, 240). Ada kann Frank nicht verletzen (P90c mit 10mm JHP
  gegen DT 20 / DR 70; gezielt auf die Augen auf 43 Felder außer Reichweite).
- **Beobachtung zum Zufall:** Zwei Versuche mit gleichen Aktionen endeten identisch (Frank 498 HP). Ursache ist
  `[dh2] record_actions=1`: Der Rekorder setzt den Zufallsgenerator bei jeder Aktion neu, und Laden plus gleiche
  Aktionen ergibt denselben Kampf. In CE läuft der Generator nach dem Laden weiter. Für Spieler, die neu laden, ist das
  eine spürbare Abweichung (dokumentierte DH2-Entscheidung; `record_actions=0` = CE). Danach habe ich die Schritte
  vor dem Ausgang variiert.
- Ergebnis: Der Abspann (Abschnitt 19) wurde **einmal erreicht, mit einem gestohlenen Schlüssel**, also über einen
  Schritt, den es in CE nicht gibt (CA249). Auf dem legitimen Weg sind Reaktor (Murray) und Türme (Terminal) erledigt,
  Frank aber noch nicht besiegt. Stärker machen würde Ada nur eine Waffe gegen DT 20: Energiewaffen (Plasma, Gauss)
  mit Skillpunkten in Energy Weapons, Granite per Speech (−75), oder weitere Würfelversuche ab r4_255.
- Spielstände: r4_238 (vor Richardson), r4_248_key_legit, r4_249/253 (bei Murray), r4_250/254 (Reaktor aus),
  r4_251/252 (Terminal), **r4_255_encgd_legit** (Start des Endkampfs). r4_239–247 sind der Zweig mit dem gestohlenen
  Schlüssel.

## 22. Legitimer Sieg über Frank: Granite + Türme (2026-12-13)

- **Stärker werden:** Ada hatte ab Stufe 15 einen offenen Level-up (20 Skillpunkte, ein Perk). Perk **Speaker**
  (+20 % Speech), alle 20 Punkte in Speech (getaggt): Speech 82 → **122**. Granites Würfe (qcgranit Node011a −75,
  Node013a −100) gelingen damit zu ~47 % bzw. ~22 % statt ~7 % / 0 %.
- **Warum die 15 Kämpfe verloren gingen:** Granite und seine drei Soldaten (qcepsqad: Turbo-Plasmagewehr,
  Gauss-Pistole, Gatling-Laser; Granite: Pulsgewehr) werden sichtbar, sobald der Reaktor aus ist, und stehen ohne
  Granites Beitritt in Team 192. Sie haben die Türme zerstört, nicht Frank.
- **Reihenfolge, die funktioniert:** r4_254 (Türme aktiviert, Reaktor aus) → Level-up → encpres → encgd (r4_262) →
  Deck. Die Türme greifen erst beim zehnten eigenen `critter_p_proc` an (qcturret, `countdown == 10`), und CE führt pro
  Schleifendurchlauf nur **ein** Critter-Skript aus (scripts.cc `_script_chk_critters`; DH2 gameTick.ts ebenso). In
  diesem Fenster spricht Ada Granite an (er steht 5 Felder vom Eingang). Im Kampf ginge das nicht: CE
  game_dialog.cc `gameDialogEnter` bricht bei `isInCombat()` ab, DH2 ebenso.
- **Haken:** Granites Soldaten wechseln erst bei ihrem nächsten `critter_p_proc` auf Team 0 (qcepsqad), und im
  Kampf läuft der nicht. Beginnt der Kampf zu früh, bleibt ein Soldat in Team 192. Ein Versuch mit 3 von 4 in Team 0
  endete mit Frank bei ≤ 148 HP und Adas Tod. Die Schleife `ENDLOOP` (agent_saves/r4_endfight.js, nicht im Repo)
  variiert den ersten Schritt, bis alle vier in Team 0 sind (Versuch 2: Speech-Wurf gescheitert; Versuch 3: alle vier
  in Team 0). Ada weicht Frank aus (Fluchtfelder am Eingang), die Türme und der Trupp schießen.
- **Ergebnis:** Die Türme fielen, Granites Trupp tötete Frank (FRANK_DEAD 499 = 1). Sein `destroy_p_proc` (qcfrank)
  blendet ihn aus und setzt seine Leiche hin: Oberkörper PID 0x10001E3 (`mabos2aa`, 1 HP, Skript qcfrank) und Beine
  (`bosslegs`). Mein Kampfskript suchte „Frank Horrigan“ per Name und fand die Leiche, daher „Frank bei 1 HP, Kampf
  vorbei“. Ich habe die Leiche mit einem Feuerstoß getötet und damit ihre Szene abgeschnitten. Nachgeprüft ab
  r4_263: Geht Ada in Sichtweite, startet die Leiche ihre Sterberede (Node002, „You (cough) …“), nimmt danach 2
  Schaden (`critter_dmg`) und fällt (ANIM_FALL_BACK, `mabos2ba`), wie im CE-Skript. **Kein Bug.** Ausgang (Karte 136)
  → sfdock, FRANK_DEAD = 3, ARROYO_RETURN_GECK 480 = 1, Enddias. GRANITE_JOINED 432 = 1, TURRET_HELP 578 = 1,
  REACTOR 435 = 1. **Der Abspann ist damit auf einem CE-Weg erreicht** (Schlüssel aus Richardsons Leiche, Reaktor
  durch Murray, Türme per Terminal, Granite per Speech).
- Granite (+1500 XP, Karma +25) zählt als weitere erledigte Bohrinsel-Aufgabe.
- **Charakterbildschirm, nachgeprüft:** Mit einem offenen Perk öffnet DH2 den Perk-Dialog sofort, wie CE
  (character_editor.cc `characterEditorUpdateLevel` → `perkDialogShow`). Sein Overlay deckt den ganzen Bildschirm
  ab. Mein Helfer klickte die Skill-Knöpfe per Skript darunter an, daher „Not enough skill points available“. Ein
  Spieler kommt da nicht hin, also **kein Spielfehler**. Die Agent-API zeigte den Dialog aber nicht an. → **AG149**:
  `observe().perkDialog` listet die Perks, `dh2agent.pickPerk(name)` wählt einen.
- Spielstände: r4_256/257/258/259/260 (Zweig ohne Türme: Granite tritt bei, aber Franks Dialog verriegelt die Tür
  80,96 (qcfrank `talk_p_proc`, `obj_lock` auf 19280) und ohne Terminal stehen die Türme auf Franks Seite),
  r4_261 (Türme + Speech 122), **r4_262_encgd_turrets_speech** (Start des Siegs), r4_263_frank_1hp,
  **r4_264_frank_dead_legit**.

## 23. Nebenquests vor dem Tanker: Start und Hindernisse (2026-12-13)

- Ausgangsstand **r4_218_china2** (Chinatown, vor dem Tanker; r4_265_sq_start ist derselbe Stand): Stufe ~14,
  323 $, P90c mit 24 + 96 Schuss 10mm AP, 4 Stimpaks, 1 Plastiksprengstoff (für Cornelius' Geröll). r4_219 hatte
  stattdessen 5 Schachteln JHP und keinen Sprengstoff.
- Ada trägt **Advanced Power Armor** (AC 45; r4_190, r4_218 und r4_255 geprüft über `player.armor`; eine erste
  Abfrage über eine falsche Eigenschaft hatte „keine Rüstung“ ergeben). Auf der Reise SF → Den starb sie trotzdem
  zweimal: einmal gegen fünf Söldner, einmal gegen sechs Geckos, jeweils mit leeren Stimpaks.
- Kaufen geht kaum: Bei Mai Da Chiang (Red 888 Guns, fcgunmer) kostet ein Plastiksprengstoff 2802 $, eine Schachtel
  10mm AP 329 $. Die Rüstungen auf dem Tisch bei (60,132) gehören nicht zu seinem Handelsbestand (fcgunmer tauscht nur
  mit seinem Spind, `i_table_swap`). Lao Chou hat Power Armor, Tesla Armor und Metal Armor Mk II, redete aber nicht.
- Auf der Weltkarte speichert DH2 wie CE nicht („cannot save on the world map (CE)“). Ein Neuladen nach einer
  schlechten Begegnung geht deshalb bis zum letzten Speicherplatz auf einer Begegnungskarte zurück, oft bis
  Chinatown. Die Reiseschleife (agent_saves/r4_travel2.js, nicht im Repo) flieht inzwischen von gefährlichen
  Begegnungen ohne Kampf, rastet bei wenig HP (`rest('healed')`) und speichert nur ohne verbliebene Gegner.

## 24. Nebenquest-Runde: Klamath, Den, Modoc, Vault City, Gecko, Redding (2026-12-13)

Ab r4_265_sq_start (Chinatown, vor dem Tanker). Die Spielstände dieser Runde heißen `r4_r4_266…r4_r4_302`
(`H.save` setzt selbst „r4_“ davor).

Erledigt:
- **Woody** (Den, Ananias' Keller in denbus1): befreit, +1000 XP, GVAR 616 = 3. Percy (Gecko-Schrottplatz) dankt
  dafür (Anti-Strahlungs-Kiste).
- **Smiley** (klatoxcv Ebene 1): gerettet, +1000 XP; Ardin dankt (Antwort „No thanks is necessary“).
- **Rattengott** (klaratcv, Luke in klamall bei 90,53, Leiter auf Ebene 2): getötet, GVAR 390 = 2. Mit den Fäusten
  (rechte Hand leer, `key('b')`), um Munition zu sparen.
- **Cornelius' Uhr / Fehde** (Modoc): Sprengstoff am Geröll im Plumpsklo-Schacht scharf gemacht, über die Leiter
  (miladder setzt Bit 16777216) hinaus. Die Explosion beim Verlassen der Karte (queue.cc `_queue_explode_exit`, DH2
  Obj.ts scheduleExplosion) räumt das Geröll, +500 XP. Uhr (PID 257) Farrel gegeben → Fehde friedlich gelöst,
  +1500 XP.
- **Gecko-Kraftwerk** (GVAR 82 = 9, +4250 XP, Stufe 14): Die Reihenfolge ist fest: zuerst McClure (vcmclure Node045,
  82 = 6), sonst gibt Randal das Teil nicht (vcrandal Node023/024). Festus (gcfestus) braucht drei Speech-Würfe
  hintereinander (Node950/954/956). Ein Fehlwurf (Node026 → LVAR_Festus 4) **beendet den Weg für immer**
  (Node027 setzt 5, danach fehlt die Teil-Option). Also vor Festus speichern (r4_292) und bei Fehlwurf neu laden.
- **Bürgerschaft Vault City** (GVAR 79 = 4, 81 = 1): McClure Node046 nach dem Kraftwerk. Danach handelt Randal.
- **Valeries Werkzeug** (+250 XP): Schraubenschlüssel (PID 384) + Multitool (PID 75) → nach zwei Tagen
  Super-Werkzeugkasten (308). Multitool gekauft bei Darrow (549 $, bezahlt mit 3 Rad-X). Den Schraubenschlüssel gibt es
  in Vault City nicht mehr: Curtis (vccurtis) verrät das Versteck unter den Felsen nur per Float, und er ist mit seiner
  Familie fort (Joshua 459 = 3 → `map_enter_p_proc` blendet ihn aus). Der Schraubenschlüssel im Vault (vctyvlt Ebene 1)
  liegt hinter der Tür 160528 mit Lockpick −50 (vivltdr2 Unlock_Lock); bei Lockpick 35 aussichtslos. Gefunden in
  Redding: Spind 168906 im Mineneingang (redment, 113,75, ohne Skript).
- **Skeeters Teil** (Gecko-Schrottplatz): Super-Werkzeugkasten → Brennstoffzellen-Regler (PID 253).

Offen und warum:
- **Auto** (Smitty, Den): kennt den Regler, verlangt aber fest 2000 $ (dcsmitty `item_caps_total >= 2000`). Ada hat
  151 $. Selbst alle Stimpaks und RadAway verkauft ergäben weniger, und vor der Bohrinsel will ich die Heilmittel behalten.
- Pflug (Harry 600–800 $), Vault-13-Rechner (3000 $): ebenfalls Geld.
- **Smoke**: verloren. Arroyo ist schon zerstört (Karte ardead), Nagor und sein Garten sind weg.
- Becky: Auftrag schon erledigt (371 = 3); Maggies Brennerei (101 = 1) nicht verfolgt.
- Brahmin bewachen (182): nur über Torrs ersten Dialog, verpasst.

Beobachtungen (keine Bugs, CE-treu):
- Nach Einbruch der Dunkelheit lässt der Wächter Fremde nicht in die Innenstadt; tagsüber durchsucht er sie
  (Tagespass). In der Stadt kann man nicht rasten („You cannot rest at this location!“), auf der Weltkarte schon.
- Die Flucht vor sechs Maulwurfsratten scheiterte. Die Reiseschleife lud darauf den alten Reisespielstand `r4_trav`
  aus einer früheren Phase. Merke: `H.save('trav')` vor jeder Reise erneuern.
- Ada brauchte für 13 Felder einmal 33 s, weil eine vorige Hintergrundschleife (`H.bg`) noch `goto` aufrief. Zwei
  Schleifen nicht überlappen lassen.

Werkzeug: **AG150** `dh2agent.loadout()` / `prices()` (Abschnitt-übergreifend nützlich: Darrows und Randals Preise
standen sofort im Katalog).

## 25. Bohrinsel nach der Nebenquest-Runde: Abspann erneut erreicht (2026-12-13)

Weg (alles CE-Wege, Spielstände r4_r4_313 … 321):
- **Richardson** (encpres): von (85,70) zwei Feuerstöße im ersten Zug, damit fällt er, bevor die Wachroboter zum Zug
  kommen (von 87,70 überlebte er mit 2 HP und floh). Schlüssel aus der Leiche (im Kampf, 2 AP übrig). Danach
  rundenweise zur Reaktortreppe (32 Schritte über die Tür 92,76). Die Treppe braucht mehr als 2 AP, also im nächsten
  Zug benutzen.
- **Murray** (encrctr): beide Speech-Würfe gelungen, Reaktor aus (435 = 1), 10-Minuten-Countdown.
- **Türme**: Das Terminal auf encrctr und das auf encgd melden „Security link offline on this level“. Nur das Terminal
  auf dem Deck (encfite 119,105) schaltet sie um (578 = 1). Vor der Reaktor-Abschaltung bleibt die Druckschotttür in
  encpres (qibstdr2, 111,125) zu („You see no way in which to open the door“), deshalb führt der Weg zum Deck dann
  über enctrp → encdet → encfite und zurück.
- **Granite** (encfite): 50 Versuche mit der Schleife aus §22 brachten nur selten alle vier Soldaten in Team 0. Die
  Ursachen, gemessen:
  1. Die Türme schießen bei ihrem zehnten eigenen `critter_p_proc` (qcturret `countdown`, eine Skriptvariable, die bei
     jedem Kartenbetreten neu bei 0 beginnt, wie CE die Programme neu lädt). Das ist rund eine Sekunde nach der Ankunft.
  2. `dh2agent.talkTo` lief erst per `goto` zu Granite. CE redet unter 9 Feldern mit freier Linie ohne Laufen
     (actions.cc `actionTalk`), so auch DH2s Klick (`approachToTalk`). → **AG151** behoben.
  3. Frank sieht die Zeile y = 98 ab x = 68 (gemessen mit `obj_can_see_obj` für jedes Feld). Steht Ada nach Granites
     Dialog dort, spricht Frank sie an (qcfrank `talk_p_proc`), **verriegelt die Tür 80,96** und wird feindlich. Dann
     kommt der Trupp nicht zu ihm: Patt, Frank bei 171 HP hinter der Tür, und der Countdown läuft ab.
- **Lösung, deterministisch:** Ada läuft über (69,96) (für Frank unsichtbar) und redet mit Granite (`use`), sodass Frank
  sie nicht sieht. Granite tritt bei (432 = 1). Fangen die Türme den Kampf an, bevor alle Soldaten ihren
  `critter_p_proc` hatten, flieht Ada über das Ausgangsgitter nach encgd (51–52,99, zwei Kampfzüge) und kommt zurück:
  Die Turm-Zähler beginnen wieder bei 0, die Soldaten wechseln bei ihrem ersten Lauf auf Team 0 (qcepsqad), Frank sieht
  Ada am Eingang (67,97) nicht. Ergebnis beim ersten Betreten: Team 0,0,0,0, Tür offen, Türme beginnen den Kampf.
- **Kampf:** Frank 999 → 839 → 398 → 270 → 166 → 65 → tot. Ada wich aus (HP 52 → 72 mit einem Stimpak), ein Soldat
  fiel. FRANK_DEAD 499 = 1. Ausgang (Karte 136) → sfdock, FRANK_DEAD = 3, ARROYO_RETURN_GECK 480 = 1, Enddias.
- Merke: Granite und die Türme lassen kaum Zeit. Vor dem Deck speichern (r4_r4_319), nach Granites Beitritt außerhalb
  des Kampfs noch einmal (r4_r4_320).

Quest-Bilanz (QSTAT gegen quests.txt, nach diesem Abspann): **39 von 110 erledigt** (§20: 31). Neu: Smiley 197 = 3,
Rattengott 390 = 2, Cornelius' Uhr für Farrel 106 = 8, Gecko-Kraftwerk 82 = 9 (Vault City und Gecko), Valeries Werkzeug
493 = 2, Skeeters Super-Werkzeugkasten 393 = 2, Woody 616 = 4. Offen: Smoke (191, verloren), Smittys Autoteil (550,
2000 $), Brahmin bewachen (182, nur über Torrs ersten Dialog), Pflug (80, 600–800 $), Vault-13-Rechner (487, 3000 $).
Nie angenommen: New Reno, NCR, Redding, Vault 13 und der größte Teil von San Francisco (Hauptquest zuerst gespielt).

Fehler in diesem Abschnitt:
- **CA250** (§24): Badgers Hinrichtungsszene sperrte die Eingabe; reg_anim mit einem Sterbe-Ende ist nicht mehr busy.
- **CA251**: Charakterbildschirm zeigte AC und DR ohne die Rüstung (15 / 0 % statt 45 / 55 %).
- **AG151**: `talkTo` läuft unter 9 Feldern nicht mehr erst hin.
- Die Seite wurde dreimal von außen neu geladen (nicht von mir). Hintergrundschleifen gehen dabei verloren. Merke: alles
  Wichtige in localStorage protokollieren; eine Schleife nur zwischen zwei Versuchen anhalten und auf ihr Ende warten,
  bevor man selbst steuert (einmal lief eine angehaltene Schleife weiter und lud einen Spielstand unter mir).

## 26. Nach dem Abspann: New Reno, Redding, NCR vom Stand vor dem Tanker (2026-12-13/14)

Nach dem Ende (§25) bieten die NPCs nur noch Sonderdialoge an (z. B. das Filmangebot der Corsicans). Die Nebenquests
sind daher vom Stand vor dem Tanker gespielt: `r4_r4_304_sfdock` (FALLOUT_2 494 = 7, Level 14).

**New Reno** (Mordino, dann Salvatore):
- Mordino: Ramirez' Lieferung (354 = 3), Tribut der Corsicans (355 = 3).
- Salvatore: Lloyd gestellt und seine 1000 $ abgeliefert (312 = 4); Lloyds Geld lag im Fußschrank auf Ebene 1 (Leiter
  bei 36,68). Renescos Tribut über den Rabatt-Weg (316 = 7) und das Wachen-Geschäft bei newrvb (313 = 3). Ada wird
  Salvatores Made Man („Whisper“) und bekommt von Mason eine Laserpistole.
- Ausgeschlossen: Salvatore töten für Big Jesus (356, widerspricht dem Salvatore-Weg); Eldridges Laserpistolen-Auftrag
  (549, nur für Nicht-Salvatore-Made-Men); die Familie Wright. Orville greift Made Men anderer Familien an (ncOrvill
  `critter_p_proc`), auch nach Keiths Erlaubnis. Die Made-Man-Angebote der Familien schließen sich gegenseitig aus.
- Vanilla-Eigenheit: Masons „komm später wieder“ endet immer mit „zu spät“, weil das Skript LVAR_Guard_Counter nur
  setzt, wenn er schon ≠ 0 ist. Also gleich „sofort bereit“ wählen.

**Redding:**
- Witwe Rooney: Ada zahlt ihr die 120 $ Miete.
- Kneipenschlägerei (380 = 3): Bette und Caminetto ins Gefängnis.
- Hakeswill wegen des zerschnittenen Mädchens zum Sheriff gebracht (292 = 3).
- Frog Morton (385) bleibt offen. In Redding gibt es kein 10mm (Lou, Doc Johnson). Seine zehn Schläger bleiben im
  Bergwerk stehen, und die Schusslinie ist meist blockiert. Mit 92 Schuss ist der Kampf nicht zu gewinnen.
- Excavator-Chip (332) nicht begonnen.

**NCR:**
- Munition bei Duppo gekauft (4 × 10mm AP, 1230 $; Barter 22 %).
- Brahmin-Treck nach Redding (481 = 2): 2000 $ plus 1000 $ Bonus, weil kein Rind verloren ging. Der Treck hatte zwei
  Kämpfe; Marodeure, Todeskrallen. Gezielte Augenschüsse (`attack(uid, {mode:'called', region:'eyes'})`) knacken die
  Rüstung, Feuerstöße machen 1 Schaden.
- In einer verworfenen Fassung des Trecks traf ein Feuerstoß die Wachen einer fremden Karawane; Ada starb.
- Dr. Henrys Serum angenommen (237 = 1). In der verworfenen Fassung an einem Nightkin gespritzt (237 = 2), danach
  offen; der nächste Supermutant ist in Broken Hills.
- Hubologen-Brief für AHS-9 (485 = 1) über Speech 65 + INT 8. AHS-9 steht nur auf sfelronb. Dessen Eingang
  (city.txt Area 14 entrance_5) ist „Off“, und ich finde kein Skript (METARULE3_MARK_MAP_ENTRANCE 104) und kein
  Ausgangsgitter, das ihn öffnet. Offen; prüfen, ob das in CE genauso ist.
- Ausgelassen: Merk (482/486) ist nur nachts da; Gunthers und Tandis Tür (169) bleibt verschlossen; Vortis / die
  Sklaven (195/502) und Westin (500/483) nicht begonnen.
- **Auffälligkeit, nicht geklärt:** Im Stand `r4_r4_347_ncr2` greift die NCR-Polizei (Team 80, sccop LVAR_Hostile = 2)
  an, sobald Ada von Dr. Henry nach Norden geht, auch ohne Waffe in der Hand. GVAR_NCR_GEN_FLAGS 438 ist 0, und
  `i_locker_tamper` ist auf dem Kartenskript nicht gesetzt (Export bei `map_enter`, nach dem Laden leer?). Der
  Torwächter (scgtegrd) schießt dagegen nach Vanilla-Regel auf jeden, der bewaffnet durchs Tor geht (Waffe vorher
  wegstecken: `unwield('both')`). → Folgeaufgabe.

**Den:** Smitty verkauft den Highwayman für 2000 $ mit dem Fuel Cell Controller (550 = 2).

**Level 15:** Bonus Rate of Fire (gezielter Schuss 4 AP); Small Guns Basis 65.

Quest-Bilanz (QSTAT, Stand `r4_r4_350_sf_after`): **47 von 110 erledigt** (§25: 39; dieser Strang hat das Ende noch
nicht wieder erreicht). Offen: 191, 480 (GECK für Arroyo, nach der Bohrinsel), 182, 80, 356, 237, 485, 487, 385.

Fehler in diesem Abschnitt:
- **CA253**: Der Klick-Blocker nach dem Ziehen eines Gegenstands blieb liegen und schluckte im
  Wie-viele-Kasten das „Alle“ (es wurde nur 1 bewegt).
- **AG152**: Nach dem Autokauf reist der Kofferraum als Party-Mitglied mit (wie in CE). `observe()` warf
  `m.getStat is not a function`; Party-Liste, Party-Loadout, Waffenhinweise und die Rast-Prüfung nehmen jetzt nur Critter.
- Kein Weltkarten-Speichern (CE): Die Reise in Etappen ohne Zwischenstand. Zwischen Redding und San Francisco (um
  610,847) zwei Mal Zentauren-/Floater-Rudel; die Westroute über x = 475 lief ohne Kampf.

## 27. Weitere Nebenquests: San Francisco, Navarro, Vault City, Gecko, Broken Hills (2026-12-14)

Vom Stand `r4_r4_352_ahs9` (vor dem Tanker-Start, Stufe 15). Spielstände `r4_r4_357` … `r4_r4_379`.

**Korrektur zu §26:** Die Basis sfelronb ist erreichbar, auch wenn city.txt den Eingang „Off“ führt: über das Objekt
bei (106,132) im Shuttle-Bereich sfshutl1 (destinationMap 140); zurück über (163,117).

**San Francisco:**
- Brief an AHS-9 (485 = 2), Ada tritt den Hubologen bei (366 = 8), Pläne an Rocketman/Harry (561 = 2, +5000 XP).
- Chips Milz (367 = 8): Lao Chou → Dr. Wong („He needs it to survive“) → Chip → Dr. Fung (umsonst dank Doc
  Holliday) → Chip. Eine Dialogschleife setzte 367 von 7 auf 1 zurück; Chips CheckLoad setzt nach einem Tag 367 = 8,
  also 30 h rasten und den Tanker neu betreten.
- Ausschlüsse (vanilla): Dr. Fung behandelt keine Hubologen (fcdrfung Node033 bei 366 ≥ 8), deshalb die Milz **vor**
  dem Beitritt. Hubologen-Treibstoff (535) nur, solange der Tanker nicht betankt ist (GVAR_SAN_FRAN_TANKER & 8).
  AHS-7 gibt „Kill the Shi Emperor“ (559) statt Badgers Auftrag, wenn BADGER (447) gesetzt ist (fcoz7 Node2026);
  559 nicht verfolgt (macht Shi und Chinatown feindlich). Lo Pan/Dragon (537/538, Unarmed 58) und Crockett (539,
  braucht einfache Power Armor PID 3) ausgelassen.

**Navarro:** Basis zu: Chris bietet keine Rekrutierung mehr (Hauptquest schon weiter), Tür 126114 (101,117) mit
Lockpick 35 nicht zu öffnen. Xarn (554) und K9 (513) offen. Goris steht in Navarro auf Ebene 2.

**Vault City:**
- Pflug (80 = 6): bei Harry für 800 $ gekauft, Mr. Smith gibt eine Desert Eagle.
- Stark (529 = 4): die acht Weltkartenpunkte um Gecko abgefahren (+350 XP, 300 $), „NCR schon erledigt“ (+750 XP,
  500 $, Bewegungsmelder).
- Moore (321 = 1): Koffer angenommen. Thomas Moore ist zwischen 2 und 7 Uhr unsichtbar (vcmoore `map_enter_p_proc`),
  beim Betreten wird das geprüft, und die Spielzeit steht still, solange Ada nichts tut: eine kurze Weltkartenfahrt
  bringt den Tag. **Ausgeschlossen:** Bishop greift jeden Made Man einer anderen Familie an (ncbishop Node001,
  NEW_RENO_MADE_MAN 230 = 101), und Lynettes Enttarnung braucht die Lieferung (321 == 2). Neu geladen vor New Reno.
- Lydia (497 = 1): angenommen, aber 10 Bier + 10 Schnaps sind kaum zu kaufen (jeder Händler 1–6 Flaschen, die großen
  Vorräte liegen in Spinden der Familien), Belohnung 250 XP + 300 $. Nicht verfolgt.

**Gecko:** Festus gibt „Optimize the powerplant“ (397 = 1), aber die Daten-Diskette erzeugt er nur bei
GECKO_PLANT 82 = 12 (Vault-City-Weg); dieser Stand hat 9 (Gecko-Weg). Nicht abschließbar.

**Broken Hills:** Eric (542 = 6): Auftrag angenommen (Node009 → Node010, 542 = 3), am Kraftwerkspult (broken1
142,73) Science −30 gelungen (+1000 XP), Belohnung Buffout. Francis' Armdrücken (306): ST×EN 90 gegen Adas höchstens
~85 auch mit Buffout, ausgelassen.

**Vault 13 (487):** Das Sprachmodul (PID 356) verkauft nur Eldridge (New Reno, newr3): 3000 $, Feilschen auf 1500 $ nur
mit CH > 8 oder kritischem Barter-Erfolg, sonst 2500 $ (nceldrid Node980). Eldridge hat kein Bargeld zum Ankauf;
Renesco zahlte 362 $ für RadAway und Buffout (1632 $ gesamt). Zu teuer, ausgelassen.

**Bohrinsel, dritter Anlauf (abgebrochen):** Stufe 17, 20 Punkte in Speech (82 → 112). Reihenfolge, die nötig ist:
Turm-Terminal (encfite 119,105) braucht den **Presidential Access Key** (qiturtrm Node021a) und muss **vor** der
Reaktorabschaltung bedient werden: Nach der Abschaltung schließt qibstdr1 (encpres → enctrp) und Frank spricht Ada an,
sobald er sie sieht (qcfrank `critter_p_proc`, REACTOR == 1); vom Eingang aus führt jeder Weg zum Terminal durch
Franks Blickfeld (Tür 80,96). Richardson fiel in zwei Zügen (P90c-Feuerstöße von 87,72), der Schlüssel liegt in seiner
Leiche (mit `use` öffnen; `lootAll` drückt nur „Alle nehmen“). Danach töteten die Wachen Ada zweimal (rund 70 Schaden
pro Runde): einmal beim Abwarten der Runden, einmal, weil `goto` im Kampf zu einem Feld außer Reichweite stehen bleibt.
Den Abspann hat dieser Lauf schon zweimal erreicht (§19, §25), daher abgebrochen. Stand: `r4_r4_371_encdock`.

Werkzeug-Notizen: `route(uid)` und `goto(x, y)` nehmen keine Objekte `{x, y}`; der „no route“-Befund aus sfelronb war ein
Aufruffehler, kein Bug. `canSee(x, y, uid)` prüft Felder vorab (Franks Blickfeld). Die SKILLUP-Hilfe trifft den
Done-Knopf bei schmalem Fenster nicht (Done bei 456,453 relativ zum Charakterbild).

Quest-Bilanz (QSTAT auf `r4_r4_371_encdock`): **54 von 110 erledigt** (§26: 47). Offen angenommen: Smoke (191),
GECK (480, Hauptquest), Brahmin (182), Moore (321), Lydia (497), Gecko optimieren (397), Salvatore töten (356),
Mutagen-Serum (237), Vault-13-Rechner (487), Frog Morton (385), Shi-Kaiser (559), Hubologen-Treibstoff (535).

## 28. Neuer Zweig ab `r4_r4_332_transaction_pre`: Familie Wright statt Salvatore (2026-12-15)

Auftrag: Depot, Senatoren und alle New-Reno-Familien. Auf dem alten Zweig (Salvatores Made Man) sperren Orville und
Bishop jeden Made Man einer anderen Familie; in NCR stehen dort vier Polizisten dauerhaft auf feindlich. Deshalb neu
ab dem Stand vor Salvatores Transaktion (Made Man 230 = 0).

**Familienwahl: Wright.** Nur Orville gibt das Sierra Army Depot (343) und Richards Mord (286); der Depot-Abschluss
macht Ada zum Wright-Made-Man (ncorvill Node037 → Node982). Salvatore hätte 313 (Transaktion) und dessen Made Man
gebracht, Wright bringt 286 + 343 + den Depot-Inhalt; Mordinos 356 (Salvatore töten) bleibt zusätzlich offen und passt
zum Wright-Weg (die Salvatores haben Richard vergiftet).

**Richard Wright (286 = 3, DONE):**
- Orvilles Bürotür bewacht Keith: Ohne seine Erlaubnis (WRIGHT_FLAGS 285 Bit 1) warnt der erste Versuch an der Tür
  (`niwridor` `test_use_tamper` → nckeiwri Timer 4, 254 | 512), der zweite macht die ganze Familie feindlich
  (254 | 1, Kinder greifen an) — Vanilla. Keith: „Who are you?“ → „looking for a job“ (Speech-Wurf) → er klopft an.
- Golgatha (Richards Grab, newrgo) ist ein eigenes Weltkartengebiet (Area 30); kein Ausgang aus den Straßenkarten,
  nur Renescos Wegbeschreibung (ncrenesc Node075) oder Lloyd öffnen es; für den Fall nicht nötig.
- Keith nach Richard fragen → „Which room was his?“ (FLAG_2 345 | 512) → Kommode `niwridrs` bei (117,108):
  leere Jet-Dose (+500 XP). Jagged Jimmy J (newr2): Dose zeigen → Radskorpion-Gift (FLAG_1 314 | 2048, +500 XP).
  Renesco (newr3): „Did you sell Jet …“ → „empty Jet canister“ → „radscorpion venom traces“ → … → „Who DID you sell
  it to?“: die Salvatores (FLAG_1 | 64, +1000 XP). Der Zweig über „Jagged Jimmy said to ask you“ endet im Rauswurf.
- Orville: „didn't die of an overdose“ → Dose → „Word is it was the Salvatores“ → 286 = 3, Belohnung, dann der
  Depot-Auftrag (343 = 1, Area 8 bekannt). Saves `r4_383`–`r4_388`.

**Sierra Army Depot (343 = 1, offen):** depolv1 hat sieben `wcturret` (feuern bei Sicht ≤ 17 Felder), die
Eingangstür sprengt die Haubitze (`wihowitz`, Granate PID 430 in der Kiste bei 134,81 hinter der Bunkertür 134,85).
`wspwrdwn` (120,83) schaltet nur den Elektrozaun. Ada hat 72 Schuss 10mm AP, 4 Stimpaks, 1020 $: zu wenig für die
Türme. Eldridge (Barter 22) verlangt 453 $ für eine Granate und hat kein 10mm; Buster (ncrent) auch nicht.

**NCR (unbewaffnet):**
- Merk (ncrent, Rawhide): „Hubologe beseitigen“ angenommen (486 = 1). Abschluss nur durch Elrons Tod
  (scenlone `destroy_p_proc`); Elron = „The Enlightened One“ in ncr1 (86,114) zwischen Polizisten. Offen.
  Skeeters Weg zu Merk (NCR_MERK_WORK 190) braucht seinen „Riesen“-Zweig (Node002), nicht erreicht; Merk gibt den
  Auftrag auch so.
- In ncr1 stehen schon in Save 332 zwei Polizisten (102632, 102642 bei 132–137, 93–94) auf `LVAR_Hostile = 2` — von
  einem bewaffneten Besuch vor 332. sccop setzt den Wert nie zurück (Vanilla): Sie greifen an, sobald sie Ada sehen,
  auch unbewaffnet. Ein Weg außerhalb ihres Blickfelds (mit `canSee` vorab geprüft): Eingang (116,65) → (108,82) →
  (111,86) → (111,92) → (104,92) → (98,93) → (97,101) → (80,108) → (74,114); der Pfadsucher selbst läuft sonst durch
  ihr Blickfeld (102–106, 94–96).
- Elise (ncr1 67,101): Rangers-Test angenommen (502 = 1, ELISE_SEED 262 = 3). Abschluss: ein Terminal am
  Sklavenpferch in ncrent (`siterm`, Science +30 und Lockpick −20) öffnet die Türen (243 | 32). Beim Betreten des
  Pferchs greifen Wächter, Vortis (heilt sich mit Stimpaks), Aufseher und Ratch an; Ada starb nach 14 Runden mit
  leerem Magazin. Vortis' Kartenauftrag (195) ist die Gegenseite und schließt 502 aus — Elise ist der reichere Zweig.
- Duppo (ncr1 132,85), im alten Zweig die 10mm-Quelle, steht genau neben den beiden feindlichen Polizisten.

Stand: `r4_393_ncrent_terms` (ncrent, Elise und Merk angenommen). Bilanz auf diesem Zweig: **43 von 110 erledigt**
(der alte Zweig hatte 54; die Quests von §26/§27 nach 332 fehlen hier noch). Engpass ist Munition: Ohne eine
10mm-Quelle (Duppo, Mai Da Chiang in SF) sind Depot, Sklavenpferch und Bohrinsel nicht zu schaffen.

## 29. Munition aus SF, Sklavenpferch, Ranger, Tandi und Vault 15

- **Munition:** Mai Da Chiang (sfchina) verkaufte 5 Packungen 10mm AP (Save `r4_395_sf_ammo`). Dabei fiel AG153 auf
  (Barter: eine gleiche Kopie auf dem Tisch erzeugte Geld) — behoben in `uiBarter/swap.ts` (ca45607c).
- **Sklavenpferch (ncrent):** Vortis, Aufseher, sechs Wächter mit der P90c getötet; als die 10mm leer war, die Desert
  Eagles und .44-Munition der Leichen genommen. Lenny und Ratch blieben neutral. Mein eigener Kampfhelfer hatte zwei
  Fehler (Zug nicht beendet bei leerem Magazin; Feuerstoß verlangt mit einer Pistole) — kein Spielfehler.
  Terminal (115,88) nach vier Versuchen: „Invalid code sequence“ ist der Fehlwurf, dann 243 | 32. Saves
  `r4_396`–`r4_401`.
- **Elise:** über die unbemerkte Route in ncr1 (nur Polizisten mit `LVAR_Hostile == 2` lösen beim Sehen einen Angriff
  aus, sccop `critter_p_proc`; drei weitere stehen auf 1 und sind harmlos): „You freed the slaves“ → zweimal „Yes“ →
  Rangerin, 502 = 2 (`r4_402_ranger`).
- **Tandi (169):** Feargus lässt nur mit `GVAR_NCR_TANDI_WORK` (168) vor. Dusty (ncr1 88,145) setzt es mit „What's to do
  in this town?“ ohne Bedingung (scdusty Node003); Karl würde bei guter Reaktion stattdessen den 8-Ball-Tipp geben.
  Danach Feargus → Gunther (`do_unlock`) → Tandi: „I have many talents“ → „confident“ → „Excellent“ → „happy to help“.
  Computerteile (PID 377) im Spind bei (96,102) auf Ebene 2 von Vault 15 (Aufzug in v15sent auf 84,81, im Vault
  der zweite Aufzug bei 106,66; die Leiter bei 104,133 führt nach oben). Tandi nahm die Teile, Gunther zahlte
  6000 $ (169 = 2, `r4_414_tandi_done`).
- **Darion (474) nicht geschafft:** Der Spionage-Computer (80,125) steht neben Darion; sein Dialog endet in
  Node998 (`LVAR_Hostile = 2`), und dann greift die ganze Vault an (acht Gegner, Ada bei 43 HP ohne Stimpaks).
  Zurückgeladen; die Teile reichen Tandi. Spionage-Holodisk (476) damit auch offen.
- **Westins Ranch (484/483/500) gesperrt:** ncr1 hat sieben Ausgangsfelder nach ncr3 (161,103–109). Auf jedem liegt eine
  Wand, ein „block“-Feld (pid 0x2000043) oder ein Kraftfeld (pid 0x200060d), und kein Skript entfernt sie. CE blockiert
  dort genauso (`object.cc _obj_blocking_at`), und der Übergang feuert nur, wenn der Spieler auf dem Feld steht
  (`_obj_move_to_tile`). Der Stadteingang „NCR: Westin Ranch“ (city.txt entrance_4) ist `Off`, bis die Karte einmal
  betreten wurde. Offene Frage für die Hauptsitzung: Sind die Sperren in der Original-`ncr1.map` an derselben Stelle,
  oder verschiebt `fomap.py` sie? (Nicht geprüft, Pipeline-Code.)
- **Kein Bug:** Ein Wegpunkt im Osten von ncr1 führte über einen 104-Felder-Umweg und dabei über das ncr2-Ausgangsfeld.

Stand `r4_415_ncr1_east` (Stufe 15, 6000 $, keine Stimpaks): **45 von 110 erledigt**.

## 30. Sierra Army Depot und Made Man der Wrights

- **Einkauf (ncrent):** Buster verkauft kein Stimpak, aber 10mm JHP (7 Packungen) und .44 JHP (9) für 3750 $.
- **Rätselhafter Zustand auf der ersten Reise (nicht reproduziert):** Nach der Brücken-Sonderbegegnung (`rndbridg`,
  +5000 XP) und einem Halt in Broken Hills stand Ada in `desert1` mit allen Quest-GVARs auf 0 (169, 286, 343),
  Area 8 unbekannt, anderer Munition (10mm AP 4, JHP 1) und 121123 XP statt 107313. Die Seite war nicht neu
  geladen (performance.now ≈ 98 min); geschrieben wurden dazwischen nur `r4_trav` (broken2) und ein AUTOSAVE.
  Neu geladen von `r4_416`: dieselbe Reise (andere Begegnungen) mit 500-ms-Überwachung von GVAR 169, XP und
  Munition je Kartenwechsel blieb sauber. Ursache offen — Kandidaten: die Brücke (`ecbridge`) oder ein Ladevorgang
  aus dem Reisehelfer. Für die Hauptsitzung vermerkt, kein Fix.
- **Türme (depolv1):** Eine Sichtkarte (`canSee` + Abstand ≤ 17, wie `wcturret critter_p_proc`) zeigt bei y = 103
  eine durchgehende Wand, deren Lücken je ein Turm bewacht; Schleichen half nicht (das Feld 96,103 liegt genau auf
  Abstand 17). Lösung: den einen Turm (102,89) von dort aus bekämpfen, wo nur er sieht — DR 40, aber mit der P90c
  in zwei Runden zerstört, ohne Treffer gegen Ada (Advanced Power Armor). Später fielen so auch 72,67, 115,59 und
  ein südlicher Turm; die Türme trafen Ada nie.
- **Bunker (134,85):** Schloss nach sechs Versuchen offen. Die Falle löste einmal aus (29 Schaden); in wibnkdor heißt
  `LVAR_Trapped == 0` „Falle scharf“, der erste Traps-Wurf setzte es auf 1, die Meldung „You fail to find any
  traps“ danach bedeutet „keine Falle mehr“. Granate (PID 430) aus der Munitionskiste.
- **Haubitze (71,88):** Granate auf die Haubitze, dann benutzen — „You fire the howitzer at the door, blowing it
  open.“ Den Eingangsturm 115,59 mit der Desert Eagle zerstört, Ausgang 28 → `depolva`: 343 = 2 (depolva
  `map_enter_p_proc`).
- **Orville (newr4 88,118):** „Yes. I managed to get inside and found …“ → Made Man; Spitzname „Sly“. Saves
  `r4_417`–`r4_428`.

Stand `r4_428_made_man` (Stufe 15, Level-up offen): **46 von 110 erledigt**.

## 31. Unterwegs zur Bohrinsel (angefangen)

- Mai Da Chiang: 8 Packungen 10mm AP gegen 2395 $ und zwei Desert Eagles (Händlergeld 6859 → 9254, also genau
  Adas Geld — AG153 hält). Keine Stimpaks in SF Chinatown.
- Tanker (363 = 15): Auf Ebene 1 tauchten wieder Aliens auf (Alien, Tough Alien). Ada gewann mit der P90c,
  verbrauchte dabei die letzten 3 Stimpaks und ruhte sich auf 102 HP aus (`r4_430_tanker_l1`). Die Treppen auf
  Ebene 1 (97,68 / 124,83) führen zurück nach Ebene 0; den Weg zur Brücke (Ebene 2, 94,87) habe ich noch nicht
  gefunden. Ada steht jetzt in einem abgeschlossenen Raum auf Ebene 0 (124,85).
- Auffällig: Nach dem Ausruhen meldet `observe` „LEVEL UP“, aber Stufe und Charakterbildschirm bleiben bei 15 —
  der Hinweis scheint veraltet (noch nicht untersucht).

Stand: **46 von 110 erledigt.** Offen auf diesem Zweig: Bohrinsel und Abspann; Darion und Spionage-Holodisk
(Vault 15); Westins Ranch (Ausgang gesperrt, siehe §29).

### 31a. Der „LEVEL UP“-Hinweis war richtig (kein Spielfehler)

`observe().notices` meldet „LEVEL UP“, solange Stufe > `editorLastLevel` (CE `gCharacterEditorLastLevel`). Mein
SKILLUP-Helfer öffnete den Charakterbildschirm (`characterEditorUpdateLevel` vergibt dann 20 Punkte und den Perk),
traf aber den DONE-Knopf über feste 640×480-Koordinaten — bei 1024×768 lag dort das Nachrichtenfeld — und schloss mit
Escape. Escape ist Abbrechen, und CE stellt dabei auch `gCharacterEditorLastLevel` zurück
(`character_editor.cc characterEditorRestorePlayer`); DH2 tut dasselbe (`uiCharacter/viewer.ts` `cancel`). Ein
zusätzlicher Plus-Klick ergab „Not enough skill points available“. Mit dem DONE-Knopf (`lilredup`, der mittlere der
drei) übernommen: Perk Bonus Rate of Fire, Speech 82 → 112 % (`r4_431_levelup_done`). Behoben ist nur der Helfer
(`agent_saves`, nicht im Repo).

### 31b. Der kaputte Spielstand auf der Reise zum Depot (für die Hauptsitzung)

Genau so, wie es passiert ist (Zeiten UTC, 2026-12-15):
1. `r4_416_ncrent_ammo` (ncrent, 03:59:10) geladener Stand, gesund: GVAR 169 = 2, 343 = 1, Area 8 bekannt, XP 107313,
   Munition 10mm JHP 7 / .44 JHP 11 / .44 FMJ 3, 6195 → 2395 $ nach dem Kauf bei Buster.
2. `EXITTO(-2)` von ncrent → Weltkarte, dann `TRAVEL2({x:923,y:822}, 4)` (Reisehelfer mit bis zu 4 Begegnungen).
3. Sonderbegegnung **`rndbridg`**: Robed Figure (`ECBridge`, uid 215156 bei 106,124), Ada bei 106,125. Log:
   „You encounter: A man guarding a bridge.“ → „You gain 5000 experience points.“ → „You have gone up a level.“
   (Die Fragen beantwortete der Reisehelfer per Dialog-Helfer; den genauen Antwortpfad habe ich nicht protokolliert.)
   Der Reisehelfer hing danach in der Karte; ich setzte `H.stop`.
4. `EXITTO(-2)` aus rndbridg meldete „no reachable exit“, ein zweiter `TRAVEL2` endete mit `stuck: broken2` —
   Ada stand in **Broken Hills (broken2, 144,121)**, Weltkarte 1175,875. Der Reisehelfer speicherte dort zweimal
   **`r4_trav`** (04:01:23 und 04:01:40).
5. `EXITTO(78)` → broken1, `EXITTO(-2)`, `TRAVEL2` → 922,822, `ENTER(0)` → **`desert1`** statt des Depots (Area 8
   unbekannt). Danach schrieb das Spiel **`AUTOSAVE`** (desert1, 04:04:28).
6. Befund in desert1: `GV(169/286/343)` = 0, `QSTAT` zeigt 343 = 0, `areaIsKnown(8)` = false, Stufe 16, XP 121123,
   Munition 10mm AP 4 / 10mm JHP 1 / .44 JHP 1, HP 107. Die Seite war nicht neu geladen (`performance.now` ≈ 5900 s).
Nicht geklärt, wann genau zwischen Schritt 3 und 6 der Zustand umsprang (keine Überwachung lief). Die Wiederholung
derselben Strecke ab `r4_416` (andere Begegnungen: mountn4, mountn1, mountn2, city2) blieb sauber.

### 31c. Ursache von 31b: der Reisehelfer lud einen alten `r4_trav` (kein Spielfehler)

Geklärt am 2026-12-15 aus der IndexedDB (`darkfo`, Origin `localhost:8125`) und dem Reiseprotokoll
`localStorage.dh2_r4_tlog`:
- Das Protokoll hat für die Brücke die Zeile `rndbridg {"bad":true,"hp":400,"names":"Robed Figure","n":1}` und danach
  weder „fled to world map“ noch eine Kampfzeile. `TRAVEL2` (`agent_saves/r4_travel2.js`) wertet jede Karte mit
  Critter außerhalb von Team 0 und Spielerteam als Begegnung; die Robed Figure hat 400 HP, mehr als `TRAVEL_HP`
  (Vorgabe 220, nur `BOOT` setzt 480) → „bad“. `TOWM()` schlug fehl (rndbridg: „no reachable exit“), also lief der
  Zweig `if (b.bad && b.n > 0) { … await dh2agent.load('r4_trav') … }`.
- `dh2agent.load(name)` nimmt den neuesten Save dieses Namens (höchste id). Auf dieser Reise war noch **kein**
  `r4_trav` geschrieben worden (`TRAVEL2` speichert erst nach einer friedlichen Begegnung oder in einer Stadt, nicht
  beim Start auf der Weltkarte). Der neueste war **id 435, broken2, 2026-12-14 18:16 UTC** — vom verworfenen Zweig
  aus §27, also vor dem Neustart ab `r4_r4_332_transaction_pre` (§28).
- id 435 enthält genau den Befund aus 31b: GVAR 169/286/343 = 0, Area 8 nicht in `knownAreas`, Munition 10mm AP 4 /
  10mm JHP 1 / .44 JHP 1. `r4_416` (id 483) hat 169 = 2, 286 = 3, 343 = 1, Area 8 bekannt, 10mm JHP 7 / .44 JHP 11.
  Danach schrieb der Helfer in broken2 id 484 und 485 (`r4_trav`, 04:01:23 / 04:01:40) mit dem alten Stand, und
  `agent_saves/r4_trav.json` wurde damit überschrieben. Die XP der Brücke (+5000) waren echt, gingen aber mit dem Laden
  verloren.
- Der `AUTOSAVE` (desert1, 04:04:28) und die Brücke (`ecbridge`, rndbridg) sind unschuldig; die Seite wurde nicht neu
  geladen, DH2 hat nichts falsch gemacht. Deshalb kein CA-Eintrag.

**So muss der Helfer geändert werden:**
1. Zu Beginn von `TRAVEL2` einen eigenen Checkpoint anlegen (auf der lokalen Karte vor `TOWM`, wie der Kommentar zu
   `TRAVEL` es schon verlangt) und dessen **id** merken (`saveAndExport` liefert `{ id }`); nur diese id (bzw. die id
   des zuletzt in *dieser* Reise geschriebenen Checkpoints) laden, nie `load('r4_trav')` über den Namen.
2. Gibt es keinen Checkpoint dieser Reise, nicht laden, sondern mit `{ ok: false, stuck }` zurückkehren.
3. Nach jedem Laden prüfen, dass Karte und Zeit zum erwarteten Checkpoint passen (`listSaves()` → `map`, `when`).
4. Nicht feindliche Einzelfiguren (Robed Figure, Händler, Reisende) nicht als „bad“ werten: nur Critter, die
   angreifen (`inCombat` oder `whoHitMe`), oder die Grenze `TRAVEL_HP` nur auf Feinde im Kampf anwenden.
Allgemein: Checkpoint-Namen pro Reise oder pro Zweig eindeutig machen (z. B. `r4_trav_<save-id des Starts>`), denn
ein Name gilt für alle Zweige in derselben IndexedDB.

## 32. Bohrinsel, zweiter Anlauf: Tanker-Brücke, Puzzle-Raum, Richardson (2026-12-15)

- Brücke des Tankers: Ebene 0 → Leiter (124,85) → Ebene 1 → Treppe 155954 (83,105) → Ebene 0 (Westseite) → Treppe
  154193 (58,106) → **Ebene 2**. Brückenrechner 156903 (94,87) „Go.“ → encdock (`r4_432`, `r4_433`).
- Stufe 16 (XP vom Tanker): 20 Punkte auf Lockpick (35 → 55 %). Bei Stufe 15 kam Bonus Rate of Fire, Speech 112 %.
- Weg: encdock → encfite → encgd (diesmal +0 XP) → encfite → Treppe 278334 → encdet → Treppe 283486 → **enctrp**.
- **Puzzle-Raum (enctrp).** Lockpick an den Puzzle-Türen (qipzldor) schockt bei aktivem Feld *immer* mit 20–40 Schaden
  (`use_skill_on_p_proc`: Lockpick wird gewürfelt, aber bei `LVAR_Active_Shock == 0` gibt es nur den Schock). Nur Traps
  (−40) schaltet das Feld 30 Ticks ab. Vier Lockpick-Versuche haben Ada getötet. Der Tod lädt das Hauptmenü, daher
  sah es aus wie ein Neuladen der Seite.
  **Offene Frage:** Die 16 Puzzle-Türen haben in DH2 `openFlags 0`, also kein Lock-Bit, und gehen von Hand auf. So
  kam Ada durch die mittlere Reihe (106,87 / 97 / 107 / 117), nur 30 HP Bodenschaden. Die Terminals (qipzltrm
  Term1–9) öffnen Türen mit `obj_unlock` und schließen sie mit `obj_lock`. Das Puzzle ist also auf verschlossene
  Türen ausgelegt. Ob die Original-Karte enctrp.map dort das Lock-Bit (0x02000000) setzt oder `fomap.py` es verliert,
  ist nicht geprüft. Die Tür-Skripte prüfen selbst `obj_is_locked`. Danach sprengte der G.E.C.K. die Tür
  285273 („The door blasts open from your GECK code“) → `r4_438_geck_door`.
- **encpres, Richardson.** Ada hat nur noch 12 Schuss 10mm (AP-Packungen im Tanker verbraucht), dazu die Desert Eagle
  mit .44 (172 Schuss). Mit P90c links und Eagle rechts (der Handwechsel kostet keine AP; Eagle-Einzelschuss 4 AP):
  Feuerstoß 26 + Eagle 21 → Richardson 8 HP; in Runde 2 tötet ihn die Eagle (`r4_441_dual_ready`). Danach ist der
  ganze Raum feindlich: 11 Gegner, darunter 5 Wachen mit 200 HP und 2 Sicherheitsroboter. In der ersten Gegnerrunde
  traf niemand Ada. Richardson floh aber vorher nach (77,78), neben die Wachen (77,86 / 82,91). Auf dem Weg zur Leiche
  starb Ada, beide Male. **Hier ist dieser Zweig vorerst stehengeblieben.** Nächster Versuch: Richardson muss in
  Runde 1 fallen (Feuerstoß-Kritischer, oder mehr 10mm JHP vorher kaufen), damit die Leiche bei (84,68) liegt.
  Alternativ zuerst Murray (Reaktor) und den Schlüssel danach holen.

Neueste Spielstände: `r4_438_geck_door` (enctrp hinter der G.E.C.K.-Tür, volle HP), `r4_440_before_richardson`,
`r4_441_dual_ready` (Waffen in beiden Händen, vor dem Kampf).

## 33. Reaktor aus, Richardson in Runde 1 (2026-12-15)

- Der Server dh2-agent-4 (Port 8125) lief nicht mehr. Neu gestartet über die Startkonfiguration `dh2-agent-4`, neuer Tab.
- **Puzzle-Türen (§32), Nachtrag:** Laut Hauptsitzung ist das ein Engine-Fehler. Das Kartenskript `enctrp` sperrt die
  Türen in `map_enter_p_proc`, in DH2 bleiben sie offen. Eine andere Sitzung untersucht das; hier nicht behoben.
- **Murray zuerst** (ab `r4_441`): Reaktortreppe 285703 → encrctr, Murray (118,109). Kette: „I'll wear my armor…“ →
  „Go ahead. Make my day.“ → „I need to shut down your atomic reactor.“ → „Yes, I am…“ (Node008a; der erste Versuch
  scheiterte, der zweite gelang) → Node009 „I don't care about that…“ → Node011 „Yeah, whatever…“ → Node013 (435 = 1,
  Countdown, +12500 XP) → „You did the right thing…“. Gespeichert als `r4_443_reactor_off`, Stufe 17: +20 Small Guns
  (155 → 165 %), `r4_444_l17`.
- Zurück in encpres (Treppe 288259) bei (86,73), `r4_445_pres_ready`, Countdown etwa 7 Minuten.
  - Gezielt auf die Augen mit der P90c (4 AP, 64 % kritisch) macht mit 10mm AP nur 7–13 Schaden: zu wenig.
  - Feuerstoß (26–30) + Eagle einzeln (21) reicht nicht.
  - **Feuerstoß + Eagle gezielt auf den Kopf (5 AP, 44 % kritisch)** tötete Richardson in Runde 1 an seinem Platz
    (84,68), im zweiten Versuch dieser Art.
- Danach hing die Seite: Im ausgeblendeten Browser-Bereich wird sie so stark gedrosselt, dass der Kampf mit 11 Gegnern
  nicht mehr antwortete. Die Konsole zeigte nur den normalen Countdown, keinen Fehler. Der Stand nach Richardsons Tod
  ist nicht gespeichert. **Weiter ab `r4_445_pres_ready`** mit `TRYR2` (Feuerstoß, dann Eagle auf den Kopf;
  wiederholen, bis er in Runde 1 fällt), dann Schlüssel aus der Leiche, Turm-Terminal auf encfite (119,105), Frank
  und Abspann. Den Browser-Bereich dabei sichtbar halten.

### 33a. Schlüssel geholt, Flucht gescheitert

- Die gedrosselte Seite hatte doch weitergearbeitet: Ada stand an Richardsons Leiche und nahm den **Presidential
  Access Key** (PID 495). Speichern im Kampf ging nicht (kein `r4_446`).
- Flucht 1: Treppe 287857 nach encgd (Karte 131), 91 Felder Weg. Nach zwei Gegnerrunden hatte Ada 65 HP, in der dritten
  starb sie. **Auffällig (möglicher DH2-Fehler, nicht untersucht):** Mit 0 HP lief die tote Ada danach noch etwa
  40 Felder (81,75 → 112,131), benutzte die Treppe und kam in encgd an (`player.dead = true`, Modus none). Erst später
  ging es ins Hauptmenü. In CE endet das Spiel mit dem Tod des Spielers sofort.
- Flucht 2 (wieder ab `r4_445`, Richardson beim dritten `TRYR2` gefallen, Schlüssel genommen): Reaktortreppe 285703,
  39 Felder, aber der Weg führt an den Sicherheitsrobotern (90,75 / 93,74) vorbei. Ada starb unterwegs.
- Hinweis zur Agent-API: `use(uid)` auf ein weit entferntes Objekt bewegt die Spielfigur im Kampf nicht. Man muss
  mit `walk` in Teilstrecken laufen.
- Ergebnis: Mit Adas Ausrüstung (0 Stimpaks, nur .44 und 12 Schuss 10mm) ist das Turm-Terminal von hier aus nicht
  erreichbar. Nötig wären Stimpaks, Granaten und mehr 10mm JHP aus SF, also ein Spielstand vor dem Tanker, oder ein
  anderer Weg (Granite, Speech 112 % gegen −75).

## 34. Mit Stimpaks zurück zur Bohrinsel: dritter Fluchtversuch (2026-12-16)

- Ab `r4_429_sf_ammo` (0 $): auf dem Tanker an Jenna (FCTnkMer, 88,102) 2 RadAway und 2 Booze für 377 $ verkauft.
  Jenna hat keine Stimpaks. Bei FCTnkGmr (89,81) gibt es 3 Stimpaks (392 $ pro Stück) und 6 Super Stimpaks.
  Dafür gingen die Desert Eagle und die ganze .44-Munition weg. Ergebnis: 6 Stimpaks, 567 $ (`r4_450_tanker_stims`).
  Achtung: Der Verkauf legt auch die P90c aus der Hand ins Inventar, vor dem Kampf `wield`.
- **Tanker ohne Aliens:** Vom Startpunkt (101,139) direkt zur Westtreppe 154193 (58,106), 82 Felder, nach Ebene 2
  und zum Brückenrechner. Auf Ebene 1 muss Ada nicht.
- Auf encfite gab es diesmal die 15000 XP; Stufe 16, Perk Bonus Rate of Fire, Small Guns 175 %. UIDs ändern sich bei
  jedem Laden: Treppen jetzt nach `extra.destinationMap` suchen (128 encdet, 134 enctrp, 132 encpres, 133 encrctr,
  131 encgd), Türen nach Position.
- encpres (`r4_456_pres_ready`, P90c voll, 24 + 168 Schuss): **zwei Feuerstöße + Einzelschuss** töteten Richardson in
  Runde 1 (dritter Versuch). Runde 2: Schlüssel genommen (107 HP). Dann zur Reaktortreppe, 34 Felder.
  Stimpak (2 AP) und Laufen in derselben Runde: Ada kam nur 5 Felder weit. Pro Gegnerrunde etwa 21 Schaden von
  Robotern und Bird. Ada starb vor der Treppe.
- **Bewertung:** Sobald Richardson tot ist, kostet jeder Weg aus encpres zu viel. Nächster sinnvoller Versuch: in
  Runde 2/3 zuerst Vizepräsident Bird (55 HP) und den Sekretär (55 HP) mit Feuerstößen erledigen, die Roboter
  (120 HP) danach, statt zu fliehen. Oder Richardson von einer Stelle aus angreifen, an der die Roboter nicht vorbei
  müssen. Alternativ Granite (§19).

## 35. Kampf in encpres und Granite (2026-12-16)

- **Durchkämpfen in encpres** (ab `r4_456_pres_ready`, Helfer jetzt in `agent_saves/r4_encpres.js`): Richardson fiel
  zweimal in Runde 1 (Feuerstoß-Kritischer bzw. zwei Feuerstöße). Bird und der Sekretär starben in den nächsten Runden.
  Danach rückten 3 Wachen (je 200 HP) und 2 Roboter (je 120 HP) an. Ada starb in beiden Versuchen.
  Zwei Fehler im Helfer: `combat.whoseTurn` ist ein Index, kein Objekt (`observe().combat.playerTurn` nehmen), und
  direkt nach `endTurn` ist `playerTurn` noch kurz gesetzt.
- **Granite** (Rückfall nach zwei Fehlschlägen): ab `r4_444_l17` (Zweig mit Speech 112 %, Reaktor aus, Richardson lebt,
  encpres friedlich) → Treppe nach encgd (131) → encfite, Ada bei (67,97) neben Sgt. Granite (`r4_461_granite`).
  Dialog: „get back to my people“ → „Who's that?“ → „Sounds like bad news“ → „not a mutant“ → „hard time getting
  past“ → „Pity me?“ (Node011a, Speech −75; sonst Node013a, −100) → Node012 „Unless you help me get past Horrigan“
  → Node015: **432 = 1, +1500 XP** (`r4_462_granite_joined`).
  - Fallstrick beim Wiederholen: Bleibt nach einem Fehlversuch der Dialog offen (Node014), tut `load()` nichts, und
    jeder weitere „Versuch“ ist derselbe alte Dialog. Erst schließen, dann laden. Der Wurf selbst ist in Ordnung
    (skillRoll Speech −75 bei 112 %: 115 von 300 Erfolge).
- **Blockiert:** Granites Trupp und Ada stehen westlich der Tür `QIEndDor` (80,96), Frank östlich bei (110,90). Die
  Tür ist gesperrt. Ihr Skript (qienddor) hält sie nur geschlossen; entsperren muss sie das Kartenskript von encfite.
  Das ist der Fehler, den die Hauptsitzung als CA390 auf einem eigenen Zweig behoben hat (Kartenskripte bekommen
  CEs verstecktes Besitzerobjekt). Wie verlangt nicht umgangen. Der Granite-Weg zum Abspann geht auf diesem Zweig
  erst nach dem Merge von CA390.

### 35a. Korrektur: QIEndDor ist kein CA390-Fehler; Schleichen gelingt, Frank nicht

- **Korrektur zu §35:** Die Tür `QIEndDor` (80,96, Tile 19280) ist in der Karte unverschlossen. Frank verschließt sie
  selbst: `qcfrank` `talk_p_proc` ruft `obj_close` + `obj_lock` auf 19280 auf, sobald er spricht, und
  `critter_p_proc` startet dieses Gespräch, sobald `obj_can_see_obj(Frank, dude)` wahr ist (Reaktor aus). Nichts
  entsperrt sie wieder; das ist Vanilla. CA390 betrifft nur die zweite Tür (16719), die `encfite` nach Franks Tod
  öffnet. In `r4_462` hatte Frank Ada schon gesehen.
- **Schleichen:** ab `r4_461_granite` Sneak an (`useSkill('sneak', player.uid)`). Bei Sneak 25 % braucht es ein paar
  An/Aus-Versuche, bis `sneakWorking` gilt. `dh2agent.canSee(x,y,frankUid)` zeigt die Lage: Ohne wirkendes Sneak sieht
  Frank den ganzen Gang hinter der Tür, mit wirkendem Sneak nur noch die Kacheln nahe bei ihm. Granite-Dialog
  unter Sneak (gelingt), dann zu Fuß nach (86,100): Tür offen und unverschlossen, Granite und 3 Trupps östlich der Tür
  (`r4_463_granite_sneak`, `r4_464_inside_door`).
- **Kampf:** Frank (999 HP) eröffnet mit einem Treffer, Ada 112 → 33 HP. Die 7 Geschütztürme (je 75 HP) kämpfen
  für Frank, weil `GVAR_ENCLAVE_TURRET_HELP_PLAYER` (578) nicht gesetzt ist. Das Terminal `QITurTrm` (119,105) setzt
  ihn nur mit dem Präsidenten-Passkey (`Node021a` → `Node022`), und den hat nur, wer Richardson tötet.
  In diesem Zweig lebt Richardson. Nach 5 Runden: Frank 640 HP, Granite tot, ein Trupp mit 4 HP, P90c leer
  (12 Schuss, keine Stimpaks in diesem Zweig). Abgebrochen.
- **Die zwei Zweige schließen sich aus:** Speech 112 (Granite) gibt es nur im Zweig ab `r4_444`. Passkey, 6 Stimpaks
  und 168 Schuss gibt es nur im Zweig ab `r4_456`, nach Richardsons Tod. Aus encpres ist Ada dort nicht
  herausgekommen. Ein gangbarer Weg wäre ein neuer Zweig ab `r4_443_reactor_off` mit Einkauf in San Francisco
  (Munition, Stimpaks) und dann Granite. Den Passkey bräuchte es trotzdem.

## 36. Letzter Anlauf: Sprengstoff für Richardson (2026-12-16)

- **Neuer Zweig ab `r4_429_sf_ammo`** (Chinatown, 0 $). Der von der Hauptsitzung vorgeschlagene Start `r4_443` ging
  nicht: Dort läuft der Reaktor-Countdown schon. Plastiksprengstoff kostet bei Mai Da Chiang 2802 $. Getauscht gegen
  Desert Eagle, alle .44-Munition, 2 RadAway, 2 Booze, Xander-Wurzel, leeren Jet-Kanister, 1 Stimpak und 3 Packungen
  10mm AP (Angebotswert 2869). Rest: 2 Stimpaks, 120 Schuss 10mm AP (`r4_470_sf_c4`).
  Mai Das Ware liegt auf dem Tisch `FIGunTbl`. Benutzen oder Steal auf den Tisch startet nur seinen Dialog
  (figuntbl `use_p_proc` → Timer → `dialogue_system_enter`), Stehlen geht so nicht.
- Weltkarte → Tanker-Eingang → Westtreppe → Brücke „Go.“ (kein Alien). Stufe 15: 20 Punkte Speech 82 → 112 %
  (`r4_471_tanker_speech`). encdock → encfite (+15000 XP, Stufe 16: 20 Punkte Steal 20 → 40 %, `r4_474`) → encdet →
  enctrp: mittlere Türspalte von Hand, 16 HP Bodenschaden, G.E.C.K.-Tür (`r4_475`) → encpres (`r4_476`).
  APA als Verkleidung: niemand griff an.
- **Richardson** (84,68, 55 HP, hält den Präsidenten-Schlüssel in der Hand). Ada neben ihm (`r4_477_next_to_richardson`).
  Er spricht Ada an; mit „I'm lost … Goodbye“ endet das Gespräch friedlich.
  - Schärfen (60 s) und Unterschieben im Stehlfenster gelang beim ersten Wurf (Steal 40 %, kein Kampf, +10 XP). Dann
    jedes Mal „Due to your inept handling, the explosive detonates prematurely“ (Traps 17 %: misc.msg 4000, CE
    `_obj_use_explosive`: halbe Zeit). Es gab aber **keine Explosion**: Die Ladung (pid 209) blieb in Richardsons
    Inventar, er behielt 55 HP.
  - **CA343** (run 6, 6985e2e3: Gegenstände wurden beim Tausch zwischen Inventaren kopiert) per Cherry-pick
    übernommen (`9e8cc49d`). Danach dasselbe Bild: Das Zeitereignis `explosion` hängt an einem Objekt mit derselben
    uid 117861, das **niemand trägt** (`timeEventList`: nicht in Adas, nicht in Richardsons Inventar, nicht auf der
    Karte). Es gibt also noch einen zweiten Kopierweg zwischen `useItem` (Schärfen, CE inventory.cc
    itemRemove/itemAdd) und dem Unterschieben. Nach einem `load()` lagen außerdem noch Ereignisse vom alten Stand in
    der Liste. Nicht weiter verfolgt, **Folgeaufgabe**.
  - Gegenprobe: geschärft auf den Boden neben Richardson gelegt (`drop`), weggegangen. Die Ladung ging vorzeitig los,
    Richardson behielt 7 HP, und der ganze Raum ging in den Kampf. Das ist dieselbe Lage wie in §33a/§34, aus der
    Ada nie herauskam.
- **Lauf beendet**, auf Wunsch der Hauptsitzung nach diesem letzten Anlauf.

## 37. Schlussbilanz Lauf 4

**46 von 110 Quests erledigt** (Stand `r4_428_made_man`; die Bohrinsel bringt keine weitere Quest aus quests.txt,
nur den Abspann). Den Abspann hat Ada in diesem Lauf nicht erreicht. Er war in einem früheren Zweig schon einmal
erreicht (`r4_262`ff., §26).

Zwei Zeitlinien auf der Bohrinsel, beide festgefahren:

| Zweig | Start | hat | gescheitert an |
|---|---|---|---|
| A „Kampf“ | `r4_450` (Small Guns 175 %) | 6 Stimpaks, 168 Schuss, Passkey nach Richardsons Tod in Runde 1 | encpres feindlich: 5 Wachen (je 200 HP), 2 Roboter; drei Fluchten und zwei Durchkämpf-Versuche tödlich |
| B „Granite“ | `r4_444` (Speech 112 %) | Granite schließt sich an, Schleichen an Frank vorbei | ohne Passkey kämpfen Franks 7 Türme für ihn; Frank 999 HP, Granite tot, Munition leer |
| C „Sprengstoff“ | `r4_429` → `r4_477` | Speech 112, Steal 40, APA, Sprengstoff untergeschoben | die untergeschobene Ladung explodiert nicht (Engine), gedroppt reicht sie nicht für Richardson |

Was einen Sieg bräuchte: den zweiten Kopierweg beim Schärfen beheben (dann Zweig C ab `r4_477`: Ladung
unterschieben, Schlüssel vom Boden, Granite, Schleichen, Turm-Terminal, Frank), oder mehr Traps vor dem Schärfen.

Gefundene Engine-Themen dieses Laufs (alle im Journal oben): der zweite Kopierweg beim Schärfen (§36, offen), ein toter
Spieler lief noch ~40 Felder und wechselte die Karte (§33a, offen), Puzzle-Türen ohne Lock-Bit (CA390, anderswo behoben),
übernommen: CA343 (`9e8cc49d`). Agent-Fallstricke: offener Dialog blockiert `load()`, `combat.whoseTurn` ist ein Index,
der Charakterbildschirm-Helfer brach mit Escape ab (§31a).
