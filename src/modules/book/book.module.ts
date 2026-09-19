import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BookController } from './book.controller';
import { BookService } from './book.service';
import { Book, BookSchema } from './schemas/book.schema';
import { CloudinaryModule } from '../../infrastructure/cloudinary/cloudinary.module';
import { User, UserSchema } from '../auth/schemas/user.schema'; // NEW

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Book.name, schema: BookSchema },
      { name: User.name, schema: UserSchema }, // NEW — placed here, same array
    ]),
    CloudinaryModule,
  ],
  controllers: [BookController],
  providers: [BookService],
  exports: [BookService],
})
export class BookModule {}