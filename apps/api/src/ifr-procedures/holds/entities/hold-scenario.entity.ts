import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import type { HoldScenario } from '../hold-scenario.types.js';

@Entity('hold_scenarios')
export class HoldScenarioEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 16 })
  difficulty: string;

  @Column({ type: 'varchar', length: 16 })
  fixKind: string;

  @Column({ type: 'json' })
  data: HoldScenario;

  @CreateDateColumn({ type: 'datetime' })
  createdAt: Date;
}
