import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AdminDashboardController } from './admin-dashboard.controller';
import { AdminDashboardService } from './admin-dashboard.service';
import { AdminUserController } from './admin-user.controller';
import { AdminUserService } from './admin-user.service';
import { AdminOrderController } from './admin-order.controller';
import { AdminOrderService } from './admin-order.service';
import { User, UserSchema } from '../auth/schemas/user.schema';
import { Book, BookSchema } from '../book/schemas/book.schema';
import { PrintOrderModule } from '../print-order/print-order.module';
import { EmailModule } from '../../infrastructure/email/email.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: Book.name, schema: BookSchema },
    ]),
    PrintOrderModule, // gives access to PrintOrder model via its exported MongooseModule
    EmailModule,
  ],
  controllers: [
    AdminDashboardController,
    AdminUserController,
    AdminOrderController,
  ],
  providers: [AdminDashboardService, AdminUserService, AdminOrderService],
})
export class AdminModule {}
