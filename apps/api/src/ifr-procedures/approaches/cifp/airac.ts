/**
 * FAA data follows the 28-day AIRAC calendar, so the cycle in force on any
 * date follows from one known effective date.
 */
const ANCHOR = Date.UTC(2026, 10, 26);
const CYCLE_MS = 28 * 24 * 60 * 60 * 1000;

/** Effective date of the cycle in force at `now`, or of one `offset` cycles away. */
export function cycleStart(now: Date, offset = 0): Date {
  const n = Math.floor((now.getTime() - ANCHOR) / CYCLE_MS) + offset;
  return new Date(ANCHOR + n * CYCLE_MS);
}

export function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Where the FAA publishes the CIFP file that takes effect on the given date. */
export function cifpUrl(effective: Date): string {
  const yymmdd = isoDate(effective).slice(2).replaceAll('-', '');
  return `https://aeronav.faa.gov/Upload_313-d/cifp/CIFP_${yymmdd}.zip`;
}

export function chartIndexUrl(cycle: string): string {
  return `https://aeronav.faa.gov/d-tpp/${cycle}/xml_data/d-tpp_Metafile.xml`;
}

export function chartUrl(cycle: string, pdfName: string): string {
  return `https://aeronav.faa.gov/d-tpp/${cycle}/${pdfName}`;
}
