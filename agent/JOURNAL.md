# Claudes Reisetagebuch — DarkHarold2

Charakter: **Claude**, männlich, 25. Kampfschwierigkeit: Wimpy (Easy).
SPECIAL: ST 6 · PE 8 · EN 6 · CH 5 · IN 9 · AG 10 · LK 4 — Traits: Gifted, Small Frame.
Tag-Skills: Small Guns, Unarmed, Speech. HP 33, AP 10.

## Spielstände

Exportiert nach `<Hauptcheckout>/agent_saves/` (gitignored), zusätzlich in der IndexedDB von
`localhost:8124`. Fortsetzen: siehe `agent/README.md` → Saves.

| Datei | Wo | Notiz |
|-------|----|-------|
| 01_temple_start | artemple, vor dem Tempel | direkt nach Charaktererstellung |
| 02_caves_entrance | arcaves, Eingang | |
| 03_caves_two_ants | arcaves | zwei Riesenameisen tot, 50 XP |
| 04_caves_after_door | arcaves, hinter der ersten Tür (108,117) | |
| 05_before_radscorpions | arcaves (110,114) | zwei Radskorpione nördlich/östlich |
| 06_radscorpions_dead | arcaves (127,102) | beide Skorpione tot, 170 XP, HP 33/33 |
| 07–14 | arcaves, Ebene 1 | Zwischenstände: weitere Ameisen, Fallen, Sprengstoff gefunden |
| 15_at_sealed_door | arcaves, Ebene 1 (118,72) | vor der versiegelten Tür, Plastiksprengstoff im Gepäck, 390 XP |
| 16_door_blown | arcaves, Ebene 1 | Tür gesprengt, 415 XP, HP 30/33 |
| 17_temple_level3 | arcaves, Ebene 2 (114,119) | dritte Tempelebene, zwei Ameisen im Norden |
| 18_level3_corridor | arcaves, Ebene 2 | Ameisen tot, Korridor nach Norden |
| 19_before_final_test | arcaves, Ebene 2 | vor dem Kämpfer an der letzten Tür, 465 XP |
| 20_cameron_talked_out | arcaves, Ebene 2 | ab hier auf `after_code_clean`-Code: Prüfung per Speech bestanden |
| 21_trials_passed_arroyo | arvillag | Tempel bestanden, Level 2, 1065 XP, HP 35/38 |
| 22–29 | Arroyo | Quest vom Ältesten, Hakunins Garten, Skillpunkte (Speech 51, Small Guns 67, First Aid 28), argarden |
| 30_arroyo_bridge | arbridge | vor dem Weltkarten-Ausgang |
| 31_encounter_spores | Wüste | Zufallsbegegnung, zwei Sporenpflanzen tot |
| 32–34 | kladwtwn | Klamath angekommen, Torrs Brahmin-Quest angenommen (noch nicht erledigt) |
| 35_klamath_vic_lead | kladwtwn, Bar | Whiskey Bob: Vic ist nach Süden, vermutlich in den Den. 1675 XP, HP 38/38 |

## Verlauf

- **2026-12-05** — Tempel der Prüfungen betreten. Zwei Ameisen und zwei Radskorpione mit den Fäusten
  erledigt, ohne Schaden. Nächstes Ziel: weiter durch die Höhlen, Ausgang zur nächsten Tempelebene
  finden (Cameron am Ende: kämpfen oder reden — Speech ist getaggt).
- **2026-12-05 (2)** — Die versiegelte Tür ließ sich zuerst nicht sprengen: drei Engine-Bugs, die auf `after_code_clean` längst behoben waren (ich spielte versehentlich auf dem alten `main`).
  Beim Warten auf den Zünder kam noch eine Ameise (im Kampf läuft der Zünder nicht weiter, wie in CE).
  Traps-Wurf zweimal verpatzt → halbe Zündzeit, aus sicherer Entfernung egal. Pfeilfalle hinter der Tür
  verfehlt. Jetzt auf Ebene 2.
- **2026-12-05 (3)** — `main` auf `after_code_clean` vorgespult, Agent-Branch darauf rebased; Save 19 lädt
  problemlos. Den letzten Kämpfer per Speech überredet ("Unfälle passieren..."), er schließt die Tür auf.
  Tempel bestanden: +600 XP, Level 2, zurück in Arroyo. Nächstes Ziel: mit dem Ältesten reden.
- **2026-12-05 (4)** — Ältester: Flasche, 152 $, Ziel Vic in Klamath. Hakunins Garten gejätet (Heilpulver).
  Mynoc würde aus Feuerstein (Tante Morlis) einen besseren Speer machen — offen. Über die Weltkarte nach
  Klamath (Sporenpflanzen unterwegs). Aldo (5 $): Jenny im Badehaus kennt Vic. Whiskey Bob: Vic ging nach
  Süden, wohl in den Den. Offen: Torrs Brahmin bewachen, Jenny/Badehaus finden.

## Gefundene Bugs

`wiki/known_bugs.md` §36 (AG1–AG3, AG5, AG6).
