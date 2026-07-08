import 'reflect-metadata';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { PageQueryDto } from './page-query.dto';
import { QueryDataSourcesDto } from '../../modules/data/dto/query-data-sources.dto';
import { QueryDatasetsDto } from '../../modules/data/dto/query-datasets.dto';
import { QueryDashboardsDto } from '../../modules/dashboard/dto/query-dashboards.dto';
import { QueryAnalysisTablesDto } from '../../modules/analysis/dto/query-analysis-tables.dto';
import { QueryAuditLogDto } from '../../modules/audit/dto/query-audit-log.dto';
import { QueryUsersDto } from '../../modules/org/dto/query-users.dto';

describe('paginated query DTOs', () => {
  const dtoTypes = [
    PageQueryDto,
    QueryDataSourcesDto,
    QueryDatasetsDto,
    QueryDashboardsDto,
    QueryAnalysisTablesDto,
    QueryAuditLogDto,
    QueryUsersDto,
  ];

  it.each(dtoTypes)('%p accepts larger pageSize values so option lists do not trigger global error toasts', async (DtoType) => {
    const dto = plainToInstance(DtoType, { pageNo: '1', pageSize: '200' });

    const errors = await validate(dto as object);

    expect(errors.some((error) => error.property === 'pageSize')).toBe(false);
  });
});
