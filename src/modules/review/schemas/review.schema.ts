import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { ReviewStatus } from '../../../common/enums/review.enum';

export type ReviewDocument = Review & Document;

@Schema({ timestamps: true })
export class Review {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  user: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Book', required: false, default: null })
  book?: Types.ObjectId;

  @Prop({ required: true, min: 1, max: 5 })
  rating: number;

  @Prop({ required: true, trim: true, maxlength: 1000 })
  comment: string;

  @Prop()
  photoUrl?: string;

  @Prop()
  photoPublicId?: string;

  @Prop({
    type: String,
    enum: ReviewStatus,
    default: ReviewStatus.PENDING,
    index: true,
  })
  status: ReviewStatus;
}

export const ReviewSchema = SchemaFactory.createForClass(Review);

// Index user for fast lookup of a user's global review
ReviewSchema.index({ user: 1 });
