import { BadRequestException, Injectable } from '@nestjs/common';
import {
  PDFDocument,
  PDFEmbeddedPage,
  PDFPage,
  StandardFonts,
  degrees,
  rgb,
} from 'pdf-lib';

const MM = 72 / 25.4;
const mm = (value: number) => value * MM;

/** Print API product boek_hc_a4_sta (hardcover, A4 portrait). */
export const PRINT_SPEC = {
  // Interior: A4 portrait + 3 mm bleed on all sides, exactly 30 single pages.
  PAGE_WIDTH_MM: 216,
  PAGE_HEIGHT_MM: 303,
  CONTENT_PAGES: 30,
  // Cover: 19 mm wrap | back board | spine | front board | 19 mm wrap.
  COVER_BASE_WIDTH_MM: 483, // 19 + 213 + 19 + 213 + 19 (Print API spec is 477)
  COVER_HEIGHT_MM: 342, // 19 + 304 + 19
  WRAP_MM: 19,
  BOARD_WIDTH_MM: 213,
  BOARD_HEIGHT_MM: 304,
  PAPER_THICKNESS_MM: 0.1432,
  MIN_PAGES: 24,
} as const;

const PAPER = rgb(255 / 255, 254 / 255, 252 / 255); // book background colour
const INK = rgb(36 / 255, 33 / 255, 36 / 255);

type Box = { left: number; bottom: number; right: number; top: number };

@Injectable()
export class PrintPdfService {
  /** Extra spine thickness (mm) on top of the base width for a hardcover. */
  getSpineExtraMm(pageCount: number) {
    return Math.max(
      0,
      Math.floor(
        ((pageCount - PRINT_SPEC.MIN_PAGES) / 2) *
          PRINT_SPEC.PAPER_THICKNESS_MM,
      ),
    );
  }

  /**
   * Builds both print files from the book's normal customer PDF
   * (page 1 = front cover, last page = back cover, pages between = spreads)
   * and the 2 extra pages (title page + decoration-only page).
   */
  async buildFiles(
    source: Buffer,
    extraPages: Buffer,
    meta: { title?: string },
  ) {
    const content = await this.buildContent(source, extraPages);
    const cover = await this.buildCover(source, {
      pageCount: content.pageCount,
      title: meta.title,
    });
    return { content, cover };
  }

  /**
   * File 1 - interior: exactly 30 single pages of 216 x 303 mm.
   * Page 1 (right-hand) = title page, pages 2-29 = the 14 spreads split down
   * the middle (2-3, 4-5, ...), page 30 (left-hand) = decoration only.
   */
  async buildContent(source: Buffer, extraPages: Buffer) {
    const src = await PDFDocument.load(source);
    const extra = await PDFDocument.load(extraPages);
    const srcPages = src.getPages();
    const isSpread = (page: PDFPage) => page.getWidth() > page.getHeight();

    const spreads = srcPages.slice(1, -1);
    if (
      srcPages.length < 3 ||
      isSpread(srcPages[0]) ||
      isSpread(srcPages[srcPages.length - 1]) ||
      spreads.some((page) => !isSpread(page))
    ) {
      throw new BadRequestException(
        'Unexpected book PDF structure: expected a front cover, spreads and a back page.',
      );
    }
    const neededPages = PRINT_SPEC.CONTENT_PAGES - 2;
    if (spreads.length * 2 !== neededPages) {
      // Per the client's rule: do not add or remove pages, stop and ask.
      throw new BadRequestException(
        `The book has ${spreads.length} spreads (${spreads.length * 2} pages) but the interior needs exactly ${neededPages} pages between the title page and the last page. Nothing was added or removed; please ask the client how to handle this book.`,
      );
    }

    const pages: PDFPage[] = [];
    const boxes: Box[] = [];
    for (const page of spreads) {
      const w = page.getWidth();
      const h = page.getHeight();
      pages.push(page, page);
      boxes.push(
        { left: 0, bottom: 0, right: w / 2, top: h },
        { left: w / 2, bottom: 0, right: w, top: h },
      );
    }

    const out = await PDFDocument.create();
    // One embedPages call per source, so images shared by both halves are stored once.
    const halves = await out.embedPages(pages, boxes);
    const [titlePage, endPage] = await out.embedPages(extra.getPages());

    const pageW = mm(PRINT_SPEC.PAGE_WIDTH_MM);
    const pageH = mm(PRINT_SPEC.PAGE_HEIGHT_MM);
    const addPage = (embedded: PDFEmbeddedPage) => {
      const page = out.addPage([pageW, pageH]);
      page.drawPage(embedded, { x: 0, y: 0, width: pageW, height: pageH });
    };

    addPage(titlePage); // page 1 (right-hand)
    halves.forEach(addPage); // pages 2-29
    addPage(endPage); // page 30 (left-hand)

    if (out.getPageCount() !== PRINT_SPEC.CONTENT_PAGES) {
      throw new BadRequestException(
        `The interior must have exactly ${PRINT_SPEC.CONTENT_PAGES} pages, got ${out.getPageCount()}.`,
      );
    }

    return {
      buffer: Buffer.from(await out.save()),
      pageCount: out.getPageCount(),
    };
  }

  /**
   * File 2 - cover: one page, 19 mm wrap | back | spine | front | 19 mm wrap,
   * plus a 19 mm wrap at the top and bottom. Front = page 1 of the book PDF,
   * back = last page. The illustration is mirrored into the wrap zone.
   */
  async buildCover(
    source: Buffer,
    options: { pageCount: number; title?: string },
  ) {
    const extraMm = this.getSpineExtraMm(options.pageCount);
    const widthMm = PRINT_SPEC.COVER_BASE_WIDTH_MM + extraMm;
    const heightMm = PRINT_SPEC.COVER_HEIGHT_MM;
    const spineMm =
      widthMm - 2 * PRINT_SPEC.WRAP_MM - 2 * PRINT_SPEC.BOARD_WIDTH_MM;

    const W = mm(widthMm);
    const H = mm(heightMm);
    const wrap = mm(PRINT_SPEC.WRAP_MM);
    const boardW = mm(PRINT_SPEC.BOARD_WIDTH_MM);
    const boardH = mm(PRINT_SPEC.BOARD_HEIGHT_MM);
    const S = mm(spineMm);

    const src = await PDFDocument.load(source);
    const srcPages = src.getPages();
    if (srcPages.length < 3) {
      throw new BadRequestException(
        'The book PDF has no front and back cover pages',
      );
    }

    const out = await PDFDocument.create();
    const [front, back] = await out.embedPages([
      srcPages[0],
      srcPages[srcPages.length - 1],
    ]);
    const font = await out.embedFont(StandardFonts.TimesRomanBold);

    const page = out.addPage([W, H]);
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: PAPER });

    const backX = wrap;
    const frontX = wrap + boardW + S;
    this.drawBoard(page, back, backX, wrap, boardW, boardH, 'left');
    this.drawBoard(page, front, frontX, wrap, boardW, boardH, 'right');

    // Spine: strip in the book's background colour, full height.
    page.drawRectangle({
      x: backX + boardW,
      y: 0,
      width: S,
      height: H,
      color: PAPER,
    });

    // Spine title: centred, reading top to bottom, small.
    const title = this.toWinAnsi(options.title || '');
    if (title) {
      const maxLength = H - 2 * mm(PRINT_SPEC.WRAP_MM + 15);
      let size = 14;
      while (size > 6 && font.widthOfTextAtSize(title, size) > maxLength) {
        size -= 0.5;
      }
      const width = font.widthOfTextAtSize(title, size);
      page.drawText(title, {
        x: backX + boardW + S / 2 - size * 0.35,
        y: H / 2 + width / 2,
        size,
        font,
        color: INK,
        rotate: degrees(-90),
      });
    }

    return {
      buffer: Buffer.from(await out.save()),
      widthMm,
      heightMm,
    };
  }

  /**
   * Draws a cover page to fill a board, then mirrors it into the wrap zone on
   * the outer side, top and bottom (and the corners) so no white edge shows
   * after folding. Anything outside the page is clipped by the page box.
   */
  private drawBoard(
    page: PDFPage,
    embedded: PDFEmbeddedPage,
    x: number,
    y: number,
    boardW: number,
    boardH: number,
    outerSide: 'left' | 'right',
  ) {
    const scale = Math.max(boardW / embedded.width, boardH / embedded.height);
    const w = embedded.width * scale;
    const h = embedded.height * scale;
    const dx = x + (boardW - w) / 2;
    const dy = y + (boardH - h) / 2;

    const outerEdge = outerSide === 'left' ? x : x + boardW;
    const xVariants = [
      { x: dx, width: w },
      { x: 2 * outerEdge - dx, width: -w },
    ];
    const yVariants = [
      { y: dy, height: h },
      { y: 2 * y - dy, height: -h }, // mirrored over the bottom edge
      { y: 2 * (y + boardH) - dy, height: -h }, // mirrored over the top edge
    ];

    // Mirrored copies first, the real page on top of them.
    for (const xv of xVariants) {
      for (const yv of yVariants) {
        if (xv === xVariants[0] && yv === yVariants[0]) continue;
        page.drawPage(embedded, { ...xv, ...yv });
      }
    }
    page.drawPage(embedded, { ...xVariants[0], ...yVariants[0] });
  }

  /** Base PDF fonts only support WinAnsi characters; drop anything else. */
  private toWinAnsi(text: string) {
    return text
      .replace(/[\r\n\t]/g, ' ')
      .replace(
        /[^\x20-\x7E\xA0-\xFF\u2018\u2019\u201C\u201D\u2013\u2014\u2026\u20AC]/g,
        '',
      );
  }
}
