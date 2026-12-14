# Darts Manager (Solo Career)

Siehe [CONCEPT.md](CONCEPT.md) für Konzept, Architektur und Fahrplan. Aktueller Stand: Phase 2 (Spielerentwicklung) auf der 501-Matchengine.

```
npm install
npm run dev        # Spiel im Browser
npm test           # Vitest (Regeln, Wurfmodell, KI, Kalibrierung, Speichern, Entwicklung)
npm run calibrate  # Tabelle Fähigkeit ↔ Average ↔ Doppelquote
npm run build
```

Steuerung im Match: Klick auf die Scheibe setzt das Ziel, Pfeiltasten verschieben es (Umschalt: grob), Leertaste/Enter wirft.
