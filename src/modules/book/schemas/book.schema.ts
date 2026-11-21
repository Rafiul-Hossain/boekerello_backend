import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import {
  AgeCategory,
  ThemeType,
  SubjectType,
  SpecialMessageType,
  IllustrationStyleType,
  FontType,
  SpecialEventType,
  BookStatus,
} from '../../../common/enums/book.enum';
import { Character, CharacterSchema } from './character.schema';

@Schema({ _id: false })
export class GeneratedPage {
  @Prop({ required: true }) pageNumber: number;
  @Prop({ default: '' }) text: string;
  @Prop() imageUrl?: string;
  @Prop() kind?: string; // 'cover' | 'welcome' | 'story' | 'finalMessage'
  @Prop() storyPageNumber?: number;
  @Prop() title?: string;
}
export const GeneratedPageSchema = SchemaFactory.createForClass(GeneratedPage);

export type BookDocument = Book & Document;

@Schema({ timestamps: true })
export class Book {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  owner: Types.ObjectId;

  // ---- Step 1-7: wizard selections ----
  @Prop({ type: String, enum: AgeCategory, required: true })
  ageCategory: AgeCategory;

  @Prop({ type: String, enum: ThemeType, required: true })
  theme: ThemeType;

  @Prop({ type: String, enum: SubjectType, required: true })
  subject: SubjectType;

  @Prop({ type: String, enum: SpecialMessageType, required: true })
  specialMessage: SpecialMessageType;

  @Prop({ type: String, enum: IllustrationStyleType, required: true })
  illustrationStyle: IllustrationStyleType;

  @Prop({ type: String, enum: FontType, required: true })
  font: FontType;

  @Prop({ required: true, trim: true })
  language: string; // free text — driven by Google language list on frontend

  @Prop({ trim: true })
  regionalVariant?: string; // e.g. "Standard (Brits Engls)"

  // ---- Step 8: characters (1..N, repeatable block) ----
  @Prop({ type: [CharacterSchema], validate: (v: Character[]) => v.length > 0 })
  characters: Character[];

  // ---- Step 9: special event (optional) ----
  @Prop({ type: String, enum: SpecialEventType })
  specialEvent?: SpecialEventType;

  // ---- Step 10: creator / story details ----
  @Prop({ required: true, trim: true })
  creatorName: string;

  @Prop({ trim: true })
  foreword?: string; // free-form story description / inspiring message

  @Prop()
  voiceRecordingUrl?: string; // Cloudinary secure_url (audio)

  @Prop()
  voiceRecordingPublicId?: string;

  // ---- AI-generated output (populated after AI response) ----
  @Prop({ type: [GeneratedPageSchema], default: [] })
  pages: GeneratedPage[];

  @Prop()
  coverImageUrl?: string;

  @Prop({ trim: true })
  title?: string;

  @Prop({ trim: true, default: 'Middle' })
  titlePosition?: string; // 'Top' | 'Middle' | 'Bottom'

  @Prop({ trim: true })
  backCoverText?: string; // Text on the back cover

  @Prop()
  pdfUrl?: string;

  @Prop()
  pdfVersion?: number;

  @Prop({ type: String, enum: FontType })
  pdfFont?: FontType;

  @Prop()
  generationAmount?: number; // set once payment module charges for generation

  @Prop()
  stripeSessionId?: string;

  @Prop()
  paidAt?: Date;

  @Prop()
  generationError?: string; // populated if AI call fails

  @Prop({ default: 0 })
  retryCount: number;

  @Prop({ default: 0 })
  imageEditCount: number; // AI image regenerations used on this book

  @Prop()
  failureType?: string; // 'IMAGE_QUALITY' | 'CONTENT_MODERATION' | 'TIMEOUT' | 'SERVER_ERROR'

  @Prop()
  failureMessage?: string; // User-friendly error message for frontend display

  // ---- status ----
  @Prop({ type: String, enum: BookStatus, default: BookStatus.SUBMITTED })
  status: BookStatus;

  // ---- showcase flag ----
  // When true this book is a public sample — cannot be deleted via API by anyone.
  // Only removable directly from the database.
  @Prop({ default: false, index: true })
  isShowcase: boolean;
}

export const BookSchema = SchemaFactory.createForClass(Book);
