import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { AdminGuard } from "../../common/guards/admin.guard";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { RequirePermission } from "../../common/decorators/require-permission.decorator";
import { AnalysisService } from "./analysis.service";
import { CreateAnalysisTableDto } from "./dto/create-analysis-table.dto";
import { QueryAnalysisTablesDto } from "./dto/query-analysis-tables.dto";
import { UpdateAnalysisTableDto } from "./dto/update-analysis-table.dto";

@UseGuards(JwtAuthGuard, AdminGuard)
@Controller("api/admin/analysis-tables")
export class AnalysisController {
  constructor(private readonly analysisService: AnalysisService) {}

  @Get()
  @RequirePermission("dataset:view")
  getAnalysisTables(@Query() query: QueryAnalysisTablesDto) {
    return this.analysisService.getAnalysisTables(query);
  }

  @Get("cache/metrics")
  @RequirePermission("dataset:view")
  getCacheMetrics() {
    return this.analysisService.getCacheMetricsSnapshot();
  }

  @Post("cache/metrics/reset")
  @RequirePermission("dataset:edit")
  resetCacheMetrics() {
    return this.analysisService.resetCacheMetrics();
  }

  @Get(":id/chart-assets")
  @RequirePermission("dataset:view")
  getAnalysisChartAssets(@Param("id") id: string) {
    return this.analysisService.getAnalysisChartAssets(id);
  }

  @Get(":id")
  @RequirePermission("dataset:view")
  getAnalysisTable(@Param("id") id: string) {
    return this.analysisService.getAnalysisTable(id);
  }

  @Post()
  @RequirePermission("dataset:create")
  createAnalysisTable(@Body() payload: CreateAnalysisTableDto) {
    return this.analysisService.createAnalysisTable(payload);
  }

  @Put(":id")
  @RequirePermission("dataset:edit")
  updateAnalysisTable(
    @Param("id") id: string,
    @Body() payload: UpdateAnalysisTableDto
  ) {
    return this.analysisService.updateAnalysisTable(id, payload);
  }

  @Delete(":id")
  @RequirePermission("dataset:delete")
  deleteAnalysisTable(@Param("id") id: string) {
    return this.analysisService.deleteAnalysisTable(id);
  }

  @Post(":id/preview")
  @RequirePermission("dataset:view")
  previewAnalysisTable(
    @Param("id") id: string,
    @Body() body: any,
    @CurrentUser("userId") userId: string
  ) {
    return this.analysisService.previewAnalysisTable(id, { ...(body || {}), userId, accessContext: "adminDesign" });
  }

  @Get(":id/fields")
  @RequirePermission("dataset:view")
  getAnalysisFields(@Param("id") id: string) {
    return this.analysisService.getAnalysisFields(id);
  }

  @Post(":id/query")
  @RequirePermission("dataset:view")
  queryAnalysisData(
    @Param("id") id: string,
    @Body() payload: any,
    @CurrentUser("userId") userId: string
  ) {
    return this.analysisService.queryAnalysisData(id, { ...(payload || {}), userId, accessContext: "adminDesign" });
  }

  @Post(":id/validate-expression")
  @RequirePermission("dataset:edit")
  validateExpression(
    @Param("id") id: string,
    @Body() payload: { expression: string; tableName?: string; datasetId?: string; inputNodeId?: string },
    @CurrentUser("userId") userId: string
  ) {
    return this.analysisService.validateExpression(id, { ...(payload || {}), userId, accessContext: "adminDesign" });
  }
}
