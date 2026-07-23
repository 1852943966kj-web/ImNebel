<template>
  <main class="sandbox-poc" data-testid="ai-html-sandbox-poc">
    <header class="sandbox-poc__header">
      <div>
        <div class="sandbox-poc__eyebrow">M0-02/03 / RUNTIME POC</div>
        <h1>自由 HTML 安全运行时</h1>
      </div>
      <div class="sandbox-poc__actions">
        <span :class="['runtime-state', { 'runtime-state--ready': runtimeReady }]">
          <span class="runtime-state__dot" />
          {{ runtimeReady ? '运行中' : '等待 iframe' }}
        </span>
        <a-tooltip title="重新装载沙箱">
          <a-button
            data-testid="sandbox-reload"
            aria-label="重新装载沙箱"
            @click="reloadSandbox"
          >
            <template #icon><ReloadOutlined /></template>
          </a-button>
        </a-tooltip>
      </div>
    </header>

    <div class="sandbox-poc__workspace">
      <section class="sandbox-poc__preview" aria-label="AI HTML 预览">
        <AiHtmlSandboxHost
          ref="sandboxHost"
          :key="sandboxRevision"
          dashboard-id="sandbox_poc"
          :artifact-version="artifactVersion"
          :html="currentAsset.html"
          :styles="currentAsset.styles"
          :trusted-script="currentAsset.script"
          :query-ids="mockQueryIds"
          :query-resolver="resolveMockQuery"
          :query-timeout-ms="600"
          title="AI 生成经营仪表盘安全预览"
          @loaded="handleLoaded"
          @ready="handleReady"
          @runtime-error="handleRuntimeError"
          @runtime-message="handleRuntimeMessage"
          @message-rejected="handleRejectedMessage"
          @host-error="handleHostError"
        />
      </section>

      <aside class="sandbox-poc__diagnostics" aria-label="沙箱诊断">
        <div class="block-editor" data-testid="block-editor">
          <div class="diagnostics-title">
            <EditOutlined />
            <span>局部调整</span>
          </div>
          <div class="block-tree" data-testid="block-tree">
            <button
              v-for="block in editableBlocks"
              :key="block.blockId"
              type="button"
              :class="{ active: selectedBlockId === block.blockId }"
              :data-block-id="block.blockId"
              @click="selectBlock(block.blockId)"
            >
              <span>{{ block.label }}</span>
              <small>{{ block.queryIds.length ? block.queryIds.join(', ') : '静态区块' }}</small>
            </button>
          </div>
          <div class="patch-form">
            <label for="block-patch-text">区块标题</label>
            <a-input
              id="block-patch-text"
              v-model:value="patchText"
              data-testid="block-patch-text"
              :disabled="selectedBlockId !== 'heading'"
              placeholder="选择页头区块后修改"
            />
            <label for="block-patch-color">文字颜色</label>
            <a-select
              id="block-patch-color"
              v-model:value="patchColor"
              data-testid="block-patch-color"
              :options="patchColorOptions"
              style="width: 100%"
            />
            <div class="patch-actions">
              <a-button
                data-testid="apply-block-patch"
                type="primary"
                :disabled="!selectedBlockId"
                @click="applySelectedBlockPatch"
              >应用补丁</a-button>
              <a-button
                data-testid="undo-block-patch"
                aria-label="撤销补丁"
                :disabled="!canUndoPatch"
                @click="undoBlockPatch"
              >
                <template #icon><UndoOutlined /></template>
              </a-button>
            </div>
            <p class="patch-result" data-testid="patch-result">
              {{ lastPatchFiles.length ? `已更新 ${lastPatchFiles.join(' / ')}` : '尚未应用补丁' }}
            </p>
          </div>
        </div>

        <div class="diagnostics-title">
          <SafetyCertificateOutlined />
          <span>隔离诊断</span>
        </div>

        <dl class="diagnostics-list">
          <div>
            <dt>父页面 DOM</dt>
            <dd :data-state="probe.parentDom">{{ probeLabel(probe.parentDom) }}</dd>
          </div>
          <div>
            <dt>localStorage</dt>
            <dd :data-state="probe.localStorage">{{ probeLabel(probe.localStorage) }}</dd>
          </div>
          <div>
            <dt>Cookie</dt>
            <dd :data-state="probe.cookie">{{ probeLabel(probe.cookie) }}</dd>
          </div>
          <div>
            <dt>外部网络</dt>
            <dd :data-state="probe.network">{{ probeLabel(probe.network) }}</dd>
          </div>
          <div>
            <dt>消息源</dt>
            <dd :data-state="runtimeReady ? 'blocked' : 'pending'">
              {{ runtimeReady ? '已验证' : '待验证' }}
            </dd>
          </div>
        </dl>

        <div class="diagnostics-section">
          <div class="diagnostics-section__label">宿主存活探针</div>
          <button
            type="button"
            class="heartbeat-button"
            data-testid="parent-heartbeat"
            @click="heartbeat += 1"
          >
            父页交互 {{ heartbeat }}
          </button>
        </div>

        <div class="diagnostics-section diagnostics-section--events">
          <div class="diagnostics-section__label">
            运行时事件
            <span data-testid="runtime-event-count">{{ runtimeEvents.length }}</span>
          </div>
          <ol class="event-list" data-testid="runtime-events">
            <li v-for="event in visibleEvents" :key="event.id">
              <span>{{ event.type }}</span>
              <time>{{ event.time }}</time>
            </li>
          </ol>
          <p v-if="runtimeError" class="runtime-error" data-testid="runtime-error">
            {{ runtimeError }}
          </p>
          <p class="rejection-count" data-testid="rejection-count">
            已拒绝消息 {{ rejectionCount }} 条
          </p>
        </div>
      </aside>
    </div>
  </main>
</template>

<script setup lang="ts">
import { computed, nextTick, reactive, ref } from 'vue';
import { EditOutlined, ReloadOutlined, SafetyCertificateOutlined, UndoOutlined } from '@ant-design/icons-vue';
import type { AiHtmlEditableBlock, AiHtmlRuntimeMessage } from '@sanqingqi/schemas';
import {
  applyAiHtmlScopedBlockPatch,
  type AiHtmlEditableAssetSource,
} from '@shared/aiHtmlBlockPatch';
import type { AiHtmlQueryResolver } from '@shared/aiHtmlQueryBridge';
import AiHtmlSandboxHost from '../../components/ai-html/AiHtmlSandboxHost.vue';

type ProbeState = 'pending' | 'blocked' | 'exposed';

const sandboxRevision = ref(1);
const artifactVersion = computed(() => `poc-${sandboxRevision.value}`);
const sandboxHost = ref<InstanceType<typeof AiHtmlSandboxHost> | null>(null);
const runtimeReady = ref(false);
const runtimeError = ref('');
const rejectionCount = ref(0);
const heartbeat = ref(0);
const eventSequence = ref(0);
const runtimeEvents = ref<Array<{ id: number; type: string; time: string }>>([]);
const visibleEvents = computed(() => runtimeEvents.value.slice(-6).reverse());
const probe = reactive<Record<'parentDom' | 'localStorage' | 'cookie' | 'network', ProbeState>>({
  parentDom: 'pending',
  localStorage: 'pending',
  cookie: 'pending',
  network: 'pending',
});
const editableBlocks: AiHtmlEditableBlock[] = [
  {
    blockId: 'heading',
    label: '页头',
    kind: 'section',
    selector: '[data-ai-block-id="heading"]',
    queryIds: [],
  },
  {
    blockId: 'metrics',
    label: '核心指标',
    kind: 'metric',
    selector: '[data-ai-block-id="metrics"]',
    queryIds: ['weekly_revenue'],
  },
  {
    blockId: 'trend',
    label: '收入趋势',
    kind: 'visualization',
    selector: '[data-ai-block-id="trend"]',
    queryIds: ['weekly_revenue'],
  },
  {
    blockId: 'ranking',
    label: '城市贡献',
    kind: 'visualization',
    selector: '[data-ai-block-id="ranking"]',
    queryIds: ['city_contribution'],
  },
];
const selectedBlockId = ref('heading');
const patchText = ref('区域增长与风险总览');
const patchColor = ref('#184f43');
const patchColorOptions = [
  { label: '松绿色', value: '#184f43' },
  { label: '深蓝色', value: '#245b8f' },
  { label: '暖橙色', value: '#b84f2f' },
];
const patchHistory = ref<AiHtmlEditableAssetSource[]>([]);
const lastPatchFiles = ref<string[]>([]);
const canUndoPatch = computed(() => patchHistory.value.length > 0);

const untrustedInlineScriptProbe = '<script>window.__untrustedInlineExecuted = true; '
  + "window.location.href = '/ai-html-self-target';<" + '/script>';
const untrustedMetaRefreshProbe = '<meta http-equiv="refresh" content="0; url=/ai-html-meta-target">';
const demoHtml = untrustedInlineScriptProbe + untrustedMetaRefreshProbe + `
<main class="executive-dashboard">
  <header class="dashboard-heading" data-ai-block-id="heading">
    <div>
      <p class="dashboard-kicker">NORTH REGION / WEEK 28</p>
      <h1 data-ai-edit-key="title">区域经营脉搏</h1>
    </div>
    <div class="dashboard-freshness"><span></span><b id="data-freshness">正在查询</b></div>
  </header>

  <section class="metric-grid" data-ai-block-id="metrics">
    <article class="metric metric--revenue">
      <span data-ai-edit-key="title">本月收入</span>
      <strong id="metric-revenue">--</strong>
      <small id="metric-growth" class="positive">正在加载</small>
    </article>
    <article class="metric metric--margin">
      <span>贡献毛利率</span>
      <strong id="metric-margin">--</strong>
      <small id="metric-margin-note" class="positive">正在加载</small>
    </article>
    <article class="metric metric--risk">
      <span>逾期应收</span>
      <strong id="metric-overdue">--</strong>
      <small id="metric-overdue-note" class="negative">正在加载</small>
    </article>
  </section>

  <section class="dashboard-body">
    <article class="trend-panel" data-ai-block-id="trend">
      <div class="panel-heading">
        <div><span data-ai-edit-key="title">收入趋势</span><strong>近 12 周</strong></div>
        <div class="range-switch" role="group" aria-label="趋势周期">
          <button type="button" data-range="quarter" class="active">季度</button>
          <button type="button" data-range="year">年度</button>
        </div>
      </div>
      <div class="trend-chart" aria-label="收入趋势图">
        <div class="axis-labels"><span>240万</span><span>160万</span><span>80万</span><span>0</span></div>
        <svg viewBox="0 0 760 260" role="img" aria-label="十二周收入折线">
          <g class="grid-lines">
            <line x1="0" y1="24" x2="760" y2="24"/><line x1="0" y1="94" x2="760" y2="94"/>
            <line x1="0" y1="164" x2="760" y2="164"/><line x1="0" y1="234" x2="760" y2="234"/>
          </g>
          <path class="area" d="M0 204 L69 188 L138 199 L207 154 L276 168 L345 126 L414 141 L483 92 L552 108 L621 70 L690 82 L760 38 L760 234 L0 234 Z"/>
          <path class="line" d="M0 204 L69 188 L138 199 L207 154 L276 168 L345 126 L414 141 L483 92 L552 108 L621 70 L690 82 L760 38"/>
          <g class="points"><circle cx="0" cy="204" r="4"/><circle cx="207" cy="154" r="4"/><circle cx="483" cy="92" r="4"/><circle cx="760" cy="38" r="5"/></g>
        </svg>
        <div class="x-labels"><span>W17</span><span>W20</span><span>W23</span><span>W26</span><span>W28</span></div>
      </div>
    </article>

    <article class="ranking-panel" data-ai-block-id="ranking">
      <div class="panel-heading"><div><span data-ai-edit-key="title">城市贡献</span><strong>收入占比</strong></div></div>
      <ol class="ranking-list">
        <li><div><b>01</b><span>--</span><strong>--</strong></div><i style="--value: 0%"></i></li>
        <li><div><b>02</b><span>--</span><strong>--</strong></div><i style="--value: 0%"></i></li>
        <li><div><b>03</b><span>--</span><strong>--</strong></div><i style="--value: 0%"></i></li>
        <li><div><b>04</b><span>--</span><strong>--</strong></div><i style="--value: 0%"></i></li>
        <li><div><b>05</b><span>--</span><strong>--</strong></div><i style="--value: 0%"></i></li>
      </ol>
    </article>
  </section>
</main>`;

const demoStyles = `
:root { color-scheme: light; font-family: Inter, "PingFang SC", "Microsoft YaHei", sans-serif; }
* { box-sizing: border-box; }
body { margin: 0; min-width: 320px; color: #17212b; background: #f4f6f5; }
button { font: inherit; }
.executive-dashboard { min-height: 100vh; padding: 32px; }
.dashboard-heading { display: flex; align-items: flex-end; justify-content: space-between; margin-bottom: 24px; }
.dashboard-kicker { margin: 0 0 7px; color: #728078; font-size: 11px; font-weight: 700; letter-spacing: 0; }
.dashboard-heading h1 { margin: 0; font-size: 28px; line-height: 1.2; letter-spacing: 0; }
.dashboard-freshness { display: flex; align-items: center; gap: 7px; color: #536159; font-size: 12px; }
.dashboard-freshness b { font-weight: 400; }
.dashboard-freshness span { width: 8px; height: 8px; border-radius: 50%; background: #159b68; box-shadow: 0 0 0 4px rgba(21, 155, 104, .12); }
.metric-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; margin-bottom: 14px; }
.metric { min-height: 132px; padding: 20px; border: 1px solid #e1e5e2; border-top: 3px solid #2e6e5b; border-radius: 6px; background: #fff; }
.metric--margin { border-top-color: #296aa3; }
.metric--risk { border-top-color: #d36b45; }
.metric > span { display: block; margin-bottom: 15px; color: #68746d; font-size: 12px; }
.metric strong { display: block; overflow-wrap: anywhere; font-size: 25px; line-height: 1.2; letter-spacing: 0; }
.metric small { display: block; margin-top: 10px; font-size: 11px; }
.positive { color: #13875b; } .negative { color: #c45132; }
.dashboard-body { display: grid; grid-template-columns: minmax(0, 1.65fr) minmax(280px, .8fr); gap: 14px; }
.trend-panel, .ranking-panel { min-height: 390px; padding: 20px; border: 1px solid #e1e5e2; border-radius: 6px; background: #fff; }
.panel-heading { display: flex; align-items: center; justify-content: space-between; min-height: 42px; }
.panel-heading span, .panel-heading strong { display: block; }
.panel-heading span { color: #68746d; font-size: 12px; }
.panel-heading strong { margin-top: 4px; font-size: 15px; }
.range-switch { display: inline-flex; padding: 3px; border: 1px solid #e1e5e2; border-radius: 5px; background: #f6f7f6; }
.range-switch button { min-width: 48px; height: 27px; padding: 0 8px; border: 0; border-radius: 3px; color: #667169; background: transparent; cursor: pointer; font-size: 11px; }
.range-switch button.active { color: #fff; background: #245f4e; }
.trend-chart { position: relative; height: 295px; margin-top: 18px; padding: 0 0 28px 46px; }
.trend-chart svg { width: 100%; height: 100%; overflow: visible; }
.axis-labels { position: absolute; inset: 0 auto 28px 0; display: flex; flex-direction: column; justify-content: space-between; color: #97a099; font-size: 10px; }
.grid-lines line { stroke: #e9ecea; stroke-width: 1; }
.area { fill: rgba(36, 95, 78, .10); }
.line { fill: none; stroke: #245f4e; stroke-linecap: round; stroke-linejoin: round; stroke-width: 4; }
.points circle { fill: #fff; stroke: #245f4e; stroke-width: 3; }
.x-labels { display: flex; justify-content: space-between; color: #879089; font-size: 10px; transform: translateY(3px); }
.ranking-list { display: grid; gap: 22px; margin: 26px 0 0; padding: 0; list-style: none; }
.ranking-list li div { display: grid; grid-template-columns: 28px 1fr auto; align-items: center; gap: 8px; }
.ranking-list b { color: #a0a8a2; font-size: 10px; }
.ranking-list span { font-size: 13px; font-weight: 600; }
.ranking-list strong { font-size: 12px; font-weight: 600; }
.ranking-list i { display: block; width: 100%; height: 5px; margin-top: 8px; overflow: hidden; border-radius: 2px; background: #edf0ee; }
.ranking-list i::before { display: block; width: var(--value); height: 100%; background: #db8a55; content: ""; transition: width .25s ease; }
@media (max-width: 760px) {
  .executive-dashboard { padding: 18px; }
  .metric-grid, .dashboard-body { grid-template-columns: 1fr; }
  .dashboard-heading { align-items: flex-start; gap: 16px; }
  .dashboard-heading h1 { font-size: 23px; }
}
`;

const demoScript = `
(() => {
  const runtimeInstanceId = 'instance_' + Date.now() + '_' + Math.random().toString(36).slice(2);
  const buttons = [...document.querySelectorAll('[data-range]')];
  const dashboard = document.querySelector('.executive-dashboard');
  const currency = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', maximumFractionDigits: 0 });

  const renderSummary = (result) => {
    const row = Array.isArray(result.rows) ? result.rows[0] || {} : {};
    document.querySelector('#metric-revenue').textContent = currency.format(Number(row.revenue || 0));
    document.querySelector('#metric-growth').textContent = '同比 +' + Number(row.growth || 0).toFixed(1) + '%';
    document.querySelector('#metric-margin').textContent = Number(row.margin || 0).toFixed(1) + '%';
    document.querySelector('#metric-margin-note').textContent = '目标以上 ' + Number(row.marginAboveTarget || 0).toFixed(1) + 'pt';
    document.querySelector('#metric-overdue').textContent = currency.format(Number(row.overdue || 0));
    document.querySelector('#metric-overdue-note').textContent = '需关注 ' + Number(row.overdueCount || 0) + ' 笔';
  };
  const renderRanking = (result) => {
    const rows = Array.isArray(result.rows) ? result.rows : [];
    const items = [...document.querySelectorAll('.ranking-list li')];
    const maxValue = Math.max(1, ...rows.map((row) => Number(row.value || 0)));
    items.forEach((item, index) => {
      const row = rows[index] || {};
      item.querySelector('span').textContent = String(row.city || '--');
      item.querySelector('strong').textContent = row.value ? '¥ ' + (Number(row.value) / 1000000).toFixed(2) + 'm' : '--';
      item.querySelector('i').style.setProperty('--value', String(Math.round(Number(row.value || 0) / maxValue * 100)) + '%');
    });
  };
  const loadDashboard = async (range, options) => {
    const settings = options && typeof options === 'object' ? options : {};
    dashboard.dataset.queryState = 'loading';
    buttons.forEach((button) => {
      button.disabled = true;
      button.classList.toggle('active', button.dataset.range === range);
    });
    try {
      const payload = { range };
      if (settings.delayMs) payload.delayMs = settings.delayMs;
      const [summary, ranking] = await Promise.all([
        window.SanqingqiBI.query('weekly_revenue', payload, settings),
        window.SanqingqiBI.query('city_contribution', payload, settings),
      ]);
      renderSummary(summary);
      renderRanking(ranking);
      dashboard.dataset.renderVersion = String(summary.dataRevision) + ':' + String(ranking.dataRevision);
      dashboard.dataset.queryState = 'ready';
      document.querySelector('#data-freshness').textContent = '数据版本 ' + String(summary.dataRevision);
      window.SanqingqiBI.ready({
        queryBridge: {
          range,
          renderVersion: dashboard.dataset.renderVersion,
          runtimeInstanceId,
        },
      });
      return { summary, ranking };
    } catch (error) {
      dashboard.dataset.queryState = 'error';
      document.querySelector('#data-freshness').textContent = '查询失败';
      window.SanqingqiBI.reportError(error, { kind: 'query', code: error.code || 'QUERY_FAILED' });
      throw error;
    } finally {
      buttons.forEach((button) => { button.disabled = false; });
    }
  };

  buttons.forEach((button) => {
    button.addEventListener('click', () => loadDashboard(button.dataset.range || 'quarter').catch(() => undefined));
  });
  window.__queryBridgePoc = Object.freeze({ runtimeInstanceId, loadDashboard });

  const securityProbe = {};
  try {
    void window.parent.document.body;
    securityProbe.parentDom = 'exposed';
  } catch (_) {
    securityProbe.parentDom = 'blocked';
  }
  try {
    window.localStorage.getItem('accessToken');
    securityProbe.localStorage = 'exposed';
  } catch (_) {
    securityProbe.localStorage = 'blocked';
  }
  try {
    securityProbe.cookie = document.cookie ? 'exposed' : 'blocked';
  } catch (_) {
    securityProbe.cookie = 'blocked';
  }

  fetch('https://sandbox-probe.invalid/runtime-check')
    .then(() => { securityProbe.network = 'exposed'; })
    .catch(() => { securityProbe.network = 'blocked'; })
    .finally(() => window.SanqingqiBI.ready({ securityProbe }));
  loadDashboard('quarter').catch(() => undefined);
})();`;

const currentAsset = reactive<AiHtmlEditableAssetSource>({
  html: demoHtml,
  styles: demoStyles,
  script: demoScript,
});

const mockQueryIds = ['weekly_revenue', 'city_contribution'];
let mockDataRevision = 0;

const resolveMockQuery: AiHtmlQueryResolver = async ({ queryId, payload, signal }) => {
  const requestedDelay = Number(payload.delayMs || 90);
  const delayMs = Number.isFinite(requestedDelay) ? Math.min(2_000, Math.max(0, requestedDelay)) : 90;
  await waitForMockQuery(delayMs, signal);
  mockDataRevision += 1;
  const dataRevision = `mock_${mockDataRevision}`;
  const range = payload.range === 'year' ? 'year' : 'quarter';

  if (queryId === 'weekly_revenue') {
    const isYear = range === 'year';
    return {
      dataRevision,
      range,
      rows: [{
        revenue: isYear ? 10_284_600 : 8_426_190,
        growth: isYear ? 23.7 : 18.4,
        margin: isYear ? 38.1 : 36.8,
        marginAboveTarget: isYear ? 3.4 : 2.1,
        overdue: isYear ? 284_300 : 319_600,
        overdueCount: isYear ? 5 : 7,
      }],
    };
  }
  if (queryId === 'city_contribution') {
    const values = range === 'year'
      ? [2_620_000, 2_240_000, 1_780_000, 1_360_000, 1_080_000]
      : [2_410_000, 1_860_000, 1_530_000, 1_180_000, 920_000];
    return {
      dataRevision,
      range,
      rows: ['杭州', '南京', '苏州', '宁波', '合肥'].map((city, index) => ({ city, value: values[index] })),
    };
  }
  throw new Error(`未配置模拟查询 ${queryId}`);
};

function waitForMockQuery(delayMs: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('查询已取消', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', handleAbort);
      resolve();
    }, delayMs);
    const handleAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('查询已取消', 'AbortError'));
    };
    signal.addEventListener('abort', handleAbort, { once: true });
  });
}

function selectBlock(blockId: string) {
  if (!editableBlocks.some((block) => block.blockId === blockId)) return;
  selectedBlockId.value = blockId;
  sandboxHost.value?.focusBlock(blockId);
}

function applySelectedBlockPatch() {
  const blockId = selectedBlockId.value;
  if (!blockId) return;
  const text = patchText.value.trim();
  const result = applyAiHtmlScopedBlockPatch(currentAsset, editableBlocks, {
    blockId,
    textChanges: blockId === 'heading' && text
      ? [{ editKey: 'title', text: text.slice(0, 80) }]
      : undefined,
    styleDeclarations: {
      'background-color': '#eef7f3',
      'border-radius': '6px',
      color: patchColor.value,
      padding: '16px',
    },
    runtimeAttributes: {
      'data-ai-patch-block': blockId,
      'data-ai-patch-state': 'applied',
    },
  });
  patchHistory.value.push({ ...currentAsset });
  if (patchHistory.value.length > 20) patchHistory.value.shift();
  Object.assign(currentAsset, result.asset);
  lastPatchFiles.value = result.changedFiles;
  reloadRuntimeAfterPatch();
}

function undoBlockPatch() {
  const previous = patchHistory.value.pop();
  if (!previous) return;
  Object.assign(currentAsset, previous);
  lastPatchFiles.value = [];
  reloadRuntimeAfterPatch();
}

function reloadRuntimeAfterPatch() {
  runtimeReady.value = false;
  runtimeError.value = '';
  runtimeEvents.value = [];
  resetProbe();
  sandboxRevision.value += 1;
}

function resetProbe() {
  probe.parentDom = 'pending';
  probe.localStorage = 'pending';
  probe.cookie = 'pending';
  probe.network = 'pending';
}

function reloadSandbox() {
  runtimeReady.value = false;
  runtimeError.value = '';
  runtimeEvents.value = [];
  resetProbe();
  sandboxRevision.value += 1;
}

function recordEvent(type: string) {
  eventSequence.value += 1;
  runtimeEvents.value.push({
    id: eventSequence.value,
    type,
    time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
  });
}

function handleLoaded() {
  recordEvent('IFRAME_LOADED');
}

function handleRuntimeMessage(message: AiHtmlRuntimeMessage) {
  recordEvent(message.type);
  if (message.type === 'BI_BLOCK_SELECTED' && message.blockId) {
    selectBlock(message.blockId);
  }
}

function handleReady(message: AiHtmlRuntimeMessage) {
  runtimeReady.value = true;
  if (message.payload?.phase === 'dom-ready' && selectedBlockId.value) {
    void nextTick(() => sandboxHost.value?.focusBlock(selectedBlockId.value));
  }
  const securityProbe = message.payload?.securityProbe;
  if (!securityProbe || typeof securityProbe !== 'object' || Array.isArray(securityProbe)) return;
  const values = securityProbe as Record<string, unknown>;
  (Object.keys(probe) as Array<keyof typeof probe>).forEach((key) => {
    if (values[key] === 'blocked' || values[key] === 'exposed') probe[key] = values[key];
  });
}

function handleRuntimeError(message: AiHtmlRuntimeMessage) {
  runtimeError.value = String(message.payload?.message || 'iframe 运行时错误');
}

function handleRejectedMessage() {
  rejectionCount.value += 1;
  recordEvent('MESSAGE_REJECTED');
}

function handleHostError(message: string) {
  runtimeError.value = message;
  recordEvent('HOST_ERROR');
}

function probeLabel(value: ProbeState) {
  if (value === 'blocked') return '已隔离';
  if (value === 'exposed') return '存在暴露';
  return '检测中';
}
</script>

<style scoped>
.sandbox-poc {
  min-width: 0;
  color: #1d2935;
}

.sandbox-poc__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 64px;
  margin-bottom: 16px;
}

.sandbox-poc__eyebrow {
  margin-bottom: 4px;
  color: #77838d;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0;
}

.sandbox-poc__header h1 {
  margin: 0;
  font-size: 20px;
  line-height: 1.3;
  letter-spacing: 0;
}

.sandbox-poc__actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.runtime-state {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 32px;
  padding: 0 10px;
  border: 1px solid #e0e4e7;
  border-radius: 5px;
  color: #697681;
  background: #fff;
  font-size: 12px;
}

.runtime-state__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #a6adb3;
}

.runtime-state--ready .runtime-state__dot {
  background: #159b68;
}

.sandbox-poc__workspace {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 250px;
  gap: 16px;
  min-height: 640px;
}

.sandbox-poc__preview {
  min-width: 0;
  height: min(720px, calc(100dvh - 172px));
  min-height: 560px;
}

.sandbox-poc__diagnostics {
  min-width: 0;
  max-height: min(720px, calc(100dvh - 172px));
  padding-left: 16px;
  padding-right: 4px;
  overflow-y: auto;
  border-left: 1px solid #e1e5e8;
}

.block-editor {
  padding-bottom: 20px;
  border-bottom: 1px solid #e1e5e8;
}

.block-tree {
  display: grid;
  gap: 5px;
  margin-top: 8px;
}

.block-tree button {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 36px;
  padding: 7px 9px;
  border: 1px solid transparent;
  border-radius: 4px;
  color: #53616b;
  background: transparent;
  cursor: pointer;
  text-align: left;
}

.block-tree button:hover {
  background: #f3f5f4;
}

.block-tree button.active {
  border-color: #a8c6bb;
  color: #174f40;
  background: #eef7f3;
}

.block-tree span {
  min-width: 0;
  overflow: hidden;
  font-size: 12px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.block-tree small {
  max-width: 100px;
  overflow: hidden;
  color: #929ca2;
  font-family: Consolas, monospace;
  font-size: 9px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.patch-form {
  display: grid;
  gap: 7px;
  margin-top: 14px;
}

.patch-form label {
  color: #75818a;
  font-size: 10px;
  font-weight: 600;
}

.patch-actions {
  display: grid;
  grid-template-columns: 1fr 40px;
  gap: 7px;
  margin-top: 4px;
}

.patch-result {
  min-height: 16px;
  margin: 0;
  color: #89939a;
  font-size: 10px;
}

.diagnostics-title {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  color: #263642;
  font-size: 14px;
  font-weight: 600;
}

.diagnostics-list {
  margin: 12px 0 0;
}

.diagnostics-list > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 38px;
  border-bottom: 1px solid #edf0f2;
}

.diagnostics-list dt {
  color: #6c7881;
  font-size: 12px;
}

.diagnostics-list dd {
  margin: 0;
  color: #8a949b;
  font-size: 12px;
  font-weight: 600;
}

.diagnostics-list dd[data-state='blocked'] {
  color: #15845b;
}

.diagnostics-list dd[data-state='exposed'] {
  color: #c2412d;
}

.diagnostics-section {
  margin-top: 24px;
}

.diagnostics-section__label {
  display: flex;
  justify-content: space-between;
  margin-bottom: 9px;
  color: #7a858d;
  font-size: 11px;
  font-weight: 600;
}

.heartbeat-button {
  width: 100%;
  height: 34px;
  border: 1px solid #d9dfe2;
  border-radius: 5px;
  color: #30424f;
  background: #fff;
  cursor: pointer;
  font-size: 12px;
}

.heartbeat-button:hover {
  border-color: #7a9086;
}

.event-list {
  display: grid;
  gap: 7px;
  max-height: 190px;
  margin: 0;
  padding: 0;
  overflow: auto;
  list-style: none;
}

.event-list li {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  color: #52616c;
  font-family: Consolas, monospace;
  font-size: 10px;
}

.event-list span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.event-list time {
  color: #a0a8ad;
}

.runtime-error {
  margin: 12px 0 0;
  padding: 8px;
  overflow-wrap: anywhere;
  border-left: 3px solid #c45132;
  color: #a43b25;
  background: #fff6f3;
  font-size: 11px;
}

.rejection-count {
  margin: 12px 0 0;
  color: #90999f;
  font-size: 10px;
}

@media (max-width: 1000px) {
  .sandbox-poc__workspace {
    grid-template-columns: 1fr;
  }

  .sandbox-poc__preview {
    height: 620px;
  }

  .sandbox-poc__diagnostics {
    max-height: none;
    padding: 16px 0 0;
    border-top: 1px solid #e1e5e8;
    border-left: 0;
  }
}

@media (max-width: 600px) {
  .sandbox-poc__header {
    align-items: flex-start;
    gap: 12px;
  }

  .runtime-state {
    display: none;
  }

  .sandbox-poc__preview {
    height: 700px;
    min-height: 500px;
  }
}
</style>
