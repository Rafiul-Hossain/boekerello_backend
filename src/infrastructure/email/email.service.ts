import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { Transporter } from 'nodemailer';
import { join } from 'path';

@Injectable()
export class EmailService implements OnModuleInit {
  private transporter: Transporter;
  private readonly logger = new Logger(EmailService.name);

  constructor(private readonly configService: ConfigService) {}

  onModuleInit() {
    const port = this.configService.get<number>('email.port', 587);
    this.transporter = nodemailer.createTransport({
      host: this.configService.get<string>('email.host'),
      port,
      secure: port === 465,
      auth: {
        user: this.configService.get<string>('email.address'),
        pass: this.configService.get<string>('email.pass'),
      },
    });
  }

  async sendBookGeneratedEmail(
    to: string,
    userName: string,
    bookTitle: string,
    bookId: string,
  ): Promise<void> {
    const frontendUrl =
      this.configService.get<string>('FRONTEND_URL') ||
      'https://boekerello.com';
    const bookUrl = `${frontendUrl}/story-books/book-details/${bookId}`;
    const reviewUrl = `${frontendUrl}/reviews`;

    try {
      await this.transporter.sendMail({
        from: `"Boekerello" <${this.configService.get<string>('email.from')}>`,
        to,
        subject: '🎉 Your personalised storybook is ready!',
        html: this.bookGeneratedTemplate(userName, bookTitle, bookUrl, reviewUrl),
        attachments: [
          {
            filename: 'bookerello-logo.png',
            path: join(__dirname, '../../assets/email/bookerello-logo.png'),
            cid: 'bookerello-logo',
          },
          {
            filename: 'book-generated-hero-v2.png',
            path: join(__dirname, '../../assets/email/book-generated-hero-v2.png'),
            cid: 'book-generated-hero-v2',
          },
        ],
      });
    } catch (error) {
      this.logger.error('Failed to send book generated email', error);
      throw error;
    }
  }

  async sendOtpEmail(to: string, otp: string): Promise<void> {
    try {
      await this.transporter.sendMail({
        from: `"Boekerello" <${this.configService.get<string>('email.from')}>`,
        to,
        subject: 'Password Reset OTP',
        html: this.otpTemplate(otp),
        attachments: [
          {
            filename: 'bookerello-logo.png',
            path: join(__dirname, '../../assets/email/bookerello-logo.png'),
            cid: 'bookerello-logo',
          },
          {
            filename: 'reset-password-email-hero.png',
            path: join(
              __dirname,
              '../../assets/email/reset-password-email-hero.png',
            ),
            cid: 'reset-password-email-hero',
          },
        ],
      });
    } catch (error) {
      this.logger.error('Failed to send OTP email', error);
      throw error;
    }
  }

  async sendEmail(options: {
    to: string;
    subject: string;
    html: string;
  }): Promise<void> {
    try {
      await this.transporter.sendMail({
        from: `"App" <${this.configService.get<string>('email.from')}>`,
        ...options,
      });
    } catch (error) {
      this.logger.error('Failed to send email', error);
      throw error;
    }
  }

  private bookGeneratedTemplate(
    userName: string,
    bookTitle: string,
    bookUrl: string,
    reviewUrl: string,
  ): string {
    const escapeHtml = (value: string) =>
      value.replace(/[&<>'"]/g, (character) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          "'": '&#39;',
          '"': '&quot;',
        })[character] || character,
      );
    const firstName = escapeHtml((userName || 'there').split(' ')[0]);
    const safeBookTitle = escapeHtml(bookTitle || 'Your Storybook');
    return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>Your Storybook is Ready!</title>
  <style>
    body{margin:0;padding:0;background:#ffffff;color:#1a2748;font-family:Arial,Helvetica,sans-serif}
    table{border-spacing:0;border-collapse:collapse}
    .wrap{width:100%;max-width:560px;margin:0 auto;background:#fffdfb;border:1px solid #f1e4e0}
    .hero{position:relative;overflow:hidden;padding:16px 24px 0;text-align:center;background:#fffdfb}
    .brand{display:block;width:158px;height:auto;margin:0 auto 2px}
    .hero-art{display:block;width:100%;max-width:330px;height:auto;margin:0 auto -15px}
    .body{padding:0 40px 25px}
    h1{margin:0;text-align:center;color:#14254b;font-size:30px;font-weight:800;line-height:1.12;letter-spacing:-.4px}
    .intro{margin:17px 0 0;font-size:14px;line-height:1.52;color:#202d4a}
    .book-title{margin:17px 0 10px;padding:11px 15px;border-left:4px solid #f68aa7;border-radius:0 10px 10px 0;background:#fff0f4;color:#52224d;font-size:15px;font-weight:700;line-height:1.35}
    .details{margin:0;font-size:13px;line-height:1.5;color:#202d4a}
    .cta{text-align:center;padding:15px 0 10px}
    .btn{display:block;box-sizing:border-box;width:100%;max-width:255px;margin:0 auto 9px;padding:11px 18px;border-radius:28px;background:#ec3678;color:#ffffff!important;font-size:15px;font-weight:700;line-height:1.15;text-align:center;text-decoration:none;box-shadow:0 4px 10px rgba(236,54,120,.2)}
    .review{margin:7px 0 19px;padding:18px 16px;border-radius:16px;background:#fff7f1;text-align:center}
    .stars{margin:0 0 3px;color:#ffbf18;font-size:23px;letter-spacing:1px;line-height:1}
    .review h2{margin:3px 0 6px;color:#452142;font-size:17px;line-height:1.2}
    .review p{margin:0 auto 12px;max-width:390px;color:#313957;font-size:12px;line-height:1.45}
    .review-btn{display:inline-block;padding:8px 22px;border:1.5px solid #ec3678;border-radius:24px;color:#dd2e70!important;font-size:12px;font-weight:700;text-decoration:none}
    .help{margin:0;padding:0 0 17px;border-bottom:1px solid #f2e6e1;color:#657086;font-size:10px;line-height:1.55;text-align:center}
    .footer{padding:16px 26px 18px;background:#fff0f4;color:#6e7083;font-size:9px;line-height:1.6;text-align:center}
    .footer p{margin:0}
    .footer strong,.footer a{color:#df3474;text-decoration:none}
    @media only screen and (max-width:480px){.hero{padding:14px 14px 0}.brand{width:142px}.hero-art{max-width:300px}.body{padding:0 22px 22px}h1{font-size:26px}.intro{font-size:14px}.book-title{font-size:14px}.btn{font-size:15px}.review{padding:17px 13px}}
  </style>
</head>
<body>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:24px 10px">
    <table role="presentation" class="wrap" width="560" cellpadding="0" cellspacing="0" border="0">
      <tr><td class="hero">
        <img class="brand" src="cid:bookerello-logo" alt="Boekerello" />
        <img class="hero-art" src="cid:book-generated-hero-v2" alt="A magical storybook launching a rocket" />
      </td></tr>
      <tr><td class="body">
        <h1>Your personalised<br/>storybook is ready, ${firstName}!</h1>
        <p class="intro">Hi ${firstName},<br/><br/>Great news — your personalised storybook has been created and is waiting for you!</p>
        <div class="book-title">📚 &nbsp;${safeBookTitle}</div>
        <p class="details">Click the button below to view, read, and download your book:</p>
        <div class="cta">
          <a href="${bookUrl}" class="btn">View My Book&nbsp; →</a>
          <a href="${bookUrl}" class="btn">Download My Book&nbsp; ↓</a>
        </div>
        <div class="review">
          <div class="stars">★★★★★</div>
          <h2>Did you love your book?</h2>
          <p>Help other families discover Boekerello by sharing your experience. It only takes a minute!</p>
          <a href="${reviewUrl}" class="review-btn">Share My Review</a>
        </div>
        <p class="help">If you have any questions or need help, just reply to this email — we are happy to assist.</p>
      </td></tr>
      <tr><td class="footer">
        <p><strong>Boekerello</strong> — Personalised storybooks for every family</p>
        <p>© ${new Date().getFullYear()} Boekerello. All rights reserved.</p>
        <p><a href="https://boekerello.com">boekerello.com</a></p>
      </td></tr>
    </table>
  </td></tr></table>
</body>
</html>`;
  }

  private otpTemplate(otp: string): string {
    return `
      <!DOCTYPE html><html><head><meta charset="UTF-8"/>
      <style>
        body{font-family:Arial,Helvetica,sans-serif;background:#fbf8f6;margin:0;padding:24px 12px;color:#4a2358}
        .container{max-width:660px;margin:0 auto;background:#fff;border:1px solid #eee5df;border-radius:18px;overflow:hidden;box-shadow:0 6px 24px rgba(91,43,104,.10)}
        .header{padding:22px 32px 4px;text-align:center;background:#fff}
        .brand{width:250px;max-width:76%;height:auto;display:block;margin:0 auto}
        .art-table,.title-table{width:100%;border-collapse:collapse;border-spacing:0}
        .hero-cell{padding:0;text-align:center}
        .hero{width:100%;max-width:620px;height:auto;display:block;margin:0 auto}
        .star{color:#ffc21e;font-size:48px;font-weight:bold;line-height:1}
        .triangle{color:#bd78df;font-size:39px;line-height:1}
        .body{padding:0 36px 34px;text-align:center}
        h1{margin:0;color:#691489;font-size:44px;font-weight:900;line-height:1.1;letter-spacing:-.6px}
        .intro{margin:18px 0 10px;color:#61206f;font-size:18px;line-height:1.55}
        .otp{box-sizing:border-box;width:100%;margin:10px auto 16px;padding:14px 18px;border:2px solid #f5b51b;border-radius:24px;background:#fff9e9;color:#691489;font-size:42px;font-weight:800;letter-spacing:10px;line-height:1.1}
        .expiry{margin:0;color:#61206f;font-size:17px;line-height:1.55}
        .notice{margin:16px 0 0;color:#61206f;font-size:15px;line-height:1.55}
        .footer{padding:23px 24px;background:linear-gradient(105deg,#e7c7f5 0%,#f9e6f1 45%,#ffe1a0 100%);text-align:center;color:#7a5c81;font-size:12px}
        @media only screen and (max-width:480px){body{padding:10px 6px}.header{padding:18px 20px 2px}.body{padding:0 20px 28px}h1{font-size:34px}.intro{font-size:16px}.otp{font-size:32px;letter-spacing:6px}.star{font-size:35px}.triangle{font-size:29px}}
      </style></head>
      <body><div class="container">
        <div class="header"><img class="brand" src="cid:bookerello-logo" alt="Boekerello" /></div>
        <table role="presentation" class="art-table"><tr>
          <td width="10%" align="center" valign="middle"><span class="star">★</span></td>
          <td width="80%" class="hero-cell"><img class="hero" src="cid:reset-password-email-hero" alt="A child and dog enjoying a magical storybook" /></td>
          <td width="10%" align="center" valign="middle"><span class="triangle">▲</span></td>
        </tr></table>
        <div class="body">
          <h1>Password Reset</h1>
          <table role="presentation" class="art-table"><tr>
            <td width="16%" align="center"><span class="triangle">▲</span></td>
            <td width="68%">&nbsp;</td>
            <td width="16%" align="center"><span class="star">★</span></td>
          </tr></table>
          <p class="intro">Your OTP code is:</p>
          <div class="otp">${otp}</div>
          <p class="expiry">This code expires in <strong>15 minutes</strong>.</p>
          <p class="notice">If you did not request this, please ignore this email.</p>
        </div>
        <div class="footer">© ${new Date().getFullYear()} Boekerello. All rights reserved.</div>
      </div></body></html>`;
  }
}
