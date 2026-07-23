import { Controller, Get, UseGuards } from '@nestjs/common';
import { AdminGuard } from '../../common/guards/admin.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { WorkspaceService } from './workspace.service';

@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('api/admin/workspace')
export class WorkspaceController {
  constructor(private readonly workspaceService: WorkspaceService) {}

  @Get('summary')
  getSummary() {
    return this.workspaceService.getSummary();
  }
}
