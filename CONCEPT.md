# Darts Manager – Solo Career: Konzept und Architektur

Einzelkarriere im Browser, inspiriert von Football Manager: vom unbekannten Amateur zur Nummer 1 der Welt. **Real-Life-Karriere:** Du wirfst echte Darts am echten Board und tippst die Ergebnisse ein; die App führt Welt, Turniere, Kalender, Rangliste und Finanzen, die Gegner sind simuliert. Die Simulation des eigenen Spielers (virtuelles Training, Ausrüstung, Trainer/Physio, Ermüdung, virtuelle Matches, „Simulieren“) wurde entfernt; die Abschnitte dazu unten sind Entwurfsgeschichte. Kein Clubmanagement, kein Mehrspieler.

## 1. Status

| Phase | Inhalt | Stand |
|---|---|---|
| **1** | 501-Matchengine, Wurfmodell, KI, Statistik, Speichern, spielbare Oberfläche | **fertig, 64 Tests** |
| **2** | Spielerentwicklung (Attribute, Training, Erschöpfung, Checkout-Wissen, individuelle Eigenschaften) | **fertig, 195 Tests (mit Phase 3)** |
| **3** | Welt: Spielergenerierung, Rangliste, Nachwuchs/Karriereende, schnelles KI-Modell | **fertig** |
| **4** | Turniere: Formate, Qualifikation, Tourkarte, Kalender, Mensch als Teilnehmer | **fertig** |
| **5** | Ökonomie: Preisgeld, Sponsoren, Ausgaben, Ausrüstung | **fertig, 271 Tests (ohne Exhibitions)** |
| **5b** | Real-Life-Modus: eigene echte Würfe als Quelle der Werte, Matches mit eingetippten Aufnahmen | **fertig** |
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
- Alterung (**persönliches Profil**, `makeAging`): Jeder Spieler hat einen Beginn (`onset`, Mittel 40, Streuung 4, Bereich 31–54; Standardprofil für Altstände 38/1) und ein Tempo (`rate`, lognormal um 1, Bereich 0,5–1,8). Talent verschiebt den Beginn leicht (+0,05 Jahre je Punkt über 50, Talent 95 ≈ +2 Jahre); die individuelle Streuung ist größer als dieser Effekt. Abbau je Jahr = Tempo · (0,30 + 0,03 · Jahre seit Beginn) Punkte, also langsam beschleunigend. Mental und Checkout beginnen 6 Jahre später und bauen mit 0,7 des Tempos ab. Beispiele: Standardprofil (38/1) verliert bis 57 etwa 11 Punkte (Ø 90 → ~79); ein früher, schneller Abbauer (33/1,5) etwa 24; „spät und langsam“ (47/0,6) nur ~3 Punkte, ein Dauerbrenner, der jenseits der 50 Weltklasse bleibt. Spielstände ohne Profil nutzen 38/1. Das Talent-Verhältnis ist eine Annahme des Spiels, kein Messwert.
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

- **Pool** (Stand vor 7h; gilt weiter für die Auffüller und den Nachwuchs): 480 fiktive Spieler aus 14 Länderpools (Silbennamen, einmalig). Start: Alter 16–66, Wert = Potenzial × `careerProgress(Alter)` (bis 34, danach flach) minus bisheriger Abbau nach Alterungsprofil; Auswahleffekt: wer mit 40+ noch spielt, hat meist ein günstiges Profil, ab 45 auch mehr Talent; Spitze Ø ~97, Tourkarten-Grenze (Platz 128) ~71, Median ~63. Normale Talente 10–90; Wunderkinder (Talent 95–100) im Nachwuchs mit 0,4 % je Spieler ≈ eines in 5 Jahren.
- **Entwicklung:** alle Spieler laufen jede Woche durch dieselbe `advanceWeek`-Logik wie der Mensch (Standardplan), die Welt altert also nach denselben Regeln.
- **Turniere:** seit Phase 4 nach Kalender (siehe Abschnitt 6); Phase 3 hatte ein einziges Wochenturnier „Pro Open“.
- **Rangliste:** Preisgeld der letzten 104 Wochen, Gleichstand nach Stärke; Tourkarte = Top 64 + Q-School-Karten (zusammen höchstens 128). 104 Wochen Vorgeschichte werden beim Erzeugen gespielt, damit die Rangliste vom ersten Tag an aussagekräftig ist (Rangkorrelation mit der Stärke > 0,6, getestet).
- **Jahreswechsel (alle 52 Wochen):** Karriereende hängt am Rang, nicht nur am Alter (`retireChance`): Basis 0,8 % (Top 16), 2 %, 4 %, 16 %, 24 % (ab Platz 257) je Jahr (Tabellenwerte 0,4/1/2/8/12 % mal `RETIRE.scale` = 2), mal (0,3 + 0,12 · (Alter − 33)); unter 33 nie, spätestens mit 70. Wer vorne mithält, spielt weiter (Top-16-Spieler mit 55: ~2 % je Jahr), wer abgehängt ist, hört bald auf. Nachwuchs mit 16–18 füllt auf 480 auf, Nummer 1 des Jahres und Meldungen (Karriereenden der Top 50, Wunderkinder, neue Nummer 1) in `history`/`news`.
- **Schnelles Modell (`quicksim.js`):** Leg-Gewinnchance aus der Stärkedifferenz (logit, Koeffizienten per Regression gegen die volle Simulation, `scripts/fit-quicksim.js`, R² 0,92), Anwurfvorteil wächst mit dem Niveau, Tagesform wie in der Engine, Matchablauf identisch. Die Regression unterschätzte den Vorteil des Stärkeren systematisch (Messfehler verwässert); Korrektur ×1,2. Test gegen die volle Simulation: Siegchance max. ~5 Prozentpunkte, Matchlänge max. ~4,5 % Abweichung. **Nicht mitkalibriert:** Konstanz (kein messbarer Leg-Effekt) und Checkout-Wissen.
- **Spielstand:** Welt in `localStorage` (~340 KB), läuft mit jeder Trainingswoche mit. Der Mensch ist seit Phase 4 Weltspieler (`id 'me'`). Welt-Version 2 (ältere Spielstände werden verworfen); mit laufender Turnierwoche kommen bis ~50 KB Sitzung dazu. Rekordlisten und Rivalitäten folgen in Phase 6, hier gibt es nur die Jahres-Nummer-1.
- **Altersverteilung (Simulation, Mittel aus 2–3 Seeds, Tourkarten-Feld = Top 128; nachjustiert nach Phase 4):** Start 6 % ab 50, Jahre 4–14 etwa 27 % ab 40, 12 % ab 45, 5 % ab 50 (Top 64: 6–7 % ab 50); eingeschwungen (Jahre 12–24) etwa 40 % ab 40, 21 % ab 45, 8 % ab 50, 3,6 % ab 54 (Top 64: ~10 % ab 50); Poolalter Ø ~30. Vorher (Abbau 0,45 + 0,10/Jahr, Beginn Ø 38): 2 % ab 50 in den ersten Jahren. Das Vorbild liegt höher (WM 2026: die zehn ältesten von 128 Startern mindestens 54, also ≥ 8 % ab 54); 54+ erreicht das Modell nur mit rund der Hälfte. Stellschrauben: `TRAINING.onsetMean/onsetSd/decayBase/decayGrowth` (Beginn Ø 40 ± 4, Abbau 0,30 + 0,03 je Jahr seit Beginn, mal persönliches Tempo), `RETIRE.scale` (Faktor 2 auf die Tabellenwerte, siehe oben), Altersbänder der Startwelt. Die Zahlen sind Modellwerte, an keine Statistik kalibriert.
- **Leistung:** ~17 ms je Welt-Woche (mehrere Turniere), ~250 ms für die Erzeugung inkl. Vorgeschichte.

**Konzept (Ausgangsplanung):**

- **Generierung:** mehrere hundert fiktive Spieler aus Länderpools mit fiktiven Namen, Talent/Potenzial-Verteilung, Stilprofilen (angelehnt an reale Spielertypen, keine echten Namen oder Marken).
- **Jahreszyklus:** Nachwuchs tritt in niedrigen Ligen ein, alle altern, Karriereenden ab ~40 (wahrscheinlicher bei sinkender Form), Ranglistenwechsel.
- **KI-gegen-KI:** Alle Matches ohne Menschen werden **ergebnisbasiert** über ein schnelles Modell gerechnet (aus Fähigkeiten → Leg-Gewinnwahrscheinlichkeit, kalibriert gegen die volle Wurfsimulation per Test), nicht Wurf für Wurf. Nur der Spieler und ausgewählte Spiele laufen in voller Auflösung.
- **Rangliste:** Preisgeld der letzten 24 Monate (wie im Profidarts üblich); ergänzend Tourkarten-Rangliste. Historische Rekorde (höchster Average, Neun-Darter, Titel) werden fortlaufend gespeichert.
- **Rivalitäten:** entstehen aus Häufigkeit und Enge der Duelle sowie Titelkämpfen; wirken auf Druck (Mental-Probe) und auf Medien/Sponsoren.

## 6. Karriere und Turniere (Phase 4, umgesetzt: `tournament.js`, `calendar.js`, `world.js`)

**Umgesetzt:**

- **Formate (`tournament.js`):** K.-o. (beliebige Feldgröße, Freilose für die Topgesetzten, Standardbaum), Gruppen + K.-o. (Gruppen à 4, Setztöpfe, die ersten zwei kommen weiter, Kreuzpaarung), Liga (jeder gegen jeden, Tabelle nach Punkten, Legdifferenz). Legs und Sätze je Runde nach Abstand zum Finale (WM: Sätze 3 … 7). Preisgeld nach Ausscheiden bzw. Tabellenplatz; vorzeitiges Ende (`stopAfter`) für Qualifikationen. Der Zustand ist JSON; KI-Spiele laufen über das schnelle Modell (Seed je Turnier und Runde), das Spiel des Menschen bleibt offen (`pending`), bis sein Ergebnis gemeldet oder simuliert wird.
- **Kalender (`calendar.js`), 52 Wochen, pro Woche tritt jeder höchstens einmal an (Besetzung nach Bedeutung, WM zuerst):**

(Namen, Termine und neue Turniere: Die Tabelle zeigt den Stand vor der Kalenderreform, aktuell gilt Abschnitt 7g. Premier Open → World Grand Prix, Pro Open → Players Championship, Liga der Besten → Premier League, Challenge Cup → Challenge Tour.)

| Turnier | Feld | Teilnahme | Format / Besonderheit |
|---|---|---|---|
| Weltmeisterschaft (Woche 52) | 64 | Rang 1–32 + 32 Qualifizierte | K.-o. mit Sätzen: first to 3 (Runde 1–2), 4 (Runde 3–4), 5, 6, im Finale 7; Satz = first to 3 Legs; Siegprämie 1 000 000 £ |
| WM-Qualifikation (Woche 50) | 128 | Rang 33 bis ~160 | 2 Runden, die 32 Sieger fahren zur WM |
| Grand Slam (Woche 21) | 32 | Rang 1–32 | 8 Gruppen à 4 (first to 5 Legs), dann K.-o. first to 10 / 13 / 16 / 16 Legs |
| Matchplay-Meisterschaft (Woche 27) | 32 | Rang 1–32 | K.-o. nur Legs: first to 10, 11, 16, 17, 18 |
| Liga der Besten (Woche 31) | 8 | Rang 1–8 | Liga (first to 6 Legs), Play-offs der Top 4: Halbfinale first to 10, Finale first to 11 |
| Premier Open (5 × im Jahr) | 32 | Rang 1–32 | K.-o. |
| Pro Open (fast wöchentlich) | 128 | Tourkarte (oder Rang ≤ 150) | K.-o., 7 Runden |
| Q-School (Woche 2 und 28) | 128 | ohne Tourkarte (gelost) | 3 Runden, die 16 Übriggebliebenen erhalten eine Karte für 104 Wochen (bis zu 64 aktiv) |
| Challenge Cup (gerade Wochen) | 64 | ohne Karte, Rang ≤ 220 | K.-o. |
| Amateur Open (wöchentlich) | 64 | ohne Karte | K.-o., Sieger 2 000 £ |

  Stufen ergeben sich aus dem Rang (Amateur → Nachwuchs → Profi → Premier/Major → WM). Bei Ausfällen rücken KI-Spieler in Rang-Turnieren nach; der Mensch braucht den Rang im Eintrag.
- **Reales Vorbild (Quellen):** WM-Sätze nach [Sky Sports](https://www.skysports.com/darts/news/12288/13474781/world-darts-championship-2026-dates-format-how-to-watch-and-favourites-who-can-challenge-luke-littler) (ESPN nennt für Runde 3/4 teils andere Werte); Premier League (Liga best of 11, Play-off-Halbfinale best of 19, Finale best of 21) nach [ESPN](https://africa.espn.com/darts/story/_/id/47538578/premier-league-darts-2026-explained-schedule-results-table-how-watch-prize-money-format-venues-dates-more); Grand Slam (Gruppen first to 5, zweite Runde first to 10) nach [AOL](https://www.aol.com/sports/grand-slam-darts-prize-money-163358197.html); Matchplay (10/11/16/17/18 Legs) nach der Ausgabe 2024 laut Wikipedia/ESPN, Jahre weichen ab. **Geschätzt, nicht belegt:** Legs der Grand-Slam-Runden ab Viertelfinale, Pro Open, Premier Open, Challenge Cup, Amateur Open, Q-School. **Entscheidungssatz (WM):** zwei Legs Vorsprung nötig (Quelle: [Dartscorner](https://www.dartscorner.co.uk/blogs/darts-fun/world-darts-championship), `format.js`); angenommen ist Sudden Death bei Gleichstand auf Satzlegs + 2 (bei first to 3: 5:5), der genaue Wert ist nicht belegt. Gilt im Match, im schnellen Modell und im Druckmodell. **Bewusst weggelassen:** Double-in (World Grand Prix).
- **Der Mensch in der Welt:** Weltspieler `me` (`human: true`), von der Welt nicht entwickelt oder pensioniert; die Karriere ist die Quelle der Werte (`syncHuman`). Er startet nur in Turnieren, für die er sich angemeldet hat (`enterEvent`, eine Anmeldung je Woche) und für die er nach Rang/Tourkarte berechtigt und gesund ist (`humanCalendar` liefert den Grund bei Ablehnung).
- **Ablauf einer Woche:** Training der Karriere → `stepWorld`: KI entwickelt sich, alle Turniere laufen; hat der Mensch ein Spiel, hält die Woche an (`world.session` speichert das laufende Turnier, übersteht Neuladen). `resolveHumanMatch` setzt mit seinem Ergebnis (selbst gespielt im Matchbildschirm oder „Simulieren“) fort, bis zum nächsten Spiel oder Wochenende. Jedes Turnierspiel kostet Frische und gibt Erfahrung wie ein Match.
- **Oberfläche:** Reiter Kalender (zehn Wochen voraus, Anmelden/Abmelden mit Begründung, letzte Ergebnisse), Panel „Turnierspiel wartet“ im Training, eigene Zeile in der Weltrangliste hervorgehoben.
- **Bewusst nicht in Phase 4:** Reisezeit und -kosten, Startgelder, Sponsoren (kamen in Phase 5). Das schnelle Modell kennt Druck, Verschleiß und Frische seit der Nachkalibrierung (siehe unten), Konstanz wirkt nur über die Tagesform.
- **Nicht kalibriert:** Preisgelder und Feldgrößen sind Modellwerte, nicht an reale Turniere angelehnt (außer der WM-Grundstruktur; eine Suche fand zu Players-Championship- und WM-Preisgeld keine belastbare Quelle). Die Kartenlogik ist angelehnt an die PDC: 128 Karten, Top 64 der Order of Merit bleiben, der Rest über die Q-School (2024: 31 Karten aus beiden Q-Schools, 2025: 21 nach [Wikipedia](https://en.wikipedia.org/wiki/2025_PDC_Pro_Tour)); das Modell vergibt mit 2 × 16 mehr.
- **Aufstiegsweg des Menschen (Autopilot: Training nach empfohlenem Plan, jede Woche das höchste erlaubte Turnier, alle Spiele per „Simulieren“; Läufe über 10 Jahre in je einer Welt):**

| Typ | Verlauf |
|---|---|
| Wunderkind (4 Läufe) | Tourkarte im 1. Jahr, nach 4 Jahren Rang 2–37 (Ø 86–91) |
| Talent 79 | Karte nach 4 Jahren (Alter 22), Rang ~54 mit 28 (Ø 78) |
| Talent 56 | Karte nach 7 Jahren, Rang ~122 mit 28 (Ø 63) |
| Talent 40–57 (6 Läufe) | Ø 54–63 nach 10 Jahren, Rang 183–230, **keine Karte**, 0 Titel |

  Der Weg ist durch die Spielstärke begrenzt (Karte ab etwa Ø 62–70, je nach Feld), nicht durch die Turnierstruktur. Normale Talente (Talent 40–90 gleichverteilt) wachsen etwa 3 % unter der Kurve von `careerProgress` (zu Ø 36–46 mit 18, 59–72 mit 26, 63–76 mit 30), die Welt selbst entwickelt sich aber nach derselben Logik, der Mensch ist also nicht benachteiligt. Folge: Die schwächere Hälfte der „normalen“ Talente bleibt Semiprofi.
- **Schnelles Modell, persönliche Abweichungen:** Druckfaktor, Verschleiß und Frische vor dem Match wirken als Fähigkeitspunkte je Leg (nur die Abweichung vom Durchschnitt, der Normalfall steckt schon in den Koeffizienten). Test gegen die volle Simulation (extreme Paare Druck 0,7 gegen 1,4, Verschleiß 0,8 gegen 1,3, Ausdauer 40): Siegquote weicht um höchstens ~3 Prozentpunkte ab, Tests lassen 6 zu. Der Druck in einem Leg ist vereinfacht (Spielstandslage + Grundwert 0,1 für „Finish in Reichweite“, `PRESS_SCALE` 0,5 per Messung).

## 7. Ökonomie (Phase 5, `economy.js`; Trainer, Physio, Ausrüstung und Trainingstage entfielen mit der Entfernung der Eigensimulation)

### Preisgelder: Recherche und Zuordnung (Pfund)

Nur Webrecherche per Suchmaschine; Wikipedia und pdc.tv waren aus der Umgebung nicht abrufbar, die Werte stammen aus Zeitungs- und Statistikseiten (dartsnews.com, flashscore.com, salarysport.com, skysports.com u. a.). Nicht jede Saison ist gleich; die Quellen widersprechen sich teils bei den unteren Runden. Prüfe wichtige Werte bei der PDC nach.

| Spielturnier | Vorbild (Saison) | Sieger / Finale / HF / VF / L16 / L32 / L64 |
|---|---|---|
| Weltmeisterschaft | PDC-WM 2026/27 (Fonds 5 Mio., 128 Spieler) | 1.000.000 / 400.000 / 200.000 / 100.000 / 60.000 / 35.000 / 25.000 (Spiel hat 64 Spieler; L128 = 15.000 gibt es nicht) |
| Grand Slam | Grand Slam 2025 | 150.000 / 70.000 / 50.000 / 25.000 / 12.500, Gruppenaus 5.000 |
| Matchplay | World Matchplay 2025 (Fonds 800.000) | 200.000 / 100.000 / 50.000 / 30.000 / 15.000 / 10.000 (L32 nur aus einer Quelle) |
| Premier Open | World Grand Prix 2025 (Fonds 600.000) | 120.000 / 60.000 / 40.000 / 25.000 / 15.000 / 7.500 |
| Liga der Besten | Premier League 2025 | 275.000 / 125.000 / 85.000 ×2 / 60.000 für alle übrigen; zählt nicht für die Order of Merit |
| Pro Open | Players Championship 2026 (Fonds 150.000; 2025: 125.000) | 15.000 / 10.000 / 6.500 / 4.000 / 3.000 / 2.000 / 1.250 |
| Challenge Cup | Challenge Tour 2026 (Fonds 20.000) | 3.000 / 2.000 / übrige Stufen geschätzt (1.000 / 500 / 250 / 150 / 100) |

Nicht gefunden bzw. Modellwerte: Q-School, WM-Quali, Amateur Open (bleiben wie vorher), Startgelder und Reisekosten (`EVENT_COSTS`), Sponsoren, Exhibition-Beträge. Die UK-Open-Werte (2025: 110.000 / 50.000 / 30.000 / 15.000 / 10.000 / 5.000 / 2.500) liegen vor, das Spiel hat dafür kein Turnier.
Die Rangliste (24 Monate Preisgeld) zählt alle Turniere außer der Liga. Im echten Sport gibt es getrennte Ranglisten für Challenge und Development Tour und die Q-School zahlt kein Preisgeld; das Spiel vereinfacht das.

**Prüfung der Wirtschaft (Simulation, fester Spieler, jedes Jahr das höchste erlaubte Turnier):** Welt nach 3 Jahren: Rang 1 ≈ 2,3 Mio. in 24 Monaten, Rang 64 ≈ 120.000 (die Quelle nennt für die Players-Championship-Liste „Top 50 über 100.000“, das passt in der Größenordnung). Spielerstärke 40 → Rang ≈ 240, Kasse bleibt um 1.000; 70 → Rang ≈ 110, ≈ 50.000 nach 4 Jahren; 85 → Rang ≈ 36, ≈ 450.000; 95 → Rang 3, ≈ 2,5 Mio. Kosten und Sponsorbeträge blieben unverändert, weil sie nicht belegt sind und sich das Verhältnis zu den echten Preisgeldern als plausibel erwies.

### Exhibitions und Trainingsspiele

- **Exhibitions** (`economy.js`): Je Woche entsteht mit Wahrscheinlichkeit 0,25 + Ruf/200 eine Einladung (höchstens 2 offen, 4 Wochen gültig). Gegner: Spieler der Welt aus den Rängen 1 bis max(16, eigener Rang). Antrittsgeld 100 + 0,15 · Ruf² (Ruf 100 ≈ 1.600), Siegprämie 30 %, Reise 60, Format erster auf 3 Legs. Zählt nicht für die Rangliste, wohl aber für Werte, Chronik und Ruf (+1 Sieg, +0,4 Niederlage). Alle Beträge sind Modellwerte.
- **Trainingsspiele** (`drills.js`, `ui/drill-ui.js`): 18 Übungen nach der Übungsliste von DartsMind (App-Store-Beschreibung: Around the Clock, JDC Challenge, 41-60, Catch 40, 9 Darts Double Out (121/81), 99 Darts at XX, Round the World, Bob's 27, Random Checkout, 170, Cricket Count Up, Count Up). Die Regeln der App selbst waren nicht abrufbar; ich habe die allgemein veröffentlichten Regeln umgesetzt (Quellen: dolfdarts.com, aimdarts.co.uk, dartcounter.net, godartspro.com, gran-darts.com). Wo sie abweichen, steht es hier. Wirkung auf die Werte: **Average** (Scoring-Runde, Count Up: Darts und Punkte), **Doppelquote** (nur Doppelversuche und -treffer, nie der Average) oder **nur Protokoll** (Sitzung gespeichert, keine Wirkung auf die Schätzung).
  - *Scoring-Runde* (20 Aufnahmen), *Count Up* (8 Aufnahmen, Summe): Average.
  - *99 Darts at XX* (33 Aufnahmen, Treffer zählen): Ziele T20, T19, D20, D16, Bull; bei Doppelzielen Doppelquote, sonst Protokoll. Die genauen DartsMind-Regeln fand ich nicht; eine Quelle kennt eine ähnliche Übung mit Nullsetzen bei drei Fehlwürfen, das habe ich nicht übernommen.
  - *Bob's 27*: D1–D20, Treffer + 2n je Treffer, Fehl − 2n, Ende bei ≤ 0. *Round the World (Doppel)*: D1–D20 und Bull-Doppel nacheinander, Dart für Dart (Variante „Practice Double Out“). Beide: Doppelquote ohne Finish-Druck.
  - *9 Darts Double Out (121 / 81)*: Start 121 oder 81, 9 Darts, 10 Versuche. Erfolg: nächster Wert; Erfolg in 3 Darts: neue Basis; Misserfolg: zurück zur Basis (Regel aus zwei Quellen; sie unterscheiden sich im Detail, andere Varianten setzen um 1 zurück).
  - *Random Checkout* (2–170 ausmachbar, 3 Darts), *Checkout 41–60* (3 Darts), *Catch 40* (61–100 in höchstens 6 Darts, 10 Versuche): zählen die tatsächlich geworfenen Doppel-Darts und Treffer und kommen dem Matchfinish am nächsten. Zu „41-60“ von DartsMind fand ich keine Regel; das ist meine Lesart nach dartcounter.net (Random Checkout mit 41–60-Bereich).
  - *170 Checkout*: 10 Versuche T20, T20, Bull; Protokoll. *Around the Clock*: 1–20 und Bull, Dart für Dart; Protokoll. *Cricket Count Up*: 20, 19, 18, 17, 16, 15, Bull, zuletzt frei; Marks zählen; Protokoll (eine Quelle).
  - *JDC Challenge*: Shanghai 10–15 (3 Darts je Zahl, Single/Double/Triple zum Nennwert, +100 bei allen dreien in einer Aufnahme), Doppel 1–20 und Bull (je 1 Dart, Doppel 50, Bull 100), Shanghai 15–20; 57 Darts, höchstens 3380. Stufen: ab 0 Weiß, 150 Lila, 300 Gelb, 450 Grün, 600 Blau, 700 Rot, 850 Schwarz (Quellen: dolfdarts.com, aimdarts.co.uk; Grenzen variieren geringfügig). Nur der Doppelteil geht in die Doppelquote ein.
  - Das Trainingsmatch gegen einen Gegner bleibt zusätzlich.


- **Einnahmen:** Preisgeld je Runde, Sponsoren (Angebot alle 8 Wochen, 6 Wochen gültig; Wochenzahlung (20 + 0,05·Ruf²) ±20 %, Titelbonus, Laufzeit 26/52/104 Wochen, Kündigung bei Ranglistenplatz schlechter als Grenze), Nebenjob (130 £/Woche).
- **Ausgaben:** Lebenshaltung 120 £/Woche, Startgeld und Reise je Turnierstufe (`EVENT_COSTS`). Startkapital 2000 £.
- **Pleite = Hindernis, kein Game-Over:** bei negativer Kasse sind bezahlte Turniere gesperrt. Rutscht man ohne Nebenjob ins Minus, geht die Figur automatisch wieder arbeiten (`forcedJob`), sonst gäbe es keinen Weg zurück.
- **Reputation:** Grundwert aus dem Ranglistenplatz plus abklingender Schub durch Titel; schaltet bessere Sponsorangebote frei.
- **Messung:** siehe „Prüfung der Wirtschaft“ oben (die ältere Messung mit simuliertem Training und den alten Preisgeldern ist überholt).
- **Bewusst nicht umgesetzt:** Exhibitions (im Konzept genannt, aber noch keine Einladungslogik), Spitzen/Tips als Ausrüstungsteil.

## 7b. Real-Life-Modus (`reallife.js`, `ui/real-ui.js`)

Du spielst die Karriere selbst: Matches und Übung am echten Board, die App führt Welt, Turniere, Kalender, Rangliste und Finanzen.

- **Start mit Testphase:** Keine Selbsteinschätzung. Vor dem ersten Spieltag wirfst du 10 Legs 501 ohne Gegner (`RealMatch` mit `solo`, Dummy-Gegner `GHOST`); ohne Gegner kommst du in jedem Leg zum Finish, so entstehen genug Doppelversuche. Average und Doppelquote daraus sind die Startwerte; bis dahin sind „Woche abschließen“ und Matches gesperrt. Mit rund 40 Doppelversuchen ist die Doppelquote nur auf etwa ±5 Prozentpunkte genau (Binomial), sie schärft sich mit jedem Match. Ein Hobbyspieler (Ø ~45) beginnt am unteren Ende der Welt.
- **Match:** `RealMatch` erweitert `Match`. Du tippst jede Aufnahme (0–180) ein, bei Finish die benötigten Darts, optional die Darts auf Doppel; Überwerfen oder Rest 1 zählt als Bust. Der Gegner wirft im Wurfmodell (Druck, Müdigkeit, Tagesform wie sonst). Statistik (Average, First 9, Doppelquote, 100+/140+/180) kommt aus denselben Aufnahmen wie im Simulationsmatch. Rückgängig (12 Schritte), Pause/Fortsetzen (eigener Spielstand `darts:realmatch`) sind eingebaut.
- **Werte aus echten Würfen:** Es gibt nur zwei Werte: Scoring ← Match-Average, Doppel ← Doppelquote, über Tabellen aus der Matchsimulation (Average 28,5/47/74,6/94,9 ↔ Attribut 15/45/75/95; Doppelquote 4,4/11/25,8/37,8 % ↔ 15/45/75/95). Die Schätzung mischt alle eingetragenen Sitzungen (Test, Match, Training), neuere zählen mehr (Halbwertszeit 26 Wochen). Konstanz, Mental und Ausdauer gibt es im Real-Life-Modus nicht mehr: Du wirfst selbst, und sie lassen sich aus Aufnahmen nicht messen (die Streuung der Aufnahmen hängt kaum von der Konstanz ab: ≈ 34 bei Konstanz 10 bis 90). Intern stehen sie neutral auf 50 und wirken nur bei „Simulieren“. Training, Erschöpfung, Verletzungen, Trainer/Physio und Ausrüstung entfallen.
- **Eingabearten:** (1) Zahl: Aufnahme-Score eintippen. (2) Scheibe antippen: jeder Dart einzeln auf einer gezeichneten Scheibe; Bust, Finish, Doppelversuche und 180er rechnet die Matchengine selbst (`RealMatch.enterDart`). (3) Kamera (`vision.js`, `ui/camera-ui.js`): Handy auf dem Stativ, einmal vier Punkte antippen (Draht 20|1, 6|10, 3|19, 11|14 am äußeren Doppelrand) → Homographie Bild → Scheibe (1 Pixel = 1 mm). Danach entzerrt die App jedes Bild, vergleicht es mit dem Referenzbild, wartet auf Ruhe im Bild, findet neue Flecken und schätzt die Dart-Spitze. Jeder Dart wird als **Vorschlag** angezeigt: OK, auf den richtigen Punkt tippen oder verwerfen. Gezogene Darts und Hand im Bild erkennt der `Tracker`. Die Vorschlagsquote (ohne Korrektur / gesamt, mittlere Abweichung) wird gezählt und angezeigt.
- **Kamera: was belegt ist und was nicht:** Getestet sind Geometrie (Homographie, Entzerrung), Fleck-Suche, Hand-/Zieh-Erkennung und der Ablauf mit **künstlich erzeugten** Bildern, in denen der Dart nach derselben Annahme gezeichnet ist, die die Spitzenschätzung nutzt (Punkte über der Scheibe werden im entzerrten Bild von der Kameramitte weggeschmiert, die Spitze liegt am Ende des Flecks nahe der Kameramitte). Wie genau das bei echten Darts, Licht, Linse und Winkel ist, ist **ungemessen**; die Spitze ist im Bild verdeckt, ein Doppelring ist nur 8 mm breit. Deshalb gibt es keine stille Übernahme als Standard: Vorschlag bestätigen, korrigieren oder (bewusst zuschaltbar) automatisch übernehmen mit Rückgängig. Ein gelerntes Modell (z. B. DeepDarts: 94,7 % richtige Gesamtscores bei frontalen Smartphone-Bildern, 84,0 % bei wechselnden Winkeln; McNally et al. 2021, arXiv 2105.09880) wäre der nächste Ausbau, braucht aber Gewichte, ein Browser-Format und echte Trainings-/Testbilder.
- **Handy:** „Scheibe antippen“ ist der Standard. Bei Touch liegt das Fadenkreuz 64 Pixel über dem Finger und das Feld steht groß darüber (z. B. „T20 · 60“); gewertet wird beim Loslassen, vorher kann man ziehen und nachkorrigieren. Die App ist installierbar (Manifest, Icons) und läuft nach dem ersten Laden offline (Service Worker: Netz zuerst, sonst Cache). Während eines Real-Matches bleibt der Bildschirm an (Screen Wake Lock, wo der Browser ihn anbietet). Layout geprüft bei 390×844 (ganze Scheibe ohne Scrollen sichtbar, kein horizontales Scrollen). Nicht geprüft: echte Geräte (iOS Safari, Android Chrome); die Tests laufen in einem emulierten Chromium.
- **Zeit:** „Woche abschließen“ geht erst, wenn kein Turnierspiel offen ist. Optional Kurzformat (Legs und Sätze halbiert); der Turnierbaum bekommt dann ein Ergebnis im vollen Format (Sieger volles Maß, Verlierer seine echten Legs, höchstens Maß − 1). „Simulieren“ bleibt für Spiele, die du nicht werfen willst.
- **Grenzen:** Die Eingaben prüft niemand außer dir; Kalibrierung gilt für das Wurfmodell, nicht für reale Statistiken (reale Spieler streuen anders). Die Tabellen sind Modellwerte.

## 7c. Historie, Rekorde, Spielstände (`history.js`, `saves.js`, `ui/chart.js`)

- **Chronik:** Jedes beendete Match (simuliert, Real-Life, Turnier, Freundschaftsspiel) wird in `career.matches` gespeichert (höchstens 1500): Woche, Gegner, Ergebnis in Legs, Turnier/Runde und, wo es Würfe gibt, Average, Darts, Doppelquote, 180er, Finish, Bestleg. Simulierte Spiele über „Simulieren“ haben keine Würfe, zählen also nur für die Bilanz.
- **Tab „Historie“:** Bestwerte (Siege/Niederlagen, Serie, bester Match-Average, höchstes Finish, bestes Leg, 180er, Titel), im Real-Life-Modus zwei Verlaufsdiagramme (geschätzter Average und Doppelquote über die Wochen, plus Average je Match als Punkte; ● Sieg, ○ Niederlage), Bilanz gegen Gegner (ab 3 Duellen „Rivale“, Form der letzten 5), letzte Matches, Titel. Die Diagramme haben eine Mindestspanne der Achse, damit Rauschen nicht wie ein Trend aussieht. Average-Rekorde zählen erst ab 30 Darts im Match.
- **Spielstände:** Mehrere Karrieren; die aktive liegt unter den festen Schlüsseln, die anderen als Block `darts:slot:<id>`, Verzeichnis `darts:slots`. Neue Karriere = neuer Spielstand (nichts wird mehr überschrieben); Laden, Umbenennen, Löschen im Menü. Ein Altbestand ohne Verzeichnis wird als erster Spielstand übernommen.
- **Export/Import:** Datei `darts-<name>-woche<n>.json` (App-Kennung, Format 1, Karriere, Welt, laufendes Real-Match). Import prüft Kennung, Format und Karriere; eine Welt anderer Version wird verworfen und neu aufgebaut. Alles liegt sonst nur im Browser-Speicher (die App bittet per `navigator.storage.persist()` darum, ihn nicht zu räumen, was der Browser ablehnen darf). Eine Karriere samt Welt ist ~350 KB; bei vollem Speicher meldet die App das, statt still zu verlieren.
- **Nicht umgesetzt:** Verlauf der Werte im Simulationsmodus (es gibt dort kein gespeichertes Zeitreihen-Log), Jahresstatistiken und Ranglistenverlauf.

## 7d. Meine Karriere und Weltstatistik (`mystats.js`, `worldstats.js`)

- **Meine Karriere** (Kachel auf dem Dashboard): Kennzahlen je Zeitraum (4 Wochen, 13 Wochen, Saison, 52 Wochen, gesamt) und Art (alle, Turnier, Exhibition, Training) mit Vergleich zum vorherigen Zeitraum: Average, Doppelquote, 180er/140+/100+, First-3-Darts-Ø, First-9-Darts-Ø, höchstes Finish, bestes Leg. Grundlage sind die Match-Datensätze (`history.js`, neue Felder `pts, c140, c100, f3p, f3v, f9p, f9d`); ältere Datensätze ohne diese Felder zählen bei First 3/First 9 nicht mit.
- **Welt** (Kachel): Order of Merit samt Saisonrennen, Turniersieger je Turnier und Jahr, Spielerstatistik mit Profil und Direktvergleich, Rekorde (Karrieregewinn, meiste Titel, Nr. 1 und Weltmeister je Jahr, Feldstatistik, Nachrichten). Die Welt speichert dafür `winners` (ab Pro Open) und `earn` (alle Preisgelder inkl. Liga); die Aufzeichnung beginnt mit dieser Version, ältere Saves starten leer.

## 7e. Weltskalierung (`scale.js`)

Echte Würfe erreichen selten Profi-Niveau. Damit der Weg vom Dorfklub zur WM trotzdem spielbar bleibt, werden die Gegner **nur in deinen eigenen Matches** abgeschwächt (Turnier- und Exhibition-Matches; die festen Trainingsgegner bleiben). KI gegen KI, Rangliste, Preisgelder und Welt bleiben unverändert.

- Abbildung je Wert (Scoring, Doppel, Finish): `r' = base + k · (r − lo)`, nie über dem echten Wert. `lo` = 5. Perzentil der Welt, `base` = dein Wert nach der Testphase (bleibt fest, damit dein Fortschritt zählt), `k` = Stufe: Dorfliga 0,4 · Standard 0,55 · Ehrgeizig 0,75 · Echte Welt 1.
- Beispiel (Welt Seed 5, Start Ø 45): Weltspitze Ø 65 / 74 / 85 / 93; Feldmitte Ø 54 / 58 / 64 / 65. Du startest also unten im Feld (Rang ≈ 480) und musst dich real verbessern. Für einen Start bei Ø 60 wirkt die Skalierung kaum noch (Stufe Standard: Spitze Ø 91).
- Stufe wählbar im Dashboard („Weltstärke“); ältere Karrieren bekommen die Ankerwerte beim ersten Welt-Match aus den aktuellen Werten.
- Nicht gemessen: wie schnell sich echtes Training in Rang übersetzt. Die Stufen sind Modellwerte.

## 7f. Pub-Liga (`liga.js`)

Ligabetrieb neben den Turnieren, freiwillig. Zustand in `career.liga`, unabhängig von Welt und Weltrangliste.

- Fünf Klassen zu acht Spielern: Kneipenliga, Kreisliga, Bezirksliga, Landesliga, Bundesliga (Erster auf 3, 3, 4, 4, 5 Legs).
- Hin- und Rückrunde: 14 Spieltage in 20 Wochen, neue Saison alle 24 Wochen. Zwei steigen auf, zwei ab, in allen Klassen.
- Ein Spieltag und ein Turnier passen in dieselbe Woche; das Ligaspiel kommt vor dem Wochenabschluss. Nichtantritt zählt 0:n.
- Alle anderen Spiele rechnet `quicksim.js`. Gegnerstärke wie in 7e gestaucht, aber um einen eigenen Bezugspunkt (`REF`): Wer auf
  Startniveau bleibt, steigt aus der Kneipenliga in rund 70 % der Saisons auf, aus der Kreisliga in rund 30 %, aus der Bezirksliga fast nie
  (Messung über `quickMatch`, Weltstärke Standard).
- Preisgelder (Platz 1–3) und Ruf für den Titel sind Modellwerte. Spieler und Kneipen sind erfunden.

## 7g. Saisonkalender nach PDC 2027 (`season.js`, `calendar.js`)

Termine und Orte folgen dem PDC-Kalender 2027; Spielwoche 1 ist der 4. bis 10. Januar 2027. Spätere Saisons wiederholen dieselben Wochen.

- Quellen (über die Websuche gelesen, die Seiten selbst waren aus der Umgebung nicht abrufbar): pdc.tv „European Open & historic French event
  headline 2027 PDC calendar“ (25.09.2026), pdpa.co.uk „2027 PDC Calendar“ samt Kalenderseiten für Players Championship und Challenge Tour,
  live-darts.com und dartsnews.com für die Einzeltermine der European Tour. Nicht bestätigt: WM-Qualifikation und WM 2027/28.
- Zwei Plätze je Woche: unter der Woche Players Championship, am Wochenende alles andere. Auch der Mensch kann beides spielen.
- Vereinfachungen: Die 34 Players Championships liegen in 17 Zweierblöcken, die 18 Challenge-Tour-Turniere in 6 Dreierblöcken. Ein Block ist
  ein Turnier um das Preisgeld aller Tage. Die Premier League wird in der Woche ihres Finalabends gespielt. World Cup, World Series Finals und
  die 16 Ligaabende stehen nur als Hinweis im Kalender. Major-Felder kommen aus der Weltrangliste statt aus eigenen Qualifikationslisten.
- Preisgelder neu: European Tour (35.000 / 15.000 / 10.000 / 8.000 / 5.000 / 3.500 / 2.000), European Championship (150.000 / 80.000 / 50.000 /
  35.000 / 20.000 / 7.500), Players Championship Finals (130.000 / 70.000 / 40.000 / 27.500 / 15.000 / 7.000 / 4.000) und World Masters
  (100.000 / 50.000 / 30.000 / 17.500 / 10.000 / 5.000), alle 2026. UK Open 2026: Fonds 750.000, Sieger 120.000, Finalist 60.000 belegt, der
  Rest ist auf den Fonds hochgerechnet. European Open 2027: nur Fonds 750.000 und 160 Spieler belegt, Verteilung wie UK Open angenommen.
  Players Championship Finals 2027 mit 128 Spielern: 2.000 für die erste Runde ist geschätzt.
- Messung (zwei Welten, 160 Wochen, vorher → nachher): Rang 1 ≈ 2,5 → 3,1 Mio., Rang 32 ≈ 230.000 → 300.000, Rang 64 ≈ 102.000 → 117.000,
  Rang 128 ≈ 36.500 → 35.000; 126 Tourkarten wie zuvor.
- Alte Spielstände laufen weiter; Siege im früheren „Premier Open“ bleiben in der Chronik.

## 7h. Echte Profis (`data/pros.js`, `realworld.js`)

Die Welt startet mit 258 echten Spielern (Stand 3. Januar 2027); 222 erfundene Spieler füllen die 480 Plätze unterhalb der Profis auf.

| Angabe | Herkunft | Abdeckung |
|---|---|---|
| Name, Rang, Preisgeld | Order of Merit, dartsrankings.com | 258 von 258 |
| Land | Wikipedia (Tourkarten-Liste, Turnierseiten), für alle 128 Tourkarten gegengeprüft | 258 von 258 |
| Average | einfaches Mittel der Match-Averages aus den Wikipedia-Seiten der PDC-Turniere 2026 bis zur WM 2027 | 228 von 258 |
| Geburtsdatum | Wikipedia-Spielerseiten | 149 von 258 |
| Tourkarte bis Ende 2027 | Karten aus Q-School 2026, Challenge und Development Tour 2025 | 33 |

- **Kein offizieller Saisonwert:** Wikipedia nennt Averages nicht für jedes Match. Vergleich mit den veröffentlichten Werten vom August 2026 (dartsnews.com): Littler 101,9 (101,9), Humphries 100,0 (101,1), Price 99,0 (99,4), Nijman 98,0 (97,6), van Gerwen 96,8 (96,8), Doets 96,6 (96,6).
- **Geschätzt:** Doppelstärke, Konstanz, Mental, Ausdauer, Talent und Alterungsprofil (keine frei nutzbare Quelle); fehlende Averages aus dem Rang (Ø = 101,2 − 1,63 · log2(Rang), ab Platz 64 steiler, an die Daten angepasst), bei wenigen Matches Mischung aus beidem (6 Matches Gewicht für den Rang). Im Profil eines Spielers steht, was geschätzt ist.
- **Startrangliste:** Die 104 Wochen Vorgeschichte werden simuliert und je Spieler auf das echte Preisgeld skaliert. So stimmt der Startrang genau, und das Geld läuft nach und nach aus. Ab Woche 1 entscheidet die Simulation.
- **Nachwuchs:** bleibt erfunden, ist neben den echten Profis aber stärker als zuvor (`REAL_YOUTH`), sonst verflacht die Spitze. Gemessen über 15 Jahre: Stärke auf Platz 1/16/64/128 von 100/95/92/89 auf rund 100/96/91/86, noch 80 bis 90 echte Profis aktiv.
- **Weltstärke:** Unter echten Profis liegen Platz 1 und Platz 250 nur rund 15 Average-Punkte auseinander. `worldCurve` legt jede Stärke nach ihrem Platz im Feld auf die Verteilung der früheren Welt, damit der Weg vom Amateur zur Spitze für den Spieler gleich lang bleibt (Gegner-Averages je Turnier vorher/nachher höchstens 2 Punkte auseinander im Mittel). „Echte Welt“ nutzt die Averages unverändert.
- **Laufende Karrieren** behalten ihre Welt, bis der Spieler den Tausch bestätigt (`withRealPros`): Woche, eigene Werte, Preisgeld, Tourkarte, Anmeldungen und Siege bleiben; Siegerlisten und Jahreswertungen der erfundenen Spieler entfallen.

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
  vision.js     Kamera: Kalibrierung, Entzerrung, Dart-Suche, Tracker
  history.js    Matchchronik, Rekorde, Bilanz, Verlauf
  saves.js      Spielstände, Export/Import
  reallife.js   Real-Life: Logbuch, Schätzung der Werte, Match mit eingetippten Aufnahmen
  economy.js    Kasse, Kosten, Sponsoren, Reputation, Exhibitions
  drills.js     Trainingsspiele (Scoring-Runde, Bob's 27)
  tournament.js Turnierformate (K.-o., Gruppen, Liga) als JSON-Zustandsmaschine
  calendar.js   Turnierkalender, Berechtigung, Feldbesetzung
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
| Rechtliches | Seit 7g echte Turniernamen, seit 7h echte Spielernamen mit Statistiken: privates Hobbyprojekt ohne Gewinnabsicht, aber Seite und Repository sind öffentlich. Vor einer Weitergabe oder Veröffentlichung im größeren Rahmen klären (Namensrecht der Spieler, Marken der PDC). Keine Fotos, Logos oder Originaltöne. |
| Spielstand-Kompatibilität | Versionsnummer + Migrationstests ab der ersten Karriere-Version |

**Annahmen, die du bestätigen solltest:** Sprache der Oberfläche ist Deutsch; eine Karriere dauert viele Jahre (Zeitraffer pro Woche mit Unterbrechung bei Ereignissen); das Spiel ist nicht für Mobilgeräte optimiert (Phase 7).
