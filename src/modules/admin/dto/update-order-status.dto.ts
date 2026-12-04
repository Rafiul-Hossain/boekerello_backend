import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { PrintOrderStatus } from '../../../common/enums/print-order.enum';

export class UpdateOrderStatusDto {
  @ApiProperty({ enum: PrintOrderStatus, example: PrintOrderStatus.SHIPPED })
  @IsEnum(PrintOrderStatus)
  status: PrintOrderStatus;

  @ApiPropertyOptional({ example: '3SABCD1234567890' })
  @IsOptional()
  @IsString()
  trackingNumber?: string;

  @ApiPropertyOptional({ example: 'https://track.example.com/3SABCD1234567890' })
  @IsOptional()
  @IsString()
  trackingUrl?: string;
}
