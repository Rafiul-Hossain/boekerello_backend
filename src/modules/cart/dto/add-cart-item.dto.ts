import { IsMongoId, IsInt, Min } from 'class-validator';

export class AddCartItemDto {
  @IsMongoId()
  bookId: string;

  @IsInt()
  @Min(1)
  quantity: number;
}
