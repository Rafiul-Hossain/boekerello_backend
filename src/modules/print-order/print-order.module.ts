import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PrintOrder, PrintOrderSchema } from './schemas/print-order.schema';
import { PrintOrderService } from './print-order.service';
import { PrintOrderController } from './print-order.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PrintOrder.name, schema: PrintOrderSchema },
    ]),
  ],
  controllers: [PrintOrderController],
  providers: [PrintOrderService],
  exports: [PrintOrderService, MongooseModule], // exported so AdminModule can reuse the model
})
export class PrintOrderModule {}
