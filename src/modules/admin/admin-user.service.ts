import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { User } from '../auth/schemas/user.schema';
import { Book, BookDocument } from '../book/schemas/book.schema';
import {
  PrintOrder,
  PrintOrderDocument,
} from '../print-order/schemas/print-order.schema';
import { BookStatus } from '../../common/enums/book.enum';
import { UserStatus } from '../../common/enums/user-status.enum';
import { PrintOrderStatus } from '../../common/enums/print-order.enum';
import { createPaginationInfo } from '../../common/utils/pagination.util'; // reuse your existing util

@Injectable()
export class AdminUserService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<any>,
    @InjectModel(Book.name) private readonly bookModel: Model<BookDocument>,
    @InjectModel(PrintOrder.name)
    private readonly printOrderModel: Model<PrintOrderDocument>,
  ) {}

  /** Table API — search + pagination */
  async findAll(search?: string, page = 1, limit = 9) {
    const filter: any = {};
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
      ];
    }

    const [users, total] = await Promise.all([
      this.userModel
        .find(filter)
        .select('name email createdAt')
        .skip((page - 1) * limit)
        .limit(limit)
        .sort({ createdAt: -1 }),
      this.userModel.countDocuments(filter),
    ]);

    // Books Generated / Books Printed per row — aggregated per user
    const userIds = users.map((u) => u._id);
    const [generatedCounts, printedCounts] = await Promise.all([
      this.bookModel.aggregate([
        { $match: { owner: { $in: userIds }, status: BookStatus.COMPLETED } },
        { $group: { _id: '$owner', count: { $sum: 1 } } },
      ]),
      this.printOrderModel.aggregate([
        {
          $match: {
            user: { $in: userIds },
            status: { $ne: PrintOrderStatus.PAYMENT_PENDING },
          },
        },
        { $group: { _id: '$user', count: { $sum: '$quantity' } } },
      ]),
    ]);
    const genMap = new Map(
      generatedCounts.map((g) => [String(g._id), g.count]),
    );
    const printMap = new Map(
      printedCounts.map((p) => [String(p._id), p.count]),
    );

    const rows = users.map((u) => ({
      _id: u._id,
      name: (u as any).name,
      email: (u as any).email,
      registrationDate: (u as any).createdAt,
      booksGenerated: genMap.get(String(u._id)) ?? 0,
      booksPrinted: printMap.get(String(u._id)) ?? 0,
    }));

    return { rows, meta: createPaginationInfo(page, limit, total) };
  }

  /** Detail API — cards + generated books gallery + order history */
  async findOne(userId: string) {
    const user = await this.userModel
      .findById(userId)
      .select('name email createdAt status');
    if (!user) throw new BadRequestException('User not found');

    const [books, orders, printOrderCount] = await Promise.all([
      this.bookModel
        .find({ owner: userId, status: BookStatus.COMPLETED })
        .select(
          'title coverImageUrl theme subject ageCategory language font illustrationStyle creatorName foreword backCoverText titlePosition pages status retryCount createdAt',
        )
        .sort({ createdAt: -1 }),
      this.printOrderModel
        .find({
          user: userId,
          status: { $ne: PrintOrderStatus.PAYMENT_PENDING },
        })
        .populate('book', 'theme')
        .sort({ createdAt: -1 }),
      this.printOrderModel.countDocuments({
        user: userId,
        status: { $ne: PrintOrderStatus.PAYMENT_PENDING },
      }),
    ]);

    return {
      user,
      totalBooksGenerated: books.length,
      totalPrintOrders: printOrderCount,
      generatedBooks: books,
      orderHistory: orders,
    };
  }

  async updateStatus(userId: string, status: UserStatus) {
    const user = await this.userModel.findByIdAndUpdate(
      userId,
      { status },
      { new: true },
    );
    if (!user) throw new BadRequestException('User not found');
    return user;
  }
}
