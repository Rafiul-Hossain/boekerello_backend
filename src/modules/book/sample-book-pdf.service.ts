import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { createHash } from 'crypto';
import { FontType } from '../../common/enums/book.enum';
import { CloudinaryService } from '../../infrastructure/cloudinary/cloudinary.service';
import { SampleBookPdfDto } from './dto/sample-book-pdf.dto';
import { PdfBookInput, PdfGenerationService } from './pdf-generation.service';

const SAMPLE_BOOKS = {
  'tanvir-pirate': {
    cover: '/images/explore-stories/pirate-cover-000.png',
    pages: Array.from(
      { length: 13 },
      (_, index) =>
        `/images/explore-stories/pirate-page-${String(index).padStart(3, '0')}.png`,
    ),
  },
  'rishad-dinosaur': {
    cover: '/images/explore-stories/dinosaur-cover-000.png',
    pages: Array.from(
      { length: 13 },
      (_, index) =>
        `/images/explore-stories/dinosaur-page-${String(index).padStart(3, '0')}.png`,
    ),
  },
  'jishad-space': {
    cover: '/images/explore-stories/space-cover-000.png',
    pages: Array.from(
      { length: 13 },
      (_, index) =>
        `/images/explore-stories/space-page-${String(index).padStart(3, '0')}.png`,
    ),
  },
} as const;

type SampleBookSlug = keyof typeof SAMPLE_BOOKS;
type SampleBookLanguage = 'en' | 'nl' | 'fr';
const SAMPLE_PDF_LAYOUT_VERSION = '4';

@Injectable()
export class SampleBookPdfService {
  private readonly logger = new Logger(SampleBookPdfService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly pdfGenerationService: PdfGenerationService,
    private readonly cloudinaryService: CloudinaryService,
  ) {}

  async download(slug: string, language: string, sample: SampleBookPdfDto) {
    const sampleSlug = this.getSampleSlug(slug);
    const sampleLanguage = this.getSampleLanguage(language);
    const cachePublicId = this.getCachePublicId(
      sampleSlug,
      sampleLanguage,
      sample,
    );
    const cachedPdf = await this.getCachedPdf(cachePublicId);

    if (cachedPdf) {
      return { buffer: cachedPdf, fileName: this.getFileName(sample.title) };
    }

    const visual = SAMPLE_BOOKS[sampleSlug];
    const book: PdfBookInput = {
      title: sample.title,
      creatorName: sample.creatorName,
      language: sampleLanguage,
      foreword: sample.foreword,
      backCoverText: sample.finalText,
      font: FontType.STORYBOOK_CLASSIC,
      coverImageUrl: this.toPublicImageUrl(visual.cover),
      logoImageUrl: this.toPublicImageUrl('/images/rikLogo-transparent.png'),
      pages: [
        {
          pageNumber: 1,
          kind: 'cover',
          title: sample.title,
          imageUrl: this.toPublicImageUrl(visual.cover),
          text: '',
        },
        { pageNumber: 2, kind: 'welcome', text: sample.foreword || '' },
        ...sample.storyPages.map((page, index) => ({
          pageNumber: index + 3,
          storyPageNumber: index + 1,
          kind: 'story',
          text: page.text,
          imageUrl: this.toPublicImageUrl(visual.pages[index]),
        })),
        {
          pageNumber: 16,
          kind: 'finalMessage',
          title: sample.title,
          text: sample.finalText || '',
        },
      ],
    };

    const buffer = await this.pdfGenerationService.create(book);
    await this.cachePdf(cachePublicId, buffer);
    return { buffer, fileName: this.getFileName(sample.title) };
  }

  private getSampleSlug(value: string): SampleBookSlug {
    if (value in SAMPLE_BOOKS) return value as SampleBookSlug;
    throw new BadRequestException('Unknown sample book.');
  }

  private getSampleLanguage(value: string): SampleBookLanguage {
    if (value === 'en' || value === 'nl' || value === 'fr') return value;
    throw new BadRequestException('Unsupported sample book language.');
  }

  private toPublicImageUrl(path: string) {
    const frontendUrl = this.configService.get<string>('app.frontendUrl');
    if (
      !frontendUrl ||
      frontendUrl === '*' ||
      !/^https?:\/\//.test(frontendUrl)
    ) {
      throw new BadRequestException(
        'FRONTEND_URL must be an absolute URL to generate sample PDFs.',
      );
    }
    return new URL(path, `${frontendUrl.replace(/\/+$/, '')}/`).toString();
  }

  private getCachePublicId(
    slug: SampleBookSlug,
    language: SampleBookLanguage,
    sample: SampleBookPdfDto,
  ) {
    const contentHash = createHash('sha256')
      .update(
        JSON.stringify({ layoutVersion: SAMPLE_PDF_LAYOUT_VERSION, slug, language, ...sample }),
      )
      .digest('hex')
      .slice(0, 16);
    return `sample-books/pdfs/${slug}-${language}-${contentHash}`;
  }

  private async getCachedPdf(publicId: string): Promise<Buffer | undefined> {
    try {
      const url = await this.cloudinaryService.getRawResourceUrl(publicId);
      if (!url) return undefined;
      const response = await axios.get<ArrayBuffer>(url, {
        responseType: 'arraybuffer',
        timeout: 45_000,
        maxContentLength: 100 * 1024 * 1024,
      });
      return Buffer.from(response.data);
    } catch (error) {
      this.logger.warn(
        `Sample PDF cache lookup skipped: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      return undefined;
    }
  }

  private async cachePdf(publicId: string, buffer: Buffer) {
    try {
      const lastSeparator = publicId.lastIndexOf('/');
      await this.cloudinaryService.uploadBuffer(
        buffer,
        publicId.slice(lastSeparator + 1),
        publicId.slice(0, lastSeparator),
        'raw',
        'pdf',
      );
    } catch (error) {
      this.logger.warn(
        `Sample PDF cache upload skipped: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  private getFileName(title: string) {
    const normalized = title
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '');
    return `${normalized || 'sample-storybook'}.pdf`;
  }
}
