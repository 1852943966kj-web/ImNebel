import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { AdminGuard } from '../../common/guards/admin.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AiHtmlAssetService } from './ai-html-asset.service';
import { AiHtmlEditSessionService } from './ai-html-edit-session.service';
import { AiHtmlLocalPatchTaskService } from './ai-html-local-patch-task.service';
import { AiHtmlMockPreviewService } from './ai-html-mock-preview.service';
import { PromoteAiHtmlCandidateDto } from './dto/ai-html-asset.dto';
import { CreateAiHtmlLocalPatchTaskDto } from './dto/ai-html-local-patch.dto';

@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('api/admin')
export class AiHtmlAssetController {
  constructor(
    private readonly assetService: AiHtmlAssetService,
    private readonly mockPreviewService: AiHtmlMockPreviewService,
    private readonly editSessionService: AiHtmlEditSessionService,
    private readonly localPatchTaskService: AiHtmlLocalPatchTaskService,
  ) {}

  @Post('ai-generation-tasks/:id/promote')
  @RequirePermission('dashboard:create', 'dataset:view')
  promoteCandidate(
    @Param('id') id: string,
    @Body() payload: PromoteAiHtmlCandidateDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.assetService.promoteGenerationTask(id, payload, userId);
  }

  @Get('ai-html-assets/:id')
  @RequirePermission('dashboard:create', 'dataset:view')
  getAsset(@Param('id') id: string, @CurrentUser('userId') userId: string) {
    return this.assetService.getAsset(id, userId);
  }

  @Get('ai-html-assets/:id/edit-session')
  @RequirePermission('dashboard:create', 'dataset:view')
  getEditSession(
    @Param('id') id: string,
    @Query('versionId') versionId: string | undefined,
    @CurrentUser('userId') userId: string,
  ) {
    return this.editSessionService.describe(id, userId, versionId);
  }

  @Post('ai-html-assets/:id/local-patch-tasks')
  @RequirePermission('dashboard:create', 'dataset:view')
  createLocalPatchTask(
    @Param('id') id: string,
    @Body() payload: CreateAiHtmlLocalPatchTaskDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.localPatchTaskService.createTask(id, payload, userId);
  }

  @Get('ai-html-assets/:id/local-patch-tasks/:taskId')
  @RequirePermission('dashboard:create', 'dataset:view')
  getLocalPatchTask(
    @Param('id') id: string,
    @Param('taskId') taskId: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.localPatchTaskService.getTask(id, taskId, userId);
  }

  @Post('ai-html-assets/:id/local-patch-tasks/:taskId/cancel')
  @RequirePermission('dashboard:create', 'dataset:view')
  cancelLocalPatchTask(
    @Param('id') id: string,
    @Param('taskId') taskId: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.localPatchTaskService.cancelTask(id, taskId, userId);
  }

  @Get('ai-html-assets/:id/mock-preview')
  @RequirePermission('dashboard:create', 'dataset:view')
  getMockPreview(
    @Param('id') id: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.mockPreviewService.describe(id, userId);
  }

  @Post('ai-html-assets/:id/mock-preview/queries/:queryId')
  @HttpCode(200)
  @RequirePermission('dashboard:create', 'dataset:view')
  queryMockPreview(
    @Param('id') id: string,
    @Param('queryId') queryId: string,
    @Body() payload: unknown,
    @CurrentUser('userId') userId: string,
  ) {
    return this.mockPreviewService.query(id, queryId, payload, userId);
  }
}
