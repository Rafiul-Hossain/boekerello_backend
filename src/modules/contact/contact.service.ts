import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import { Model } from 'mongoose';
import { join } from 'path';
import { Contact, ContactDocument, ContactStatus } from './schemas/contact.schema';
import { CreateContactDto } from './dto/create-contact.dto';
import { EmailService, normalizeEmailLanguage } from '../../infrastructure/email/email.service';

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
      this.configService.get<string>('CONTACT_EMAIL') ||
      process.env.CONTACT_EMAIL ||
      'info@boekerello.com';

    this.sendAdminNotification(adminEmail, senderName, senderEmail, senderMessage).catch(
      (err) => this.logger.warn(`Failed to send contact notification to admin: ${err?.message}`),
    );

    // 3. Send automated acknowledgement to the sender (asynchronous, non-blocking)
    this.sendUserAcknowledgement(senderName, senderEmail, dto.language).catch((err) =>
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
    const safeName = escapeHtml(senderName);
    const safeEmail = escapeHtml(senderEmail);
    const receivedAt = new Date().toLocaleString('en-GB', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });

    const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>New contact message</title>
</head>
<body style="margin:0;padding:0;background:#fff5f8;color:#24345f;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;width:100%;">
    <tr><td align="center" style="padding:24px 10px;text-align:center;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;width:100%;max-width:600px;background:#fffdfd;border:1px solid #f3d9e4;border-radius:28px;overflow:hidden;">
        <tr><td align="center" style="padding:22px 28px 20px;text-align:center;background:#fff0f6;background-image:linear-gradient(135deg,#fff0f6 0%,#fffaf0 58%,#fff1f7 100%);">
          <img src="cid:bookerello-logo" alt="Boekerello" width="154" style="display:block;margin:0 auto 10px;width:154px;max-width:154px;height:auto;border:0;" />
          <span style="display:inline-block;margin:6px 0 0;padding:8px 17px;border-radius:18px;background:#ffe3ee;color:#df3474;font-size:13px;font-weight:700;">&#9679;&nbsp; New contact message</span>
          <h1 style="margin:14px 0 7px;color:#1b316a;font-size:26px;letter-spacing:-.5px;line-height:1.15;">Someone sent you a message</h1>
          <p style="max-width:450px;margin:0 auto;color:#53617e;font-size:14px;line-height:1.48;">A visitor filled in the contact form on the Boekerello website.</p>
        </td></tr>
        <tr><td style="padding:20px 28px 28px;background:#fffdfd;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #efcfe0;border-radius:16px;overflow:hidden;border-collapse:separate;">
            <tr><td colspan="2" style="padding:12px 16px;background:#fff6fa;color:#65236d;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.2px;">Sender details</td></tr>
            <tr><td style="width:32%;padding:10px 15px;border-top:1px solid #f3e5ec;color:#626b80;font-size:13px;font-weight:700;">Name</td><td style="padding:10px 15px;border-top:1px solid #f3e5ec;color:#263554;font-size:13px;word-break:break-word;">${safeName}</td></tr>
            <tr><td style="width:32%;padding:10px 15px;border-top:1px solid #f3e5ec;color:#626b80;font-size:13px;font-weight:700;">Email</td><td style="padding:10px 15px;border-top:1px solid #f3e5ec;font-size:13px;word-break:break-word;"><a href="mailto:${safeEmail}" style="color:#df3474;text-decoration:none;font-weight:700;">${safeEmail}</a></td></tr>
            <tr><td style="width:32%;padding:10px 15px;border-top:1px solid #f3e5ec;color:#626b80;font-size:13px;font-weight:700;">Received</td><td style="padding:10px 15px;border-top:1px solid #f3e5ec;color:#263554;font-size:13px;">${escapeHtml(receivedAt)}</td></tr>
          </table>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:16px;border:1px solid #efcfe0;border-radius:16px;overflow:hidden;border-collapse:separate;">
            <tr><td style="padding:12px 16px;background:#fff6fa;color:#65236d;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.2px;">Message</td></tr>
            <tr><td style="padding:16px;border-top:1px solid #f3e5ec;color:#263554;font-size:14px;line-height:1.6;white-space:pre-wrap;word-break:break-word;">${escapeHtml(message)}</td></tr>
          </table>
          <div style="text-align:center;padding-top:22px;">
            <a href="mailto:${safeEmail}?subject=Re: Your message to Boekerello" style="display:inline-block;padding:13px 25px;border-radius:24px;background:#f22978;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;box-shadow:0 3px 0 #d31c62;">Reply to ${safeName}</a>
          </div>
        </td></tr>
        <tr><td align="center" style="padding:17px 24px;background:#fff1f6;color:#757082;font-size:11px;line-height:1.5;text-align:center;">
          <p style="margin:0 0 4px;"><strong style="color:#df3474;">Boekerello</strong> &mdash; Website contact form</p>
          <p style="margin:0;">This message was also saved in the admin dashboard.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

    await this.emailService.sendEmail({
      to,
      subject: `📩 New Message from ${senderName} (Boekerello Contact Form)`,
      html,
      attachments: [
        {
          filename: 'bookerello-logo.png',
          path: join(__dirname, '../../assets/email/bookerello-logo.png'),
          cid: 'bookerello-logo',
        },
      ],
    });
  }

  private async sendUserAcknowledgement(
    senderName: string,
    senderEmail: string,
    language?: string,
  ) {
    const copy = ackCopies[normalizeEmailLanguage(language)];
    const firstName = escapeHtml(senderName.split(' ')[0] || senderName);

    const html = `
<!DOCTYPE html>
<html lang="${copy.lang}">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>${escapeHtml(copy.heading)}</title>
</head>
<body style="margin:0;padding:0;background:#f3e6fb;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f3e6fb" style="background:#f3e6fb;">
    <tr><td align="center" style="padding:24px 10px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" align="center" bgcolor="#f1e3fb" background="cid:contact-thanks-bg" style="width:100%;max-width:600px;background:#f1e3fb url('cid:contact-thanks-bg') center/cover no-repeat;border-radius:4px;">
        <tr><td align="center" style="padding:30px 20px 12px;">
          <img src="cid:bookerello-logo" alt="Boekerello" width="150" style="display:block;margin:0 auto;width:150px;max-width:150px;height:auto;border:0;" />
        </td></tr>
        <tr><td align="center" style="padding:6px 36px 56px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fff8fc" style="width:100%;max-width:480px;background:#fff8fc;background-image:linear-gradient(180deg,#ffffff 0%,#fff3fa 100%);border:1px solid #fbdcec;border-radius:22px;box-shadow:0 10px 28px rgba(196,120,200,.22);">
            <tr><td align="center" style="padding:18px 28px 0;">
              <img src="cid:contact-thanks-illustration" alt="" width="230" style="display:block;margin:0 auto;width:230px;max-width:100%;height:auto;border:0;" />
              <h1 style="margin:10px 0 6px;color:#14173f;font-size:28px;line-height:1.2;font-weight:800;letter-spacing:-.4px;">${escapeHtml(copy.heading)}</h1>
              <p style="margin:0;color:#4a5170;font-size:17px;line-height:1.4;font-weight:600;">${escapeHtml(copy.subheading)}</p>
            </td></tr>
            <tr><td align="left" style="padding:22px 34px 30px;color:#2b2f4a;font-size:14px;line-height:1.55;">
              <p style="margin:0 0 14px;">${copy.greeting} ${firstName},</p>
              <p style="margin:0 0 14px;">${escapeHtml(copy.body)}</p>
              <p style="margin:0 0 18px;">${escapeHtml(copy.urgent)} <a href="mailto:info@boekerello.com" style="color:#e0157a;font-weight:700;text-decoration:none;">info@boekerello.com</a>.</p>
              <p style="margin:0;">${escapeHtml(copy.regards)}<br/><strong style="color:#e0157a;">${escapeHtml(copy.team)}</strong></p>
            </td></tr>
          </table>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

    await this.emailService.sendEmail({
      to: senderEmail,
      subject: copy.subject,
      html,
      attachments: [
        {
          filename: 'bookerello-logo.png',
          path: join(__dirname, '../../assets/email/bookerello-logo.png'),
          cid: 'bookerello-logo',
        },
        {
          filename: 'contact-thanks-bg.jpg',
          path: join(__dirname, '../../assets/email/contact-thanks-bg.jpg'),
          cid: 'contact-thanks-bg',
        },
        {
          filename: 'contact-thanks-illustration.png',
          path: join(__dirname, '../../assets/email/contact-thanks-illustration.png'),
          cid: 'contact-thanks-illustration',
        },
      ],
    });
  }
}

const ackCopies = {
  en: {
    lang: 'en',
    subject: 'We have received your message! — Boekerello',
    heading: 'Thank You for Reaching Out!',
    subheading: "We’ve received your message.",
    greeting: 'Hi',
    body: 'We have received your message and our team will get back to you as soon as possible.',
    urgent:
      'If you have any urgent questions, you can also reply to this email or reach us directly at',
    regards: 'Kind regards,',
    team: 'The Boekerello Team',
  },
  nl: {
    lang: 'nl',
    subject: 'We hebben je bericht ontvangen! — Boekerello',
    heading: 'Bedankt voor je bericht!',
    subheading: 'We hebben je bericht ontvangen.',
    greeting: 'Hoi',
    body: 'We hebben je bericht ontvangen en ons team neemt zo snel mogelijk contact met je op.',
    urgent:
      'Heb je dringende vragen? Je kunt ook op deze e-mail reageren of rechtstreeks contact met ons opnemen via',
    regards: 'Met vriendelijke groet,',
    team: 'Het Boekerello Team',
  },
  fr: {
    lang: 'fr',
    subject: 'Nous avons bien reçu votre message ! — Boekerello',
    heading: 'Merci de nous avoir contactés !',
    subheading: 'Nous avons bien reçu votre message.',
    greeting: 'Bonjour',
    body: 'Nous avons bien reçu votre message et notre équipe vous répondra dès que possible.',
    urgent:
      'Si vous avez des questions urgentes, vous pouvez également répondre à cet e-mail ou nous contacter directement à l’adresse',
    regards: 'Cordialement,',
    team: 'L’équipe Boekerello',
  },
} as const;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
