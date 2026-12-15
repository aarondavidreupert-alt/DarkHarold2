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

**Stand:** Wasserchip zurückgebracht, Level 5 (Punkte noch nicht verteilt), Jagdgewehr mit 56 Schuss,
zwei Stimpaks, 70 Kronkorken, keine Rüstung. Militärbasis und Kathedrale noch nicht erreicht.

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
- Kein Engine-Fehler, aber für Agenten: die Charakterseite hat keine DOM-Ids; Skillpunkte gingen über den
  `onclick` der Skillzeile und `onmousedown`/`onmouseup` des Plus-Knopfs.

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
