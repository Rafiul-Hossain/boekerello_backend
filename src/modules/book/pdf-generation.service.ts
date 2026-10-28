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
import { BookDocument, GeneratedPage } from './schemas/book.schema';

// Exact dimensions measured from the supplied reference PDF. The cover and
// final page are portrait; its welcome and story pages are wide two-page
// spreads, with an A4-sized half on each side.
const A4_WIDTH = 612.283;
const A4_HEIGHT = 858.898;
const STORY_SPREAD_WIDTH = A4_WIDTH * 2;
const PAPER = '#FFFCF6';
const INK = '#242124';

type PdfPage = ReturnType<PDFDocument['addPage']>;

@Injectable()
export class PdfGenerationService {
  private readonly logger = new Logger(PdfGenerationService.name);

  async create(book: BookDocument): Promise<Buffer> {
    const storyPages = this.getStoryPages(book);
    if (storyPages.length !== 13) {
      throw new BadRequestException(
        `This book needs exactly 13 story pages for the 16-page layout; received ${storyPages.length}.`,
      );
    }

    const pdf = await PDFDocument.create();
    pdf.setTitle(book.title || 'Personalized Storybook');
    pdf.setAuthor(book.creatorName || 'Bookerello');
    pdf.setCreator('Bookerello');
    pdf.setSubject('Personalized children’s storybook');

    const bodyFont = await pdf.embedFont(StandardFonts.Helvetica);
    const titleFont = await pdf.embedFont(StandardFonts.HelveticaBold);
    const coverFont = await pdf.embedFont(StandardFonts.TimesRomanBold);

    // Page 1: full cover, title at the top and brand mark at the bottom.
    const cover = pdf.addPage([A4_WIDTH, A4_HEIGHT]);
    const coverImage = await this.embedRemoteImage(
      pdf,
      book.coverImageUrl || this.getCoverPage(book)?.imageUrl || storyPages[0]?.imageUrl,
    );
    if (coverImage) this.drawImageCover(cover, coverImage, 0, 0, A4_WIDTH, A4_HEIGHT);
    else this.drawDecoratedBackground(cover);
    this.drawCoverTitle(cover, book.title || 'Your Magical Storybook', coverFont);
    this.drawBrandLogo(cover, (A4_WIDTH - 172) / 2, 56, titleFont, 1.12, true);

    // Page 2: a text-only double-page welcome/dedication spread.
    const welcome = pdf.addPage([STORY_SPREAD_WIDTH, A4_HEIGHT]);
    this.drawWelcomePage(welcome, book, bodyFont);

    // Pages 3–15: 13 alternating 50/50 story spreads.
    for (let index = 0; index < storyPages.length; index += 1) {
      const storyPage = storyPages[index];
      const page = pdf.addPage([STORY_SPREAD_WIDTH, A4_HEIGHT]);
      const imageOnLeft = index % 2 === 1;
      this.drawStoryPageBackground(page);
      const image = await this.embedRemoteImage(pdf, storyPage.imageUrl);
      if (image) {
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
      this.drawPageNumber(page, index + 1, bodyFont, imageOnLeft);
    }

    // Page 16: text-only ending/back-cover page.
    const finalPage = pdf.addPage([A4_WIDTH, A4_HEIGHT]);
    this.drawFinalPage(finalPage, book, bodyFont, titleFont);
    return Buffer.from(await pdf.save());
  }

  private getStoryPages(book: BookDocument): GeneratedPage[] {
    const hasKinds = book.pages.some((page) => page.kind);
    return (hasKinds ? book.pages.filter((page) => page.kind === 'story') : book.pages)
      .slice()
      .sort(
        (a, b) =>
          (a.storyPageNumber ?? a.pageNumber) -
          (b.storyPageNumber ?? b.pageNumber),
      );
  }

  private getCoverPage(book: BookDocument) {
    return book.pages.find((page) => page.kind === 'cover');
  }

  private getWelcomeText(book: BookDocument) {
    return (
      book.pages.find((page) => page.kind === 'welcome')?.text ||
      book.foreword ||
      `Welcome to ${book.title || 'this magical storybook'}. This special adventure was created just for you—turn the page and let the story begin.`
    );
  }

  private getFinalText(book: BookDocument) {
    return (
      book.pages.find((page) => page.kind === 'finalMessage')?.text ||
      book.backCoverText ||
      'Thank you for sharing this magical adventure. May this story always remind you of the wonderful memories waiting to be made.'
    );
  }

  private drawCoverTitle(page: PdfPage, title: string, font: PDFFont) {
    const maxWidth = A4_WIDTH - 70;
    let fontSize = 33;
    let lines = this.wrapText(this.normalizeText(title), font, fontSize, maxWidth);
    while (lines.length > 3 && fontSize > 23) {
      fontSize -= 1;
      lines = this.wrapText(this.normalizeText(title), font, fontSize, maxWidth);
    }
    let y = A4_HEIGHT - 92;
    for (const line of lines) {
      const x = (A4_WIDTH - font.widthOfTextAtSize(line, fontSize)) / 2;
      for (const [offsetX, offsetY] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        page.drawText(line, {
          x: x + offsetX,
          y: y + offsetY,
          size: fontSize,
          font,
          color: this.hexToRgb('#382E31'),
          opacity: 0.82,
        });
      }
      page.drawText(line, { x, y, size: fontSize, font, color: rgb(1, 1, 1) });
      y -= fontSize * 1.13;
    }
  }

  private drawWelcomePage(
    page: PdfPage,
    book: BookDocument,
    bodyFont: PDFFont,
  ) {
    this.drawDecoratedBackground(page, STORY_SPREAD_WIDTH);
    this.drawCenteredTextBlock(page, this.getWelcomeText(book), bodyFont, {
      x: A4_WIDTH + 82, width: 420, y: 492, size: 18, leading: 1.55, maxLines: 10,
    });
    page.drawEllipse({
      x: 195, y: 146, xScale: 150, yScale: 80, color: rgb(1, 1, 1), opacity: 0.94,
    });
    this.drawCenteredTextBlock(page, `This magical children's book belongs to:`, bodyFont, {
      x: 78, width: 235, y: 184, size: 15, leading: 1.3, maxLines: 3,
    });
    // This is intentionally left blank: it is the reader's write-in/signature
    // space, not the book creator credit.
    const lineY = 137;
    for (let x = 92; x < 300; x += 4) {
      page.drawLine({
        start: { x, y: lineY }, end: { x: Math.min(x + 2, 300), y: lineY },
        thickness: 0.8, color: this.hexToRgb('#504B4B'),
      });
    }
  }

  private drawStoryPageBackground(page: PdfPage) {
    page.drawRectangle({
      x: 0, y: 0, width: STORY_SPREAD_WIDTH, height: A4_HEIGHT, color: this.hexToRgb(PAPER),
    });
    page.drawEllipse({
      x: 16, y: A4_HEIGHT - 18, xScale: 54, yScale: 38, color: rgb(1, 1, 1), opacity: 0.88,
    });
    page.drawEllipse({
      x: STORY_SPREAD_WIDTH - 18, y: A4_HEIGHT - 30, xScale: 55, yScale: 36, color: rgb(1, 1, 1), opacity: 0.88,
    });
  }

  private drawStoryText(
    page: PdfPage,
    text: string,
    font: PDFFont,
    imageOnLeft: boolean,
  ) {
    const textX = imageOnLeft ? A4_WIDTH + 100 : 100;
    const maxWidth = A4_WIDTH - 200;
    let fontSize = 19;
    let paragraphs = this.wrapParagraphs(this.normalizeText(text), font, fontSize, maxWidth);
    while (this.paragraphLineCount(paragraphs) > 17 && fontSize > 13) {
      fontSize -= 1;
      paragraphs = this.wrapParagraphs(this.normalizeText(text), font, fontSize, maxWidth);
    }
    const lineHeight = fontSize * 1.65;
    const paragraphGap = lineHeight * 0.72;
    const contentHeight = paragraphs.reduce(
      (sum, lines, index) => sum + lines.length * lineHeight + (index ? paragraphGap : 0),
      0,
    );
    let y = (A4_HEIGHT + contentHeight) / 2 - fontSize;
    for (const lines of paragraphs) {
      for (const line of lines) {
        page.drawText(line, {
          x: textX, y, size: fontSize, font, color: this.hexToRgb(INK),
        });
        y -= lineHeight;
      }
      y -= paragraphGap;
    }
  }

  private drawPageNumber(
    page: PdfPage,
    pageNumber: number,
    font: PDFFont,
    imageOnLeft: boolean,
  ) {
    const centerX = imageOnLeft ? STORY_SPREAD_WIDTH - 70 : 70;
    page.drawEllipse({
      x: centerX, y: 45, xScale: 45, yScale: 39, color: rgb(1, 1, 1), opacity: 0.95,
    });
    const text = String(pageNumber);
    const size = 13;
    page.drawText(text, {
      x: centerX - font.widthOfTextAtSize(text, size) / 2, y: 39, size, font,
      color: this.hexToRgb(INK),
    });
  }

  private drawFinalPage(
    page: PdfPage,
    book: BookDocument,
    bodyFont: PDFFont,
    titleFont: PDFFont,
  ) {
    this.drawDecoratedBackground(page);
    const title = this.normalizeText(book.title || 'A Magical Adventure');
    const contentX = 103;
    const contentWidth = 390;
    let titleSize = 21;
    let titleLines = this.wrapText(title, titleFont, titleSize, contentWidth);
    while (titleLines.length > 2 && titleSize > 15) {
      titleSize -= 1;
      titleLines = this.wrapText(title, titleFont, titleSize, contentWidth);
    }

    // Draw the title and conclusion from explicit top positions.  Centering
    // both blocks independently can make a long title overlap its conclusion.
    const titleLineHeight = titleSize * 1.2;
    let titleY = 635;
    for (const line of titleLines) {
      page.drawText(line, {
        x: contentX + (contentWidth - titleFont.widthOfTextAtSize(line, titleSize)) / 2,
        y: titleY,
        size: titleSize,
        font: titleFont,
        color: this.hexToRgb(INK),
      });
      titleY -= titleLineHeight;
    }

    let bodySize = 14;
    let bodyLines = this.wrapText(
      this.getFinalText(book),
      bodyFont,
      bodySize,
      contentWidth,
    );
    while (bodyLines.length > 10 && bodySize > 10) {
      bodySize -= 1;
      bodyLines = this.wrapText(
        this.getFinalText(book),
        bodyFont,
        bodySize,
        contentWidth,
      );
    }
    const bodyLineHeight = bodySize * 1.55;
    let bodyY = titleY - 42;
    for (const line of bodyLines) {
      page.drawText(line, {
        x: contentX + (contentWidth - bodyFont.widthOfTextAtSize(line, bodySize)) / 2,
        y: bodyY,
        size: bodySize,
        font: bodyFont,
        color: this.hexToRgb(INK),
      });
      bodyY -= bodyLineHeight;
    }
    const footer = 'This book is created with:';
    const footerSize = 10;
    page.drawText(footer, {
      x: (A4_WIDTH - bodyFont.widthOfTextAtSize(footer, footerSize)) / 2,
      y: 80, size: footerSize, font: bodyFont, color: this.hexToRgb('#4A4546'),
    });
    this.drawBrandLogo(page, (A4_WIDTH - 142) / 2, 49, titleFont, 0.92);
  }

  private drawDecoratedBackground(page: PdfPage, width = A4_WIDTH) {
    page.drawRectangle({
      x: 0, y: 0, width, height: A4_HEIGHT, color: this.hexToRgb(PAPER),
    });
    page.drawEllipse({
      x: 72, y: A4_HEIGHT - 32, xScale: 142, yScale: 105, color: this.hexToRgb('#DCE5DF'),
    });
    page.drawEllipse({
      x: width - 172, y: A4_HEIGHT - 20, xScale: 138, yScale: 86, color: this.hexToRgb('#F8C0B1'),
    });
    page.drawEllipse({
      x: width - 71, y: 15, xScale: 128, yScale: 78, color: this.hexToRgb('#FFC38F'),
    });
    page.drawEllipse({
      x: 84, y: 10, xScale: 122, yScale: 61, color: this.hexToRgb('#F6E6E7'),
    });
    page.drawCircle({ x: 250, y: A4_HEIGHT - 70, size: 11, color: this.hexToRgb('#FFC38F') });
    page.drawCircle({ x: 55, y: 78, size: 10, color: this.hexToRgb('#DCE5DF') });
    this.drawStar(page, width - 47, A4_HEIGHT - 98, 1.35, '#DCE5DF');
    this.drawStar(page, width - 65, 550, 1.12, '#FFC38F');
  }

  private drawCenteredTextBlock(
    page: PdfPage,
    text: string,
    font: PDFFont,
    options: { x: number; width: number; y: number; size: number; leading: number; maxLines: number },
  ) {
    let size = options.size;
    let lines = this.wrapText(this.normalizeText(text), font, size, options.width);
    while (lines.length > options.maxLines && size > 10) {
      size -= 1;
      lines = this.wrapText(this.normalizeText(text), font, size, options.width);
    }
    const lineHeight = size * options.leading;
    let y = options.y + (lines.length * lineHeight) / 2 - size;
    for (const line of lines) {
      page.drawText(line, {
        x: options.x + (options.width - font.widthOfTextAtSize(line, size)) / 2,
        y, size, font, color: this.hexToRgb(INK),
      });
      y -= lineHeight;
    }
  }

  private drawBrandLogo(
    page: PdfPage,
    x: number,
    y: number,
    font: PDFFont,
    scale = 1,
    useWhite = false,
  ) {
    const rocketX = x + 10 * scale;
    const rocketY = y - 4 * scale;
    page.drawEllipse({ x: rocketX, y: rocketY + 9 * scale, xScale: 8 * scale, yScale: 18 * scale, color: this.hexToRgb('#E887A1') });
    page.drawCircle({ x: rocketX, y: rocketY + 14 * scale, size: 3.4 * scale, color: this.hexToRgb('#77C6DD'), borderColor: rgb(1, 1, 1), borderWidth: scale });
    page.drawSvgPath('M 0 0 L 9 5 L 3 12 Z', { x: rocketX - 10 * scale, y: rocketY + 2 * scale, scale, color: this.hexToRgb('#AB88D5') });
    page.drawSvgPath('M 0 0 L -9 5 L -3 12 Z', { x: rocketX + 10 * scale, y: rocketY + 2 * scale, scale, color: this.hexToRgb('#71B893') });
    page.drawSvgPath('M 0 0 L 4 0 L 2 8 Z', { x: rocketX - 2 * scale, y: rocketY - 5 * scale, scale, color: this.hexToRgb('#F2B84B') });
    const letters = [['B', '#E889A4'], ['o', '#E6AC4D'], ['o', '#75BFA1'], ['k', '#6FAFD5'], ['e', '#B08BCE'], ['r', '#79B48D'], ['e', '#E1A354'], ['l', '#83B7DA'], ['l', '#AF89C2'], ['o', '#E889A4']] as const;
    let cursor = x + 25 * scale;
    const size = 16 * scale;
    for (const [letter, color] of letters) {
      page.drawText(letter, {
        x: cursor, y: y - 7 * scale, size, font,
        color: useWhite ? rgb(1, 1, 1) : this.hexToRgb(color),
      });
      cursor += font.widthOfTextAtSize(letter, size) + 0.5 * scale;
    }
  }

  private drawStar(page: PdfPage, x: number, y: number, scale: number, color: string) {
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
    const scale = Math.max(width / image.width, height / image.height);
    const imageWidth = image.width * scale;
    const imageHeight = image.height * scale;
    page.pushOperators(pushGraphicsState(), rectangle(x, y, width, height), clip(), endPath());
    page.drawImage(image, {
      x: x + (width - imageWidth) / 2, y: y + (height - imageHeight) / 2,
      width: imageWidth, height: imageHeight,
    });
    page.pushOperators(popGraphicsState());
  }

  private wrapParagraphs(text: string, font: PDFFont, size: number, maxWidth: number) {
    return text
      .split(/\r?\n\s*\r?\n/)
      .filter(Boolean)
      .map((paragraph) => this.wrapText(paragraph, font, size, maxWidth));
  }

  private paragraphLineCount(paragraphs: string[][]) {
    return paragraphs.reduce((sum, lines) => sum + lines.length, 0);
  }

  private wrapText(text: string, font: PDFFont, size: number, maxWidth: number) {
    const lines: string[] = [];
    for (const paragraph of text.split(/\r?\n/)) {
      const words = paragraph.split(/\s+/).filter(Boolean);
      if (!words.length) continue;
      let line = '';
      for (const word of words) {
        const candidate = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(candidate, size) <= maxWidth) line = candidate;
        else {
          if (line) lines.push(line);
          line = word;
        }
      }
      if (line) lines.push(line);
    }
    return lines;
  }

  private async embedRemoteImage(pdf: PDFDocument, url?: string): Promise<PDFImage | null> {
    if (!url) return null;
    try {
      const parsed = new URL(url);
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error('Illustration URL must use HTTP or HTTPS');
      }
      const response = await axios.get<ArrayBuffer>(url, {
        responseType: 'arraybuffer', timeout: 45_000, maxContentLength: 25 * 1024 * 1024,
      });
      const bytes = Buffer.from(response.data);
      const isPng = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
      if (isPng) return pdf.embedPng(bytes);
      if (isJpeg) return pdf.embedJpg(bytes);
      throw new Error('Only PNG and JPEG illustrations can be exported to PDF');
    } catch (error) {
      this.logger.error(
        `Unable to include illustration in PDF: ${url}`,
        error instanceof Error ? error.stack : undefined,
      );
      throw new BadRequestException('One or more book illustrations could not be prepared for download.');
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
