/**
 * The FAA's terminal procedures index (d-TPP metafile) lists the PDF chart of
 * every approach. Reading it lets the trainer link each coded procedure to
 * the chart a pilot would brief from.
 */
export interface Chart {
  name: string;
  pdf: string;
}

/** Approach charts by ICAO airport identifier. */
export function parseChartIndex(xml: string): Map<string, Chart[]> {
  const index = new Map<string, Chart[]>();
  const airports = xml.split('<airport_name ');
  for (const block of airports.slice(1)) {
    const icao = /icao_ident="([A-Z0-9]{3,4})"/.exec(block)?.[1];
    if (!icao) continue;
    const charts: Chart[] = [];
    for (const record of block.split('<record>').slice(1)) {
      if (!record.includes('<chart_code>IAP</chart_code>')) continue;
      const name = /<chart_name>([^<]+)<\/chart_name>/.exec(record)?.[1];
      const pdf = /<pdf_name>([^<]+\.PDF)<\/pdf_name>/i.exec(record)?.[1];
      if (name && pdf) charts.push({ name: name.replaceAll('&amp;', '&').trim(), pdf });
    }
    if (charts.length) index.set(icao, charts);
  }
  return index;
}

const KIND: Record<string, RegExp> = {
  I: /^ILS\b/,
  L: /\bLOC\b/,
  R: /^RNAV \(GPS\)/,
  V: /^VOR\b/,
  S: /^VOR\b/,
  D: /^VOR/,
  N: /^NDB\b/,
  Q: /^NDB/,
};

/**
 * Finds the chart for an FAA procedure identifier such as I16, R16-Y or
 * L34LZ. Returns null rather than guess when nothing matches cleanly.
 */
export function findChart(charts: Chart[] | undefined, procedureIdent: string): Chart | null {
  const m = /^([A-Z])(\d\d[LRC]?)-?([A-Z]?)$/.exec(procedureIdent);
  if (!charts || !m || !KIND[m[1]]) return null;
  const [, letter, runway, variant] = m;
  const onRunway = new RegExp(`RWY ${runway}(?![0-9LRC/])`);
  const hasVariant = / [S-Z] (?:RWY|OR)\b/;
  const matches = charts.filter((c) => {
    if (!KIND[letter].test(c.name) || !onRunway.test(c.name)) return false;
    if (letter === 'L' && /\bBC\b|BACK/.test(c.name)) return false;
    return variant ? new RegExp(` ${variant} (?:RWY|OR)\\b`).test(c.name) : !hasVariant.test(c.name);
  });
  return matches[0] ?? null;
}
