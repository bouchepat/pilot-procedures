import { cifpUrl, cycleStart, isoDate } from './airac.js';
import { findChart, parseChartIndex } from './chart-index.js';

const record = (name: string, pdf: string, code = 'IAP') =>
  `<record><chartseq>1</chartseq><chart_code>${code}</chart_code><chart_name>${name}</chart_name><pdf_name>${pdf}</pdf_name></record>`;

const xml = `<digital_tpp cycle="2612"><state_code ID="WA"><city_name ID="X">
<airport_name ID="BELLINGHAM INTL" military="N" apt_ident="BLI" icao_ident="KBLI" alnum="45">
${record('TAKEOFF MINIMUMS', 'NW1TO.PDF', 'MIN')}
${record('ILS OR LOC RWY 16', '00045IL16.PDF')}
${record('RNAV (GPS) Y RWY 16', '00045RY16.PDF')}
${record('RNAV (RNP) Z RWY 16', '00045RRZ16.PDF')}
${record('RNAV (GPS) RWY 16L', '00045R16L.PDF')}
</airport_name>
<airport_name ID="OTHER" military="N" apt_ident="ZZZ" icao_ident="" alnum="1">${record('VOR RWY 1', 'X.PDF')}</airport_name>
</city_name></state_code></digital_tpp>`;

describe('chart index', () => {
  const charts = parseChartIndex(xml).get('KBLI');

  it('keeps approach charts only', () => {
    expect(charts?.map((c) => c.pdf)).toEqual(['00045IL16.PDF', '00045RY16.PDF', '00045RRZ16.PDF', '00045R16L.PDF']);
  });

  it('matches procedures to charts', () => {
    expect(findChart(charts, 'I16')?.pdf).toBe('00045IL16.PDF');
    expect(findChart(charts, 'L16')?.pdf).toBe('00045IL16.PDF');
    expect(findChart(charts, 'R16-Y')?.pdf).toBe('00045RY16.PDF');
    expect(findChart(charts, 'R16L')?.pdf).toBe('00045R16L.PDF');
  });

  it('returns null instead of guessing', () => {
    expect(findChart(charts, 'R16')).toBeNull();
    expect(findChart(charts, 'R16-X')).toBeNull();
    expect(findChart(charts, 'N16')).toBeNull();
    expect(findChart(undefined, 'I16')).toBeNull();
  });
});

describe('AIRAC cycle', () => {
  it('finds the cycle in force', () => {
    expect(isoDate(cycleStart(new Date('2026-12-02T12:00:00Z')))).toBe('2026-11-26');
    expect(isoDate(cycleStart(new Date('2026-12-24T00:00:00Z')))).toBe('2026-12-24');
    expect(isoDate(cycleStart(new Date('2026-11-25T23:00:00Z')))).toBe('2026-10-29');
    expect(isoDate(cycleStart(new Date('2026-12-02T12:00:00Z'), -1))).toBe('2026-10-29');
  });

  it('builds the FAA download address', () => {
    expect(cifpUrl(new Date('2026-11-26T00:00:00Z'))).toBe('https://aeronav.faa.gov/Upload_313-d/cifp/CIFP_261126.zip');
  });
});
