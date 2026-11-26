import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Post,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator';
import { RoleType } from '../../common/enums/role.enum';
import { PrintApiOrderService } from './print-api-order.service';

@ApiTags('Admin - Print API')
@ApiBearerAuth('access-token')
@Roles(RoleType.ADMIN)
@Controller('print-api/orders')
export class PrintApiAdminController {
  constructor(private readonly printApiOrderService: PrintApiOrderService) {}

  @Get(':id/preview/:file')
  @ApiOperation({ summary: 'Preview the print PDF (file = cover | content)' })
  async preview(@Param('id') id: string, @Param('file') file: string) {
    if (file !== 'cover' && file !== 'content') {
      throw new BadRequestException('file must be "cover" or "content"');
    }
    const { buffer, fileName } = await this.printApiOrderService.preview(id, file);
    return new StreamableFile(buffer, {
      type: 'application/pdf',
      disposition: `inline; filename="${fileName}"`,
    });
  }

  @Post(':id/send')
  @ApiOperation({ summary: 'Approve: build print files and send order to Print API' })
  async send(@Param('id') id: string) {
    const data = await this.printApiOrderService.sendToPrinter(id);
    return { message: 'Order sent to the printer', data };
  }

  @Post(':id/sync')
  @ApiOperation({ summary: 'Pull the latest status from Print API' })
  async sync(@Param('id') id: string) {
    const data = await this.printApiOrderService.syncOrder(id);
    return { message: 'Order status synced', data };
  }
}
