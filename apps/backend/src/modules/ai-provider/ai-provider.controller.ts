import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { AdminGuard } from '../../common/guards/admin.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AiProviderStatus } from '../../database/enums/ai-provider.enums';
import { AiProviderAdminService } from './ai-provider-admin.service';
import {
  CopyAiProviderDto,
  CreateAiProviderDto,
  RotateAiProviderSecretDto,
  SetAiProviderStatusDto,
  UpdateAiProviderDto,
} from './dto/ai-provider.dto';

@UseGuards(JwtAuthGuard, AdminGuard)
@RequirePermission('ai-provider:manage')
@Controller('api/admin')
export class AiProviderController {
  constructor(private readonly adminService: AiProviderAdminService) {}

  @Get('ai-provider-options')
  getOptions() {
    return this.adminService.getOptions();
  }

  @Get('ai-provider-configs')
  listProviders() {
    return this.adminService.listProviders();
  }

  @Get('ai-provider-configs/:id')
  getProvider(@Param('id') id: string) {
    return this.adminService.getProvider(id);
  }

  @Get('ai-provider-configs/:id/health-logs')
  getHealthLogs(@Param('id') id: string) {
    return this.adminService.getHealthLogs(id);
  }

  @Get('ai-provider-configs/:id/audit-logs')
  getAuditLogs(@Param('id') id: string) {
    return this.adminService.getAuditLogs(id);
  }

  @Post('ai-provider-configs')
  createProvider(
    @Body() payload: CreateAiProviderDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.adminService.createProvider(payload, userId);
  }

  @Put('ai-provider-configs/:id')
  updateProvider(
    @Param('id') id: string,
    @Body() payload: UpdateAiProviderDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.adminService.updateProvider(id, payload, userId);
  }

  @Post('ai-provider-configs/:id/copy')
  copyProvider(
    @Param('id') id: string,
    @Body() payload: CopyAiProviderDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.adminService.copyProvider(id, payload, userId);
  }

  @Delete('ai-provider-configs/:id')
  deleteProvider(
    @Param('id') id: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.adminService.deleteProvider(id, userId);
  }

  @Post('ai-provider-configs/:id/test')
  testConnection(
    @Param('id') id: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.adminService.testConnection(id, userId);
  }

  @Post('ai-provider-configs/:id/rotate-secret')
  rotateSecret(
    @Param('id') id: string,
    @Body() payload: RotateAiProviderSecretDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.adminService.rotateSecret(id, payload.apiKey, userId);
  }

  @Patch('ai-provider-configs/:id/status')
  setStatus(
    @Param('id') id: string,
    @Body() payload: SetAiProviderStatusDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.adminService.setStatus(
      id,
      payload.status as AiProviderStatus,
      userId,
    );
  }

  @Post('ai-provider-configs/:id/set-default')
  setDefault(@Param('id') id: string, @CurrentUser('userId') userId: string) {
    return this.adminService.setDefault(id, userId);
  }
}
