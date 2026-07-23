import type { AiHtmlMockPreviewBlock } from "../../packages/schemas/src/ai-html-mock-preview";

export const AI_HTML_MOCK_RENDERER_VERSION =
  "ai-html-mock-renderer.v1" as const;

const SAFE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,127}$/;
const BLOCK_KINDS = new Set([
  "section",
  "metric",
  "visualization",
  "table",
  "filter",
  "text",
  "decoration",
  "custom",
]);

const MOCK_RENDERER_STYLES = `
:host {
  display: block;
  width: 100%;
  min-width: 0;
  color: #18212b;
  font-family: Inter, "PingFang SC", "Microsoft YaHei", sans-serif;
  letter-spacing: 0;
}
* { box-sizing: border-box; }
.surface {
  width: 100%;
  min-width: 0;
  padding: 14px;
  overflow: hidden;
  border: 1px solid rgba(24, 33, 43, 0.12);
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 5px 18px rgba(24, 33, 43, 0.07);
}
.loading, .empty, .error {
  display: flex;
  align-items: center;
  min-height: 82px;
  color: #68757f;
  font-size: 12px;
}
.loading::before {
  width: 9px;
  height: 9px;
  margin-right: 9px;
  border: 2px solid #b8c4c0;
  border-top-color: #14795b;
  border-radius: 50%;
  content: "";
  animation: mock-spin 0.8s linear infinite;
}
.error {
  min-height: 68px;
  padding-left: 11px;
  border-left: 3px solid #c44f38;
  color: #a43c28;
  background: #fff7f4;
}
.metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(132px, 1fr));
  gap: 10px;
}
.metric {
  min-width: 0;
  padding: 11px 12px;
  border-left: 3px solid var(--metric-accent, #14795b);
  background: #f5f8f7;
}
.metric:nth-child(2) { --metric-accent: #3568a8; }
.metric:nth-child(3) { --metric-accent: #b86b28; }
.metric:nth-child(4) { --metric-accent: #8b4f84; }
.metric-label {
  overflow: hidden;
  color: #6a7781;
  font-size: 11px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.metric-value {
  margin-top: 5px;
  overflow-wrap: anywhere;
  color: #17232d;
  font-size: 22px;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  line-height: 1.15;
}
.bars { display: grid; gap: 10px; }
.bar-row {
  display: grid;
  grid-template-columns: minmax(72px, 0.8fr) minmax(110px, 2fr) minmax(64px, auto);
  align-items: center;
  gap: 10px;
  min-height: 24px;
}
.bar-label {
  overflow: hidden;
  color: #52606b;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bar-track {
  height: 9px;
  overflow: hidden;
  border-radius: 3px;
  background: #e8eeec;
}
.bar-fill {
  height: 100%;
  min-width: 2px;
  border-radius: 3px;
  background: #14795b;
}
.bar-row:nth-child(5n + 2) .bar-fill { background: #3568a8; }
.bar-row:nth-child(5n + 3) .bar-fill { background: #b86b28; }
.bar-row:nth-child(5n + 4) .bar-fill { background: #8b4f84; }
.bar-row:nth-child(5n + 5) .bar-fill { background: #2b7f8f; }
.bar-value {
  color: #263640;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  text-align: right;
}
.table-wrap { width: 100%; overflow: auto; }
table {
  width: 100%;
  min-width: 420px;
  border-collapse: collapse;
  color: #2c3942;
  font-size: 11px;
}
th, td {
  max-width: 240px;
  padding: 8px 10px;
  overflow: hidden;
  border-bottom: 1px solid #e7ebed;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}
th {
  position: sticky;
  top: 0;
  color: #68757f;
  background: #f5f7f7;
  font-weight: 600;
}
td[data-numeric="true"] {
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.more {
  margin-top: 9px;
  color: #88939a;
  font-size: 10px;
  text-align: right;
}
@keyframes mock-spin { to { transform: rotate(360deg); } }
@media (max-width: 560px) {
  .surface { padding: 11px; }
  .bar-row { grid-template-columns: minmax(60px, 0.7fr) minmax(80px, 1.5fr) minmax(54px, auto); gap: 7px; }
  .metric-value { font-size: 18px; }
}
`;

export function buildAiHtmlMockRendererScript(
  blocks: AiHtmlMockPreviewBlock[],
  queryIds: string[] = [],
): string {
  assertBlocks(blocks);
  assertQueryIds(queryIds);
  const config = serializeForInlineScript({
    version: AI_HTML_MOCK_RENDERER_VERSION,
    queryIds,
    blocks: blocks.map((block) => ({
      blockId: block.blockId,
      label: block.label,
      kind: block.kind,
      queryIds: [...block.queryIds],
    })),
  });
  const styles = serializeForInlineScript(MOCK_RENDERER_STYLES);

  return `(() => {
  'use strict';
  const config = ${config};
  const styles = ${styles};
  const safeIdPattern = /^[A-Za-z][A-Za-z0-9_-]{0,127}$/;
  const numberFormatter = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });

  const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  const safeText = (value, fallback) => {
    if (value === null || value === undefined || value === '') return fallback || '—';
    if (typeof value === 'boolean') return value ? '是' : '否';
    if (typeof value === 'number') return Number.isFinite(value) ? numberFormatter.format(value) : '—';
    if (typeof value !== 'string') return fallback || '—';
    return value.slice(0, 240);
  };
  const element = (tagName, className, text) => {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const blockSelector = (blockId) => '[data-ai-block-id="' + blockId + '"]';
  const directMockHost = (block, queryId) => Array.from(block.children).find((child) => (
    child instanceof HTMLElement && child.dataset.sanqingqiMockQuery === queryId
  ));
  const ensureRoot = (block, queryId) => {
    let host = directMockHost(block, queryId);
    if (!host) {
      host = document.createElement('div');
      host.dataset.sanqingqiMockQuery = queryId;
      host.dataset.sanqingqiMockRenderer = config.version;
      block.append(host);
    }
    host.style.setProperty('display', 'block', 'important');
    host.style.setProperty('visibility', 'visible', 'important');
    host.style.setProperty('opacity', '1', 'important');
    host.style.setProperty('width', '100%', 'important');
    host.style.setProperty('min-width', '0', 'important');
    host.style.setProperty('margin', '8px 0 0', 'important');
    return host.shadowRoot || host.attachShadow({ mode: 'open' });
  };
  const renderSurface = (block, queryId, content) => {
    const root = ensureRoot(block, queryId);
    const style = document.createElement('style');
    style.textContent = styles;
    const surface = element('section', 'surface');
    surface.dataset.queryId = queryId;
    surface.append(content);
    root.replaceChildren(style, surface);
  };
  const renderStatus = (block, queryId, state, message) => {
    const content = element('div', state, message);
    content.setAttribute('role', state === 'error' ? 'alert' : 'status');
    renderSurface(block, queryId, content);
  };
  const assertResult = (result, queryId) => {
    if (!isRecord(result) || result.mode !== 'mock' || result.publishable !== false) {
      throw new TypeError('模拟结果门禁无效');
    }
    if (result.queryId !== queryId || !Array.isArray(result.fields) || !Array.isArray(result.rows)) {
      throw new TypeError('模拟结果上下文无效');
    }
    if (result.fields.length > 128 || result.rows.length > 200) {
      throw new TypeError('模拟结果超过渲染上限');
    }
    const keys = new Set();
    result.fields.forEach((field) => {
      if (!isRecord(field) || typeof field.key !== 'string' || !field.key || keys.has(field.key)) {
        throw new TypeError('模拟字段元数据无效');
      }
      keys.add(field.key);
    });
    result.rows.forEach((row) => {
      if (!isRecord(row)) throw new TypeError('模拟数据行无效');
      Object.keys(row).forEach((key) => {
        if (!keys.has(key)) throw new TypeError('模拟数据包含未知字段');
        const value = row[key];
        if (typeof value === 'number' && !Number.isFinite(value)) throw new TypeError('模拟数值无效');
        if (value !== null && typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
          throw new TypeError('模拟数据值类型无效');
        }
      });
      keys.forEach((key) => {
        if (!Object.prototype.hasOwnProperty.call(row, key)) throw new TypeError('模拟数据缺少字段');
      });
    });
    return result;
  };
  const renderMetrics = (block, queryId, result) => {
    if (result.rows.length === 0) {
      renderStatus(block, queryId, 'empty', '当前模拟筛选没有结果');
      return;
    }
    let fields = result.fields.filter((field) => field.role === 'measure' || field.dataType === 'number');
    if (fields.length === 0) fields = result.fields;
    const metrics = element('div', 'metrics');
    fields.slice(0, 4).forEach((field) => {
      const item = element('div', 'metric');
      item.append(
        element('div', 'metric-label', safeText(field.label, field.key)),
        element('div', 'metric-value', safeText(result.rows[0][field.key])),
      );
      metrics.append(item);
    });
    renderSurface(block, queryId, metrics);
  };
  const renderBars = (block, queryId, result) => {
    const dimension = result.fields.find((field) => field.role !== 'measure');
    const measure = result.fields.find((field) => field.role === 'measure')
      || result.fields.find((field) => field.dataType === 'number');
    if (!dimension || !measure || result.rows.length < 2) {
      renderMetrics(block, queryId, result);
      return;
    }
    const values = result.rows.slice(0, 10).map((row) => ({
      label: safeText(row[dimension.key]),
      value: typeof row[measure.key] === 'number' && Number.isFinite(row[measure.key]) ? row[measure.key] : 0,
    }));
    const maximum = Math.max(1, ...values.map((item) => Math.abs(item.value)));
    const bars = element('div', 'bars');
    values.forEach((item) => {
      const row = element('div', 'bar-row');
      const track = element('div', 'bar-track');
      const fill = element('div', 'bar-fill');
      fill.style.width = Math.max(2, Math.round((Math.abs(item.value) / maximum) * 100)) + '%';
      track.append(fill);
      row.append(
        element('div', 'bar-label', item.label),
        track,
        element('div', 'bar-value', safeText(item.value)),
      );
      bars.append(row);
    });
    renderSurface(block, queryId, bars);
  };
  const renderTable = (block, queryId, result) => {
    if (result.rows.length === 0) {
      renderStatus(block, queryId, 'empty', '当前模拟筛选没有结果');
      return;
    }
    const fields = result.fields.slice(0, 8);
    const wrap = element('div', 'table-wrap');
    const table = document.createElement('table');
    const head = document.createElement('thead');
    const headRow = document.createElement('tr');
    fields.forEach((field) => headRow.append(element('th', '', safeText(field.label, field.key))));
    head.append(headRow);
    const body = document.createElement('tbody');
    result.rows.slice(0, 20).forEach((dataRow) => {
      const row = document.createElement('tr');
      fields.forEach((field) => {
        const cell = element('td', '', safeText(dataRow[field.key]));
        if (field.dataType === 'number') cell.dataset.numeric = 'true';
        row.append(cell);
      });
      body.append(row);
    });
    table.append(head, body);
    wrap.append(table);
    if (result.rows.length > 20) wrap.append(element('div', 'more', '仅展示前 20 行模拟数据'));
    renderSurface(block, queryId, wrap);
  };
  const renderResult = (block, blockConfig, queryId, rawResult) => {
    try {
      const result = assertResult(rawResult, queryId);
      if (blockConfig.kind === 'metric') renderMetrics(block, queryId, result);
      else if (blockConfig.kind === 'table') renderTable(block, queryId, result);
      else if (blockConfig.kind === 'visualization') renderBars(block, queryId, result);
      else if (result.rows.length > 1) renderTable(block, queryId, result);
      else renderMetrics(block, queryId, result);
    } catch (_) {
      renderStatus(block, queryId, 'error', '该区块的模拟数据格式无效');
    }
  };
  const bindBlock = (blockConfig) => {
    if (!safeIdPattern.test(blockConfig.blockId)) return;
    const block = document.querySelector(blockSelector(blockConfig.blockId));
    if (!block) return;
    blockConfig.queryIds.forEach((queryId) => renderStatus(block, queryId, 'loading', '正在生成模拟数据'));
    block.addEventListener('sanqingqi:query-result', (event) => {
      const detail = event instanceof CustomEvent && isRecord(event.detail) ? event.detail : {};
      const queryId = typeof detail.queryId === 'string' ? detail.queryId : '';
      if (!blockConfig.queryIds.includes(queryId)) return;
      renderResult(block, blockConfig, queryId, detail.result);
    });
    block.addEventListener('sanqingqi:query-error', (event) => {
      const detail = event instanceof CustomEvent && isRecord(event.detail) ? event.detail : {};
      const queryId = typeof detail.queryId === 'string' ? detail.queryId : '';
      if (!blockConfig.queryIds.includes(queryId)) return;
      renderStatus(block, queryId, 'error', '该区块的模拟查询暂时失败');
    });
  };

  config.blocks.forEach(bindBlock);
  const queryTargets = Object.fromEntries(config.queryIds.map((queryId) => [
    queryId,
    config.blocks.filter((block) => block.queryIds.includes(queryId)),
  ]));
  config.queryIds.forEach((queryId) => {
    window.SanqingqiBI.query(queryId, {}).then((result) => {
      (queryTargets[queryId] || []).forEach((blockConfig) => {
        const block = document.querySelector(blockSelector(blockConfig.blockId));
        if (block) renderResult(block, blockConfig, queryId, result);
      });
    }).catch(() => {
      (queryTargets[queryId] || []).forEach((blockConfig) => {
        const block = document.querySelector(blockSelector(blockConfig.blockId));
        if (block) renderStatus(block, queryId, 'error', '该区块的模拟查询暂时失败');
      });
    });
  });
  document.documentElement.dataset.sanqingqiMockRenderer = config.version;
})();`;
}

function assertBlocks(blocks: AiHtmlMockPreviewBlock[]): void {
  if (!Array.isArray(blocks) || blocks.length > 2048) {
    throw new TypeError("mock renderer blocks must be a bounded array");
  }
  const blockIds = new Set<string>();
  blocks.forEach((block) => {
    if (
      !block ||
      typeof block !== "object" ||
      !SAFE_ID_PATTERN.test(block.blockId) ||
      blockIds.has(block.blockId) ||
      typeof block.label !== "string" ||
      !block.label.trim() ||
      block.label.length > 256 ||
      !BLOCK_KINDS.has(block.kind) ||
      !Array.isArray(block.queryIds) ||
      block.queryIds.some((queryId) => !SAFE_ID_PATTERN.test(queryId))
    ) {
      throw new TypeError("mock renderer block contract is invalid");
    }
    blockIds.add(block.blockId);
  });
}

function assertQueryIds(queryIds: string[]): void {
  if (
    !Array.isArray(queryIds) ||
    queryIds.length > 2048 ||
    new Set(queryIds).size !== queryIds.length ||
    queryIds.some((queryId) => !SAFE_ID_PATTERN.test(queryId))
  ) {
    throw new TypeError("mock renderer queryIds contract is invalid");
  }
}

function serializeForInlineScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/&/g, "\\u0026")
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
