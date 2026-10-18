import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Review, ReviewDocument } from './schemas/review.schema';
import { Book, BookDocument } from '../book/schemas/book.schema';
import { BookStatus } from '../../common/enums/book.enum';
import { ReviewStatus } from '../../common/enums/review.enum';
import { CloudinaryService } from '../../infrastructure/cloudinary/cloudinary.service';
import {
  createFilter,
  createMeta,
  createPaginationInfo,
} from '../../common/utils/pagination.util';
import {
  CreateReviewDto,
  GetReviewsQueryDto,
  AdminGetReviewsQueryDto,
} from './dto/review.dto';

@Injectable()
export class ReviewService {
  constructor(
    @InjectModel(Review.name)
    private readonly reviewModel: Model<ReviewDocument>,
    @InjectModel(Book.name) private readonly bookModel: Model<BookDocument>,
    private readonly cloudinaryService: CloudinaryService,
  ) {}

  // ─── Customer: submit a review ─────────────────────────
  async create(
    userId: string,
    dto: CreateReviewDto,
    file?: Express.Multer.File,
  ) {
    const book = await this.bookModel.findOne({
      _id: dto.bookId,
      owner: String(userId),
    });
    if (!book) throw new HttpException('Book not found', HttpStatus.NOT_FOUND);

    if (book.status !== BookStatus.COMPLETED) {
      throw new HttpException(
        'You can review a book once it has been generated',
        HttpStatus.BAD_REQUEST,
      );
    }

    const existing = await this.reviewModel.exists({
      user: String(userId),
      book: dto.bookId,
    });
    if (existing) {
      throw new HttpException(
        'You have already reviewed this book',
        HttpStatus.CONFLICT,
      );
    }

    let photoUrl: string | undefined;
    let photoPublicId: string | undefined;
    if (file) {
      const uploaded = await this.cloudinaryService.upload(
        file.path,
        `review-${userId}-${Date.now()}`,
        `storybook/reviews/${userId}`,
      );
      photoUrl = uploaded.url;
      photoPublicId = uploaded.publicId;
    }

    const review = await this.reviewModel.create({
      user: String(userId),
      book: dto.bookId,
      rating: dto.rating,
      comment: dto.comment,
      photoUrl,
      photoPublicId,
    });

    return {
      message: 'Review submitted and is waiting for approval',
      data: review,
    };
  }

  // ─── Customer: my own reviews (all statuses) ───────────
  async findMine(userId: string) {
    const reviews = await this.reviewModel
      .find({ user: String(userId) })
      .populate('book', 'title coverImageUrl')
      .sort({ createdAt: -1 });

    return { message: 'Your reviews fetched successfully', data: reviews };
  }

  // ─── Public: approved reviews ──────────────────────────
  async findApproved(query: GetReviewsQueryDto) {
    const page = Number(query.page || 1);
    const limit = Number(query.limit || 8);
    const filter = { status: ReviewStatus.APPROVED };

    const total = await this.reviewModel.countDocuments(filter);
    const reviews = await this.reviewModel
      .find(filter)
      .select('rating comment photoUrl createdAt user book')
      .populate('user', 'name profileImage')
      .populate('book', 'title coverImageUrl')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    return {
      message: 'Reviews fetched successfully',
      meta: createMeta(page, limit, total),
      data: {
        reviews,
        paginationInfo: createPaginationInfo(page, limit, total),
      },
    };
  }

  // ─── Public: header numbers ────────────────────────────
  async getSummary() {
    const [agg, totalBooksCreated] = await Promise.all([
      this.reviewModel.aggregate<{ avg: number; count: number }>([
        { $match: { status: ReviewStatus.APPROVED } },
        { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } },
      ]),
      this.bookModel.countDocuments({ status: BookStatus.COMPLETED }),
    ]);

    return {
      message: 'Review summary fetched successfully',
      data: {
        averageRating: agg[0] ? Math.round(agg[0].avg * 10) / 10 : 0,
        totalReviews: agg[0]?.count ?? 0,
        totalBooksCreated,
      },
    };
  }

  // ─── Admin: all reviews table ──────────────────────────
  async adminFindAll(query: AdminGetReviewsQueryDto) {
    const page = Number(query.page || 1);
    const limit = Number(query.limit || 10);

    const filter: Record<string, any> = createFilter(query.search, undefined, {
      searchField: 'comment',
    });
    if (query.status) filter.status = query.status;

    const total = await this.reviewModel.countDocuments(filter);
    const reviews = await this.reviewModel
      .find(filter)
      .populate('user', 'name email profileImage')
      .populate('book', 'title coverImageUrl')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    return {
      message: 'Reviews fetched successfully',
      meta: createMeta(page, limit, total),
      data: {
        reviews,
        paginationInfo: createPaginationInfo(page, limit, total),
      },
    };
  }

  // ─── Admin: approve / reject ───────────────────────────
  async adminUpdateStatus(id: string, status: ReviewStatus) {
    const review = await this.reviewModel.findByIdAndUpdate(
      id,
      { status },
      { new: true },
    );
    if (!review)
      throw new HttpException('Review not found', HttpStatus.NOT_FOUND);
    return { message: 'Review status updated successfully', data: review };
  }

  // ─── Admin: delete ─────────────────────────────────────
  async adminRemove(id: string) {
    const review = await this.reviewModel.findByIdAndDelete(id);
    if (!review)
      throw new HttpException('Review not found', HttpStatus.NOT_FOUND);

    if (review.photoPublicId) {
      await this.cloudinaryService.delete(review.photoPublicId);
    }
    return { message: 'Review deleted successfully', data: null };
  }
}
