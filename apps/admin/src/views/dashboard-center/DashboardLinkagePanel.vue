<template>
  <div class="linkage-panel">
    <div class="linkage-summary">
      <div class="summary-item">
        <span class="summary-label">关系总数</span>
        <strong>{{ graph.summary.total }}</strong>
      </div>
      <div class="summary-item ok">
        <span class="summary-label">正常</span>
        <strong>{{ graph.summary.ok }}</strong>
      </div>
      <div class="summary-item missing">
        <span class="summary-label">异常</span>
        <strong>{{ graph.summary.missing }}</strong>
      </div>
      <div class="summary-item skipped">
        <span class="summary-label">自动跳过</span>
        <strong>{{ graph.summary.skipped }}</strong>
      </div>
    </div>

    <a-alert
      v-if="graph.summary.missing > 0"
      class="linkage-alert"
      type="warning"
      show-icon
      :message="'发现 ' + graph.summary.missing + ' 条失效联动'"
    />

    <a-table
      class="linkage-table"
      size="small"
      :columns="columns"
      :data-source="graph.relations"
      :pagination="graph.relations.length > 8 ? { pageSize: 8, showSizeChanger: false } : false"
      row-key="id"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'kind'">
          <a-tag :color="kindColor(record.kind)">{{ kindLabel(record.kind) }}</a-tag>
          <a-tag v-if="record.origin" :color="record.origin === 'automatic' ? 'geekblue' : 'default'">
            {{ record.origin === 'automatic' ? '自动' : '手工' }}
          </a-tag>
        </template>
        <template v-else-if="column.key === 'source'">
          <div class="cell-main">{{ record.sourceTitle }}</div>
          <div class="cell-sub">{{ record.sourceField || '-' }}</div>
          <div v-if="record.sourceAnalysisTableId || record.sourceInputNodeId" class="cell-meta">
            {{ sourceIdentity(record) }}
          </div>
        </template>
        <template v-else-if="column.key === 'target'">
          <div class="cell-main">{{ record.targetTitle || '-' }}</div>
          <div class="cell-sub">{{ record.targetField || '-' }}</div>
          <div v-if="record.targetAnalysisTableId || record.targetInputNodeId" class="cell-meta">
            {{ targetIdentity(record) }}
          </div>
        </template>
        <template v-else-if="column.key === 'status'">
          <a-tag :color="record.status === 'ok' ? 'green' : record.status === 'skipped' ? 'default' : 'red'">
            {{ record.status === 'ok' ? '正常' : record.status === 'skipped' ? '已跳过' : '异常' }}
          </a-tag>
          <a-tag v-if="record.explicitMapping" color="blue">显式映射</a-tag>
          <div v-if="record.reason" class="cell-reason">{{ record.reason }}</div>
        </template>
        <template v-else-if="column.key === 'action'">
          <a-space size="small">
            <a-button size="small" type="link" @click="emit('locate', record.sourceComponentId)">来源</a-button>
            <a-button
              v-if="record.targetComponentId && record.targetComponentId !== record.sourceComponentId"
              size="small"
              type="link"
              @click="emit('locate', record.targetComponentId)"
            >目标</a-button>
          </a-space>
        </template>
      </template>
      <template #emptyText>
        <a-empty description="暂无联动关系" />
      </template>
    </a-table>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { buildDashboardLinkageGraph } from '@shared/dashboardFilterLinkage';
import type { DashboardLinkageKind } from '@shared/dashboardLinkageTypes';
import type { EditorComponent } from '@/types/dashboard-center';

const props = defineProps<{
  components: EditorComponent[];
  currentPageId: string;
}>();

const emit = defineEmits<{
  (event: 'locate', componentId: string): void;
}>();

const graph = computed(() => buildDashboardLinkageGraph(props.components as any, props.currentPageId));
const columns = [
  { title: '类型', key: 'kind', width: 92 },
  { title: '来源', key: 'source' },
  { title: '目标', key: 'target' },
  { title: '状态', key: 'status', width: 132 },
  { title: '定位', key: 'action', width: 104 },
];

function kindLabel(kind: DashboardLinkageKind) {
  if (kind === 'filter') return '筛选器';
  if (kind === 'click') return '点击';
  return '下钻';
}

function kindColor(kind: DashboardLinkageKind) {
  if (kind === 'filter') return 'blue';
  if (kind === 'click') return 'cyan';
  return 'purple';
}

function sourceIdentity(record: Record<string, any>) {
  return [
    record.sourceAnalysisTableId ? `分析表 ${record.sourceAnalysisTableId}` : '',
    record.sourceInputNodeId ? `输入 ${record.sourceInputNodeId}` : '',
  ].filter(Boolean).join(' / ');
}

function targetIdentity(record: Record<string, any>) {
  return [
    record.targetAnalysisTableId ? `分析表 ${record.targetAnalysisTableId}` : '',
    record.targetInputNodeId ? `输入 ${record.targetInputNodeId}` : '',
  ].filter(Boolean).join(' / ');
}
</script>

<style scoped>
.linkage-panel { display: flex; flex-direction: column; gap: 12px; background: var(--product-glass-panel-background); }
.linkage-summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.summary-item { min-height: 62px; padding: 10px 12px; border: 1px solid var(--product-glass-border); border-radius: 8px; background: var(--product-glass-control-background); box-shadow: var(--product-glass-shadow-panel); }
.summary-item strong { display: block; margin-top: 4px; color: #111827; font-size: 22px; line-height: 1; }
.summary-label { color: #64748b; font-size: 12px; }
.summary-item.ok strong { color: #15803d; }
.summary-item.missing strong { color: #b91c1c; }
.summary-item.skipped strong { color: #475569; }
.linkage-alert { border-radius: 8px; }
.linkage-table :deep(.ant-table-cell) { vertical-align: top; }
.cell-main { max-width: 168px; overflow: hidden; color: #1f2937; font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
.cell-sub { max-width: 168px; margin-top: 2px; overflow: hidden; color: #64748b; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.cell-meta { max-width: 180px; margin-top: 2px; overflow: hidden; color: #0f766e; font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
.cell-reason { margin-top: 4px; color: #b91c1c; font-size: 12px; line-height: 1.4; }
</style>
