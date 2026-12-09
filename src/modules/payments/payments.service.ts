import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import { Model } from 'mongoose';
import Stripe from 'stripe';
import { Book, BookDocument } from '../book/schemas/book.schema';
import {
  PrintOrder,
  PrintOrderDocument,
} from '../print-order/schemas/print-order.schema';
import { User, UserDocument } from '../auth/schemas/user.schema';
import { BookService } from '../book/book.service';
import { CartService } from '../cart/cart.service';
import { BookStatus } from '../../common/enums/book.enum';
import { PrintOrderStatus } from '../../common/enums/print-order.enum';
import {
  HARDCOPY_SHIPPING_FEES,
  PRICING,
  ShippingCountry,
} from '../../common/constants/pricing.constant';
import { CreatePrintCheckoutDto } from './dto/create-print-checkout.dto';
import { EmailService } from '../../infrastructure/email/email.service';

const PAYMENT_TYPE = { GENERATION: 'GENERATION', PRINT: 'PRINT' } as const;

@Injectable()
export class PaymentsService {
  private readonly stripe: Stripe;
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectModel(Book.name) private readonly bookModel: Model<BookDocument>,
    @InjectModel(PrintOrder.name)
    private readonly printOrderModel: Model<PrintOrderDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly bookService: BookService,
    private readonly cartService: CartService,
    private readonly emailService: EmailService,
    private readonly configService: ConfigService,
  ) {
    this.stripe = new Stripe(
      this.configService.get<string>('STRIPE_SECRET_KEY')!,
    );
  }

  private toCents(amount: number) {
    return Math.round(amount * 100);
  }

  /** Adds the VAT rate (Stripe tax rate id from env) to every checkout line item. */
  private withTax(
    items: Stripe.Checkout.SessionCreateParams.LineItem[],
  ): Stripe.Checkout.SessionCreateParams.LineItem[] {
    const taxRateId = this.configService.get<string>('STRIPE_TAX_RATE_ID');
    return taxRateId
      ? items.map((item) => ({ ...item, tax_rates: [taxRateId] }))
      : items;
  }

  private roundMoney(amount: number) {
    return Math.round(amount * 100) / 100;
  }

  private get frontendUrl() {
    return this.configService.get<string>('app.frontendUrl');
  }

  private async getEmail(userId: string) {
    const user = await this.userModel.findById(userId).select('email');
    return user?.email;
  }

  // ---------- Generation (€8.99) ----------

  async createGenerationCheckout(userId: string, bookId: string) {
    const book = await this.bookModel.findOne({ _id: bookId, owner: userId });
    if (!book) throw new BadRequestException('Book not found');
    if (book.status !== BookStatus.PENDING_PAYMENT) {
      throw new BadRequestException('This book is not awaiting payment');
    }

    // Expire any older open checkout for this book so it cannot also be paid
    if (book.stripeSessionId) {
      await this.stripe.checkout.sessions
        .expire(book.stripeSessionId)
        .catch(() => undefined);
    }

    const session = await this.stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: await this.getEmail(userId),
      line_items: this.withTax([
        {
          quantity: 1,
          price_data: {
            currency: PRICING.CURRENCY,
            unit_amount: this.toCents(PRICING.BOOK_GENERATION_AMOUNT),
            product_data: {
              name: 'Personalized storybook generation',
              description: PRICING.VAT_NOTE,
            },
          },
        },
      ]),
      client_reference_id: userId,
      metadata: { type: PAYMENT_TYPE.GENERATION, bookId, userId },
      success_url: `${this.frontendUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}&book_id=${bookId}`,
      cancel_url: `${this.frontendUrl}/payment/cancel`,
    });

    book.stripeSessionId = session.id;
    await book.save();

    return { checkoutUrl: session.url, sessionId: session.id };
  }

  // ---------- Hardcopy (€34.60 x quantity) ----------

  async createPrintCheckout(userId: string, dto: CreatePrintCheckoutDto) {
    let checkoutItems: Array<{
      bookId: any;
      bookTitle: string;
      quantity: number;
      pricePerCopy: number;
      subtotal: number;
    }> = [];

    // Option 1: Direct 1-call checkout (Buy Now for a specific book without cart)
    if (dto.bookId) {
      const book = await this.bookModel.findOne({
        _id: dto.bookId,
        owner: String(userId),
      });
      if (!book) throw new BadRequestException('Book not found');
      if (book.status !== BookStatus.COMPLETED) {
        throw new BadRequestException(
          'Only completed books can be ordered for printing',
        );
      }

      const quantity = dto.quantity ?? 1;
      const pricePerCopy = PRICING.HARDCOPY_PRICE_PER_COPY;
      checkoutItems = [
        {
          bookId: book._id,
          bookTitle: book.title || 'Personalized hardcopy storybook',
          quantity,
          pricePerCopy,
          subtotal: quantity * pricePerCopy,
        },
      ];
    } else {
      // Option 2: Fallback to cart items if multiple books were added
      const cart = await this.cartService.getCart(userId);
      if (!cart.items.length) {
        throw new BadRequestException(
          'Please provide a bookId or add items to your cart before checkout',
        );
      }
      if (cart.items.some((item) => !item.book)) {
        throw new BadRequestException(
          'A book in your cart is no longer available',
        );
      }

      checkoutItems = cart.items.map((item) => ({
        bookId: item.book._id,
        bookTitle: item.book.title || 'Personalized hardcopy storybook',
        quantity: item.quantity,
        pricePerCopy: item.pricePerCopy,
        subtotal: item.subtotal,
      }));
    }

    // Expire this user's older unpaid checkouts, then remove their unpaid orders
    const staleSessionIds = await this.printOrderModel.distinct(
      'stripeSessionId',
      { user: userId, status: PrintOrderStatus.PAYMENT_PENDING },
    );
    await Promise.all(
      staleSessionIds
        .filter(Boolean)
        .map((id) =>
          this.stripe.checkout.sessions.expire(id).catch(() => undefined),
        ),
    );
    await this.printOrderModel.deleteMany({
      user: userId,
      status: PrintOrderStatus.PAYMENT_PENDING,
    });

    // Shipping is decided server-side from the destination country and
    // charged once per checkout (stored on the first order only).
    const shippingFee =
      HARDCOPY_SHIPPING_FEES[
        dto.shippingAddress.country as ShippingCountry
      ];
    if (shippingFee === undefined) {
      throw new BadRequestException('Shipping is not available for this country');
    }

    const giftBox = dto.giftBox === true;
    const giftBoxTotal = (quantity: number) =>
      giftBox ? this.roundMoney(PRICING.GIFT_BOX_PRICE_PER_COPY * quantity) : 0;

    const customerEmail = await this.getEmail(userId);
    const orders = await this.printOrderModel.insertMany(
      checkoutItems.map((item, index) => ({
        user: userId,
        book: item.bookId,
        quantity: item.quantity,
        pricePerCopy: item.pricePerCopy,
        shippingFee: index === 0 ? shippingFee : 0,
        giftBox,
        giftBoxFee: giftBoxTotal(item.quantity),
        totalAmount: this.roundMoney(
          item.subtotal +
            giftBoxTotal(item.quantity) +
            (index === 0 ? shippingFee : 0),
        ),
        shippingAddress: dto.shippingAddress,
        status: PrintOrderStatus.PAYMENT_PENDING,
        customerEmail,
      })),
    );
    const orderIds = orders.map((o) => o._id);

    try {
      const session = await this.stripe.checkout.sessions.create({
        mode: 'payment',
        customer_email: customerEmail,
        line_items: this.withTax([
          ...checkoutItems.map((item) => ({
            quantity: item.quantity,
            price_data: {
              currency: PRICING.CURRENCY,
              unit_amount: this.toCents(item.pricePerCopy),
              product_data: {
                name: item.bookTitle || 'Personalized hardcopy storybook',
                description: PRICING.VAT_NOTE,
              },
            },
          })),
          ...(giftBox
            ? checkoutItems.map((item) => ({
                quantity: item.quantity,
                price_data: {
                  currency: PRICING.CURRENCY,
                  unit_amount: this.toCents(PRICING.GIFT_BOX_PRICE_PER_COPY),
                  product_data: { name: 'Gift box', description: PRICING.VAT_NOTE },
                },
              }))
            : []),
          {
            quantity: 1,
            price_data: {
              currency: PRICING.CURRENCY,
              unit_amount: this.toCents(shippingFee),
              product_data: {
                name: `Shipping (${dto.shippingAddress.country})`,
                description: PRICING.VAT_NOTE,
              },
            },
          },
        ]),
        client_reference_id: userId,
        metadata: { type: PAYMENT_TYPE.PRINT, userId },
        success_url: `${this.frontendUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${this.frontendUrl}/payment/cancel`,
      });

      await this.printOrderModel.updateMany(
        { _id: { $in: orderIds } },
        { $set: { stripeSessionId: session.id } },
      );

      return { checkoutUrl: session.url, sessionId: session.id };
    } catch (err) {
      await this.printOrderModel.deleteMany({ _id: { $in: orderIds } });
      throw err;
    }
  }

  // ---------- Webhook (one URL for both payment types) ----------

  async handleWebhook(rawBody: Buffer, signature: string) {
    const secret = this.configService.get<string>('STRIPE_WEBHOOK_SECRET')!;

    let event: Stripe.Event;
    try {
      event = this.stripe.webhooks.constructEvent(rawBody, signature, secret);
    } catch {
      throw new BadRequestException('Invalid Stripe signature');
    }

    if (
      event.type === 'checkout.session.completed' ||
      event.type === 'checkout.session.async_payment_succeeded'
    ) {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status === 'paid') {
        await this.fulfil(session);
      }
    }
  }

  private async fulfil(session: Stripe.Checkout.Session) {
    const type = session.metadata?.type;
    if (type === PAYMENT_TYPE.GENERATION) return this.fulfilGeneration(session);
    if (type === PAYMENT_TYPE.PRINT) return this.fulfilPrint(session);
  }

  private async fulfilGeneration(session: Stripe.Checkout.Session) {
    const bookId = session.metadata?.bookId;
    if (!bookId) return;

    // Atomic: only the first delivery of this event gets a book back
    const book = await this.bookService.confirmPayment(bookId, session.id);
    if (!book) return;

    // Tell the shop a PDF book was ordered. Never let this block fulfilment.
    this.notifyShopPdfOrder(book, session).catch((err) =>
      this.logger.error(
        `Failed to send PDF order notification for book ${bookId}: ${err?.message}`,
      ),
    );

    // Not awaited on purpose: Stripe gets its 200 now, the AI call runs in the background
    this.bookService
      .generate(book)
      .catch((err) =>
        this.logger.error(
          `Generation crashed for book ${bookId}: ${err.message}`,
        ),
      );
  }

  private async notifyShopPdfOrder(
    book: BookDocument,
    session: Stripe.Checkout.Session,
  ) {
    const owner = await this.userModel
      .findById(book.owner)
      .select('name email')
      .lean();
    const amount =
      typeof session.amount_total === 'number'
        ? session.amount_total / 100
        : PRICING.BOOK_GENERATION_AMOUNT;
    await this.emailService.sendOrderNotificationToShop({
      kind: 'PDF',
      rows: [
        ['Order type', 'PDF (digital storybook)'],
        ['Book title', book.title || '(title is generated after payment)'],
        ['Book ID', String(book._id)],
        ['Language', book.language],
        ['Customer name', owner?.name],
        [
          'Customer email',
          owner?.email ||
            session.customer_details?.email ||
            session.customer_email,
        ],
        ['Amount paid', `€${amount.toFixed(2)}`],
        ['Stripe session', session.id],
        ['Date', new Date().toISOString()],
      ],
    });
  }

  private async fulfilPrint(session: Stripe.Checkout.Session) {
    const userId = session.metadata?.userId;
    const checkoutEmail =
      session.customer_details?.email ?? session.customer_email ?? undefined;
    const paymentUpdate: {
      status: PrintOrderStatus;
      paidAt: Date;
      customerEmail?: string;
    } = {
      status: PrintOrderStatus.PRINTING,
      paidAt: new Date(),
    };
    if (checkoutEmail) paymentUpdate.customerEmail = checkoutEmail;

    const result = await this.printOrderModel.updateMany(
      { stripeSessionId: session.id, status: PrintOrderStatus.PAYMENT_PENDING },
      { $set: paymentUpdate },
    );

    if (result.matchedCount === 0) {
      const alreadyProcessed = await this.printOrderModel.exists({
        stripeSessionId: session.id,
      });
      if (!alreadyProcessed) {
        this.logger.error(
          `PAID print session ${session.id} (user ${userId}) has no matching orders - needs manual follow-up or refund`,
        );
      }
      return;
    }

    // modifiedCount 0 means this event was already processed, so do not send
    // a duplicate confirmation email for a Stripe webhook retry.
    if (result.modifiedCount > 0) {
      const paidOrders = await this.printOrderModel
        .find({ stripeSessionId: session.id, status: PrintOrderStatus.PRINTING })
        .populate('user', 'name email language')
        .populate('book', 'title language');

      await this.emailService
        .sendOrderNotificationToShop({
          kind: 'HARDCOVER',
          rows: [
            ['Order type', 'Hardcover (printed storybook)'],
            [
              'Books',
              paidOrders
                .map(
                  (o: any) =>
                    `${o.book?.title || 'Storybook'} × ${o.quantity} (order ${o._id})`,
                )
                .join('\n'),
            ],
            ['Customer name', (paidOrders[0] as any)?.user?.name],
            [
              'Customer email',
              (paidOrders[0] as any)?.user?.email || checkoutEmail,
            ],
            [
              'Shipping address',
              (() => {
                const a: any = (paidOrders[0] as any)?.shippingAddress;
                if (!a) return undefined;
                return [
                  a.name,
                  a.line1,
                  a.line2,
                  [a.zip, a.city].filter(Boolean).join(' '),
                  a.state,
                  a.country,
                ]
                  .filter(Boolean)
                  .join('\n');
              })(),
            ],
            [
              'Total paid',
              `€${paidOrders
                .reduce((sum: number, o: any) => sum + (o.totalAmount || 0), 0)
                .toFixed(2)}`,
            ],
            ['Stripe session', session.id],
            ['Date', new Date().toISOString()],
          ],
        })
        .catch((err) =>
          this.logger.error(
            `Failed to send hardcover order notification for session ${session.id}: ${err?.message}`,
          ),
        );

      await Promise.all(
        paidOrders.map(async (order: any) => {
          const customer = order.user;
          const recipient = customer?.email || order.customerEmail;
          if (!recipient) {
            this.logger.warn(
              `No customer email available for print order ${order._id}`,
            );
            return;
          }

          await this.emailService
            .sendHardcopyOrderConfirmationEmail({
              to: recipient,
              userName: customer?.name,
              orderReference: String(order._id),
              bookTitle: order.book?.title || 'Your personalised storybook',
              quantity: order.quantity,
              totalAmount: order.totalAmount,
              trackingNumber: order.trackingNumber,
              trackingUrl: order.trackingUrl,
              language: order.book?.language || customer?.language,
            })
            .catch((emailError) =>
              this.logger.error(
                `Failed to send hardcopy confirmation for order ${order._id}: ${emailError?.message}`,
              ),
            );
        }),
      );

      if (userId) {
        await this.cartService.clearCart(userId);
      }
    }
  }
}
