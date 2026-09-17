import {Injectable,BadRequestException,UnprocessableEntityException,} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import axios from 'axios';
import { ConfigService } from '@nestjs/config';
import { Book, BookDocument } from './schemas/book.schema';
import { CreateBookDto } from './dto/create-book.dto';
import { CharacterType, BookStatus } from '../../common/enums/book.enum';
import { CloudinaryService } from '../../infrastructure/cloudinary/cloudinary.service';
import { RoleType } from '../../common/enums/role.enum';
import { THEME_SUBJECT_MAP } from '../../common/enums/theme-subject.map';
@Injectable()
export class BookService {
  constructor(
    @InjectModel(Book.name) private readonly bookModel: Model<BookDocument>,
    private readonly cloudinaryService: CloudinaryService,
    private readonly configService: ConfigService,
  ) {}

  async create(
    ownerId: string,
    rawData: unknown,
    files: {
      characterPhotos?: Express.Multer.File[];
      voiceRecording?: Express.Multer.File[];
    },
  ) {
    const dto = await this.validateDto(rawData);
    this.assertCharacterFieldsMatchType(dto);
        if (!THEME_SUBJECT_MAP[dto.theme]?.includes(dto.subject)) {
      throw new UnprocessableEntityException(
        `Subject "${dto.subject}" is not valid for theme "${dto.theme}".`,
      );
    }

    const photos = files.characterPhotos ?? [];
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
        return { ...char, photoUrl: uploaded.url, photoPublicId: uploaded.publicId };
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

    // Save the submission first (status SUBMITTED) so nothing is lost
    // even if the AI call fails.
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
      status: BookStatus.SUBMITTED,
    });

    // Synchronous call — AI team's response, in the SAME request, contains
    // the generated result (per their confirmation).
    book.status = BookStatus.GENERATING;
    await book.save();

    try {
      const generated = await this.callAiGeneration(book);

      book.pages = generated.pages ?? [];
      book.coverImageUrl = generated.coverImageUrl;
      book.pdfUrl = generated.pdfUrl;
      book.status = BookStatus.COMPLETED;
      book.generationError = undefined;
    } catch (err: any) {
      book.status = BookStatus.FAILED;
      book.generationError = err.message ?? 'AI generation failed';
    }

    await book.save();
    return book;
  }

  /**
   * ⚠️ ASSUMPTION — response shape { pages, coverImageUrl, pdfUrl } is a
   * best guess pending AI team's actual response contract. Update this
   * mapping once confirmed.
   */
  private async callAiGeneration(book: BookDocument): Promise<{
    pages?: { pageNumber: number; text: string; imageUrl?: string }[];
    coverImageUrl?: string;
    pdfUrl?: string;
  }> {
    const url = this.configService.get<string>('ai.bookGenerationUrl');
    if (!url) {
      throw new Error('AI_BOOK_GENERATION_URL not configured');
    }

    const response = await axios.post(url, book, {
      headers: {
        'Content-Type': 'application/json',
        ...(this.configService.get<string>('ai.apiKey')
          ? { Authorization: `Bearer ${this.configService.get<string>('ai.apiKey')}` }
          : {}),
      },
      timeout: 120_000, // 2 min — adjust once AI team confirms typical duration
    });

    return response.data;
  }

  async findOne(id: string, ownerId: string) {
    const book = await this.bookModel.findOne({ _id: id, owner: ownerId });
    if (!book) throw new BadRequestException('Book not found');
    return book;
  }

  /**
   * Single method for both roles:
   * - ADMIN → sees ALL books (no owner filter)
   * - USER  → sees only their own books
   */
  async findAllForUser(userId: string, role: RoleType) {
    const filter = role === RoleType.ADMIN ? {} : { owner: userId };
    return this.bookModel.find(filter).sort({ createdAt: -1 });
  }

  // ---- helpers ----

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
      if (char.type === CharacterType.PERSON && (!char.name || !char.gender || char.age === undefined)) {
        throw new UnprocessableEntityException(
          `Character ${i + 1}: name, gender and age are required for a Person character.`,
        );
      }
      if (char.type === CharacterType.ANIMAL && (!char.animalName || !char.animalSpecies)) {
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