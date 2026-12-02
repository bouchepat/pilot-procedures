import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { CriterionDto } from '../../holds/dto/holds.dto.js';
import { APPROACH_TYPES, type ApproachType, type Difficulty, type StartMode } from '../approach.types.js';

export const OUTCOMES = ['landed', 'missed', 'unstable', 'overflown', 'terrain', 'abandoned'];

export class GenerateApproachDto {
  @IsOptional()
  @IsIn(['easy', 'medium', 'hard'])
  difficulty?: Difficulty;

  @IsOptional()
  @IsIn(APPROACH_TYPES)
  type?: ApproachType;

  /** ICAO identifier, to draw only from one airport. */
  @IsOptional()
  @Matches(/^[A-Za-z0-9]{3,4}$/)
  airport?: string;

  /** A specific procedure, for example KBLI:I16. Overrides type and airport. */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z0-9]{3,4}:[A-Z0-9-]{2,6}$/)
  procedure?: string;

  @IsOptional()
  @IsIn(['vectors', 'transition'])
  start?: StartMode;
}

export class CreateApproachAttemptDto {
  @IsUUID()
  scenarioId: string;

  @IsInt()
  @Min(0)
  @Max(100)
  score: number;

  @IsInt()
  @Min(0)
  durationSec: number;

  @IsIn(OUTCOMES)
  outcome: string;

  @IsInt()
  @Min(-1500)
  @Max(20000)
  minimumsFt: number;

  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CriterionDto)
  criteria: CriterionDto[];

  @IsArray()
  @ArrayMaxSize(5000)
  track: number[][];
}
