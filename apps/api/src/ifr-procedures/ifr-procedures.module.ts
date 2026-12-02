import { Module } from '@nestjs/common';
import { HoldsModule } from './holds/holds.module.js';

/** Groups every IFR procedure trainer. Add new procedures as sibling modules of holds/. */
@Module({
  imports: [HoldsModule],
})
export class IfrProceduresModule {}
