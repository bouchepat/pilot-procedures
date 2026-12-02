import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateAttemptDto, GenerateScenarioDto } from './dto/holds.dto.js';
import { HoldAttemptEntity } from './entities/hold-attempt.entity.js';
import { HoldScenarioEntity } from './entities/hold-scenario.entity.js';
import { generateHoldScenario } from './scenario-generator.js';

@Injectable()
export class HoldsService {
  constructor(
    @InjectRepository(HoldScenarioEntity)
    private readonly scenarios: Repository<HoldScenarioEntity>,
    @InjectRepository(HoldAttemptEntity)
    private readonly attempts: Repository<HoldAttemptEntity>,
  ) {}

  async createScenario(options: GenerateScenarioDto) {
    const data = generateHoldScenario(options);
    const saved = await this.scenarios.save(
      this.scenarios.create({ difficulty: data.difficulty, fixKind: data.fix.kind, data }),
    );
    return { id: saved.id, createdAt: saved.createdAt, ...saved.data };
  }

  async getScenario(id: string) {
    const found = await this.scenarios.findOneBy({ id });
    if (!found) throw new NotFoundException(`No holding scenario with id ${id}`);
    return { id: found.id, createdAt: found.createdAt, ...found.data };
  }

  async createAttempt(dto: CreateAttemptDto) {
    await this.getScenario(dto.scenarioId);
    const saved = await this.attempts.save(
      this.attempts.create({
        scenarioId: dto.scenarioId,
        score: dto.score,
        durationSec: dto.durationSec,
        lapsCompleted: dto.lapsCompleted,
        entryAnswered: dto.entryAnswered ?? null,
        entryRecommended: dto.entryRecommended,
        entryFlown: dto.entryFlown ?? null,
        criteria: dto.criteria,
        track: dto.track,
      }),
    );
    return { id: saved.id, createdAt: saved.createdAt };
  }

  /** Most recent attempts, without their tracks. */
  async listAttempts(limit: number) {
    const rows = await this.attempts.find({
      relations: { scenario: true },
      order: { createdAt: 'DESC' },
      take: limit,
    });
    return rows.map((row) => ({
      id: row.id,
      createdAt: row.createdAt,
      score: row.score,
      durationSec: row.durationSec,
      lapsCompleted: row.lapsCompleted,
      entryAnswered: row.entryAnswered,
      entryRecommended: row.entryRecommended,
      entryFlown: row.entryFlown,
      scenarioId: row.scenarioId,
      difficulty: row.scenario.difficulty,
      fixKind: row.scenario.fixKind,
      clearance: row.scenario.data.clearance,
      windDir: row.scenario.data.weather.windDir,
      windKt: row.scenario.data.weather.windKt,
    }));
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
