# Darts Manager (Solo Career)

Siehe [CONCEPT.md](CONCEPT.md) für Konzept, Architektur und Fahrplan. Aktueller Stand: Phase 5 und Real-Life-Modus (eigene echte Würfe; Ökonomie und Ausrüstung auf Turnieren, Kalender, dein Spieler als Teilnehmer) auf Spielerentwicklung und 501-Matchengine.

```
npm install
npm run dev        # Spiel im Browser
npm test           # Vitest (Regeln, Wurfmodell, KI, Kalibrierung, Speichern, Entwicklung)
npm run calibrate  # Tabelle Fähigkeit ↔ Average ↔ Doppelquote
node scripts/fit-quicksim.js  # Regression für das schnelle KI-Modell
npm run build
```

Steuerung im Match: Klick auf die Scheibe setzt das Ziel, Pfeiltasten verschieben es (Umschalt: grob), Leertaste/Enter wirft.
