import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { PrintOrder, PrintOrderDocument } from './schemas/print-order.schema';

@Injectable()
export class PrintOrderService {
  constructor(
    @InjectModel(PrintOrder.name) private readonly printOrderModel: Model<PrintOrderDocument>,
  ) {}

  // NOTE: customer-facing "create print order" (checkout, payment) is NOT
  // built yet — this service currently only supports what Admin needs.
  // Placeholder for when the print/payment flow is added:
  // async create(userId: string, bookId: string, quantity: number, ...) { ... }
}