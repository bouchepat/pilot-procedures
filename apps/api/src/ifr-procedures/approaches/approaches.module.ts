import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApproachesController } from './approaches.controller.js';
import { ApproachesService } from './approaches.service.js';
import { NavDataService } from './cifp/nav-data.service.js';
import { ApproachAttemptEntity } from './entities/approach-attempt.entity.js';
import { ApproachProcedureEntity } from './entities/approach-procedure.entity.js';
import { ApproachScenarioEntity } from './entities/approach-scenario.entity.js';
import { NavDataCycleEntity } from './entities/nav-data-cycle.entity.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ApproachProcedureEntity,
      NavDataCycleEntity,
      ApproachScenarioEntity,
      ApproachAttemptEntity,
    ]),
  ],
  controllers: [ApproachesController],
  providers: [ApproachesService, NavDataService],
})
export class ApproachesModule {}
