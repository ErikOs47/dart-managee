// Fiktive Gegner für Phase 1 (Testmodus). Die Weltgenerierung mit Hunderten Spielern kommt später.
// Fähigkeit ≈ 3-Dart-Average bei gleich starken Gegnern (siehe tests/calibration.test.js).
export const OPPONENTS = [
  { id: 'opp-kneipe', name: 'Bernd "Bierdeckel" Vogt', tier: 'Kneipe', ratings: { scoring: 34, doubles: 26, checkout: 30, consistency: 40, mental: 45, stamina: 55 }, style: { scoringTarget: 20, favDouble: 16, aggression: 0.8 } },
  { id: 'opp-liga', name: 'Carla Reimann', tier: 'Liga', ratings: { scoring: 55, doubles: 50, checkout: 55, consistency: 60, mental: 55, stamina: 60 }, style: { scoringTarget: 19, favDouble: 16, aggression: 0.4 } },
  { id: 'opp-semi', name: 'Jonas "Der Zahnarzt" Pfeil', tier: 'Semiprofi', ratings: { scoring: 70, doubles: 74, checkout: 70, consistency: 65, mental: 60, stamina: 65 }, style: { scoringTarget: 20, favDouble: 20, aggression: 0.5 } },
  { id: 'opp-tour', name: 'Mateo Quintero', tier: 'Tour-Profi', ratings: { scoring: 84, doubles: 78, checkout: 85, consistency: 72, mental: 70, stamina: 70 }, style: { scoringTarget: 20, favDouble: 16, aggression: 0.9 } },
  { id: 'opp-top', name: 'Ewan "Ice" McKenzie', tier: 'Weltspitze', ratings: { scoring: 94, doubles: 90, checkout: 95, consistency: 88, mental: 90, stamina: 80 }, style: { scoringTarget: 20, favDouble: 20, aggression: 1 } },
];

export const START_LEVELS = [
  { id: 'new', label: 'Unbekannter Amateur', ratings: { scoring: 40, doubles: 32, checkout: 35, consistency: 45, mental: 50, stamina: 55 } },
  { id: 'club', label: 'Vereinsspieler', ratings: { scoring: 60, doubles: 54, checkout: 60, consistency: 60, mental: 55, stamina: 60 } },
  { id: 'pro', label: 'Tour-Karte (Test)', ratings: { scoring: 82, doubles: 76, checkout: 80, consistency: 72, mental: 68, stamina: 70 } },
];
