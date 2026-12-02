import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { HoldScenarioEntity } from './hold-scenario.entity.js';

@Entity('hold_attempts')
export class HoldAttemptEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => HoldScenarioEntity, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'scenarioId' })
  scenario: HoldScenarioEntity;

  @Column({ type: 'varchar', length: 36 })
  scenarioId: string;

  @Column({ type: 'int' })
  score: number;

  @Column({ type: 'int' })
  durationSec: number;

  @Column({ type: 'int' })
  lapsCompleted: number;

  /** Entry the pilot said they would fly, or null if they never answered. */
  @Column({ type: 'varchar', length: 16, nullable: true })
  entryAnswered: string | null;

  @Column({ type: 'varchar', length: 16 })
  entryRecommended: string;

  /** Entry detected from the flown track, or null if the fix was never reached. */
  @Column({ type: 'varchar', length: 16, nullable: true })
  entryFlown: string | null;

  /** Scored criteria as produced by the web app's debrief. */
  @Column({ type: 'json' })
  criteria: unknown;

  /** Downsampled track: [xNm, yNm, altitudeFt, phaseIndex] per point. */
  @Column({ type: 'json', select: false })
  track: number[][];

  @CreateDateColumn({ type: 'datetime' })
  createdAt: Date;
}
