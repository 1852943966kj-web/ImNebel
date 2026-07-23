import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

async function readRequired(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    throw new Error(`${path} 必须存在：${error.message}`);
  }
}

function styleBlock(source) {
  return source.match(/<style[^>]*>([\s\S]*?)<\/style>/i)?.[1] || '';
}

function templateBlock(source) {
  const start = source.search(/<template[^>]*>/i);
  const end = source.lastIndexOf('</template>');
  return start >= 0 && end > start ? source.slice(start, end) : '';
}

function requireTokens(path, style, tokens) {
  for (const token of tokens) {
    assert.ok(style.includes(token), `${path} 必须使用复杂板块玻璃 token：${token}`);
  }
}

function rejectPatterns(path, style, patterns) {
  for (const [pattern, message] of patterns) {
    assert.doesNotMatch(style, pattern, `${path} ${message}`);
  }
}

const files = Object.fromEntries(await Promise.all([
  'apps/admin/src/views/semantic-model/SemanticModelWorkbenchView.vue',
  'apps/admin/src/views/semantic-model/SemanticRelationshipCanvas.vue',
  'apps/admin/src/views/ai-html/AiHtmlAssetEditorView.vue',
  'apps/admin/src/views/ai-html/AiHtmlMockPreviewView.vue',
  'apps/admin/src/views/ai-html/AiHtmlLocalPatchPanel.vue',
  'apps/admin/src/views/dashboard-center/DashboardEditorView.vue',
  'apps/admin/src/views/dashboard-center/DashboardLinkagePanel.vue',
  'apps/admin/src/views/dashboard-center/template-market/DashboardTemplateCard.vue',
  'apps/admin/src/views/dashboard-center/template-market/DashboardTemplateMarket.vue',
  'apps/admin/src/views/dashboard-center/template-market/DashboardTemplateApplyWizard.vue',
  'apps/admin/src/views/dashboard-center/template-market/DashboardTemplatePreview.vue',
].map(async (path) => [path, styleBlock(await readRequired(path))])));

const sources = Object.fromEntries(await Promise.all([
  'apps/admin/src/views/dashboard-center/DashboardEditorView.vue',
].map(async (path) => [path, await readRequired(path)])));

const sharedGlassTokens = [
  '--product-glass-panel-background',
  '--product-glass-control-background',
  '--product-glass-border',
  '--product-glass-shadow-panel',
  '--product-glass-table-row-hover-background',
];

for (const path of [
  'apps/admin/src/views/semantic-model/SemanticModelWorkbenchView.vue',
  'apps/admin/src/views/ai-html/AiHtmlAssetEditorView.vue',
  'apps/admin/src/views/dashboard-center/DashboardEditorView.vue',
]) {
  requireTokens(path, files[path], sharedGlassTokens);
}

requireTokens(
  'apps/admin/src/views/semantic-model/SemanticRelationshipCanvas.vue',
  files['apps/admin/src/views/semantic-model/SemanticRelationshipCanvas.vue'],
  [
    '--product-glass-control-background',
    '--product-glass-border',
    '--product-glass-shadow-panel',
    '--product-glass-table-row-hover-background',
  ],
);

requireTokens(
  'apps/admin/src/views/ai-html/AiHtmlMockPreviewView.vue',
  files['apps/admin/src/views/ai-html/AiHtmlMockPreviewView.vue'],
  [
    '--product-glass-control-background',
    '--product-glass-border',
    '--product-glass-panel-background',
    '--product-glass-table-row-hover-background',
    '--product-color-warning-soft',
  ],
);

requireTokens(
  'apps/admin/src/views/ai-html/AiHtmlLocalPatchPanel.vue',
  files['apps/admin/src/views/ai-html/AiHtmlLocalPatchPanel.vue'],
  [
    '--product-glass-control-background',
    '--product-glass-border',
    '--product-glass-table-row-background',
  ],
);

for (const path of [
  'apps/admin/src/views/dashboard-center/DashboardLinkagePanel.vue',
  'apps/admin/src/views/dashboard-center/template-market/DashboardTemplateCard.vue',
  'apps/admin/src/views/dashboard-center/template-market/DashboardTemplateMarket.vue',
  'apps/admin/src/views/dashboard-center/template-market/DashboardTemplateApplyWizard.vue',
  'apps/admin/src/views/dashboard-center/template-market/DashboardTemplatePreview.vue',
]) {
  requireTokens(path, files[path], [
    '--product-glass-panel-background',
    '--product-glass-control-background',
    '--product-glass-border',
    '--product-glass-shadow-panel',
  ]);
}

rejectPatterns(
  'apps/admin/src/views/semantic-model/SemanticModelWorkbenchView.vue',
  files['apps/admin/src/views/semantic-model/SemanticModelWorkbenchView.vue'],
  [
    [/\.workbench-header\s*\{[^}]*background:\s*#ffffff/i, '工作台头部不得继续使用硬编码白底'],
    [/\.resource-panel,\s*\n\.inspector-panel,\s*\n\.canvas-panel\s*\{[^}]*background:\s*#ffffff/i, '三栏主面板不得继续使用硬编码白底'],
    [/\.inspector-card\s*\{[^}]*background:\s*#fafbfc/i, '检查器卡片不得继续使用旧浅灰背景'],
  ],
);

rejectPatterns(
  'apps/admin/src/views/ai-html/AiHtmlAssetEditorView.vue',
  files['apps/admin/src/views/ai-html/AiHtmlAssetEditorView.vue'],
  [
    [/\.edit-layout\s*\{[^}]*background:\s*#fff/i, '编辑工作区外框不得继续使用硬编码白底'],
    [/\.canvas-toolbar\s*\{[^}]*background:\s*#fff/i, '画布工具栏不得继续使用硬编码白底'],
    [/\.node-list__item\s*\{[^}]*background:\s*#fff/i, '节点列表项不得继续使用硬编码白底'],
  ],
);

rejectPatterns(
  'apps/admin/src/views/dashboard-center/DashboardEditorView.vue',
  files['apps/admin/src/views/dashboard-center/DashboardEditorView.vue'],
  [
    [/\.editor-toolbar\s*\{[^}]*background:\s*#fff/i, '编辑器工具栏不得继续使用硬编码白底'],
    [/\.editor-right\s*\{[^}]*background:\s*#fff/i, '右侧属性面板不得继续使用硬编码白底'],
    [/\.asset-row\s*\{[^}]*background:\s*#fff/i, '资产行不得继续使用硬编码白底'],
    [/\.beautify-preset-card\s*\{[^}]*background:\s*#fff/i, '美化预设卡不得继续使用硬编码白底'],
  ],
);

rejectPatterns(
  'apps/admin/src/views/dashboard-center/DashboardEditorView.vue',
  templateBlock(sources['apps/admin/src/views/dashboard-center/DashboardEditorView.vue']),
  [
    [/style="[^"]*(?:background|border-color|color)\s*:\s*#(?:fafafa|1677ff|52c41a|fa8c16)/i, '高密度配置弹层不得继续使用内联旧色'],
    [/:color="[^"]*#(?:1677ff|52c41a|fa8c16)/i, '图表导入标签不得继续使用内联旧色表达类型'],
  ],
);

rejectPatterns(
  'apps/admin/src/views/dashboard-center/template-market/DashboardTemplateCard.vue',
  files['apps/admin/src/views/dashboard-center/template-market/DashboardTemplateCard.vue'],
  [
    [/\.template-card\s*\{[^}]*background:\s*#fff/i, '模板卡片不得继续使用硬编码白底'],
    [/\.template-card__actions\s*\{[^}]*background:\s*#fbfcfd/i, '模板卡片操作区不得继续使用旧浅灰背景'],
  ],
);

console.log('product glass complex sections contract passed');
