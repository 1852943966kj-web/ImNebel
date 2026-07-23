import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { AdminGuard } from '../../common/guards/admin.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import {
  CreateSemanticModelDto,
  CreateSemanticModelVersionDto,
  ReplaceSemanticModelDefinitionDto,
} from './dto/semantic-model.dto';
import { PublishedSemanticModelReaderService } from './published-semantic-model-reader.service';
import { SemanticModelService } from './semantic-model.service';

@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('api/admin')
export class SemanticModelController {
  constructor(
    private readonly semanticModelService: SemanticModelService,
    private readonly publishedReader: PublishedSemanticModelReaderService,
  ) {}

  @Get('semantic-models')
  @RequirePermission('dataset:view')
  getModels() {
    return this.semanticModelService.getModels();
  }

  @Get('semantic-models/:modelId')
  @RequirePermission('dataset:view')
  getModel(@Param('modelId') modelId: string) {
    return this.semanticModelService.getModel(modelId);
  }

  @Post('semantic-models')
  @RequirePermission('dataset:create')
  createModel(
    @Body() payload: CreateSemanticModelDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.semanticModelService.createModel(payload, userId);
  }

  @Post('semantic-models/:modelId/versions')
  @RequirePermission('dataset:edit')
  createDraftVersion(
    @Param('modelId') modelId: string,
    @Body() payload: CreateSemanticModelVersionDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.semanticModelService.createDraftVersion(
      modelId,
      payload,
      userId,
    );
  }

  @Get('semantic-model-versions/:versionId')
  @RequirePermission('dataset:view')
  getVersion(@Param('versionId') versionId: string) {
    return this.semanticModelService.getVersion(versionId);
  }

  @Get('semantic-model-versions/:versionId/published-snapshot')
  @RequirePermission('dataset:view')
  getPublishedVersion(@Param('versionId') versionId: string) {
    return this.publishedReader.getPublishedVersion(versionId);
  }

  @Put('semantic-model-versions/:versionId/definition')
  @RequirePermission('dataset:edit')
  replaceDraftDefinition(
    @Param('versionId') versionId: string,
    @Body() payload: ReplaceSemanticModelDefinitionDto,
    @CurrentUser('userId') userId: string,
  ) {
    const { expectedRevision, ...definition } = payload;
    return this.semanticModelService.replaceDraftDefinition(
      versionId,
      definition,
      userId,
      expectedRevision,
    );
  }

  @Post('semantic-model-versions/:versionId/validate')
  @RequirePermission('dataset:edit')
  validateDraftDefinition(
    @Param('versionId') versionId: string,
    @Body() payload: ReplaceSemanticModelDefinitionDto,
  ) {
    const definition = {
      tables: payload.tables,
      fields: payload.fields,
      relationships: payload.relationships,
      metrics: payload.metrics,
    };
    return this.semanticModelService.validateDraftDefinition(
      versionId,
      definition,
      payload.expectedRevision,
    );
  }

  @Post('semantic-model-versions/:versionId/publish')
  @RequirePermission('dataset:edit')
  publishVersion(
    @Param('versionId') versionId: string,
    @Body() payload: Pick<ReplaceSemanticModelDefinitionDto, 'expectedRevision'>,
    @CurrentUser('userId') userId: string,
  ) {
    return this.semanticModelService.publishVersion(
      versionId,
      userId,
      payload?.expectedRevision,
    );
  }
}
