import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { PrintOrderStatus } from '../../../common/enums/print-order.enum';

export type PrintOrderDocument = PrintOrder & Document;

@Schema({ timestamps: true })
export class PrintOrder {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  user: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Book', required: true, index: true })
  book: Types.ObjectId;

  @Prop({ required: true, min: 1 })
  quantity: number;

  @Prop({ required: true })
  pricePerCopy: number;

  @Prop({ required: true })
  totalAmount: number; // quantity * pricePerCopy (+ shippingFee when present)

  // Shipping charged on this order. For a multi-item checkout it is only set
  // on the first order, so summing totalAmount never double-counts shipping.
  @Prop({ default: 0 })
  shippingFee?: number;

  @Prop({ default: false })
  giftBox?: boolean;

  @Prop({ default: 0 })
  giftBoxFee?: number;

  // ---- Print shop (Print API) ----
  @Prop({ index: true })
  printApiOrderId?: string;

  @Prop()
  printApiStatus?: string; // Created | Processing | Shipped | Cancelled

  @Prop()
  printApiSentAt?: Date;

  @Prop()
  printApiError?: string;

  @Prop()
  printFilesUploadedAt?: Date;

  @Prop()
  printPageCount?: number;

  @Prop()
  trackingUrl?: string;

  @Prop({ trim: true })
  trackingNumber?: string;

  @Prop({ index: true })
  stripeSessionId?: string;

  // Preserves the notification recipient when an older user reference cannot
  // be populated later during a shipping-status update.
  @Prop({ lowercase: true, trim: true })
  customerEmail?: string;

  @Prop()
  paidAt?: Date;

  @Prop({
    type: {
      name: String,
      line1: String,
      line2: String,
      city: String,
      state: String,
      zip: String,
      country: String,
    },
    required: true,
  })
  shippingAddress: {
    name?: string;
    line1: string;
    line2?: string;
    city: string;
    state?: string;
    zip: string;
    country: string;
  };

  @Prop({
    type: String,
    enum: PrintOrderStatus,
    default: PrintOrderStatus.PAYMENT_PENDING,
  })
  status: PrintOrderStatus;
}

export const PrintOrderSchema = SchemaFactory.createForClass(PrintOrder);
