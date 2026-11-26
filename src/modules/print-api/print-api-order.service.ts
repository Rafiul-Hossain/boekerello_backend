import {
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
import { CloudinaryService } from '../../infrastructure/cloudinary/cloudinary.service';
import { EmailService } from '../../infrastructure/email/email.service';
import { BookStatus } from '../../common/enums/book.enum';
import { PrintOrderStatus } from '../../common/enums/print-order.enum';
import { RoleType } from '../../common/enums/role.enum';
import { PrintApiClientService } from './print-api-client.service';
import { PrintPdfService } from './print-pdf.service';

const PRODUCT_ID = 'book_hc_a4_lig';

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
    private readonly cloudinaryService: CloudinaryService,
    private readonly emailService: EmailService,
    private readonly client: PrintApiClientService,
    private readonly printPdfService: PrintPdfService,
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

    return this.printPdfService.buildFiles(buffer, {
      title: book.title,
      backCoverText: book.backCoverText,
    });
  }

  /** Admin preview: returns one of the two print PDFs without sending anything. */
  async preview(orderId: string, file: 'cover' | 'content') {
    const order = await this.findOrder(orderId);
    const files = await this.buildFiles(order);
    return {
      buffer: file === 'cover' ? files.cover : files.content.buffer,
      fileName: `${file}-${order._id}.pdf`,
    };
  }

  /** Admin approval: build files, upload them and create the Print API order. */
  async sendToPrinter(orderId: string) {
    const order = await this.findOrder(orderId);

    if (!order.paidAt || order.status === PrintOrderStatus.PAYMENT_PENDING) {
      throw new BadRequestException('This order has not been paid yet');
    }
    if (order.printApiOrderId) {
      throw new BadRequestException('This order was already sent to the printer');
    }
    const countryCode = COUNTRY_CODES[order.shippingAddress.country];
    if (!countryCode) {
      throw new BadRequestException(
        `Unsupported shipping country: ${order.shippingAddress.country}`,
      );
    }

    const { content, cover } = await this.buildFiles(order);

    const folder = `storybook/print/${order._id}`;
    const stamp = Date.now();
    const [coverUpload, contentUpload] = await Promise.all([
      this.cloudinaryService.uploadBuffer(cover, `cover-${stamp}.pdf`, folder, 'raw'),
      this.cloudinaryService.uploadBuffer(
        content.buffer,
        `content-${stamp}.pdf`,
        folder,
        'raw',
      ),
    ]);

    const address = order.shippingAddress;
    try {
      const remote = await this.client.createOrder({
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
            files: { content: contentUpload.url, cover: coverUpload.url },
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
      order.printCoverUrl = coverUpload.url;
      order.printContentUrl = contentUpload.url;
      order.printPageCount = content.pageCount;
      order.printApiError = undefined;
      await order.save();
      return order;
    } catch (error: any) {
      order.printApiError = String(error?.message || error).slice(0, 1000);
      await order.save();
      throw error;
    }
  }

  /** Pulls the latest status from Print API and updates our order. */
  async syncOrder(orderId: string) {
    const order = await this.findOrder(orderId);
    if (!order.printApiOrderId) {
      throw new BadRequestException('This order was not sent to the printer yet');
    }

    const remote = await this.client.getOrder(order.printApiOrderId);

    const set: Record<string, any> = { printApiStatus: remote.status };
    if (remote.trackingUrl) set.trackingUrl = remote.trackingUrl;
    await this.printOrderModel.updateOne({ _id: order._id }, { $set: set });

    if (remote.status === 'Cancelled') {
      this.logger.warn(
        `Print API cancelled order ${remote.id} (our order ${order._id}) - needs admin follow-up`,
      );
    }

    if (remote.status === 'Shipped') {
      // Atomic: only the first sync that moves PRINTING -> SHIPPED sends the email.
      const moved = await this.printOrderModel.updateOne(
        { _id: order._id, status: PrintOrderStatus.PRINTING },
        { $set: { status: PrintOrderStatus.SHIPPED } },
      );
      if (moved.modifiedCount > 0) await this.sendShippedEmail(String(order._id));
    }

    return this.printOrderModel.findById(order._id);
  }

  /** Webhook entry point: Print API only tells us which order changed. */
  async handleWebhook(printApiOrderId: string) {
    const order = await this.printOrderModel
      .findOne({ printApiOrderId })
      .select('_id');
    if (!order) {
      this.logger.warn(`Print API webhook for unknown order ${printApiOrderId}`);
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

    const customer = order.user as any;
    const book = order.book as any;
    const recipient = customer?.email || order.customerEmail;
    if (!recipient) {
      this.logger.warn(`No customer email available for print order ${order._id}`);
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
        language: book?.language || customer?.language,
      })
      .catch((emailError) =>
        this.logger.error(
          `Failed to send shipped email for print order ${order._id}: ${emailError?.message}`,
        ),
      );
  }
}
