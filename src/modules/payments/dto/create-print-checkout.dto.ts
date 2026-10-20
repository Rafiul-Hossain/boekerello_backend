import { Type } from 'class-transformer';
import {
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ShippingAddressDto {
  @ApiProperty({ example: '123 Main Street' })
  @IsString()
  @IsNotEmpty()
  line1: string;

  @ApiPropertyOptional({ example: 'Apartment 4B' })
  @IsOptional()
  @IsString()
  line2?: string;

  @ApiProperty({ example: 'Amsterdam' })
  @IsString()
  @IsNotEmpty()
  city: string;

  @ApiProperty({ example: 'North Holland' })
  @IsString()
  @IsNotEmpty()
  state: string;

  @ApiProperty({ example: '1012AB' })
  @IsString()
  @IsNotEmpty()
  zip: string;

  @ApiProperty({ example: 'Netherlands' })
  @IsString()
  @IsNotEmpty()
  country: string;
}

export class CreatePrintCheckoutDto {
  @ApiPropertyOptional({
    description: 'Book ID for direct 1-call checkout without cart',
    example: '67123456789abcdef0123456',
  })
  @IsOptional()
  @IsMongoId()
  bookId?: string;

  @ApiPropertyOptional({
    description: 'Quantity of copies (defaults to 1)',
    example: 1,
    default: 1,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  quantity?: number;

  @ApiProperty({ description: 'Shipping address for the printed book' })
  @ValidateNested()
  @Type(() => ShippingAddressDto)
  shippingAddress: ShippingAddressDto;
}
