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
import { ApproachesService } from './approaches.service.js';
import { NavDataService } from './cifp/nav-data.service.js';
import { CreateApproachAttemptDto, GenerateApproachDto } from './dto/approaches.dto.js';

@Controller('ifr-procedures/approaches')
export class ApproachesController {
  constructor(
    private readonly approaches: ApproachesService,
    private readonly navData: NavDataService,
  ) {}

  /** Which FAA data cycle is loaded, or whether it is still loading. */
  @Get('nav-data')
  status() {
    return this.navData.status();
  }

  @Get('airports')
  searchAirports(@Query('q', new DefaultValuePipe('')) search: string) {
    const text = search.trim().slice(0, 30);
    return text.length < 2 ? [] : this.approaches.searchAirports(text);
  }

  @Get('airports/:ident/procedures')
  listProcedures(@Param('ident') ident: string) {
    return this.approaches.listProcedures(ident.slice(0, 4));
  }

  /** Draws a published approach with a random start, weather and clearance, and stores it. */
  @Post('scenarios')
  createScenario(@Body() dto: GenerateApproachDto) {
    return this.approaches.createScenario(dto);
  }

  @Get('scenarios/:id')
  getScenario(@Param('id', ParseUUIDPipe) id: string) {
    return this.approaches.getScenario(id);
  }

  @Post('attempts')
  createAttempt(@Body() dto: CreateApproachAttemptDto) {
    return this.approaches.createAttempt(dto);
  }

  @Get('attempts')
  listAttempts(@Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number) {
    return this.approaches.listAttempts(Math.min(Math.max(limit, 1), 100));
  }

  @Get('attempts/:id')
  getAttempt(@Param('id', ParseUUIDPipe) id: string) {
    return this.approaches.getAttempt(id);
  }
}
