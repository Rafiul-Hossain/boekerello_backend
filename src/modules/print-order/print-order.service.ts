import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { PrintOrder, PrintOrderDocument } from './schemas/print-order.schema';
import { PrintOrderStatus } from '../../common/enums/print-order.enum';

@Injectable()
export class PrintOrderService {
  constructor(
    @InjectModel(PrintOrder.name)
    private readonly printOrderModel: Model<PrintOrderDocument>,
  ) {}

  /** Customer: get all paid print orders for the current user */
  async findMine(userId: string) {
    const orders = await this.printOrderModel
      .find({
        user: userId,
        status: { $ne: PrintOrderStatus.PAYMENT_PENDING },
      })
      .populate('book', 'title theme coverImageUrl creatorName')
      .sort({ createdAt: -1 });

    return {
      message: 'Print orders fetched successfully',
      data: orders,
    };
  }

  /** Customer: get single print order details and tracking status */
  async findOne(id: string, userId: string) {
    const order = await this.printOrderModel
      .findOne({
        _id: id,
        user: userId,
        status: { $ne: PrintOrderStatus.PAYMENT_PENDING },
      })
      .populate('book', 'title theme coverImageUrl creatorName pages');

    if (!order) {
      throw new NotFoundException('Print order not found');
    }

    return {
      message: 'Print order details fetched successfully',
      data: order,
    };
  }
}
