import {
  createBookDownloadToken,
  verifyBookDownloadToken,
} from '../../common/utils/download-token.util';
import {
  Injectable,
  BadRequestException,
  UnprocessableEntityException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import axios from 'axios';
import * as jwt from 'jsonwebtoken';
import { ConfigService } from '@nestjs/config';
import { Book, BookDocument } from './schemas/book.schema';
import { CreateBookDto, BookUserDetailsDto } from './dto/create-book.dto';
import { UpdateBookDto } from './dto/update-book.dto';
import { RegenerateImageDto } from './dto/regenerate-image.dto';
import { CharacterType, BookStatus } from '../../common/enums/book.enum';
import { CloudinaryService } from '../../infrastructure/cloudinary/cloudinary.service';
import { RoleType } from '../../common/enums/role.enum';
import { THEME_SUBJECT_MAP } from '../../common/enums/theme-subject.map';
import { PRICING, MAX_IMAGE_EDITS_PER_BOOK } from '../../common/constants/pricing.constant';
import { User, UserDocument } from '../auth/schemas/user.schema';
import {
  PrintOrder,
  PrintOrderDocument,
} from '../print-order/schemas/print-order.schema';
import { UserStatus } from '../../common/enums/user-status.enum';
import { FILE_SIZE_LIMITS } from '../../common/utils/multer.util';
import { PdfGenerationService } from './pdf-generation.service';
import { EmailService } from '../../infrastructure/email/email.service';

const PDF_LAYOUT_VERSION = 20;

interface AiBookResult {
  title?: string;
  pages: {
    pageNumber: number;
    text: string;
    imageUrl?: string;
    kind?: string;
    storyPageNumber?: number;
    title?: string;
  }[];
  coverImageUrl?: string;
  backCoverText?: string;
}

@Injectable()
export class BookService {
  private readonly logger = new Logger(BookService.name);

  constructor(
    @InjectModel(Book.name) private readonly bookModel: Model<BookDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(PrintOrder.name)
    private readonly printOrderModel: Model<PrintOrderDocument>,
    private readonly cloudinaryService: CloudinaryService,
    private readonly configService: ConfigService,
    private readonly pdfGenerationService: PdfGenerationService,
    private readonly emailService: EmailService,
  ) {}

  async create(
    rawData: unknown,
    files: {
      characterPhotos?: Express.Multer.File[];
      voiceRecording?: Express.Multer.File[];
    },
    currentUser?: UserDocument,
  ) {
    const dto = await this.validateDto(rawData);
    this.assertCharacterFieldsMatchType(dto);

    if (!THEME_SUBJECT_MAP[dto.theme]?.includes(dto.subject)) {
      throw new UnprocessableEntityException(
        `Subject "${dto.subject}" is not valid for theme "${dto.theme}".`,
      );
    }

    let user: UserDocument;
    let accessToken: string;
    let refreshToken: string;

    if (currentUser) {
      user = currentUser;
      const tokens = this.generateTokens(user);
      accessToken = tokens.accessToken;
      refreshToken = tokens.refreshToken;
      user.refreshToken = refreshToken;
      await user.save({ validateBeforeSave: false });
    } else {
      if (!dto.user) {
        throw new BadRequestException(
          'User registration details are required for new/guest users.',
        );
      }

      if (dto.user.email !== dto.user.confirmEmail) {
        throw new BadRequestException('Email and confirm email do not match');
      }

      const resolved = await this.resolveUser(dto.user);
      user = resolved.user;
      accessToken = resolved.accessToken;
      refreshToken = resolved.refreshToken;
    }

    const ownerId = user._id.toString();

    const photos = files.characterPhotos ?? [];
    if (photos.some((photo) => photo.size > FILE_SIZE_LIMITS.image)) {
      throw new BadRequestException(
        'Each character photo must be 10MB or smaller',
      );
    }
    if (photos.length && photos.length !== dto.characters.length) {
      throw new BadRequestException(
        `Expected ${dto.characters.length} character photo(s) (one per character, same order) but received ${photos.length}.`,
      );
    }

    const characters = await Promise.all(
      dto.characters.map(async (char, index) => {
        const file = photos[index];
        if (!file) return { ...char };
        const uploaded = await this.cloudinaryService.upload(
          file.path,
          `character-${ownerId}-${Date.now()}-${index}`,
          `storybook/characters/${ownerId}`,
        );
        return {
          ...char,
          photoUrl: uploaded.url,
          photoPublicId: uploaded.publicId,
        };
      }),
    );

    let voiceRecordingUrl: string | undefined;
    let voiceRecordingPublicId: string | undefined;
    const voiceFile = files.voiceRecording?.[0];
    if (voiceFile) {
      const uploaded = await this.cloudinaryService.upload(
        voiceFile.path,
        `voice-${ownerId}-${Date.now()}`,
        `storybook/voice/${ownerId}`,
      );
      voiceRecordingUrl = uploaded.url;
      voiceRecordingPublicId = uploaded.publicId;
    }

    const book = await this.bookModel.create({
      owner: ownerId,
      ageCategory: dto.ageCategory,
      theme: dto.theme,
      subject: dto.subject,
      specialMessage: dto.specialMessage,
      illustrationStyle: dto.illustrationStyle,
      font: dto.font,
      language: dto.language,
      regionalVariant: dto.regionalVariant,
      characters,
      specialEvent: dto.specialEvent,
      creatorName: dto.creatorName,
      foreword: dto.foreword,
      voiceRecordingUrl,
      voiceRecordingPublicId,
      status: BookStatus.PENDING_PAYMENT,
    });

    return {
      book,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
      accessToken,
      refreshToken,
    };
  }

  /** Called by the Stripe webhook. Atomic, so a duplicate webhook delivery returns null. */
  async confirmPayment(bookId: string, sessionId: string) {
    return this.bookModel.findOneAndUpdate(
      { _id: bookId, status: BookStatus.PENDING_PAYMENT },
      {
        $set: {
          status: BookStatus.GENERATING,
          paidAt: new Date(),
          stripeSessionId: sessionId,
          generationAmount: PRICING.BOOK_GENERATION_AMOUNT,
        },
      },
      { new: true },
    );
  }

  /** The AI call. Runs after payment is confirmed (started by the webhook or retry endpoint). */
  async generate(book: BookDocument) {
    this.logger.log(
      `[AI Generation] Starting generation process for book ID: ${book._id}`,
    );
    try {
      const generated = await this.callAiGeneration(book);

      book.title = generated.title;
      book.pages = generated.pages as any;
      if (generated.coverImageUrl) book.coverImageUrl = generated.coverImageUrl;
      if (generated.backCoverText && !book.backCoverText) {
        book.backCoverText = generated.backCoverText;
      }
      book.status = BookStatus.COMPLETED;
      book.generationError = undefined;
      book.failureType = undefined;
      book.failureMessage = undefined;

      // Send "book generated" email — never let email failure crash generation
      try {
        const owner = await this.userModel
          .findById(book.owner)
          .select('name email language')
          .lean();
        if (owner?.email) {
          await this.emailService
            .sendBookGeneratedEmail(
              owner.email,
              owner.name || 'there',
              book.title || 'Your Storybook',
              (book._id as any).toString(),
              book.language || (owner as any)?.language,
              createBookDownloadToken(
                (book._id as any).toString(),
                this.configService.get<string>('auth.accessTokenSecret') || '',
              ),
            )
            .catch((emailErr) =>
              this.logger.warn(
                `[Email] Book generated email failed for ${owner.email}: ${emailErr?.message}`,
              ),
            );
        }
      } catch (emailErr: any) {
        this.logger.warn(`[Email] Could not fetch owner for email: ${emailErr?.message}`);
      }
      this.logger.log(
        `[AI Generation] Successfully completed and saved book ID: ${book._id}`,
      );
    } catch (err: any) {
      book.status = BookStatus.FAILED;

      const status = err.response?.status;
      const errData = err.response?.data;
      const rawErrorMsg = errData
        ? typeof errData === 'object'
          ? JSON.stringify(errData)
          : String(errData)
        : (err.message ?? 'AI generation failed');
      book.generationError = rawErrorMsg;

      // Classify error type and user-friendly explanation
      if (
        errData?.error?.code === 'image_quality_rejected' ||
        errData?.error?.code === 'story_quality_rejected'
      ) {
        book.failureType = 'IMAGE_QUALITY';
        book.failureMessage =
          errData?.error?.message ||
          'Generated story or illustrations did not meet visual quality checks. Please try again.';
      } else if (err.message?.includes('Illustrations missing')) {
        book.failureType = 'IMAGE_QUALITY';
        book.failureMessage =
          'Some of the illustrations could not be created. Please try again.';
      } else if (
        err.message?.includes('moderation') ||
        errData?.moderation ||
        errData?.approved === false
      ) {
        book.failureType = 'CONTENT_MODERATION';
        book.failureMessage =
          'Story content was flagged by the content moderation filter.';
      } else if (errData?.error?.code === 'invalid_provider_response') {
        book.failureType = 'SERVER_ERROR';
        book.failureMessage =
          'The AI story planner produced an incomplete chapter outline. Please retry generation.';
      } else if (errData?.error?.code === 'ai_provider_error') {
        const isImage = errData?.error?.message?.toLowerCase()?.includes('image');
        book.failureType = isImage ? 'IMAGE_QUALITY' : 'SERVER_ERROR';
        book.failureMessage = isImage
          ? 'The image generation service encountered a temporary OpenAI provider error. Please click retry to generate again.'
          : 'The story generation service encountered a temporary OpenAI provider error. Please click retry to generate again.';
      } else if (
        status === 504 ||
        err.code === 'ECONNABORTED' ||
        (typeof rawErrorMsg === 'string' &&
          rawErrorMsg.includes('504 Gateway Time-out'))
      ) {
        book.failureType = 'TIMEOUT';
        book.failureMessage =
          'The AI generation server took too long to respond. Please try again.';
      } else {
        book.failureType = 'SERVER_ERROR';
        book.failureMessage =
          'An unexpected error occurred during generation. Please try again.';
      }

      this.logger.error(
        `[AI Generation] Failed for book ID: ${book._id}. Type: ${book.failureType}. Error: ${rawErrorMsg}`,
      );
    }

    await book.save();
  }

  /**
   * Allows retrying AI generation for a paid book that is stuck in GENERATING or FAILED.
   * Capped at 5 retries for regular customers.
   * Supports optional updated wizard data / replacement photos ("Fix & Retry") with zero extra payment.
   */
  async retryGeneration(
    bookId: string,
    userId: string,
    role: RoleType,
    rawData?: string,
    files?: {
      characterPhotos?: Express.Multer.File[];
      voiceRecording?: Express.Multer.File[];
    },
  ) {
    const filter =
      role === RoleType.ADMIN
        ? { _id: bookId }
        : { _id: bookId, owner: String(userId) };
    const book = await this.bookModel.findOne(filter);
    if (!book) throw new BadRequestException('Book not found');

    if (!book.paidAt) {
      throw new BadRequestException(
        'Cannot generate: book payment has not been completed',
      );
    }

    if (book.status === BookStatus.COMPLETED) {
      throw new BadRequestException('Book is already generated successfully');
    }

    const MAX_RETRIES = 5;
    const isAdmin = role === RoleType.ADMIN;

    if (!isAdmin) {
      if (book.failureType === 'CONTENT_MODERATION' && !rawData) {
        throw new BadRequestException(
          'This story was flagged by our content check, so retrying without changes will not help. Please update the story details or contact support.',
        );
      }
      if ((book.retryCount ?? 0) >= MAX_RETRIES) {
        throw new BadRequestException(
          `Maximum retry limit (${MAX_RETRIES}) reached for this book. Please contact support for assistance or a refund.`,
        );
      }
    }

    // A running generation can take a long time. Treat GENERATING as stuck
    // after allowing a 5-minute buffer beyond the 35-minute AI request timeout.
    if (book.status === BookStatus.GENERATING) {
      const stuckAfterMs = 40 * 60_000;
      const lastUpdate = (book as any).updatedAt?.getTime?.() ?? 0;
      if (Date.now() - lastUpdate < stuckAfterMs) {
        throw new BadRequestException(
          'Generation is still in progress. Please wait.',
        );
      }
    }

    // If user provided updated data / form fields from the "Fix & Retry" wizard:
    if (rawData) {
      const dto = await this.validateDto(rawData);
      this.assertCharacterFieldsMatchType(dto);

      if (!THEME_SUBJECT_MAP[dto.theme]?.includes(dto.subject)) {
        throw new UnprocessableEntityException(
          `Subject "${dto.subject}" is not valid for theme "${dto.theme}".`,
        );
      }

      book.ageCategory = dto.ageCategory;
      book.theme = dto.theme;
      book.subject = dto.subject;
      book.specialMessage = dto.specialMessage;
      book.illustrationStyle = dto.illustrationStyle;
      book.font = dto.font;
      book.specialEvent = dto.specialEvent;
      book.foreword = dto.foreword;
      book.creatorName = dto.creatorName;
      book.language = dto.language;

      const photos = files?.characterPhotos ?? [];
      const ownerId = book.owner.toString();

      const characters = await Promise.all(
        dto.characters.map(async (char, index) => {
          const file = photos[index];
          if (file) {
            const uploaded = await this.cloudinaryService.upload(
              file.path,
              `character-${ownerId}-${Date.now()}-${index}`,
              `storybook/characters/${ownerId}`,
            );
            return {
              ...char,
              photoUrl: uploaded.url,
              photoPublicId: uploaded.publicId,
            };
          }
          // Preserve previously uploaded photo if not replaced
          const existingPhoto = book.characters?.[index]?.photoUrl;
          const existingPublicId = book.characters?.[index]?.photoPublicId;
          return {
            ...char,
            photoUrl: (char as any).photoUrl || existingPhoto,
            photoPublicId: existingPublicId,
          };
        }),
      );
      book.characters = characters as any;

      const voiceFile = files?.voiceRecording?.[0];
      if (voiceFile) {
        const uploaded = await this.cloudinaryService.upload(
          voiceFile.path,
          `voice-${ownerId}-${Date.now()}`,
          `storybook/voice/${ownerId}`,
        );
        book.voiceRecordingUrl = uploaded.url;
        book.voiceRecordingPublicId = uploaded.publicId;
      }
    }

    // Atomic claim: if two retries arrive together, only one gets the book
    const claimed = await this.bookModel.findOneAndUpdate(
      {
        _id: book._id,
        status: book.status,
        updatedAt: (book as any).updatedAt,
      },
      {
        $set: {
          status: BookStatus.GENERATING,
          ...(rawData
            ? {
                ageCategory: book.ageCategory,
                theme: book.theme,
                subject: book.subject,
                specialMessage: book.specialMessage,
                illustrationStyle: book.illustrationStyle,
                font: book.font,
                specialEvent: book.specialEvent,
                foreword: book.foreword,
                creatorName: book.creatorName,
                language: book.language,
                characters: book.characters,
                voiceRecordingUrl: book.voiceRecordingUrl,
                voiceRecordingPublicId: book.voiceRecordingPublicId,
              }
            : {}),
        },
        $inc: { retryCount: isAdmin ? 0 : 1 },
        $unset: {
          generationError: 1,
          failureType: 1,
          failureMessage: 1,
        },
      },
      { new: true },
    );
    if (!claimed) {
      throw new BadRequestException('Generation was already restarted');
    }

    this.logger.log(
      `[AI Generation] Retry manually triggered (attempt ${claimed.retryCount}/${MAX_RETRIES}) for book ID: ${claimed._id} by user: ${userId}`,
    );

    // Fire AI call in background
    this.generate(claimed).catch((err) =>
      this.logger.error(
        `Generation crashed for book ${claimed._id}: ${err.message}`,
      ),
    );

    return claimed;
  }

  /**
   * Find-or-create-then-login:
   * - Email doesn't exist: create a new account
   * - Email exists + correct password: log in
   * - Email exists + wrong password: reject
   */
  private async resolveUser(details: BookUserDetailsDto) {
    let user = await this.userModel
      .findOne({ email: details.email })
      .select('+password');

    if (user) {
      const isMatch = await user.comparePassword(details.password);
      if (!isMatch) {
        throw new BadRequestException(
          'An account with this email already exists. Please enter the correct password to continue, or log in first.',
        );
      }
      if (user.status === UserStatus.SUSPENDED) {
        throw new ForbiddenException(
          'Your account has been suspended. Please contact support.',
        );
      }
    } else {
      user = await this.userModel.create({
        name: details.name,
        email: details.email,
        password: details.password,
        country: details.country,
      });
    }

    const { accessToken, refreshToken } = this.generateTokens(user);

    user.refreshToken = refreshToken;
    await user.save({ validateBeforeSave: false });

    return { user, accessToken, refreshToken };
  }

  private generateTokens(user: UserDocument) {
    const payload = { _id: user._id.toString(), role: user.role };
    const accessSecret = this.configService.get<string>(
      'auth.accessTokenSecret',
    )!;
    const accessExpires = this.configService.get<string>(
      'auth.accessTokenExpires',
      '7d',
    );
    const refreshSecret = this.configService.get<string>(
      'auth.refreshTokenSecret',
    )!;
    const refreshExpires = this.configService.get<string>(
      'auth.refreshTokenExpires',
      '10d',
    );

    const accessToken = jwt.sign(payload, accessSecret, {
      expiresIn: accessExpires as any,
    });
    const refreshToken = jwt.sign(payload, refreshSecret, {
      expiresIn: refreshExpires as any,
    });

    return { accessToken, refreshToken };
  }

  /**
   * Sends multipart/form-data to the AI story endpoint:
   * `data` (JSON string), `images` (character photos), `audio` (optional narration).
   */
  private async callAiGeneration(book: BookDocument): Promise<AiBookResult> {
    const url = this.configService.get<string>('ai.bookGenerationUrl');
    if (!url) {
      throw new Error('AI_BOOK_GENERATION_URL not configured');
    }
    this.logger.log(`[AI Generation] Target AI endpoint: ${url}`);

    // Build a rich, descriptive storyIdea that explicitly guides the AI model to span 13 pages
    const cleanEnum = (val?: string) =>
      val ? val.replace(/_/g, ' ').toLowerCase() : '';

    const subjectStr = cleanEnum(book.subject);
    const themeStr = cleanEnum(book.theme);
    const messageStr = cleanEnum(book.specialMessage);

    const characters = book.characters.map((c, i) => {
      const isPerson = c.type === CharacterType.PERSON;
      const isAnimal = c.type === CharacterType.ANIMAL;

      const name = isPerson
        ? c.name || `Character ${i + 1}`
        : isAnimal
          ? c.animalName || `Animal ${i + 1}`
          : c.objectName || `Object ${i + 1}`;

      const traits: string[] = [];
      if (isPerson) {
        if (c.gender) traits.push(`Gender: ${c.gender}`);
        if (c.hobbies) traits.push(`Hobbies: ${c.hobbies}`);
        if (c.favoriteFood) traits.push(`Favorite food: ${c.favoriteFood}`);
      } else if (isAnimal) {
        if (c.animalSpecies) traits.push(`Species: ${c.animalSpecies}`);
        traits.push('Animal companion');
      } else {
        traits.push('Special companion object');
      }

      const visualDescription = isAnimal
        ? `A ${c.animalSpecies || 'pet'} named ${name}`
        : isPerson
          ? `A ${c.gender ? cleanEnum(c.gender) : 'child'} aged ${c.age ?? 'young'}`
          : `A special object or item named ${name}`;

      return {
        id: (c as any)._id?.toString() || `char-${i + 1}`,
        name,
        type: c.type,
        speciesOrRole: isAnimal ? c.animalSpecies : !isPerson ? 'object' : undefined,
        age: isPerson && typeof c.age === 'number' ? c.age : null,
        traits,
        referenceImageUrls: c.photoUrl ? [c.photoUrl] : [],
        visualDescription,
      };
    });

    // Character summaries to ensure the AI's story planner includes EVERY supplied character
    const charSummaries = characters.map((c) => {
      if (c.type === CharacterType.PERSON) {
        return `${c.name} (main character, age ${c.age ?? 'young'})`;
      } else if (c.type === CharacterType.ANIMAL) {
        return `${c.name} (${c.speciesOrRole || 'animal'} companion)`;
      }
      return `${c.name} (special companion object/item)`;
    });

    const primaryChar = characters[0];
    const charName = primaryChar?.name || 'the main character';

    const charListWithIds = characters
      .map((c) => `${c.name} (ID: ${c.id})`)
      .join(', ');

    let narrativeIdea = `A full 13-page children's story featuring all supplied characters: ${charListWithIds}.`;
    narrativeIdea += ` Main character: ${charName}.`;
    if (charSummaries.length > 1) {
      narrativeIdea += ` Companions on the journey: ${charSummaries.slice(1).join(', ')}.`;
    }
    narrativeIdea += ` Focus & Theme: ${subjectStr || themeStr || 'an adventure'}`;
    if (messageStr) {
      narrativeIdea += `, learning the value of ${messageStr}`;
    }
    if (book.foreword) {
      narrativeIdea += `. Story inspiration: ${book.foreword}`;
    }
    if (book.specialEvent) {
      narrativeIdea += `. Special event: ${cleanEnum(book.specialEvent)}`;
    }
    narrativeIdea += `. CRITICAL: The story plan and character list MUST explicitly include every single supplied character with its exact ID: ${charListWithIds}. Do not omit any character. The story plan MUST produce exactly 13 distinct story pages (scenes 1 through 13 covering introduction, setting out, meeting companions, facing obstacles, teamwork, turning point, climax, and celebration). Every single one of the 13 pages must be fully generated.`;

    const storyIdea = narrativeIdea;

    // Clean character payload strictly to AI schema (exclude internal helper fields)
    const cleanedCharacters = characters.map(({ type, speciesOrRole, ...rest }) => rest);

    // Complies strictly with the AI API's BookInput schema (additionalProperties: false)
    const storyPayload = {
      bookId: book._id.toString(),
      ageGroup: book.ageCategory,
      language: book.language,
      theme: book.theme,
      illustrationStyle: book.illustrationStyle,
      // Voice recordings are already transcribed to clean text via Whisper into foreword/storyIdea,
      // so we always send storyInputType: 'text' to the AI provider.
      storyInputType: 'text',
      storyIdea,
      voiceTranscript: null,
      dedication: book.creatorName
        ? `Created with love by ${book.creatorName}`
        : null,
      characters: cleanedCharacters,
      pageCount: 13,
    };

    // Buffer character photos in memory so retries do not re-fetch from Cloudinary
    const photoBuffers: { buffer: Buffer; filename: string; contentType: string }[] = [];
    for (let i = 0; i < book.characters.length; i++) {
      const photoUrl = book.characters[i].photoUrl;
      if (!photoUrl) continue;

      this.logger.log(
        `[AI Generation] Fetching character image ${i + 1}/${book.characters.length} from Cloudinary: ${photoUrl}`,
      );
      const img = await axios.get(photoUrl, { responseType: 'arraybuffer' });
      const contentType = String(img.headers['content-type'] ?? 'image/jpeg');
      const ext = contentType.split('/')[1]?.split(';')[0] || 'jpg';
      photoBuffers.push({
        buffer: Buffer.from(img.data),
        filename: `character-${i + 1}.${ext}`,
        contentType,
      });
    }

    const FormData = require('form-data');
    const buildFormData = () => {
      const form = new FormData();
      form.append('data', JSON.stringify(storyPayload));
      for (const p of photoBuffers) {
        form.append('characterPhotos', p.buffer, {
          filename: p.filename,
          contentType: p.contentType,
        });
      }
      return form;
    };

    // If AI server aborts on story planning due to LLM non-determinism (e.g. 9 or 11 pages instead of 13),
    // retry automatically up to 2 times without failing the user.
    const maxAttempts = 3;
    let response: any;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const form = buildFormData();
      this.logger.log(
        `[AI Generation] (Attempt ${attempt}/${maxAttempts}) Sending POST request with payload and images to AI team API (${url})...`,
      );
      try {
        response = await axios.post(url, form, {
          headers: {
            ...form.getHeaders(),
            ...(this.configService.get<string>('ai.apiKey')
              ? {
                  Authorization: `Bearer ${this.configService.get<string>('ai.apiKey')}`,
                }
              : {}),
          },
          timeout: 35 * 60_000, // illustrations take about 2 minutes per page
        });
        break; // Successful response received from AI server
      } catch (err: any) {
        const errCode = err.response?.data?.error?.code;
        const isTransientAiError =
          errCode === 'invalid_provider_response' ||
          errCode === 'ai_provider_error' ||
          errCode === 'story_quality_rejected';

        if (isTransientAiError && attempt < maxAttempts) {
          this.logger.warn(
            `[AI Generation] AI server returned transient error on attempt ${attempt} (${errCode}: ${err.response?.data?.error?.message}). Waiting 4s and retrying...`,
          );
          await new Promise((resolve) => setTimeout(resolve, 4000));
          continue;
        }
        throw err;
      }
    }

    this.logger.log(
      `[AI Generation] Received response from AI API. Status: ${response.status}`,
    );
    return this.mapAiResponse(response.data?.data ?? response.data, book);
  }

  /** Turns the AI team's response into what our Book schema stores. */
  private mapAiResponse(raw: any, book?: BookDocument): AiBookResult {
    if (raw?.approved === false || raw?.moderation?.approved === false) {
      const reasons = raw?.moderation?.reasons?.join('; ') || 'no reason given';
      throw new Error(`AI moderation rejected the story: ${reasons}`);
    }

    const title =
      raw.pages?.title ??
      raw.storyPlan?.title ??
      raw.bookPages?.[0]?.title ??
      'Personalized Story';

    // 1. If AI returns the complete 16-page book layout in raw.bookPages
    if (
      raw?.bookPages &&
      Array.isArray(raw.bookPages) &&
      raw.bookPages.length > 0
    ) {
      const pages = raw.bookPages
        .map((p: any) => {
          let text = p.text || (p.kind === 'cover' ? p.title || '' : '');
          if (p.kind === 'welcome') {
            const isSample =
              !text ||
              text.includes('sample book') ||
              text.includes('voorbeeldboek') ||
              text.includes('livre témoin') ||
              text.includes('glimpse of what is possible');
            if (
              isSample &&
              book?.foreword &&
              !book.foreword.includes('sample book') &&
              !book.foreword.includes('voorbeeldboek')
            ) {
              text = book.foreword;
            }
          }
          return {
            pageNumber: p.pageNumber,
            text,
            imageUrl: p.imageUrl || undefined,
            kind: p.kind,
            storyPageNumber: p.storyPageNumber ?? undefined,
            title: p.title ?? undefined,
          };
        })
        .sort((a: any, b: any) => a.pageNumber - b.pageNumber);

      // Verify that all story pages have completed illustrations
      const missingStoryImages = pages
        .filter((p: any) => p.kind === 'story' && !p.imageUrl)
        .map((p: any) => p.pageNumber);
      if (missingStoryImages.length) {
        throw new Error(
          `Illustrations missing for story page(s): ${missingStoryImages.join(', ')}`,
        );
      }

      const coverImageUrl =
        raw.specialPages?.cover?.imageUrl ||
        raw.bookPages.find((p: any) => p.kind === 'cover')?.imageUrl ||
        pages[0]?.imageUrl;

      const backCoverText =
        raw.specialPages?.backCover?.text ||
        raw.bookPages.find((p: any) => p.kind === 'finalMessage')?.text;

      return {
        title,
        pages,
        coverImageUrl,
        backCoverText,
      };
    }

    // 2. Fallback for older responses without bookPages
    const textPages: any[] = raw?.pages?.pages ?? [];
    const images: any[] = raw?.images ?? [];

    if (!textPages.length) {
      throw new Error('AI response contained no pages');
    }

    const pages = textPages
      .map((p: any) => {
        const image = images.find(
          (i: any) => i.pageNumber === p.pageNumber && i.status === 'completed',
        );
        return {
          pageNumber: p.pageNumber,
          text: p.text,
          imageUrl: image?.imageUrl,
        };
      })
      .sort((a: any, b: any) => a.pageNumber - b.pageNumber);

    const missingImages = pages
      .filter((p: any) => !p.imageUrl)
      .map((p: any) => p.pageNumber);
    if (missingImages.length) {
      throw new Error(
        `Illustrations missing for page(s): ${missingImages.join(', ')}`,
      );
    }

    const coverImageUrl =
      raw.specialPages?.cover?.imageUrl || pages[0]?.imageUrl;

    const backCoverText = raw.specialPages?.backCover?.text;

    return {
      title,
      pages,
      coverImageUrl,
      backCoverText,
    };
  }

  private imageEditStatus(used: number) {
    const limit = MAX_IMAGE_EDITS_PER_BOOK;
    const safeUsed = Math.max(0, used || 0);
    return { used: safeUsed, limit, remaining: Math.max(0, limit - safeUsed) };
  }

  async getImageEditStatus(bookId: string, userId: string) {
    const book = await this.bookModel
      .findOne({ _id: bookId, owner: String(userId) })
      .select('imageEditCount');
    if (!book) throw new BadRequestException('Book not found');
    return this.imageEditStatus(book.imageEditCount);
  }

  /** Atomically uses one image edit. Rejects once the per-book limit is reached. */
  async reserveImageEdit(bookId: string, userId: string) {
    const updated = await this.bookModel.findOneAndUpdate(
      {
        _id: bookId,
        owner: String(userId),
        imageEditCount: { $lt: MAX_IMAGE_EDITS_PER_BOOK },
      },
      { $inc: { imageEditCount: 1 } },
      { new: true },
    );
    if (updated) return this.imageEditStatus(updated.imageEditCount);

    const exists = await this.bookModel.exists({
      _id: bookId,
      owner: String(userId),
    });
    if (!exists) throw new BadRequestException('Book not found');
    throw new ForbiddenException({
      message: `You have used all ${MAX_IMAGE_EDITS_PER_BOOK} image edits for this book.`,
      code: 'IMAGE_EDIT_LIMIT_REACHED',
      ...this.imageEditStatus(MAX_IMAGE_EDITS_PER_BOOK),
    });
  }

  /**
   * Regenerates one illustration. The per-book edit limit is enforced here,
   * in the same call that talks to the AI service, so it cannot be skipped
   * by calling the AI endpoint separately. A failed generation gives the edit back.
   */
  async regenerateImage(bookId: string, userId: string, dto: RegenerateImageDto) {
    await this.reserveImageEdit(bookId, userId);

    try {
      const url = this.configService.get<string>('ai.imageRegenerateUrl');
      if (!url) throw new Error('AI image regenerate URL not configured');

      const characters =
        Array.isArray(dto.characters) && dto.characters.length > 0
          ? dto.characters.slice(0, 20).map((c, i) => ({
              id: String(c.id || c._id || `char-${i + 1}`),
              name: String(c.name || `Character ${i + 1}`),
              visualDescription: String(
                c.visualDescription || `${c.name || 'A character'} in the story`,
              ),
            }))
          : [
              {
                id: 'char-1',
                name: 'Main Character',
                visualDescription: 'The hero of the story',
              },
            ];

      const instruction = dto.instruction.trim();
      const style = (dto.illustrationStyle || 'Watercolor').trim();

      const payload = {
        bookId: String(bookId),
        page: {
          pageNumber: dto.pageNumber,
          text: (dto.text || 'A magical story moment.').trim(),
          sceneDescription: instruction,
          characterIds: [characters[0].id],
          illustrationPrompt: `${instruction}. Illustration in ${style} style.`,
        },
        characters,
        illustrationStyle: style,
        instruction,
        ...(typeof dto.currentImageUrl === 'string' &&
        dto.currentImageUrl.startsWith('http')
          ? { currentImageUrl: dto.currentImageUrl }
          : {}),
      };

      const apiKey = this.configService.get<string>('ai.apiKey');
      const response = await axios.post(url, payload, {
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        timeout: 90_000,
      });

      const imageUrl = response.data?.imageUrl;
      if (!imageUrl) throw new Error('AI service returned no image');

      return {
        imageUrl,
        promptUsed: response.data?.promptUsed,
        ...(await this.getImageEditStatus(bookId, userId)),
      };
    } catch (err: any) {
      await this.releaseImageEdit(bookId, userId).catch(() => undefined);
      this.logger.warn(`Image regeneration failed for book ${bookId}: ${err?.message}`);
      throw new UnprocessableEntityException(
        'AI image service is currently busy generating other illustrations. Please try again or upload a custom image.',
      );
    }
  }

  /** Gives back an edit when the AI generation failed, so failures never cost the user. */
  async releaseImageEdit(bookId: string, userId: string) {
    const updated = await this.bookModel.findOneAndUpdate(
      { _id: bookId, owner: String(userId), imageEditCount: { $gt: 0 } },
      { $inc: { imageEditCount: -1 } },
      { new: true },
    );
    if (updated) return this.imageEditStatus(updated.imageEditCount);
    return this.getImageEditStatus(bookId, userId);
  }

  async findOne(id: string, ownerId: string, role?: RoleType) {
    const filter =
      role === RoleType.ADMIN
        ? { _id: id }
        : {
            $or: [
              { _id: id, owner: String(ownerId) },
              { _id: id, isShowcase: true },
            ],
          };
    const book = await this.bookModel
      .findOne(filter)
      .select('-generationError');
    if (!book) throw new BadRequestException('Book not found');
    return book;
  }


  /** Returns all showcase books publicly — no auth required. */
  async findShowcase() {
    const books = await this.bookModel
      .find({ isShowcase: true, status: BookStatus.COMPLETED })
      .select(
        '-generationError -generationAmount -stripeSessionId -paidAt -retryCount -failureType -failureMessage',
      )
      .sort({ createdAt: -1 });
    return books;
  }

  /**
   * Hard-delete a book.
   * Blocked if isShowcase: true regardless of caller role.
   */
  async deleteBook(bookId: string, userId: string, role: RoleType) {
    const filter =
      role === RoleType.ADMIN
        ? { _id: bookId }
        : { _id: bookId, owner: String(userId) };
    const book = await this.bookModel.findOne(filter);
    if (!book) throw new BadRequestException('Book not found');
    if (book.isShowcase) {
      throw new ForbiddenException(
        'This book is a public showcase example and cannot be deleted via API.',
      );
    }
    await this.bookModel.deleteOne({ _id: bookId });
    return { message: 'Book deleted successfully' };
  }

  /** Public (token-protected) PDF download used by the link in the "book ready" email. */
  async getPdfDownloadByToken(bookId: string, token?: string) {
    const secret = this.configService.get<string>('auth.accessTokenSecret') || '';
    if (!verifyBookDownloadToken(bookId, token, secret)) {
      throw new ForbiddenException('This download link is invalid or has expired.');
    }
    const book = await this.bookModel.findById(bookId).select('owner').lean();
    if (!book) throw new BadRequestException('Book not found');
    return this.getPdfDownload(bookId, String(book.owner));
  }

  async getPdfDownload(bookId: string, ownerId: string, role?: RoleType) {
    const filter =
      role === RoleType.ADMIN
        ? { _id: bookId }
        : {
            $or: [
              { _id: bookId, owner: String(ownerId) },
              { _id: bookId, isShowcase: true },
            ],
          };
    const book = await this.bookModel.findOne(filter);
    if (!book) throw new BadRequestException('Book not found');
    if (book.status !== BookStatus.COMPLETED) {
      throw new BadRequestException(
        'Your book is still being generated and cannot be downloaded yet.',
      );
    }

    if (
      book.pdfUrl &&
      book.pdfVersion === PDF_LAYOUT_VERSION &&
      book.pdfFont === book.font
    ) {
      try {
        const existingPdf = await axios.get<ArrayBuffer>(book.pdfUrl, {
          responseType: 'arraybuffer',
          timeout: 45_000,
          maxContentLength: 100 * 1024 * 1024,
        });
        return {
          buffer: Buffer.from(existingPdf.data),
          fileName: this.getPdfFileName(book.title),
        };
      } catch (error) {
        this.logger.warn(
          `Stored PDF for book ${bookId} could not be read; regenerating it. ${error instanceof Error ? error.message : ''}`,
        );
      }
    }

    const buffer = await this.pdfGenerationService.create(book);
    try {
      const uploaded = await this.cloudinaryService.uploadBuffer(
        buffer,
        `book-${book._id.toString()}-${Date.now()}`,
        `storybook/pdfs/${ownerId}`,
        'raw',
        'pdf',
      );
      book.pdfUrl = uploaded.url;
      book.pdfVersion = PDF_LAYOUT_VERSION;
      book.pdfFont = book.font;
      await book.save();
    } catch (error) {
      // Caching is optional: the requested, freshly generated PDF must still download.
      this.logger.warn(
        `PDF cache upload skipped for book ${bookId}. ${error instanceof Error ? error.message : ''}`,
      );
    }

    return { buffer, fileName: this.getPdfFileName(book.title) };
  }

  /**
   * Copies an externally hosted image (e.g. AI-generated, may expire) to our
   * Cloudinary. Already-hosted or unreachable images are returned unchanged.
   */
  private async rehostImage(url: string, userId: string): Promise<string> {
    if (!url || !/^https?:\/\//i.test(url) || url.includes('res.cloudinary.com')) {
      return url;
    }
    try {
      const img = await axios.get<ArrayBuffer>(url, {
        responseType: 'arraybuffer',
        timeout: 60_000,
      });
      const uploaded = await this.cloudinaryService.uploadBuffer(
        Buffer.from(img.data),
        `page-${userId}-${Date.now()}`,
        `storybook/pages/${userId}`,
        'image',
      );
      return uploaded.url;
    } catch (err: any) {
      this.logger.warn(`[Update] Could not re-host image ${url}: ${err?.message}`);
      return url;
    }
  }

  /**
   * Customer: update/edit their completed book (author, title, position, preface, font, cover photo, pages)
   */
  async update(
    bookId: string,
    userId: string,
    dto: UpdateBookDto,
    coverImageFile?: Express.Multer.File,
  ) {
    const book = await this.bookModel.findOne({
      _id: bookId,
      owner: String(userId),
    });
    if (!book) throw new BadRequestException('Book not found');

    if (book.status !== BookStatus.COMPLETED) {
      throw new BadRequestException('Only completed books can be edited');
    }

    const printed = await this.printOrderModel.exists({
      book: book._id,
      paidAt: { $exists: true },
    });
    if (printed) {
      throw new BadRequestException(
        'This book can no longer be edited because a hardcopy has been ordered',
      );
    }

    const shouldRegeneratePdf = Boolean(
      coverImageFile ||
      dto.coverImageUrl !== undefined ||
      dto.title !== undefined ||
      dto.titlePosition !== undefined ||
      dto.creatorName !== undefined ||
      dto.backCoverText !== undefined ||
      dto.foreword !== undefined ||
      dto.font !== undefined ||
      dto.pages !== undefined,
    );

    // If new cover photo was uploaded via multipart/form-data
    if (coverImageFile) {
      const uploaded = await this.cloudinaryService.upload(
        coverImageFile.path,
        `cover-${userId}-${Date.now()}`,
        `storybook/covers/${userId}`,
      );
      book.coverImageUrl = uploaded.url;
    } else if (dto.coverImageUrl) {
      const hosted = await this.rehostImage(dto.coverImageUrl, userId);
      book.coverImageUrl = hosted;
      const coverP = book.pages.find((p) => p.kind === 'cover' || p.pageNumber === 1);
      if (coverP) {
        coverP.imageUrl = hosted;
      }
    }

    if (dto.title !== undefined) book.title = dto.title;
    if (dto.titlePosition !== undefined) book.titlePosition = dto.titlePosition;
    if (dto.creatorName !== undefined) book.creatorName = dto.creatorName;
    if (dto.backCoverText !== undefined) book.backCoverText = dto.backCoverText;
    if (dto.foreword !== undefined) book.foreword = dto.foreword;
    if (dto.font !== undefined) book.font = dto.font as any;

    if (dto.pages) {
      let pagesInput: any = dto.pages;
      if (typeof pagesInput === 'string') {
        try {
          pagesInput = JSON.parse(pagesInput);
        } catch {
          throw new BadRequestException('`pages` field must be valid JSON');
        }
      }
      if (!Array.isArray(pagesInput)) {
        throw new BadRequestException('`pages` must be an array');
      }
      for (const edit of pagesInput) {
        const page = book.pages.find((p) => {
          if (edit.storyPageNumber !== undefined) {
            return (
              p.kind === 'story' &&
              p.storyPageNumber === Number(edit.storyPageNumber)
            );
          }
          return p.pageNumber === Number(edit.pageNumber);
        });
        if (!page) {
          throw new BadRequestException(
            `Page ${edit.pageNumber ?? edit.storyPageNumber} does not exist`,
          );
        }

        // On cover pages, empty text is valid (cover displays title).
        // On story/welcome/finalMessage pages, text cannot be empty.
        if (page.kind === 'cover') {
          page.text = edit.text ?? '';
        } else {
          if (typeof edit.text !== 'string' || !edit.text.trim()) {
            throw new BadRequestException(
              `Page ${edit.pageNumber ?? edit.storyPageNumber} text cannot be empty`,
            );
          }
          page.text = edit.text;
        }

        if (edit.title !== undefined) {
          page.title = edit.title;
        }
        if (edit.imageUrl) {
          const hosted = await this.rehostImage(edit.imageUrl, userId);
          page.imageUrl = hosted;
          if (page.kind === 'cover' || page.pageNumber === 1) {
            book.coverImageUrl = hosted;
          }
        }
      }
      book.markModified('pages');
    }

    if (shouldRegeneratePdf) {
      // The next download creates a fresh PDF from the edited book.
      book.pdfUrl = undefined;
      book.pdfVersion = undefined;
      book.pdfFont = undefined;
    }

    await book.save();
    return book;
  }

  async findAllForUser(userId: string, role: RoleType) {
    const isAdmin = role === RoleType.ADMIN;
    const query = this.bookModel
      .find(isAdmin ? {} : { owner: String(userId) })
      .sort({ createdAt: -1 });
    if (!isAdmin) query.select('-generationError -pages');
    return query;
  }

  private getPdfFileName(title?: string) {
    const normalized = (title || 'personalized-storybook')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '');
    return `${normalized || 'personalized-storybook'}.pdf`;
  }

  private async validateDto(rawData: unknown): Promise<CreateBookDto> {
    let parsed: unknown = rawData;
    if (typeof rawData === 'string') {
      try {
        parsed = JSON.parse(rawData);
      } catch {
        throw new BadRequestException('`data` field must be valid JSON');
      }
    }

    const dto = plainToInstance(CreateBookDto, parsed);
    const errors = await validate(dto, { whitelist: true });
    if (errors.length) {
      throw new UnprocessableEntityException(
        errors.map((e) => ({
          path: e.property,
          message: Object.values(e.constraints ?? {}).join(', '),
        })),
      );
    }
    return dto;
  }

  private assertCharacterFieldsMatchType(dto: CreateBookDto) {
    dto.characters.forEach((char, i) => {
      if (
        char.type === CharacterType.PERSON &&
        (!char.name || !char.gender || char.age === undefined)
      ) {
        throw new UnprocessableEntityException(
          `Character ${i + 1}: name, gender and age are required for a Person character.`,
        );
      }
      if (
        char.type === CharacterType.ANIMAL &&
        (!char.animalName || !char.animalSpecies)
      ) {
        throw new UnprocessableEntityException(
          `Character ${i + 1}: animalName and animalSpecies are required for an Animal character.`,
        );
      }
      if (char.type === CharacterType.OBJECT && !char.objectName) {
        throw new UnprocessableEntityException(
          `Character ${i + 1}: objectName is required for an Object character.`,
        );
      }
    });
  }
}
