import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { config } from 'dotenv';
import { resolve } from 'path';

// Load .env from project root
config({ path: resolve(__dirname, '../../../../.env') });

import { DepartmentEntity } from './entities/org/department.entity';
import { UserEntity } from './entities/org/user.entity';
import { RoleEntity } from './entities/org/role.entity';
import { UserRoleRelEntity } from './entities/org/user-role-rel.entity';
import { PermissionEntity } from './entities/auth/permission.entity';
import { RolePermissionRelEntity } from './entities/auth/role-permission-rel.entity';
import { CatalogEntity } from './entities/publish/catalog.entity';
import { CategoryEntity } from './entities/publish/category.entity';
import { DataSourceEntity } from './entities/data/data-source.entity';
import { DatasetEntity } from './entities/data/dataset.entity';
import { DatasetFieldEntity } from './entities/data/dataset-field.entity';
import { AnalysisTableEntity } from './entities/analysis/analysis-table.entity';
import { DashboardEntity } from './entities/dashboard/dashboard.entity';
import { DashboardVersionEntity } from './entities/dashboard/dashboard-version.entity';
import { DashboardPublishEntity } from './entities/publish/dashboard-publish.entity';
import { DashboardScopeRuleEntity } from './entities/publish/dashboard-scope-rule.entity';
import {
  CommonStatus,
  DashboardStatus,
  DatasetStatus,
} from './enums/common.enums';
import { EnvironmentSecretKeyProvider } from '../modules/security/secret-protection/secret-key.provider';
import { SecretProtectionService } from '../modules/security/secret-protection/secret-protection.service';

const SALT_ROUNDS = 10;

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`[Seed] ${name} must be set before running seed`);
  }
  return value;
}

const seedDatabaseUrl = requiredEnv('DATABASE_URL');
const secretProtectionService = new SecretProtectionService(
  new EnvironmentSecretKeyProvider(),
);

function connectionConfigFromUrl(value: string) {
  const parsed = new URL(value);
  return {
    host: parsed.hostname,
    database: parsed.pathname.replace(/^\//, ''),
    port: Number(parsed.port || 5432),
    username: decodeURIComponent(parsed.username),
    ...(parsed.password
      ? { password: decodeURIComponent(parsed.password) }
      : {}),
  };
}

const AppDataSource = new DataSource({
  type: 'postgres',
  url: seedDatabaseUrl,
  entities: [
    DepartmentEntity,
    UserEntity,
    RoleEntity,
    UserRoleRelEntity,
    PermissionEntity,
    RolePermissionRelEntity,
    CatalogEntity,
    CategoryEntity,
    DataSourceEntity,
    DatasetEntity,
    DatasetFieldEntity,
    AnalysisTableEntity,
    DashboardEntity,
    DashboardVersionEntity,
    DashboardPublishEntity,
    DashboardScopeRuleEntity,
  ],
  synchronize: false,
});

async function seed() {
  await AppDataSource.initialize();
  console.log('[Seed] DataSource initialized');

  // ---- Idempotency check: skip if seed data already exists ----
  const userRepo = AppDataSource.getRepository(UserEntity);
  const existingUserCount = await userRepo.count();
  if (existingUserCount > 0) {
    console.log(
      '[Seed] Seed data already exists, skipping. (Found %d existing users)',
      existingUserCount,
    );
    await AppDataSource.destroy();
    return;
  }

  console.log('[Seed] No existing data found, proceeding with seeding...');

  // ---- Clear tables in foreign-key-safe order (dependents first) ----
  await AppDataSource.manager.clear(DashboardScopeRuleEntity);
  await AppDataSource.manager.clear(DashboardPublishEntity);
  await AppDataSource.manager.clear(DashboardVersionEntity);
  await AppDataSource.manager.clear(AnalysisTableEntity);
  await AppDataSource.manager.clear(DashboardEntity);
  await AppDataSource.manager.clear(DatasetFieldEntity);
  await AppDataSource.manager.clear(DatasetEntity);
  await AppDataSource.manager.clear(DataSourceEntity);
  await AppDataSource.manager.clear(CategoryEntity);
  await AppDataSource.manager.clear(CatalogEntity);
  await AppDataSource.manager.clear(RolePermissionRelEntity);
  await AppDataSource.manager.clear(UserRoleRelEntity);
  await AppDataSource.manager.clear(UserEntity);
  await AppDataSource.manager.clear(RoleEntity);
  await AppDataSource.manager.clear(PermissionEntity);
  await AppDataSource.manager.clear(DepartmentEntity);
  console.log('[Seed] Tables cleared');

  // ========================================================================
  // 1. Departments
  // ========================================================================
  const deptRepo = AppDataSource.getRepository(DepartmentEntity);
  const departments = await deptRepo.save([
    deptRepo.create({
      deptCode: 'admin_center',
      deptName: '管理中心',
      status: CommonStatus.ACTIVE,
    }),
    deptRepo.create({
      deptCode: 'sales',
      deptName: '销售部',
      status: CommonStatus.ACTIVE,
    }),
    deptRepo.create({
      deptCode: 'marketing',
      deptName: '市场部',
      status: CommonStatus.ACTIVE,
    }),
    deptRepo.create({
      deptCode: 'finance',
      deptName: '财务中心',
      status: CommonStatus.ACTIVE,
    }),
    deptRepo.create({
      deptCode: 'east_china',
      deptName: '华东区',
      status: CommonStatus.ACTIVE,
    }),
  ]);
  console.log('[Seed] Departments created: %d', departments.length);

  // ========================================================================
  // 2. Roles
  // ========================================================================
  const roleRepo = AppDataSource.getRepository(RoleEntity);
  const roles = await roleRepo.save([
    roleRepo.create({
      roleCode: 'super_admin',
      roleName: '超级管理员',
      roleType: 'system',
      status: CommonStatus.ACTIVE,
    }),
    roleRepo.create({
      roleCode: 'admin',
      roleName: '管理员',
      roleType: 'system',
      status: CommonStatus.ACTIVE,
    }),
    roleRepo.create({
      roleCode: 'builder',
      roleName: '报表制作者',
      roleType: 'system',
      status: CommonStatus.ACTIVE,
    }),
    roleRepo.create({
      roleCode: 'user',
      roleName: '普通用户',
      roleType: 'system',
      status: CommonStatus.ACTIVE,
    }),
  ]);
  console.log('[Seed] Roles created: %d', roles.length);

  const roleMap = new Map<string, RoleEntity>();
  for (const role of roles) {
    roleMap.set(role.roleCode, role);
  }

  // ========================================================================
  // 3. Users
  // ========================================================================
  const userRepo2 = AppDataSource.getRepository(UserEntity);
  const adminPassword = await bcrypt.hash('admin123', SALT_ROUNDS);
  const managerPassword = await bcrypt.hash('manager123', SALT_ROUNDS);
  const builderPassword = await bcrypt.hash('builder123', SALT_ROUNDS);
  const userPassword = await bcrypt.hash('user123', SALT_ROUNDS);

  const users = await userRepo2.save([
    userRepo2.create({
      userCode: 'admin',
      username: '超级管理员',
      passwordHash: adminPassword,
      adminLevel: 'super_admin',
      deptId: departments[0].id,
      status: CommonStatus.ACTIVE,
    }),
    userRepo2.create({
      userCode: 'manager',
      username: '管理员',
      passwordHash: managerPassword,
      adminLevel: 'admin',
      deptId: departments[0].id,
      status: CommonStatus.ACTIVE,
    }),
    userRepo2.create({
      userCode: 'builder',
      username: '报表制作者',
      passwordHash: builderPassword,
      adminLevel: 'builder',
      deptId: departments[1].id,
      status: CommonStatus.ACTIVE,
    }),
    userRepo2.create({
      userCode: 'user_a',
      username: '用户A',
      passwordHash: userPassword,
      adminLevel: 'user',
      deptId: departments[2].id,
      status: CommonStatus.ACTIVE,
    }),
    userRepo2.create({
      userCode: 'user_b',
      username: '用户B',
      passwordHash: userPassword,
      adminLevel: 'user',
      deptId: departments[3].id,
      status: CommonStatus.ACTIVE,
    }),
  ]);
  console.log('[Seed] Users created: %d', users.length);

  const userMap = new Map<string, UserEntity>();
  for (const user of users) {
    userMap.set(user.userCode, user);
  }

  // ========================================================================
  // 4. User-Role Associations
  // ========================================================================
  const userRoleRepo = AppDataSource.getRepository(UserRoleRelEntity);
  await userRoleRepo.save([
    userRoleRepo.create({
      userId: userMap.get('admin')!.id,
      roleId: roleMap.get('super_admin')!.id,
    }),
    userRoleRepo.create({
      userId: userMap.get('manager')!.id,
      roleId: roleMap.get('admin')!.id,
    }),
    userRoleRepo.create({
      userId: userMap.get('builder')!.id,
      roleId: roleMap.get('builder')!.id,
    }),
    userRoleRepo.create({
      userId: userMap.get('user_a')!.id,
      roleId: roleMap.get('user')!.id,
    }),
    userRoleRepo.create({
      userId: userMap.get('user_b')!.id,
      roleId: roleMap.get('user')!.id,
    }),
  ]);
  console.log('[Seed] User-Role associations created');

  // ========================================================================
  // 5. Permissions
  // ========================================================================
  const permRepo = AppDataSource.getRepository(PermissionEntity);
  const permissions = await permRepo.save([
    permRepo.create({
      permissionCode: 'dashboard:view',
      permissionName: '查看仪表板',
      moduleCode: 'dashboard',
      permissionType: 'menu',
      status: CommonStatus.ACTIVE,
    }),
    permRepo.create({
      permissionCode: 'dashboard:create',
      permissionName: '创建仪表板',
      moduleCode: 'dashboard',
      permissionType: 'button',
      status: CommonStatus.ACTIVE,
    }),
    permRepo.create({
      permissionCode: 'dashboard:edit',
      permissionName: '编辑仪表板',
      moduleCode: 'dashboard',
      permissionType: 'button',
      status: CommonStatus.ACTIVE,
    }),
    permRepo.create({
      permissionCode: 'dashboard:delete',
      permissionName: '删除仪表板',
      moduleCode: 'dashboard',
      permissionType: 'button',
      status: CommonStatus.ACTIVE,
    }),
    permRepo.create({
      permissionCode: 'dashboard:publish',
      permissionName: '发布仪表板',
      moduleCode: 'dashboard',
      permissionType: 'button',
      status: CommonStatus.ACTIVE,
    }),
    permRepo.create({
      permissionCode: 'dataset:view',
      permissionName: '查看数据集',
      moduleCode: 'dataset',
      permissionType: 'menu',
      status: CommonStatus.ACTIVE,
    }),
    permRepo.create({
      permissionCode: 'dataset:create',
      permissionName: '创建数据集',
      moduleCode: 'dataset',
      permissionType: 'button',
      status: CommonStatus.ACTIVE,
    }),
    permRepo.create({
      permissionCode: 'dataset:edit',
      permissionName: '编辑数据集',
      moduleCode: 'dataset',
      permissionType: 'button',
      status: CommonStatus.ACTIVE,
    }),
    permRepo.create({
      permissionCode: 'dataset:delete',
      permissionName: '删除数据集',
      moduleCode: 'dataset',
      permissionType: 'button',
      status: CommonStatus.ACTIVE,
    }),
    permRepo.create({
      permissionCode: 'data-source:manage',
      permissionName: '管理数据源',
      moduleCode: 'dataset',
      permissionType: 'menu',
      status: CommonStatus.ACTIVE,
    }),
    permRepo.create({
      permissionCode: 'system:settings',
      permissionName: '系统设置',
      moduleCode: 'system',
      permissionType: 'menu',
      status: CommonStatus.ACTIVE,
    }),
    permRepo.create({
      permissionCode: 'ai-provider:manage',
      permissionName: 'AI API 配置',
      moduleCode: 'system',
      permissionType: 'menu',
      status: CommonStatus.ACTIVE,
    }),
    permRepo.create({
      permissionCode: 'user:manage',
      permissionName: '用户管理',
      moduleCode: 'system',
      permissionType: 'menu',
      status: CommonStatus.ACTIVE,
    }),
    permRepo.create({
      permissionCode: 'role:manage',
      permissionName: '角色管理',
      moduleCode: 'system',
      permissionType: 'menu',
      status: CommonStatus.ACTIVE,
    }),
  ]);
  console.log('[Seed] Permissions created: %d', permissions.length);

  // ========================================================================
  // 6. Role-Permission Associations
  // ========================================================================
  const rolePermRepo = AppDataSource.getRepository(RolePermissionRelEntity);
  const superAdminRole = roleMap.get('super_admin')!;
  const adminRole = roleMap.get('admin')!;
  const builderRole = roleMap.get('builder')!;
  const userRole = roleMap.get('user')!;

  // super_admin: all permissions
  for (const perm of permissions) {
    await rolePermRepo.save(
      rolePermRepo.create({ roleId: superAdminRole.id, permissionId: perm.id }),
    );
  }

  // admin: all dashboard + dataset permissions
  const adminPerms = permissions.filter((p) =>
    [
      'dashboard:view',
      'dashboard:create',
      'dashboard:edit',
      'dashboard:delete',
      'dashboard:publish',
      'dataset:view',
      'dataset:create',
      'dataset:edit',
      'dataset:delete',
      'user:manage',
      'role:manage',
      'ai-provider:manage',
    ].includes(p.permissionCode),
  );
  for (const perm of adminPerms) {
    await rolePermRepo.save(
      rolePermRepo.create({ roleId: adminRole.id, permissionId: perm.id }),
    );
  }

  // builder: dashboard + dataset view/create/edit
  const builderPerms = permissions.filter((p) =>
    [
      'dashboard:view',
      'dashboard:create',
      'dashboard:edit',
      'dataset:view',
      'dataset:create',
      'dataset:edit',
    ].includes(p.permissionCode),
  );
  for (const perm of builderPerms) {
    await rolePermRepo.save(
      rolePermRepo.create({ roleId: builderRole.id, permissionId: perm.id }),
    );
  }

  // user: dashboard + dataset view only
  const userPerms = permissions.filter((p) =>
    ['dashboard:view', 'dataset:view'].includes(p.permissionCode),
  );
  for (const perm of userPerms) {
    await rolePermRepo.save(
      rolePermRepo.create({ roleId: userRole.id, permissionId: perm.id }),
    );
  }
  console.log('[Seed] Role-Permission associations created');

  // ========================================================================
  // 7. Catalogs
  // ========================================================================
  const catalogRepo = AppDataSource.getRepository(CatalogEntity);
  const catalogs = await catalogRepo.save([
    catalogRepo.create({
      catalogCode: 'operations_overview',
      catalogName: '经营看板总览',
      sortNo: 1,
      status: CommonStatus.ACTIVE,
    }),
    catalogRepo.create({
      catalogCode: 'finance_analysis_center',
      catalogName: '财务分析中心',
      sortNo: 2,
      status: CommonStatus.ACTIVE,
    }),
  ]);
  console.log('[Seed] Catalogs created: %d', catalogs.length);

  const catalogMap = new Map<string, CatalogEntity>();
  for (const c of catalogs) {
    catalogMap.set(c.catalogCode, c);
  }

  // ========================================================================
  // 8. Categories
  // ========================================================================
  const categoryRepo = AppDataSource.getRepository(CategoryEntity);
  const categories = await categoryRepo.save([
    categoryRepo.create({
      categoryCode: 'sales_analysis',
      categoryName: '销售分析',
      sortNo: 1,
      status: CommonStatus.ACTIVE,
    }),
    categoryRepo.create({
      categoryCode: 'expense_analysis',
      categoryName: '费用分析',
      sortNo: 2,
      status: CommonStatus.ACTIVE,
    }),
  ]);
  console.log('[Seed] Categories created: %d', categories.length);

  const categoryMap = new Map<string, CategoryEntity>();
  for (const c of categories) {
    categoryMap.set(c.categoryCode, c);
  }

  // ========================================================================
  // 9. DataSources
  // ========================================================================
  const dataSourceRepo = AppDataSource.getRepository(DataSourceEntity);
  const erpSalesConfig = await secretProtectionService.protectSensitiveValues(
    connectionConfigFromUrl(
      process.env.SEED_ERP_DATABASE_URL || seedDatabaseUrl,
    ),
    { scope: 'data-source:erp_sales_db' },
  );
  const dataSources = await dataSourceRepo.save([
    dataSourceRepo.create({
      sourceCode: 'erp_sales_db',
      sourceName: 'ERP销售数据库',
      sourceType: 'postgresql',
      connectionMode: 'database',
      configJson: erpSalesConfig,
      status: CommonStatus.ACTIVE,
    }),
    dataSourceRepo.create({
      sourceCode: 'finance_monthly_excel',
      sourceName: '财务月报Excel导入',
      sourceType: 'excel',
      connectionMode: 'file',
      configJson: { filePath: '/uploads/finance/monthly.xlsx' },
      status: CommonStatus.ACTIVE,
    }),
  ]);
  console.log('[Seed] DataSources created: %d', dataSources.length);

  const dataSourceMap = new Map<string, DataSourceEntity>();
  for (const ds of dataSources) {
    dataSourceMap.set(ds.sourceCode, ds);
  }

  // ========================================================================
  // 10. Datasets
  // ========================================================================
  const datasetRepo = AppDataSource.getRepository(DatasetEntity);
  const datasets = await datasetRepo.save([
    datasetRepo.create({
      datasetCode: 'sales_analysis',
      datasetName: '销售经营分析数据集',
      sourceId: dataSourceMap.get('erp_sales_db')!.id,
      status: DatasetStatus.ACTIVE,
    }),
    datasetRepo.create({
      datasetCode: 'expense_monthly_analysis',
      datasetName: '费用月度分析数据集',
      sourceId: dataSourceMap.get('finance_monthly_excel')!.id,
      status: DatasetStatus.ACTIVE,
    }),
    datasetRepo.create({
      datasetCode: 'regional_sales',
      datasetName: '区域销售数据集',
      sourceId: dataSourceMap.get('erp_sales_db')!.id,
      status: DatasetStatus.ACTIVE,
    }),
  ]);
  console.log('[Seed] Datasets created: %d', datasets.length);

  const datasetMap = new Map<string, DatasetEntity>();
  for (const ds of datasets) {
    datasetMap.set(ds.datasetCode, ds);
  }

  // ========================================================================
  // 11. DatasetFields
  // ========================================================================
  const datasetFieldRepo = AppDataSource.getRepository(DatasetFieldEntity);
  await datasetFieldRepo.save([
    // 销售经营分析数据集 fields
    datasetFieldRepo.create({
      datasetId: datasetMap.get('sales_analysis')!.id,
      physicalFieldName: 'order_date',
      businessFieldCode: 'orderDate',
      businessFieldName: '订单日期',
      fieldType: 'date',
      isFilterable: true,
      isGroupable: true,
      isAggregatable: false,
      defaultAggType: null,
      sortNo: 1,
      status: CommonStatus.ACTIVE,
    }),
    datasetFieldRepo.create({
      datasetId: datasetMap.get('sales_analysis')!.id,
      physicalFieldName: 'amount',
      businessFieldCode: 'salesAmount',
      businessFieldName: '销售额',
      fieldType: 'number',
      isFilterable: false,
      isGroupable: false,
      isAggregatable: true,
      defaultAggType: 'SUM',
      sortNo: 2,
      status: CommonStatus.ACTIVE,
    }),
    datasetFieldRepo.create({
      datasetId: datasetMap.get('sales_analysis')!.id,
      physicalFieldName: 'region',
      businessFieldCode: 'region',
      businessFieldName: '区域',
      fieldType: 'string',
      isFilterable: true,
      isGroupable: true,
      isAggregatable: false,
      defaultAggType: null,
      sortNo: 3,
      status: CommonStatus.ACTIVE,
    }),
    datasetFieldRepo.create({
      datasetId: datasetMap.get('sales_analysis')!.id,
      physicalFieldName: 'customer_name',
      businessFieldCode: 'customerName',
      businessFieldName: '客户名称',
      fieldType: 'string',
      isFilterable: true,
      isGroupable: false,
      isAggregatable: false,
      defaultAggType: null,
      sortNo: 4,
      status: CommonStatus.ACTIVE,
    }),
    datasetFieldRepo.create({
      datasetId: datasetMap.get('sales_analysis')!.id,
      physicalFieldName: 'product_name',
      businessFieldCode: 'productName',
      businessFieldName: '产品名称',
      fieldType: 'string',
      isFilterable: false,
      isGroupable: true,
      isAggregatable: false,
      defaultAggType: null,
      sortNo: 5,
      status: CommonStatus.ACTIVE,
    }),
    // 费用月度分析数据集 fields
    datasetFieldRepo.create({
      datasetId: datasetMap.get('expense_monthly_analysis')!.id,
      physicalFieldName: 'department',
      businessFieldCode: 'department',
      businessFieldName: '部门',
      fieldType: 'string',
      isFilterable: true,
      isGroupable: true,
      isAggregatable: false,
      defaultAggType: null,
      sortNo: 1,
      status: CommonStatus.ACTIVE,
    }),
    datasetFieldRepo.create({
      datasetId: datasetMap.get('expense_monthly_analysis')!.id,
      physicalFieldName: 'actual_expense',
      businessFieldCode: 'actualExpense',
      businessFieldName: '实际费用',
      fieldType: 'number',
      isFilterable: false,
      isGroupable: false,
      isAggregatable: true,
      defaultAggType: 'SUM',
      sortNo: 2,
      status: CommonStatus.ACTIVE,
    }),
    datasetFieldRepo.create({
      datasetId: datasetMap.get('expense_monthly_analysis')!.id,
      physicalFieldName: 'budget_amount',
      businessFieldCode: 'budgetAmount',
      businessFieldName: '预算金额',
      fieldType: 'number',
      isFilterable: false,
      isGroupable: false,
      isAggregatable: true,
      defaultAggType: 'SUM',
      sortNo: 3,
      status: CommonStatus.ACTIVE,
    }),
    datasetFieldRepo.create({
      datasetId: datasetMap.get('expense_monthly_analysis')!.id,
      physicalFieldName: 'month',
      businessFieldCode: 'month',
      businessFieldName: '月份',
      fieldType: 'date',
      isFilterable: true,
      isGroupable: true,
      isAggregatable: false,
      defaultAggType: null,
      sortNo: 4,
      status: CommonStatus.ACTIVE,
    }),
    // 区域销售数据集 fields
    datasetFieldRepo.create({
      datasetId: datasetMap.get('regional_sales')!.id,
      physicalFieldName: 'region',
      businessFieldCode: 'region',
      businessFieldName: '区域',
      fieldType: 'string',
      isFilterable: true,
      isGroupable: true,
      isAggregatable: false,
      defaultAggType: null,
      sortNo: 1,
      status: CommonStatus.ACTIVE,
    }),
    datasetFieldRepo.create({
      datasetId: datasetMap.get('regional_sales')!.id,
      physicalFieldName: 'amount',
      businessFieldCode: 'salesAmount',
      businessFieldName: '销售额',
      fieldType: 'number',
      isFilterable: false,
      isGroupable: false,
      isAggregatable: true,
      defaultAggType: 'SUM',
      sortNo: 2,
      status: CommonStatus.ACTIVE,
    }),
    datasetFieldRepo.create({
      datasetId: datasetMap.get('regional_sales')!.id,
      physicalFieldName: 'yoy_growth',
      businessFieldCode: 'yoyGrowth',
      businessFieldName: '同比增长',
      fieldType: 'number',
      isFilterable: false,
      isGroupable: false,
      isAggregatable: true,
      defaultAggType: 'AVG',
      sortNo: 3,
      status: CommonStatus.ACTIVE,
    }),
    datasetFieldRepo.create({
      datasetId: datasetMap.get('regional_sales')!.id,
      physicalFieldName: 'completion_rate',
      businessFieldCode: 'completionRate',
      businessFieldName: '完成率',
      fieldType: 'number',
      isFilterable: false,
      isGroupable: false,
      isAggregatable: true,
      defaultAggType: 'AVG',
      sortNo: 4,
      status: CommonStatus.ACTIVE,
    }),
  ]);
  console.log('[Seed] DatasetFields created');

  // ========================================================================
  // 12. AnalysisTables
  // ========================================================================
  const analysisTableRepo = AppDataSource.getRepository(AnalysisTableEntity);
  const analysisTables = await analysisTableRepo.save([
    analysisTableRepo.create({
      tableCode: 'sales_trend_analysis',
      tableName: '销售趋势分析表',
      datasetId: datasetMap.get('sales_analysis')!.id,
      flowConfig: [
        { stepId: 'step_filter', stepType: 'filter', config: {} },
        {
          stepId: 'step_group',
          stepType: 'group',
          config: { field: 'orderDate' },
        },
        {
          stepId: 'chart_sales_line',
          stepType: 'chart',
          inputNodeId: 'step_group',
          chartType: 'line',
          config: {
            chartType: 'line',
            title: '销售额趋势',
            xField: ['orderDate'],
            yFields: [
              {
                field: 'salesAmount',
                aggregation: 'SUM',
                alias: 'salesAmount',
              },
            ],
            roles: {
              dimensions: ['orderDate'],
              measures: [
                {
                  field: 'salesAmount',
                  aggregation: 'SUM',
                  alias: 'salesAmount',
                },
              ],
            },
          },
        },
      ],
      status: CommonStatus.ACTIVE,
    }),
    analysisTableRepo.create({
      tableCode: 'expense_monthly_analysis_table',
      tableName: '费用月度分析表',
      datasetId: datasetMap.get('expense_monthly_analysis')!.id,
      flowConfig: [
        { stepId: 'step_filter', stepType: 'filter', config: {} },
        { stepId: 'step_group', stepType: 'group', config: { field: 'month' } },
        {
          stepId: 'chart_expense_bar',
          stepType: 'chart',
          inputNodeId: 'step_group',
          chartType: 'bar',
          config: {
            chartType: 'bar',
            title: '费用月度对比',
            xField: ['month'],
            yFields: [
              {
                field: 'actualExpense',
                aggregation: 'SUM',
                alias: 'actualExpense',
              },
            ],
            roles: {
              dimensions: ['month'],
              measures: [
                {
                  field: 'actualExpense',
                  aggregation: 'SUM',
                  alias: 'actualExpense',
                },
              ],
            },
          },
        },
      ],
      status: CommonStatus.ACTIVE,
    }),
    analysisTableRepo.create({
      tableCode: 'regional_compare_analysis',
      tableName: '区域对比分析表',
      datasetId: datasetMap.get('regional_sales')!.id,
      flowConfig: [
        { stepId: 'step_filter', stepType: 'filter', config: {} },
        {
          stepId: 'step_group',
          stepType: 'group',
          config: { field: 'region' },
        },
        {
          stepId: 'chart_regional_bar',
          stepType: 'chart',
          inputNodeId: 'step_group',
          chartType: 'bar',
          config: {
            chartType: 'bar',
            title: '区域销售额对比',
            xField: ['region'],
            yFields: [
              {
                field: 'salesAmount',
                aggregation: 'SUM',
                alias: 'salesAmount',
              },
            ],
            roles: {
              dimensions: ['region'],
              measures: [
                {
                  field: 'salesAmount',
                  aggregation: 'SUM',
                  alias: 'salesAmount',
                },
              ],
            },
          },
        },
      ],
      status: CommonStatus.ACTIVE,
    }),
  ]);
  console.log('[Seed] AnalysisTables created: %d', analysisTables.length);

  const analysisTableMap = new Map<string, AnalysisTableEntity>();
  for (const table of analysisTables) {
    analysisTableMap.set(table.tableCode, table);
  }

  // ========================================================================
  // 13. Dashboards
  // ========================================================================
  const dashboardRepo = AppDataSource.getRepository(DashboardEntity);
  const dashboards = await dashboardRepo.save([
    dashboardRepo.create({
      dashboardCode: 'sales_overview',
      dashboardName: '销售经营总览',
      datasetId: datasetMap.get('sales_analysis')!.id,
      status: DashboardStatus.PUBLISHED,
      currentVersionNo: 1,
      allowExport: true,
    }),
    dashboardRepo.create({
      dashboardCode: 'expense_monthly',
      dashboardName: '费用月度分析看板',
      datasetId: datasetMap.get('expense_monthly_analysis')!.id,
      status: DashboardStatus.PUBLISHED,
      currentVersionNo: 1,
      allowExport: false,
    }),
    dashboardRepo.create({
      dashboardCode: 'regional_sales_compare',
      dashboardName: '区域销售业绩对比',
      datasetId: datasetMap.get('regional_sales')!.id,
      status: DashboardStatus.PUBLISHED,
      currentVersionNo: 1,
      allowExport: true,
    }),
  ]);
  console.log('[Seed] Dashboards created: %d', dashboards.length);

  const dashboardMap = new Map<string, DashboardEntity>();
  for (const d of dashboards) {
    dashboardMap.set(d.dashboardCode, d);
  }

  // ========================================================================
  // 14. Dashboard Versions (each dashboard gets v1 with components config)
  // ========================================================================
  const versionRepo = AppDataSource.getRepository(DashboardVersionEntity);

  // Sales overview: line chart + table
  const salesOverviewConfig: Record<string, unknown> = {
    layout: [],
    components: [
      {
        id: 'chart_sales_trend',
        componentCode: 'chart_sales_trend',
        componentType: 'chart',
        title: '销售趋势',
        viewConfig: {
          analysisTableId: analysisTableMap.get('sales_trend_analysis')!.id,
          chartType: 'line',
          xField: ['orderDate'],
          yFields: [
            { field: 'salesAmount', aggregation: 'SUM', alias: 'salesAmount' },
          ],
        },
      },
      {
        id: 'table_sales_detail',
        componentCode: 'table_sales_detail',
        componentType: 'chart',
        title: '销售明细',
        viewConfig: {
          analysisTableId: analysisTableMap.get('sales_trend_analysis')!.id,
          chartType: 'table',
          tableFields: ['orderDate', 'productName', 'salesAmount', 'region'],
        },
      },
    ],
    filters: [],
    interactions: [],
    drilldowns: [],
  };

  // Expense monthly: bar chart + table
  const expenseMonthlyConfig: Record<string, unknown> = {
    layout: [],
    components: [
      {
        id: 'chart_expense_bar',
        componentCode: 'chart_expense_bar',
        componentType: 'chart',
        title: '费用月度对比',
        viewConfig: {
          analysisTableId: analysisTableMap.get(
            'expense_monthly_analysis_table',
          )!.id,
          chartType: 'bar',
          xField: ['month'],
          yFields: [
            {
              field: 'actualExpense',
              aggregation: 'SUM',
              alias: 'actualExpense',
            },
          ],
        },
      },
      {
        id: 'table_expense_detail',
        componentCode: 'table_expense_detail',
        componentType: 'chart',
        title: '费用明细',
        viewConfig: {
          analysisTableId: analysisTableMap.get(
            'expense_monthly_analysis_table',
          )!.id,
          chartType: 'table',
          tableFields: ['month', 'department', 'actualExpense', 'budgetAmount'],
        },
      },
    ],
    filters: [],
    interactions: [],
    drilldowns: [],
  };

  // Regional sales: bar chart + pie chart
  const regionalSalesConfig: Record<string, unknown> = {
    layout: [],
    components: [
      {
        id: 'chart_regional_bar',
        componentCode: 'chart_regional_bar',
        componentType: 'chart',
        title: '区域销售对比',
        viewConfig: {
          analysisTableId: analysisTableMap.get('regional_compare_analysis')!
            .id,
          chartType: 'bar',
          xField: ['region'],
          yFields: [
            { field: 'salesAmount', aggregation: 'SUM', alias: 'salesAmount' },
          ],
        },
      },
      {
        id: 'chart_regional_pie',
        componentCode: 'chart_regional_pie',
        componentType: 'chart',
        title: '区域占比',
        viewConfig: {
          analysisTableId: analysisTableMap.get('regional_compare_analysis')!
            .id,
          chartType: 'pie',
          xField: ['region'],
          yFields: [
            { field: 'salesAmount', aggregation: 'SUM', alias: 'salesAmount' },
          ],
        },
      },
    ],
    filters: [],
    interactions: [],
    drilldowns: [],
  };

  await versionRepo.save([
    versionRepo.create({
      dashboardId: dashboardMap.get('sales_overview')!.id,
      versionNo: 1,
      versionNote: '初始版本',
      configJson: salesOverviewConfig,
      isCurrent: true,
    }),
    versionRepo.create({
      dashboardId: dashboardMap.get('expense_monthly')!.id,
      versionNo: 1,
      versionNote: '初始版本',
      configJson: expenseMonthlyConfig,
      isCurrent: true,
    }),
    versionRepo.create({
      dashboardId: dashboardMap.get('regional_sales_compare')!.id,
      versionNo: 1,
      versionNote: '初始版本',
      configJson: regionalSalesConfig,
      isCurrent: true,
    }),
  ]);
  console.log('[Seed] Dashboard versions created');

  // ========================================================================
  // 15. Dashboard Publishes
  // ========================================================================
  const publishRepo = AppDataSource.getRepository(DashboardPublishEntity);
  await publishRepo.save([
    publishRepo.create({
      dashboardId: dashboardMap.get('sales_overview')!.id,
      catalogId: catalogMap.get('operations_overview')!.id,
      categoryId: categoryMap.get('sales_analysis')!.id,
      publishStatus: DashboardStatus.PUBLISHED,
      publishedAt: new Date(),
      isHomeRecommend: false,
      sortWeight: 1,
      allowExport: true,
      inheritDataRule: true,
      allowCrossDept: false,
    }),
    publishRepo.create({
      dashboardId: dashboardMap.get('expense_monthly')!.id,
      catalogId: catalogMap.get('finance_analysis_center')!.id,
      categoryId: categoryMap.get('expense_analysis')!.id,
      publishStatus: DashboardStatus.PUBLISHED,
      publishedAt: new Date(),
      isHomeRecommend: false,
      sortWeight: 2,
      allowExport: false,
      inheritDataRule: true,
      allowCrossDept: false,
    }),
    publishRepo.create({
      dashboardId: dashboardMap.get('regional_sales_compare')!.id,
      catalogId: catalogMap.get('operations_overview')!.id,
      categoryId: categoryMap.get('sales_analysis')!.id,
      publishStatus: DashboardStatus.PUBLISHED,
      publishedAt: new Date(),
      isHomeRecommend: false,
      sortWeight: 3,
      allowExport: true,
      inheritDataRule: true,
      allowCrossDept: false,
    }),
  ]);
  console.log('[Seed] Dashboard publishes created');

  // ========================================================================
  // 16. Dashboard Scope Rules (role-based scope)
  // ========================================================================
  const scopeRuleRepo = AppDataSource.getRepository(DashboardScopeRuleEntity);

  // 销售经营总览 → super_admin + admin
  const salesOverviewId = dashboardMap.get('sales_overview')!.id;
  await scopeRuleRepo.save([
    scopeRuleRepo.create({
      dashboardId: salesOverviewId,
      subjectType: 'role',
      subjectId: roleMap.get('super_admin')!.id,
      subjectName: roleMap.get('super_admin')!.roleName,
      status: CommonStatus.ACTIVE,
    }),
    scopeRuleRepo.create({
      dashboardId: salesOverviewId,
      subjectType: 'role',
      subjectId: roleMap.get('admin')!.id,
      subjectName: roleMap.get('admin')!.roleName,
      status: CommonStatus.ACTIVE,
    }),
  ]);

  // 费用月度分析看板 → super_admin
  const expenseMonthlyId = dashboardMap.get('expense_monthly')!.id;
  await scopeRuleRepo.save([
    scopeRuleRepo.create({
      dashboardId: expenseMonthlyId,
      subjectType: 'role',
      subjectId: roleMap.get('super_admin')!.id,
      subjectName: roleMap.get('super_admin')!.roleName,
      status: CommonStatus.ACTIVE,
    }),
  ]);

  // 区域销售业绩对比 → all 4 roles
  const regionalSalesId = dashboardMap.get('regional_sales_compare')!.id;
  for (const roleCode of ['super_admin', 'admin', 'builder', 'user']) {
    const role = roleMap.get(roleCode)!;
    await scopeRuleRepo.save(
      scopeRuleRepo.create({
        dashboardId: regionalSalesId,
        subjectType: 'role',
        subjectId: role.id,
        subjectName: role.roleName,
        status: CommonStatus.ACTIVE,
      }),
    );
  }
  console.log('[Seed] Dashboard scope rules created');

  // ---- Final output ----
  console.log('[Seed] ========================================');
  console.log('[Seed] Seeding complete!');
  console.log('[Seed]');
  console.log('[Seed] Users:');
  console.log('[Seed]   admin   / admin123  (super_admin)');
  console.log('[Seed]   manager / manager123 (admin)');
  console.log('[Seed]   builder / builder123 (builder)');
  console.log('[Seed]   user_a  / user123    (user)');
  console.log('[Seed]   user_b  / user123    (user)');
  console.log('[Seed]');
  console.log('[Seed] DataSources: ERP销售数据库, 财务月报Excel导入');
  console.log(
    '[Seed] Datasets: 销售经营分析数据集, 费用月度分析数据集, 区域销售数据集',
  );
  console.log('[Seed] AnalysisTables: 销售趋势分析表, 区域对比分析表');
  console.log(
    '[Seed] Dashboards: 销售经营总览, 费用月度分析看板, 区域销售业绩对比',
  );
  console.log('[Seed] Catalogs: 经营看板总览, 财务分析中心');
  console.log('[Seed] Categories: 销售分析, 费用分析');
  console.log('[Seed] ========================================');

  await AppDataSource.destroy();
}

seed().catch((err) => {
  console.error('[Seed] Error:', err);
  process.exit(1);
});
