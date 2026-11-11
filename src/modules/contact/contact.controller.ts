import {
  Controller,
  Post,
  Get,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Req,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { ContactService } from './contact.service';
import { CreateContactDto } from './dto/create-contact.dto';
import { ContactStatus } from './schemas/contact.schema';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RoleType } from '../../common/enums/role.enum';

@ApiTags('Contact')
@Controller('contact')
export class ContactController {
  constructor(private readonly contactService: ContactService) {}

  @Public()
  @Post()
  @ApiOperation({ summary: 'Submit contact message from public website' })
  create(@Body() dto: CreateContactDto, @Req() req: any) {
    const ip = req?.ip || (req?.headers?.['x-forwarded-for'] as string);
    const userAgent = req?.headers?.['user-agent'];
    return this.contactService.create(dto, { ip, userAgent });
  }

  @Get()
  @Roles(RoleType.ADMIN)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Admin: list all contact messages' })
  findAll(
    @Query('status') status?: ContactStatus,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.contactService.findAll({ status, page, limit });
  }

  @Patch(':id/status')
  @Roles(RoleType.ADMIN)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Admin: update status of contact message' })
  updateStatus(
    @Param('id') id: string,
    @Body('status') status: ContactStatus,
  ) {
    return this.contactService.updateStatus(id, status);
  }

  @Delete(':id')
  @Roles(RoleType.ADMIN)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Admin: delete contact message' })
  delete(@Param('id') id: string) {
    return this.contactService.delete(id);
  }
}
