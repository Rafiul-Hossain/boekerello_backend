import {
  Controller,
  Post,
  Get,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  UseInterceptors,
  UploadedFiles,
  UploadedFile,
  Logger,
  BadRequestException,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  FileFieldsInterceptor,
  FileInterceptor,
} from '@nestjs/platform-express';
import {
  ApiTags,
  ApiBearerAuth,
  ApiConsumes,
  ApiBody,
  ApiOperation,
} from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { BookService } from './book.service';
import { PaymentsService } from '../payments/payments.service';
import { UpdateBookDto } from './dto/update-book.dto';
import { RegenerateImageDto } from './dto/regenerate-image.dto';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import {
  createDiskStorage,
  FILE_SIZE_LIMITS,
} from '../../common/utils/multer.util';
import { RoleType } from '../../common/enums/role.enum';
import type { UserDocument } from '../auth/schemas/user.schema';

@ApiTags('Books')
@Controller('books')
export class BookController {
  private readonly logger = new Logger(BookController.name);

  constructor(
    private readonly bookService: BookService,
    private readonly paymentsService: PaymentsService,
  ) {}

  @Post()
  @Public() // guest users can register; logged-in users can omit 'user' and pass Bearer token
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary:
      'Save the book + register/login user (or use logged-in account), then return Stripe checkout URL',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['data'],
      properties: {
        data: {
          type: 'string',
          description:
            'JSON.stringify(CreateBookDto), including the "user" object',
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
              {
                type: 'PERSON',
                name: 'Lily',
                gender: 'GIRL',
                age: 4,
                hobbies: 'drawing',
                favoriteFood: 'pizza',
              },
              { type: 'ANIMAL', animalName: 'Max', animalSpecies: 'dog' },
            ],
            specialEvent: 'BIRTHDAY',
            creatorName: 'Mum & Dad',
            foreword:
              "A story about Lily's first flying adventure with her dog Max.",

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
        fileFilter: (_req, file, cb) => {
          const ok =
            (file.fieldname === 'characterPhotos' &&
              file.mimetype.startsWith('image/')) ||
            (file.fieldname === 'voiceRecording' &&
              file.mimetype.startsWith('audio/'));
          cb(
            ok
              ? null
              : new BadRequestException(
                  `Invalid file type for ${file.fieldname}`,
                ),
            ok,
          );
        },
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
    @CurrentUser() currentUser?: UserDocument,
  ) {
    const result = await this.bookService.create(data, files, currentUser);

    // The book is already saved. If Stripe fails, keep it and return checkout: null,
    // so the client can retry via POST /payments/generation/checkout.
    let checkout: { checkoutUrl: string | null; sessionId: string } | null =
      null;
    try {
      checkout = await this.paymentsService.createGenerationCheckout(
        result.user._id.toString(),
        result.book._id.toString(),
      );
    } catch (err: unknown) {
      const errorMessage =
        err instanceof Error
          ? err.message
          : typeof err === 'string'
            ? err
            : (JSON.stringify(err) ?? 'Unknown error');
      this.logger.error(
        `Checkout creation failed for book ${result.book._id.toString()}: ${errorMessage}`,
      );
    }

    return {
      message: 'Book created. Continue to payment to start generation.',
      data: { ...result, checkout },
    };
  }

  @Get()
  @SkipThrottle()
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Get books: all books for Admin, own books for User',
  })
  async findAll(@CurrentUser() user: { _id: string; role: RoleType }) {
    const books = await this.bookService.findAllForUser(user._id, user.role);
    return { message: 'Books fetched successfully', data: books };
  }

  // ─── Public showcase ────────────────────────────────────────────────────────
  @Public()
  @SkipThrottle()
  @Get('showcase')
  @ApiOperation({
    summary: 'Public: returns the showcase / demo books (no auth required)',
  })
  async findShowcase() {
    const books = await this.bookService.findShowcase();
    return { message: 'Showcase books fetched successfully', data: books };
  }

  // ─── Delete (owner or admin, blocked for showcase) ──────────────────────────
  @Delete(':id')
  @SkipThrottle()
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary:
      'Delete a book (owner or admin). Returns 403 if the book is a showcase example.',
  })
  async deleteBook(
    @CurrentUser() user: { _id: string; role: RoleType },
    @Param('id') id: string,
  ) {
    const result = await this.bookService.deleteBook(id, user._id, user.role);
    return result;
  }

  @Public()
  @Get(':id/download-link')
  @SkipThrottle()
  @ApiOperation({
    summary:
      'Download a completed book PDF using the signed link from the "book ready" email',
  })
  async downloadPdfByToken(
    @Param('id') id: string,
    @Query('token') token: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { buffer, fileName } = await this.bookService.getPdfDownloadByToken(
      id,
      token,
    );
    response.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${fileName}"`,
      'Content-Length': String(buffer.length),
      'Cache-Control': 'private, max-age=0, no-store',
    });
    return new StreamableFile(buffer);
  }

  @Get(':id/download')
  @SkipThrottle()
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary:
      'Download a completed book as a high-quality PDF with original, uncropped illustrations',
  })
  async downloadPdf(
    @CurrentUser() user: { _id?: string; id?: string; role?: RoleType },
    @Param('id') id: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { buffer, fileName } = await this.bookService.getPdfDownload(
      id,
      user?._id || user?.id || '',
      user?.role,
    );
    response.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${fileName}"`,
      'Content-Length': String(buffer.length),
      'Cache-Control': 'private, max-age=0, no-store',
    });
    return new StreamableFile(buffer);
  }

  @Get(':id/image-edits')
  @SkipThrottle()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'How many AI image edits are left for this book' })
  async imageEditStatus(
    @CurrentUser() user: { _id: string },
    @Param('id') id: string,
  ) {
    const data = await this.bookService.getImageEditStatus(id, user._id);
    return { message: 'Image edit status fetched', data };
  }

  @Post(':id/image-edits/reserve')
  @SkipThrottle()
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Use one AI image edit (403 when the book limit is reached)',
  })
  async reserveImageEdit(
    @CurrentUser() user: { _id: string },
    @Param('id') id: string,
  ) {
    const data = await this.bookService.reserveImageEdit(id, user._id);
    return { message: 'Image edit reserved', data };
  }

  @Post(':id/image-edits/regenerate')
  @SkipThrottle()
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary:
      'Regenerate one illustration with AI. Enforces the per-book edit limit (403 when reached)',
  })
  async regenerateImage(
    @CurrentUser() user: { _id: string },
    @Param('id') id: string,
    @Body() dto: RegenerateImageDto,
  ) {
    const data = await this.bookService.regenerateImage(id, user._id, dto);
    return { message: 'Image regenerated', data };
  }

  @Post(':id/image-edits/release')
  @SkipThrottle()
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Give back an image edit after a failed generation',
  })
  async releaseImageEdit(
    @CurrentUser() user: { _id: string },
    @Param('id') id: string,
  ) {
    const data = await this.bookService.releaseImageEdit(id, user._id);
    return { message: 'Image edit released', data };
  }

  @Get(':id')
  @SkipThrottle()
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Get one book by id (also used to poll generation status)',
  })
  async findOne(
    @CurrentUser() user: { _id?: string; id?: string; role?: RoleType },
    @Param('id') id: string,
  ) {
    const book = await this.bookService.findOne(
      id,
      user?._id || user?.id || '',
      user?.role,
    );
    return { message: 'Book fetched successfully', data: book };
  }

  @Patch(':id')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary:
      'Customer: update/edit their completed book (multipart/form-data with optional coverImage file)',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        title: { type: 'string', example: "Lisa's Camping Adventure" },
        titlePosition: { type: 'string', example: 'Middle' },
        creatorName: { type: 'string', example: 'Mum & Dad' },
        backCoverText: {
          type: 'string',
          example: 'A wonderful story about Lisa exploring the forest.',
        },
        foreword: {
          type: 'string',
          example: 'For our dear Lisa, with lots of love.',
        },
        font: { type: 'string', example: 'STORYBOOK_CLASSIC' },
        coverImage: {
          type: 'string',
          format: 'binary',
          description: 'Optional replacement cover image file',
        },
        pages: {
          type: 'string',
          description:
            'Optional JSON string or array of updated pages. Supports matching by storyPageNumber (1..13) or pageNumber (1..16).',
          example: JSON.stringify([
            { storyPageNumber: 1, text: 'Updated story text for page 1...' },
          ]),
        },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('coverImage', {
      storage: createDiskStorage('images'),
      limits: { fileSize: FILE_SIZE_LIMITS.image },
      fileFilter: (_req, file, cb) => {
        if (!file.mimetype.startsWith('image/')) {
          return cb(
            new BadRequestException(
              'Only image files are allowed for coverImage',
            ),
            false,
          );
        }
        cb(null, true);
      },
    }),
  )
  async update(
    @CurrentUser('_id') userId: string,
    @Param('id') id: string,
    @Body() dto: UpdateBookDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    const updatedBook = await this.bookService.update(id, userId, dto, file);
    return {
      message: 'Book updated successfully',
      data: updatedBook,
    };
  }

  @Post(':id/retry')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary:
      'Retry AI generation for a paid book that failed (supports optional updated wizard data / replacement photos without extra payment)',
  })
  @ApiConsumes('multipart/form-data', 'application/json')
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'characterPhotos', maxCount: 5 },
        { name: 'voiceRecording', maxCount: 1 },
      ],
      {
        storage: createDiskStorage('images'),
        limits: { fileSize: FILE_SIZE_LIMITS.audio },
        fileFilter: (_req, file, cb) => {
          const ok =
            (file.fieldname === 'characterPhotos' &&
              file.mimetype.startsWith('image/')) ||
            (file.fieldname === 'voiceRecording' &&
              file.mimetype.startsWith('audio/'));
          cb(
            ok
              ? null
              : new BadRequestException(
                  `Invalid file type for ${file.fieldname}`,
                ),
            ok,
          );
        },
      },
    ),
  )
  async retry(
    @CurrentUser() user: { _id: string; role: RoleType },
    @Param('id') id: string,
    @Body('data') data?: string,
    @UploadedFiles()
    files?: {
      characterPhotos?: Express.Multer.File[];
      voiceRecording?: Express.Multer.File[];
    },
  ) {
    const book = await this.bookService.retryGeneration(
      id,
      user._id,
      user.role,
      data,
      files,
    );
    return {
      message:
        'Book generation restarted successfully. You can poll GET /books/:id to check status.',
      data: book,
    };
  }
}
