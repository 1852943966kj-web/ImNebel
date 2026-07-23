import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { AdminGuard } from '../../common/guards/admin.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AiGenerationTaskService } from './ai-generation-task.service';
import {
  CreateAiGenerationTaskDto,
  QueryAiGenerationTasksDto,
  RetryAiGenerationTaskDto,
} from './dto/ai-generation.dto';

@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('api/admin')
export class AiGenerationController {
  constructor(private readonly taskService: AiGenerationTaskService) {}

  @Get('ai-generation-provider-options')
  @RequirePermission('dashboard:create', 'dataset:view')
  getProviderOptions() {
    return this.taskService.getProviderOptions();
  }

  @Post('ai-generation-tasks')
  @RequirePermission('dashboard:create', 'dataset:view')
  createTask(
    @Body() payload: CreateAiGenerationTaskDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.taskService.createTask(payload, userId);
  }

  @Get('ai-generation-tasks')
  @RequirePermission('dashboard:create', 'dataset:view')
  listTasks(
    @Query() query: QueryAiGenerationTasksDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.taskService.listTasks(query, userId);
  }

  @Get('ai-generation-tasks/:id')
  @RequirePermission('dashboard:create', 'dataset:view')
  getTask(@Param('id') id: string, @CurrentUser('userId') userId: string) {
    return this.taskService.getTask(id, userId);
  }

  @Post('ai-generation-tasks/:id/cancel')
  @RequirePermission('dashboard:create', 'dataset:view')
  cancelTask(@Param('id') id: string, @CurrentUser('userId') userId: string) {
    return this.taskService.cancelTask(id, userId);
  }

  @Post('ai-generation-tasks/:id/retry')
  @RequirePermission('dashboard:create', 'dataset:view')
  retryTask(
    @Param('id') id: string,
    @Body() payload: RetryAiGenerationTaskDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.taskService.retryTask(id, payload, userId);
  }
}
