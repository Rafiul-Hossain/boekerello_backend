import { BadRequestException, Injectable } from '@nestjs/common';
import {
  PDFDocument,
  PDFFont,
  PDFPage,
  StandardFonts,
  degrees,
  rgb,
} from 'pdf-lib';

const MM = 72 / 25.4;
const mm = (value: number) => value * MM;

/** Print API product book_hc_a4_lig (hardcover, A4 landscape). */
export const PRINT_SPEC = {
  CONTENT_WIDTH_MM: 303, // incl. 3 mm bleed
  CONTENT_HEIGHT_MM: 216,
  MIN_PAGES: 24,
  MAX_PAGES: 400,
  COVER_BASE_WIDTH_MM: 646, // incl. bleed and the 6 mm base spine
  COVER_HEIGHT_MM: 253,
  COVER_BLEED_MM: 19,
  BASE_SPINE_MM: 6,
  PAPER_THICKNESS_MM: 0.1432,
} as const;

// The designed spreads are left/right pairs, so the first interior page has to
// be a blank right-hand page to keep every pair facing each other.
const LEADING_BLANK_PAGE = true;

const PAPER = rgb(255 / 255, 254 / 255, 252 / 255);
const COVER_BG = rgb(0.99, 0.965, 0.92);
const SPINE_BG = rgb(0.95, 0.9, 0.83);
const INK = rgb(36 / 255, 33 / 255, 36 / 255);

type Box = { left: number; bottom: number; right: number; top: number };

@Injectable()
export class PrintPdfService {
  /** Extra spine thickness (mm) on top of the 6 mm base for a hardcover. */
  getSpineExtraMm(pageCount: number) {
    return Math.max(
      0,
      Math.floor(
        ((pageCount - PRINT_SPEC.MIN_PAGES) / 2) * PRINT_SPEC.PAPER_THICKNESS_MM,
      ),
    );
  }

  /** Builds both print files from the book's normal (customer) PDF. */
  async buildFiles(
    source: Buffer,
    meta: { title?: string; backCoverText?: string },
  ) {
    const content = await this.buildContent(source);
    const cover = await this.buildCover(source, {
      pageCount: content.pageCount,
      title: meta.title,
      backCoverText: meta.backCoverText,
    });
    return { content, cover };
  }

  /**
   * Interior file: every page of the customer PDF except the cover, spreads
   * split into single pages, each placed on a 303 x 216 mm landscape page.
   */
  async buildContent(source: Buffer) {
    const src = await PDFDocument.load(source);
    const srcPages = src.getPages();
    if (srcPages.length < 2) {
      throw new BadRequestException('The book PDF has no interior pages');
    }

    const pages: PDFPage[] = [];
    const boxes: Box[] = [];
    for (const page of srcPages.slice(1)) {
      const w = page.getWidth();
      const h = page.getHeight();
      if (w > h) {
        // wide spread -> left half + right half
        pages.push(page, page);
        boxes.push(
          { left: 0, bottom: 0, right: w / 2, top: h },
          { left: w / 2, bottom: 0, right: w, top: h },
        );
      } else {
        pages.push(page);
        boxes.push({ left: 0, bottom: 0, right: w, top: h });
      }
    }

    const out = await PDFDocument.create();
    // One embedPages call, so images shared by both halves are stored once.
    const embedded = await out.embedPages(pages, boxes);
    const pageW = mm(PRINT_SPEC.CONTENT_WIDTH_MM);
    const pageH = mm(PRINT_SPEC.CONTENT_HEIGHT_MM);

    const addBlank = () => {
      const blank = out.addPage([pageW, pageH]);
      blank.drawRectangle({ x: 0, y: 0, width: pageW, height: pageH, color: PAPER });
    };

    if (LEADING_BLANK_PAGE) addBlank();
    for (const item of embedded) {
      const page = out.addPage([pageW, pageH]);
      page.drawRectangle({ x: 0, y: 0, width: pageW, height: pageH, color: PAPER });
      const scale = pageH / item.height;
      const width = item.width * scale;
      page.drawPage(item, { x: (pageW - width) / 2, y: 0, width, height: pageH });
    }
    // Print API wants an even page count of at least 24.
    while (
      out.getPageCount() < PRINT_SPEC.MIN_PAGES ||
      out.getPageCount() % 2 !== 0
    ) {
      addBlank();
    }
    if (out.getPageCount() > PRINT_SPEC.MAX_PAGES) {
      throw new BadRequestException('The book has too many pages to print');
    }

    return {
      buffer: Buffer.from(await out.save()),
      pageCount: out.getPageCount(),
    };
  }

  /** Cover file: back + spine + front on one wide page. */
  async buildCover(
    source: Buffer,
    options: { pageCount: number; title?: string; backCoverText?: string },
  ) {
    const extraMm = this.getSpineExtraMm(options.pageCount);
    const spineMm = PRINT_SPEC.BASE_SPINE_MM + extraMm;
    const W = mm(PRINT_SPEC.COVER_BASE_WIDTH_MM + extraMm);
    const H = mm(PRINT_SPEC.COVER_HEIGHT_MM);
    const S = mm(spineMm);
    const panelW = (W - S) / 2; // width of the back panel and of the front panel

    const src = await PDFDocument.load(source);
    const out = await PDFDocument.create();
    const [front] = await out.embedPages([src.getPages()[0]]);
    const font = await out.embedFont(StandardFonts.Helvetica);
    const boldFont = await out.embedFont(StandardFonts.HelveticaBold);

    const page = out.addPage([W, H]);
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: COVER_BG });
    page.drawRectangle({ x: panelW, y: 0, width: S, height: H, color: SPINE_BG });

    // Front cover: the customer's cover page, kept inside the safe area.
    const edge = mm(PRINT_SPEC.COVER_BLEED_MM + 10); // outer edge: bleed + safe margin
    const hinge = mm(10); // next to the spine
    const frontX = panelW + S + hinge;
    const availW = panelW - hinge - edge;
    const availH = H - 2 * edge;
    const scale = Math.min(availH / front.height, availW / front.width);
    const fw = front.width * scale;
    const fh = front.height * scale;
    page.drawPage(front, {
      x: frontX + (availW - fw) / 2,
      y: (H - fh) / 2,
      width: fw,
      height: fh,
    });

    // Back cover: back-cover text + brand.
    const backBoxW = Math.min(mm(110), panelW - 2 * edge);
    const backX = (panelW - backBoxW) / 2;
    const text = this.toWinAnsi(options.backCoverText || '');
    if (text) {
      const size = 13;
      const lines = this.wrapText(text, font, size, backBoxW);
      let y = H / 2 + (lines.length * size * 1.5) / 2;
      for (const line of lines) {
        page.drawText(line, { x: backX, y, size, font, color: INK });
        y -= size * 1.5;
      }
    }
    const brand = 'Boekerello';
    page.drawText(brand, {
      x: (panelW - boldFont.widthOfTextAtSize(brand, 14)) / 2,
      y: edge,
      size: 14,
      font: boldFont,
      color: INK,
    });

    // Spine title only when the spine is wide enough to read.
    const title = this.toWinAnsi(options.title || '');
    if (title && spineMm >= 8) {
      const size = 11;
      const width = boldFont.widthOfTextAtSize(title, size);
      page.drawText(title, {
        x: panelW + S / 2 + size * 0.35,
        y: H / 2 + width / 2,
        size,
        font: boldFont,
        color: INK,
        rotate: degrees(-90),
      });
    }

    return Buffer.from(await out.save());
  }

  /** Helvetica only supports WinAnsi characters; drop anything else. */
  private toWinAnsi(text: string) {
    return text
      .replace(/\r/g, '')
      .replace(/\t/g, ' ')
      .replace(/[^\n\x20-\x7E\xA0-\xFF\u2018\u2019\u201C\u201D\u2013\u2014\u2026\u20AC]/g, '');
  }

  private wrapText(text: string, font: PDFFont, size: number, maxWidth: number) {
    const lines: string[] = [];
    for (const paragraph of text.split('\n')) {
      let current = '';
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const test = current ? `${current} ${word}` : word;
        if (font.widthOfTextAtSize(test, size) <= maxWidth) {
          current = test;
        } else {
          if (current) lines.push(current);
          current = word;
        }
      }
      lines.push(current);
    }
    return lines;
  }
}
