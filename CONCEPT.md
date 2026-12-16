# Darts Manager – Solo Career: Konzept und Architektur

Einzelkarriere im Browser, inspiriert von Football Manager: vom unbekannten Amateur zur Nummer 1 der Welt. Jeden Dart wählt und wirft der Spieler selbst (optional automatisch simuliert). Kein Clubmanagement, kein Mehrspieler.

## 1. Status

| Phase | Inhalt | Stand |
|---|---|---|
| **1** | 501-Matchengine, Wurfmodell, KI, Statistik, Speichern, spielbare Oberfläche | **fertig, 64 Tests** |
| **2** | Spielerentwicklung (Attribute, Training, Erschöpfung, Checkout-Wissen, individuelle Eigenschaften) | **fertig, 195 Tests (mit Phase 3)** |
| **3** | Welt: Spielergenerierung, Rangliste, Nachwuchs/Karriereende, schnelles KI-Modell | **fertig** |
| 4 | Turniere: Formate, Qualifikation, Tourkarte, Kalender | offen |
| 5 | Ökonomie: Preisgeld, Sponsoren, Ausgaben, Ausrüstung | offen |
| 6 | Rivalitäten, Rekorde, Historie, Karriere-Spielstände | offen |
| 7 | Feinschliff: Balancing, Onboarding, Mobil, Performance | offen |

Jede Phase wird erst abgeschlossen, wenn ihre Regeln und Berechnungen getestet sind. Keine Platzhalter: Was in der Oberfläche steht, muss funktionieren.

## 2. Designsäulen

1. **Der Wurf ist das Spiel.** Jede Entscheidung (Ziel, Risiko, Setup, Tempo) hat messbare Folgen. Das Spiel zeigt dem Spieler die Streuung und die Trefferchancen, entscheiden muss er selbst.
2. **Fähigkeiten statt Würfelglück.** Ein Wurf ist ein physikalisch plausibler Treffpunkt (Zielpunkt + Streuung), kein Zufallsergebnis aus einer Tabelle. Bessere Spieler gewinnen häufiger, aber nie sicher.
3. **Eine Welt, nicht nur ein Spieler.** Die KI-Gegner nutzen dasselbe Wurfmodell wie der Mensch. Rangliste und Rekorde entstehen aus echten simulierten Spielen.
4. **Langzeitmotivation:** Ziel ist die Nummer 1; der Weg dahin (Tourkarte, Qualifikation, WM) ist in klare Etappen gegliedert.
5. **Nachvollziehbar:** Jede Zahl lässt sich erklären (z. B. „Streuung 21 mm, weil Form −3 und Druck 0,4“).

## 3. Matchsimulation (Phase 1, umgesetzt)

### 3.1 Wurfmodell (`core/throw.js`)

- Die Scheibe ist geometrisch exakt modelliert (`core/board.js`): Bull 6,35 mm, 25er-Ring 15,9 mm, Triple 99–107 mm, Doppel 162–170 mm, 20 Segmente zu 18°. *(Maße aus dem Regelwerk bekannt, vor Release gegen die WDF/PDC-Spezifikation prüfen.)*
- Der Spieler wählt einen **Zielpunkt** (Klick auf die Scheibe, optional auf Feldmitte eingerastet, mit Pfeiltasten feinjustierbar).
- **Treffpunkt = Zielpunkt + 2D-Normalverteilung.** Das getroffene Feld ergibt sich ausschließlich aus der Geometrie, auch Nachbarfelder (S5/S1 neben T20) entstehen von selbst.
- **Streuung** σ(Fähigkeit) = 6,2 mm · (44 / 6,2)^((100 − F) / 100): exponentiell, 44 mm bei F = 0, 6,2 mm bei F = 100. Vertikal ×1,12.
- **Effektive Fähigkeit** F = Basis (Scoring, bei Doppel/Bull-Ziel: Doppel) + Tagesform − Druck − Müdigkeit.
- **Konstanz** steuert die Wurf-zu-Wurf-Schwankung der Streuung (lognormaler Faktor, Erwartungswert 1) → gelegentliche Ausreißer.
- **Druck** (0–1) hängt von der Lage ab: Finish in Reichweite, Matchdart/Satzdart, drohende Niederlage, entscheidendes Leg, Gegner am Finish; die Lage zählt voll nur in der Endphase des Legs (Rest ≤ 170). Abzug = Druck · 28 · (1 − 0,85 · Mental/100).
- **Tagesform** wird pro Match gewürfelt (stärker schwankend bei geringer Konstanz), **Müdigkeit** wächst mit der Matchlänge bei geringer Ausdauer und sinkt mit der Frische vor dem Match (Brücke zur Trainingsphase).

Kalibrierung (`npm run calibrate`, `tests/calibration.test.js`): Fähigkeit ≈ 3-Dart-Average bei gleich starken Gegnern.

| Fähigkeit | Ø 3 Darts | Doppelquote |
|---|---|---|
| 20 | ~31 | ~5 % |
| 40 | ~43 | ~10 % |
| 60 | ~61 | ~18 % |
| 80 | ~81 | ~30 % |
| 95 | ~96 | ~39 % |

### 3.2 Regeln (`core/rules.js`, `core/match.js`)

- 501, Double-Out (Doppel oder Bullseye beendet). **Bust:** Rest < 0, Rest = 1 oder Rest = 0 ohne Doppel; die Aufnahme endet sofort, der Rest springt auf den Wert vor der Aufnahme zurück, die Punkte zählen 0 (Darts zählen mit).
- Drei Darts pro Aufnahme, Anwurf wechselt je Leg; zu Beginn jedes Satzes wechselt der Satz-Anwurf.
- Legs und Sätze frei konfigurierbar (`setsToWin`, `legsToWinSet`); Nur-Legs-Matches sind Sätze mit `setsToWin = 1`.
- Vereinfachung: Der Anwurf des ersten Legs wird ausgelost, kein „Bull-Off“.

### 3.3 KI (`core/ai.js`)

Zielwahl über Checkout-Wege (`core/checkout.js`, Brute-Force über alle Kombinationen, bestätigt: genau die 7 unmöglichen Finishs 159, 162, 163, 165, 166, 168, 169). Individueller Stil: Hauptziel (T20/T19), Lieblingsdoppel für Vorbereitungswürfe, Aggression (schwere Finishs mit zwei Trebles/Bull wagen oder nicht). Die KI wählt nur das Ziel; die Streuung kommt aus denselben Fähigkeitswerten wie beim Menschen.

### 3.4 Statistik (`core/stats.js`)

Alles wird aus den Aufnahmen abgeleitet (keine zweite Buchführung): 3-Dart-Average, Average der ersten 9 Darts, 60+/100+/140+/180, Doppelquote (Darts bei Rest ≤ 40 gerade oder 50), höchstes Finish, bestes Leg, Neun-Darter, Busts.

### 3.5 Oberfläche (`ui/`)

Scheibe als SVG mit den **tatsächlichen Trefferpositionen**, 1σ/2σ-Streuellipse um das Ziel, Trefferchancen je Feld (Monte-Carlo mit festem Seed), Bust-Risiko, Checkout-Chance, Checkout-Hilfe, Verfassung (Form, Druck, Müdigkeit). Automatische Simulation für Aufnahme, Leg oder Match; Tempo einstellbar bis „Sofort“. Spielstand wird nach jedem Dart gespeichert und kann fortgesetzt werden.

## 4. Spielerentwicklung (Phase 2, umgesetzt: `core/player.js`)

**Umgesetzt (Parameter in `TRAINING`, alles getestet):**

- Ertrag je Einheit = 0,12 · Talent (0,5–1,5) · Alter (1,35 mit 16 → 0,3 mit 33 → 0,05 ab 38) · Stufe (1 − Wert/150) · Potenzial-Luft (0 am Potenzial, voll ab 15 Punkten Abstand) · Frische (bis 30 Erschöpfung voll, bei 100 nur 20 %) · Erfahrung (nur Mental/Checkout, bis ×2). Jede weitere Einheit derselben Art in einer Woche zählt ×0,85. Die Oberfläche zeigt die Faktoren als Tooltip.
- Erschöpfung: +9 je Einheit (Ausdauer +12), −16 je Ruhe, −12 Grundregeneration (+ bis 6 durch Ausdauer). 5 Einheiten + 2 Ruhetage halten die Frische; 6 + 1 überlasten. Matches kosten 2 + 0,9 je Leg.
- Verletzung: ab Erschöpfung 70 steigend bis 12 % pro Woche (Ältere etwas mehr); 1–6 Wochen Pause, in der alles Ruhe ist.
- Alterung (**persönliches Profil**, `makeAging`): Jeder Spieler hat einen Beginn (`onset`, Mittel 38, Streuung 3,5, Bereich 31–54) und ein Tempo (`rate`, lognormal um 1, Bereich 0,5–1,8). Talent verschiebt den Beginn leicht (+0,05 Jahre je Punkt über 50, Talent 95 ≈ +2 Jahre); die individuelle Streuung ist größer als dieser Effekt. Abbau je Jahr = Tempo · (0,45 + 0,10 · Jahre seit Beginn) Punkte, also langsam beschleunigend. Mental und Checkout beginnen 6 Jahre später und bauen mit 0,7 des Tempos ab. Beispiele: Standardprofil (38/1) verliert bis 57 etwa 27 Punkte (Ø 90 → ~63, raus aus der Tour); „spät und langsam“ (47/0,6) nur ~6 Punkte, ein Dauerbrenner, der jenseits der 50 Weltklasse bleibt. Spielstände ohne Profil nutzen 38/1. Das Talent-Verhältnis ist eine Annahme des Spiels, kein Messwert.
- Erfahrung: Match gegen stärkere Gegner bis ×2,5, schwächere ×0,2, Sieg ×1,2.
- Checkout-Wissen (`checkout.js`, `ai.js`): Der Spieler kennt 25 % + 85 % · Wissen/100 der Finishs, geordnet nach Schwierigkeit; direkte Doppel kennt jeder. Unbekannte Wege spielt er nicht, er bereitet auf einen bekannten Rest vor.
- Zufall pro Woche aus (Seed, Woche): Neuladen ändert nichts. Entwicklungsspielstand `{ v, seed, week, player, plan, log }`.
- **Persönliche Eigenschaften** (`makeTraits`, alle aus dem Seed gezogen, Mittel neutral, damit die Streuung das Balancing nicht verschiebt; `tests/individuality.test.js`):
  - *Reife* (−4 … +5): staucht/streckt die Lernkurve in der Zeit (Frühentwickler lernen schneller und sind früher fertig, Spätzünder langsamer und länger; gleiches Potenzial, anderer Zeitplan).
  - *Veranlagung je Attribut* (0,6–1,6): Doppel-, Scoring- oder Kopftyp; skaliert den Ertrag genau um den Faktor.
  - *Obergrenze je Attribut* (Potenzial ± bis 8): Stärken und Schwächen im Endniveau.
  - *Erholung* (0,8–1,25) und *Verletzungsanfälligkeit* (0,5–2): der Standardplan trägt nur durchschnittliche Erholer; „Empfohlener Plan“ passt die Zahl der Einheiten an.
  - *Sprunghaftigkeit* (0,6–1,6) steuert die Wochenstreuung des Ertrags (lognormal, Mittel 1), dazu seltene *Durchbrüche* (0,5 % je trainiertem Attribut und Woche, +1 bis +2,5 Punkte).
  - *Verletzungsdauer:* meist 1–6 Wochen, 8 % schwer (8–30 Wochen).
  - *Formkurve* (AR(1), Streuung ≈ 2 Punkte, Mental beruhigt): gute und schlechte Phasen über Wochen, wirkt in Match und schnellem Modell als Fähigkeitspunkte.
  - *Druckverhalten* (0,7–1,4, Faktor auf den Druckabzug), *Matchverschleiß* (0,8–1,3, Müdigkeit im Match und Erschöpfung danach), *Lernanlage* (0,7–1,4, Erfahrung aus Matches). Das schnelle Modell (`quicksim.js`) kennt diese drei nicht (nicht mitkalibriert).
  - *Alterungsprofil* (Beginn, Tempo), siehe oben.
- Kalibrierung (Empfohlener Plan, 150 Seeds je Talent, Ø Stärke mit 22 / 26 / 30 / 34 Jahren; in Klammern p10–p90): Talent 90/97: 66 / 81 / 87 / 89 (mit 26: 75–87); Talent 75/92: 64 / 77 / 83 / 85 (72–83); Talent 50/75: 59 / 67 / 70 / 71. Ein Spieler mit gleichem Talent kann also mit 26 um ~10 Punkte besser oder schlechter sein als sein Nachbar. Die Mittel liegen ~2 Punkte unter dem Stand vor der Streuung (Obergrenzen und Fünf-gegen-Vier-Einheiten-Pläne bremsen im Mittel leicht).
- Startniveau hängt vom Talent ab (Ø ~31 bei Talent 40, ~46 bei 90). **Wunderkinder** (Talent 95–100, Potenzial 97–99, Start mit 17 bei Ø 80–90, ~3 % der zufälligen Karrieren, auch wählbar) bilden reale Fälle wie Littler ab, der mit 16/17 Weltspitze war; sie erreichen mit 19 Ø > 85.
- Oberfläche: Spieler-/Trainingsansicht (Plan, Vorschau, Zeitraffer bis Überlastung) und Match mit Rückwirkung (Frische, Erfahrung).

**Konzept (Ausgangsplanung):**

- **Attribute (0–100):** Scoring, Doppel, Checkout-Wissen, Konstanz, Mental, Ausdauer. Der Wurf nutzt bereits Scoring, Doppel, Konstanz, Mental, Ausdauer; Checkout-Wissen steuert in Phase 2 die Wegwahl (der Spieler kennt die Wege nur so gut, wie sein Wert erlaubt).
- **Talent, Potenzial, Alter, Erfahrung:** Potenzial begrenzt jedes Attribut; Wachstum ist am stärksten bei hohem Talent und jungem Alter, Abbau ab etwa 35 (Mental/Checkout später als Scoring/Doppel). Erfahrung kommt aus Matches gegen stärkere Gegner.
- **Trainingsplan pro Woche:** Slots für Scoring, Doppel, Checkout, Konstanz, Mental, Kondition, Ruhe. Training erzeugt Erschöpfung; Erschöpfung senkt die „Frische“, die direkt in das Wurfmodell einfließt (`energy`). Zu wenig Ruhe → Verletzungs-/Formrisiko.
- Entwicklung deterministisch aus Seed + Plan, damit sie testbar ist.

## 5. Dynamische Welt (Phase 3, umgesetzt: `world.js`, `ranking.js`, `quicksim.js`, `names.js`)

**Umgesetzt:**

- **Pool:** 480 fiktive Spieler aus 14 Länderpools (Silbennamen, einmalig). Start: Alter 16–66, Wert = Potenzial × `careerProgress(Alter)` (bis 34, danach flach) minus bisheriger Abbau nach Alterungsprofil; Auswahleffekt: wer mit 40+ noch spielt, hat meist ein günstiges Profil, ab 45 auch mehr Talent; Spitze Ø ~97, Tourkarten-Grenze (Platz 128) ~71, Median ~63. Normale Talente 10–90; Wunderkinder (Talent 95–100) im Nachwuchs mit 0,4 % je Spieler ≈ eines in 5 Jahren.
- **Entwicklung:** alle Spieler laufen jede Woche durch dieselbe `advanceWeek`-Logik wie der Mensch (Standardplan), die Welt altert also nach denselben Regeln.
- **Wochenturnier „Pro Open“:** 128 Spieler, K.-o., 7 Runden (Legs zum Sieg 5/5/6/6/7/8/9), die 64 Bestplatzierten sind dabei, 64 Plätze werden unter allen gesund Gemeldeten gelost, Setzplätze 1–16 getrennt bis ins Achtelfinale. Preisgeld nach Ausscheiden (500 … 30 000 €, Summe je Turnier 214 000 €). Das ist die Quelle der Rangliste und wird in Phase 4 durch Kalender, Formate und Qualifikation ersetzt.
- **Rangliste:** Preisgeld der letzten 104 Wochen, Gleichstand nach Stärke; Top 128 = Tourkarte. 104 Wochen Vorgeschichte werden beim Erzeugen gespielt, damit die Rangliste vom ersten Tag an aussagekräftig ist (Rangkorrelation mit der Stärke > 0,6, getestet).
- **Jahreswechsel (alle 52 Wochen):** Karriereende hängt am Rang, nicht nur am Alter (`retireChance`): Basis 1 % (Top 16) bis 15 % (ab Platz 257) je Jahr, mal (0,3 + 0,12 · (Alter − 33)); unter 33 nie, spätestens mit 70. Wer vorne mithält, spielt weiter (Top-16-Spieler mit 55: ~3 % je Jahr), wer abgehängt ist, hört bald auf. Nachwuchs mit 16–18 füllt auf 480 auf, Nummer 1 des Jahres und Meldungen (Karriereenden der Top 50, Wunderkinder, neue Nummer 1) in `history`/`news`.
- **Schnelles Modell (`quicksim.js`):** Leg-Gewinnchance aus der Stärkedifferenz (logit, Koeffizienten per Regression gegen die volle Simulation, `scripts/fit-quicksim.js`, R² 0,92), Anwurfvorteil wächst mit dem Niveau, Tagesform wie in der Engine, Matchablauf identisch. Die Regression unterschätzte den Vorteil des Stärkeren systematisch (Messfehler verwässert); Korrektur ×1,2. Test gegen die volle Simulation: Siegchance max. ~5 Prozentpunkte, Matchlänge max. ~4,5 % Abweichung. **Nicht mitkalibriert:** Konstanz (kein messbarer Leg-Effekt) und Checkout-Wissen.
- **Spielstand:** Welt in `localStorage` (~340 KB), läuft mit jeder Trainingswoche mit. Der Mensch ist noch nicht Teil der Turniere (Phase 4); die Oberfläche zeigt seinen Stärke-Rang gegenüber der Welt. Rekordlisten und Rivalitäten folgen in Phase 6, hier gibt es nur die Jahres-Nummer-1.
- **Altersverteilung (Simulation, Seed-abhängig, eingeschwungen nach ~30 Jahren):** Tourkarten-Inhaber ab 40 etwa 30–37 %, ab 45 etwa 16–23 %, ab 50 etwa 10 %; Top 16 enthält Spieler bis Anfang 50; Poolalter Ø ~31. Die Zahlen sind Modellwerte, nicht an Statistiken kalibriert; zur Orientierung: bei der PDC-WM 2026 sind die zehn ältesten Teilnehmer mindestens 54 (Quelle: dartsnews.com), der Älteste 71.
- **Leistung:** ~10 ms je Welt-Woche, ~200 ms für die Erzeugung inkl. Vorgeschichte.

**Konzept (Ausgangsplanung):**

- **Generierung:** mehrere hundert fiktive Spieler aus Länderpools mit fiktiven Namen, Talent/Potenzial-Verteilung, Stilprofilen (angelehnt an reale Spielertypen, keine echten Namen oder Marken).
- **Jahreszyklus:** Nachwuchs tritt in niedrigen Ligen ein, alle altern, Karriereenden ab ~40 (wahrscheinlicher bei sinkender Form), Ranglistenwechsel.
- **KI-gegen-KI:** Alle Matches ohne Menschen werden **ergebnisbasiert** über ein schnelles Modell gerechnet (aus Fähigkeiten → Leg-Gewinnwahrscheinlichkeit, kalibriert gegen die volle Wurfsimulation per Test), nicht Wurf für Wurf. Nur der Spieler und ausgewählte Spiele laufen in voller Auflösung.
- **Rangliste:** Preisgeld der letzten 24 Monate (wie im Profidarts üblich); ergänzend Tourkarten-Rangliste. Historische Rekorde (höchster Average, Neun-Darter, Titel) werden fortlaufend gespeichert.
- **Rivalitäten:** entstehen aus Häufigkeit und Enge der Duelle sowie Titelkämpfen; wirken auf Druck (Mental-Probe) und auf Medien/Sponsoren.

## 6. Karriere und Turniere (Phase 4)

- **Stufen:** Amateur (Kneipe/Liga) → Semiprofi (Regional-/Nationalturniere, Qualifikation) → Profi (Tourkarte, Pro Tour) → Weltspitze (Majors, WM).
- **Turnierformate:** K.-o.-Baum, Gruppenphase + K.-o., Ligaformat; Setups pro Runde (z. B. Legs in frühen Runden, Sätze im Finale). Qualifikationsturniere mit Tourkarten-Plätzen; Setzung nach Rangliste; Auslosung per Seed.
- **Kalender:** Wochenraster mit Terminen, Reisezeit/-kosten, Konflikte zwischen Turnieren; der Spieler wählt Teilnahmen (Anmeldung, Qualifikation).
- Fiktive Turniernamen und -marken. WM mit großem Feld (Setzliste + Qualifikanten).

## 7. Ökonomie und Ausrüstung (Phase 5)

- **Einnahmen:** Preisgeld je Runde, Sponsoren (Bedingungen wie Ranglistenplatz/Turniererfolg, Laufzeit, Bonus), Exhibitions.
- **Ausgaben:** Reise, Startgelder, Trainer, Physio, Ausrüstung. Pleite = Karrierehindernis (keine Teilnahme an teuren Turnieren), kein Game-Over.
- **Reputation:** steigt mit Erfolgen und Siegen gegen Bekannte; schaltet Sponsoren, Einladungen und Turniere frei.
- **Ausrüstung:** Barrel (Gewicht/Griff), Flight (Form/Größe), Shaft (Länge), Spitzen. Jeder Teil wirkt klein und nachvollziehbar auf das Wurfmodell (z. B. Zielpunkt-Bias, Streuung bei langen Flights, Verschleiß); die richtige Kombination hängt vom Spieler ab. Bewusst **keine** Kaufentscheidung, die allein ein Attribut ersetzt.

## 8. Technische Architektur

Vanilla-JavaScript (ES-Module), Vite, Vitest. Kein UI-Framework (wie im Schwesterprojekt). Zielplattform: Desktop-Browser, später als PWA.

```
src/core/       reine Logik, ohne DOM und Netz, vollständig testbar
  rng.js        Seed-Zufall (Zustand = eine Zahl, speicherbar)
  board.js      Scheibengeometrie, Treffer aus (x, y)
  targets.js    anvisierbare Felder, Zielpunkte
  rules.js      Regeln pro Dart (Bust, Checkout, Doppelversuch)
  checkout.js   beste Finish-Wege (1–3 Darts)
  throw.js      Wurfmodell, Druck, Trefferchancen-Analyse
  match.js      Matchzustand, Legs/Sätze, Druck/Müdigkeit, toJSON/fromJSON
  ai.js         Zielwahl der KI mit Stilprofil
  stats.js      Statistik aus den Aufnahmen
  sim.js        automatische Simulation
  opponents.js  Gegnerprofile (Phase 1: handgebaut)
src/ui/         Darstellung, steuert nur die Engine
tests/          Vitest
```

Geplante Erweiterung (Phasen 2–6), alle wieder reine Logik mit Tests:

```
core/player.js      Attribute, Talent/Potenzial, Alterung, Training
core/world.js       Spielerpool, Generierung, Jahreswechsel, Karriereenden
core/ranking.js     Preisgeld-Rangliste, Tourkarten
core/tournament.js  Formate, Setzung, Auslosung, Rundenablauf
core/calendar.js    Wochenraster, Termine, Anmeldung
core/economy.js     Preisgeld, Sponsoren, Ausgaben
core/gear.js        Ausrüstung → Modifikatoren im Wurfmodell
core/quicksim.js    schnelles ergebnisbasiertes Match-Modell (KI gegen KI)
core/career.js      Spielstand, Saison-Schleife, Ereignisse
core/save.js        Versionierung und Migration der Spielstände
```

**Prinzipien**

- **Determinismus:** Jede Zufallsentscheidung läuft über einen Seed-RNG; gleicher Seed + gleiche Eingaben = gleiches Ergebnis. Das macht Tests, Fehlersuche und Speichern zuverlässig.
- **Zustand = reines JSON:** Alles ist serialisierbar; Spielstände tragen eine Versionsnummer (`v`) und werden beim Laden migriert.
- **Speicherung:** Phase 1: `localStorage` (laufendes Match). Karriere: IndexedDB (große Welt mit Hunderten Spielern und Historie), mit Export/Import als Datei. Kein Backend nötig; ein Konto-Sync wäre später optional.
- **Performance:** Die Welt (~500 Spieler) wird pro Woche nur für anstehende Spiele simuliert; KI-Matches über `quicksim`, die Genauigkeit wird per Test gegen die volle Simulation abgesichert.
- **Oberfläche:** Tabs im Football-Manager-Stil (Posteingang, Kalender, Spieler, Training, Welt/Rangliste, Finanzen, Ausrüstung, Historie); die Matchansicht gibt es bereits.

## 9. Teststrategie

- **Geometrie:** jede Ringgrenze, jedes Segment, Nachbarn, unabhängig von der Konstante geprüft.
- **Regeln:** Bust (3 Fälle), Double-Out, Bull-Finish, Anwurfwechsel, Satz-/Matchende, nachträgliche Ablehnung von Würfen nach Matchende.
- **Checkout:** Brute-Force-Bestätigung der 7 unmöglichen Finishs, jede Route summiert auf den Rest und endet auf Doppel.
- **Wurfmodell:** Mittelwert/Streuung gegen die Erwartung (inkl. Konstanz-Faktor), Monotonie, Druckwirkung.
- **Invarianten:** über viele simulierte Matches: Rest/Punkte stimmen je Leg, Aufnahmen wechseln sich ab, Legs/Sätze stimmen mit den Ergebnissen überein.
- **Kalibrierung:** Average- und Doppelquoten-Bänder je Fähigkeitsstufe, Stärkeverhältnisse (der klar Bessere gewinnt > 90 %, gleich stark ≈ 50 %).
- **Speichern:** ein geladenes Match spielt exakt gleich weiter.
- **Mutationsprüfung** der Kernregeln (Bust-Regeln, Anwurf, Segmentreihenfolge, Statistik): Testlücken werden gestopft, sobald eine Mutation überlebt.

## 10. Risiken und offene Punkte

| Risiko | Gegenmaßnahme |
|---|---|
| Wurfmodell wirkt zu „glatt“ oder zu frustrierend | Kalibrierbänder im Test; Streuungsanzeige macht Verluste nachvollziehbar; weitere Realismus-Features (Bounce-outs, Müdigkeitskurven) in Phase 7 |
| Welt mit Hunderten Spielern wird langsam | `quicksim`, Simulation nur für anstehende Spiele, Web-Worker bei Bedarf |
| Balancing der Karriere (Zeit bis zur Spitze) | Zielwert: 10–15 Spielzeit-Jahre bis zur Nummer 1; Simulationsläufe „bester Verlauf / Durchschnitt / schlechter Verlauf“ im Test |
| Rechtliches | ausschließlich fiktive Namen, Marken und Turniere |
| Spielstand-Kompatibilität | Versionsnummer + Migrationstests ab der ersten Karriere-Version |

**Annahmen, die du bestätigen solltest:** Sprache der Oberfläche ist Deutsch; eine Karriere dauert viele Jahre (Zeitraffer pro Woche mit Unterbrechung bei Ereignissen); das Spiel ist nicht für Mobilgeräte optimiert (Phase 7).
