import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HoldAttemptEntity } from './entities/hold-attempt.entity.js';
import { HoldScenarioEntity } from './entities/hold-scenario.entity.js';
import { HoldsController } from './holds.controller.js';
import { HoldsService } from './holds.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([HoldScenarioEntity, HoldAttemptEntity])],
  controllers: [HoldsController],
  providers: [HoldsService],
})
export class HoldsModule {}
