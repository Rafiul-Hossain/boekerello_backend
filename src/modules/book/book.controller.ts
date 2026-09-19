import {
  Controller,
  Post,
  Get,
  Param,
  Body,
  UseInterceptors,
  UploadedFiles,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import {
  ApiTags,
  ApiBearerAuth,
  ApiConsumes,
  ApiBody,
  ApiOperation,
} from '@nestjs/swagger';
import { BookService } from './book.service';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { createDiskStorage, FILE_SIZE_LIMITS } from '../../common/utils/multer.util';
import { RoleType } from '../../common/enums/role.enum';
import { Public } from '../../common/decorators/public.decorator';

@ApiTags('Books')
@Controller('books')
export class BookController {
  constructor(private readonly bookService: BookService) {}

  @Post()
  @Public() // account is created/logged-in INSIDE this request — no token needed to call it
  @ApiOperation({ summary: 'Create a personalized storybook + register/login user (single request)' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['data'],
      properties: {
        data: {
          type: 'string',
          description: 'JSON.stringify(CreateBookDto) — includes the "user" object as the last wizard step',
          example: JSON.stringify({
            ageCategory: '3-5',
            theme: 'ADVENTURE_AND_CAREERS',
            subject: 'AIRPLANE',
            specialMessage: 'COURAGE',
            illustrationStyle: 'ANIMATION_3D',
            font: 'STORYBOOK_CLASSIC',
            language: 'English',
            regionalVariant: 'Standard (Brits Engls)',
            characters: [
              { type: 'PERSON', name: 'Lily', gender: 'GIRL', age: 4, hobbies: 'drawing', favoriteFood: 'pizza' },
              { type: 'ANIMAL', animalName: 'Max', animalSpecies: 'dog' },
            ],
            specialEvent: 'BIRTHDAY',
            creatorName: 'Mum & Dad',
            foreword: "A story about Lily's first flying adventure with her dog Max.",
            user: {
              name: 'Jane Doe',
              country: 'United Kingdom',
              email: 'jane@example.com',
              confirmEmail: 'jane@example.com',
              password: 'strongpassword123',
            },
          }),
        },
        characterPhotos: {
          type: 'array',
          items: { type: 'string', format: 'binary' },
          description: '0..5 images, SAME ORDER as data.characters[]',
        },
        voiceRecording: {
          type: 'string',
          format: 'binary',
          description: 'Optional single audio file',
        },
      },
    },
  })
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'characterPhotos', maxCount: 5 },
        { name: 'voiceRecording', maxCount: 1 },
      ],
      {
        storage: createDiskStorage('images'),
        limits: { fileSize: FILE_SIZE_LIMITS.audio },
      },
    ),
  )
  async create(
    @Body('data') data: string,
    @UploadedFiles()
    files: {
      characterPhotos?: Express.Multer.File[];
      voiceRecording?: Express.Multer.File[];
    },
  ) {
    const result = await this.bookService.create(data, files);
    return { message: 'Book created successfully', data: result };
  }

  @Get()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Get books — all books for Admin, own books for User' })
  async findAll(@CurrentUser() user: { _id: string; role: RoleType }) {
    const books = await this.bookService.findAllForUser(user._id, user.role);
    return { message: 'Books fetched successfully', data: books };
  }

  @Get(':id')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Get one book by id' })
  async findOne(@CurrentUser('_id') userId: string, @Param('id') id: string) {
    const book = await this.bookService.findOne(id, userId);
    return { message: 'Book fetched successfully', data: book };
  }
}