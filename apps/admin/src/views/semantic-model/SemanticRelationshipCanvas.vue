<template>
  <div ref="containerRef" class="relation-canvas">
    <div v-if="tables.length === 0" class="canvas-empty">
      <a-empty description="暂无数据表" />
    </div>
    <div
      v-else
      class="canvas-stage"
      :style="{ width: `${stageWidth}px`, height: `${stageHeight}px` }"
    >
      <svg
        class="relation-lines"
        :width="stageWidth"
        :height="stageHeight"
        aria-hidden="true"
      >
        <defs>
          <marker
            id="semantic-relation-arrow"
            markerWidth="8"
            markerHeight="8"
            refX="7"
            refY="4"
            orient="auto"
          >
            <path d="M0,0 L8,4 L0,8 Z" class="relation-arrow" />
          </marker>
        </defs>
        <g
          v-for="edge in edges"
          :key="edge.relationship.relationshipCode"
          class="relation-edge"
          :class="{ 'relation-edge--selected': selectedKey === `relationship:${edge.relationship.relationshipCode}` }"
          @click="emit('select-relationship', edge.relationship.relationshipCode)"
        >
          <path :d="edge.path" class="relation-edge-hit" />
          <path
            :d="edge.path"
            class="relation-edge-line"
            marker-end="url(#semantic-relation-arrow)"
          />
          <g :transform="`translate(${edge.labelX}, ${edge.labelY})`">
            <rect x="-48" y="-11" width="96" height="22" rx="4" class="relation-label-bg" />
            <text text-anchor="middle" dominant-baseline="central" class="relation-label">
              {{ edge.relationship.relationshipName }}
            </text>
          </g>
        </g>
      </svg>

      <section
        v-for="node in nodes"
        :key="node.table.tableCode"
        class="table-node"
        :class="{ 'table-node--selected': selectedKey === `table:${node.table.tableCode}` }"
        :style="{ left: `${node.x}px`, top: `${node.y}px` }"
        @click="emit('select-table', node.table.tableCode)"
      >
        <header class="table-node-header">
          <div>
            <strong>{{ node.table.tableName }}</strong>
            <span>{{ node.table.tableAlias }}</span>
          </div>
          <a-tag color="blue">{{ node.fields.length }}</a-tag>
        </header>
        <div class="table-node-physical">
          {{ node.table.schemaName ? `${node.table.schemaName}.` : '' }}{{ node.table.physicalTableName }}
        </div>
        <div class="table-node-fields">
          <button
            v-for="field in node.fields"
            :key="field.fieldCode"
            type="button"
            class="field-row"
            :class="{ 'field-row--selected': selectedKey === `field:${field.fieldCode}` }"
            @click.stop="emit('select-field', field.fieldCode)"
          >
            <span class="field-role" :class="`field-role--${field.semanticRole}`" />
            <span class="field-name">{{ field.fieldName }}</span>
            <span class="field-type">{{ field.dataType }}</span>
            <KeyOutlined v-if="field.isPrimaryKey" class="field-key" />
          </button>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { KeyOutlined } from '@ant-design/icons-vue';
import type {
  SemanticModelFieldDefinition,
  SemanticModelRelationshipDefinition,
  SemanticModelTableDefinition,
} from '@/types/semantic-model';

const props = defineProps<{
  tables: SemanticModelTableDefinition[];
  fields: SemanticModelFieldDefinition[];
  relationships: SemanticModelRelationshipDefinition[];
  selectedKey: string;
}>();

const emit = defineEmits<{
  (event: 'select-table', tableCode: string): void;
  (event: 'select-field', fieldCode: string): void;
  (event: 'select-relationship', relationshipCode: string): void;
}>();

const NODE_WIDTH = 248;
const NODE_HEIGHT = 240;
const GAP_X = 92;
const GAP_Y = 64;
const PADDING = 32;
const containerRef = ref<HTMLElement>();
const containerWidth = ref(900);
let resizeObserver: ResizeObserver | null = null;

const columnCount = computed(() =>
  Math.max(
    1,
    Math.floor(
      (containerWidth.value - PADDING * 2 + GAP_X) / (NODE_WIDTH + GAP_X),
    ),
  ),
);

const nodes = computed(() =>
  props.tables.map((table, index) => {
    const column = index % columnCount.value;
    const row = Math.floor(index / columnCount.value);
    return {
      table,
      fields: props.fields
        .filter((field) => field.tableCode === table.tableCode)
        .sort((left, right) => left.sortNo - right.sortNo),
      x: PADDING + column * (NODE_WIDTH + GAP_X),
      y: PADDING + row * (NODE_HEIGHT + GAP_Y),
    };
  }),
);

const stageWidth = computed(() =>
  Math.max(
    containerWidth.value,
    PADDING * 2 +
      Math.min(columnCount.value, Math.max(props.tables.length, 1)) * NODE_WIDTH +
      Math.max(0, Math.min(columnCount.value, props.tables.length) - 1) * GAP_X,
  ),
);

const stageHeight = computed(() => {
  const rows = Math.max(1, Math.ceil(props.tables.length / columnCount.value));
  return PADDING * 2 + rows * NODE_HEIGHT + Math.max(0, rows - 1) * GAP_Y;
});

const edges = computed(() => {
  const byCode = new Map(nodes.value.map((node) => [node.table.tableCode, node]));
  return props.relationships.flatMap((relationship) => {
    const left = byCode.get(relationship.leftTableCode);
    const right = byCode.get(relationship.rightTableCode);
    if (!left || !right) return [];
    const leftCenter = {
      x: left.x + NODE_WIDTH / 2,
      y: left.y + NODE_HEIGHT / 2,
    };
    const rightCenter = {
      x: right.x + NODE_WIDTH / 2,
      y: right.y + NODE_HEIGHT / 2,
    };
    const direction = rightCenter.x >= leftCenter.x ? 1 : -1;
    const startX = leftCenter.x + direction * (NODE_WIDTH / 2);
    const endX = rightCenter.x - direction * (NODE_WIDTH / 2);
    const bend = Math.max(48, Math.abs(endX - startX) / 2);
    const path = `M ${startX} ${leftCenter.y} C ${startX + direction * bend} ${leftCenter.y}, ${endX - direction * bend} ${rightCenter.y}, ${endX} ${rightCenter.y}`;
    return [
      {
        relationship,
        path,
        labelX: (startX + endX) / 2,
        labelY: (leftCenter.y + rightCenter.y) / 2,
      },
    ];
  });
});

onMounted(() => {
  const syncWidth = () => {
    containerWidth.value = Math.max(containerRef.value?.clientWidth ?? 900, 360);
  };
  syncWidth();
  resizeObserver = new ResizeObserver(syncWidth);
  if (containerRef.value) resizeObserver.observe(containerRef.value);
});

onBeforeUnmount(() => resizeObserver?.disconnect());
</script>

<style scoped>
.relation-canvas {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 420px;
  overflow: auto;
  background-color: var(--product-glass-control-background);
  background-image:
    linear-gradient(#e8ebf0 1px, transparent 1px),
    linear-gradient(90deg, #e8ebf0 1px, transparent 1px);
  background-size: 24px 24px;
}

.canvas-empty {
  display: grid;
  min-height: 420px;
  place-items: center;
}

.canvas-stage {
  position: relative;
  min-width: 100%;
}

.relation-lines {
  position: absolute;
  inset: 0;
  z-index: 1;
  overflow: visible;
}

.relation-edge {
  cursor: pointer;
}

.relation-edge-hit {
  fill: none;
  stroke: transparent;
  stroke-width: 18;
}

.relation-edge-line {
  fill: none;
  stroke: #7c8aa5;
  stroke-width: 2;
}

.relation-edge--selected .relation-edge-line {
  stroke: #2f65d9;
  stroke-width: 3;
}

.relation-arrow {
  fill: #7c8aa5;
}

.relation-edge--selected .relation-arrow {
  fill: #2f65d9;
}

.relation-label-bg {
  fill: #ffffff;
  stroke: #cbd3df;
}

.relation-label {
  fill: #475569;
  font-size: 11px;
}

.table-node {
  position: absolute;
  z-index: 2;
  width: 248px;
  height: 240px;
  overflow: hidden;
  border: 1px solid var(--product-glass-border);
  border-radius: 6px;
  background: var(--product-glass-panel-background);
  box-shadow: var(--product-glass-shadow-panel);
  backdrop-filter: blur(18px) saturate(140%);
  -webkit-backdrop-filter: blur(18px) saturate(140%);
  cursor: pointer;
}

.table-node--selected {
  border-color: #2f65d9;
  box-shadow: 0 0 0 2px rgba(47, 101, 217, 0.16);
}

.table-node-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 48px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--product-glass-border);
  background: var(--product-glass-control-background);
}

.table-node-header > div {
  display: grid;
  min-width: 0;
}

.table-node-header strong,
.table-node-header span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.table-node-header strong {
  color: #172033;
  font-size: 13px;
}

.table-node-header span,
.table-node-physical {
  color: #738096;
  font-size: 11px;
}

.table-node-physical {
  padding: 6px 10px;
  border-bottom: 1px solid #eef1f5;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.table-node-fields {
  height: 157px;
  overflow: auto;
}

.field-row {
  display: grid;
  grid-template-columns: 8px minmax(0, 1fr) auto 14px;
  align-items: center;
  width: 100%;
  min-height: 30px;
  gap: 6px;
  padding: 4px 10px;
  border: 0;
  border-bottom: 1px solid var(--product-glass-border);
  background: var(--product-glass-table-row-background);
  color: #334155;
  text-align: left;
  cursor: pointer;
}

.field-row:hover,
.field-row--selected {
  background: var(--product-glass-table-row-hover-background);
}

.field-role {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #7c8aa5;
}

.field-role--measure {
  background: #d18b27;
}

.field-role--dimension {
  background: #2f8f78;
}

.field-role--attribute {
  background: #7b61a8;
}

.field-name {
  overflow: hidden;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.field-type {
  color: #8491a5;
  font-size: 10px;
}

.field-key {
  color: #c47d18;
  font-size: 11px;
}
</style>
