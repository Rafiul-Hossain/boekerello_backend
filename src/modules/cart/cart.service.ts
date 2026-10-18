import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Cart, CartDocument } from './schemas/cart.schema';
import { Book, BookDocument } from '../book/schemas/book.schema';
import { BookStatus } from '../../common/enums/book.enum';
import { PRICING } from '../../common/constants/pricing.constant';

@Injectable()
export class CartService {
  constructor(
    @InjectModel(Cart.name) private readonly cartModel: Model<CartDocument>,
    @InjectModel(Book.name) private readonly bookModel: Model<BookDocument>,
  ) {}

  private async getOrCreateCart(ownerId: string): Promise<CartDocument> {
    let cart = await this.cartModel.findOne({ owner: ownerId });
    if (!cart) {
      cart = await this.cartModel.create({ owner: ownerId, items: [] });
    }
    return cart;
  }

  async getCart(ownerId: string) {
    const cart = await this.getOrCreateCart(ownerId);
    await cart.populate('items.book', 'title theme coverImageUrl creatorName');
    return this.withTotals(cart);
  }

  async addItem(ownerId: string, bookId: string, quantity: number) {
    const book = await this.bookModel.findOne({ _id: bookId, owner: ownerId });
    if (!book) throw new BadRequestException('Book not found');
    if (book.status !== BookStatus.COMPLETED) {
      throw new BadRequestException(
        'Only a completed (generated) book can be ordered as hardcopy',
      );
    }

    const cart = await this.getOrCreateCart(ownerId);
    const existing = cart.items.find((i) => i.book.toString() === bookId);

    if (existing) {
      existing.quantity += quantity;
    } else {
      cart.items.push({
        book: book._id,
        quantity,
        pricePerCopy: PRICING.HARDCOPY_PRICE_PER_COPY,
      } as any);
    }

    await cart.save();
    await cart.populate('items.book', 'title theme coverImageUrl creatorName');
    return this.withTotals(cart);
  }

  async updateItemQuantity(ownerId: string, itemId: string, quantity: number) {
    const cart = await this.getOrCreateCart(ownerId);
    const item = (cart.items as any).id(itemId);
    if (!item) throw new BadRequestException('Cart item not found');

    item.quantity = quantity;
    await cart.save();
    await cart.populate('items.book', 'title theme coverImageUrl creatorName');
    return this.withTotals(cart);
  }

  async removeItem(ownerId: string, itemId: string) {
    const cart = await this.getOrCreateCart(ownerId);
    (cart.items as any).id(itemId)?.deleteOne();
    await cart.save();
    await cart.populate('items.book', 'title theme coverImageUrl creatorName');
    return this.withTotals(cart);
  }

  async clearCart(ownerId: string) {
    const cart = await this.getOrCreateCart(ownerId);
    cart.items = [];
    await cart.save();
    return this.withTotals(cart);
  }

  /** Adds computed subtotal per item + grand total — not persisted, calculated on read */
  private withTotals(cart: CartDocument) {
    const items = cart.items.map((item: any) => ({
      _id: item._id,
      book: item.book,
      quantity: item.quantity,
      pricePerCopy: item.pricePerCopy,
      subtotal: Number((item.quantity * item.pricePerCopy).toFixed(2)),
    }));

    const total = Number(
      items.reduce((sum, i) => sum + i.subtotal, 0).toFixed(2),
    );

    return {
      _id: cart._id,
      owner: cart.owner,
      items,
      total,
      currency: PRICING.CURRENCY,
    };
  }
}
