import type {
  ApproachLeg,
  ApproachMinimums,
  ApproachProcedure,
  ApproachScenario,
  ApproachWeather,
  Difficulty,
  StartMode,
  Turbulence,
  Vec,
} from './approach.types.js';

/** Returns a number in [0, 1). Injected so tests can be deterministic. */
export type Rng = () => number;

export interface ScenarioOptions {
  difficulty?: Difficulty;
  start?: StartMode;
}

const DEG = Math.PI / 180;
const CALLSIGN_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
/** Share of scenarios in which the weather is good enough to land. */
const BREAK_OUT_SHARE = 0.65;

function norm360(deg: number): number {
  const d = deg % 360;
  return d < 0 ? d + 360 : d;
}

function pick<T>(rng: Rng, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)];
}

function intBetween(rng: Rng, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function bearing3(deg: number): string {
  const d = Math.round(norm360(deg)) % 360;
  return String(d === 0 ? 360 : d).padStart(3, '0');
}

function bearing(from: Vec, to: Vec): number {
  return norm360(Math.atan2(to.x - from.x, to.y - from.y) / DEG);
}

function offset(from: Vec, bearingDeg: number, dist: number): Vec {
  return {
    x: Math.round((from.x + dist * Math.sin(bearingDeg * DEG)) * 1000) / 1000,
    y: Math.round((from.y + dist * Math.cos(bearingDeg * DEG)) * 1000) / 1000,
  };
}

function hhmm(totalMinutes: number): string {
  return `${String(Math.floor(totalMinutes / 60)).padStart(2, '0')}${String(totalMinutes % 60).padStart(2, '0')}`;
}

function feet(ft: number): string {
  return ft.toLocaleString('en-US');
}

/**
 * Typical minimums for the kind of approach. The FAA data does not include
 * the charted ones.
 */
export function typicalMinimums(procedure: ApproachProcedure): ApproachMinimums {
  const elevation = procedure.runway.elevationFt;
  if (procedure.glidepathDeg !== null) {
    const heightFt = procedure.type === 'ILS' ? 200 : 250;
    return { kind: 'DA', heightFt, altitudeFt: elevation + heightFt };
  }
  const altitudeFt = Math.ceil((elevation + 400) / 20) * 20;
  return { kind: 'MDA', altitudeFt, heightFt: altitudeFt - elevation };
}

function visibilityGroup(sm: number): string {
  const fractions: Record<number, string> = { 0.25: '1/4SM', 0.5: '1/2SM', 0.75: '3/4SM', 1.5: '1 1/2SM' };
  return fractions[sm] ?? `${sm}SM`;
}

function buildWeather(rng: Rng, difficulty: Difficulty, procedure: ApproachProcedure, minimums: ApproachMinimums): ApproachWeather {
  const windRange: Record<Difficulty, [number, number]> = { easy: [0, 7], medium: [8, 18], hard: [18, 30] };
  const turbulenceOptions: Record<Difficulty, Turbulence[]> = {
    easy: ['none'],
    medium: ['none', 'light'],
    hard: ['light', 'moderate'],
  };
  const windKt = intBetween(rng, ...windRange[difficulty]);
  // Mostly a headwind with some crosswind, as it would be for the runway in use.
  const spread = difficulty === 'hard' ? 80 : 60;
  const windDir = windKt === 0 ? 0 : Math.round(norm360(procedure.runway.bearing + intBetween(rng, -spread, spread)) / 10) * 10 || 360;
  const altimeterInHg = intBetween(rng, 2955, 3035) / 100;
  const tempC = intBetween(rng, -5, 18);

  let ceilingFt: number;
  let visibilitySm: number;
  if (rng() < BREAK_OUT_SHARE) {
    ceilingFt = Math.ceil((minimums.heightFt + intBetween(rng, 100, 500)) / 100) * 100;
    visibilitySm = pick(rng, minimums.kind === 'DA' ? [1, 1.5, 2, 3] : [1.5, 2, 3, 5]);
  } else {
    // Below minimums: the right answer is the missed approach.
    ceilingFt = Math.max(100, Math.floor((minimums.heightFt - intBetween(rng, 50, 150)) / 100) * 100);
    visibilitySm = pick(rng, minimums.kind === 'DA' ? [0.25, 0.5] : [0.5, 0.75]);
  }

  const windGroup = windKt === 0 ? '00000KT' : `${bearing3(windDir)}${String(windKt).padStart(2, '0')}KT`;
  const tempGroup = (t: number) => `${t < 0 ? 'M' : ''}${String(Math.abs(t)).padStart(2, '0')}`;
  const report = [
    procedure.airport.ident,
    windGroup,
    visibilityGroup(visibilitySm),
    visibilitySm < 1 ? pick(rng, ['FG', '-DZ FG', '-SN FG']) : pick(rng, ['BR', '-RA BR', '-DZ BR', '-SN']),
    `OVC${String(Math.round(ceilingFt / 100)).padStart(3, '0')}`,
    `${tempGroup(tempC)}/${tempGroup(tempC - intBetween(rng, 0, 1))}`,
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

function copyLeg(leg: ApproachLeg): ApproachLeg {
  return { ...leg, fix: { ...leg.fix }, path: leg.path.map((p) => ({ ...p })) };
}

/** Draws a start position, weather and clearance for one published approach. */
export function generateApproachScenario(
  procedure: ApproachProcedure,
  options: ScenarioOptions = {},
  rng: Rng = Math.random,
): ApproachScenario {
  const difficulty = options.difficulty ?? pick<Difficulty>(rng, ['easy', 'medium', 'hard']);
  const final = procedure.final;
  const fafIndex = final.findIndex((leg) => leg.fix.role === 'FAF');
  const faf = final[fafIndex];
  const map = final[final.length - 1];
  const inbound = bearing(faf.fix, map.fix);
  const fallbackAltitude = Math.ceil((procedure.runway.elevationFt + 1800) / 100) * 100;
  const fafAltitude = faf.minAltFt ?? fallbackAltitude;

  const wantsTransition = options.start ? options.start === 'transition' : rng() < 0.5;
  const startMode: StartMode = wantsTransition && procedure.transitions.length ? 'transition' : 'vectors';
  const callsign = `N${intBetween(rng, 100, 999)}${pick(rng, [...CALLSIGN_LETTERS])}${pick(rng, [...CALLSIGN_LETTERS])}`;
  const minimums = typicalMinimums(procedure);
  const weather = buildWeather(rng, difficulty, procedure, minimums);

  let route: ApproachLeg[];
  let start: ApproachScenario['start'];
  let transition: string | null = null;
  let instruction: string;

  if (startMode === 'transition') {
    const chosen = pick(rng, procedure.transitions);
    transition = chosen.ident;
    const joins = final.findIndex((leg) => leg.fix.ident === chosen.legs[chosen.legs.length - 1].fix.ident);
    route = [...chosen.legs, ...final.slice(joins + 1)].map(copyLeg);
    const first = route[0].fix;
    // Arrive from roughly behind the first leg, so the turn at the first fix is modest.
    const from = bearing(route[1].fix, first) + intBetween(rng, -40, 40);
    const position = offset(first, from, 3);
    const firstLimit = route.slice(0, route.findIndex((leg) => leg.fix.role === 'FAF') + 1).find((leg) => leg.minAltFt !== null);
    const altitudeFt = Math.ceil(Math.max(firstLimit?.minAltFt ?? fafAltitude, fafAltitude) / 100) * 100;
    start = { ...position, heading: Math.round(bearing(position, first)) || 360, altitudeFt };
    instruction = `cleared direct ${first.ident}, maintain ${feet(altitudeFt)} until ${first.ident}, cleared ${procedure.title} approach`;
  } else {
    route = final.slice(fafIndex).map(copyLeg);
    // Vectored onto final two and a half miles outside the final approach fix, on a 30-degree intercept.
    const gate = offset(faf.fix, inbound + 180, 2.5);
    const side = rng() < 0.5 ? 1 : -1;
    const heading = Math.round(norm360(inbound + side * 30) / 10) * 10 || 360;
    const position = offset(gate, heading + 180, 4.5);
    // The first leg is drawn as the extended final approach course.
    route[0].path = [offset(faf.fix, inbound + 180, 9), { x: faf.fix.x, y: faf.fix.y }];
    start = { ...position, heading, altitudeFt: fafAltitude };
    const miles = Math.round(Math.hypot(position.x - faf.fix.x, position.y - faf.fix.y));
    const established = procedure.navaid?.kind === 'LOC' ? 'localizer' : 'final approach course';
    instruction = `${miles} miles from ${faf.fix.ident}, fly heading ${bearing3(heading)}, maintain ${feet(fafAltitude)} until established on the ${established}, cleared ${procedure.title} approach`;
  }

  // Controllers use the short name: "Bellingham altimeter", not "Bellingham Intl altimeter".
  const airportName =
    procedure.airport.name.replace(/(\/|\b(Intl|Rgnl|Muni|Fld|Arpt|Exec|Meml|Natl|Ntl|Co|County|Field|Airport|Regional)\b).*$/, '').trim() ||
    procedure.airport.ident;
  return {
    difficulty,
    callsign,
    procedure,
    startMode,
    transition,
    route,
    start,
    approachSpeedKt: 90,
    weather,
    minimums,
    timeNowZ: hhmm(intBetween(rng, 0, 1439)),
    clearance: `${callsign}, ${instruction}. ${airportName} altimeter ${weather.altimeterInHg.toFixed(2)}.`,
  };
}
