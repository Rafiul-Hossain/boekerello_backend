import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import {
  clip,
  endPath,
  PDFDocument,
  PDFImage,
  PDFFont,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  StandardFonts,
  rgb,
} from 'pdf-lib';
import { BookDocument } from './schemas/book.schema';

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const STORY_SPREAD_WIDTH = A4_WIDTH * 2;

type PdfPage = ReturnType<PDFDocument['addPage']>;

type StoryPalette = {
  background: string;
  accent: string;
  accentSoft: string;
  ribbon: string;
};

const STORY_PALETTES: StoryPalette[] = [
  {
    background: '#FFF7EE',
    accent: '#F39B73',
    accentSoft: '#FFE0CF',
    ribbon: '#E97893',
  },
  {
    background: '#F2F9FF',
    accent: '#74B8E8',
    accentSoft: '#D7EDFF',
    ribbon: '#6597D5',
  },
  {
    background: '#F5FBEF',
    accent: '#90BB6A',
    accentSoft: '#DFF1CE',
    ribbon: '#76A66A',
  },
  {
    background: '#FBF5FF',
    accent: '#B995DE',
    accentSoft: '#EBDCFB',
    ribbon: '#A77BCB',
  },
];

@Injectable()
export class PdfGenerationService {
  private readonly logger = new Logger(PdfGenerationService.name);

  async create(book: BookDocument): Promise<Buffer> {
    if (!book.pages?.length) {
      throw new BadRequestException(
        'This book has no generated pages to export.',
      );
    }

    const pdf = await PDFDocument.create();
    pdf.setTitle(book.title || 'Personalized Storybook');
    pdf.setAuthor(book.creatorName || 'Bookerello');
    pdf.setCreator('Bookerello');
    pdf.setSubject('Personalized children’s storybook');

    const bodyFont = await pdf.embedFont(StandardFonts.TimesRoman);
    const titleFont = await pdf.embedFont(StandardFonts.TimesRomanBold);
    const brandFont = await pdf.embedFont(StandardFonts.HelveticaBold);

    const coverPage = pdf.addPage([A4_WIDTH, A4_HEIGHT]);
    const coverImage = await this.embedRemoteImage(
      pdf,
      book.coverImageUrl || book.pages[0]?.imageUrl,
    );
    if (coverImage) {
      // The artwork is the entire cover: no frame, margins, or exposed page
      // background. It is cropped only as needed to fill the A4 cover.
      this.drawImageCover(coverPage, coverImage, 0, 0, A4_WIDTH, A4_HEIGHT);
    }
    this.drawCoverTitle(
      coverPage,
      book.title || 'Your Magical Storybook',
      titleFont,
    );
    this.drawCoverCredit(coverPage, book.creatorName, bodyFont);

    const pagesToRender = book.pages.some((p) => p.kind === 'story')
      ? book.pages.filter((p) => p.kind === 'story')
      : book.pages;

    for (const storyPage of pagesToRender) {
      const page = pdf.addPage([STORY_SPREAD_WIDTH, A4_HEIGHT]);
      const palette =
        STORY_PALETTES[(storyPage.pageNumber - 1) % STORY_PALETTES.length];
      const imageOnLeft = storyPage.pageNumber % 2 === 0;
      this.drawStorySpreadBackground(page, palette, brandFont, imageOnLeft);

      const image = await this.embedRemoteImage(pdf, storyPage.imageUrl);
      if (image) {
        // Every illustration fills its half of the spread edge-to-edge. The
        // clipping path prevents any artwork from bleeding into the text page.
        this.drawImageCover(
          page,
          image,
          imageOnLeft ? 0 : A4_WIDTH,
          0,
          A4_WIDTH,
          A4_HEIGHT,
        );
      }

      this.drawStoryText(page, storyPage.text || '', bodyFont, imageOnLeft);
      this.drawPageNumber(
        page,
        storyPage.pageNumber,
        brandFont,
        palette.ribbon,
        imageOnLeft,
      );
    }

    return Buffer.from(await pdf.save());
  }

  private drawStorySpreadBackground(
    page: PdfPage,
    palette: StoryPalette,
    brandFont: PDFFont,
    imageOnLeft: boolean,
  ) {
    const textStart = imageOnLeft ? A4_WIDTH : 0;
    page.drawRectangle({
      x: 0,
      y: 0,
      width: STORY_SPREAD_WIDTH,
      height: A4_HEIGHT,
      color: this.hexToRgb(palette.background),
    });
    page.drawCircle({
      x: textStart + 34,
      y: A4_HEIGHT - 20,
      size: 42,
      color: this.hexToRgb(palette.accentSoft),
      opacity: 0.72,
    });
    page.drawCircle({
      x: textStart + A4_WIDTH - 10,
      y: 46,
      size: 64,
      color: this.hexToRgb(palette.accentSoft),
      opacity: 0.55,
    });
    this.drawBrandLogo(page, textStart + 62, A4_HEIGHT - 64, brandFont, 0.98);
    this.drawStar(page, textStart + 94, 144, 0.72, palette.accent);
    this.drawStar(page, textStart + A4_WIDTH - 76, 114, 0.62, palette.ribbon);
  }

  private drawBrandLogo(
    page: PdfPage,
    x: number,
    y: number,
    font: PDFFont,
    scale = 1,
  ) {
    const rocketX = x + 10 * scale;
    const rocketY = y - 4 * scale;
    page.drawEllipse({
      x: rocketX,
      y: rocketY + 9 * scale,
      xScale: 8 * scale,
      yScale: 18 * scale,
      color: this.hexToRgb('#E887A1'),
    });
    page.drawCircle({
      x: rocketX,
      y: rocketY + 14 * scale,
      size: 3.4 * scale,
      color: this.hexToRgb('#77C6DD'),
      borderColor: this.hexToRgb('#FFFFFF'),
      borderWidth: scale,
    });
    page.drawSvgPath('M 0 0 L 9 5 L 3 12 Z', {
      x: rocketX - 10 * scale,
      y: rocketY + 2 * scale,
      scale,
      color: this.hexToRgb('#AB88D5'),
    });
    page.drawSvgPath('M 0 0 L -9 5 L -3 12 Z', {
      x: rocketX + 10 * scale,
      y: rocketY + 2 * scale,
      scale,
      color: this.hexToRgb('#71B893'),
    });
    page.drawSvgPath('M 0 0 L 4 0 L 2 8 Z', {
      x: rocketX - 2 * scale,
      y: rocketY - 5 * scale,
      scale,
      color: this.hexToRgb('#F2B84B'),
    });

    const letters = [
      ['B', '#E889A4'],
      ['o', '#E6AC4D'],
      ['o', '#75BFA1'],
      ['k', '#6FAFD5'],
      ['e', '#B08BCE'],
      ['r', '#79B48D'],
      ['e', '#E1A354'],
      ['l', '#83B7DA'],
      ['l', '#AF89C2'],
      ['o', '#E889A4'],
    ] as const;
    let cursor = x + 25 * scale;
    const size = 16 * scale;
    for (const [letter, color] of letters) {
      page.drawText(letter, {
        x: cursor,
        y: y - 7 * scale,
        size,
        font,
        color: this.hexToRgb(color),
      });
      cursor += font.widthOfTextAtSize(letter, size) + 0.5 * scale;
    }
  }

  private drawStar(
    page: PdfPage,
    x: number,
    y: number,
    scale: number,
    color: string,
  ) {
    page.drawSvgPath(
      'M 10 0 L 12.5 7.3 L 20 7.5 L 14 12 L 16 19.5 L 10 15 L 4 19.5 L 6 12 L 0 7.5 L 7.5 7.3 Z',
      { x, y, scale, color: this.hexToRgb(color), opacity: 0.9 },
    );
  }

  private drawImageCover(
    page: PdfPage,
    image: PDFImage,
    x: number,
    y: number,
    width: number,
    height: number,
  ) {
    // Equivalent to CSS `object-fit: cover`: preserve the illustration's
    // proportions while filling the complete assigned area with no white gaps.
    const scale = Math.max(width / image.width, height / image.height);
    const imageWidth = image.width * scale;
    const imageHeight = image.height * scale;
    page.pushOperators(
      pushGraphicsState(),
      rectangle(x, y, width, height),
      clip(),
      endPath(),
    );
    page.drawImage(image, {
      x: x + (width - imageWidth) / 2,
      y: y + (height - imageHeight) / 2,
      width: imageWidth,
      height: imageHeight,
    });
    page.pushOperators(popGraphicsState());
  }

  private drawCoverTitle(page: PdfPage, title: string, font: PDFFont) {
    const maxWidth = A4_WIDTH - 72;
    let fontSize = 32;
    let lines = this.wrapText(
      this.normalizeText(title),
      font,
      fontSize,
      maxWidth,
    );
    while (
      (lines.length > 3 ||
        lines.some(
          (line) => font.widthOfTextAtSize(line, fontSize) > maxWidth,
        )) &&
      fontSize > 24
    ) {
      fontSize -= 1;
      lines = this.wrapText(
        this.normalizeText(title),
        font,
        fontSize,
        maxWidth,
      );
    }

    const lineHeight = fontSize * 1.12;
    const blockHeight = lines.length * lineHeight;
    // Keep the cover heading in the clear top area, horizontally centred like
    // a traditional picture-book cover. It intentionally does not follow the
    // editor's old middle/bottom title setting in the exported PDF.
    const centerY = A4_HEIGHT - 76;
    let y = centerY + blockHeight / 2 - fontSize;

    for (const line of lines) {
      const lineWidth = font.widthOfTextAtSize(line, fontSize);
      const x = (A4_WIDTH - lineWidth) / 2;
      // A compact outline gives the title contrast without covering the
      // illustration with a wide panel.
      for (const [offsetX, offsetY] of [
        [-1.2, 0],
        [1.2, 0],
        [0, -1.2],
        [0, 1.2],
        [-0.9, -0.9],
        [0.9, 0.9],
      ]) {
        page.drawText(line, {
          x: x + offsetX,
          y: y + offsetY,
          size: fontSize,
          font,
          color: this.hexToRgb('#3B2F31'),
          opacity: 0.9,
        });
      }
      page.drawText(line, {
        x,
        y,
        size: fontSize,
        font,
        color: this.hexToRgb('#FFFFFF'),
      });
      y -= lineHeight;
    }
  }

  private drawCoverCredit(page: PdfPage, creatorName: string, font: PDFFont) {
    if (!creatorName) return;
    const text = `Created with love by ${this.normalizeText(creatorName)}`;
    const size = 13;
    const width = font.widthOfTextAtSize(text, size);
    const x = Math.max(24, (A4_WIDTH - width) / 2);
    page.drawText(text, {
      x: x + 0.8,
      y: 39 - 0.8,
      size,
      font,
      color: this.hexToRgb('#1F2530'),
      opacity: 0.75,
    });
    page.drawText(text, {
      x,
      y: 39,
      size,
      font,
      color: this.hexToRgb('#FFFFFF'),
    });
  }

  private drawStoryText(
    page: PdfPage,
    text: string,
    font: PDFFont,
    imageOnLeft: boolean,
  ) {
    const textMargin = 74;
    const textX = (imageOnLeft ? A4_WIDTH : 0) + textMargin;
    const maxWidth = A4_WIDTH - textMargin * 2;
    let fontSize = 20;
    let lines = this.wrapText(
      this.normalizeText(text),
      font,
      fontSize,
      maxWidth,
    );

    while (lines.length > 16 && fontSize > 12) {
      fontSize -= 1;
      lines = this.wrapText(this.normalizeText(text), font, fontSize, maxWidth);
    }

    const lineHeight = fontSize * 1.62;
    const blockHeight = lines.length * lineHeight;
    let y = (A4_HEIGHT + blockHeight) / 2 - fontSize;

    for (const line of lines) {
      page.drawText(line, {
        x: textX,
        y,
        size: fontSize,
        font,
        color: this.hexToRgb('#493D46'),
      });
      y -= lineHeight;
    }
  }

  private drawPageNumber(
    page: PdfPage,
    pageNumber: number,
    font: PDFFont,
    color: string,
    imageOnLeft: boolean,
  ) {
    const label = `Story page ${pageNumber}`;
    const size = 11;
    page.drawText(label, {
      x: (imageOnLeft ? A4_WIDTH : 0) + 74,
      y: 56,
      size,
      font,
      color: this.hexToRgb(color),
    });
  }

  private wrapText(
    text: string,
    font: PDFFont,
    size: number,
    maxWidth: number,
  ) {
    const lines: string[] = [];
    for (const paragraph of text.split(/\r?\n/)) {
      const words = paragraph.split(/\s+/).filter(Boolean);
      if (!words.length) {
        lines.push('');
        continue;
      }
      let line = '';
      for (const word of words) {
        const candidate = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
          line = candidate;
        } else {
          if (line) lines.push(line);
          line = word;
        }
      }
      if (line) lines.push(line);
    }
    return lines;
  }

  private async embedRemoteImage(
    pdf: PDFDocument,
    url?: string,
  ): Promise<PDFImage | null> {
    if (!url) return null;
    try {
      const parsed = new URL(url);
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error('Illustration URL must use HTTP or HTTPS');
      }
      const response = await axios.get<ArrayBuffer>(url, {
        responseType: 'arraybuffer',
        timeout: 45_000,
        maxContentLength: 25 * 1024 * 1024,
      });

      const bytes = Buffer.from(response.data);
      const isPng =
        bytes.length >= 8 &&
        bytes
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      const isJpeg =
        bytes.length >= 3 &&
        bytes[0] === 0xff &&
        bytes[1] === 0xd8 &&
        bytes[2] === 0xff;

      if (isPng) return pdf.embedPng(bytes);
      if (isJpeg) return pdf.embedJpg(bytes);
      throw new Error('Only PNG and JPEG illustrations can be exported to PDF');
    } catch (error) {
      this.logger.error(
        `Unable to include illustration in PDF: ${url}`,
        error instanceof Error ? error.stack : undefined,
      );
      throw new BadRequestException(
        'One or more book illustrations could not be prepared for download.',
      );
    }
  }

  private normalizeText(value: string) {
    return value
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[…]/g, '...');
  }

  private hexToRgb(hex: string) {
    const value = hex.replace('#', '');
    return rgb(
      Number.parseInt(value.slice(0, 2), 16) / 255,
      Number.parseInt(value.slice(2, 4), 16) / 255,
      Number.parseInt(value.slice(4, 6), 16) / 255,
    );
  }
}
