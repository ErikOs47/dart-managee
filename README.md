# Darts Manager (Solo Career)

Siehe [CONCEPT.md](CONCEPT.md) für Konzept, Architektur und Fahrplan. Aktueller Stand: Nur noch Real-Life-Karriere (eigene echte Würfe, keine Simulation des eigenen Spielers; Ökonomie auf Turnieren, Kalender, dein Spieler als Teilnehmer) auf Spielerentwicklung und 501-Matchengine.

```
npm install
npm run dev        # Spiel im Browser
npm test           # Vitest (Regeln, Wurfmodell, KI, Kalibrierung, Speichern, Entwicklung)
npm run calibrate  # Tabelle Fähigkeit ↔ Average ↔ Doppelquote
node scripts/fit-quicksim.js  # Regression für das schnelle KI-Modell
npm run build
```

Eingabe im Match: Zahl eintippen, auf die Scheibe tippen (Standard) oder Kamera (experimentell). Der Gegner wird simuliert.
