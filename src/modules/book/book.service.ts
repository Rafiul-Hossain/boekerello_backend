import {
  Injectable,
  BadRequestException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Book, BookDocument } from './schemas/book.schema';
import { CreateBookDto } from './dto/create-book.dto';
import { CharacterType, BookStatus } from '../../common/enums/book.enum';
import { CloudinaryService } from '../../infrastructure/cloudinary/cloudinary.service';

@Injectable()
export class BookService {
  constructor(
    @InjectModel(Book.name) private readonly bookModel: Model<BookDocument>,
    private readonly cloudinaryService: CloudinaryService,
  ) {}

  /**
   * Single "create book" entry point.
   * `rawData` = JSON.parse()'d string sent under the "data" field of the
   * multipart form (since nested arrays/objects can't travel as plain
   * multipart fields). Files arrive separately via Multer.
   */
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

    // characterPhotos[i] maps 1:1 by array position to dto.characters[i]
    const photos = files.characterPhotos ?? [];
    if (photos.length && photos.length !== dto.characters.length) {
      throw new BadRequestException(
        `Expected ${dto.characters.length} character photo(s) (one per character, same order) but received ${photos.length}.`,
      );
    }

    const characters = await Promise.all(
      dto.characters.map(async (char, index) => {
        const file = photos[index];
        if (!file) return { ...char }; // photo optional per screenshots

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
      status: BookStatus.SUBMITTED,
    });

    return book;
  }

  async findOne(id: string, ownerId: string) {
    const book = await this.bookModel.findOne({ _id: id, owner: ownerId });
    if (!book) throw new BadRequestException('Book not found');
    return book;
  }

  async findAllForUser(ownerId: string) {
    return this.bookModel.find({ owner: ownerId }).sort({ createdAt: -1 });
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

  /** Cross-field check class-validator's @ValidateIf can't fully express for embedded arrays */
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