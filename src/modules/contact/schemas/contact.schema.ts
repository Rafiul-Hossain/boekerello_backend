import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type ContactDocument = Contact & Document;

export enum ContactStatus {
  UNREAD = 'unread',
  READ = 'read',
  RESPONDED = 'responded',
}

@Schema({ timestamps: true })
export class Contact {
  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, trim: true, lowercase: true })
  email: string;

  @Prop({ required: true, trim: true, maxlength: 3000 })
  message: string;

  @Prop({
    type: String,
    enum: ContactStatus,
    default: ContactStatus.UNREAD,
    index: true,
  })
  status: ContactStatus;

  @Prop({ default: null })
  ipAddress?: string;

  @Prop({ default: null })
  userAgent?: string;
}

export const ContactSchema = SchemaFactory.createForClass(Contact);
