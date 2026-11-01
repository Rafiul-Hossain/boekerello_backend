import {
  Body,
  Controller,
  Param,
  Post,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { SampleBookPdfDto } from './dto/sample-book-pdf.dto';
import { SampleBookPdfService } from './sample-book-pdf.service';

@ApiTags('Sample books')
@Controller('sample-books')
export class SampleBookPdfController {
  constructor(private readonly sampleBookPdfService: SampleBookPdfService) {}

  @Post(':slug/download')
  @Public()
  @ApiOperation({
    summary:
      'Download a localized sample book as a PDF using the standard book layout',
  })
  @ApiBody({ type: SampleBookPdfDto })
  async download(
    @Param('slug') slug: string,
    @Query('language') language: string,
    @Body() sample: SampleBookPdfDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { buffer, fileName } = await this.sampleBookPdfService.download(
      slug,
      language,
      sample,
    );
    response.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${fileName}"`,
      'Content-Length': String(buffer.length),
      'Cache-Control': 'public, max-age=86400',
    });
    return new StreamableFile(buffer);
  }
}
