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
    const bookUrl = `${frontendUrl}/books/${bookId}`;
    const reviewUrl = `${frontendUrl}/reviews`;

    try {
      await this.transporter.sendMail({
        from: `"Boekerello" <${this.configService.get<string>('email.from')}>`,
        to,
        subject: '🎉 Your personalised storybook is ready!',
        html: this.bookGeneratedTemplate(userName, bookTitle, bookUrl, reviewUrl),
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
    const firstName = (userName || 'there').split(' ')[0];
    return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>Your Storybook is Ready!</title>
  <style>
    body{margin:0;padding:0;background:#fdf6f0;font-family:'Segoe UI',Arial,sans-serif}
    .wrap{max-width:600px;margin:40px auto;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08)}
    .hero{background:linear-gradient(135deg,#f9a8d4 0%,#fbcfe8 50%,#fde68a 100%);padding:48px 32px;text-align:center}
    .hero-emoji{font-size:64px;display:block;margin-bottom:12px}
    .hero h1{margin:0;font-size:28px;color:#7c3d6e;font-weight:800;line-height:1.3}
    .body{padding:36px 40px}
    .body p{margin:0 0 16px;font-size:15px;color:#4a4a4a;line-height:1.7}
    .book-title{background:#fdf2f8;border-left:4px solid #e879a0;border-radius:0 8px 8px 0;padding:14px 20px;margin:20px 0;font-size:16px;font-weight:700;color:#7c3d6e}
    .btn{display:inline-block;background:linear-gradient(135deg,#e879a0,#f472b6);color:#ffffff!important;text-decoration:none;padding:14px 36px;border-radius:50px;font-size:15px;font-weight:700;margin:8px 4px;box-shadow:0 4px 12px rgba(232,121,160,0.4)}
    .btn-outline{display:inline-block;border:2px solid #e879a0;color:#e879a0!important;text-decoration:none;padding:12px 32px;border-radius:50px;font-size:14px;font-weight:600;margin:8px 4px}
    .cta-block{text-align:center;margin:28px 0}
    .divider{height:1px;background:#f3e8ee;margin:28px 0}
    .review-box{background:#fdf6f0;border-radius:12px;padding:24px;text-align:center;margin-top:20px}
    .review-box h3{margin:0 0 8px;color:#7c3d6e;font-size:17px}
    .review-box p{margin:0 0 16px;font-size:14px;color:#6b6b6b}
    .stars{font-size:28px;margin-bottom:12px}
    .footer{background:#fdf2f8;padding:20px 32px;text-align:center}
    .footer p{margin:4px 0;font-size:12px;color:#9ca3af}
    .footer a{color:#e879a0;text-decoration:none}
  </style>
</head>
<body>
<div class="wrap">
  <div class="hero">
    <span class="hero-emoji">📖✨</span>
    <h1>Your personalised storybook<br/>is ready, ${firstName}!</h1>
  </div>
  <div class="body">
    <p>Hi <strong>${firstName}</strong>,</p>
    <p>Great news — your personalised storybook has been created and is waiting for you!</p>
    <div class="book-title">📚 ${bookTitle || 'Your Storybook'}</div>
    <p>Click the button below to view, read, and download your book:</p>
    <div class="cta-block">
      <a href="${bookUrl}" class="btn">View My Book →</a>
    </div>
    <div class="divider"></div>
    <div class="review-box">
      <div class="stars">⭐⭐⭐⭐⭐</div>
      <h3>Did you love your book?</h3>
      <p>Help other families discover Boekerello by sharing your experience. It only takes a minute!</p>
      <a href="${reviewUrl}" class="btn-outline">Share My Review</a>
    </div>
    <div class="divider"></div>
    <p style="font-size:13px;color:#9ca3af">If you have any questions or need help, just reply to this email — we are happy to assist.</p>
  </div>
  <div class="footer">
    <p><strong style="color:#e879a0">Boekerello</strong> — Personalised storybooks for every family</p>
    <p>© ${new Date().getFullYear()} Boekerello. All rights reserved.</p>
    <p><a href="https://boekerello.com">boekerello.com</a></p>
  </div>
</div>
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
