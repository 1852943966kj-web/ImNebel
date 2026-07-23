import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const baseUrl = process.env.SEMANTIC_WORKBENCH_URL || 'http://127.0.0.1:5191';
const artifactRoot = path.resolve('artifacts/ai-html-m1-06');
await mkdir(artifactRoot, { recursive: true });

const tables = [
  {
    tableCode: 'orders',
    tableName: '订单',
    sourceId: '10',
    schemaName: 'public',
    physicalTableName: 'orders',
    tableAlias: 'o',
    description: '订单事实表',
    sortNo: 0,
  },
  {
    tableCode: 'customers',
    tableName: '客户',
    sourceId: '10',
    schemaName: 'public',
    physicalTableName: 'customers',
    tableAlias: 'c',
    description: '客户维表',
    sortNo: 1,
  },
];

const fields = [
  {
    tableCode: 'orders',
    fieldCode: 'order_id',
    fieldName: '订单编号',
    physicalFieldName: 'id',
    dataType: 'integer',
    semanticRole: 'dimension',
    isVisible: true,
    isNullable: false,
    isPrimaryKey: true,
    isRlsCandidate: false,
    sensitiveTag: null,
    defaultAggregation: null,
    displayFormat: null,
    description: null,
    sortNo: 0,
  },
  {
    tableCode: 'orders',
    fieldCode: 'customer_fk',
    fieldName: '客户编号',
    physicalFieldName: 'customer_id',
    dataType: 'integer',
    semanticRole: 'dimension',
    isVisible: true,
    isNullable: false,
    isPrimaryKey: false,
    isRlsCandidate: true,
    sensitiveTag: null,
    defaultAggregation: null,
    displayFormat: null,
    description: null,
    sortNo: 1,
  },
  {
    tableCode: 'orders',
    fieldCode: 'order_amount',
    fieldName: '订单收入',
    physicalFieldName: 'amount',
    dataType: 'decimal',
    semanticRole: 'measure',
    isVisible: true,
    isNullable: true,
    isPrimaryKey: false,
    isRlsCandidate: false,
    sensitiveTag: null,
    defaultAggregation: 'sum',
    displayFormat: '#,##0.00',
    description: null,
    sortNo: 2,
  },
  {
    tableCode: 'customers',
    fieldCode: 'customer_id',
    fieldName: '客户编号',
    physicalFieldName: 'id',
    dataType: 'integer',
    semanticRole: 'dimension',
    isVisible: true,
    isNullable: false,
    isPrimaryKey: true,
    isRlsCandidate: false,
    sensitiveTag: null,
    defaultAggregation: null,
    displayFormat: null,
    description: null,
    sortNo: 3,
  },
  {
    tableCode: 'customers',
    fieldCode: 'customer_name',
    fieldName: '客户名称',
    physicalFieldName: 'name',
    dataType: 'string',
    semanticRole: 'dimension',
    isVisible: true,
    isNullable: false,
    isPrimaryKey: false,
    isRlsCandidate: false,
    sensitiveTag: null,
    defaultAggregation: null,
    displayFormat: null,
    description: null,
    sortNo: 4,
  },
];

const relationships = [];

const metrics = [
  {
    metricCode: 'revenue',
    metricName: '销售收入',
    expression: 'SUM(order_amount)',
    fieldDependencies: ['order_amount'],
    metricDependencies: [],
    displayFormat: '#,##0.00',
    description: '权威销售收入口径',
    isAuthoritative: true,
    sortNo: 0,
  },
];

const model = {
  id: '1',
  modelCode: 'sales_model',
  modelName: '销售经营模型',
  description: '销售分析语义模型',
  status: 'active',
  currentPublishedVersionId: '101',
  createdBy: '1',
  updatedBy: '1',
  createdAt: '2026-07-15T08:00:00.000Z',
  updatedAt: '2026-07-15T08:00:00.000Z',
};

let versions = [
  {
    id: '102',
    modelId: '1',
    versionNo: 2,
    status: 'draft',
    sourceVersionId: '101',
    definitionRevision: '1',
    contentFingerprint: null,
    validationSnapshot: [],
    createdBy: '1',
    updatedBy: '1',
    publishedBy: null,
    publishedAt: null,
    createdAt: '2026-07-15T09:00:00.000Z',
    updatedAt: '2026-07-15T09:00:00.000Z',
  },
  {
    id: '101',
    modelId: '1',
    versionNo: 1,
    status: 'published',
    sourceVersionId: null,
    definitionRevision: '1',
    contentFingerprint: 'sha256:published',
    validationSnapshot: [{ code: 'VALIDATION_PASSED' }],
    createdBy: '1',
    updatedBy: '1',
    publishedBy: '1',
    publishedAt: '2026-07-15T08:30:00.000Z',
    createdAt: '2026-07-15T08:00:00.000Z',
    updatedAt: '2026-07-15T08:30:00.000Z',
  },
];

const definitions = new Map([
  ['101', { tables, fields, relationships, metrics }],
  ['102', { tables, fields, relationships, metrics }],
]);

let publishRequestCount = 0;

function validateDefinition(definition) {
  const issues = [];
  const fieldsByCode = new Map(
    definition.fields.map((field) => [field.fieldCode, field]),
  );
  definition.relationships.forEach((relationship, relationshipIndex) => {
    relationship.joinConditions.forEach((condition, conditionIndex) => {
      const leftField = fieldsByCode.get(condition.leftFieldCode);
      const rightField = fieldsByCode.get(condition.rightFieldCode);
      if (leftField?.dataType !== rightField?.dataType) {
        issues.push({
          code: 'RELATIONSHIP_FIELD_TYPE_MISMATCH',
          path: `relationships[${relationshipIndex}].joinConditions[${conditionIndex}]`,
          message: 'JOIN 两侧字段类型不兼容',
        });
      }
    });
  });
  return { valid: issues.length === 0, issues };
}

function snapshot(versionId) {
  const version = versions.find((item) => item.id === versionId);
  assert.ok(version, `missing mocked version ${versionId}`);
  const definition = definitions.get(versionId);
  assert.ok(definition, `missing mocked definition ${versionId}`);
  return {
    model: {
      id: model.id,
      modelCode: model.modelCode,
      modelName: model.modelName,
      description: model.description,
      currentPublishedVersionId: model.currentPublishedVersionId,
    },
    version: {
      id: version.id,
      versionNo: version.versionNo,
      status: version.status,
      sourceVersionId: version.sourceVersionId,
      definitionRevision: version.definitionRevision,
      contentFingerprint: version.contentFingerprint,
      validationSnapshot: version.validationSnapshot,
      createdBy: version.createdBy,
      updatedBy: version.updatedBy,
      publishedBy: version.publishedBy,
      publishedAt: version.publishedAt,
    },
    ...structuredClone(definition),
  };
}

function envelope(data) {
  return { code: 0, message: 'success', data, requestId: 'browser-gate' };
}

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
const page = await context.newPage();
const consoleErrors = [];
page.on('console', (entry) => {
  if (entry.type() === 'error') consoleErrors.push(entry.text());
});
page.on('pageerror', (error) => consoleErrors.push(error.message));

async function chooseSelectOption(select, optionText, closeOnSelect = true) {
  await select.click();
  const dropdown = page.locator('.ant-select-dropdown:visible').last();
  await dropdown.waitFor({ state: 'visible' });
  await dropdown
    .locator('.ant-select-item-option')
    .filter({ hasText: optionText })
    .click();
  if (closeOnSelect) {
    await dropdown.waitFor({ state: 'hidden' });
  } else {
    await page.keyboard.press('Tab');
    await dropdown.waitFor({ state: 'hidden' });
  }
}

await page.addInitScript(() => {
  localStorage.setItem('accessToken', 'semantic-workbench-browser-token');
});

await page.route('**/api/**', async (route) => {
  const request = route.request();
  const url = new URL(request.url());
  const method = request.method();
  const pathName = url.pathname;
  let data;

  if (method === 'GET' && pathName === '/api/common/auth/me') {
    data = {
      userId: '1',
      userCode: 'admin',
      username: '管理员',
      deptId: null,
      deptName: null,
      adminLevel: 'system',
      roles: [],
    };
  } else if (method === 'GET' && pathName === '/api/admin/data-sources') {
    data = {
      list: [
        {
          id: '10',
          sourceCode: 'sales_pg',
          sourceName: '销售 PostgreSQL',
          sourceType: 'PostgreSQL',
          connectionMode: 'JDBC',
          configJson: {},
          syncMode: 'manual',
          status: 'active',
          lastSyncAt: null,
        },
      ],
      total: 1,
      pageNo: 1,
      pageSize: 100,
    };
  } else if (method === 'GET' && pathName === '/api/admin/semantic-models/1') {
    data = { model, versions };
  } else if (
    method === 'GET' &&
    pathName.startsWith('/api/admin/semantic-model-versions/')
  ) {
    data = snapshot(pathName.split('/').at(-1));
  } else if (
    method === 'PUT' &&
    pathName === '/api/admin/semantic-model-versions/102/definition'
  ) {
    const body = request.postDataJSON();
    const { expectedRevision: _expectedRevision, ...definition } = body;
    definitions.set('102', definition);
    versions = versions.map((version) =>
      version.id === '102'
        ? {
            ...version,
            definitionRevision: String(Number(version.definitionRevision) + 1),
            updatedAt: new Date().toISOString(),
          }
        : version,
    );
    data = {
      ...snapshot('102'),
      validation: validateDefinition(definition),
    };
  } else if (
    method === 'POST' &&
    pathName.endsWith('/validate')
  ) {
    const body = request.postDataJSON();
    const { expectedRevision: _expectedRevision, ...definition } = body;
    data = {
      versionId: pathName.split('/').at(-2),
      definitionRevision: body.expectedRevision,
      ...validateDefinition(definition),
    };
  } else if (
    method === 'POST' &&
    pathName === '/api/admin/semantic-model-versions/102/publish'
  ) {
    publishRequestCount += 1;
    versions = versions.map((version) =>
      version.id === '102'
        ? {
            ...version,
            status: 'published',
            contentFingerprint: 'sha256:draft-published',
            publishedBy: '1',
            publishedAt: new Date().toISOString(),
          }
        : version,
    );
    model.currentPublishedVersionId = '102';
    data = snapshot('102');
  } else if (
    method === 'POST' &&
    pathName === '/api/admin/semantic-models/1/versions'
  ) {
    const sourceVersionId = request.postDataJSON().sourceVersionId;
    const nextVersion = {
      ...versions[0],
      id: '103',
      versionNo: 3,
      status: 'draft',
      sourceVersionId,
      definitionRevision: '1',
      contentFingerprint: null,
      publishedBy: null,
      publishedAt: null,
    };
    versions = [nextVersion, ...versions];
    definitions.set('103', structuredClone(definitions.get(sourceVersionId)));
    data = snapshot('103');
  } else if (
    method === 'POST' &&
    pathName === '/api/admin/data-sources/10/schema/discover'
  ) {
    const selectedTableKeys = request.postDataJSON().selectedTableKeys;
    const discoveredTables = [
      {
        schemaName: 'public',
        physicalTableName: 'orders',
        displayName: 'orders',
        kind: 'table',
        columns: fields
          .filter((field) => field.tableCode === 'orders')
          .map((field, index) => ({
            physicalColumnName: field.physicalFieldName,
            displayName: field.fieldName,
            ordinalPosition: index + 1,
            nativeType: field.dataType,
            normalizedType: field.dataType,
            nullable: field.isNullable,
            characterMaximumLength: null,
            numericPrecision: null,
            numericScale: null,
            isPrimaryKey: field.isPrimaryKey,
          })),
        primaryKey: { name: 'orders_pkey', columnNames: ['id'] },
        foreignKeys: [],
        tableKey: 'schema/public/orders',
        selected: selectedTableKeys.includes('schema/public/orders'),
      },
      {
        schemaName: 'public',
        physicalTableName: 'customers',
        displayName: 'customers',
        kind: 'table',
        columns: fields
          .filter((field) => field.tableCode === 'customers')
          .map((field, index) => ({
            physicalColumnName: field.physicalFieldName,
            displayName: field.fieldName,
            ordinalPosition: index + 1,
            nativeType: field.dataType,
            normalizedType: field.dataType,
            nullable: field.isNullable,
            characterMaximumLength: null,
            numericPrecision: null,
            numericScale: null,
            isPrimaryKey: field.isPrimaryKey,
          })),
        primaryKey: { name: 'customers_pkey', columnNames: ['id'] },
        foreignKeys: [],
        tableKey: 'schema/public/customers',
        selected: selectedTableKeys.includes('schema/public/customers'),
      },
    ];
    data = {
      source: { sourceId: '10', sourceType: 'postgresql' },
      discoveredAt: new Date().toISOString(),
      fingerprint: 'sha256:browser-discovery',
      tables: discoveredTables,
      selection: {
        requestedTableKeys: selectedTableKeys,
        selectedTableKeys,
        missingTableKeys: [],
      },
      semanticDraft:
        selectedTableKeys.length > 0
          ? { tables, fields, relationships, metrics: [] }
          : { tables: [], fields: [], relationships: [], metrics: [] },
      warnings: [],
    };
  } else {
    return route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 404,
        message: 'mock route missing',
        data: { method, pathName },
        requestId: 'browser-gate',
      }),
    });
  }

  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(envelope(data)),
  });
});

try {
  await page.goto(`${baseUrl}/semantic-models/1/workbench?versionId=102`, {
    waitUntil: 'networkidle',
  });
  await page.getByText('销售经营模型', { exact: true }).waitFor();
  await page.locator('.resource-panel').waitFor();
  await page.locator('.canvas-panel').waitFor();
  await page.locator('.inspector-panel').waitFor();
  assert.equal(await page.locator('.table-node').count(), 2);
  assert.equal(await page.locator('.relation-edge').count(), 0);

  await page
    .locator('.resource-field-button')
    .filter({ hasText: '订单收入' })
    .click();
  const fieldNameInput = page.locator('.inspector-panel input').first();
  await fieldNameInput.fill('确认收入');
  await page.getByText('未保存', { exact: true }).waitFor();
  await page.getByRole('button', { name: '保存草稿' }).click();
  await page.getByText('草稿已保存', { exact: true }).waitFor();
  const validateButton = page.getByRole('button', { name: '校验', exact: true });
  try {
    await validateButton.waitFor({ state: 'visible', timeout: 5_000 });
  } catch (error) {
    const diagnostic = {
      url: page.url(),
      heading: await page.locator('.model-heading-line').innerText().catch(() => ''),
      actions: await page.locator('.header-actions').innerText().catch(() => ''),
      buttons: await page.getByRole('button').allTextContents(),
    };
    await page.screenshot({
      path: path.join(artifactRoot, 'm1-06-semantic-workbench-failure.png'),
      fullPage: true,
    });
    console.error(JSON.stringify({ diagnostic }, null, 2));
    throw error;
  }
  await validateButton.click();
  await page.getByText('语义模型校验通过', { exact: true }).waitFor();

  await page.getByRole('button', { name: '导入 Schema', exact: true }).click();
  await page.getByText('只读取表、字段和主外键元数据，不导入正式数据或样例值。').waitFor();
  await page.getByText('orders', { exact: true }).last().waitFor();
  await page.getByRole('button', { name: '取消' }).click();

  await page.getByRole('button', { name: '新建关系' }).click();
  await page.getByText('新建表关系', { exact: true }).waitFor();
  let activeModal = page.locator('.ant-modal:visible').last();
  let joinSelectors = activeModal.locator('.join-condition-row .ant-select');
  await chooseSelectOption(joinSelectors.nth(0), '确认收入 · decimal');
  await chooseSelectOption(joinSelectors.nth(1), '客户名称 · string');
  await activeModal.getByRole('button', { name: '应用', exact: true }).click();
  await page.locator('.inspector-card-title strong').getByText('订单 - 客户', { exact: true }).waitFor();
  assert.equal(await page.locator('.relation-edge').count(), 1);

  await page.getByRole('button', { name: '发布版本' }).click();
  await page.getByText('模型校验未通过，不能发布', { exact: true }).waitFor();
  await page.getByText('JOIN 两侧字段类型不兼容', { exact: true }).waitFor();
  assert.equal(publishRequestCount, 0);
  await page.getByRole('button', { name: '编辑关系' }).click();
  await page.getByText('编辑表关系', { exact: true }).waitFor();
  activeModal = page.locator('.ant-modal:visible').last();
  joinSelectors = activeModal.locator('.join-condition-row .ant-select');
  await chooseSelectOption(joinSelectors.nth(0), '客户编号 · integer');
  await chooseSelectOption(joinSelectors.nth(1), '客户编号 · integer');
  await activeModal.getByRole('button', { name: '应用', exact: true }).click();

  await page.getByRole('button', { name: '新建指标' }).click();
  await page.getByText('新建业务指标', { exact: true }).waitFor();
  activeModal = page.locator('.ant-modal:visible').last();
  const metricFormItems = activeModal.locator('.ant-form-item');
  await metricFormItems.filter({ hasText: '指标编码' }).locator('input').fill('average_revenue');
  await metricFormItems.filter({ hasText: '指标名称' }).locator('input').fill('平均订单收入');
  await metricFormItems.filter({ hasText: '指标公式' }).locator('textarea').fill('AVG(order_amount)');
  await chooseSelectOption(
    metricFormItems.filter({ hasText: '依赖字段' }).locator('.ant-select'),
    '确认收入 (order_amount)',
    false,
  );
  await metricFormItems.filter({ hasText: '显示格式' }).locator('input').fill('#,##0.00');
  await activeModal.getByRole('button', { name: '应用', exact: true }).click();
  await page.locator('.inspector-card-title strong').getByText('平均订单收入', { exact: true }).waitFor();
  await page.getByRole('button', { name: '保存草稿' }).click();
  await page.getByText('草稿已保存', { exact: true }).waitFor();
  await validateButton.click();
  await page.getByText('语义模型校验通过', { exact: true }).waitFor();

  await page.screenshot({
    path: path.join(artifactRoot, 'm1-06-semantic-workbench-desktop.png'),
    fullPage: true,
  });

  await page.getByRole('button', { name: '发布版本' }).click();
  await page.getByText('v2 已发布', { exact: true }).waitFor();
  assert.equal(publishRequestCount, 1);
  await page.getByRole('button', { name: '基于此版本新建草稿' }).waitFor();
  await page.getByRole('button', { name: '基于此版本新建草稿' }).click();
  await page.getByText('已创建 v3 草稿', { exact: true }).waitFor();
  await page.getByRole('button', { name: '保存草稿' }).waitFor();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  const mobileOverflow = await page.evaluate(() => ({
    viewport: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    bodyWidth: document.body.scrollWidth,
  }));
  assert.ok(
    mobileOverflow.documentWidth <= mobileOverflow.viewport + 1,
    `mobile document overflow: ${JSON.stringify(mobileOverflow)}`,
  );
  await page.screenshot({
    path: path.join(artifactRoot, 'm1-06-semantic-workbench-mobile.png'),
    fullPage: true,
  });

  assert.deepEqual(consoleErrors, []);
  console.log(
    JSON.stringify({
      desktop: { tableNodes: 2, relationshipEdges: 1, metricCount: 2 },
      interactions: [
        'field-edit-save',
        'validation',
        'schema-preview',
        'invalid-relationship-publish-blocked',
        'relationship-create-and-fix',
        'metric-create',
        'publish',
        'clone-draft',
      ],
      mobileOverflow,
      consoleErrors: consoleErrors.length,
    }),
  );
} finally {
  await browser.close();
}
