<template>
  <a-drawer
    :open="open"
    placement="right"
    title="仪表板样式"
    width="440"
    :mask-closable="false"
    @close="emitCancel"
  >
    <a-tabs v-model:activeKey="activeTab">
      <a-tab-pane key="themes" tab="主题样式">
        <a-alert type="info" show-icon message="将覆盖所有图表的主题样式，不影响数据与布局" />
        <div class="theme-list">
          <button
            v-for="theme in availableThemes"
            :key="theme.id"
            type="button"
            :class="['theme-card', { selected: theme.id === selectedThemeId }]"
            @click="$emit('trial', theme.id)"
          >
            <DashboardThemePreview :theme="theme" />
            <span class="theme-name"><strong>{{ theme.name }}</strong><i>{{ theme.mode === 'dark' ? '暗色' : '亮色' }}</i></span>
          </button>
        </div>
      </a-tab-pane>
      <a-tab-pane key="tokens" tab="配置分区">
        <div class="token-section-list">
          <section
            v-for="section in tokensPreviewSections"
            :key="section.title"
            class="token-section"
          >
            <div class="token-section-head">
              <strong>{{ section.title }}</strong>
              <span>{{ section.scope }}</span>
            </div>
            <div class="token-section-body">
              <span v-for="item in section.items" :key="item">{{ item }}</span>
            </div>
            <div class="token-control-list">
              <label
                v-for="control in tokenControlSections[section.title] || []"
                :key="control.key"
                class="token-control"
              >
                <span>{{ control.label }}</span>
                <a-select
                  v-if="control.type === 'select'"
                  :value="control.value"
                  size="small"
                  @change="(value: unknown) => applyTokenControl(control, value)"
                >
                  <a-select-option
                    v-for="option in control.options || []"
                    :key="String(option.value)"
                    :value="option.value"
                  >
                    {{ option.label }}
                  </a-select-option>
                </a-select>
                <a-switch
                  v-else-if="control.type === 'switch'"
                  :checked="Boolean(control.value)"
                  size="small"
                  @change="(checked: boolean) => applyTokenControl(control, checked)"
                />
                <a-input-number
                  v-else
                  :value="Number(control.value)"
                  :min="control.min"
                  :max="control.max"
                  size="small"
                  @change="(value: unknown) => applyTokenControl(control, value)"
                />
              </label>
            </div>
          </section>
        </div>
      </a-tab-pane>
    </a-tabs>
    <template #footer>
      <div class="drawer-footer">
        <a-button @click="emitCancel">取消</a-button>
        <a-button type="primary" @click="$emit('apply')">应用</a-button>
      </div>
    </template>
  </a-drawer>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { getDashboardTheme, themesForDashboardLayout } from '@shared/dashboardThemes';
import type { DashboardVisualOverrides } from '@sanqingqi/schemas';
import type { DashboardLayoutMode } from '@/types/dashboard-center';
import DashboardThemePreview from './DashboardThemePreview.vue';

type TokenControl = {
  key: string;
  label: string;
  type: 'select' | 'switch' | 'number';
  value: unknown;
  min?: number;
  max?: number;
  options?: Array<{ label: string; value: string | number | boolean | null }>;
  toPatch: (value: unknown) => DashboardVisualOverrides;
};

const props = defineProps<{
  open: boolean;
  selectedThemeId: string;
  layoutMode?: DashboardLayoutMode;
  visualOverrides?: DashboardVisualOverrides | null;
}>();
const emit = defineEmits<{
  trial: [themeId: string];
  apply: [];
  cancel: [];
  'update-visual-overrides': [overrides: DashboardVisualOverrides];
}>();
const activeTab = ref('themes');
const availableThemes = computed(() => themesForDashboardLayout(props.layoutMode || 'business')
  .map((theme) => getDashboardTheme(theme.id)));
const selectedTheme = computed(() =>
  availableThemes.value.find((theme) => theme.id === props.selectedThemeId) || availableThemes.value[0],
);
const activeVisualOverrides = computed(() => props.visualOverrides || {});
const tokensPreviewSections = computed(() => {
  const tokens = selectedTheme.value.tokens;
  return [
    {
      title: '画布和背景',
      scope: '背景层、尺寸、底色',
      items: [
        `背景 ${tokens.canvas.background}`,
        `网格 ${tokens.chart.grid}`,
        `主题 ${selectedTheme.value.name}`,
      ],
    },
    {
      title: '面板材质',
      scope: '卡片容器',
      items: [
        `材质 ${tokens.panel.material}`,
        `圆角 ${tokens.panel.radius}px`,
        `内边框 ${tokens.panel.innerBorder}`,
      ],
    },
    {
      title: '图表主体',
      scope: '柱体、线条、标签、图例',
      items: [
        `柱体 ${tokens.chart.bar.fillMode}`,
        `折线 ${tokens.chart.line.width}px`,
        `标签 ${tokens.chart.label.color}`,
      ],
    },
    {
      title: '指标卡',
      scope: '数值、趋势、强调色',
      items: [
        `数值 ${tokens.metric.valueColor}`,
        `标题 ${tokens.metric.labelColor}`,
        `趋势 ${tokens.state.positive}`,
      ],
    },
    {
      title: '表格',
      scope: '表头、行底、边框',
      items: [
        `表头 ${tokens.table.headerBackground}`,
        `行底 ${tokens.table.rowBackground}`,
        `斑马纹 ${tokens.table.zebraBackground}`,
      ],
    },
    {
      title: '交互状态',
      scope: '选中、警告、焦点',
      items: [
        `选中 ${tokens.state.selectedSurface}`,
        `异常 ${tokens.state.invalidSurface}`,
        `焦点 ${tokens.focus.ring}`,
      ],
    },
    {
      title: '发布预览',
      scope: '用户端一致性',
      items: [
        `文本 ${tokens.text.primary}`,
        `次级 ${tokens.text.secondary}`,
        `组件 ${tokens.surface.component}`,
      ],
    },
  ];
});
const tokenControlSections = computed<Record<string, TokenControl[]>>(() => {
  const overrides = activeVisualOverrides.value;
  const component = overrides.component || {};
  return {
    '画布和背景': [
      {
        key: 'component-background',
        label: '组件底色',
        type: 'select',
        value: component.background || '',
        options: [
          { label: '跟随主题', value: '' },
          { label: '浅玻璃', value: '#ffffff' },
          { label: '深色玻璃', value: '#111827' },
          { label: '青色轻底', value: '#ecfeff' },
        ],
        toPatch: (value) => ({ component: { background: value ? String(value) : null } }),
      },
    ],
    '面板材质': [
      {
        key: 'component-shadow',
        label: '面板阴影',
        type: 'select',
        value: component.shadow || '',
        options: [
          { label: '跟随主题', value: '' },
          { label: '轻阴影', value: '0 10px 28px rgba(15, 23, 42, 0.10)' },
          { label: '悬浮阴影', value: '0 18px 46px rgba(15, 23, 42, 0.16)' },
          { label: '无阴影', value: 'none' },
        ],
        toPatch: (value) => ({ component: { shadow: value ? String(value) : null } }),
      },
    ],
    '图表主体': [
      {
        key: 'show-grid-lines',
        label: '显示网格',
        type: 'switch',
        value: overrides.showGridLines !== false,
        toPatch: (value) => ({ showGridLines: Boolean(value) }),
      },
      {
        key: 'rounded-bars',
        label: '圆角柱体',
        type: 'switch',
        value: overrides.roundedBars !== false,
        toPatch: (value) => ({ roundedBars: Boolean(value) }),
      },
      {
        key: 'bar-radius',
        label: '柱体圆角',
        type: 'number',
        min: 0,
        max: 6,
        value: typeof overrides.barRadius === 'number' ? overrides.barRadius : selectedTheme.value.tokens.chart.bar.radius,
        toPatch: (value) => ({ barRadius: Number(value) }),
      },
    ],
    '指标卡': [
      {
        key: 'component-radius',
        label: '卡片圆角',
        type: 'number',
        min: 0,
        max: 24,
        value: typeof component.radius === 'number' ? component.radius : selectedTheme.value.tokens.panel.radius,
        toPatch: (value) => ({ component: { radius: Number(value) } }),
      },
    ],
    '表格': [
      {
        key: 'component-border',
        label: '表格边框',
        type: 'select',
        value: component.border || '',
        options: [
          { label: '跟随主题', value: '' },
          { label: '浅边框', value: '#dbe4ef' },
          { label: '青色边框', value: '#99f6e4' },
          { label: '深色边框', value: '#334155' },
        ],
        toPatch: (value) => ({ component: { border: value ? String(value) : null } }),
      },
    ],
    '交互状态': [
      {
        key: 'component-border-width',
        label: '焦点边框',
        type: 'number',
        min: 0,
        max: 4,
        value: typeof component.borderWidth === 'number' ? component.borderWidth : 1,
        toPatch: (value) => ({ component: { borderWidth: Number(value) } }),
      },
    ],
    '发布预览': [
      {
        key: 'publish-grid-lines',
        label: '发布网格',
        type: 'switch',
        value: overrides.showGridLines !== false,
        toPatch: (value) => ({ showGridLines: Boolean(value) }),
      },
    ],
  };
});

function applyTokenControl(control: TokenControl, value: unknown) {
  emit('update-visual-overrides', control.toPatch(value));
}
function emitCancel() { emit('cancel'); }
</script>

<style scoped>
.theme-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-top: 14px; padding-bottom: 18px; }
.theme-card { display: grid; gap: 7px; padding: 5px; border: 1px solid transparent; border-radius: 8px; background: transparent; text-align: left; cursor: pointer; transition: border-color .16s ease, box-shadow .16s ease, transform .16s ease; }
.theme-card:hover { transform: translateY(-1px); border-color: #b8c7df; }
.theme-card.selected { border-color: #2f6bff; box-shadow: 0 0 0 2px rgba(47,107,255,.12); }
.theme-name { display: flex; align-items: center; justify-content: space-between; padding: 0 4px 3px; color: #26324a; font-size: 12px; }
.theme-name i { color: #8a96a8; font-size: 10px; font-style: normal; font-weight: 400; }
.token-section-list { display: grid; gap: 10px; padding: 4px 0 18px; }
.token-section { padding: 12px; border: 1px solid var(--product-glass-border, rgba(148, 163, 184, 0.24)); border-radius: 8px; background: var(--product-glass-control-background, rgba(255, 255, 255, 0.68)); }
.token-section-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 9px; }
.token-section-head strong { color: #172033; font-size: 13px; }
.token-section-head span { color: #64748b; font-size: 11px; }
.token-section-body { display: flex; flex-wrap: wrap; gap: 6px; }
.token-section-body span { padding: 3px 7px; border-radius: 999px; background: rgba(19, 181, 177, 0.1); color: #0f766e; font-size: 11px; }
.token-control-list { display: grid; gap: 8px; margin-top: 10px; }
.token-control { display: grid; grid-template-columns: 82px minmax(0, 1fr); align-items: center; gap: 8px; color: #475569; font-size: 12px; }
.token-control :deep(.ant-select),
.token-control :deep(.ant-input-number) { width: 100%; }
.drawer-footer { display: flex; justify-content: flex-end; gap: 8px; }
</style>
