import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { PrintApiOrderService } from './print-api-order.service';

@ApiTags('Print API')
@Controller('print-api')
export class PrintApiWebhookController {
  constructor(private readonly printApiOrderService: PrintApiOrderService) {}

  /**
   * Print API posts `orderId=<id>` (form-encoded) when an order changes.
   * The body is never trusted: we re-fetch the order from Print API.
   */
  @Public()
  @SkipThrottle()
  @ApiExcludeEndpoint()
  @Post('webhook')
  @HttpCode(200)
  async webhook(@Body('orderId') orderId: string) {
    if (orderId) await this.printApiOrderService.handleWebhook(String(orderId));
    return { message: 'Webhook processed', data: { received: true } };
  }
}
