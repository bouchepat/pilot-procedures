import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const ENTRIES = ['direct', 'teardrop', 'parallel'];

export class GenerateScenarioDto {
  @IsOptional()
  @IsIn(['easy', 'medium', 'hard'])
  difficulty?: 'easy' | 'medium' | 'hard';

  @IsOptional()
  @IsIn(['VOR', 'VOR_DME', 'NDB'])
  fixKind?: 'VOR' | 'VOR_DME' | 'NDB';
}

export class CriterionDto {
  @IsString()
  @MaxLength(40)
  key: string;

  @IsString()
  @MaxLength(80)
  label: string;

  @IsInt()
  @Min(0)
  @Max(100)
  points: number;

  @IsInt()
  @Min(0)
  @Max(100)
  maxPoints: number;

  @IsString()
  @MaxLength(300)
  detail: string;
}

export class CreateAttemptDto {
  @IsUUID()
  scenarioId: string;

  @IsInt()
  @Min(0)
  @Max(100)
  score: number;

  @IsInt()
  @Min(0)
  durationSec: number;

  @IsInt()
  @Min(0)
  lapsCompleted: number;

  @IsOptional()
  @IsIn(ENTRIES)
  entryAnswered?: string;

  @IsIn(ENTRIES)
  entryRecommended: string;

  @IsOptional()
  @IsIn(ENTRIES)
  entryFlown?: string;

  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CriterionDto)
  criteria: CriterionDto[];

  @IsArray()
  @ArrayMaxSize(5000)
  track: number[][];
}
