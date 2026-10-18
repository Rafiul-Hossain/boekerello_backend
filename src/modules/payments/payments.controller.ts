import {
  Controller,
  Post,
  Body,
  Req,
  Headers,
  HttpCode,
  BadRequestException,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { SkipThrottle } from '@nestjs/throttler';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiExcludeEndpoint,
} from '@nestjs/swagger';
import { PaymentsService } from './payments.service';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { CreateGenerationCheckoutDto } from './dto/create-generation-checkout.dto';
import { CreatePrintCheckoutDto } from './dto/create-print-checkout.dto';

@ApiTags('Payments')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('generation/checkout')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Retry/create the Stripe checkout for the €8.99 generation fee',
  })
  async generationCheckout(
    @CurrentUser('_id') userId: string,
    @Body() dto: CreateGenerationCheckoutDto,
  ) {
    const data = await this.paymentsService.createGenerationCheckout(
      userId,
      dto.bookId,
    );
    return { message: 'Checkout session created', data };
  }

  @Post('print/checkout')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Stripe checkout for the hardcopy orders currently in the cart',
  })
  async printCheckout(
    @CurrentUser('_id') userId: string,
    @Body() dto: CreatePrintCheckoutDto,
  ) {
    const data = await this.paymentsService.createPrintCheckout(userId, dto);
    return { message: 'Checkout session created', data };
  }

  @Public()
  @SkipThrottle()
  @ApiExcludeEndpoint()
  @Post('webhook')
  @HttpCode(200)
  async webhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature: string,
  ) {
    if (!req.rawBody) throw new BadRequestException('Missing raw body');
    await this.paymentsService.handleWebhook(req.rawBody, signature);
    return { message: 'Webhook processed', data: { received: true } };
  }
}
