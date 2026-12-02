import type {
  Difficulty,
  FixKind,
  HoldEntry,
  HoldScenario,
  HoldWeather,
  Navaid,
  TurnDirection,
  Turbulence,
} from './hold-scenario.types.js';

/** Returns a number in [0, 1). Injected so tests can be deterministic. */
export type Rng = () => number;

export interface GenerateOptions {
  difficulty?: Difficulty;
  fixKind?: FixKind;
}

// Navaids are invented on purpose: nothing here should be mistaken for
// real-world navigation data.
const VORS: Navaid[] = [
  { ident: 'ZBR', name: 'Zaber', frequency: '113.40' },
  { ident: 'KLD', name: 'Kelder', frequency: '115.90' },
  { ident: 'MRW', name: 'Marrow', frequency: '112.70' },
  { ident: 'TSK', name: 'Tusket', frequency: '116.30' },
  { ident: 'OPL', name: 'Opal', frequency: '114.10' },
  { ident: 'HVN', name: 'Haven', frequency: '117.50' },
];

const NDBS: Navaid[] = [
  { ident: 'QN', name: 'Quinn', frequency: '344' },
  { ident: 'BR', name: 'Brant', frequency: '266' },
  { ident: 'LW', name: 'Lowell', frequency: '385' },
  { ident: 'XT', name: 'Exton', frequency: '212' },
];

const CALLSIGN_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const COMPASS_POINTS = [
  'north',
  'northeast',
  'east',
  'southeast',
  'south',
  'southwest',
  'west',
  'northwest',
];
const DIGIT_WORDS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'niner',
];

export function norm360(deg: number): number {
  const d = deg % 360;
  return d < 0 ? d + 360 : d;
}

function pick<T>(rng: Rng, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)];
}

function intBetween(rng: Rng, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

/** Three-digit bearing, with 000 shown as 360 the way it is spoken. */
export function bearing3(deg: number): string {
  const d = Math.round(norm360(deg)) % 360;
  return String(d === 0 ? 360 : d).padStart(3, '0');
}

export function compassPoint(deg: number): string {
  return COMPASS_POINTS[Math.round(norm360(deg) / 45) % 8];
}

function spokenAltitude(ft: number): string {
  const thousands = Math.floor(ft / 1000);
  const hundreds = Math.round((ft % 1000) / 100);
  const parts = [`${DIGIT_WORDS[thousands]} thousand`];
  if (hundreds > 0) parts.push(`${DIGIT_WORDS[hundreds]} hundred`);
  return parts.join(' ');
}

function hhmm(totalMinutes: number): string {
  const m = ((totalMinutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}${String(m % 60).padStart(2, '0')}`;
}

/**
 * Heading of an aircraft flying direct to the fix that puts it in the given
 * entry sector, kept clear of the sector boundaries so the answer is not a
 * coin toss. Sectors follow the AIM 70-degree rule.
 */
function headingForEntry(
  rng: Rng,
  entry: HoldEntry,
  inboundCourse: number,
  turns: TurnDirection,
): number {
  const outbound = inboundCourse + 180;
  const margin = 8;
  // Offset of the outbound course from the aircraft heading, for right turns:
  // 0..70 teardrop, -110..0 parallel, everything else direct.
  let offset: number;
  if (entry === 'teardrop') {
    offset = intBetween(rng, margin, 70 - margin);
  } else if (entry === 'parallel') {
    offset = -intBetween(rng, margin, 110 - margin);
  } else {
    offset = intBetween(rng, 70 + margin, 250 - margin);
  }
  if (turns === 'left') offset = -offset;
  return norm360(outbound - offset);
}

function buildWeather(rng: Rng, difficulty: Difficulty): HoldWeather {
  const windRange: Record<Difficulty, [number, number]> = {
    easy: [0, 8],
    medium: [10, 22],
    hard: [24, 40],
  };
  const turbulenceOptions: Record<Difficulty, Turbulence[]> = {
    easy: ['none'],
    medium: ['none', 'light'],
    hard: ['light', 'moderate'],
  };
  const [minWind, maxWind] = windRange[difficulty];
  const windKt = intBetween(rng, minWind, maxWind);
  const windDir = windKt === 0 ? 0 : intBetween(rng, 1, 36) * 10;
  const altimeterInHg = intBetween(rng, 2955, 3035) / 100;
  const visibilitySm = pick(rng, [0.5, 1, 1.5, 2, 3]);
  const ceilingFt = pick(rng, [200, 300, 500, 800, 1200]);
  const tempC = intBetween(rng, -8, 18);

  const windGroup =
    windKt === 0
      ? '00000KT'
      : `${bearing3(windDir)}${String(windKt).padStart(2, '0')}KT`;
  const visGroup = visibilitySm === 0.5 ? '1/2SM' : visibilitySm === 1.5 ? '1 1/2SM' : `${visibilitySm}SM`;
  const tempGroup = (t: number) => `${t < 0 ? 'M' : ''}${String(Math.abs(t)).padStart(2, '0')}`;
  const report = [
    windGroup,
    visGroup,
    pick(rng, ['BR', '-RA BR', 'FG', '-SN', '-DZ BR']),
    `OVC${String(Math.round(ceilingFt / 100)).padStart(3, '0')}`,
    `${tempGroup(tempC)}/${tempGroup(tempC - intBetween(rng, 0, 2))}`,
    `A${Math.round(altimeterInHg * 100)}`,
  ].join(' ');

  return {
    windDir,
    windKt,
    turbulence: pick(rng, turbulenceOptions[difficulty]),
    altimeterInHg,
    visibilitySm,
    ceilingFt,
    tempC,
    report,
  };
}

export function generateHoldScenario(
  options: GenerateOptions = {},
  rng: Rng = Math.random,
): HoldScenario {
  const difficulty = options.difficulty ?? pick<Difficulty>(rng, ['easy', 'medium', 'hard']);
  const kind = options.fixKind ?? pick<FixKind>(rng, ['VOR', 'VOR', 'VOR_DME', 'NDB']);
  const navaid = pick(rng, kind === 'NDB' ? NDBS : VORS);

  const turns: TurnDirection = rng() < 0.65 ? 'right' : 'left';
  // Right turns are standard, so controllers often leave them unsaid.
  const turnsStated = turns === 'left' || rng() < 0.5;
  const altitudeFt = intBetween(rng, 3, 9) * 1000;
  const callsign = `C-G${pick(rng, [...CALLSIGN_LETTERS])}${pick(rng, [...CALLSIGN_LETTERS])}${pick(rng, [...CALLSIGN_LETTERS])}`;

  let inboundCourse: number;
  let radial: number | undefined;
  let dmeNm: number | undefined;
  let leg: HoldScenario['leg'] = { type: 'time', minutes: 1 };

  if (kind === 'VOR_DME') {
    radial = intBetween(rng, 0, 35) * 10;
    dmeNm = intBetween(rng, 8, 16);
    // The pattern lies either beyond the fix (inbound toward the station) or
    // between the station and the fix (inbound away from the station).
    const inboundToStation = rng() < 0.6;
    inboundCourse = norm360(inboundToStation ? radial + 180 : radial);
    if (rng() < 0.4) leg = { type: 'distance', nm: pick(rng, [3, 4, 5]) };
  } else {
    // Hold on a radial (VOR) or bearing from the station (NDB), inbound to it.
    radial = intBetween(rng, 0, 35) * 10;
    inboundCourse = norm360(radial + 180);
  }

  const holdSideBearing = norm360(inboundCourse + 180);
  const holdSide = compassPoint(holdSideBearing);

  const intendedEntry = pick<HoldEntry>(rng, ['direct', 'direct', 'teardrop', 'parallel']);
  const heading = headingForEntry(rng, intendedEntry, inboundCourse, turns);
  const start = {
    bearingFromFix: norm360(heading + 180),
    distanceNm: intBetween(rng, 50, 75) / 10,
    heading,
  };

  const nowMinutes = intBetween(rng, 0, 1439);
  const timeNowZ = hhmm(nowMinutes);
  const efcZ = hhmm(nowMinutes + intBetween(rng, 3, 6) * 5);
  const weather = buildWeather(rng, difficulty);

  let where: string;
  if (kind === 'VOR') {
    where = `hold ${holdSide} of the ${navaid.name} VOR on the ${bearing3(radial!)} radial`;
  } else if (kind === 'NDB') {
    where = `hold ${holdSide} of the ${navaid.name} NDB on the ${bearing3(radial!)} bearing from the station, inbound track ${bearing3(inboundCourse)}`;
  } else {
    where = `hold ${holdSide} on the ${bearing3(radial!)} radial`;
  }

  const clearanceParts = [where];
  if (leg.type === 'distance') clearanceParts.push(`${leg.nm} mile legs`);
  if (turnsStated) clearanceParts.push(`${turns} turns`);
  clearanceParts.push(`maintain ${spokenAltitude(altitudeFt)}`);
  clearanceParts.push(`expect further clearance at ${efcZ}`);
  clearanceParts.push(`time now ${timeNowZ}`);
  const clearance =
    `${callsign}, cleared direct to the ${kind === 'VOR_DME' ? `${navaid.name} ${bearing3(radial!)} radial ${dmeNm} DME fix` : `${navaid.name} ${kind}`}, ` +
    `${clearanceParts.join(', ')}. ${navaid.name} altimeter ${weather.altimeterInHg.toFixed(2)}.`;

  return {
    difficulty,
    callsign,
    fix: {
      kind,
      navaid,
      ...(kind === 'VOR_DME' ? { radial, dmeNm } : {}),
    },
    inboundCourse,
    holdSide,
    turns,
    turnsStated,
    leg,
    altitudeFt,
    holdSpeedKt: 100,
    timeNowZ,
    efcZ,
    weather,
    start,
    intendedEntry,
    clearance,
  };
}
