import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { PrintOrder, PrintOrderDocument } from '../print-order/schemas/print-order.schema';
import { PrintOrderStatus } from '../../common/enums/print-order.enum';
import { createPaginationInfo } from '../../common/utils/pagination.util';

@Injectable()
export class AdminOrderService {
  constructor(
    @InjectModel(PrintOrder.name) private readonly printOrderModel: Model<PrintOrderDocument>,
  ) {}

  /** Cards API */
  async getCards() {
    const [totalOrder, totalPending, totalDelivered, revenueAgg] = await Promise.all([
      this.printOrderModel.countDocuments(),
      this.printOrderModel.countDocuments({ status: PrintOrderStatus.PAYMENT_PENDING }),
      this.printOrderModel.countDocuments({ status: PrintOrderStatus.DELIVERED }),
      this.printOrderModel.aggregate([{ $group: { _id: null, total: { $sum: '$totalAmount' } } }]),
    ]);

    return {
      totalOrder,
      totalPendingOrder: totalPending,
      totalBooksDelivered: totalDelivered,
      printingRevenue: revenueAgg[0]?.total ?? 0,
    };
  }

  /** Table API — filter tabs + search + pagination */
  async findAll(status?: PrintOrderStatus, search?: string, page = 1, limit = 9) {
    const filter: any = {};
    if (status) filter.status = status;

    const query = this.printOrderModel
      .find(filter)
      .populate('user', 'name email')
      .populate('book', 'theme')
      .sort({ createdAt: -1 });

    // search by customer name/email requires a lookup — using populate + in-memory filter
    // for simplicity here; for large datasets this should become an aggregation $lookup instead
    let orders = await query.exec();
    if (search) {
      const s = search.toLowerCase();
      orders = orders.filter(
        (o: any) =>
          o.user?.name?.toLowerCase().includes(s) || o.user?.email?.toLowerCase().includes(s),
      );
    }

    const total = orders.length;
    const paged = orders.slice((page - 1) * limit, page * limit);

    return { rows: paged, meta: createPaginationInfo(total, page, limit) };
  }

  async findOne(id: string) {
    const order = await this.printOrderModel
      .findById(id)
      .populate('user', 'name email createdAt')
      .populate('book', 'theme coverImageUrl pages');
    if (!order) throw new BadRequestException('Order not found');
    return order;
  }

  async updateStatus(id: string, status: PrintOrderStatus) {
    const order = await this.printOrderModel.findByIdAndUpdate(id, { status }, { new: true });
    if (!order) throw new BadRequestException('Order not found');
    return order;
  }
}