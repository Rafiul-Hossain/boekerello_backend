import { IsEnum } from 'class-validator';
import { PrintOrderStatus } from '../../../common/enums/print-order.enum';

export class UpdateOrderStatusDto {
  @IsEnum(PrintOrderStatus)
  status: PrintOrderStatus;
}
