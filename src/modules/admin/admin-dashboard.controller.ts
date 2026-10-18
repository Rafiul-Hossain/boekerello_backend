import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator';
import { RoleType } from '../../common/enums/role.enum';
import { AdminDashboardService } from './admin-dashboard.service';

@ApiTags('Admin - Dashboard')
@ApiBearerAuth('access-token')
@Roles(RoleType.ADMIN)
@Controller('admin/dashboard')
export class AdminDashboardController {
  constructor(private readonly dashboardService: AdminDashboardService) {}

  @Get('cards')
  @ApiOperation({ summary: 'All 6 dashboard summary cards in one call' })
  async getCards() {
    const data = await this.dashboardService.getCards();
    return { message: 'Dashboard cards fetched successfully', data };
  }

  @Get('overview-graph')
  @ApiOperation({ summary: 'Monthly Generation vs Printing revenue graph' })
  async getGraph(@Query('year') year?: number) {
    const data = await this.dashboardService.getOverviewGraph(
      year ? Number(year) : undefined,
    );
    return { message: 'Overview graph fetched successfully', data };
  }
}
