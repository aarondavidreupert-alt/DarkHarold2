# Claudes Reisetagebuch — DH1, zweiter Durchlauf (möglichst viele Quests)

Gespielt über `window.dh2agent` in `play.html#agent&nomovies&game=dh1` (Lua-Backend), wie im ersten Lauf
(`JOURNAL_DH1.md`). Ziel diesmal: das Ende erreichen und unterwegs so viele Nebenquests wie möglich
erledigen. Max hatte im ersten Lauf vor den Vats zu wenig Level, deshalb wird früh gelevelt.

Charakter: **Albert** (vorgefertigter Charakter), Schwierigkeit Easy. SPECIAL: ST 5 · PE 6 · EN 4 · CH 9 ·
IN 6 · AG 4 · LK 6 — Traits: Skilled, Good Natured. Tag-Skills: Small Guns, Speech, Barter. Start: HP 28.
Gewählt, weil Charisma, Intelligenz und Sprechen viele Gesprächswege öffnen, die Max verschlossen blieben.

## Verlauf

1. **Höhle vor Vault 13.** Die Ratten griffen gruppenweise an; mit der 10mm-Pistole ohne Schaden durch.
2. **Shady Sands.** Ian schloss sich ohne Bezahlung an: Albert bot ihm einen Anteil an der Beute statt der
   üblichen Gebühr. Aradesh erzählte von den Radskorpionen, Seth führte Albert zur Höhle.
3. **Radskorpion-Höhle.** Neun Skorpione, keiner traf Albert. Danach Level 2, alle Punkte in Small Guns.
   Zurück im Dorf dankte Aradesh. Razlo nahm die Giftsäcke und machte daraus ein Gegengift (+250 XP),
   allerdings erst am Morgen: nachts schickt er Besucher weg. Kurz mit Tandi gesprochen.
4. **Junktown, erster Versuch.** Albert kam mit gezogener Pistole ans Tor. Kalnor ermahnte ihn und griff an,
   weil die Waffe nach dem Gespräch noch in der Hand war. Das ist Skriptverhalten (wie im ersten Lauf).
   Neu geladen, Pistole vor der Abreise weggesteckt, danach kein Problem.
5. **Killian und Gizmo.** Nach dem ersten Gespräch mit Killian tauchte der Attentäter Kenji auf. Albert half,
   ihn zu erschießen; Killian heuerte ihn danach an, Beweise gegen Gizmo zu sammeln, und gab ihm Wanze und
   Tonbandgerät. Im Casino ging der erste Versuch schief: Ein unbedachter Gesprächsweg ließ Gizmo Albert
   hinauswerfen, und beim zweiten Ansprechen griff Leibwächter Izo an (Skript: verärgerter Gizmo).
   Neu geladen und den Gesprächsbaum im Skript nachgelesen: Wer mit dem Tonbandgerät in der Tasche auf
   Gizmos Mordangebot eingeht, hat sein Geständnis. Killian nahm das Band an (+500 XP), Level 3.

**Stand:** Level 3, Small Guns 127 %, in Junktown bei Killian.

## Werkzeug (Agent-Helfer, kein Engine-Code)

- `play_helpers.js`: `levelUp(skill)` (Charakterbildschirm: Zeile anklicken, Plus pro Punkt, Enter),
  `hunt(uid)` (Weg über `goto`, Angriff in Reichweite), `coordTrip(x, y)` (Weltkarte zu Koordinaten mit
  Zufallsbegegnungen), `leaveFight()`, `D()` / `C(k)` für Gespräche. `fight()` greift nur Kampfteilnehmer
  an und läuft auf Gegner außer Reichweite zu.
- Beobachtung: Nach dem Laden eines Spielstands haben Objekte einer Karte, die erst danach betreten wird,
  andere uids als beim vorigen Besuch. Alte uids aus einem früheren Versuch zielen ins Leere. Kein Fehler,
  nur Vorsicht beim Wiederholen.
- `goto(uid)` pendelte vor Gizmos Schreibtisch zwischen zwei Feldern hin und her, statt anzukommen. Mit
  `walk` auf das Nachbarfeld und `use` ging es. Agent-API, nicht Engine; noch nicht untersucht.

## Engine-Fehler

Bisher keiner in diesem Lauf.

## Dev-Konsolen-Abkürzungen

Keine.

## Spielstände

| Name               | Karte    | Notiz                                            |
| ------------------ | -------- | ------------------------------------------------ |
| r2_00_start        | v13ent   | neues Spiel, Albert                              |
| r2_01_shady_sands  | shadyw   | erste Ankunft                                    |
| r2_02_scorp_quest  | shadyw   | Aufträge von Aradesh, Razlo, Seth                |
| r2_03_caves        | caves    | am Höhleneingang                                 |
| r2_04_cave_cleared | caves    | alle neun Skorpione tot                          |
| r2_05_level2       | caves    | nach dem Level-up                                |
| r2_06_shady_done   | shadyw   | Gegengift, Tandi gesprochen, Pistole weggesteckt |
| r2_07_killian_job  | junkkill | Kenji tot, Auftrag gegen Gizmo                   |
| r2_08_confession   | junkcsno | Geständnis auf Band                              |
