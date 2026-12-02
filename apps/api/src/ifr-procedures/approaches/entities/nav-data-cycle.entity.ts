import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/** Which FAA data cycle is loaded. One row per source. */
@Entity('nav_data_cycles')
export class NavDataCycleEntity {
  @PrimaryColumn({ type: 'varchar', length: 16 })
  source: string;

  /** FAA volume number, for example 2612. */
  @Column({ type: 'varchar', length: 8 })
  cycle: string;

  /** Date the cycle took effect, as YYYY-MM-DD. */
  @Column({ type: 'varchar', length: 10 })
  effectiveDate: string;

  @Column({ type: 'int' })
  procedureCount: number;

  @UpdateDateColumn({ type: 'datetime' })
  importedAt: Date;
}
