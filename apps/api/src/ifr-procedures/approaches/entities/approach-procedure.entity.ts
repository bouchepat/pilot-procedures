import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import type { ApproachProcedure } from '../approach.types.js';

/** One published approach, as built from the FAA data cycle named in `cycle`. */
@Entity('approach_procedures')
export class ApproachProcedureEntity {
  /** Airport and FAA procedure identifier, for example KBLI:I16. */
  @PrimaryColumn({ type: 'varchar', length: 24 })
  id: string;

  @Index()
  @Column({ type: 'varchar', length: 4 })
  airport: string;

  @Column({ type: 'varchar', length: 64 })
  airportName: string;

  @Index()
  @Column({ type: 'varchar', length: 8 })
  type: string;

  @Column({ type: 'varchar', length: 48 })
  title: string;

  @Column({ type: 'boolean' })
  hasTransitions: boolean;

  @Index()
  @Column({ type: 'varchar', length: 8 })
  cycle: string;

  @Column({ type: 'json' })
  data: ApproachProcedure;
}
