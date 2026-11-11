import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import { Model } from 'mongoose';
import { Contact, ContactDocument, ContactStatus } from './schemas/contact.schema';
import { CreateContactDto } from './dto/create-contact.dto';
import { EmailService } from '../../infrastructure/email/email.service';

@Injectable()
export class ContactService {
  private readonly logger = new Logger(ContactService.name);

  constructor(
    @InjectModel(Contact.name)
    private readonly contactModel: Model<ContactDocument>,
    private readonly emailService: EmailService,
    private readonly configService: ConfigService,
  ) {}

  async create(dto: CreateContactDto, meta?: { ip?: string; userAgent?: string }) {
    const senderName = (dto.name || dto.fullName || 'Anonymous').trim();
    const senderEmail = dto.email.trim().toLowerCase();
    const senderMessage = dto.message.trim();

    // 1. Persist to MongoDB
    const contact = await this.contactModel.create({
      name: senderName,
      email: senderEmail,
      message: senderMessage,
      status: ContactStatus.UNREAD,
      ipAddress: meta?.ip,
      userAgent: meta?.userAgent,
    });

    // 2. Notify admin via email (asynchronous, non-blocking)
    const adminEmail =
      this.configService.get<string>('ADMIN_EMAIL') ||
      process.env.ADMIN_EMAIL ||
      'bdcallingjahidul@gmail.com';

    this.sendAdminNotification(adminEmail, senderName, senderEmail, senderMessage).catch(
      (err) => this.logger.warn(`Failed to send contact notification to admin: ${err?.message}`),
    );

    // 3. Send automated acknowledgement to the sender (asynchronous, non-blocking)
    this.sendUserAcknowledgement(senderName, senderEmail).catch((err) =>
      this.logger.warn(`Failed to send contact acknowledgement to user: ${err?.message}`),
    );

    return {
      message: 'Your message has been sent successfully. We will get back to you soon!',
      contactId: contact._id,
    };
  }

  async findAll(query?: { status?: ContactStatus; page?: number; limit?: number }) {
    const page = Math.max(1, Number(query?.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(query?.limit) || 20));
    const skip = (page - 1) * limit;

    const filter: Record<string, any> = {};
    if (query?.status) filter.status = query.status;

    const [items, total] = await Promise.all([
      this.contactModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      this.contactModel.countDocuments(filter),
    ]);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async updateStatus(id: string, status: ContactStatus) {
    return this.contactModel.findByIdAndUpdate(id, { status }, { new: true });
  }

  async delete(id: string) {
    return this.contactModel.findByIdAndDelete(id);
  }

  private async sendAdminNotification(
    to: string,
    senderName: string,
    senderEmail: string,
    message: string,
  ) {
    const html = `
      <div style="font-family: Arial, sans-serif; background-color: #f9f6f7; padding: 24px; color: #333;">
        <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #f3d4dc; overflow: hidden; box-shadow: 0 4px 16px rgba(0,0,0,0.04);">
          <div style="background: linear-gradient(135deg, #fbe8ed, #fff6f8); padding: 24px; text-align: center; border-bottom: 1px solid #f3d4dc;">
            <h2 style="color: #632742; margin: 0; font-size: 22px;">📩 New Contact Form Message</h2>
            <p style="color: #7b626e; margin: 6px 0 0; font-size: 14px;">Boekerello Website Contact Request</p>
          </div>
          <div style="padding: 24px;">
            <div style="margin-bottom: 16px; padding: 12px; background: #fff5f7; border-left: 4px solid #e88da0; border-radius: 6px;">
              <p style="margin: 0 0 6px;"><strong>From:</strong> ${escapeHtml(senderName)}</p>
              <p style="margin: 0;"><strong>Email:</strong> <a href="mailto:${escapeHtml(senderEmail)}" style="color: #e88da0; text-decoration: none;">${escapeHtml(senderEmail)}</a></p>
            </div>
            <div style="margin-top: 16px;">
              <h4 style="color: #4a3e45; margin: 0 0 8px;">Message:</h4>
              <div style="background: #fafafa; border: 1px solid #eee; border-radius: 8px; padding: 16px; font-size: 14px; line-height: 1.6; white-space: pre-wrap; color: #222;">${escapeHtml(message)}</div>
            </div>
            <div style="margin-top: 24px; text-align: center;">
              <a href="mailto:${escapeHtml(senderEmail)}?subject=Re: Your inquiry to Boekerello" style="display: inline-block; background: #e88da0; color: #ffffff; text-decoration: none; padding: 11px 24px; border-radius: 8px; font-weight: bold; font-size: 14px;">Reply to ${escapeHtml(senderName)}</a>
            </div>
          </div>
        </div>
      </div>
    `;

    await this.emailService.sendEmail({
      to,
      subject: `📩 New Message from ${senderName} (Boekerello Contact Form)`,
      html,
    });
  }

  private async sendUserAcknowledgement(senderName: string, senderEmail: string) {
    const html = `
      <div style="font-family: Arial, sans-serif; background-color: #f9f6f7; padding: 24px; color: #333;">
        <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #f3d4dc; overflow: hidden; box-shadow: 0 4px 16px rgba(0,0,0,0.04);">
          <div style="background: linear-gradient(135deg, #fbe8ed, #fff6f8); padding: 24px; text-align: center; border-bottom: 1px solid #f3d4dc;">
            <h2 style="color: #632742; margin: 0; font-size: 22px;">Thank You for Reaching Out!</h2>
            <p style="color: #7b626e; margin: 6px 0 0; font-size: 14px;">Boekerello Support Team</p>
          </div>
          <div style="padding: 24px;">
            <p style="font-size: 15px; line-height: 1.6; color: #444; margin-top: 0;">
              Hi ${escapeHtml(senderName)},
            </p>
            <p style="font-size: 14px; line-height: 1.6; color: #555;">
              We have received your message and our team will get back to you as soon as possible.
            </p>
            <p style="font-size: 14px; line-height: 1.6; color: #555;">
              If you have any urgent inquiries regarding your personalized book orders, you can also reply directly to this email.
            </p>
            <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #eee; text-align: center; color: #888; font-size: 12px;">
              Warm regards,<br />
              <strong style="color: #e88da0;">The Boekerello Team</strong>
            </div>
          </div>
        </div>
      </div>
    `;

    await this.emailService.sendEmail({
      to: senderEmail,
      subject: 'We have received your message! — Boekerello',
      html,
    });
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
