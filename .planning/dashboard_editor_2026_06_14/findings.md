# Findings

## 2026-06-14 Initial Context
- Project root already contains prior planning files, but their Chinese text renders as mojibake in the current PowerShell output.
- Created scoped planning directory `.planning/dashboard_editor_2026_06_14` for this dashboard-editor integration work.
- Reference image directory exists: `D:\AI\codex\BI产品测试\九数云截图`.
- Three dashboard-building reference screenshots exist:
  - `仪表板搭建.png`
  - `仪表盘搭建1.png`
  - `仪表盘搭建2.png`

## Pending Audit
- Need to run build/API/browser verification after implementation changes.

## Source Structure
- Monorepo workspaces: `apps/admin`, `apps/portal`, `apps/backend`, `packages/schemas`.
- Admin frontend contains current Data Center and Dashboard Center source:
  - `apps/admin/src/services/dataCenter.ts`
  - `apps/admin/src/services/dashboardCenter.ts`
  - `apps/admin/src/types/data-center.ts`
  - `apps/admin/src/types/dashboard-center.ts`
  - `apps/admin/src/views/data-center/*`
  - `apps/admin/src/views/dashboard-center/*`
- Backend contains current data/dashboard modules:
  - `apps/backend/src/modules/data/*`
  - `apps/backend/src/modules/dashboard/*`
- Initial search included `dist` and produced noisy bundle output; next audit should focus on `src` files only.

## Data Center and Excel Import Findings
- Frontend upload entry exists in `apps/admin/src/views/data-center/DataSourcesView.vue`.
- Backend upload endpoint exists: `POST /api/admin/data-sources/upload`.
- Backend parses `.xlsx/.xls/.csv` with `xlsx` and stores `configJson.sheets` metadata: sheet name, row count, columns, sample values.
- Excel import currently creates only a data source. It does not automatically create a dataset, create dataset fields, or persist full row data.
- Dataset preview for Excel/CSV uses `configJson.sheets` only and returns one synthetic sample row from column sample values.
- Data source sync handles PostgreSQL/MySQL schema import, but not Excel/CSV dataset field creation.
- Dataset status defaults to `DRAFT`; Dashboard creation accepts any existing dataset, but UI dataset pickers do not clearly separate draft/active/readiness.

## Dashboard Center Integration Findings
- Dashboard list creation modal uses `listDatasets('', undefined, 1, 100)` and can associate a dashboard with a dataset.
- `dashboardCenter.getDashboardDatasets()` expects `Dataset[]` from `/api/admin/datasets?status=ACTIVE`, but backend `getDatasets` returns paginated `{ list, total }` and `QueryDatasetsDto` does not define `status`.
- Dashboard config save/load exists and persists component/layout JSON into dashboard versions.
- Dashboard preview backend currently returns empty `series` and `categories`; it does not query or aggregate dataset rows.
- Editor chart rendering tries `getDatasetPreview(widget.datasetId, widget.sourceTableName)` and otherwise uses mock chart data.
- Table widgets still use mock table data and columns, not dataset preview rows.
- Existing editor UI has a three-pane skeleton, drag/drop, resize, selected state, and save/preview. However, the right panel labels are often generic or duplicated (`基础信息`, `组件标题`, `配置项`), making data binding and chart configuration unclear.

## Jiushuyun Screenshot UX Findings
- Reference builder uses a full BI authoring workspace, not a normal CRUD page.
- Key layout: project/resource sidebar, secondary add-chart/resource panel, top toolbar, ruler-guided canvas, right property inspector.
- Canvas has explicit artboard size (`1920x1080`), horizontal/vertical rulers, selected chart outline, resize handles, and floating quick actions.
- Top toolbar includes undo/redo, dashboard style, preview adaptive mode, dashboard settings, device toggle, preview, save, more actions.
- Right inspector is organized by tabs: `属性`, `外观`, `交互`, `动画`.
- Attribute tab includes component title display, title text, and follow-dashboard-style switch.
- Appearance tab includes background color, opacity, border style, border color, radius mode, position, size, and padding.
- Interaction tab includes linkage switch, linkage object setting, drilldown hierarchy, and jump setting.

## Product Plan
- Drafted formal product/development plan: `docs/product-plans/dashboard-editor-integration-plan-2026-06-14.md`.

## Implementation Findings
- Backend behavior now covered by a focused Jest spec:
  - Excel upload stores parsed rows and creates an active dataset with dataset fields.
  - Dataset list supports status/source filtering.
  - Dataset query supports dimension + measure aggregation.
- Editor no longer relies only on preview/mock data for charts; configured dataset widgets call `queryDataset`.
- Table widgets now use dataset query rows and selected table fields.
- Inspector now follows the Jiushuyun reference structure more closely with data/property/appearance/interaction tabs.
- Runtime browser verification found that saved dashboards initially opened with no selected component, leaving the right inspector empty. Fixed by selecting the first restored widget, loading its dataset metadata, and loading table data during editor mount.
- Runtime browser verification proved the full MVP path works with uploaded Excel data:
  - Excel upload produced a parsed source and active dataset.
  - Dataset query returned aggregated `region`/`sales` rows, including `华东 = 2000`.
  - Editor rendered a chart widget and a table widget from the uploaded dataset.
  - Evidence screenshot: `screenshots/dashboard-editor-integration-19.png`.

## Remaining Product Gaps
- Dashboard preview API still returns empty component `series`/`categories`; the editor itself uses live `queryDataset`, but preview should later share the same query execution path.
- Excel/CSV row storage is an MVP implementation capped in source config JSON; production-scale imports should move parsed rows into durable table storage or an analytical engine.
