import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { Transporter } from 'nodemailer';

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
        from: `"App" <${this.configService.get<string>('email.from')}>`,
        to,
        subject: 'Password Reset OTP',
        html: this.otpTemplate(otp),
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
        body{font-family:Arial,sans-serif;background:#f4f4f4;margin:0;padding:0}
        .container{max-width:600px;margin:40px auto;background:#fff;border-radius:8px;overflow:hidden}
        .header{background:#4f46e5;padding:24px;text-align:center}
        .header h1{color:#fff;margin:0;font-size:24px}
        .body{padding:32px;text-align:center}
        .otp{font-size:40px;font-weight:bold;color:#4f46e5;letter-spacing:8px;margin:24px 0}
        .footer{text-align:center;padding:16px;font-size:12px;color:#9ca3af}
      </style></head>
      <body><div class="container">
        <div class="header"><h1>Password Reset</h1></div>
        <div class="body">
          <p>Your OTP code is:</p>
          <div class="otp">${otp}</div>
          <p>This code expires in <strong>15 minutes</strong>.</p>
          <p>If you did not request this, please ignore this email.</p>
        </div>
        <div class="footer">© ${new Date().getFullYear()} Your App. All rights reserved.</div>
      </div></body></html>`;
  }
}
