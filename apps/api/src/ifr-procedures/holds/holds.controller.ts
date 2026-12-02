import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { CreateAttemptDto, GenerateScenarioDto } from './dto/holds.dto.js';
import { HoldsService } from './holds.service.js';

@Controller('ifr-procedures/holds')
export class HoldsController {
  constructor(private readonly holds: HoldsService) {}

  /** Draws a random holding clearance and weather, and stores it. */
  @Post('scenarios')
  createScenario(@Body() dto: GenerateScenarioDto) {
    return this.holds.createScenario(dto);
  }

  @Get('scenarios/:id')
  getScenario(@Param('id', ParseUUIDPipe) id: string) {
    return this.holds.getScenario(id);
  }

  @Post('attempts')
  createAttempt(@Body() dto: CreateAttemptDto) {
    return this.holds.createAttempt(dto);
  }

  @Get('attempts')
  listAttempts(@Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number) {
    return this.holds.listAttempts(Math.min(Math.max(limit, 1), 100));
  }

  @Get('attempts/:id')
  getAttempt(@Param('id', ParseUUIDPipe) id: string) {
    return this.holds.getAttempt(id);
  }
}
