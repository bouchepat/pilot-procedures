import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import type { ApproachScenario } from '../approach.types.js';

@Entity('approach_scenarios')
export class ApproachScenarioEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 16 })
  difficulty: string;

  @Column({ type: 'varchar', length: 8 })
  type: string;

  @Column({ type: 'varchar', length: 4 })
  airport: string;

  /** Holds its own copy of the procedure, so past flights survive a data update. */
  @Column({ type: 'json' })
  data: ApproachScenario;

  @CreateDateColumn({ type: 'datetime' })
  createdAt: Date;
}
