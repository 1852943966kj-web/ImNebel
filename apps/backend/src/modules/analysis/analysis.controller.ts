import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { AdminGuard } from "../../common/guards/admin.guard";
import { AnalysisService } from "./analysis.service";
import { CreateAnalysisTableDto } from "./dto/create-analysis-table.dto";
import { QueryAnalysisTablesDto } from "./dto/query-analysis-tables.dto";
import { UpdateAnalysisTableDto } from "./dto/update-analysis-table.dto";

@UseGuards(JwtAuthGuard, AdminGuard)
@Controller("api/admin/analysis-tables")
export class AnalysisController {
  constructor(private readonly analysisService: AnalysisService) {}

  @Get()
  getAnalysisTables(@Query() query: QueryAnalysisTablesDto) {
    return this.analysisService.getAnalysisTables(query);
  }

  @Get(":id")
  getAnalysisTable(@Param("id") id: string) {
    return this.analysisService.getAnalysisTable(id);
  }

  @Post()
  createAnalysisTable(@Body() payload: CreateAnalysisTableDto) {
    return this.analysisService.createAnalysisTable(payload);
  }

  @Put(":id")
  updateAnalysisTable(
    @Param("id") id: string,
    @Body() payload: UpdateAnalysisTableDto
  ) {
    return this.analysisService.updateAnalysisTable(id, payload);
  }

  @Delete(":id")
  deleteAnalysisTable(@Param("id") id: string) {
    return this.analysisService.deleteAnalysisTable(id);
  }

  @Post(":id/preview")
  previewAnalysisTable(
    @Param("id") id: string,
    @Body() body: any
  ) {
    return this.analysisService.previewAnalysisTable(id, body);
  }

  @Get(":id/fields")
  getAnalysisFields(@Param("id") id: string) {
    return this.analysisService.getAnalysisFields(id);
  }

  @Post(":id/query")
  queryAnalysisData(
    @Param("id") id: string,
    @Body() payload: any
  ) {
    return this.analysisService.queryAnalysisData(id, payload);
  }

  @Post(":id/validate-expression")
  validateExpression(
    @Param("id") id: string,
    @Body() payload: { expression: string; tableName?: string; datasetId?: string }
  ) {
    return this.analysisService.validateExpression(id, payload);
  }
}
