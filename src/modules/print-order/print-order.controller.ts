import { Controller, Get, Param } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { PrintOrderService } from './print-order.service';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

@ApiTags('Print Orders')
@ApiBearerAuth('access-token')
@Controller('print-orders')
export class PrintOrderController {
  constructor(private readonly printOrderService: PrintOrderService) {}

  @Get('mine')
  @ApiOperation({
    summary: 'Customer: get all print orders for logged-in user',
  })
  async findMine(@CurrentUser('_id') userId: string) {
    return this.printOrderService.findMine(userId);
  }

  @Get()
  @ApiOperation({
    summary: 'Customer: get all print orders for logged-in user',
  })
  async findAll(@CurrentUser('_id') userId: string) {
    return this.printOrderService.findMine(userId);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Customer: get single print order details and tracking status',
  })
  async findOne(@CurrentUser('_id') userId: string, @Param('id') id: string) {
    return this.printOrderService.findOne(id, userId);
  }
}
