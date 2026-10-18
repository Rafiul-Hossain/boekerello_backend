import { IsMongoId } from 'class-validator';

export class CreateGenerationCheckoutDto {
  @IsMongoId()
  bookId: string;
}
