import { IsOptional, IsString, IsEnum, IsIn, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { FontType } from '../../../common/enums/book.enum';

export class UpdatePageDto {
  @ApiPropertyOptional({
    description: 'Overall book page number (1 to 16). Page 1 is cover, 2 is welcome, 3-15 are story pages, 16 is final message.',
    example: 3,
  })
  @IsOptional()
  pageNumber?: number;

  @ApiPropertyOptional({
    description: 'Story spread number (1 to 13). Convenient alternative to pageNumber for story pages.',
    example: 1,
  })
  @IsOptional()
  storyPageNumber?: number;

  @ApiPropertyOptional({
    description: 'New text content for the page',
    example: 'Maya looked up at the stars and decided to build her own rocket ship.',
  })
  @IsOptional()
  text?: string;

  @ApiPropertyOptional({
    description: 'Optional title on this page',
    example: 'Chapter 1: The Telescope',
  })
  @IsOptional()
  title?: string;

  @ApiPropertyOptional({
    description: 'New illustration image URL for the page',
  })
  @IsOptional()
  @IsString()
  imageUrl?: string;
}

export class UpdateBookDto {
  @ApiPropertyOptional({
    description: 'Book title',
    example: "Lisa's Camping Adventure",
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  title?: string;

  @ApiPropertyOptional({
    description: 'Cover image URL generated with AI',
  })
  @IsOptional()
  @IsString()
  coverImageUrl?: string;

  @ApiPropertyOptional({
    description: 'Position of title on cover',
    example: 'Middle',
    enum: ['Top', 'Middle', 'Bottom'],
  })
  @IsOptional()
  @IsString()
  @IsIn(['Top', 'Middle', 'Bottom'])
  titlePosition?: string;

  @ApiPropertyOptional({
    description: 'Author name (creatorName)',
    example: 'Mum & Dad',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  creatorName?: string;

  @ApiPropertyOptional({
    description: 'Text on the back of the book',
    example: 'A short introduction that makes readers curious.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  backCoverText?: string;

  @ApiPropertyOptional({
    description: 'Preface / Foreword personal message to the reader',
    example: 'For our dear Lisa, with lots of love.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  foreword?: string;

  @ApiPropertyOptional({
    description: 'Chosen font for book',
    enum: FontType,
    example: FontType.STORYBOOK_CLASSIC,
  })
  @IsOptional()
  @IsEnum(FontType)
  font?: FontType;

  @ApiPropertyOptional({
    description:
      'Array or JSON string of pages to update. Supports matching by storyPageNumber (1..13) or pageNumber (1..16).',
    example: [
      { storyPageNumber: 1, text: 'Updated text for story spread 1...' },
    ],
  })
  @IsOptional()
  pages?: any;
}
