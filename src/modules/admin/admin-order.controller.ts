import { Controller, Get, Patch, Param, Query, Body } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator';
import { RoleType } from '../../common/enums/role.enum';
import { AdminOrderService } from './admin-order.service';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { PrintOrderStatus } from '../../common/enums/print-order.enum';

@ApiTags('Admin - Orders')
@ApiBearerAuth('access-token')
@Roles(RoleType.ADMIN)
@Controller('admin/orders')
export class AdminOrderController {
  constructor(private readonly adminOrderService: AdminOrderService) {}

  @Get('cards')
  @ApiOperation({ summary: '4 order summary cards' })
  async getCards() {
    const data = await this.adminOrderService.getCards();
    return { message: 'Order cards fetched successfully', data };
  }

  @Get()
  @ApiOperation({ summary: 'Orders table — filter tabs + search + pagination' })
  @ApiQuery({ name: 'status', required: false, enum: PrintOrderStatus })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async findAll(
    @Query('status') status?: PrintOrderStatus,
    @Query('search') search?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    const pageNum = page ? Number(page) : 1;
    const limitNum = limit ? Number(limit) : 9;
    const data = await this.adminOrderService.findAll(
      status,
      search,
      pageNum,
      limitNum,
    );
    return {
      message: 'Orders fetched successfully',
      meta: data.meta,
      data: {
        rows: data.rows,
        meta: data.meta,
        paginationInfo: data.meta,
      },
    };
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Single order detail — tracking + customer + book preview',
  })
  async findOne(@Param('id') id: string) {
    const data = await this.adminOrderService.findOne(id);
    return { message: 'Order details fetched successfully', data };
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update order status (tracking step)' })
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    const data = await this.adminOrderService.updateStatus(id, dto.status, {
      trackingNumber: dto.trackingNumber,
      trackingUrl: dto.trackingUrl,
    });
    return { message: 'Order status updated successfully', data };
  }
}
