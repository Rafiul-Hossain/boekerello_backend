import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  PrintOrder,
  PrintOrderDocument,
} from '../print-order/schemas/print-order.schema';
import { Book, BookDocument } from '../book/schemas/book.schema';
import { BookService } from '../book/book.service';
import { EmailService } from '../../infrastructure/email/email.service';
import { BookStatus } from '../../common/enums/book.enum';
import { PrintOrderStatus } from '../../common/enums/print-order.enum';
import { RoleType } from '../../common/enums/role.enum';
import {
  PrintApiClientService,
  PrintApiOrder,
} from './print-api-client.service';
import { PrintPdfService } from './print-pdf.service';
import { PdfGenerationService } from '../book/pdf-generation.service';

const PRODUCT_ID = 'boek_hc_a4_sta';

// Fixed choices from the client; storage_box (gift box) depends on the order.
const FIXED_OPTIONS = [
  { id: 'cover_finish', value: 'laminate_gloss' },
  { id: 'content_finish', value: 'premium_matte' },
  { id: 'reading_ribbon', value: 'none' },
];

// Our shipping countries -> ISO 3166-1 alpha-2 codes used by Print API.
const COUNTRY_CODES: Record<string, string> = {
  Belgium: 'BE',
  Netherlands: 'NL',
  UK: 'GB',
  France: 'FR',
};

@Injectable()
export class PrintApiOrderService {
  private readonly logger = new Logger(PrintApiOrderService.name);

  constructor(
    @InjectModel(PrintOrder.name)
    private readonly printOrderModel: Model<PrintOrderDocument>,
    @InjectModel(Book.name) private readonly bookModel: Model<BookDocument>,
    private readonly bookService: BookService,
    private readonly emailService: EmailService,
    private readonly client: PrintApiClientService,
    private readonly printPdfService: PrintPdfService,
    private readonly pdfGenerationService: PdfGenerationService,
  ) {}

  private async findOrder(id: string) {
    const order = await this.printOrderModel.findById(id);
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  /** Builds the two print PDFs from the book's normal customer PDF. */
  private async buildFiles(order: PrintOrderDocument) {
    const book = await this.bookModel.findById(order.book);
    if (!book) throw new NotFoundException('Book not found');
    if (book.status !== BookStatus.COMPLETED) {
      throw new BadRequestException('The book is not completed yet');
    }

    const { buffer } = await this.bookService.getPdfDownload(
      String(book._id),
      String(book.owner),
      RoleType.ADMIN,
    );

    // Title page + decoration-only page, in the same style as the text pages.
    const extraPages = await this.pdfGenerationService.createPrintExtraPages({
      pages: [],
      title: book.title,
      font: book.font,
    });

    const files = await this.printPdfService.buildFiles(buffer, extraPages, {
      title: book.title,
    });
    return { ...files, title: book.title };
  }

  /** Admin preview: returns one of the two print PDFs without sending anything. */
  async preview(orderId: string, file: 'cover' | 'content') {
    const order = await this.findOrder(orderId);
    const files = await this.buildFiles(order);
    const name = (files.title || 'book').replace(/[^\w-]+/g, '_').slice(0, 60);
    return file === 'cover'
      ? {
          buffer: files.cover.buffer,
          fileName: `${name}_cover_${files.cover.widthMm}x${files.cover.heightMm}.pdf`,
        }
      : {
          buffer: files.content.buffer,
          fileName: `${name}_interior_216x303_${files.content.pageCount}p.pdf`,
        };
  }

  /** Admin approval: build files, upload them and create the Print API order. */
  async sendToPrinter(orderId: string) {
    const order = await this.findOrder(orderId);

    if (!order.paidAt || order.status === PrintOrderStatus.PAYMENT_PENDING) {
      throw new BadRequestException('This order has not been paid yet');
    }
    if (order.printFilesUploadedAt) {
      throw new BadRequestException(
        'This order was already sent to the printer',
      );
    }
    const countryCode = COUNTRY_CODES[order.shippingAddress.country];
    if (!countryCode) {
      throw new BadRequestException(
        `Unsupported shipping country: ${order.shippingAddress.country}`,
      );
    }

    const { content, cover } = await this.buildFiles(order);

    try {
      let remote: PrintApiOrder;
      if (order.printApiOrderId) {
        // Earlier attempt created the order but the upload failed: resume it.
        remote = await this.client.getOrder(order.printApiOrderId);
      } else {
        const address = order.shippingAddress;
        // No `files` here: Print API then waits for our direct uploads.
        remote = await this.client.createOrder({
          id: String(order._id),
          items: [
            {
              productId: PRODUCT_ID,
              pageCount: content.pageCount,
              quantity: order.quantity,
              options: [
                ...FIXED_OPTIONS,
                { id: 'storage_box', value: order.giftBox ? 'yes' : 'no' },
              ],
            },
          ],
          shipping: {
            address: {
              name: address.name || 'Customer',
              line1: address.line1,
              ...(address.line2 ? { line2: address.line2 } : {}),
              postCode: address.zip,
              city: address.city,
              country: countryCode,
            },
          },
        });
        order.printApiOrderId = remote.id;
        order.printApiStatus = remote.status;
        order.printApiSentAt = new Date();
        order.printPageCount = content.pageCount;
        await order.save();
      }

      const files = remote.items?.[0]?.files;
      const contentUploadUrl = files?.content?.uploadUrl;
      const coverUploadUrl = files?.cover?.uploadUrl;
      if (!contentUploadUrl || !coverUploadUrl) {
        throw new BadGatewayException(
          'Print API did not return upload URLs for this order',
        );
      }

      await this.client.uploadFile(contentUploadUrl, content.buffer);
      await this.client.uploadFile(coverUploadUrl, cover.buffer);

      order.printFilesUploadedAt = new Date();
      order.printApiError = undefined;
      await order.save();
      return order;
    } catch (error: unknown) {
      order.printApiError = this.formatError(error).slice(0, 1000);
      await order.save();
      throw error;
    }
  }

  /** Pulls the latest status from Print API and updates our order. */
  async syncOrder(orderId: string) {
    const order = await this.findOrder(orderId);
    if (!order.printApiOrderId) {
      throw new BadRequestException(
        'This order was not sent to the printer yet',
      );
    }

    const remote = await this.client.getOrder(order.printApiOrderId);

    const set: Record<string, any> = { printApiStatus: remote.status };
    if (remote.trackingUrl) set.trackingUrl = remote.trackingUrl;
    const trackingNumber = remote.trackingNumber || remote.trackingCode;
    if (trackingNumber) set.trackingNumber = trackingNumber;
    await this.printOrderModel.updateOne({ _id: order._id }, { $set: set });

    if (remote.status === 'Cancelled') {
      this.logger.warn(
        `Print API cancelled order ${remote.id} (our order ${String(order._id)}) - needs admin follow-up`,
      );
    }

    if (remote.status === 'Shipped') {
      // Atomic: only the first sync that moves PRINTING -> SHIPPED sends the email.
      const moved = await this.printOrderModel.updateOne(
        { _id: order._id, status: PrintOrderStatus.PRINTING },
        { $set: { status: PrintOrderStatus.SHIPPED } },
      );
      if (moved.modifiedCount > 0)
        await this.sendShippedEmail(String(order._id));
    }

    return this.printOrderModel.findById(order._id);
  }

  /** Webhook entry point: Print API only tells us which order changed. */
  async handleWebhook(printApiOrderId: string) {
    const order = await this.printOrderModel
      .findOne({ printApiOrderId })
      .select('_id');
    if (!order) {
      this.logger.warn(
        `Print API webhook for unknown order ${printApiOrderId}`,
      );
      return;
    }
    await this.syncOrder(String(order._id));
  }

  private async sendShippedEmail(orderId: string) {
    const order = await this.printOrderModel
      .findById(orderId)
      .populate('user', 'name email language')
      .populate('book', 'title language');
    if (!order) return;

    const customer = order.user as
      | { name?: string; email?: string; language?: string }
      | undefined;
    const book = order.book as
      | { title?: string; language?: string }
      | undefined;
    const recipient = customer?.email || order.customerEmail;
    if (!recipient) {
      this.logger.warn(
        `No customer email available for print order ${String(order._id)}`,
      );
      return;
    }

    await this.emailService
      .sendHardcopyOrderStatusEmail({
        to: recipient,
        userName: customer?.name,
        orderReference: String(order._id),
        bookTitle: book?.title || 'Your personalised storybook',
        quantity: order.quantity,
        totalAmount: order.totalAmount,
        status: 'SHIPPED',
        trackingNumber: order.trackingNumber,
        trackingUrl: order.trackingUrl,
        language: book?.language || customer?.language,
      })
      .catch((emailError: unknown) => {
        this.logger.error(
          `Failed to send shipped email for print order ${String(order._id)}: ${this.formatError(emailError)}`,
        );
      });
  }

  private formatError(err: unknown): string {
    if (err instanceof Error) return err.message;
    if (typeof err === 'string') return err;
    try {
      return JSON.stringify(err) ?? 'Unknown error';
    } catch {
      return 'Unknown error';
    }
  }
}
