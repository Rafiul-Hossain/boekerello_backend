import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BookController } from './book.controller';
import { BookService } from './book.service';
import { Book, BookSchema } from './schemas/book.schema';
import { CloudinaryModule } from '../../infrastructure/cloudinary/cloudinary.module';
import { User, UserSchema } from '../auth/schemas/user.schema';
import {
  PrintOrder,
  PrintOrderSchema,
} from '../print-order/schemas/print-order.schema';
import { PaymentsModule } from '../payments/payments.module';
import { PdfGenerationService } from './pdf-generation.service';
import { EmailModule } from '../../infrastructure/email/email.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Book.name, schema: BookSchema },
      { name: User.name, schema: UserSchema },
      { name: PrintOrder.name, schema: PrintOrderSchema },
    ]),
    CloudinaryModule,
    forwardRef(() => PaymentsModule),
    EmailModule,
  ],
  controllers: [BookController],
  providers: [BookService, PdfGenerationService],
  exports: [BookService],
})
export class BookModule {}
