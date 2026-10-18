import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiConsumes,
  ApiBody,
} from '@nestjs/swagger';
import { ReviewService } from './review.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RoleType } from '../../common/enums/role.enum';
import {
  createDiskStorage,
  FILE_SIZE_LIMITS,
} from '../../common/utils/multer.util';
import {
  CreateReviewDto,
  GetReviewsQueryDto,
  AdminGetReviewsQueryDto,
  UpdateReviewStatusDto,
} from './dto/review.dto';

@ApiTags('Reviews')
@Controller('reviews')
@UseGuards(JwtAuthGuard)
export class ReviewController {
  constructor(private readonly reviewService: ReviewService) {}

  // ─── Public ────────────────────────────────────────────
  @Public()
  @Get()
  @ApiOperation({ summary: 'Public: approved reviews (paginated)' })
  findApproved(@Query() query: GetReviewsQueryDto) {
    return this.reviewService.findApproved(query);
  }

  @Public()
  @Get('summary')
  @ApiOperation({
    summary: 'Public: average rating, total reviews, total books created',
  })
  getSummary() {
    return this.reviewService.getSummary();
  }

  // ─── Customer ──────────────────────────────────────────
  @Get('mine')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Customer: my own reviews, including ones still pending',
  })
  findMine(@CurrentUser('_id') userId: string) {
    return this.reviewService.findMine(userId);
  }

  @Post()
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Customer: review a completed book (optional photo)',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['bookId', 'rating', 'comment'],
      properties: {
        bookId: { type: 'string' },
        rating: { type: 'number', minimum: 1, maximum: 5 },
        comment: { type: 'string' },
        photo: { type: 'string', format: 'binary' },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('photo', {
      storage: createDiskStorage('images'),
      limits: { fileSize: FILE_SIZE_LIMITS.image },
      fileFilter: (_req, file, cb) => {
        if (!file.mimetype.startsWith('image/')) {
          return cb(
            new BadRequestException('Only image files are allowed'),
            false,
          );
        }
        cb(null, true);
      },
    }),
  )
  create(
    @CurrentUser('_id') userId: string,
    @Body() dto: CreateReviewDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.reviewService.create(userId, dto, file);
  }

  // ─── Admin ─────────────────────────────────────────────
  @Get('all')
  @UseGuards(RolesGuard)
  @Roles(RoleType.ADMIN)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Admin: all reviews with search, status filter, pagination',
  })
  adminFindAll(@Query() query: AdminGetReviewsQueryDto) {
    return this.reviewService.adminFindAll(query);
  }

  @Patch(':id/status')
  @UseGuards(RolesGuard)
  @Roles(RoleType.ADMIN)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Admin: approve or reject a review' })
  adminUpdateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateReviewStatusDto,
  ) {
    return this.reviewService.adminUpdateStatus(id, dto.status);
  }

  @Delete(':id')
  @UseGuards(RolesGuard)
  @Roles(RoleType.ADMIN)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Admin: delete a review and its photo' })
  adminRemove(@Param('id') id: string) {
    return this.reviewService.adminRemove(id);
  }
}
