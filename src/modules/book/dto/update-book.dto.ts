import { IsOptional, IsString, IsEnum, IsIn, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { FontType } from '../../../common/enums/book.enum';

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
      'Updated pages array or JSON string of pages [{ pageNumber, text }]',
  })
  @IsOptional()
  pages?: any;
}
