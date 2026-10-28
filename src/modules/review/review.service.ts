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

// Full user profile fields including avatar (profileImage), excluding sensitive auth tokens
export const USER_PROFILE_FIELDS =
  'name email username dob phone gender role bio address country profileImage multiProfileImage status isVerified language createdAt updatedAt';

@Injectable()
export class ReviewService {
  constructor(
    @InjectModel(Review.name)
    private readonly reviewModel: Model<ReviewDocument>,
    @InjectModel(Book.name) private readonly bookModel: Model<BookDocument>,
    private readonly cloudinaryService: CloudinaryService,
  ) {}

  // ─── Customer: submit a global review ─────────────────────────
  async create(
    userId: string,
    dto: CreateReviewDto,
    file?: Express.Multer.File,
  ) {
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

    // Check if user already has an existing global review
    let review = await this.reviewModel.findOne({ user: String(userId) });

    if (review) {
      review.rating = dto.rating;
      review.comment = dto.comment;
      if (photoUrl) {
        if (review.photoPublicId) {
          await this.cloudinaryService
            .delete(review.photoPublicId)
            .catch(() => {});
        }
        review.photoUrl = photoUrl;
        review.photoPublicId = photoPublicId;
      }
      review.status = ReviewStatus.PENDING;
      await review.save();
    } else {
      review = await this.reviewModel.create({
        user: String(userId),
        rating: dto.rating,
        comment: dto.comment,
        photoUrl,
        photoPublicId,
        status: ReviewStatus.PENDING,
      });
    }

    const populatedReview = await this.reviewModel
      .findById(review._id)
      .populate('user', USER_PROFILE_FIELDS);

    return {
      message: 'Review submitted successfully and is waiting for approval',
      data: populatedReview,
    };
  }

  // ─── Customer: my own reviews (all statuses) ───────────
  async findMine(userId: string) {
    const reviews = await this.reviewModel
      .find({ user: String(userId) })
      .populate('user', USER_PROFILE_FIELDS)
      .sort({ createdAt: -1 });

    return { message: 'Your reviews fetched successfully', data: reviews };
  }

  // ─── Public: visible reviews ───────────────────────────
  // A submitted review is displayed immediately. Admins can remove a review
  // from the public landing page by marking it REJECTED.
  async findPublic(query: GetReviewsQueryDto) {
    const page = Number(query.page || 1);
    const limit = Number(query.limit || 8);
    const filter = { status: { $ne: ReviewStatus.REJECTED } };

    const total = await this.reviewModel.countDocuments(filter);
    const reviews = await this.reviewModel
      .find(filter)
      .select('rating comment photoUrl createdAt user status')
      .populate('user', USER_PROFILE_FIELDS)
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
        { $match: { status: { $ne: ReviewStatus.REJECTED } } },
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
      .populate('user', USER_PROFILE_FIELDS)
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
    const review = await this.reviewModel
      .findByIdAndUpdate(id, { status }, { new: true })
      .populate('user', USER_PROFILE_FIELDS);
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
      await this.cloudinaryService.delete(review.photoPublicId).catch(() => {});
    }
    return { message: 'Review deleted successfully', data: null };
  }
}
