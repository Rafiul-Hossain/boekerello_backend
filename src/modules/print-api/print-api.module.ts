import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Book, BookSchema } from '../book/schemas/book.schema';
import { BookModule } from '../book/book.module';
import { PrintOrderModule } from '../print-order/print-order.module';
import { EmailModule } from '../../infrastructure/email/email.module';
import { PrintApiClientService } from './print-api-client.service';
import { PrintPdfService } from './print-pdf.service';
import { PrintApiOrderService } from './print-api-order.service';
import { PrintApiAdminController } from './print-api-admin.controller';
import { PrintApiWebhookController } from './print-api-webhook.controller';
import { PdfGenerationService } from '../book/pdf-generation.service';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: Book.name, schema: BookSchema }]),
    PrintOrderModule, // exports the PrintOrder model
    BookModule, // exports BookService (reuses the existing PDF)
    EmailModule,
  ],
  controllers: [PrintApiAdminController, PrintApiWebhookController],
  providers: [
    PrintApiClientService,
    PrintPdfService,
    PrintApiOrderService,
    PdfGenerationService,
  ],
  exports: [PrintApiOrderService],
})
export class PrintApiModule {}
