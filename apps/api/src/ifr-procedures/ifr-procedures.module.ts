import { Module } from '@nestjs/common';
import { ApproachesModule } from './approaches/approaches.module.js';
import { HoldsModule } from './holds/holds.module.js';

/** Groups every IFR procedure trainer. Add new procedures as sibling modules of holds/. */
@Module({
  imports: [HoldsModule, ApproachesModule],
})
export class IfrProceduresModule {}
