import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { Book, BookSchema } from '../book/schemas/book.schema';
import { User, UserSchema } from '../auth/schemas/user.schema';
import { BookModule } from '../book/book.module';
import { CartModule } from '../cart/cart.module';
import { PrintOrderModule } from '../print-order/print-order.module';
import { EmailModule } from '../../infrastructure/email/email.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Book.name, schema: BookSchema },
      { name: User.name, schema: UserSchema },
    ]),
    forwardRef(() => BookModule),
    CartModule,
    PrintOrderModule,
    EmailModule,
  ],
  controllers: [PaymentsController],
  providers: [PaymentsService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
