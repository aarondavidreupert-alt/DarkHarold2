# Claudes Reisetagebuch — DH1 (Fallout 1)

Gespielt über `window.dh2agent` in `play.html#agent&nomovies&game=dh1` (Lua-Backend), Server `agent/server.py`
mit `--fallback` auf den Worktree, der `games/dh1/` enthält.

Charakter: **Max Stone** (vorgefertigter Charakter), männlich, 23. Schwierigkeit: Easy.
SPECIAL: ST 10 · PE 4 · EN 9 · CH 4 · IN 4 · AG 7 · LK 4 — Traits: Heavy Handed, Bruiser.
Tag-Skills: Unarmed, Small Guns, Sneak. Start: HP 49, AP 8.

## Verlauf

1. **Vault 13 → Shady Sands.** Ratten in der Höhle vor der Vault, dann über die Weltkarte nach Shady Sands.
   Erster Engine-Fehler: Aradesh (und 86 weitere F1-Skripte) reagierte nicht aufs Ansprechen — F1-Skripte
   erledigen talk/use/damage usw. in `start()` über `script_action`, DH2 kannte das nicht (behoben, s. u.).
2. **Radskorpione.** Mit Seths Wegbeschreibung zur Höhle, alle sieben Skorpione erledigt (Faustkampf, später
   10mm-Pistole). Aradesh bot danach kein Abschlussthema an — nicht weiter verfolgt (s. offene Punkte).
3. **Vault 15** kurz besucht, dann nach **Necropolis**. Im Abwasserkanal unter dem Hotel vier große
   Maulwurfsratten, Level 2. Die Kanalleiter setzte Max auf Hex 0 — zweiter Engine-Fehler (behoben).
4. **Hall of the Dead → Watershed.** Gegen Harry und die anderen Supermutanten am Watershed einmal gestorben
   (Spielstand 12 geladen), danach per Sneak an ihnen vorbei zum Gully und hinunter nach **Vault 12**.
5. **Wasserchip.** Auf der untersten Ebene eine Ghul-Wache erschossen, den Chip aus dem Computer genommen
   (+2500 XP, Level 3). Auf dem Rückweg griffen die übrigen Wachen an; ohne Stimpaks mit HP 15 knapp gewonnen.
   Oben am Watershed redete sich Max an einem Mutanten vorbei und ging zur Weltkarte.
6. **Zurück in Vault 13.** Zwei Zufallsbegegnungen (Radskorpione, Gebirge) ohne Kampf verlassen, im
   Kommandozentrum den Chip beim Overseer abgegeben: +7500 XP, Level 5. Skillpunkte jeweils in Small Guns
   (jetzt 166 %).

7. **Junktown und der Weg nach Westen.** Zweimal griff Kalnor am Tor an: erst nachts, dann am Morgen,
   weil Max die Pistole in der Hand hatte. Das Skript `assblow` greift bei einer gezogenen Waffe an, also
   korrektes F1-Verhalten. Mit weggesteckter Waffe kam Max hinein. Lars und Killian hatten noch keinen Auftrag
   für ihn. Auf dem Weg zur Militärbasis gab es vier Zufallsbegegnungen, die alle sofort im Kampf begannen:
   Radskorpione (gestorben), zweimal eine Supermutanten-Patrouille (neu geladen, nicht gekämpft) und fünf
   Raider (gestorben). Ohne Rüstung und Stimpaks hält Max keine Gruppe aus.

8. **Ausrüsten statt durchrennen.** Nach den Toden auf dem Weg nach Westen bekam die Agent-API eine
   Routine pro Karte (`checkup()`) und die Werkzeuge dafür: Handeln, Plündern, Kampf beenden, Flucht,
   rotierende Spielstände und eine Schussregel (Augen erst ab 60 %). Zurück in Killians Laden kam der
   Attentäter Kenji; Killian und die Wachen erledigten ihn. Danach lief der Kampf weiter, weil noch
   Unbeteiligte in der Kampfliste standen. Das ist CE-Verhalten: Der Spieler beendet so einen Kampf mit
   „End Combat“. Kenji hatte ein Jagdgewehr dabei. Bei Killian habe ich Pistole, 10mm-Munition, Messer,
   Schlagring und Fackeln gegen zwei Stimpaks, eine Schachtel .223 und 70 Kronkorken getauscht.

9. **Level-up, Glücksspiel, Hub.** Die 26 Skillpunkte gingen in Lockpick (45 → 71 %), wegen der Tür der
   Militärbasis. Am Craps-Tisch in Junktown hat Max in 17 Runden fast alles verloren; ich habe den
   Spielstand davor geladen. Glücksspiel ist kein Weg zu Geld. Dogmeat war bei Phil, hat sich aber nicht
   angeschlossen. Auf dem Weg in den Hub gab es zwei friedliche Begegnungen. Der Hub ist erst über den
   Drop-Knopf auf der Party-Markierung zu betreten (fallout1-ce `worldmap.cc`, Button-Up mit
   `dropbtn && hover`).
10. **Karawane für die Crimson Caravan.** Max hat den Job angenommen und bis zur nächsten Abfahrt gewartet,
    weil die Karawane nur an zwei festen Tagen im Monat fährt. Auf der ersten Begegnung stand er allein
    mit zwei Kühen da: ein Engine-Fehler (siehe unten), behoben. Danach kämpfte er zusammen mit den Karawanenleuten. Hinweg zur
    Brotherhood und Rückweg brachten je eine Raidergruppe, Beute und gut 1100 Kronkorken Lohn. Bei
    Beth gab es dafür die Metallrüstung (AC jetzt 17).

11. **Militärbasis, erster Versuch.** Die Reise vom Hub verlief glatt: ein Radskorpion-Kampf, dank
    Rüstung ohne Schaden. Vor der Basis stehen ein Nightkin-Sergeant, zwei Nightkin-Posten und eine
    Supermutanten-Wache an der Tür. Der Posten am Tor lässt im Gespräch nur den Kampf zu. Weil Max dafür neben ihm stand,
    kamen alle vier zugleich, und Max starb. Im zweiten Versuch schoss Max vom Kartenrand aus etwa 30 Feldern.
    Bei Wahrnehmung 4 traf er nur gut jeden zweiten Schuss und floh mit halben HP auf die Weltkarte
    (`flee()` hat funktioniert). Für die Basis ist Max auf Level 5 zu schwach.

12. **Training mit der Karawane.** Zurück im Hub ruhte Max bis zur nächsten Abfahrt am 17. April. Die
    erste Fahrt nach Boneyard endete zweimal mit Max' Tod: einmal standen sieben Raider direkt um ihn
    herum, einmal überfielen 13 Raider die Karawane auf dem Rückweg. Daraus habe ich gelernt: Mit Bruiser
    hat Max nur 6 AP, ein Gewehrschuss kostet 5. Ein Faustschlag kostet 3 AP und richtet mit Stärke 10,
    Heavy Handed und Bonus-HtH-Schaden um 12 Punkte an, bei Unarmed 93 %. Die Kampfroutine wählt jetzt
    den Angriff mit dem meisten Schaden pro AP: Gegner direkt neben Max bekommen die Faust, weiter
    entfernte das Gewehr.
    Bei der Fahrt zur Brotherhood fielen zwei Engine-Fehler auf (siehe „Behoben im Lauf“): Max stand auf
    der falschen Ebene, und dann die Karawane in den Felsen. Nach dem Fix: Kampf gegen ein
    Deathclaw-Jungtier, Gottesanbeterinnen und Raider (1030 XP), auf dem Rückweg sechs Raider (480 XP),
    beide Male mit Faustschlägen gewonnen. Lohn: 600 Kronkorken.

13. **Händler und die Power Fist.** Bei Beth im Hub verkaufte Max die Ersatzwaffen und kaufte Schlagringe,
    zwei Splittergranaten und Gewehrmunition. Die dritte Karawanenfahrt scheiterte zweimal am Rückweg: Das
    Skript der Rückwegkarten (`hubenctr`) würfelt größere Gruppen (11–15 Gegner) als das der Hinwege
    (höchstens 10). Das ist Originalverhalten, und auf Level 5 überlebt Max das nicht. Also zog Max
    allein nach Boneyard. Unterwegs gab es einen Raider-Kampf, in Adytum fragte er nach dem Weg, dann ging es
    über die Blades und durch das Deathclaw-Gebiet, wo ihn ein Deathclaw ankratzte, zu den Gun Runners. Dort
    blieb das Spiel beim ersten Versuch beim Laden hängen (Engine-Fehler, siehe unten). Nach dem Fix ließ
    die Grabenwache Max als Kunden durch, und bei Zack tauschte er Kronkorken, zwei Jagdgewehre, Lederrüstung
    und Vorschlaghammer gegen eine Power Fist mit zwei Energiezellen.

14. **Festgesessen bei den Gun Runners.** Der einzige Weg hinaus führt durch das Deathclaw-Gebiet (`laripper`).
    Beim ersten Versuch stand Max an der Brücke fest: Die Grabenwache steht auf dem einzigen Feld am Ende
    der Brücke. Sie tritt nur zur Seite, wenn man ihr sagt, man wolle zu Zack oder Gabriel. Den Hinweis
    hatte der Nutzer. Meine Antwort „nur umsehen“ hat sie stattdessen verärgert, und sie griff an. Mit der
    richtigen Antwort kam Max über die Brücke. Im Deathclaw-Gebiet starb er aber zweimal, schleichend wie
    rennend: Drei Deathclaws nehmen ihm in einer Runde fast 60 HP, die Power Fist ritzt sie nur. Dazu ein
    weiterer Engine-Fehler: Auch das Laden eines Spielstands auf dieser Karte hing (siehe unten).
    Außerdem hängt `load` mitten im Kampf, dann hilft nur ein Neuladen der Seite.

15. **Raus aus Boneyard, rein in die Militärbasis.** Beim dritten Anlauf schlich Max unentdeckt durch das
    Deathclaw-Gebiet, in kurzen Etappen mit Abstand zu den Tieren, und kam unverletzt bei den Blades an.
    Später stellte sich heraus, dass das Schleichen dabei gar nicht an war: `useSkill('Sneak')` braucht
    Max' eigene uid. Es war also Glück. Die Reise zur Militärbasis verlief bis auf drei Radskorpione ruhig.
    Am Tor sollte Max laut Skript unbewaffnet sagen, er wolle zum Meister. Das verlangt aber Intelligenz 5,
    und Max hat 4. Also zurück zur Hub: Vance verkauft Mentats erst nach einem Überredungswurf.
    Den Handel hatte ich über die API geöffnet, bevor das Skript es selbst tat. Das Skript öffnete ihn
    danach ein zweites Mal, unsichtbar, und das Gespräch hing. Das war mein Fehler, kein Engine-Fehler.
    Drei Mentats für 860 Kronkorken. Auf beiden Wegen kamen kurz vor der Basis Patrouillen aus vier bis
    fünf Supermutanten, also mehrmals neu geladen. Auf dem Rückweg speichert Max deshalb an jedem ruhigen
    Zwischenhalt.
16. **Gefangen bei den Vats.** Mit Mentats (Intelligenz 6) ließ sich Max ohne Waffe von den Wachen zum
    Lieutenant bringen. Laut Skript gibt es dort nur zwei Ausgänge: Verrät Max den Standort der Vault,
    endet das Spiel. Weigert er sich, folgt Folter, die laut Skript nicht tötet, und dann die Zelle, ohne
    Ausrüstung. Max schwieg, kam mit 14 HP in die Zelle und knackte das Schloss (Lockpick 72 %).
    Danach blieb er hängen:
    - Seine Sachen liegen in einem Spind bei drei Wachen, ganz im Norden der Ebene.
    - Wärter Flip steht nachts vor der Zelle und tagsüber am Spind. Er lässt Max nur sich ergeben, und
      dann greift der Lieutenant an, oder er kämpft.
    - Krupper steht am einzigen Durchgang nach Norden und schießt mit dem Lasergewehr auf jeden ohne
      Kathedralenrobe.
    In der Zelle hat sich Max voll geheilt. Dabei verstrichen die 24 Stunden der Mentats: Laut Originaldaten
    fällt die Intelligenz dann auf 2 und erholt sich erst nach vier Tagen. Mit Intelligenz 2 bleiben Max
    nur noch die dümmsten Antworten. Gegen Krupper ist Max unbewaffnet zweimal gestorben.
    Kein Engine-Fehler gefunden: Flip schien tagsüber im Kreis zu laufen, das lag aber nur an den
    Zeitsprüngen beim Ausruhen. In Echtzeit erreicht er seinen Platz.

17. **Zweiter Weg in die Basis: der Bluff.** Ab dem Stand vor dem Tor nahm Max Mentats und gab sich bei
    einem Posten als Mutant im Auftrag des Meisters aus (Sprechen-Wurf). Weil sich die Wachen einer Karte
    eine Variable teilen, ließen ihn danach alle in Ruhe. Das Türschloss (Lockpick −60) ging beim ersten
    Versuch auf. Drinnen musste er ein Kraftfeld mit Reparieren abschalten. Jeder gelungene Wurf schaltet
    es um, also braucht es ein paar Versuche. Danach fand er den Aufzug: ein Auslösefeld hinter der
    Aufzugstür. Max kam voll ausgerüstet auf die Gefängnisebene der Vats. Dort scheiterte er dreimal:
    - Der einzige Ausgang des Aufzugsvorraums ist ein Schmerzfeld (10–30 Schaden).
    - Wärter Flip spricht Max sofort an, und danach kommt es zum Kampf.
    - Mein Kampfhelfer hielt neutrale Wachen für Feinde und ließ Max auf sie zulaufen. Das ist behoben:
      Er greift nur noch tatsächliche Kampfteilnehmer an und läuft auf Gegner außer Reichweite zu.
    Max starb trotzdem jedes Mal. Die Metallrüstung hält Laser gut ab (4–6 Schaden pro Treffer), aber
    gegen Flip mit Unterstützung reicht Level 5 nicht.

**Stand:** Level 5. Bester Spielstand: `dh1_33_vats_upper_armed` (Gefängnisebene, voll ausgerüstet, gleich am
Aufzug). Beide Wege in die Basis sind gefunden. Für den Kampf dort muss Max stärker werden.

## Behobene Engine-Fehler (Commit `ec01732a`)

- **F1-Skripte mit nur `start()`**: fallout1-ce `scripts.cc scr_build_lookup_table` / `exec_script_proc`
  — fehlt eine Prozedur, läuft `start` mit gesetztem `script_action`. DH1 leitet die fehlenden der 24
  F1-Prozeduren jetzt an `start` weiter (Lua- und VM-Backend; `src/scriptProcs.ts f1StartDispatchProcs`).
- **Leitern/Treppen in F1**: fallout1-ce `protinst.cc obj_use` kennt keine Portal-Bewegung — das Skript
  bewegt den Spieler, sonst nur „You see“ (proto.msg 480). DH2s F2-Portalcode las Hex 0
  (`src/object/objUse.ts`).
- **Agent-API auf der F1-Weltkarte**: `worldmap()`, `worldTravel`, neu `worldTown`, `worldToggle`,
  `worldEnter`, `worldDrop` (nur DH1, `src/worldmap/fo1/F1Worldmap.ts f1AgentWorld / f1AgentInput`).

## Offene Punkte

- `drainRemovalQueue: object not found on map` — 34× in hotel und watrshd, vermutlich doppelt zerstörte
  Objekte beim Kartenwechsel; nicht untersucht.
- Ein 10mm-JHP-Stapel in der Radskorpion-Höhle (caves, um 144,150) lässt sich nicht aufheben: kein Pfad zum
  Hex, auch nicht vom Nachbarhex. Nicht gegen CE geprüft.
- Aradesh bietet nach dem Säubern der Höhle kein Abschlussthema an (alle sieben sichtbaren Skorpione tot).
  Nicht geklärt, ob ein Skorpion fehlt oder ein Skriptfehler.
- `[Audio] SFX stem not found: whc1xxx1` (mountn1) — eine fehlende Sounddatei.
- ~~Agent-API: kein Aufruf zum Handeln~~ — erledigt (Commit `307066ab`: `barter()`, `barterPut`,
  `barterOffer`, `barterEnd`).
- Kein Fehler: Die Zugtiere auf den Karawanenkarten laufen herum, statt vor den Wagen zu stehen. Sie haben
  in den Originaldaten das Skript der wilden Brahmin (`cow`), das sie alle paar Sekunden ein Stück
  wandern lässt.
- `[forceEnd]`-Warnung aus `Combat.forceEnd` (2×) nach den Karawanenkämpfen; nicht untersucht.
- Kein Engine-Fehler, aber für Agenten: die Charakterseite hat keine DOM-Ids; Skillpunkte gingen über den
  `onclick` der Skillzeile und `onmousedown`/`onmouseup` des Plus-Knopfs.

## Behoben im Lauf

- **`override_map_start` in `map_enter_p_proc`** (Commit `32c8cb85`): fallout1-ce `intextra.cc
  op_override_map_start` versetzt den Spieler sofort (`obj_move_to_tile`). DH2 merkte sich die Position
  nur vor und setzte ihn erst nach dem Skript. Die Karawanenkarten (`carenctr` `Place_Caravan`) wechseln
  damit auf Ebene 2 und setzen Fahrer, Wachen und Raider neben den Spieler. In DH2 landeten die auf
  Ebene 0, der Spieler allein auf Ebene 2, und es gab keinen Ausgang.
- **Zufallskarten werden nicht gespeichert** (Commit `71a29b2a`): fallout1-ce `map.cc map_save_in_game`
  löscht beim Verlassen die gespeicherte Karte, wenn `automap.cc YesWriteIndex` sie nicht kennt (Wüste,
  Küste, Berge, Karawanenkarten). DH1 behielt jede Karte. Die zweite Karawanenfahrt über dieselbe Karte
  war darum kein erster Besuch mehr, `carenctr` platzierte die Karawane nicht neu, und Max stand allein auf
  Ebene 0 bei der Kopie von damals.
- **`cur_map_index` in `map_enter_p_proc`** (Commit `71a29b2a`): fallout1-ce `op_cur_map_index` liest
  die Kartennummer immer frisch. In DH2 wurde das Kartenskript ohne Kartennummer geladen und sah in
  `map_enter_p_proc` noch `null`. `carenctr` nahm auf den Bergkarten deshalb den Startpunkt der
  Wüstenkarten, und die Karawane stand in den Felsen (gemeldet vom Nutzer).
- **Kartenladen bleibt bei fehlendem Bild hängen** (Commit `b6374bb3`): `heart.graphics.newImage` hatte
  keinen Fehlerfall. Ein Bild aus der Bildliste der Karte, das nicht lädt, wurde nie gezählt, und
  `isLoading` blieb stehen. Bei den Gun Runners (`lagunrun`) fror das Spiel ein. Ein fehlendes Bild zählt
  jetzt als geladen und wird nicht gezeichnet, wie fehlende Grafik in CE (`art.cc art_ptr_lock`). Die
  Ursache der fehlenden Bilder liegt in der Pipeline: `tools/fomap.py` schreibt die `roofFlags`-Schlüssel
  als Kachelnamen in `lagunrun.images.json`. Die Pipeline ist hier tabu, das steht unter Open im Plan.
- **Spielstand-Laden bleibt bei fehlendem Bild hängen** (Commit `c30abff0`): Das Laden eines Spielstands
  hat eine eigene Bildschleife ohne den Fehlerfall aus `b6374bb3`. Ein Spielstand bei den Gun Runners
  lud nie fertig. Beide Wege nutzen jetzt `src/map/missingImage.ts`.
- **Agent-API `bestShot`** (Commit `c7fab0fc`): `checkBadShot` meldet einen möglichen Schuss als
  `'ok'`. Der Filter hat genau diese Schüsse aussortiert.

## Dev-Konsolen-Abkürzungen

Keine. Einziges „Wissen von außen“: die Koordinaten der noch unbekannten Orte (Hub, Militärbasis,
Kathedrale) stammen aus `f1TownCentre` im Code statt aus dem Spiel — gelaufen wird trotzdem normal über die
Weltkarte.

## Spielstände

Exportiert nach `<Hauptcheckout>/agent_saves/` (gitignored), zusätzlich in der IndexedDB von
`localhost:8126`. Fortsetzen: siehe `agent/README.md` → Saves.

| Datei | Wo | Notiz |
|-------|----|-------|
| dh1_01_vault_start | v13ent | nach dem Rattenkampf, 25 XP |
| dh1_02_shady_sands | shadyw | Ankunft |
| dh1_03_shady_quests | caves | nach Aradesh und Seth, Weg zur Höhle bekannt |
| dh1_04_cave_first_scorpions | caves | zwei Radskorpione tot, 270 XP |
| dh1_05_cave_four_dead | caves | vier tot, 600 XP |
| dh1_06_cave_cleared | shadyw | alle sieben tot, 930 XP |
| dh1_07_vault15 | vaultent | |
| dh1_08_necropolis_sewer_lvl2 | hotel, Ebene 0 | vier Maulwurfsratten tot, Level 2, 1410 XP |
| dh1_09_necropolis_street | hotel, Ebene 1 | nach dem Leiter-Fix |
| dh1_10_hall_of_dead_sewer | hallded, Ebene 0 | |
| dh1_11_watershed_sewer | watrshd, Ebene 0 | Sackgasse unter dem Watershed |
| dh1_12_watershed_surface | watrshd, Ebene 1 | vor den Mutanten (hier einmal gestorben) |
| dh1_13_watershed_manhole | watrshd, Gully (57,93) | per Sneak an den Mutanten vorbei |
| dh1_14_vault12_bottom | vaultnec, Ebene 2 | Ghul-Wache tot |
| dh1_15_water_chip | vaultnec, Ebene 2 | Chip genommen, Level 3 |
| dh1_16_vault12_top | vaultnec, Ebene 0 | nach dem Kampf gegen die übrigen Wachen |
| dh1_17_chip_returned | vault13, Ebene 2 | Chip abgegeben, Level 5, 11780 XP |
| dh1_18_junktown | junkkill | in Killians Laden, morgens, Waffe weggesteckt |
| dh1_19_junktown_rifle | junkkill | nach Kenji und dem Handel mit Killian: Jagdgewehr, 2 Stimpaks |
| dh1_20_hub_metal_armor | hubdwntn | nach der Karawanenfahrt, Metallrüstung gekauft |
| dh1_21_caravan_brotherhood2 | hubent | nach der zweiten Brotherhood-Fahrt, 1475 Kronkorken |
| dh1_22_adytum | laadytum | Boneyard erreicht, vor dem Weg zu den Gun Runners |
| dh1_23_gun_runners_power_fist | lagunrun | Power Fist gekauft |
| dh1_24_out_of_boneyard | lablades | nach dem Deathclaw-Gebiet, volle HP |
| dh1_25_military_base_gate | mbent | erste Ankunft, Intelligenz 4 reicht nicht |
| dh1_26_hub_mentats | huboldtn | drei Mentats von Vance, 354 Kronkorken |
| dh1_27_military_base_mentats | mbent | zweite Ankunft, vor dem Einnehmen der Mentats |
| dh1_29_vats_cell | mbvats12 | in der Zelle, 14 HP, Intelligenz 6 bis 10. Juli mittags |
| dh1_30_cell_healed | mbvats12 | in der Zelle, volle HP, Intelligenz 2 (Mentats-Absturz) |
| dh1_31_base_door_open | mbent | nach Bluff und Lockpick, Tür offen |
| dh1_32_base_elevator | mbstrg12 | am oberen Aufzug, voll ausgerüstet |
| dh1_33_vats_upper_armed | mbvats12 | Gefängnisebene am Aufzug, 51 HP, Intelligenz 6 |
