import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { ApproachScenarioEntity } from './approach-scenario.entity.js';

@Entity('approach_attempts')
export class ApproachAttemptEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ApproachScenarioEntity, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'scenarioId' })
  scenario: ApproachScenarioEntity;

  @Column({ type: 'varchar', length: 36 })
  scenarioId: string;

  @Column({ type: 'int' })
  score: number;

  @Column({ type: 'int' })
  durationSec: number;

  /** How the approach ended: landed, missed, unstable, overflown, terrain or abandoned. */
  @Column({ type: 'varchar', length: 16 })
  outcome: string;

  /** Minimums the pilot had set, feet MSL. */
  @Column({ type: 'int' })
  minimumsFt: number;

  @Column({ type: 'json' })
  criteria: unknown;

  /** Downsampled track: [xNm, yNm, altitudeFt, phaseIndex, distanceToGoNm] per point. */
  @Column({ type: 'json', select: false })
  track: number[][];

  @CreateDateColumn({ type: 'datetime' })
  createdAt: Date;
}
