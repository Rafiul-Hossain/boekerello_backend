import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { CartService } from './cart.service';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AddCartItemDto } from './dto/add-cart-item.dto';
import { UpdateCartItemDto } from './dto/update-cart-item.dto';

@ApiTags('Cart')
@ApiBearerAuth('access-token')
@Controller('cart')
export class CartController {
  constructor(private readonly cartService: CartService) {}

  @Get()
  @ApiOperation({ summary: "Get current user's cart with computed totals" })
  async getCart(@CurrentUser('_id') userId: string) {
    const data = await this.cartService.getCart(userId);
    return { message: 'Cart fetched successfully', data };
  }

  @Post('items')
  @ApiOperation({ summary: 'Add a completed book (hardcopy) to the cart' })
  async addItem(
    @CurrentUser('_id') userId: string,
    @Body() dto: AddCartItemDto,
  ) {
    const data = await this.cartService.addItem(
      userId,
      dto.bookId,
      dto.quantity,
    );
    return { message: 'Item added to cart successfully', data };
  }

  @Patch('items/:itemId')
  @ApiOperation({ summary: 'Update quantity of a cart item' })
  async updateItem(
    @CurrentUser('_id') userId: string,
    @Param('itemId') itemId: string,
    @Body() dto: UpdateCartItemDto,
  ) {
    const data = await this.cartService.updateItemQuantity(
      userId,
      itemId,
      dto.quantity,
    );
    return { message: 'Cart item updated successfully', data };
  }

  @Delete('items/:itemId')
  @ApiOperation({ summary: 'Remove one item from the cart' })
  async removeItem(
    @CurrentUser('_id') userId: string,
    @Param('itemId') itemId: string,
  ) {
    const data = await this.cartService.removeItem(userId, itemId);
    return { message: 'Cart item removed successfully', data };
  }

  @Delete()
  @ApiOperation({ summary: 'Clear the entire cart' })
  async clearCart(@CurrentUser('_id') userId: string) {
    const data = await this.cartService.clearCart(userId);
    return { message: 'Cart cleared successfully', data };
  }
}
