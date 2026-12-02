import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NavDataService } from './cifp/nav-data.service.js';
import { CreateApproachAttemptDto, GenerateApproachDto } from './dto/approaches.dto.js';
import { ApproachAttemptEntity } from './entities/approach-attempt.entity.js';
import { ApproachProcedureEntity } from './entities/approach-procedure.entity.js';
import { ApproachScenarioEntity } from './entities/approach-scenario.entity.js';
import { generateApproachScenario } from './scenario-generator.js';

@Injectable()
export class ApproachesService {
  constructor(
    private readonly navData: NavDataService,
    @InjectRepository(ApproachProcedureEntity)
    private readonly procedures: Repository<ApproachProcedureEntity>,
    @InjectRepository(ApproachScenarioEntity)
    private readonly scenarios: Repository<ApproachScenarioEntity>,
    @InjectRepository(ApproachAttemptEntity)
    private readonly attempts: Repository<ApproachAttemptEntity>,
  ) {}

  /** Airports whose identifier or name contains the search text, with the kinds of approach each has. */
  async searchAirports(search: string) {
    const like = `%${search.replace(/[%_\\]/g, '')}%`;
    const rows = await this.procedures
      .createQueryBuilder('p')
      .select('p.airport', 'ident')
      .addSelect('p.airportName', 'name')
      .addSelect('GROUP_CONCAT(DISTINCT p.type)', 'types')
      .addSelect('COUNT(*)', 'count')
      .where('p.airport LIKE :like OR p.airportName LIKE :like', { like })
      .groupBy('p.airport')
      .addGroupBy('p.airportName')
      .orderBy('p.airport')
      .limit(12)
      .getRawMany<{ ident: string; name: string; types: string; count: string }>();
    return rows.map((row) => ({ ident: row.ident, name: row.name, types: row.types.split(','), count: Number(row.count) }));
  }

  /** Every approach at one airport, without the geometry. */
  async listProcedures(airport: string) {
    const rows = await this.procedures.find({
      select: { id: true, type: true, title: true, hasTransitions: true },
      where: { airport: airport.toUpperCase() },
      order: { title: 'ASC' },
    });
    return rows.map((row) => ({ key: row.id, type: row.type, title: row.title, hasTransitions: row.hasTransitions }));
  }

  private async drawProcedure(options: GenerateApproachDto): Promise<ApproachProcedureEntity> {
    if (options.procedure) {
      const found = await this.procedures.findOneBy({ id: options.procedure });
      if (!found) throw new NotFoundException(`No approach ${options.procedure} in the loaded FAA data`);
      return found;
    }
    const query = this.procedures.createQueryBuilder('p');
    if (options.type) query.andWhere('p.type = :type', { type: options.type });
    if (options.airport) query.andWhere('p.airport = :airport', { airport: options.airport.toUpperCase() });
    // A start on a transition needs a procedure that has one the trainer can fly.
    if (options.start === 'transition') query.andWhere('p.hasTransitions = true');
    const found = await query.orderBy('RAND()').limit(1).getOne();
    if (found) return found;

    const status = await this.navData.status();
    if (status.state !== 'ready') {
      throw new ServiceUnavailableException(
        status.state === 'importing'
          ? 'The FAA procedures are still being loaded. Try again in a minute.'
          : `The FAA procedures have not been loaded${status.error ? `: ${status.error}` : ''}`,
      );
    }
    const kind = options.type ? `${options.type} approach` : 'approach';
    const where = options.airport ? ` at ${options.airport.toUpperCase()}` : '';
    const how = options.start === 'transition' ? ' with a transition the trainer can fly' : '';
    throw new NotFoundException(`No ${kind}${where}${how} in the loaded FAA data`);
  }

  async createScenario(options: GenerateApproachDto) {
    const procedure = await this.drawProcedure(options);
    const data = generateApproachScenario(procedure.data, { difficulty: options.difficulty, start: options.start });
    const saved = await this.scenarios.save(
      this.scenarios.create({ difficulty: data.difficulty, type: procedure.type, airport: procedure.airport, data }),
    );
    return { id: saved.id, createdAt: saved.createdAt, ...saved.data };
  }

  async getScenario(id: string) {
    const found = await this.scenarios.findOneBy({ id });
    if (!found) throw new NotFoundException(`No approach scenario with id ${id}`);
    return { id: found.id, createdAt: found.createdAt, ...found.data };
  }

  async createAttempt(dto: CreateApproachAttemptDto) {
    await this.getScenario(dto.scenarioId);
    const saved = await this.attempts.save(this.attempts.create({ ...dto }));
    return { id: saved.id, createdAt: saved.createdAt };
  }

  /** Most recent attempts, without their tracks. */
  async listAttempts(limit: number) {
    const rows = await this.attempts.find({
      relations: { scenario: true },
      order: { createdAt: 'DESC' },
      take: limit,
    });
    return rows.map((row) => {
      const s = row.scenario.data;
      return {
        id: row.id,
        createdAt: row.createdAt,
        score: row.score,
        durationSec: row.durationSec,
        outcome: row.outcome,
        scenarioId: row.scenarioId,
        difficulty: s.difficulty,
        type: s.procedure.type,
        airport: s.procedure.airport.ident,
        title: s.procedure.title,
        startMode: s.startMode,
        weatherReport: s.weather.report,
      };
    });
  }

  /** One attempt with its track and scenario, for replaying a debrief. */
  async getAttempt(id: string) {
    const row = await this.attempts
      .createQueryBuilder('attempt')
      .addSelect('attempt.track')
      .leftJoinAndSelect('attempt.scenario', 'scenario')
      .where('attempt.id = :id', { id })
      .getOne();
    if (!row) throw new NotFoundException(`No attempt with id ${id}`);
    const { scenario, ...attempt } = row;
    return {
      ...attempt,
      scenario: { id: scenario.id, createdAt: scenario.createdAt, ...scenario.data },
    };
  }
}
