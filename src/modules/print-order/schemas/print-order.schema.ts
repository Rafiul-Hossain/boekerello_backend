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
  totalAmount: number; // quantity * pricePerCopy (+ shipping, if added later)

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
    line1: string;
    line2?: string;
    city: string;
    state: string;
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
