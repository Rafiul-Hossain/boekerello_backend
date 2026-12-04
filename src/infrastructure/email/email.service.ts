import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { Transporter } from 'nodemailer';
import { join } from 'path';

export type EmailLanguage = 'nl' | 'fr' | 'en';

export function normalizeEmailLanguage(lang?: string | null): EmailLanguage {
  if (!lang) return 'nl';
  const clean = lang.trim().toLowerCase();
  if (
    clean === 'nl' ||
    clean === 'dutch' ||
    clean === 'nederlands' ||
    clean.startsWith('nl') ||
    clean.includes('dutch') ||
    clean.includes('nederlands')
  ) {
    return 'nl';
  }
  if (
    clean === 'fr' ||
    clean === 'french' ||
    clean === 'français' ||
    clean === 'francais' ||
    clean.startsWith('fr') ||
    clean.includes('french') ||
    clean.includes('francais')
  ) {
    return 'fr';
  }
  if (
    clean === 'en' ||
    clean === 'english' ||
    clean.startsWith('en') ||
    clean.includes('english')
  ) {
    return 'en';
  }
  return 'nl';
}

const bookGeneratedCopies = {
  nl: {
    subject: '🎉 Je persoonlijke verhalenboek is klaar!',
    title: 'Je persoonlijke<br/>verhalenboek is klaar, {name}!',
    intro: 'Hoi {name},<br/><br/>Goed nieuws — je gepersonaliseerde verhalenboek is gemaakt en staat voor je klaar!',
    bookLabel: 'Jouw verhalenboek',
    details: 'Klik op de onderstaande knop om je boek te bekijken, te lezen en te downloaden:',
    viewBtn: 'Bekijk mijn boek&nbsp; →',
    downloadBtn: 'Download mijn boek&nbsp; ↓',
    reviewTitle: 'Vond je het boek leuk?',
    reviewDesc: 'Help andere gezinnen Boekerello te ontdekken door je ervaring te delen. Het kost maar één minuut!',
    reviewBtn: 'Deel mijn review',
    help: 'Heb je vragen of hulp nodig? Beantwoord gewoon deze e-mail — we helpen je graag.',
    footerTagline: 'Gepersonaliseerde verhalenboeken voor elk gezin',
    rightsReserved: 'Alle rechten voorbehouden.',
    defaultName: 'daar',
  },
  fr: {
    subject: '🎉 Votre livre personnalisé est prêt !',
    title: 'Votre livre personnalisé<br/>est prêt, {name} !',
    intro: 'Bonjour {name},<br/><br/>Bonne nouvelle — votre livre personnalisé a été créé et vous attend !',
    bookLabel: 'Votre livre d’histoires',
    details: 'Cliquez sur le bouton ci-dessous pour voir, lire et télécharger votre livre :',
    viewBtn: 'Voir mon livre&nbsp; →',
    downloadBtn: 'Télécharger mon livre&nbsp; ↓',
    reviewTitle: 'Avez-vous aimé votre livre ?',
    reviewDesc: 'Aidez d’autres familles à découvrir Boekerello en partageant votre expérience. Cela ne prend qu’une minute !',
    reviewBtn: 'Partager mon avis',
    help: 'Si vous avez des questions ou besoin d’aide, répondez simplement à cet e-mail — nous vous aiderons avec plaisir.',
    footerTagline: 'Livres d’histoires personnalisés pour chaque famille',
    rightsReserved: 'Tous droits réservés.',
    defaultName: 'à vous',
  },
  en: {
    subject: '🎉 Your personalised storybook is ready!',
    title: 'Your personalised<br/>storybook is ready, {name}!',
    intro: 'Hi {name},<br/><br/>Great news — your personalised storybook has been created and is waiting for you!',
    bookLabel: 'Your storybook',
    details: 'Click the button below to view, read, and download your book:',
    viewBtn: 'View My Book&nbsp; →',
    downloadBtn: 'Download My Book&nbsp; ↓',
    reviewTitle: 'Did you love your book?',
    reviewDesc: 'Help other families discover Boekerello by sharing your experience. It only takes a minute!',
    reviewBtn: 'Share My Review',
    help: 'If you have any questions or need help, just reply to this email — we are happy to assist.',
    footerTagline: 'Personalised storybooks for every family',
    rightsReserved: 'All rights reserved.',
    defaultName: 'there',
  },
} as const;

const hardcopyOrderCopies = {
  nl: {
    greeting: 'Hoi',
    defaultName: 'daar',
    orderInfoHeading: 'Bestelgegevens',
    orderReference: 'Bestelnummer',
    book: 'Boek',
    quantity: 'Aantal',
    paymentStatus: 'Betalingsstatus',
    totalPaid: 'Totaal betaald',
    trackingNumber: 'Track & Trace-code',
    trackingLink: 'Trackinglink',
    trackPackage: 'Volg je pakket',
    viewOrderStatus: 'Bekijk bestelstatus',
    footerBrand: 'Boekerello — Gepersonaliseerde verhalenboeken voor elk gezin',
    footerHelp: 'Hulp nodig? Beantwoord deze e-mail en we helpen je graag verder.',
    confirmation: {
      subject: '✅ Je Boekerello hardcover bestelling is bevestigd',
      badge: 'Hardcover bestelling bevestigd',
      heading: 'Je betaling voor het hardcover boek is geslaagd!',
      description: 'Bedankt! We hebben je betaling ontvangen en maken je persoonlijke boek klaar voor druk.',
      statusLabel: 'Betaald · Wordt voorbereid voor druk',
      notice: 'We sturen je opnieuw een e-mail zodra je boek onderweg is.',
    },
    PRINTING: {
      subject: '🖨️ Update: je Boekerello boek wordt gedrukt',
      badge: 'Bestelupdate',
      heading: 'Je hardcover boek wordt gedrukt!',
      description: 'Je bestelling is nu bij ons drukteam en wordt zorgvuldig klaargemaakt.',
      statusLabel: 'Drukken in uitvoering',
      notice: 'We sturen je opnieuw een e-mail zodra je bestelling is verzonden.',
    },
    SHIPPED: {
      subject: '📦 Je Boekerello hardcover bestelling is onderweg',
      badge: 'Bestelling verzonden',
      heading: 'Je hardcover boek is onderweg!',
      description: 'Goed nieuws — je gepersonaliseerde boek is gedrukt en overgedragen aan de bezorgdienst.',
      statusLabel: 'Verzonden',
      notice: 'Je ontvangt nog een laatste e-mail zodra je bestelling is bezorgd.',
    },
    DELIVERED: {
      subject: '🎉 Je Boekerello hardcover bestelling is bezorgd',
      badge: 'Bestelling bezorgd',
      heading: 'Je hardcover boek is bezorgd!',
      description: 'We hopen dat jullie gezin van elke pagina van het persoonlijke verhalenboek geniet.',
      statusLabel: 'Bezorgd',
      notice: 'Bedankt voor het maken van een magisch verhaal met Boekerello.',
    },
  },
  fr: {
    greeting: 'Bonjour',
    defaultName: 'à vous',
    orderInfoHeading: 'Informations de commande',
    orderReference: 'Référence de commande',
    book: 'Livre',
    quantity: 'Quantité',
    paymentStatus: 'Statut du paiement',
    totalPaid: 'Total payé',
    trackingNumber: 'Numéro de suivi',
    trackingLink: 'Lien de suivi',
    trackPackage: 'Suivre mon colis',
    viewOrderStatus: 'Voir le statut de la commande',
    footerBrand: 'Boekerello — Livres d’histoires personnalisés pour chaque famille',
    footerHelp: 'Besoin d’aide ? Répondez à cet e-mail et nous nous ferons un plaisir de vous aider.',
    confirmation: {
      subject: '✅ Votre commande de livre relié Boekerello est confirmée',
      badge: 'Commande de livre relié confirmée',
      heading: 'Votre paiement pour le livre relié a réussi !',
      description: 'Merci ! Nous avons bien reçu votre paiement et préparons l’impression de votre livre personnalisé.',
      statusLabel: 'Payé · En cours de préparation pour l’impression',
      notice: 'Nous vous enverrons un nouvel e-mail dès que votre livre sera expédié.',
    },
    PRINTING: {
      subject: '🖨️ Mise à jour : votre livre Boekerello est en cours d’impression',
      badge: 'Mise à jour de commande',
      heading: 'Votre livre relié est en cours d’impression !',
      description: 'Votre commande est entre les mains de notre équipe d’impression et est préparée avec soin.',
      statusLabel: 'Impression en cours',
      notice: 'Nous vous enverrons un nouvel e-mail lorsque votre commande sera expédiée.',
    },
    SHIPPED: {
      subject: '📦 Votre commande de livre relié Boekerello est en route',
      badge: 'Commande expédiée',
      heading: 'Votre livre relié est en route !',
      description: 'Bonne nouvelle — votre livre personnalisé a été imprimé et remis au service de livraison.',
      statusLabel: 'Expédié',
      notice: 'Vous recevrez un dernier e-mail lorsque votre commande sera livrée.',
    },
    DELIVERED: {
      subject: '🎉 Votre commande de livre relié Boekerello a été livrée',
      badge: 'Commande livrée',
      heading: 'Votre livre relié a été livré !',
      description: 'Nous espérons que toute la famille appréciera chaque page de votre livre personnalisé.',
      statusLabel: 'Livré',
      notice: 'Merci d’avoir créé une histoire magique avec Boekerello.',
    },
  },
  en: {
    greeting: 'Hi',
    defaultName: 'there',
    orderInfoHeading: 'Order information',
    orderReference: 'Order reference',
    book: 'Book',
    quantity: 'Quantity',
    paymentStatus: 'Payment status',
    totalPaid: 'Total paid',
    trackingNumber: 'Tracking number',
    trackingLink: 'Tracking link',
    trackPackage: 'Track package',
    viewOrderStatus: 'View order status',
    footerBrand: 'Boekerello — Personalised storybooks for every family',
    footerHelp: 'Need help? Reply to this email and we will be happy to assist.',
    confirmation: {
      subject: '✅ Your Boekerello hardcover order is confirmed',
      badge: 'Hardcover Order Confirmed',
      heading: 'Your hardcover payment was successful!',
      description: 'Thank you! We have received your payment and are preparing your personalised book for print.',
      statusLabel: 'Paid · Preparing for print',
      notice: 'We will email you again as soon as your book is on its way.',
    },
    PRINTING: {
      subject: '🖨️ Update: your Boekerello book is being printed',
      badge: 'Order Update',
      heading: 'Your hardcover book is being printed!',
      description: 'Your order is now with our print team and is being carefully prepared.',
      statusLabel: 'Printing in progress',
      notice: 'We will email you again when your order has been shipped.',
    },
    SHIPPED: {
      subject: '📦 Your Boekerello hardcover order is on its way',
      badge: 'Order Shipped',
      heading: 'Your hardcover book is on its way!',
      description: 'Great news — your personalised book has been printed and handed to the delivery service.',
      statusLabel: 'Shipped',
      notice: 'You will receive one final email when your order is delivered.',
    },
    DELIVERED: {
      subject: '🎉 Your Boekerello hardcover order has been delivered',
      badge: 'Order Delivered',
      heading: 'Your hardcover book has been delivered!',
      description: 'We hope your family enjoys every page of your personalised storybook.',
      statusLabel: 'Delivered',
      notice: 'Thank you for creating a magical story with Boekerello.',
    },
  },
} as const;

const otpCopies = {
  nl: {
    subject: 'Wachtwoord herstellen code',
    title: 'Wachtwoord herstellen',
    intro: 'Je verificatiecode (OTP) is:',
    expiry: 'Deze code verloopt over <strong>15 minuten</strong>.',
    notice: 'Heb je dit niet aangevraagd? Dan kun je deze e-mail negeren.',
    rightsReserved: 'Alle rechten voorbehouden.',
  },
  fr: {
    subject: 'Code de réinitialisation de mot de passe',
    title: 'Réinitialisation du mot de passe',
    intro: 'Votre code OTP est :',
    expiry: 'Ce code expire dans <strong>15 minutes</strong>.',
    notice: 'Si vous n’avez pas fait cette demande, vous pouvez ignorer cet e-mail.',
    rightsReserved: 'Tous droits réservés.',
  },
  en: {
    subject: 'Password Reset OTP',
    title: 'Password Reset',
    intro: 'Your OTP code is:',
    expiry: 'This code expires in <strong>15 minutes</strong>.',
    notice: 'If you did not request this, please ignore this email.',
    rightsReserved: 'All rights reserved.',
  },
} as const;

type BookGeneratedCopy = (typeof bookGeneratedCopies)[EmailLanguage];
type HardcopyOrderCopy = (typeof hardcopyOrderCopies)[EmailLanguage];
type OtpCopy = (typeof otpCopies)[EmailLanguage];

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
    language?: string,
    downloadToken?: string,
  ): Promise<void> {
    const langKey = normalizeEmailLanguage(language);
    const copy = bookGeneratedCopies[langKey];

    const frontendUrl =
      this.configService.get<string>('app.frontendUrl') ||
      this.configService.get<string>('FRONTEND_URL') ||
      'https://boekerello.com';
    const baseUrl = frontendUrl.replace(/\/+$/, '');
    const bookUrl = `${baseUrl}/story-books/book-details/${bookId}`;
    const downloadUrl = `${baseUrl}/story-books/book-details/${bookId}?download=true${
      downloadToken ? `&dt=${encodeURIComponent(downloadToken)}` : ''
    }`;
    const reviewUrl = `${baseUrl}/reviews`;

    try {
      await this.transporter.sendMail({
        from: `"Boekerello" <${this.configService.get<string>('email.from')}>`,
        to,
        subject: copy.subject,
        html: this.bookGeneratedTemplate({
          userName,
          bookTitle,
          bookUrl,
          downloadUrl,
          reviewUrl,
          copy,
        }),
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

  async sendOtpEmail(to: string, otp: string, language?: string): Promise<void> {
    const langKey = normalizeEmailLanguage(language);
    const copy = otpCopies[langKey];

    try {
      await this.transporter.sendMail({
        from: `"Boekerello" <${this.configService.get<string>('email.from')}>`,
        to,
        subject: copy.subject,
        html: this.otpTemplate(otp, copy),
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

  async sendHardcopyOrderConfirmationEmail(options: {
    to: string;
    userName?: string;
    orderReference: string;
    bookTitle: string;
    quantity: number;
    totalAmount: number;
    trackingNumber?: string;
    trackingUrl?: string;
    language?: string;
  }): Promise<void> {
    await this.sendHardcopyOrderEmail({
      ...options,
      status: 'PRINTING',
      type: 'confirmation',
    });
  }

  async sendHardcopyOrderStatusEmail(options: {
    to: string;
    userName?: string;
    orderReference: string;
    bookTitle: string;
    quantity: number;
    totalAmount: number;
    status: 'PRINTING' | 'SHIPPED' | 'DELIVERED';
    trackingNumber?: string;
    trackingUrl?: string;
    language?: string;
  }): Promise<void> {
    await this.sendHardcopyOrderEmail({ ...options, type: 'status' });
  }

  private async sendHardcopyOrderEmail(options: {
    to: string;
    userName?: string;
    orderReference: string;
    bookTitle: string;
    quantity: number;
    totalAmount: number;
    status: 'PRINTING' | 'SHIPPED' | 'DELIVERED';
    type: 'confirmation' | 'status';
    trackingNumber?: string;
    trackingUrl?: string;
    language?: string;
  }): Promise<void> {
    const langKey = normalizeEmailLanguage(options.language);
    const langCopy = hardcopyOrderCopies[langKey];
    const statusCopy =
      options.type === 'confirmation'
        ? langCopy.confirmation
        : langCopy[options.status];

    try {
      await this.transporter.sendMail({
        from: `"Boekerello" <${this.configService.get<string>('email.from')}>`,
        to: options.to,
        subject: statusCopy.subject,
        html: this.hardcopyOrderTemplate({
          ...options,
          ...statusCopy,
          langCopy,
          orderStatusUrl: this.getHardcopyOrderTrackingUrl(
            options.orderReference,
          ),
          carrierTrackingUrl: options.trackingUrl,
        }),
        attachments: [
          {
            filename: 'bookerello-logo.png',
            path: join(__dirname, '../../assets/email/bookerello-logo.png'),
            cid: 'bookerello-logo',
          },
        ],
      });
    } catch (error) {
      this.logger.error('Failed to send hardcopy order email', error);
      throw error;
    }
  }

  async sendEmail(options: {
    to: string;
    subject: string;
    html: string;
    attachments?: { filename: string; path: string; cid?: string }[];
  }): Promise<void> {
    try {
      await this.transporter.sendMail({
        from: `"Boekerello" <${this.configService.get<string>('email.from')}>`,
        ...options,
      });
    } catch (error) {
      this.logger.error('Failed to send email', error);
      throw error;
    }
  }

  /** Internal notification to the shop owner when a new order is paid. */
  async sendOrderNotificationToShop(options: {
    kind: 'PDF' | 'HARDCOVER';
    rows: [string, string | number | undefined | null][];
  }): Promise<void> {
    const to =
      this.configService.get<string>('CONTACT_EMAIL') ||
      process.env.CONTACT_EMAIL ||
      'info@boekerello.com';
    const esc = (v: unknown) =>
      String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    const subject = options.kind === 'PDF' ? 'PDF order' : 'Hardcover order';
    const rows = options.rows
      .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '')
      .map(
        ([k, v]) =>
          `<tr><td style="padding:8px 12px;border-bottom:1px solid #f0e4e8;color:#7b626e;white-space:nowrap;vertical-align:top;">${esc(k)}</td><td style="padding:8px 12px;border-bottom:1px solid #f0e4e8;color:#222;white-space:pre-line;">${esc(v)}</td></tr>`,
      )
      .join('');
    const html = `<div style="font-family:Arial,sans-serif;background:#f9f6f7;padding:24px;"><div style="max-width:600px;margin:0 auto;background:#fff;border-radius:12px;border:1px solid #f3d4dc;overflow:hidden;"><div style="background:#fbe8ed;padding:18px 24px;"><h2 style="margin:0;color:#632742;font-size:20px;">${esc(subject)}</h2></div><table style="width:100%;border-collapse:collapse;font-size:14px;">${rows}</table></div></div>`;
    await this.sendEmail({ to, subject, html });
  }

  private getHardcopyOrderTrackingUrl(orderReference?: string): string {
    const frontendUrl =
      this.configService.get<string>('app.frontendUrl') ||
      this.configService.get<string>('FRONTEND_URL');
    const baseUrl =
      frontendUrl && frontendUrl !== '*' && /^https?:\/\//.test(frontendUrl)
        ? frontendUrl
        : 'https://boekerello.com';
    const cleanBase = baseUrl.replace(/\/+$/, '');
    if (orderReference && orderReference.trim()) {
      return `${cleanBase}/setting/ordered-book?orderId=${encodeURIComponent(orderReference.trim())}`;
    }
    return `${cleanBase}/setting/ordered-book`;
  }

  private hardcopyOrderTemplate(options: {
    userName?: string;
    orderReference: string;
    bookTitle: string;
    quantity: number;
    totalAmount: number;
    orderStatusUrl: string;
    trackingNumber?: string;
    carrierTrackingUrl?: string;
    badge: string;
    heading: string;
    description: string;
    statusLabel: string;
    notice: string;
    langCopy: HardcopyOrderCopy;
  }): string {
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
    const firstName = escapeHtml(
      (options.userName || options.langCopy.defaultName).split(' ')[0],
    );
    const safeTitle = escapeHtml(options.bookTitle || 'Boekerello Storybook');
    const safeReference = escapeHtml(options.orderReference);
    const safeOrderStatusUrl = escapeHtml(options.orderStatusUrl);
    const rawTrackingNumber = options.trackingNumber?.trim() || '';
    const safeTrackingNumber = rawTrackingNumber
      ? escapeHtml(rawTrackingNumber)
      : '';
    const rawCarrierUrl = options.carrierTrackingUrl?.trim() || '';
    const safeCarrierTrackingUrl =
      rawCarrierUrl && /^https?:\/\//i.test(rawCarrierUrl)
        ? escapeHtml(rawCarrierUrl)
        : '';
    const total = `€${Number(options.totalAmount || 0).toFixed(2)}`;
    const trackingRowsHtml = [
      safeTrackingNumber
        ? `<tr class="row"><td class="label">${options.langCopy.trackingNumber}</td><td class="value">${safeTrackingNumber}</td></tr>`
        : '',
      safeCarrierTrackingUrl
        ? `<tr class="row"><td class="label">${options.langCopy.trackingLink}</td><td class="value"><a href="${safeCarrierTrackingUrl}" target="_blank" rel="noopener noreferrer" style="color:#f22978;font-weight:700;text-decoration:underline;word-break:break-all;">${safeCarrierTrackingUrl}</a></td></tr>`
        : '',
    ].join('');
    const trackButtonHtml = safeCarrierTrackingUrl
      ? `<a href="${safeCarrierTrackingUrl}" target="_blank" rel="noopener noreferrer" class="btn" style="margin:0 6px 8px;">${options.langCopy.trackPackage}</a>`
      : '';

    return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>${escapeHtml(options.heading)}</title>
  <style>
    body{margin:0;padding:0;background:#fff5f8;color:#24345f;font-family:Arial,Helvetica,sans-serif}
    table{border-spacing:0;border-collapse:collapse}
    .wrap{width:100%;max-width:600px;margin:0 auto;background:#fffdfd;border:1px solid #f3d9e4;border-radius:28px;overflow:hidden;box-shadow:0 8px 28px rgba(111,55,102,.09)}
    .hero{padding:20px 28px 18px;text-align:center;background:linear-gradient(135deg,#fff0f6 0%,#fffaf0 58%,#fff1f7 100%)}
    .brand{display:block;width:154px;max-width:154px;height:auto;margin:0 auto 6px;text-align:center}
    .confetti{height:28px;font-size:18px;line-height:1}
    .cyan{color:#44cdeb}.yellow{color:#ffca16}.pink{color:#fa84b4}
    .check{display:inline-block;width:54px;height:54px;line-height:54px;border-radius:17px;background:#e1faec;color:#18ae64;font-size:34px;font-weight:bold;box-shadow:0 3px 0 #c7efd7}
    .badge{display:inline-block;margin:12px 0 0;padding:8px 17px;border-radius:18px;background:#d9f8e5;color:#149a55;font-size:13px;font-weight:700}
    .dot{color:#11b761;font-size:17px;vertical-align:-1px}
    .hero h1{margin:14px 0 7px;color:#1b316a;font-size:28px;letter-spacing:-.5px;line-height:1.15}
    .hero p{max-width:450px;margin:0 auto;color:#53617e;font-size:14px;line-height:1.48}
    .story-art{margin:14px 0 0;color:#f6bd16;font-size:20px;letter-spacing:5px}
    .book-art{display:block;margin:-5px auto 0;font-size:47px;letter-spacing:-9px;line-height:1}
    .body{padding:19px 28px 28px;background:#fffdfd}
    .order-box{border:1px solid #efcfe0;border-radius:16px;overflow:hidden}
    .order-box h2{margin:0;padding:12px 16px;background:#fff6fa;color:#65236d;font-size:13px;text-transform:uppercase;letter-spacing:.2px}
    .row{border-top:1px solid #f3e5ec}
    .label,.value{padding:10px 15px;font-size:13px;line-height:1.35}
    .label{width:40%;color:#626b80;font-weight:700}
    .value{color:#263554;word-break:break-word}
    .paid{color:#129856;font-weight:700}
    .notice{margin:17px 0 19px;padding:14px 15px;border-radius:13px;background:#fff2d8;color:#713f83;font-size:13px;font-weight:700;line-height:1.45;text-align:center}
    .notice-icon{font-size:23px;vertical-align:middle}
    .btn{display:inline-block;padding:13px 25px;border-radius:24px;background:#f22978;color:#ffffff!important;font-size:14px;font-weight:700;text-decoration:none;box-shadow:0 3px 0 #d31c62}
    .footer{padding:17px 24px;background:#fff1f6;color:#757082;font-size:11px;line-height:1.5;text-align:center}
    .footer p{margin:0 0 4px}
    .footer strong{color:#df3474}
    @media only screen and (max-width:480px){
      .hero{padding:15px 16px 16px}.body{padding:16px 14px 22px}.hero h1{font-size:24px}
      .label,.value{padding:9px 10px;font-size:12px}.brand{width:140px}
    }
  </style>
</head>
<body>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;width:100%;">
    <tr><td align="center" style="padding:24px 10px;text-align:center;">
      <table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;width:100%;max-width:600px;background:#fffdfd;border:1px solid #f3d9e4;border-radius:28px;overflow:hidden;">
        <tr><td class="hero" align="center" style="padding:20px 28px 18px;text-align:center;background:linear-gradient(135deg,#fff0f6 0%,#fffaf0 58%,#fff1f7 100%);">
          <center>
            <img class="brand" src="cid:bookerello-logo" alt="Boekerello" width="154" align="center" style="display:block;margin:0 auto 6px;width:154px;max-width:154px;height:auto;border:0;text-align:center;" />
          </center>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="confetti">
            <tr><td align="left" class="cyan">▲</td><td align="center" class="yellow">✦ &nbsp;✦</td><td align="right" class="pink">▲</td></tr>
          </table>
          <div class="check">✓</div><br/>
          <span class="badge"><span class="dot">●</span>&nbsp; ${escapeHtml(options.badge)}</span>
          <h1>${escapeHtml(options.heading)}</h1>
          <p>${options.langCopy.greeting} ${firstName},<br/>${escapeHtml(options.description)}</p>
          <div class="story-art">✦ &nbsp;✦ &nbsp;✦ &nbsp;✦</div>
          <div class="book-art">📖🚀</div>
        </td></tr>
        <tr><td class="body" style="padding:19px 28px 28px;background:#fffdfd;">
          <div class="order-box">
            <h2>${options.langCopy.orderInfoHeading}</h2>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr class="row"><td class="label">${options.langCopy.orderReference}</td><td class="value">${safeReference}</td></tr>
              <tr class="row"><td class="label">${options.langCopy.book}</td><td class="value">${safeTitle}</td></tr>
              <tr class="row"><td class="label">${options.langCopy.quantity}</td><td class="value">${options.quantity}</td></tr>
              <tr class="row"><td class="label">${options.langCopy.paymentStatus}</td><td class="value paid">● ${escapeHtml(options.statusLabel)}</td></tr>
              <tr class="row"><td class="label">${options.langCopy.totalPaid}</td><td class="value">${total}</td></tr>
              ${trackingRowsHtml}
            </table>
          </div>
          <p class="notice"><span class="notice-icon">🚚</span>&nbsp;&nbsp;${escapeHtml(options.notice)}</p>
          <div style="text-align:center;padding-top:6px;">
            ${trackButtonHtml}<a href="${safeOrderStatusUrl}" class="btn" style="margin:0 6px 8px;">${options.langCopy.viewOrderStatus}</a>
          </div>
        </td></tr>
        <tr><td class="footer" align="center" style="padding:17px 24px;background:#fff1f6;color:#757082;font-size:11px;line-height:1.5;text-align:center;">
          <p><strong>Boekerello</strong> — ${options.langCopy.footerBrand}</p>
          <p>${options.langCopy.footerHelp}</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  }

  private bookGeneratedTemplate(options: {
    userName: string;
    bookTitle: string;
    bookUrl: string;
    downloadUrl: string;
    reviewUrl: string;
    copy: BookGeneratedCopy;
  }): string {
    const { userName, bookTitle, bookUrl, downloadUrl, reviewUrl, copy } =
      options;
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
    const firstName = escapeHtml((userName || copy.defaultName).split(' ')[0]);
    const safeBookTitle = escapeHtml(bookTitle || copy.bookLabel);
    const titleWithUser = copy.title.replace('{name}', firstName);
    const introWithUser = copy.intro.replace('{name}', firstName);

    return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>${copy.subject}</title>
  <style>
    body{margin:0;padding:0;background:#ffffff;color:#1a2748;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
    table{border-spacing:0;border-collapse:collapse}
    .wrap{width:100%;max-width:560px;margin:0 auto;background:#fffdfb;border:1px solid #f1e4e0}
    .hero{text-align:center;background:#fffdfb;padding:20px 24px 0}
    .brand{display:block;margin:0 auto 4px;width:158px;max-width:158px;height:auto;text-align:center}
    .hero-art{display:block;margin:0 auto -12px;width:100%;max-width:320px;height:auto;text-align:center}
    .body{padding:0 36px 25px;text-align:center}
    h1{margin:0;text-align:center;color:#14254b;font-size:28px;font-weight:800;line-height:1.15;letter-spacing:-.4px}
    .intro{margin:16px 0 0;font-size:14px;line-height:1.52;color:#202d4a;text-align:left}
    .book-title{margin:16px 0 12px;padding:12px 16px;border-left:4px solid #f68aa7;border-radius:0 10px 10px 0;background:#fff0f4;color:#52224d;font-size:15px;font-weight:700;line-height:1.35;text-align:left}
    .details{margin:0 0 14px;font-size:13px;line-height:1.5;color:#202d4a;text-align:left}
    .cta{text-align:center;padding:10px 0 16px}
    .btn{display:block;box-sizing:border-box;width:100%;max-width:260px;margin:0 auto 10px;padding:12px 18px;border-radius:28px;background:#ec3678;color:#ffffff!important;font-size:15px;font-weight:700;line-height:1.15;text-align:center;text-decoration:none;box-shadow:0 4px 10px rgba(236,54,120,.2)}
    .btn-download{background:#dc2768}
    .review{margin:10px 0 20px;padding:18px 16px;border-radius:16px;background:#fff7f1;text-align:center}
    .stars{margin:0 0 4px;color:#ffbf18;font-size:22px;letter-spacing:2px;line-height:1}
    .review h2{margin:3px 0 6px;color:#452142;font-size:17px;line-height:1.2}
    .review p{margin:0 auto 12px;max-width:390px;color:#313957;font-size:12px;line-height:1.45}
    .review-btn{display:inline-block;padding:9px 24px;border:1.5px solid #ec3678;border-radius:24px;color:#dd2e70!important;font-size:12px;font-weight:700;text-decoration:none}
    .help{margin:0;padding:0 0 16px;border-bottom:1px solid #f2e6e1;color:#657086;font-size:11px;line-height:1.55;text-align:center}
    .footer{padding:16px 26px 18px;background:#fff0f4;color:#6e7083;font-size:10px;line-height:1.6;text-align:center}
    .footer p{margin:0 0 3px}
    .footer strong,.footer a{color:#df3474;text-decoration:none}
    @media only screen and (max-width:480px){
      .hero{padding:16px 16px 0}.brand{width:142px}.hero-art{max-width:280px}
      .body{padding:0 18px 20px}h1{font-size:24px}.intro{font-size:14px}
      .book-title{font-size:14px}.btn{font-size:14px;max-width:100%}
    }
  </style>
</head>
<body>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;width:100%;">
    <tr><td align="center" style="padding:24px 10px;text-align:center;">
      <table role="presentation" class="wrap" width="560" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;width:100%;max-width:560px;background:#fffdfb;border:1px solid #f1e4e0;">
        <tr><td class="hero" align="center" style="text-align:center;padding:20px 24px 0;background:#fffdfb;">
          <center>
            <table role="presentation" align="center" border="0" cellpadding="0" cellspacing="0" style="margin:0 auto;text-align:center;">
              <tr><td align="center" style="text-align:center;padding-bottom:6px;">
                <img class="brand" src="cid:bookerello-logo" alt="Boekerello" width="158" align="center" style="display:block;margin:0 auto;width:158px;max-width:158px;height:auto;text-align:center;border:0;" />
              </td></tr>
              <tr><td align="center" style="text-align:center;">
                <img class="hero-art" src="cid:book-generated-hero-v2" alt="Boekerello" width="320" align="center" style="display:block;margin:0 auto;width:100%;max-width:320px;height:auto;text-align:center;border:0;" />
              </td></tr>
            </table>
          </center>
        </td></tr>
        <tr><td class="body" style="padding:0 36px 25px;">
          <h1>${titleWithUser}</h1>
          <p class="intro">${introWithUser}</p>
          <div class="book-title">📚 &nbsp;${safeBookTitle}</div>
          <p class="details">${copy.details}</p>
          <div class="cta">
            <center>
              <table role="presentation" align="center" border="0" cellpadding="0" cellspacing="0" style="margin:0 auto;width:100%;max-width:260px;">
                <tr><td align="center" style="padding-bottom:10px;">
                  <a href="${bookUrl}" class="btn" style="display:block;margin:0 auto;padding:12px 18px;border-radius:28px;background:#ec3678;color:#ffffff!important;font-size:15px;font-weight:700;text-decoration:none;text-align:center;">${copy.viewBtn}</a>
                </td></tr>
                <tr><td align="center">
                  <a href="${downloadUrl}" class="btn btn-download" style="display:block;margin:0 auto;padding:12px 18px;border-radius:28px;background:#dc2768;color:#ffffff!important;font-size:15px;font-weight:700;text-decoration:none;text-align:center;">${copy.downloadBtn}</a>
                </td></tr>
              </table>
            </center>
          </div>
          <div class="review">
            <div class="stars">★★★★★</div>
            <h2>${copy.reviewTitle}</h2>
            <p>${copy.reviewDesc}</p>
            <a href="${reviewUrl}" class="review-btn">${copy.reviewBtn}</a>
          </div>
          <p class="help">${copy.help}</p>
        </td></tr>
        <tr><td class="footer" align="center" style="padding:16px 26px 18px;background:#fff0f4;color:#6e7083;font-size:10px;line-height:1.6;text-align:center;">
          <p><strong>Boekerello</strong> — ${copy.footerTagline}</p>
          <p>© ${new Date().getFullYear()} Boekerello. ${copy.rightsReserved}</p>
          <p><a href="https://boekerello.com">boekerello.com</a></p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  }

  private otpTemplate(
    otp: string,
    copy: OtpCopy,
  ): string {
    return `
<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<style>
  body{font-family:Arial,Helvetica,sans-serif;background:#fbf8f6;margin:0;padding:24px 12px;color:#4a2358}
  .container{max-width:640px;margin:0 auto;background:#fff;border:1px solid #eee5df;border-radius:18px;overflow:hidden;box-shadow:0 6px 24px rgba(91,43,104,.10)}
  .header{padding:22px 32px 4px;text-align:center;background:#fff}
  .brand{width:220px;max-width:76%;height:auto;display:block;margin:0 auto}
  .art-table{width:100%;border-collapse:collapse;border-spacing:0}
  .hero-cell{padding:0;text-align:center}
  .hero{width:100%;max-width:600px;height:auto;display:block;margin:0 auto}
  .star{color:#ffc21e;font-size:42px;font-weight:bold;line-height:1}
  .triangle{color:#bd78df;font-size:36px;line-height:1}
  .body{padding:0 36px 34px;text-align:center}
  h1{margin:0;color:#691489;font-size:36px;font-weight:900;line-height:1.15;letter-spacing:-.6px}
  .intro{margin:18px 0 10px;color:#61206f;font-size:17px;line-height:1.55}
  .otp{box-sizing:border-box;width:100%;max-width:360px;margin:10px auto 16px;padding:14px 18px;border:2px solid #f5b51b;border-radius:24px;background:#fff9e9;color:#691489;font-size:38px;font-weight:800;letter-spacing:10px;line-height:1.1;text-align:center}
  .expiry{margin:0;color:#61206f;font-size:15px;line-height:1.55}
  .notice{margin:16px 0 0;color:#61206f;font-size:14px;line-height:1.55}
  .footer{padding:20px 24px;background:linear-gradient(105deg,#e7c7f5 0%,#f9e6f1 45%,#ffe1a0 100%);text-align:center;color:#7a5c81;font-size:12px}
  @media only screen and (max-width:480px){
    body{padding:10px 6px}.header{padding:18px 20px 2px}.body{padding:0 20px 28px}
    h1{font-size:28px}.intro{font-size:15px}.otp{font-size:30px;letter-spacing:6px}
  }
</style></head>
<body><div class="container">
  <div class="header" align="center"><img class="brand" src="cid:bookerello-logo" alt="Boekerello" align="center" style="display:block;margin:0 auto;" /></div>
  <table role="presentation" class="art-table"><tr>
    <td width="10%" align="center" valign="middle"><span class="star">★</span></td>
    <td width="80%" class="hero-cell" align="center"><img class="hero" src="cid:reset-password-email-hero" alt="Boekerello" align="center" style="display:block;margin:0 auto;" /></td>
    <td width="10%" align="center" valign="middle"><span class="triangle">▲</span></td>
  </tr></table>
  <div class="body">
    <h1>${copy.title}</h1>
    <p class="intro">${copy.intro}</p>
    <div class="otp">${otp}</div>
    <p class="expiry">${copy.expiry}</p>
    <p class="notice">${copy.notice}</p>
  </div>
  <div class="footer">© ${new Date().getFullYear()} Boekerello. ${copy.rightsReserved}</div>
</div></body></html>`;
  }
}
