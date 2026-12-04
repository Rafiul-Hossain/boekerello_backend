import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  PrintOrder,
  PrintOrderDocument,
} from '../print-order/schemas/print-order.schema';
import { PrintOrderStatus } from '../../common/enums/print-order.enum';
import { createPaginationInfo } from '../../common/utils/pagination.util';
import { EmailService } from '../../infrastructure/email/email.service';

@Injectable()
export class AdminOrderService {
  private readonly logger = new Logger(AdminOrderService.name);

  constructor(
    @InjectModel(PrintOrder.name)
    private readonly printOrderModel: Model<PrintOrderDocument>,
    private readonly emailService: EmailService,
  ) {}

  /** Cards API */
  async getCards() {
    const [totalOrder, totalPending, totalDelivered, revenueAgg] =
      await Promise.all([
        this.printOrderModel.countDocuments({
          status: { $ne: PrintOrderStatus.PAYMENT_PENDING },
        }),
        this.printOrderModel.countDocuments({
          status: PrintOrderStatus.PRINTING,
        }),
        this.printOrderModel.countDocuments({
          status: PrintOrderStatus.DELIVERED,
        }),
        this.printOrderModel.aggregate([
          { $match: { status: { $ne: PrintOrderStatus.PAYMENT_PENDING } } },
          { $group: { _id: null, total: { $sum: '$totalAmount' } } },
        ]),
      ]);

    return {
      totalOrder,
      totalPendingOrder: totalPending,
      totalBooksDelivered: totalDelivered,
      printingRevenue: Number((revenueAgg[0]?.total ?? 0).toFixed(2)),
    };
  }

  /** Table API — filter tabs + search + pagination */
  async findAll(
    status?: PrintOrderStatus,
    search?: string,
    page = 1,
    limit = 9,
  ) {
    const filter: any = {};
    if (status) {
      filter.status = status;
    } else {
      filter.status = { $ne: PrintOrderStatus.PAYMENT_PENDING };
    }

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
          o.user?.name?.toLowerCase().includes(s) ||
          o.user?.email?.toLowerCase().includes(s),
      );
    }

    const total = orders.length;
    const paged = orders.slice((page - 1) * limit, page * limit);

    return { rows: paged, meta: createPaginationInfo(page, limit, total) };
  }

  async findOne(id: string) {
    const order = await this.printOrderModel
      .findById(id)
      .populate('user', 'name email createdAt')
      .populate(
        'book',
        'title theme subject coverImageUrl pages creatorName foreword backCoverText font titlePosition language pdfUrl ageCategory status isShowcase',
      );
    if (!order) throw new BadRequestException('Order not found');
    return order;
  }

  async updateStatus(
    id: string,
    status: PrintOrderStatus,
    tracking?: { trackingNumber?: string; trackingUrl?: string },
  ) {
    const order = await this.printOrderModel
      .findById(id)
      .populate('user', 'name email language')
      .populate('book', 'title language');
    if (!order) throw new BadRequestException('Order not found');
    if (!order.paidAt) {
      throw new BadRequestException('This order has not been paid yet');
    }
    if (status === PrintOrderStatus.PAYMENT_PENDING) {
      throw new BadRequestException(
        'A paid order cannot be moved back to payment pending',
      );
    }

    const previousStatus = order.status;
    order.status = status;
    const trackingNumber = tracking?.trackingNumber?.trim();
    const trackingUrl = tracking?.trackingUrl?.trim();
    if (trackingNumber) order.trackingNumber = trackingNumber;
    if (trackingUrl) order.trackingUrl = trackingUrl;
    await order.save();

    if (
      previousStatus !== status &&
      (status === PrintOrderStatus.PRINTING ||
        status === PrintOrderStatus.SHIPPED ||
        status === PrintOrderStatus.DELIVERED)
    ) {
      const customer = order.user as any;
      const book = order.book as any;
      const recipient = customer?.email || order.customerEmail;
      if (recipient) {
        await this.emailService
          .sendHardcopyOrderStatusEmail({
            to: recipient,
            userName: customer?.name,
            orderReference: String(order._id),
            bookTitle: book?.title || 'Your personalised storybook',
            quantity: order.quantity,
            totalAmount: order.totalAmount,
            status,
            trackingNumber: order.trackingNumber,
            trackingUrl: order.trackingUrl,
            language: book?.language || customer?.language,
          })
          .catch((emailError) =>
            this.logger.error(
              `Failed to send status email for print order ${order._id}: ${emailError?.message}`,
            ),
          );
      } else {
        this.logger.warn(
          `No customer email available for print order ${order._id}`,
        );
      }
    }

    return order;
  }
}
