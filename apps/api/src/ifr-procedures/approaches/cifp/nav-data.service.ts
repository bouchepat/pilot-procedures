import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { unzipSync } from 'fflate';
import { Not, Repository } from 'typeorm';
import { ApproachProcedureEntity } from '../entities/approach-procedure.entity.js';
import { NavDataCycleEntity } from '../entities/nav-data-cycle.entity.js';
import { chartIndexUrl, chartUrl, cifpUrl, cycleStart, isoDate } from './airac.js';
import { findChart, parseChartIndex } from './chart-index.js';
import { buildProcedures } from './procedure-builder.js';

const SOURCE = 'faa-cifp';
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const HEADERS = { 'User-Agent': 'ifr-procedures-trainer' };

export interface NavDataStatus {
  state: 'ready' | 'importing' | 'empty' | 'failed';
  /** FAA volume number of the loaded data, for example 2612. */
  cycle: string | null;
  effectiveDate: string | null;
  procedureCount: number;
  error: string | null;
}

/**
 * Keeps the approach procedures in step with the FAA's Coded Instrument
 * Flight Procedures, which are reissued every 28 days. The current cycle is
 * downloaded and loaded when the API starts with none, and again whenever a
 * new cycle takes effect.
 */
@Injectable()
export class NavDataService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(NavDataService.name);
  private importing = false;
  private lastError: string | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly config: ConfigService,
    @InjectRepository(ApproachProcedureEntity)
    private readonly procedures: Repository<ApproachProcedureEntity>,
    @InjectRepository(NavDataCycleEntity)
    private readonly cycles: Repository<NavDataCycleEntity>,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.get<string>('NAV_DATA_AUTO_IMPORT', 'true') === 'false') return;
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), CHECK_EVERY_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async status(): Promise<NavDataStatus> {
    const loaded = await this.cycles.findOneBy({ source: SOURCE });
    return {
      state: this.importing ? 'importing' : loaded ? 'ready' : this.lastError ? 'failed' : 'empty',
      cycle: loaded?.cycle ?? null,
      effectiveDate: loaded?.effectiveDate ?? null,
      procedureCount: loaded?.procedureCount ?? 0,
      error: this.lastError,
    };
  }

  /** Loads the cycle now in force unless it is already loaded. */
  async refresh(now = new Date()): Promise<void> {
    if (this.importing) return;
    this.importing = true;
    try {
      const loaded = await this.cycles.findOneBy({ source: SOURCE });
      // A new cycle is sometimes posted late, so fall back to the one before.
      for (const offset of [0, -1]) {
        const effective = cycleStart(now, offset);
        if (loaded?.effectiveDate === isoDate(effective)) break;
        const text = await this.download(effective);
        if (text === null) continue;
        await this.load(text, isoDate(effective));
        break;
      }
      this.lastError = null;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      this.logger.error(`FAA data import failed: ${this.lastError}`);
    } finally {
      this.importing = false;
    }
  }

  /** The CIFP text for a cycle, or null if the FAA has not published it. */
  private async download(effective: Date): Promise<string | null> {
    const url = cifpUrl(effective);
    this.logger.log(`Downloading ${url}`);
    const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(180_000) });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`The FAA server answered ${response.status} for ${url}`);
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()), {
      filter: (file) => file.name.startsWith('FAACIFP'),
    });
    const name = Object.keys(files)[0];
    if (!name) throw new Error(`No FAACIFP file inside ${url}`);
    return Buffer.from(files[name]).toString('latin1');
  }

  private async load(text: string, effectiveDate: string): Promise<void> {
    const { cycle, procedures } = buildProcedures(text);
    if (procedures.length < 1000) throw new Error(`Only ${procedures.length} procedures could be read; keeping the data already loaded`);

    const charts = await this.downloadCharts(cycle);
    let linked = 0;
    for (const procedure of procedures) {
      const chart = findChart(charts.get(procedure.airport.ident), procedure.key.split(':')[1]);
      if (!chart) continue;
      procedure.chartUrl = chartUrl(cycle, chart.pdf);
      procedure.chartName = chart.name;
      linked++;
    }

    const rows = procedures.map((data) => ({
      id: data.key,
      airport: data.airport.ident,
      airportName: data.airport.name,
      type: data.type,
      title: data.title,
      hasTransitions: data.transitions.length > 0,
      cycle,
      data,
    }));
    for (let i = 0; i < rows.length; i += 250) {
      await this.procedures.upsert(rows.slice(i, i + 250), ['id']);
    }
    // Procedures the FAA withdrew are not in the new file.
    await this.procedures.delete({ cycle: Not(cycle) });
    await this.cycles.save({ source: SOURCE, cycle, effectiveDate, procedureCount: rows.length });
    this.logger.log(`Loaded ${rows.length} approaches from FAA cycle ${cycle}, ${linked} with a chart`);
  }

  /** Chart links are a bonus: without them the procedures still load. */
  private async downloadCharts(cycle: string) {
    try {
      const response = await fetch(chartIndexUrl(cycle), { headers: HEADERS, signal: AbortSignal.timeout(180_000) });
      if (!response.ok) throw new Error(`status ${response.status}`);
      return parseChartIndex(await response.text());
    } catch (error) {
      this.logger.warn(`No chart links this cycle: ${error instanceof Error ? error.message : String(error)}`);
      return new Map<string, never[]>();
    }
  }
}
