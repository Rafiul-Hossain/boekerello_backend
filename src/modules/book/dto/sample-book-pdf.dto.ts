import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export class SampleBookStoryPageDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(8_000)
  text: string;
}

export class SampleBookPdfDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  title: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  creatorName: string;

  @IsOptional()
  @IsString()
  @MaxLength(5_000)
  foreword?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5_000)
  finalText?: string;

  @IsArray()
  @ArrayMinSize(13)
  @ArrayMaxSize(13)
  @ValidateNested({ each: true })
  @Type(() => SampleBookStoryPageDto)
  storyPages: SampleBookStoryPageDto[];
}
