import { Controller, Get, Patch, Param, Query, Body } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator';
import { RoleType } from '../../common/enums/role.enum';
import { AdminUserService } from './admin-user.service';
import { UpdateUserStatusDto } from './dto/update-user-status.dto';

@ApiTags('Admin - Users')
@ApiBearerAuth('access-token')
@Roles(RoleType.ADMIN)
@Controller('admin/users')
export class AdminUserController {
  constructor(private readonly adminUserService: AdminUserService) {}

  @Get()
  @ApiOperation({ summary: 'Users table — search + pagination' })
  async findAll(
    @Query('search') search?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    const pageNum = page ? Number(page) : 1;
    const limitNum = limit ? Number(limit) : 9;
    const data = await this.adminUserService.findAll(search, pageNum, limitNum);
    return {
      message: 'Users fetched successfully',
      meta: data.meta,
      data: {
        rows: data.rows,
        meta: data.meta,
        paginationInfo: data.meta,
      },
    };
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Single user detail — cards + books + order history',
  })
  async findOne(@Param('id') id: string) {
    const data = await this.adminUserService.findOne(id);
    return { message: 'User details fetched successfully', data };
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Activate or suspend a user' })
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateUserStatusDto,
  ) {
    const data = await this.adminUserService.updateStatus(id, dto.status);
    return { message: 'User status updated successfully', data };
  }
}
