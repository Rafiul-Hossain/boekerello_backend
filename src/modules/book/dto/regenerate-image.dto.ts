import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class RegenerateImageDto {
  @ApiProperty({ example: 3, description: 'Overall page number (1 = cover)' })
  @IsInt()
  @Min(1)
  @Max(50)
  pageNumber: number;

  @ApiPropertyOptional({ description: 'Text of the page the image belongs to' })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  text?: string;

  @ApiProperty({ description: 'How the user wants the illustration to change' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  instruction: string;

  @ApiPropertyOptional({ example: 'Watercolor' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  illustrationStyle?: string;

  @ApiPropertyOptional({ description: 'Characters appearing in the book' })
  @IsOptional()
  @IsArray()
  characters?: {
    id?: string;
    _id?: string;
    name?: string;
    visualDescription?: string;
  }[];

  @ApiPropertyOptional({ description: 'Current image URL, used as reference' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  currentImageUrl?: string;
}
