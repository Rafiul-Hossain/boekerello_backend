import { IsOptional, IsString } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateBookDto {
  @ApiPropertyOptional({
    description: 'Book title',
    example: "Lisa's Camping Adventure",
  })
  @IsOptional()
  @IsString()
  title?: string;

  @ApiPropertyOptional({
    description: 'Position of title on cover',
    example: 'Middle',
  })
  @IsOptional()
  @IsString()
  titlePosition?: string;

  @ApiPropertyOptional({
    description: 'Author name (creatorName)',
    example: 'Mum & Dad',
  })
  @IsOptional()
  @IsString()
  creatorName?: string;

  @ApiPropertyOptional({
    description: 'Text on the back of the book',
    example: 'A short introduction that makes readers curious.',
  })
  @IsOptional()
  @IsString()
  backCoverText?: string;

  @ApiPropertyOptional({
    description: 'Preface / Foreword personal message to the reader',
    example: 'For our dear Lisa, with lots of love.',
  })
  @IsOptional()
  @IsString()
  foreword?: string;

  @ApiPropertyOptional({
    description: 'Chosen font for book',
    example: 'STORYBOOK_CLASSIC',
  })
  @IsOptional()
  @IsString()
  font?: string;

  @ApiPropertyOptional({
    description:
      'Updated pages array or JSON string of pages [{ pageNumber, text, imageUrl }]',
  })
  @IsOptional()
  pages?: any;
}
