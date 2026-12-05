// Where NFL games are played: nflverse's stadium_id (games file) to latitude and longitude, from public stadium
// locations. Used for the away team's travel (register entry 2026-12-05-nfl-game-model-history) and for the weather
// forecast at outdoor games. A stadium_id that is not here gives travel 0 and no forecast, and is counted.

export type Stadium = { lat: number; lon: number; name: string };

export const STADIUMS: Record<string, Stadium> = {
  ATL00: { lat: 33.758, lon: -84.401, name: "Georgia Dome" },
  ATL97: { lat: 33.755, lon: -84.401, name: "Mercedes-Benz Stadium" },
  BAL00: { lat: 39.278, lon: -76.623, name: "M&T Bank Stadium" },
  BOS99: { lat: 42.091, lon: -71.264, name: "Foxboro Stadium" },
  BOS00: { lat: 42.091, lon: -71.264, name: "Gillette Stadium" },
  BRG00: { lat: 30.412, lon: -91.184, name: "Tiger Stadium (LSU)" },
  BUF00: { lat: 42.774, lon: -78.787, name: "Highmark Stadium" },
  BUF01: { lat: 43.641, lon: -79.389, name: "Rogers Centre" },
  CAR00: { lat: 35.226, lon: -80.853, name: "Bank of America Stadium" },
  CHI98: { lat: 41.862, lon: -87.617, name: "Soldier Field" },
  CHI99: { lat: 40.099, lon: -88.236, name: "Memorial Stadium (Champaign)" },
  CIN99: { lat: 39.097, lon: -84.507, name: "Cinergy Field" },
  CIN00: { lat: 39.095, lon: -84.516, name: "Paycor Stadium" },
  CLE00: { lat: 41.506, lon: -81.7, name: "Huntington Bank Field" },
  DAL99: { lat: 32.84, lon: -96.911, name: "Texas Stadium" },
  DAL00: { lat: 32.748, lon: -97.093, name: "AT&T Stadium" },
  DEN99: { lat: 39.744, lon: -105.02, name: "Mile High Stadium" },
  DEN00: { lat: 39.744, lon: -105.02, name: "Empower Field at Mile High" },
  DET99: { lat: 42.646, lon: -83.255, name: "Pontiac Silverdome" },
  DET00: { lat: 42.34, lon: -83.046, name: "Ford Field" },
  FRA00: { lat: 50.069, lon: 8.645, name: "Deutsche Bank Park" },
  GER00: { lat: 48.219, lon: 11.625, name: "Allianz Arena" },
  GNB00: { lat: 44.501, lon: -88.062, name: "Lambeau Field" },
  HOU00: { lat: 29.685, lon: -95.411, name: "NRG Stadium" },
  IND99: { lat: 39.763, lon: -86.163, name: "RCA Dome" },
  IND00: { lat: 39.76, lon: -86.164, name: "Lucas Oil Stadium" },
  JAX00: { lat: 30.324, lon: -81.637, name: "EverBank Stadium" },
  KAN00: { lat: 39.049, lon: -94.484, name: "Arrowhead Stadium" },
  LAX97: { lat: 33.864, lon: -118.261, name: "StubHub Center" },
  LAX99: { lat: 34.014, lon: -118.288, name: "Los Angeles Memorial Coliseum" },
  LAX01: { lat: 33.953, lon: -118.339, name: "SoFi Stadium" },
  LON00: { lat: 51.556, lon: -0.28, name: "Wembley Stadium" },
  LON01: { lat: 51.456, lon: -0.341, name: "Twickenham Stadium" },
  LON02: { lat: 51.604, lon: -0.066, name: "Tottenham Hotspur Stadium" },
  MAD01: { lat: 40.453, lon: -3.688, name: "Bernabeu" },
  MEL00: { lat: -37.82, lon: 144.983, name: "Melbourne Cricket Ground" },
  MEX00: { lat: 19.303, lon: -99.15, name: "Estadio Azteca" },
  MIA00: { lat: 25.958, lon: -80.239, name: "Hard Rock Stadium" },
  MIN00: { lat: 44.974, lon: -93.258, name: "Metrodome" },
  MIN01: { lat: 44.974, lon: -93.258, name: "U.S. Bank Stadium" },
  MIN98: { lat: 44.977, lon: -93.225, name: "TCF Bank Stadium" },
  MUN01: { lat: 48.219, lon: 11.625, name: "FC Bayern Munich Stadium" },
  NAS00: { lat: 36.166, lon: -86.771, name: "Nissan Stadium" },
  NOR00: { lat: 29.951, lon: -90.081, name: "Caesars Superdome" },
  NYC00: { lat: 40.812, lon: -74.074, name: "Giants Stadium" },
  NYC01: { lat: 40.814, lon: -74.074, name: "MetLife Stadium" },
  OAK00: { lat: 37.752, lon: -122.201, name: "Oakland Coliseum" },
  PAR00: { lat: 48.924, lon: 2.36, name: "Stade de France" },
  PHI99: { lat: 39.906, lon: -75.171, name: "Veterans Stadium" },
  PHI00: { lat: 39.901, lon: -75.168, name: "Lincoln Financial Field" },
  PHO99: { lat: 33.426, lon: -111.933, name: "Sun Devil Stadium" },
  PHO00: { lat: 33.528, lon: -112.263, name: "State Farm Stadium" },
  PIT99: { lat: 40.447, lon: -80.016, name: "Three Rivers Stadium" },
  PIT00: { lat: 40.447, lon: -80.016, name: "Acrisure Stadium" },
  RIO00: { lat: -22.912, lon: -43.23, name: "Maracana Stadium" },
  SAN00: { lat: 29.417, lon: -98.479, name: "Alamodome" },
  SAO00: { lat: -23.545, lon: -46.474, name: "Arena Corinthians" },
  SDG00: { lat: 32.783, lon: -117.12, name: "Qualcomm Stadium" },
  SEA98: { lat: 47.595, lon: -122.332, name: "Kingdome" },
  SEA99: { lat: 47.65, lon: -122.302, name: "Husky Stadium" },
  SEA00: { lat: 47.595, lon: -122.332, name: "Lumen Field" },
  SFO00: { lat: 37.714, lon: -122.386, name: "Candlestick Park" },
  SFO01: { lat: 37.403, lon: -121.97, name: "Levi's Stadium" },
  STL00: { lat: 38.633, lon: -90.188, name: "Dome at America's Center" },
  TAM00: { lat: 27.976, lon: -82.503, name: "Raymond James Stadium" },
  VEG00: { lat: 36.091, lon: -115.184, name: "Allegiant Stadium" },
  WAS00: { lat: 38.908, lon: -76.864, name: "Northwest Stadium" },
};

/** Great-circle miles between two points. */
export function miles(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(b.lat - a.lat);
  const dLon = r(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}
