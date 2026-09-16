import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { User } from '../auth/schemas/user.schema';
import { Book, BookDocument } from '../book/schemas/book.schema';
import { PrintOrder, PrintOrderDocument } from '../print-order/schemas/print-order.schema';
import { BookStatus } from '../../common/enums/book.enum';

@Injectable()
export class AdminDashboardService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<any>,
    @InjectModel(Book.name) private readonly bookModel: Model<BookDocument>,
    @InjectModel(PrintOrder.name) private readonly printOrderModel: Model<PrintOrderDocument>,
  ) {}

  /** Single API for all 6 dashboard cards */
  async getCards() {
    const [totalUsers, totalBooksGenerated, totalPrintOrders, revenueAgg, printAgg] =
      await Promise.all([
        this.userModel.countDocuments(),
        this.bookModel.countDocuments({ status: BookStatus.COMPLETED }),
        this.printOrderModel.countDocuments(),
        this.bookModel.aggregate([
          { $match: { status: BookStatus.COMPLETED, generationAmount: { $exists: true } } },
          { $group: { _id: null, total: { $sum: '$generationAmount' } } },
        ]),
        this.printOrderModel.aggregate([
          { $group: { _id: null, total: { $sum: '$totalAmount' } } },
        ]),
      ]);

    const generationRevenue = revenueAgg[0]?.total ?? 0;
    const printingRevenue = printAgg[0]?.total ?? 0;

    return {
      totalUsers,
      totalBooksGenerated,
      totalPrintOrders,
      totalRevenue: generationRevenue + printingRevenue,
      generationRevenue,
      printingRevenue,
    };
  }

  /** Separate API for the monthly overview graph */
  async getOverviewGraph(year: number = new Date().getFullYear()) {
    const [generationByMonth, printingByMonth] = await Promise.all([
      this.bookModel.aggregate([
        {
          $match: {
            status: BookStatus.COMPLETED,
            generationAmount: { $exists: true },
            createdAt: { $gte: new Date(`${year}-01-01`), $lt: new Date(`${year + 1}-01-01`) },
          },
        },
        { $group: { _id: { $month: '$createdAt' }, total: { $sum: '$generationAmount' } } },
      ]),
      this.printOrderModel.aggregate([
        {
          $match: {
            createdAt: { $gte: new Date(`${year}-01-01`), $lt: new Date(`${year + 1}-01-01`) },
          },
        },
        { $group: { _id: { $month: '$createdAt' }, total: { $sum: '$totalAmount' } } },
      ]),
    ]);

    const months = Array.from({ length: 12 }, (_, i) => i + 1);
    const genMap = new Map(generationByMonth.map((m) => [m._id, m.total]));
    const printMap = new Map(printingByMonth.map((m) => [m._id, m.total]));

    return months.map((m) => ({
      month: m,
      generationRevenue: genMap.get(m) ?? 0,
      printingRevenue: printMap.get(m) ?? 0,
    }));
  }
}
