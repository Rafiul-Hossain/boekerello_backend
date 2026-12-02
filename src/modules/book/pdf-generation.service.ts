import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import * as fs from 'fs';
import { join } from 'path';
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
import { GeneratedPage } from './schemas/book.schema';
import { FontType } from '../../common/enums/book.enum';

// Exact dimensions measured from the supplied reference PDF. The cover and
// final page are portrait; its welcome and story pages are wide two-page
// spreads, with an A4-sized half on each side.
const A4_WIDTH = 612.283;
const A4_HEIGHT = 858.898;
const STORY_SPREAD_WIDTH = A4_WIDTH * 2;
const PAPER = '#FFFEFC';
const TEXT_PANEL_PAPER = '#FFFCF8';
const INK = '#242124';
const BOEKERELLO = 'Boekerello';
const FOUR_PARAGRAPH_STORY_PAGES = new Set([3, 6, 9, 12]);

type PdfPage = ReturnType<PDFDocument['addPage']>;

export type PdfBookInput = {
  pages: GeneratedPage[];
  coverImageUrl?: string;
  title?: string;
  creatorName?: string;
  language?: string;
  logoImageUrl?: string;
  foreword?: string;
  backCoverText?: string;
  font?: FontType;
};

@Injectable()
export class PdfGenerationService {
  private readonly logger = new Logger(PdfGenerationService.name);

  async create(book: PdfBookInput): Promise<Buffer> {
    const storyPages = this.getStoryPages(book);
    if (storyPages.length !== 13) {
      throw new BadRequestException(
        `This book needs exactly 13 story pages for the 16-page layout; received ${storyPages.length}.`,
      );
    }

    const pdf = await PDFDocument.create();
    pdf.setTitle(book.title || 'Personalized Storybook');
    pdf.setAuthor(book.creatorName || BOEKERELLO);
    pdf.setCreator(BOEKERELLO);
    pdf.setSubject('Personalized children’s storybook');

    const { bodyFont, titleFont, coverFont } = await this.embedBookFonts(
      pdf,
      book.font,
    );
    const logoImage = await this.resolveBrandLogo(pdf, book.logoImageUrl);

    // Page 1: full cover, title at the top and brand mark at the bottom.
    const cover = pdf.addPage([A4_WIDTH, A4_HEIGHT]);
    const coverImage = await this.embedRemoteImage(
      pdf,
      book.coverImageUrl ||
        this.getCoverPage(book)?.imageUrl ||
        storyPages[0]?.imageUrl,
    );
    if (coverImage)
      this.drawImageCover(cover, coverImage, 0, 0, A4_WIDTH, A4_HEIGHT);
    else this.drawPlayfulBackground(cover);
    this.drawCoverTitle(
      cover,
      book.title || 'Your Magical Storybook',
      coverFont,
    );
    this.drawBrandLogo(
      cover,
      logoImage,
      (A4_WIDTH - 172) / 2,
      46,
      172,
      58,
      titleFont,
      1.12,
    );

    // Page 2: a text-only double-page welcome/dedication spread.
    const welcome = pdf.addPage([STORY_SPREAD_WIDTH, A4_HEIGHT]);
    this.drawWelcomePage(welcome, book, bodyFont);

    // Pages 3–15: 13 alternating 50/50 story spreads.
    for (let index = 0; index < storyPages.length; index += 1) {
      const storyPage = storyPages[index];
      const page = pdf.addPage([STORY_SPREAD_WIDTH, A4_HEIGHT]);
      const imageOnLeft = index % 2 === 1;
      this.drawStoryPageBackground(page, imageOnLeft);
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
      this.drawStoryText(
        page,
        storyPage.text || '',
        bodyFont,
        imageOnLeft,
        index + 1,
      );
      this.drawPageNumber(page, index + 1, bodyFont, imageOnLeft);
    }

    // Page 16: text-only ending/back-cover page.
    const finalPage = pdf.addPage([A4_WIDTH, A4_HEIGHT]);
    this.drawFinalPage(finalPage, book, bodyFont, titleFont, logoImage);
    return Buffer.from(await pdf.save());
  }

  /**
   * Print shop only (does not touch the customer PDF): two extra pages in the
   * same style as the story text pages.
   * Page 1 = title page (used as the right-hand first page of the interior),
   * page 2 = decoration only, no text (used as the left-hand last page).
   */
  async createPrintExtraPages(book: PdfBookInput): Promise<Buffer> {
    const pdf = await PDFDocument.create();
    const { titleFont } = await this.embedBookFonts(pdf, book.font);

    const titlePage = pdf.addPage([A4_WIDTH, A4_HEIGHT]);
    this.drawPrintTextPageBackground(titlePage, true);
    this.drawCenteredTextBlock(
      titlePage,
      book.title || 'Your Magical Storybook',
      titleFont,
      {
        x: 103,
        width: 390,
        y: A4_HEIGHT / 2,
        size: 28,
        leading: 1.25,
        maxLines: 4,
      },
    );

    const endPage = pdf.addPage([A4_WIDTH, A4_HEIGHT]);
    this.drawPrintTextPageBackground(endPage, false);
    return Buffer.from(await pdf.save());
  }

  private drawPrintTextPageBackground(page: PdfPage, mirror: boolean) {
    page.drawRectangle({
      x: 0,
      y: 0,
      width: A4_WIDTH,
      height: A4_HEIGHT,
      color: this.hexToRgb(TEXT_PANEL_PAPER),
    });
    this.drawTextPageDecorations(page, 0, mirror);
  }

  private async embedBookFonts(pdf: PDFDocument, font: FontType) {
    const presets: Record<
      FontType,
      { body: StandardFonts; title: StandardFonts; cover: StandardFonts }
    > = {
      [FontType.STORYBOOK_CLASSIC]: {
        body: StandardFonts.TimesRoman,
        title: StandardFonts.TimesRomanBold,
        cover: StandardFonts.TimesRomanBold,
      },
      [FontType.SMOOTH_SANDS]: {
        body: StandardFonts.TimesRomanItalic,
        title: StandardFonts.TimesRomanBoldItalic,
        cover: StandardFonts.TimesRomanBoldItalic,
      },
      [FontType.BUBBLY_TALES]: {
        body: StandardFonts.CourierBold,
        title: StandardFonts.CourierBold,
        cover: StandardFonts.CourierBold,
      },
      [FontType.CANDY_DREAMS]: {
        body: StandardFonts.TimesRomanItalic,
        title: StandardFonts.TimesRomanBoldItalic,
        cover: StandardFonts.TimesRomanBoldItalic,
      },
      [FontType.NEON_NEXUS]: {
        body: StandardFonts.Courier,
        title: StandardFonts.CourierBold,
        cover: StandardFonts.CourierBold,
      },
      [FontType.COSY_CURVES]: {
        body: StandardFonts.TimesRoman,
        title: StandardFonts.TimesRomanItalic,
        cover: StandardFonts.TimesRomanBoldItalic,
      },
      [FontType.SCHOOL_SCRIPT]: {
        body: StandardFonts.TimesRomanItalic,
        title: StandardFonts.TimesRomanItalic,
        cover: StandardFonts.TimesRomanItalic,
      },
      [FontType.ADVENTURE_BOOK]: {
        body: StandardFonts.Courier,
        title: StandardFonts.CourierBold,
        cover: StandardFonts.CourierBold,
      },
    };
    const selected = presets[font] || presets[FontType.STORYBOOK_CLASSIC];
    const [bodyFont, titleFont, coverFont] = await Promise.all([
      pdf.embedFont(selected.body),
      pdf.embedFont(selected.title),
      pdf.embedFont(selected.cover),
    ]);
    return { bodyFont, titleFont, coverFont };
  }

  private getStoryPages(book: PdfBookInput): GeneratedPage[] {
    const hasKinds = book.pages.some((page) => page.kind);
    return (
      hasKinds ? book.pages.filter((page) => page.kind === 'story') : book.pages
    )
      .slice()
      .sort(
        (a, b) =>
          (a.storyPageNumber ?? a.pageNumber) -
          (b.storyPageNumber ?? b.pageNumber),
      );
  }

  private getCoverPage(book: PdfBookInput) {
    return book.pages.find((page) => page.kind === 'cover');
  }

  private getWelcomeText(book: PdfBookInput): string {
    const isSampleDummy = (t?: string) => {
      if (!t || !t.trim()) return true;
      const lower = t.toLowerCase();
      return (
        lower.includes('sample book') ||
        lower.includes('voorbeeldboek') ||
        lower.includes('livre témoin') ||
        lower.includes('glimpse of what is possible') ||
        lower.includes('welcome to this magical storybook')
      );
    };

    // 1. If welcome page has actual non-dummy text, use it
    const welcomePageText = book.pages.find((page) => page.kind === 'welcome')?.text?.trim();
    if (welcomePageText && !isSampleDummy(welcomePageText)) {
      return welcomePageText;
    }

    // 2. Otherwise use the book's actual response/foreword if non-dummy
    const foreword = book.foreword?.trim();
    if (foreword && !isSampleDummy(foreword)) {
      return foreword;
    }

    return '';
  }

  private getFinalText(book: PdfBookInput) {
    return (
      book.pages.find((page) => page.kind === 'finalMessage')?.text ||
      book.backCoverText ||
      'Thank you for sharing this magical adventure. May this story always remind you of the wonderful memories waiting to be made.'
    );
  }

  private drawCoverTitle(page: PdfPage, title: string, font: PDFFont) {
    const maxWidth = A4_WIDTH - 70;
    let fontSize = 33;
    let lines = this.wrapText(
      this.normalizeText(title),
      font,
      fontSize,
      maxWidth,
    );
    while (lines.length > 3 && fontSize > 23) {
      fontSize -= 1;
      lines = this.wrapText(
        this.normalizeText(title),
        font,
        fontSize,
        maxWidth,
      );
    }
    let y = A4_HEIGHT - 92;
    for (const line of lines) {
      const x = (A4_WIDTH - font.widthOfTextAtSize(line, fontSize)) / 2;
      for (const [offsetX, offsetY] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ]) {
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
    book: PdfBookInput,
    bodyFont: PDFFont,
  ) {
    // The welcome spread uses the same very light warm paper across both sides.
    page.drawRectangle({
      x: 0,
      y: 0,
      width: STORY_SPREAD_WIDTH,
      height: A4_HEIGHT,
      color: this.hexToRgb(TEXT_PANEL_PAPER),
    });
    this.drawTextPageDecorations(page, 0, false, STORY_SPREAD_WIDTH);

    const welcomeText = this.getWelcomeText(book);
    if (welcomeText) {
      this.drawCenteredTextBlock(page, welcomeText, bodyFont, {
        x: A4_WIDTH + 82,
        width: 420,
        y: 430,
        size: 17,
        leading: 1.55,
        maxLines: 22,
      });
    }

    this.drawCenteredTextBlock(
      page,
      this.getMadeByLabel(book.language),
      bodyFont,
      {
        x: 215,
        width: 285,
        y: 274,
        size: 15,
        leading: 1.3,
        maxLines: 3,
      },
    );

    const authorName = book.creatorName?.trim();
    if (authorName) {
      const authorFontSize = 16;
      const textWidth = bodyFont.widthOfTextAtSize(authorName, authorFontSize);
      const centerX = (253 + 462) / 2;
      page.drawText(authorName, {
        x: centerX - textWidth / 2,
        y: 228,
        size: authorFontSize,
        font: bodyFont,
        color: this.hexToRgb('#242124'),
      });
    }

    const lineY = 218;
    for (let x = 253; x < 462; x += 4) {
      page.drawLine({
        start: { x, y: lineY },
        end: { x: Math.min(x + 2, 462), y: lineY },
        thickness: 0.8,
        color: this.hexToRgb('#8A8585'),
      });
    }
  }

  private drawStoryPageBackground(page: PdfPage, imageOnLeft: boolean) {
    page.drawRectangle({
      x: 0,
      y: 0,
      width: STORY_SPREAD_WIDTH,
      height: A4_HEIGHT,
      color: this.hexToRgb(PAPER),
    });
    page.drawRectangle({
      x: imageOnLeft ? A4_WIDTH : 0,
      y: 0,
      width: A4_WIDTH,
      height: A4_HEIGHT,
      color: this.hexToRgb(TEXT_PANEL_PAPER),
    });
    this.drawTextPageDecorations(page, imageOnLeft ? A4_WIDTH : 0, imageOnLeft);
  }

  private getMadeByLabel(language?: string) {
    const normalizedLanguage = language?.trim().toLowerCase();
    if (normalizedLanguage === 'nl' || normalizedLanguage === 'dutch') {
      return 'Dit magische kinderboek is gemaakt door:';
    }
    if (normalizedLanguage === 'fr' || normalizedLanguage === 'french') {
      return 'Ce merveilleux livre pour enfants a été créé par :';
    }
    return "This magical children's book was made by:";
  }

  private drawStoryText(
    page: PdfPage,
    text: string,
    font: PDFFont,
    imageOnLeft: boolean,
    storyPageNumber: number,
  ) {
    const textX = imageOnLeft ? A4_WIDTH + 100 : 100;
    const maxWidth = A4_WIDTH - 200;
    let fontSize = 19;
    let paragraphs = this.wrapParagraphs(
      this.getPdfParagraphs(text, storyPageNumber),
      font,
      fontSize,
      maxWidth,
    );
    while (this.paragraphLineCount(paragraphs) > 17 && fontSize > 13) {
      fontSize -= 1;
      paragraphs = this.wrapParagraphs(
        this.getPdfParagraphs(text, storyPageNumber),
        font,
        fontSize,
        maxWidth,
      );
    }
    const lineHeight = fontSize * 1.65;
    const paragraphGap = lineHeight * 0.72;
    const contentHeight = paragraphs.reduce(
      (sum, lines, index) =>
        sum + lines.length * lineHeight + (index ? paragraphGap : 0),
      0,
    );
    let y = (A4_HEIGHT + contentHeight) / 2 - fontSize;
    for (const lines of paragraphs) {
      for (const line of lines) {
        page.drawText(line, {
          x: textX,
          y,
          size: fontSize,
          font,
          color: this.hexToRgb(INK),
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
    this.drawStar(page, centerX - 18, 65, 1.8, '#F4B74F');
    const text = String(pageNumber);
    const size = 11;
    page.drawText(text, {
      x: centerX - font.widthOfTextAtSize(text, size) / 2,
      y: 42,
      size,
      font,
      color: this.hexToRgb(INK),
    });
  }

  private drawFinalPage(
    page: PdfPage,
    book: PdfBookInput,
    bodyFont: PDFFont,
    titleFont: PDFFont,
    logoImage: PDFImage | null,
  ) {
    this.drawPlayfulBackground(page);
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
        x:
          contentX +
          (contentWidth - titleFont.widthOfTextAtSize(line, titleSize)) / 2,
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
        x:
          contentX +
          (contentWidth - bodyFont.widthOfTextAtSize(line, bodySize)) / 2,
        y: bodyY,
        size: bodySize,
        font: bodyFont,
        color: this.hexToRgb(INK),
      });
      bodyY -= bodyLineHeight;
    }
    this.drawBrandLogo(
      page,
      logoImage,
      (A4_WIDTH - 142) / 2,
      39,
      142,
      48,
      titleFont,
      0.92,
    );
  }

  private drawPlayfulBackground(page: PdfPage, width = A4_WIDTH) {
    page.drawRectangle({
      x: 0,
      y: 0,
      width,
      height: A4_HEIGHT,
      color: this.hexToRgb(PAPER),
    });
    this.drawTextPageDecorations(page, 0, false, width);
  }

  /** Decorative treatment supplied in the PDF feedback, mirrored for right-hand text pages. */
  private drawTextPageDecorations(
    page: PdfPage,
    panelX: number,
    mirror: boolean,
    panelWidth = A4_WIDTH,
  ) {
    const positionX = (x: number, graphicWidth = 0) => {
      const scaledX = (x / A4_WIDTH) * panelWidth;
      return panelX + (mirror ? panelWidth - scaledX - graphicWidth : scaledX);
    };
    const dot = (x: number, y: number, size: number, color: string) => {
      page.drawCircle({
        x: positionX(x),
        y,
        size,
        color: this.hexToRgb(color),
      });
    };
    const triangle = (x: number, y: number, scale: number, color: string) => {
      page.drawSvgPath('M 0 0 L 18 0 L 9 17 Z', {
        x: positionX(x, 18 * scale),
        y,
        scale,
        color: this.hexToRgb(color),
        opacity: 0.9,
      });
    };
    const diamond = (x: number, y: number, color: string) => {
      const left = positionX(x, 26);
      page.drawLine({
        start: { x: left + 13, y: y + 26 },
        end: { x: left + 26, y: y + 13 },
        thickness: 1.3,
        color: this.hexToRgb(color),
      });
      page.drawLine({
        start: { x: left + 26, y: y + 13 },
        end: { x: left + 13, y },
        thickness: 1.3,
        color: this.hexToRgb(color),
      });
      page.drawLine({
        start: { x: left + 13, y },
        end: { x: left, y: y + 13 },
        thickness: 1.3,
        color: this.hexToRgb(color),
      });
      page.drawLine({
        start: { x: left, y: y + 13 },
        end: { x: left + 13, y: y + 26 },
        thickness: 1.3,
        color: this.hexToRgb(color),
      });
    };

    this.drawStar(page, positionX(92, 28), A4_HEIGHT - 66, 1.45, '#F4B74F');
    dot(45, A4_HEIGHT - 102, 5, '#F6A291');
    dot(155, A4_HEIGHT - 140, 5, '#BCCABB');
    triangle(78, A4_HEIGHT - 172, 1.25, '#6D9FC2');
    diamond(40, A4_HEIGHT - 278, '#F6A291');
    dot(42, 198, 5, '#BFCDBD');
    triangle(60, 105, 1.45, '#F59D88');
    this.drawStar(page, positionX(95, 28), 66, 1.25, '#6D9FC2');
    dot(106, 42, 5, '#F5B44C');

    triangle(515, A4_HEIGHT - 98, 1.4, '#F59D88');
    dot(468, A4_HEIGHT - 146, 4.5, '#F5B44C');
    this.drawStar(page, positionX(545, 28), A4_HEIGHT - 174, 1.25, '#6D9FC2');
    dot(505, A4_HEIGHT - 250, 5, '#BFCDBD');
    diamond(540, A4_HEIGHT - 328, '#BFCDBD');
    dot(558, 230, 5, '#F6A291');
    triangle(518, 130, 1.3, '#6D9FC2');
    dot(556, 67, 5, '#F6A291');
    dot(488, 28, 5, '#F5B44C');

    page.drawEllipse({
      x: mirror ? panelX - 45 : panelX + panelWidth + 45,
      y: -62,
      xScale: 150,
      yScale: 150,
      borderColor: this.hexToRgb('#88B6CF'),
      borderWidth: 1,
      borderDashArray: [5, 4],
      opacity: 0.8,
    });
  }

  /**
   * The supplied story service often returns four paragraphs per page. The PDF
   * layout intentionally presents nine pages as three paragraphs and pages
   * 3, 6, 9 and 12 as four, without dropping or rewriting any story text.
   */
  private getPdfParagraphs(text: string, storyPageNumber: number) {
    const paragraphs = this.normalizeText(text)
      .split(/\r?\n\s*\r?\n/)
      .map((paragraph) => paragraph.trim())
      .filter(Boolean);
    const targetCount = FOUR_PARAGRAPH_STORY_PAGES.has(storyPageNumber) ? 4 : 3;
    if (paragraphs.length === targetCount || !paragraphs.length) {
      return paragraphs.join('\n\n');
    }

    // When an upstream response contains fewer blocks, sentences are the
    // smallest safe unit that can be rebalanced without altering the wording.
    let units =
      paragraphs.length >= targetCount
        ? paragraphs
        : paragraphs.flatMap(
            (paragraph) =>
              paragraph
                .match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g)
                ?.map((sentence) => sentence.trim()) || [paragraph],
          );
    if (units.length < targetCount) {
      units = paragraphs.join(' ').split(/\s+/).filter(Boolean);
    }
    if (units.length < targetCount) return paragraphs.join('\n\n');

    const balanced: string[] = [];
    let cursor = 0;
    for (let group = 0; group < targetCount; group += 1) {
      const remainingGroups = targetCount - group;
      const remainingUnits = units.length - cursor;
      const groupSize = Math.ceil(remainingUnits / remainingGroups);
      balanced.push(units.slice(cursor, cursor + groupSize).join(' '));
      cursor += groupSize;
    }
    return balanced.join('\n\n');
  }

  private drawCenteredTextBlock(
    page: PdfPage,
    text: string,
    font: PDFFont,
    options: {
      x: number;
      width: number;
      y: number;
      size: number;
      leading: number;
      maxLines: number;
    },
  ) {
    let size = options.size;
    let lines = this.wrapText(
      this.normalizeText(text),
      font,
      size,
      options.width,
    );
    while (lines.length > options.maxLines && size > 10) {
      size -= 1;
      lines = this.wrapText(
        this.normalizeText(text),
        font,
        size,
        options.width,
      );
    }
    const lineHeight = size * options.leading;
    let y = options.y + (lines.length * lineHeight) / 2 - size;
    for (const line of lines) {
      page.drawText(line, {
        x: options.x + (options.width - font.widthOfTextAtSize(line, size)) / 2,
        y,
        size,
        font,
        color: this.hexToRgb(INK),
      });
      y -= lineHeight;
    }
  }

  private drawBrandLogo(
    page: PdfPage,
    logoImage: PDFImage | null,
    x: number,
    y: number,
    maxWidth: number,
    maxHeight: number,
    font: PDFFont,
    fallbackScale: number,
  ) {
    if (!logoImage) {
      this.drawBoekerelloLogo(page, x, y, font, fallbackScale);
      return;
    }

    const scale = Math.min(maxWidth / logoImage.width, maxHeight / logoImage.height);
    const width = logoImage.width * scale;
    const height = logoImage.height * scale;
    page.drawImage(logoImage, {
      x: x + (maxWidth - width) / 2,
      y: y + (maxHeight - height) / 2,
      width,
      height,
    });
  }

  private drawBoekerelloLogo(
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
      borderColor: rgb(1, 1, 1),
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

  private wrapParagraphs(
    text: string,
    font: PDFFont,
    size: number,
    maxWidth: number,
  ) {
    return text
      .split(/\r?\n\s*\r?\n/)
      .filter(Boolean)
      .map((paragraph) => this.wrapText(paragraph, font, size, maxWidth));
  }

  private paragraphLineCount(paragraphs: string[][]) {
    return paragraphs.reduce((sum, lines) => sum + lines.length, 0);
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
      if (!words.length) continue;
      let line = '';
      for (const word of words) {
        const candidate = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(candidate, size) <= maxWidth)
          line = candidate;
        else {
          if (line) lines.push(line);
          line = word;
        }
      }
      if (line) lines.push(line);
    }
    return lines;
  }

  private async resolveBrandLogo(
    pdf: PDFDocument,
    remoteUrl?: string,
  ): Promise<PDFImage | null> {
    const localCandidates = [
      join(__dirname, '../../assets/brand/bookerello-logo.png'),
      join(__dirname, '../../assets/email/bookerello-logo.png'),
      join(process.cwd(), 'src/assets/brand/bookerello-logo.png'),
      join(process.cwd(), 'src/assets/email/bookerello-logo.png'),
      join(process.cwd(), 'dist/src/assets/brand/bookerello-logo.png'),
      join(process.cwd(), 'dist/src/assets/email/bookerello-logo.png'),
      join(process.cwd(), '../rikminoodt-website/public/images/logo.png'),
    ];

    for (const filePath of localCandidates) {
      try {
        if (fs.existsSync(filePath)) {
          const bytes = fs.readFileSync(filePath);
          return await pdf.embedPng(bytes);
        }
      } catch {
        // try next candidate
      }
    }

    if (remoteUrl) {
      try {
        return await this.embedRemoteImage(pdf, remoteUrl);
      } catch (err) {
        this.logger.warn(`Could not load remote logo from ${remoteUrl}: ${err}`);
      }
    }

    return null;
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
