<template>
  <div class="analysis-editor">
    <!-- ===== 顶部操作栏 ===== -->
    <div class="editor-topbar">
      <div class="topbar-left">
        <a-button type="text" size="small" @click="leaveEditor">
          <ArrowLeftOutlined /> 返回
        </a-button>
        <span class="topbar-title">分析表编辑器{{ tableName ? ' - ' + tableName : '' }}</span>
      </div>
      <div class="topbar-right">
        <a-space>
          <a-button @click="refreshPreview" :loading="previewLoading" size="small">刷新预览</a-button>
          <a-button type="primary" @click="handleSave" :loading="saving" size="small">保存</a-button>
        </a-space>
      </div>
    </div>

    <!-- ===== 三栏主体 ===== -->
    <div class="editor-body">
      <!-- 左侧：字段列表面板（仅图表步骤/无步骤显示） -->
      <div class="editor-left-panel" v-if="!currentStep || currentStep?.stepType === 'chart'">
        <div class="left-panel-header">数据字段</div>
        <a-input v-model:value="chartFieldSearch" placeholder="搜索字段..." size="small" allow-clear style="margin-bottom:6px;">
          <template #prefix><SearchOutlined /></template>
        </a-input>
        <div class="field-type-groups">
          <div v-for="group in groupedFields" :key="group.type" class="field-type-group">
            <div class="field-type-label">{{ group.label }}</div>
            <div
              v-for="f in group.fields"
              :key="f.code"
              class="field-item"
              :class="{ 'field-item-active': isFieldBound(f.code) }"
              draggable="true"
              @dragstart="onFieldDragStart($event, f.code)"
              @dragend="activeDropSlot = ''"
              @click="onFieldClick(f.code)"
              :title="'拖拽或点击绑定字段：' + getDisplayName(f.code)"
            >
              <span class="field-type-icon">{{ getFieldTypeIcon(f) }}</span>
              <span class="field-name">{{ getDisplayName(f.code) }}</span>
            </div>
          </div>
          <a-empty v-if="groupedFields.length === 0" description="无可用字段" :image="false" style="padding:16px 0;" />
        </div>
      </div>
      <!-- 左侧：计算字段步骤（隐藏，预览区占满空间） -->
      <div class="editor-left-panel" v-else style="width:0;padding:0;border:none;overflow:hidden;flex-shrink:0;"></div>

      <!-- 中间面板：动态切换 -->
      <!-- 图表步骤：配置面板 + 预览（左右分栏） -->
      <div class="editor-center-chart" v-if="!currentStep || currentStep?.stepType === 'chart'">
        <!-- 图表配置面板（左侧260px） -->
        <div class="chart-config-panel">
          <a-tabs v-model:activeKey="configTab" size="small" class="config-tabs-inline">
            <a-tab-pane key="data" tab="数据">
              <div class="config-scroll-inline">
                <div class="config-section">
                  <div class="config-section-title">图表类型</div>
                  <a-select v-model:value="stepConfig.chart.chartType" size="small" @change="onConfigChartTypeChange" style="width:100%;">
                    <a-select-option value="bar">柱状图</a-select-option>
                    <a-select-option value="line">折线图</a-select-option>
                    <a-select-option value="area">面积趋势图</a-select-option>
                    <a-select-option value="pie">饼图</a-select-option>
                    <a-select-option value="funnel">漏斗图</a-select-option>
                    <a-select-option value="scatter">散点图</a-select-option>
                    <a-select-option value="bubble">气泡图</a-select-option>
                    <a-select-option value="horizontalBar">条形图</a-select-option>
                    <a-select-option value="combo">柱折线组合图</a-select-option>
                    <a-select-option value="miniTrend">迷你趋势图</a-select-option>
                    <a-select-option value="gauge">进度环</a-select-option>
                    <a-select-option value="gaugeFull">刻度盘仪表</a-select-option>
                    <a-select-option value="metricCard">指标卡</a-select-option>
                    <a-select-option value="table">表格</a-select-option>
                  </a-select>
                </div>
                <div class="config-section">
                  <div class="config-section-title">图表名称</div>
                  <a-input v-model:value="stepConfig.chart.title" placeholder="输入图表名称" size="small" />
                </div>
                <template v-if="isAxisChart">
                  <div class="config-section">
                    <div class="config-section-title">字段映射</div>
                    <div class="mapping-slot-card">
                      <div class="mapping-slot-header">
                        <span>横轴</span>
                        <span>维度字段</span>
                      </div>
                      <div
                        class="drop-slot"
                        :class="{ 'drop-slot-active': activeDropSlot === 'dimension' }"
                        @dragenter.prevent="activeDropSlot = 'dimension'"
                        @dragover.prevent="activeDropSlot = 'dimension'"
                        @dragleave="clearActiveDropSlot('dimension')"
                        @drop.stop.prevent="onFieldDropToSlot('dimension', $event)"
                      >
                      <template v-if="chartRoles.dimension">
                          <span class="slot-field-pill">
                            <span class="slot-field-icon">{{ getFieldTypeIconByCode(chartRoles.dimension) }}</span>
                            {{ getDisplayName(chartRoles.dimension) }}
                          </span>
                          <a-button type="link" size="small" @mousedown.stop @click.stop.prevent="clearChartRole('dimension')">清空</a-button>
                      </template>
                        <span v-else class="slot-placeholder">拖入维度字段，例如地区、日期、店铺</span>
                      </div>
                      <div v-if="chartRoles.dimension" class="field-mapping-extras field-mapping-extras-block">
                        <span class="mini-label">显示名</span>
                        <a-input v-model:value="chartRoles.dimensionAlias" placeholder="默认使用字段名称" size="small" style="flex:1;" @change="fetchChartData" />
                      </div>
                    </div>
                    <div v-if="stepConfig.chart.chartType !== 'combo'" class="mapping-slot-card mapping-slot-card-primary">
                      <div class="mapping-slot-header">
                        <span>纵轴</span>
                        <span>指标字段</span>
                      </div>
                    <div v-for="(measure, mi) in chartRoles.measures" :key="mi" class="field-mapping-card">
                      <div class="field-mapping-header">
                          <span class="slot-field-pill slot-field-pill-measure">
                            <span class="slot-field-icon">#</span>
                            {{ getDisplayName(measure.field) || '未选择字段' }}
                          </span>
                        <span class="field-card-actions">
                          <a-button type="link" size="small" @mousedown.stop @click.stop.prevent="moveChartMeasure(mi, -1)" style="padding:0;min-width:16px;">上移</a-button>
                          <a-button type="link" size="small" @mousedown.stop @click.stop.prevent="moveChartMeasure(mi, 1)" style="padding:0;min-width:16px;">下移</a-button>
                          <a-button type="link" size="small" @mousedown.stop @click.stop.prevent="openMeasureConfigModal('measure', mi, measure)" style="padding:0;min-width:16px;">设置</a-button>
                          <a-button type="link" size="small" danger @mousedown.stop @click.stop.prevent="removeChartMeasure(mi)" style="padding:0;min-width:16px;">移除</a-button>
                        </span>
                      </div>
                      <div class="measure-card-summary">
                        <span>{{ measureConfigSummary(measure) }}</span>
                      </div>
                      <div v-if="isRatioMeasure(measure)" class="measure-card-formula">{{ ratioFormulaPreview(measure) }}</div>
                      <div v-if="ratioMeasureWarning(measure)" class="measure-card-warning">{{ ratioMeasureWarning(measure) }}</div>
                    </div>
                      <div
                        class="drop-slot drop-slot-add"
                        :class="{ 'drop-slot-active': activeDropSlot === 'measure' }"
                        @dragenter.prevent="activeDropSlot = 'measure'"
                        @dragover.prevent="activeDropSlot = 'measure'"
                        @dragleave="clearActiveDropSlot('measure')"
                        @drop.stop.prevent="onFieldDropToSlot('measure', $event)"
                      >
                        <span class="slot-placeholder">+ 拖入数值字段，可添加多个指标</span>
                      </div>
                    </div>
                    <template v-else>
                      <div class="mapping-slot-card mapping-slot-card-primary">
                        <div class="mapping-slot-header">
                          <span>柱状指标</span>
                          <span>左轴 / 柱形</span>
                        </div>
                        <div v-for="(measure, mi) in chartRoles.barMeasures" :key="'bar-' + mi" class="field-mapping-card">
                          <div class="field-mapping-header">
                            <span class="slot-field-pill slot-field-pill-measure">
                              <span class="slot-field-icon">#</span>
                              {{ getDisplayName(measure.field) || '未选择字段' }}
                            </span>
                            <span class="field-card-actions">
                              <a-button type="link" size="small" @mousedown.stop @click.stop.prevent="moveComboMeasure('bar', mi, -1)" style="padding:0;min-width:16px;">上移</a-button>
                              <a-button type="link" size="small" @mousedown.stop @click.stop.prevent="moveComboMeasure('bar', mi, 1)" style="padding:0;min-width:16px;">下移</a-button>
                              <a-button type="link" size="small" @mousedown.stop @click.stop.prevent="openMeasureConfigModal('bar', mi, measure)" style="padding:0;min-width:16px;">设置</a-button>
                              <a-button type="link" size="small" danger @mousedown.stop @click.stop.prevent="removeComboMeasure('bar', mi)" style="padding:0;min-width:16px;">移除</a-button>
                            </span>
                          </div>
                          <div class="measure-card-summary">
                            <span>{{ measureConfigSummary(measure) }}</span>
                          </div>
                          <div v-if="isRatioMeasure(measure)" class="measure-card-formula">{{ ratioFormulaPreview(measure) }}</div>
                          <div v-if="ratioMeasureWarning(measure)" class="measure-card-warning">{{ ratioMeasureWarning(measure) }}</div>
                        </div>
                        <div
                          class="drop-slot drop-slot-add"
                          :class="{ 'drop-slot-active': activeDropSlot === 'barMeasure' }"
                          @dragenter.prevent="activeDropSlot = 'barMeasure'"
                          @dragover.prevent="activeDropSlot = 'barMeasure'"
                          @dragleave="clearActiveDropSlot('barMeasure')"
                          @drop.stop.prevent="onFieldDropToSlot('barMeasure', $event)"
                        >
                          <span class="slot-placeholder">+ 拖入柱状指标，例如销售额、目标值</span>
                        </div>
                      </div>
                      <div class="mapping-slot-card mapping-slot-card-line">
                        <div class="mapping-slot-header">
                          <span>折线指标</span>
                          <span>右轴 / 趋势线</span>
                        </div>
                        <div v-for="(measure, mi) in chartRoles.lineMeasures" :key="'line-' + mi" class="field-mapping-card">
                          <div class="field-mapping-header">
                            <span class="slot-field-pill slot-field-pill-measure">
                              <span class="slot-field-icon">%</span>
                              {{ getDisplayName(measure.field) || '未选择字段' }}
                            </span>
                            <span class="field-card-actions">
                              <a-button type="link" size="small" @mousedown.stop @click.stop.prevent="moveComboMeasure('line', mi, -1)" style="padding:0;min-width:16px;">上移</a-button>
                              <a-button type="link" size="small" @mousedown.stop @click.stop.prevent="moveComboMeasure('line', mi, 1)" style="padding:0;min-width:16px;">下移</a-button>
                              <a-button type="link" size="small" @mousedown.stop @click.stop.prevent="openMeasureConfigModal('line', mi, measure)" style="padding:0;min-width:16px;">设置</a-button>
                              <a-button type="link" size="small" danger @mousedown.stop @click.stop.prevent="removeComboMeasure('line', mi)" style="padding:0;min-width:16px;">移除</a-button>
                            </span>
                          </div>
                          <div class="measure-card-summary">
                            <span>{{ measureConfigSummary(measure) }}</span>
                          </div>
                          <div v-if="isRatioMeasure(measure)" class="measure-card-formula">{{ ratioFormulaPreview(measure) }}</div>
                          <div v-if="ratioMeasureWarning(measure)" class="measure-card-warning">{{ ratioMeasureWarning(measure) }}</div>
                        </div>
                        <div
                          class="drop-slot drop-slot-add"
                          :class="{ 'drop-slot-active': activeDropSlot === 'lineMeasure' }"
                          @dragenter.prevent="activeDropSlot = 'lineMeasure'"
                          @dragover.prevent="activeDropSlot = 'lineMeasure'"
                          @dragleave="clearActiveDropSlot('lineMeasure')"
                          @drop.stop.prevent="onFieldDropToSlot('lineMeasure', $event)"
                        >
                          <span class="slot-placeholder">+ 拖入折线指标，例如完成率、同比、环比</span>
                        </div>
                      </div>
                    </template>
                  </div>
                </template>

                <template v-else-if="stepConfig.chart.chartType === 'pie'">
                  <div class="config-section">
                    <div class="config-section-title">字段映射</div>
                    <div class="mapping-slot-card">
                      <div class="mapping-slot-header">
                        <span>分类</span>
                        <span>维度字段</span>
                      </div>
                      <div
                        class="drop-slot"
                        :class="{ 'drop-slot-active': activeDropSlot === 'category' }"
                        @dragenter.prevent="activeDropSlot = 'category'"
                        @dragover.prevent="activeDropSlot = 'category'"
                        @dragleave="clearActiveDropSlot('category')"
                        @drop.stop.prevent="onFieldDropToSlot('category', $event)"
                      >
                        <template v-if="chartRoles.category">
                          <span class="slot-field-pill">
                            <span class="slot-field-icon">{{ getFieldTypeIconByCode(chartRoles.category) }}</span>
                            {{ getDisplayName(chartRoles.category) }}
                          </span>
                          <a-button type="link" size="small" @mousedown.stop @click.stop.prevent="clearChartRole('category')">清空</a-button>
                        </template>
                        <span v-else class="slot-placeholder">拖入分类字段，例如地区、品类</span>
                      </div>
                      <div v-if="chartRoles.category" class="field-mapping-extras field-mapping-extras-block">
                        <span class="mini-label">显示名</span>
                        <a-input v-model:value="chartRoles.categoryAlias" placeholder="默认使用字段名称" size="small" style="flex:1;" @change="fetchChartData" />
                      </div>
                    </div>
                    <div class="mapping-slot-card mapping-slot-card-primary">
                      <div class="mapping-slot-header">
                        <span>数值</span>
                        <span>指标字段</span>
                      </div>
                      <div
                        class="drop-slot"
                        :class="{ 'drop-slot-active': activeDropSlot === 'value' }"
                        @dragenter.prevent="activeDropSlot = 'value'"
                        @dragover.prevent="activeDropSlot = 'value'"
                        @dragleave="clearActiveDropSlot('value')"
                        @drop.stop.prevent="onFieldDropToSlot('value', $event)"
                      >
                        <template v-if="chartRoles.value?.field">
                          <span class="slot-field-pill slot-field-pill-measure">
                            <span class="slot-field-icon">#</span>
                            {{ getDisplayName(chartRoles.value.field) }}
                          </span>
                          <a-button type="link" size="small" @mousedown.stop @click.stop.prevent="openMeasureConfigModal('value', 0, chartRoles.value)" style="padding:0;min-width:16px;">设置</a-button>
                          <a-button type="link" size="small" @mousedown.stop @click.stop.prevent="clearChartRole('value')">清空</a-button>
                        </template>
                        <span v-else class="slot-placeholder">拖入数值字段</span>
                      </div>
                      <div v-if="chartRoles.value?.field" class="measure-card-summary measure-card-summary-block">
                        <span>{{ measureConfigSummary(chartRoles.value) }}</span>
                      </div>
                    </div>
                  </div>
                </template>

                <template v-else-if="stepConfig.chart.chartType === 'metricCard'">
                  <div class="config-section">
                    <div class="config-section-title">指标与排布</div>
                    <a-select :value="selectedMetricCardLayout" size="small" style="width:100%;margin-bottom:8px;" @change="onMetricCardLayoutChange">
                      <a-select-option v-for="option in METRIC_CARD_LAYOUT_OPTIONS" :key="option.value" :value="option.value">
                        {{ option.label }}
                      </a-select-option>
                    </a-select>
                    <div v-for="(metric, metricIndex) in stepConfig.chart.metricItems" :key="metric.id || metric.field" class="metric-config-card">
                      <div class="field-mapping-header">
                        <span class="slot-field-pill slot-field-pill-measure">
                          <span class="slot-field-icon">#</span>
                          {{ getDisplayName(metric.field) }}
                        </span>
                        <span class="field-card-actions">
                          <a-button type="link" size="small" :disabled="metricIndex === 0" @click="moveMetricCardItem(metricIndex, -1)">上移</a-button>
                          <a-button type="link" size="small" :disabled="metricIndex === stepConfig.chart.metricItems.length - 1" @click="moveMetricCardItem(metricIndex, 1)">下移</a-button>
                          <a-button type="link" size="small" @click="openMeasureConfigModal('metricCard', metricIndex, metric)">设置</a-button>
                          <a-button type="link" size="small" danger @click="removeMetricCardItem(metricIndex)">移除</a-button>
                        </span>
                      </div>
                      <div class="measure-card-summary">{{ measureConfigSummary(metric) }}</div>
                      <div class="metric-rule-list">
                        <div v-for="(rule, ruleIndex) in metric.conditionalRules || []" :key="rule.id" class="metric-rule-row">
                          <a-select v-model:value="rule.operator" size="small" class="metric-rule-operator">
                            <a-select-option value="gt">大于</a-select-option>
                            <a-select-option value="gte">大于等于</a-select-option>
                            <a-select-option value="lt">小于</a-select-option>
                            <a-select-option value="lte">小于等于</a-select-option>
                            <a-select-option value="eq">等于</a-select-option>
                            <a-select-option value="between">区间</a-select-option>
                          </a-select>
                          <template v-if="rule.operator === 'between'">
                            <a-input-number :value="metricRuleBoundary(rule, 0)" size="small" @change="setMetricRuleBoundary(rule, 0, $event)" />
                            <span>至</span>
                            <a-input-number :value="metricRuleBoundary(rule, 1)" size="small" @change="setMetricRuleBoundary(rule, 1, $event)" />
                          </template>
                          <a-input-number v-else :value="metricRuleThreshold(rule)" size="small" @change="setMetricRuleThreshold(rule, $event)" />
                          <a-input v-model:value="rule.textColor" type="color" size="small" class="metric-rule-color" />
                          <a-select v-model:value="rule.icon" size="small" class="metric-rule-icon">
                            <a-select-option value="arrow-up">上升</a-select-option>
                            <a-select-option value="arrow-down">下降</a-select-option>
                            <a-select-option value="arrow-flat">持平</a-select-option>
                            <a-select-option value="none">无</a-select-option>
                          </a-select>
                          <a-checkbox v-model:checked="rule.bold">加粗</a-checkbox>
                          <a-button type="link" size="small" danger @click="removeMetricConditionalRule(metric, ruleIndex)">删除</a-button>
                        </div>
                        <a-button type="dashed" size="small" block @click="addMetricConditionalRule(metric)">添加条件格式</a-button>
                      </div>
                    </div>
                    <div
                      class="drop-slot drop-slot-add"
                      :class="{ 'drop-slot-active': activeDropSlot === 'metricCard' }"
                      @dragenter.prevent="activeDropSlot = 'metricCard'"
                      @dragover.prevent="activeDropSlot = 'metricCard'"
                      @dragleave="clearActiveDropSlot('metricCard')"
                      @drop.stop.prevent="onFieldDropToSlot('metricCard', $event)"
                    >
                      <span class="slot-placeholder">+ 拖入指标字段，最多 8 个</span>
                    </div>
                  </div>
                </template>

                <template v-else-if="isGaugeChart">
                  <div class="config-section">
                    <div class="config-section-title">字段映射</div>
                    <div class="mapping-slot-card mapping-slot-card-primary">
                      <div class="mapping-slot-header">
                        <span>当前值</span>
                        <span>主指标</span>
                      </div>
                      <div
                        class="drop-slot"
                        :class="{ 'drop-slot-active': activeDropSlot === 'currentValue' }"
                        @dragenter.prevent="activeDropSlot = 'currentValue'"
                        @dragover.prevent="activeDropSlot = 'currentValue'"
                        @dragleave="clearActiveDropSlot('currentValue')"
                        @drop.stop.prevent="onFieldDropToSlot('currentValue', $event)"
                      >
                        <template v-if="chartRoles.currentValue?.field">
                          <span class="slot-field-pill slot-field-pill-measure">
                            <span class="slot-field-icon">#</span>
                            {{ getDisplayName(chartRoles.currentValue.field) }}
                          </span>
                          <a-button type="link" size="small" @mousedown.stop @click.stop.prevent="openMeasureConfigModal('currentValue', 0, chartRoles.currentValue)" style="padding:0;min-width:16px;">设置</a-button>
                          <a-button type="link" size="small" @mousedown.stop @click.stop.prevent="clearChartRole('currentValue')">清空</a-button>
                        </template>
                        <span v-else class="slot-placeholder">拖入当前值字段</span>
                      </div>
                      <div v-if="chartRoles.currentValue?.field" class="measure-card-summary measure-card-summary-block">
                        <span>{{ measureConfigSummary(chartRoles.currentValue) }}</span>
                      </div>
                    </div>
                    <div class="mapping-slot-card">
                      <div class="mapping-slot-header">
                        <span>目标值</span>
                        <span>可选</span>
                      </div>
                      <div
                        class="drop-slot"
                        :class="{ 'drop-slot-active': activeDropSlot === 'targetValue' }"
                        @dragenter.prevent="activeDropSlot = 'targetValue'"
                        @dragover.prevent="activeDropSlot = 'targetValue'"
                        @dragleave="clearActiveDropSlot('targetValue')"
                        @drop.stop.prevent="onFieldDropToSlot('targetValue', $event)"
                      >
                        <template v-if="chartRoles.targetValue?.field">
                          <span class="slot-field-pill slot-field-pill-measure">
                            <span class="slot-field-icon">#</span>
                            {{ getDisplayName(chartRoles.targetValue.field) }}
                          </span>
                          <a-button type="link" size="small" @mousedown.stop @click.stop.prevent="openMeasureConfigModal('targetValue', 0, chartRoles.targetValue)" style="padding:0;min-width:16px;">设置</a-button>
                          <a-button type="link" size="small" @mousedown.stop @click.stop.prevent="clearChartRole('targetValue')">清空</a-button>
                        </template>
                        <span v-else class="slot-placeholder">可拖入目标值字段</span>
                      </div>
                      <div v-if="chartRoles.targetValue?.field" class="measure-card-summary measure-card-summary-block">
                        <span>{{ measureConfigSummary(chartRoles.targetValue) }}</span>
                      </div>
                      <a-input-number v-model:value="stepConfig.chart.maxValue" :min="0" size="small" style="width:100%;margin-top:6px;" placeholder="或输入固定最大值" />
                      <div class="field-mapping-extras field-mapping-extras-block">
                        <span class="mini-label">显示内容</span>
                        <a-select v-model:value="stepConfig.chart.gaugeDisplayMode" size="small" style="width:136px;" @change="refreshChartIfReady">
                          <a-select-option value="value">原始值</a-select-option>
                          <a-select-option value="percent">完成率</a-select-option>
                          <a-select-option value="both">原始值 + 完成率</a-select-option>
                        </a-select>
                      </div>
                      <div v-if="stepConfig.chart.gaugeDisplayMode !== 'value'" class="field-mapping-extras field-mapping-extras-block">
                        <span class="mini-label">百分比标签</span>
                        <a-input v-model:value="stepConfig.chart.gaugePercentLabel" placeholder="如：完成率" size="small" style="flex:1;" @change="refreshChartIfReady" />
                      </div>
                    </div>
                  </div>
                </template>

                <template v-else-if="stepConfig.chart.chartType === 'table'">
                  <div class="config-section">
                    <div class="config-section-title">字段映射</div>
                    <div class="mapping-slot-card mapping-slot-card-primary">
                      <div class="mapping-slot-header">
                        <span>展示字段</span>
                        <span>可多选</span>
                      </div>
                      <div class="table-field-list">
                        <a-tag v-for="field in chartRoles.tableFields" :key="field" closable @close.prevent="removeTableField(field)">
                          {{ getDisplayName(field) }}
                        </a-tag>
                      </div>
                      <div
                        class="drop-slot drop-slot-add"
                        :class="{ 'drop-slot-active': activeDropSlot === 'tableField' }"
                        @dragenter.prevent="activeDropSlot = 'tableField'"
                        @dragover.prevent="activeDropSlot = 'tableField'"
                        @dragleave="clearActiveDropSlot('tableField')"
                        @drop.stop.prevent="onFieldDropToSlot('tableField', $event)"
                      >
                        <span class="slot-placeholder">+ 拖入要展示的字段，可添加多个</span>
                      </div>
                    </div>
                  </div>
                </template>

                <div class="config-section" v-if="isSortableChart">
                  <div class="config-section-title">排序</div>
                  <a-select v-model:value="stepConfig.chart.sortOrder" size="small" style="width:100%;" @change="fetchChartData">
                    <a-select-option value="none">默认（不排序）</a-select-option>
                    <a-select-option value="desc">降序（高到低）</a-select-option>
                    <a-select-option value="asc">升序（低到高）</a-select-option>
                  </a-select>
                  <a-select v-if="stepConfig.chart.sortOrder !== 'none'" v-model:value="stepConfig.chart.sortField" size="small" allow-clear style="width:100%;margin-top:6px;" placeholder="选择排序依据" @change="fetchChartData">
                    <a-select-option v-for="measure in getChartMeasures(stepConfig.chart)" :key="measure.field" :value="measure.field">{{ getDisplayName(measure.field) }}</a-select-option>
                  </a-select>
                </div>
              </div>
            </a-tab-pane>
            <a-tab-pane key="style" tab="样式">
              <div class="config-scroll-inline">
                <div class="config-section">
                  <div class="config-section-title">折线样式</div>
                  <div v-if="isAxisChart" class="style-row">
                    <span>显示网格线</span>
                    <a-switch v-model:checked="stepConfig.chart.showGridLines" size="small" @change="refreshChartIfReady" />
                  </div>
                  <div v-if="isAxisChart && hasMixedAxisUnits" class="axis-unit-warning">同一坐标轴存在不同缩放单位，刻度将使用原始数值。</div>
                  <div v-if="stepConfig.chart.chartType === 'line' || stepConfig.chart.chartType === 'combo'" class="style-row">
                    <span>平滑曲线</span>
                    <a-switch v-model:checked="stepConfig.chart.lineSmooth" size="small" checked-children="曲线" un-checked-children="折线" />
                  </div>
                  <div v-else class="style-row" style="color:#bfbfbf;font-size:12px;">仅折线图和组合图支持此设置</div>
                </div>
                <div v-if="['bar', 'horizontalBar', 'combo'].includes(stepConfig.chart.chartType)" class="config-section">
                  <div class="config-section-title">柱形间距</div>
                  <ChartBarGeometryControls v-model="barGeometryModel" :bar-series-count="barSeriesCount" />
                </div>
                <div class="config-section">
                  <div class="config-section-title">数据标签</div>
                  <div class="style-row" style="margin-top:6px;">
                    <span>标签位置</span>
                    <a-radio-group v-if="false" v-model:value="stepConfig.chart.labelPosition" size="small" @change="refreshChartIfReady">
                      <a-radio-button value="top">顶部</a-radio-button>
                      <a-radio-button value="inside">内部</a-radio-button>
                      <a-radio-button value="bottom">底部</a-radio-button>
                    </a-radio-group>
                    <a-select v-model:value="stepConfig.chart.labelPosition" size="small" style="width:128px;" @change="refreshChartIfReady">
                      <a-select-option value="auto">自动</a-select-option>
                      <a-select-option value="right">条尾外侧</a-select-option>
                      <a-select-option value="inside">内部</a-select-option>
                      <a-select-option value="insideRight">内右侧</a-select-option>
                      <a-select-option value="bottom">底部</a-select-option>
                      <a-select-option v-if="!isCartesianChart" value="none">不显示</a-select-option>
                    </a-select>
                  </div>
                </div>
                <div class="config-section">
                  <div class="config-section-title">配色方案</div>
                  <div class="color-presets">
                    <div v-for="preset in colorPresets" :key="preset.name" class="color-preset-item" @click="applyColorPreset(preset)">
                      <div class="color-preset-swatch">
                        <span v-for="c in preset.colors.slice(0,4)" :key="c" class="color-preset-dot" :style="{ background: c }"></span>
                      </div>
                      <span class="color-preset-name">{{ preset.name }}</span>
                    </div>
                  </div>
                </div>
              </div>
            </a-tab-pane>
          </a-tabs>
        </div>
        <!-- 图表预览（右侧弹性区域） -->
        <div class="chart-preview-area" @dragover.prevent @drop.prevent="onCanvasDrop">
          <div class="canvas-toolbar">
            <a-button size="small" @click="canvasShowFilter = !canvasShowFilter" :type="canvasShowFilter ? 'primary' : 'default'">
              <FilterOutlined /> 筛选
            </a-button>
            <span class="canvas-title" v-if="currentChartTitle" style="margin-left:8px;">{{ currentChartTitle }}</span>
          </div>
          <div v-if="canvasShowFilter" class="canvas-filter-bar">
            <div class="filter-list">
              <div v-for="(filter, fi) in chartFilters" :key="fi" class="filter-row">
                <a-select v-model:value="filter.field" placeholder="字段" size="small" style="width:120px" allow-clear>
                  <a-select-option v-for="f in chartFilterFieldOptions" :key="f.code" :value="f.code">{{ getDisplayName(f.code) }}</a-select-option>
                </a-select>
                <a-select v-model:value="filter.operator" size="small" style="width:88px">
                  <a-select-option v-for="option in filterOperatorOptions(filter.field)" :key="option.value" :value="option.value">
                    {{ option.label }}
                  </a-select-option>
                </a-select>
                <a-range-picker
                  v-if="getFieldKind(filter.field) === 'date' && filter.operator === 'between'"
                  v-model:value="filter.value"
                  value-format="YYYY-MM-DD"
                  size="small"
                  style="width:220px"
                />
                <a-date-picker
                  v-else-if="getFieldKind(filter.field) === 'date'"
                  v-model:value="filter.value"
                  value-format="YYYY-MM-DD"
                  size="small"
                  style="width:150px"
                />
                <a-input v-else v-model:value="filter.value" placeholder="值，区间用英文逗号分隔" size="small" style="width:150px" @pressEnter="refreshChartIfReady" />
                <a-button size="small" type="link" danger @click="removeChartFilter(fi)" style="padding:0 4px;">删除</a-button>
              </div>
            </div>
            <a-button size="small" type="link" @click="addChartFilter" style="padding:0 4px;">添加条件</a-button>
            <a-button size="small" type="primary" @click="applyChartFilters">应用筛选</a-button>
            <a-button size="small" type="link" @click="clearChartFilter" v-if="chartFilters.length" style="padding:0 4px;">清除</a-button>
          </div>
          <div
            ref="analysisChartHostRef"
            class="canvas-chart-area chart-canvas-host"
            :style="analysisRuntimePreviewStyle"
            @drop.stop.prevent="onCanvasDrop"
          >
            <div v-if="!hasChartConfig" class="canvas-placeholder">
              <BarChartOutlined style="font-size:48px;color:#d9d9d9;" />
              <p class="canvas-placeholder-text">从左侧拖拽字段到此处，或选择字段配置图表</p>
              <p class="canvas-placeholder-hint">支持按图表类型拖拽绑定字段槽位</p>
            </div>
            <RuntimeChartRenderer
              v-else
              :spec="analysisRuntimeChartSpec"
              :result="analysisRuntimeChartResult"
              :theme="analysisThemeRuntime"
              :container="analysisRuntimeContainer"
              :render-state="analysisRenderState"
              :format-value="analysisRuntimeFormatValue"
              :table-rows="analysisRuntimeTableRows"
              :table-columns="analysisRuntimeTableColumns"
              :metric="analysisRuntimeMetricPayload"
              :presentation="analysisRuntimePresentation"
            >
              <template #empty>
                <div class="canvas-placeholder">
                  <BarChartOutlined style="font-size:42px;color:#d9d9d9;" />
                  <p class="canvas-placeholder-text">暂无图表数据</p>
                  <p class="canvas-placeholder-hint">请检查字段映射、筛选条件或当前数据表是否有匹配数据</p>
                </div>
              </template>
            </RuntimeChartRenderer>
          </div>
        </div>
      </div>

      <!-- 计算字段步骤：公式栏 + 数据预览 -->
      <div class="editor-canvas editor-canvas-computed" v-else-if="currentStep?.stepType === 'computedField'">
        <!-- 紧凑公式条：点击任意位置打开弹窗 -->
        <div class="formula-inline-bar" @click="openComputedFieldModal" title="点击编辑计算公式">
          <span class="formula-label">公式</span>
          <span class="formula-text">{{ (currentStep?.config as any)?.expression || '点击此处编辑...' }}</span>
          <EditOutlined class="formula-edit-icon" />
        </div>
        <!-- 数据预览表格 -->
        <div class="canvas-chart-area" style="flex-direction:column;align-items:stretch;justify-content:flex-start;padding:0;overflow:auto;">
          <div v-if="previewRows.length === 0" style="flex:1;display:flex;align-items:center;justify-content:center;padding:24px;">
            <a-empty description="暂无预览数据，请先选择数据表后点击刷新预览" :image="false" />
          </div>
          <a-table v-else
            :columns="fullPreviewColumns"
            :data-source="previewRows"
            :pagination="previewTablePagination"
            size="small"
            :scroll="previewTableScroll"
            row-key="__idx"
            style="flex:1;"
          />
        </div>
      </div>

      <!-- 字段设置步骤：字段选择 + 类型设置 + 数据预览 -->
      <div class="editor-canvas editor-canvas-field-setting" v-else-if="currentStep?.stepType === 'fieldSetting'">
        <div class="field-setting-toolbar">
          <div class="field-setting-actions">
            <a-button type="link" size="small" @click="selectAllVisibleFields">全选</a-button>
            <a-button type="link" size="small" @click="clearVisibleFields">清空</a-button>
          </div>
          <a-switch v-model:checked="stepConfig.fieldSetting.autoSelectNewFields" size="small" />
          <span class="field-setting-switch-text">新增字段自动勾选</span>
          <span class="field-setting-count">已显示 {{ effectiveVisibleFields.length }} / {{ availableFields.length }} 个字段</span>
        </div>
        <div class="field-setting-body">
          <div class="field-setting-list">
            <a-input v-model:value="fieldSettingSearch" placeholder="搜索字段" size="small" allow-clear>
              <template #prefix><SearchOutlined /></template>
            </a-input>
            <a-checkbox
              class="field-setting-check-all"
              :checked="allVisibleFieldsChecked"
              :indeterminate="someVisibleFieldsChecked"
              @change="toggleAllVisibleFields"
            >
              全选
            </a-checkbox>
            <div class="field-setting-items">
              <label v-for="field in filteredFieldSettingFields" :key="field.code" class="field-setting-item">
                <a-checkbox :checked="isFieldVisible(field.code)" @change="toggleVisibleField(field.code, ($event.target as HTMLInputElement).checked)" />
                <span class="field-type-icon">{{ getFieldTypeIcon(field) }}</span>
                <span class="field-setting-name">{{ getDisplayName(field.code) }}</span>
              </label>
            </div>
          </div>
          <div class="field-setting-preview">
            <div v-if="previewRows.length === 0" class="preview-empty">
              <a-empty description="暂无预览数据，请先选择数据表后点击刷新预览" :image="false" />
            </div>
            <a-table v-else
              :columns="fieldSettingPreviewColumns"
              :data-source="previewRows"
              :pagination="previewTablePagination"
              size="small"
              :scroll="previewTableScroll"
              row-key="__idx"
            />
          </div>
        </div>
      </div>

      <!-- 筛选步骤：多条件筛选 + 数据预览 -->
      <div class="editor-canvas editor-canvas-filter" v-else-if="currentStep?.stepType === 'filter'">
        <div class="canvas-toolbar">
          <span class="step-canvas-title"><FilterOutlined /> 筛选条件</span>
          <a-space size="small" style="margin-left:auto;">
            <a-button size="small" @click="addFilterCondition()">添加条件</a-button>
            <a-button size="small" type="primary" @click="applyCurrentFilter">应用筛选</a-button>
            <a-button size="small" type="link" danger @click="clearFilterConditions" v-if="stepConfig.filter.conditions.length">清空</a-button>
          </a-space>
        </div>
        <div class="step-workspace">
          <div class="step-config-strip">
            <div v-if="stepConfig.filter.conditions.length === 0" class="empty-config-hint">
              点击“添加条件”，或从左侧字段列表点击字段快速创建筛选条件。
            </div>
            <div v-for="(condition, ci) in stepConfig.filter.conditions" :key="ci" class="filter-condition-card">
              <a-select
                v-model:value="condition.field"
                placeholder="选择字段"
                size="small"
                show-search
                style="width:180px"
                :filter-option="false"
                @change="onFilterFieldChange(condition)"
              >
                <a-select-option v-for="field in fieldOptionsForCurrentFlow()" :key="field.code" :value="field.code">
                  {{ getFieldTypeIcon(field) }} {{ getDisplayName(field.code) }}
                </a-select-option>
              </a-select>
              <a-select v-model:value="condition.operator" size="small" style="width:112px">
                <a-select-option v-for="option in filterOperatorOptions(condition.field)" :key="option.value" :value="option.value">
                  {{ option.label }}
                </a-select-option>
              </a-select>
              <a-range-picker
                v-if="getFieldKind(condition.field) === 'date' && condition.operator === 'between'"
                v-model:value="condition.value"
                value-format="YYYY-MM-DD"
                size="small"
                style="width:260px"
              />
              <a-date-picker
                v-else-if="getFieldKind(condition.field) === 'date'"
                v-model:value="condition.value"
                value-format="YYYY-MM-DD"
                size="small"
                style="width:160px"
              />
              <a-input
                v-else
                v-model:value="condition.value"
                :placeholder="condition.operator === 'between' || condition.operator === 'in' ? '多个值用英文逗号分隔' : '输入筛选值'"
                size="small"
                style="width:220px"
                @pressEnter="applyCurrentFilter"
              />
              <a-button size="small" type="link" danger @click="removeFilterCondition(ci)">删除</a-button>
            </div>
          </div>
          <div class="step-preview-table">
            <div v-if="previewRows.length === 0" class="preview-empty">
              <a-empty description="暂无预览数据，请先选择数据表后点击刷新预览" :image="false" />
            </div>
            <a-table v-else
              :columns="filteredPreviewColumns"
              :data-source="previewRows"
              :pagination="previewTablePagination"
              size="small"
              :scroll="previewTableScroll"
              row-key="__idx"
            />
          </div>
        </div>
      </div>

      <!-- 分类汇总步骤：分类字段 + 汇总指标 + 数据预览 -->
      <div class="editor-canvas editor-canvas-group" v-else-if="currentStep?.stepType === 'groupBy'">
        <div class="canvas-toolbar">
          <span class="step-canvas-title"><ApartmentOutlined /> 分类汇总</span>
          <a-input
            v-model:value="stepConfig.groupBy.resultName"
            size="small"
            placeholder="结果名称，例如：商品日维度汇总"
            style="width:min(280px, 34vw);"
          />
          <a-space size="small" style="margin-left:auto;">
            <a-button size="small" @click="addGroupAggregation()">添加汇总</a-button>
            <a-button size="small" type="primary" @click="applyGroupByConfig">刷新汇总</a-button>
          </a-space>
        </div>
        <div class="step-workspace">
          <div class="group-config-panel">
            <div class="group-config-row">
              <div class="group-row-label">分类</div>
              <div class="group-row-body">
                <span
                  v-for="field in stepConfig.groupBy.groupFields"
                  :key="groupFieldKey(field)"
                  class="group-field-token"
                >
                  <a-tag
                    closable
                    color="processing"
                    @close.prevent="removeGroupField(groupFieldCode(field))"
                  >
                    {{ getGroupFieldDisplayName(field) }}
                  </a-tag>
                  <a-select
                    v-if="isDateGroupField(field)"
                    :value="groupFieldGranularity(field)"
                    size="small"
                    class="group-date-granularity"
                    @change="(value: any) => setGroupFieldGranularity(field, value)"
                  >
                    <a-select-option value="none">原值</a-select-option>
                    <a-select-option value="day">按日</a-select-option>
                    <a-select-option value="month">按月</a-select-option>
                    <a-select-option value="quarter">按季</a-select-option>
                    <a-select-option value="year">按年</a-select-option>
                  </a-select>
                </span>
                <a-select
                  placeholder="添加分类字段"
                  size="small"
                  style="width:180px"
                  @change="handleGroupFieldSelect"
                >
                  <a-select-option v-for="field in fieldOptionsForCurrentFlow()" :key="field.code" :value="field.code">
                    {{ getFieldTypeIcon(field) }} {{ formatMergeLeftFieldLabel(field) }}
                  </a-select-option>
                </a-select>
              </div>
            </div>
            <div class="group-config-row">
              <div class="group-row-label">汇总</div>
              <div class="group-row-body group-aggregation-list">
                <div v-if="stepConfig.groupBy.aggregations.length === 0" class="empty-config-hint">添加一个数值字段作为汇总指标。</div>
                <div v-for="(item, ai) in stepConfig.groupBy.aggregations" :key="ai" class="aggregation-card">
                  <a-select
                    v-model:value="item.field"
                    placeholder="汇总字段"
                    size="small"
                    style="width:180px"
                    @change="onGroupAggregationFieldChange(item)"
                  >
                    <a-select-option v-for="field in fieldOptionsForCurrentFlow()" :key="field.code" :value="field.code">
                      {{ getFieldTypeIcon(field) }} {{ getDisplayName(field.code) }}
                    </a-select-option>
                  </a-select>
                  <a-select v-model:value="item.method" size="small" style="width:110px" @change="onGroupAggregationFieldChange(item)">
                    <a-select-option value="SUM">求和</a-select-option>
                    <a-select-option value="AVG">平均值</a-select-option>
                    <a-select-option value="MAX">最大值</a-select-option>
                    <a-select-option value="MIN">最小值</a-select-option>
                    <a-select-option value="COUNT">计数</a-select-option>
                  </a-select>
                  <a-input v-model:value="item.alias" placeholder="结果字段名" size="small" style="width:180px" />
                  <a-button size="small" type="link" danger @click="removeGroupAggregation(ai)">移除</a-button>
                </div>
              </div>
            </div>
          </div>
          <div class="step-preview-table">
            <div v-if="previewRows.length === 0" class="preview-empty">
              <a-empty description="暂无汇总结果，请配置分类和汇总字段后刷新" :image="false" />
            </div>
            <a-table v-else
              :columns="filteredPreviewColumns"
              :data-source="previewRows"
              :pagination="previewTablePagination"
              size="small"
              :scroll="previewTableScroll"
              row-key="__idx"
            />
          </div>
        </div>
      </div>

      <!-- 同环比步骤：基于日期序列生成上期/去年同期/环比/同比字段 -->
      <div class="editor-canvas editor-canvas-time-compare" v-else-if="currentStep?.stepType === 'timeCompare'">
        <div class="canvas-toolbar">
          <span class="step-canvas-title"><ClockCircleOutlined /> 同环比</span>
          <a-input
            v-model:value="stepConfig.timeCompare.resultName"
            size="small"
            placeholder="结果名称，例如：月度销售同环比"
            style="width:min(280px, 34vw);"
          />
          <a-space size="small" style="margin-left:auto;">
            <a-button size="small" @click="addTimeCompareMeasure()">添加指标</a-button>
            <a-button size="small" type="primary" @click="applyTimeCompareConfig">刷新预览</a-button>
          </a-space>
        </div>
        <div class="step-workspace">
          <div class="group-config-panel">
            <div class="group-config-row">
              <div class="group-row-label">日期</div>
              <div class="group-row-body">
                <a-select
                  v-model:value="stepConfig.timeCompare.dateField"
                  placeholder="选择日期字段"
                  size="small"
                  show-search
                  style="width:220px"
                >
                  <a-select-option v-for="field in fieldOptionsForCurrentFlow()" :key="field.code" :value="field.code">
                    {{ getFieldTypeIcon(field) }} {{ getDisplayName(field.code) }}
                  </a-select-option>
                </a-select>
                <a-select v-model:value="stepConfig.timeCompare.granularity" size="small" style="width:120px">
                  <a-select-option value="day">按日</a-select-option>
                  <a-select-option value="month">按月</a-select-option>
                  <a-select-option value="quarter">按季</a-select-option>
                  <a-select-option value="year">按年</a-select-option>
                </a-select>
              </div>
            </div>
            <div class="group-config-row">
              <div class="group-row-label">分组</div>
              <div class="group-row-body">
                <a-select
                  v-model:value="stepConfig.timeCompare.partitionFields"
                  mode="multiple"
                  placeholder="可选：按店铺、负责人等分别计算"
                  size="small"
                  show-search
                  style="min-width:320px;max-width:560px"
                >
                  <a-select-option v-for="field in fieldOptionsForCurrentFlow()" :key="field.code" :value="field.code">
                    {{ getFieldTypeIcon(field) }} {{ getDisplayName(field.code) }}
                  </a-select-option>
                </a-select>
              </div>
            </div>
            <div class="group-config-row">
              <div class="group-row-label">类型</div>
              <div class="group-row-body">
                <a-checkbox-group v-model:value="stepConfig.timeCompare.compareTypes">
                  <a-checkbox value="mom">环比</a-checkbox>
                  <a-checkbox value="yoy">同比</a-checkbox>
                </a-checkbox-group>
              </div>
            </div>
            <div class="group-config-row">
              <div class="group-row-label">指标</div>
              <div class="group-row-body group-aggregation-list">
                <div v-if="stepConfig.timeCompare.measureFields.length === 0" class="empty-config-hint">添加一个已汇总好的数值字段，例如销售额求和、费用求和。</div>
                <div v-for="(item, mi) in stepConfig.timeCompare.measureFields" :key="mi" class="aggregation-card">
                  <a-select
                    v-model:value="item.field"
                    placeholder="选择指标字段"
                    size="small"
                    show-search
                    style="width:220px"
                    @change="onTimeCompareMeasureFieldChange(item)"
                  >
                    <a-select-option v-for="field in fieldOptionsForCurrentFlow()" :key="field.code" :value="field.code">
                      {{ getFieldTypeIcon(field) }} {{ getDisplayName(field.code) }}
                    </a-select-option>
                  </a-select>
                  <a-input v-model:value="item.alias" placeholder="输出前缀，默认同字段名" size="small" style="width:220px" />
                  <a-button size="small" type="link" danger @click="removeTimeCompareMeasure(mi)">移除</a-button>
                </div>
              </div>
            </div>
          </div>
          <div class="step-preview-table">
            <div v-if="previewRows.length === 0" class="preview-empty">
              <a-empty description="暂无同环比结果，请选择日期和指标后刷新" :image="false" />
            </div>
            <a-table v-else
              :columns="filteredPreviewColumns"
              :data-source="previewRows"
              :pagination="previewTablePagination"
              size="small"
              :scroll="previewTableScroll"
              row-key="__idx"
            />
          </div>
        </div>
      </div>

      <!-- 数据合并步骤：关联摘要 + 数据预览 -->
      <div class="editor-canvas editor-canvas-merge" v-else-if="currentStep?.stepType === 'dataMerge'">
        <div class="canvas-toolbar">
          <span class="step-canvas-title"><LinkOutlined /> 数据合并</span>
          <a-input
            v-model:value="stepConfig.dataMerge.resultName"
            size="small"
            placeholder="结果名称，如：销售目标合并结果"
            style="width:min(260px, 34vw);"
          />
          <a-space size="small" style="margin-left:auto;">
            <a-button size="small" @click="openMergeModal">配置关联</a-button>
            <a-button size="small" type="primary" @click="refreshPreview">刷新预览</a-button>
          </a-space>
        </div>
        <div class="step-workspace">
          <div :class="['merge-summary-panel', { 'merge-summary-collapsed': mergeRelationsCollapsed, 'merge-summary-expanded': mergeRelationsExpanded }]">
            <div class="merge-summary-toolbar">
              <div class="merge-summary-toolbar-title">
                <strong>关联关系</strong>
                <small>{{ stepConfig.dataMerge.relations.length }} 条</small>
              </div>
              <a-space size="small">
                <a-button size="small" @click="mergeRelationsExpanded = !mergeRelationsExpanded">
                  {{ mergeRelationsExpanded ? '紧凑' : '放大' }}
                </a-button>
                <a-button size="small" @click="mergeRelationsCollapsed = !mergeRelationsCollapsed">
                  {{ mergeRelationsCollapsed ? '展开' : '收起' }}
                </a-button>
              </a-space>
            </div>
            <template v-if="!mergeRelationsCollapsed">
              <div v-if="stepConfig.dataMerge.relations.length === 0" class="empty-config-hint">
                点击“配置关联”，选择关联表、Join Key、Join Type、字段别名和一对多粒度。
              </div>
              <div v-else class="merge-summary-list">
                <div v-for="(relation, ri) in stepConfig.dataMerge.relations" :key="ri" class="merge-relation-summary">
                  <div class="merge-summary-title">
                    <a-tag :color="relation.mergeMode === 'upDown' ? 'blue' : 'geekblue'">{{ relation.mergeMode === 'upDown' ? '上下合并' : (relation.joinType || 'LEFT') }}</a-tag>
                    <span>{{ getMergeSourceLabel(ri) }}</span>
                    <CaretRightOutlined />
                    <strong>{{ getMergeRightSourceLabel(relation) }}</strong>
                    <a-tag v-if="relation.mergeMode !== 'upDown'">{{ relation.cardinality === 'one_to_many' ? '一对多' : '多对一/一对一' }}</a-tag>
                    <a-button
                      size="small"
                      type="link"
                      danger
                      class="merge-delete-link"
                      @click.stop="removeMergeRelation(ri)"
                    >删除</a-button>
                  </div>
                  <div v-if="relation.mergeMode !== 'upDown'" class="merge-summary-line">
                    Join Key：
                    <span v-for="(condition, ci) in relation.conditions" :key="ci">
                      {{ condition.leftField || '-' }} {{ condition.operator || '=' }} {{ condition.rightField || '-' }}
                      <span v-if="ci < relation.conditions.length - 1">，</span>
                    </span>
                  </div>
                  <div v-else class="merge-summary-line">
                    字段对齐：同名字段上下追加，缺失值按类型补齐（数值 0，文本 -）
                  </div>
                  <div class="merge-summary-line">
                    输出字段：
                    <a-tag v-for="field in relation.selectedFields || []" :key="field.field">
                      {{ field.alias || field.field }}
                    </a-tag>
                    <span v-if="!relation.selectedFields?.length">未选择右表字段</span>
                  </div>
                </div>
              </div>
            </template>
          </div>
          <div :class="['step-preview-table', 'merge-preview-table', { 'merge-preview-collapsed': mergePreviewCollapsed, 'merge-preview-expanded': mergePreviewExpanded }]">
            <div class="merge-preview-toolbar">
              <div class="merge-preview-title">
                <strong>合并结果预览</strong>
                <small v-if="previewRows.length">共 {{ previewTotal }} 行，当前 {{ previewRows.length }} 行</small>
              </div>
              <a-space size="small">
                <a-button size="small" @click="mergePreviewExpanded = !mergePreviewExpanded">
                  {{ mergePreviewExpanded ? '紧凑' : '放大' }}
                </a-button>
                <a-button size="small" @click="mergePreviewCollapsed = !mergePreviewCollapsed">
                  {{ mergePreviewCollapsed ? '展开' : '收起' }}
                </a-button>
              </a-space>
            </div>
            <template v-if="!mergePreviewCollapsed">
              <div v-if="previewRows.length === 0" class="preview-empty">
                <a-empty description="暂无合并预览，请完成关联配置后刷新预览" :image="false" />
              </div>
              <a-table v-else
                :columns="filteredPreviewColumns"
                :data-source="previewRows"
                :pagination="previewTablePagination"
                size="small"
                :scroll="previewTableScroll"
                row-key="__idx"
              />
            </template>
          </div>
        </div>
      </div>

      <!-- 其他步骤：配置预览 -->
      <div class="editor-canvas editor-canvas-other" v-else>
        <div class="canvas-toolbar">
          <span style="font-weight:600;font-size:13px;color:#262626;">步骤配置</span>
          <span style="font-size:12px;color:#8c8c8c;margin-left:auto;">{{ stepTypeLabel(currentStep?.stepType || '') }}</span>
        </div>
        <div class="canvas-chart-area" style="flex-direction:column;align-items:stretch;justify-content:flex-start;padding:0;overflow:auto;">
          <div v-if="previewRows.length === 0" style="flex:1;display:flex;align-items:center;justify-content:center;padding:24px;">
            <a-empty description="暂无预览数据，请先选择数据表后点击刷新预览" :image="false" />
          </div>
          <a-table v-else
            :columns="filteredPreviewColumns"
            :data-source="previewRows"
            :pagination="previewTablePagination"
            size="small"
            :scroll="previewTableScroll"
            row-key="__idx"
            style="flex:1;"
          />
        </div>
      </div>

      <!-- 右侧：处理步骤 Pipeline（独占） -->
      <div class="editor-right-panel">
        <!-- 处理步骤 Pipeline -->
        <div class="pipeline-section">
          <div class="pipeline-header">
            <span>处理步骤</span>
            <a-space size="small">
              <a-dropdown>
                <a-button size="small"><PlusOutlined /></a-button>
                <template #overlay>
                  <a-menu @click="(e: any) => handleAddStep(e)">
                    <a-menu-item key="filter">筛选</a-menu-item>
                    <a-menu-item key="groupBy">分类汇总</a-menu-item>
                  <a-menu-item key="fieldSetting">字段设置</a-menu-item>
                  <a-menu-item key="timeCompare">同环比</a-menu-item>
                  <a-menu-item key="computedField">计算字段</a-menu-item>
                  <a-menu-item key="dataMerge">数据合并</a-menu-item>
                  </a-menu>
                </template>
              </a-dropdown>
              <a-button type="primary" size="small" @click="handleAddChartStep">图表</a-button>
            </a-space>
          </div>
          <div class="pipeline-source">
            <div class="pipeline-source-title">
              <span class="pipeline-source-label">数据源节点</span>
              <a-button type="link" size="small" @click="openSourceModal">配置</a-button>
            </div>
            <button type="button" class="pipeline-source-compact" @click="openSourceModal">
              <span>主来源</span>
              <strong>{{ selectedTable || '未选择数据表' }}</strong>
              <small>{{ allFlowSourceNodes().length }} 个可用数据源，点击配置</small>
            </button>
          </div>
          <a-empty v-if="steps.length === 0" description="暂无步骤" style="margin-top:12px;" />
          <div v-else class="pipeline-steps">
            <template v-for="(step, index) in steps" :key="step.stepId">
              <a-dropdown v-if="canInsertBeforeStep(index)" trigger="click">
                <button class="pipeline-insert-control" type="button" aria-label="Insert step" @click.stop>
                  <span class="pipeline-insert-line"></span>
                  <span class="pipeline-insert-dot"><PlusOutlined /></span>
                </button>
                <template #overlay>
                  <a-menu @click="(e: any) => handleAddStepAt(index, e)">
                    <a-menu-item key="computedField">计算字段</a-menu-item>
                    <a-menu-item key="dataMerge">数据合并</a-menu-item>
                    <a-menu-item key="filter">筛选</a-menu-item>
                    <a-menu-item key="groupBy">分类汇总</a-menu-item>
                    <a-menu-item key="timeCompare">同环比</a-menu-item>
                    <a-menu-item key="fieldSetting">字段设置</a-menu-item>
                  </a-menu>
                </template>
              </a-dropdown>
              <div
                :class="['pipeline-step', { 'pipeline-step-active': currentStepIndex === index }]"
                :data-step-index="index"
                :data-step-id="step.stepId"
                :data-step-type="step.stepType"
                :data-chart-type="step.stepType === 'chart' ? chartStepDataChartType(step) : undefined"
                :data-chart-title="step.stepType === 'chart' ? chartStepDataTitle(step) : undefined"
                @click="selectStep(index)"
              >
                <span class="pipeline-step-icon">
                  <FilterOutlined v-if="step.stepType === 'filter'" />
                  <ApartmentOutlined v-else-if="step.stepType === 'groupBy'" />
                  <ClockCircleOutlined v-else-if="step.stepType === 'timeCompare'" />
                  <FieldNumberOutlined v-else-if="step.stepType === 'fieldSetting'" />
                  <FunctionOutlined v-else-if="step.stepType === 'computedField'" />
                  <LinkOutlined v-else-if="step.stepType === 'dataMerge'" />
                  <BarChartOutlined v-else-if="step.stepType === 'chart'" />
                </span>
                <span class="pipeline-step-type">{{ stepTypeLabel(step.stepType) }}</span>
                <span class="pipeline-step-summary">{{ stepSummary(step) }}</span>
                <a-button type="link" size="small" danger @click.stop="removeStep(index)" class="pipeline-step-del">x</a-button>
                <a-select
                  v-if="step.stepType !== 'chart' || stepInputOptions(index).length > 1"
                  v-model:value="step.inputNodeId"
                  size="small"
                  class="pipeline-step-input"
                  placeholder="输入来源"
                  @click.stop
                  @change="onStepInputChange(step)"
                >
                  <a-select-option v-for="option in stepInputOptions(index)" :key="option.value" :value="option.value">
                    {{ option.label }}
                  </a-select-option>
                </a-select>
              </div>
            </template>
          </div>
        </div>
      </div>
    </div>

    <!-- 计算字段弹窗 -->
    <ComputedFieldModal
      v-model:visible="computedFieldModalVisible"
      :fields="computedFieldModalFields"
      :initial-name="currentStep?.stepType === 'computedField' ? (currentStep.config as any).fieldName || '' : ''"
      :initial-expression="currentStep?.stepType === 'computedField' ? (currentStep.config as any).expression || '' : ''"
      :table-id="tableId"
      :table-name="selectedTable"
      :flow-config="computedFieldValidateFlowConfig"
      :input-node-id="currentStep?.stepType === 'computedField' ? currentStep.inputNodeId || defaultInputNodeIdForStep(currentStep) : ''"
      @confirm="handleComputedFieldConfirm"
    />

    <a-modal
      v-model:open="measureConfigModalVisible"
      class="measure-config-modal"
      :title="activeMeasureConfig ? measureScopeLabel(activeMeasureConfig.scope) + '属性' : '指标属性'"
      width="620px"
      :destroy-on-close="false"
      ok-text="应用"
      cancel-text="取消"
      @ok="applyMeasureConfigModal"
      @cancel="closeMeasureConfigModal"
    >
      <div v-if="activeMeasureConfig?.measure" class="measure-config-body">
        <div class="measure-config-section">
          <div class="measure-config-section-title">基础</div>
          <label class="measure-config-row">
            <span>显示名</span>
            <a-input v-model:value="activeMeasureConfig.measure.displayName" placeholder="默认使用字段名称" size="small" />
          </label>
          <label class="measure-config-row">
            <span>计算方式</span>
            <a-select v-model:value="activeMeasureConfig.measure.metricKind" size="small" @change="onMeasureKindChange(activeMeasureConfig.measure)">
              <a-select-option value="value">普通聚合</a-select-option>
              <a-select-option value="ratio">聚合后相除</a-select-option>
            </a-select>
          </label>
          <label v-if="!isRatioMeasure(activeMeasureConfig.measure)" class="measure-config-row">
            <span>聚合</span>
            <a-select v-model:value="activeMeasureConfig.measure.aggregation" size="small">
              <a-select-option value="SUM">求和</a-select-option>
              <a-select-option value="AVG">平均</a-select-option>
              <a-select-option value="MAX">最大</a-select-option>
              <a-select-option value="MIN">最小</a-select-option>
              <a-select-option value="COUNT">计数</a-select-option>
            </a-select>
          </label>
        </div>
        <div class="measure-config-section">
          <div class="measure-config-section-title">数值格式</div>
          <div class="measure-config-grid">
            <label class="measure-config-row">
              <span>单位</span>
              <a-select v-model:value="activeMeasureConfig.measure.unit" size="small">
                <a-select-option value="">无</a-select-option>
                <a-select-option value="万">万</a-select-option>
                <a-select-option value="亿">亿</a-select-option>
                <a-select-option value="千">千</a-select-option>
                <a-select-option value="%">%</a-select-option>
                <a-select-option value="custom">自定义</a-select-option>
              </a-select>
            </label>
            <label class="measure-config-row">
              <span>小数</span>
              <a-input-number v-model:value="activeMeasureConfig.measure.decimalPlaces" :min="0" :max="6" size="small" style="width:100%;" />
            </label>
          </div>
          <label v-if="activeMeasureConfig.measure.unit === 'custom'" class="measure-config-row">
            <span>后缀</span>
            <a-input v-model:value="activeMeasureConfig.measure.unitSuffix" placeholder="如：万元、%" size="small" />
          </label>
        </div>
        <div class="measure-config-section">
          <div class="measure-config-section-title">样式</div>
          <div class="measure-config-grid">
            <label class="measure-config-row">
              <span>颜色</span>
              <a-input v-model:value="activeMeasureConfig.measure.color" type="color" size="small" style="width:42px;height:28px;padding:0;cursor:pointer;" />
            </label>
            <label class="measure-config-row">
              <span>透明度</span>
              <a-input-number v-model:value="activeMeasureConfig.measure.colorOpacity" :min="0" :max="100" size="small" style="width:100%;" />
            </label>
          </div>
        </div>
        <div class="measure-config-section">
          <div class="measure-config-section-title">计算</div>
          <template v-if="isRatioMeasure(activeMeasureConfig.measure)">
            <div class="measure-config-grid">
              <label class="measure-config-row">
                <span>分子</span>
                <a-select v-model:value="activeMeasureConfig.measure.numeratorField" size="small" show-search>
                  <a-select-option v-for="field in chartFilterFieldOptions" :key="'modal-num-' + field.code" :value="field.code">{{ getDisplayName(field.code) }}</a-select-option>
                </a-select>
              </label>
              <label class="measure-config-row">
                <span>分母</span>
                <a-select v-model:value="activeMeasureConfig.measure.denominatorField" size="small" show-search>
                  <a-select-option v-for="field in chartFilterFieldOptions" :key="'modal-den-' + field.code" :value="field.code">{{ getDisplayName(field.code) }}</a-select-option>
                </a-select>
              </label>
            </div>
            <label class="measure-config-row">
              <span>倍率</span>
              <a-input-number v-model:value="activeMeasureConfig.measure.ratioMultiplier" :min="1" :max="10000" size="small" style="width:160px;" />
            </label>
            <div class="measure-formula-preview">
              <span>公式预览</span>
              <code>{{ ratioFormulaPreview(activeMeasureConfig.measure) }}</code>
            </div>
            <div v-if="ratioMeasureWarning(activeMeasureConfig.measure)" class="measure-config-warning">{{ ratioMeasureWarning(activeMeasureConfig.measure) }}</div>
          </template>
          <div v-else class="measure-config-empty">普通聚合指标不需要分子/分母配置。</div>
        </div>
      </div>
    </a-modal>

    <a-modal
      v-model:open="sourceModalVisible"
      title="配置数据源节点"
      width="760px"
      :footer="null"
      :destroy-on-close="false"
    >
      <div class="source-modal-body">
        <div class="source-modal-head">
          <span>当前数据集内的表默认都可以作为输入来源；添加数据源用于接入其他数据集。</span>
          <a-button size="small" type="primary" @click="addFlowSourceNode">添加数据源</a-button>
        </div>
        <div class="source-modal-list">
          <div class="source-modal-card">
            <div class="source-modal-card-title">
              <strong>主来源</strong>
              <span>{{ datasetId || '-' }}</span>
            </div>
            <a-select
              v-model:value="selectedTable"
              placeholder="数据表"
              size="small"
              style="width:100%;"
              @change="onTableChange"
              :loading="tableListLoading"
            >
              <a-select-option v-for="tbl in tableList" :key="tbl" :value="tbl">{{ tbl }}</a-select-option>
            </a-select>
          </div>
          <div v-for="(source, sourceOffset) in extraFlowSources" :key="source.nodeId" class="source-modal-card">
            <div class="source-modal-card-title">
              <strong>{{ sourceLabel(source) }}</strong>
              <a-button type="link" size="small" danger @click="removeFlowSourceNode(sourceOffset + 1)">删除</a-button>
            </div>
            <a-select
              v-model:value="source.datasetId"
              size="small"
              style="width:100%;margin-bottom:8px;"
              :loading="mergeDatasetLoading"
              placeholder="选择数据集"
              @change="(value: any) => onFlowSourceDatasetChange(source, value)"
            >
              <a-select-option v-for="dataset in mergeDatasetList" :key="dataset.id" :value="String(dataset.id)">
                {{ dataset.datasetName || dataset.datasetCode || dataset.id }}
              </a-select-option>
            </a-select>
            <a-select
              v-model:value="source.tableName"
              size="small"
              style="width:100%;"
              :disabled="!source.datasetId"
              placeholder="选择数据表"
              @change="(value: any) => onFlowSourceTableChange(source, value)"
            >
              <a-select-option v-for="tbl in mergeTablesForDataset(source.datasetId)" :key="tbl" :value="tbl">{{ tbl }}</a-select-option>
            </a-select>
          </div>
        </div>
      </div>
    </a-modal>

    <a-modal
      v-model:open="mergeModalVisible"
      :title="mergeWizardStage === 'pick' ? '选择要合并的表' : '数据合并'"
      width="1180px"
      :destroy-on-close="false"
      :ok-text="mergeWizardStage === 'pick' ? '下一步' : '保存配置'"
      @ok="handleMergeModalOk"
    >
      <div v-if="currentStep?.stepType === 'dataMerge' && mergeWizardStage === 'pick'" class="merge-picker-body">
        <div class="merge-picker-side">
          <div class="merge-picker-title">合并方式</div>
          <button
            type="button"
            class="merge-mode-card"
            :class="{ active: mergePickMode === 'leftRight' }"
            @click="mergePickMode = 'leftRight'"
          >
            <span class="merge-mode-icon">↔</span>
            <span>
              <strong>左右合并</strong>
              <small>按 Join Key 把右表字段带入当前结果</small>
            </span>
          </button>
          <button
            type="button"
            class="merge-mode-card"
            :class="{ active: mergePickMode === 'upDown' }"
            @click="mergePickMode = 'upDown'"
          >
            <span class="merge-mode-icon">↕</span>
            <span>
              <strong>上下合并</strong>
              <small>按同名字段追加数据，缺失字段按类型补默认值</small>
            </span>
          </button>
          <div class="merge-picker-note">
            左右合并用于按 Join Key 横向补字段；上下合并用于追加同结构数据，同名字段自动对齐，数值缺失补 0，文本缺失补 “-”。
          </div>
        </div>
        <div class="merge-picker-main">
          <div class="merge-source-hint">
            <span>当前左表</span>
            <strong>{{ getMergeSourceLabel(stepConfig.dataMerge.relations.length) }}</strong>
            <small>新选择的表会与这个结果继续关联</small>
          </div>
          <div class="merge-picker-toolbar">
            <label>
              <span>合并来源</span>
              <a-select
                v-model:value="mergePickSourceType"
                style="width:160px"
                @change="onMergePickSourceTypeChange"
              >
                <a-select-option value="table">数据表</a-select-option>
                <a-select-option value="node">上游结果</a-select-option>
              </a-select>
            </label>
            <label>
              <span>选择数据集</span>
              <a-select
                v-model:value="mergePickDatasetId"
                :loading="mergeDatasetLoading"
                placeholder="请选择数据集"
                style="width:260px"
                :disabled="mergePickSourceType !== 'table'"
                @change="onMergePickDatasetChange"
              >
                <a-select-option v-for="dataset in mergeDatasetList" :key="dataset.id" :value="String(dataset.id)">
                  {{ dataset.datasetName || dataset.datasetCode || dataset.id }}
                </a-select-option>
              </a-select>
            </label>
            <label v-if="mergePickSourceType === 'table'">
              <span>选择数据表</span>
              <a-select
                v-model:value="mergePickTableName"
                placeholder="请选择要合并的表"
                style="width:260px"
                :disabled="!mergePickDatasetId"
                @change="onMergePickTableChange"
              >
                <a-select-option v-for="tbl in mergeTablesForDataset(mergePickDatasetId)" :key="tbl" :value="tbl">{{ tbl }}</a-select-option>
              </a-select>
            </label>
            <label v-else>
              <span>选择上游结果</span>
              <a-select
                v-model:value="mergePickInputNodeId"
                show-search
                placeholder="选择已有数据源或上游步骤结果"
                style="width:300px"
                @change="onMergePickInputNodeChange"
              >
                <a-select-option v-for="option in mergePickInputOptions" :key="option.value" :value="option.value">
                  {{ option.label }}
                </a-select-option>
              </a-select>
            </label>
            <a-button
              v-if="mergePickSourceType === 'table'"
              size="small"
              :disabled="!mergePickDatasetId || !mergePickTableName"
              @click="loadMergePickPreview"
            >刷新预览</a-button>
          </div>
          <div class="merge-picker-content">
            <div class="merge-picker-fields">
              <div class="merge-picker-subtitle">输出字段</div>
              <a-input v-model:value="mergePickFieldSearch" placeholder="搜索字段" size="small" allow-clear />
              <div v-if="mergePickPreviewFields.length" class="merge-field-checks">
                <a-checkbox
                  :checked="mergePickFieldCodes.length === mergePickPreviewFields.length"
                  @change="toggleAllMergePickFields"
                >
                  全选
                </a-checkbox>
                <a-checkbox-group v-model:value="mergePickFieldCodes" class="merge-field-check-list">
                  <a-checkbox v-for="field in filteredMergePickPreviewFields" :key="field.code" :value="field.code">
                    <span class="field-type-icon">{{ getFieldTypeIcon(field) }}</span>
                    <span>{{ field.name || field.code }}</span>
                  </a-checkbox>
                </a-checkbox-group>
              </div>
              <a-empty v-else description="选择表后显示字段" :image="false" style="padding:24px 0;" />
            </div>
            <div class="merge-picker-preview">
              <div class="merge-picker-preview-head">
                <span>{{ mergePickPreviewTitle }}</span>
                <small v-if="mergePickPreviewRows.length">
                  {{ mergePickPreviewDateInfo?.value ? '最新日期 ' + mergePickPreviewDateInfo.value + ' · ' : '' }}预览 {{ mergePickPreviewRows.length }} 行
                </small>
              </div>
              <a-table
                v-if="mergePickPreviewRows.length"
                size="small"
                :data-source="mergePickPreviewRows"
                :columns="mergePickPreviewColumns"
                :pagination="false"
                :loading="mergePickPreviewLoading"
                row-key="__idx"
                :scroll="{ x: 'max-content', y: 420 }"
              />
              <div v-else class="merge-preview-empty">
                <a-empty :description="mergePickPreviewEmptyText" :image="false" />
              </div>
            </div>
          </div>
        </div>
      </div>

      <div v-else-if="currentStep?.stepType === 'dataMerge'" class="merge-modal-body">
        <div class="merge-modal-aside">
          <div class="merge-modal-source-title">来源表</div>
          <div class="merge-source-select">
            <a-select
              v-model:value="mergeInputNodeId"
              size="small"
              style="width:100%;"
              placeholder="选择左侧来源"
              @change="onMergeInputNodeChange"
            >
              <a-select-option v-for="option in mergeStepInputOptions" :key="option.value" :value="option.value">
                {{ option.label }}
              </a-select-option>
            </a-select>
            <small>可选择数据源节点或上游步骤结果</small>
          </div>
          <div class="merge-modal-source-title">已选关联表</div>
          <div v-if="stepConfig.dataMerge.relations.length === 0" class="empty-config-hint">尚未配置关联表</div>
          <button
            v-for="(relation, idx) in stepConfig.dataMerge.relations"
            :key="idx"
            type="button"
            class="merge-table-node merge-table-button"
            :class="{ active: idx === mergeActiveRelationIndex }"
            @click="selectMergeRelation(idx)"
          >
            <span class="field-type-icon">T</span>
            <span class="merge-table-name">{{ getMergeRightSourceLabel(relation) }}</span>
          </button>
        </div>
        <div class="merge-modal-main">
          <div class="merge-modal-toolbar">
            <span>先选右表，再配置 Join Key 和输出字段。上一条关联的输出别名会立即作为下一条关联的左侧字段。</span>
            <a-button size="small" class="merge-add-relation-btn" @click="openMergePicker">添加关联表</a-button>
          </div>
          <div class="merge-result-name-row">
            <span>结果名称</span>
            <a-input
              v-model:value="stepConfig.dataMerge.resultName"
              size="small"
              placeholder="例如：销售目标合并结果"
            />
          </div>
          <div v-if="stepConfig.dataMerge.relations.length === 0" class="merge-empty-config">
            <a-empty description="尚未选择关联表" :image="false" />
            <a-button type="primary" @click="openMergePicker">选择要合并的表</a-button>
          </div>
          <div
            v-for="(relation, ri) in stepConfig.dataMerge.relations"
            v-show="ri === mergeActiveRelationIndex"
            :key="ri"
            class="merge-config-card"
          >
            <div class="merge-config-card-head">
              <span>{{ getMergeRightSourceLabel(relation) }}</span>
              <a-button size="small" danger @click="removeMergeRelation(ri)">删除当前关联</a-button>
            </div>
            <div v-if="relation.mergeMode === 'upDown'" class="merge-updown-config">
              <div class="merge-updown-head">
                <div>
                  <strong>上下合并字段对齐</strong>
                  <small>按输出字段名追加数据；左表或右表缺失时，数值补 0，文本补 -。</small>
                </div>
                <a-button size="small" class="merge-add-relation-btn" @click="openMergePicker">继续追加表</a-button>
              </div>
              <div class="merge-config-grid">
                <label>
                  <span>合并来源</span>
                  <a-select
                    :value="mergeRightSourceType(relation)"
                    size="small"
                    style="width:100%"
                    @change="(value: any) => onMergeRightSourceTypeChange(relation, value)"
                  >
                    <a-select-option value="table">数据表</a-select-option>
                    <a-select-option value="node">上游结果</a-select-option>
                  </a-select>
                </label>
                <label v-if="mergeRightSourceType(relation) === 'table'">
                  <span>合并数据集</span>
                  <a-select
                    v-model:value="relation.rightDatasetId"
                    size="small"
                    style="width:100%"
                    :loading="mergeDatasetLoading"
                    @change="onMergeRightDatasetChange(relation)"
                  >
                    <a-select-option v-for="dataset in mergeDatasetList" :key="dataset.id" :value="String(dataset.id)">
                      {{ dataset.datasetName || dataset.datasetCode || dataset.id }}
                    </a-select-option>
                  </a-select>
                </label>
                <label v-if="mergeRightSourceType(relation) === 'table'">
                  <span>合并表</span>
                  <a-select
                    v-model:value="relation.rightTableName"
                    size="small"
                    style="width:100%"
                    @change="onMergeRightTableChange(relation)"
                  >
                    <a-select-option v-for="tbl in mergeTablesForDataset(relation.rightDatasetId || datasetId)" :key="tbl" :value="tbl">{{ tbl }}</a-select-option>
                  </a-select>
                </label>
                <label v-else>
                  <span>合并上游结果</span>
                  <a-select
                    v-model:value="relation.rightInputNodeId"
                    size="small"
                    style="width:100%"
                    show-search
                    placeholder="选择数据源节点或上游结果"
                    @change="(value: any) => onMergeRightInputNodeChange(relation, value)"
                  >
                    <a-select-option v-for="option in mergeRightInputOptions(ri)" :key="option.value" :value="option.value">
                      {{ option.label }}
                    </a-select-option>
                  </a-select>
                </label>
              </div>
              <div class="merge-updown-table">
                <div class="merge-updown-row merge-updown-row-head">
                  <span>输出字段</span>
                  <span>左侧字段</span>
                  <span>右侧字段</span>
                  <span>类型</span>
                  <span></span>
                </div>
                <div v-for="(field, fi) in relation.selectedFields || []" :key="fi" class="merge-updown-row">
                  <a-input v-model:value="field.alias" size="small" placeholder="输出字段" />
                  <a-select v-model:value="field.leftField" size="small" show-search allow-clear placeholder="左侧字段">
                    <a-select-option v-for="option in mergeLeftFieldsForRelation(ri)" :key="option.code" :value="option.code">
                      {{ getFieldTypeIcon(option) }} {{ formatMergeLeftFieldLabel(option) }}
                    </a-select-option>
                  </a-select>
                  <a-select v-model:value="field.rightField" size="small" show-search allow-clear placeholder="右侧字段" @change="onMergeUpDownRightFieldChange(relation, field, $event)">
                    <a-select-option v-for="option in rightTableFields(relation)" :key="option.code" :value="option.code">
                      {{ getFieldTypeIcon(option) }} {{ getDisplayName(option.code) }}
                    </a-select-option>
                  </a-select>
                  <a-select v-model:value="field.type" size="small">
                    <a-select-option value="string">文本</a-select-option>
                    <a-select-option value="number">数值</a-select-option>
                    <a-select-option value="date">日期</a-select-option>
                    <a-select-option value="boolean">布尔</a-select-option>
                  </a-select>
                  <a-button size="small" type="link" danger @click="removeMergeSelectedField(relation, fi)">移除</a-button>
                </div>
              </div>
            </div>

            <template v-else>
            <div class="merge-config-grid">
              <label>
                <span>关联来源</span>
                <a-select
                  :value="mergeRightSourceType(relation)"
                  size="small"
                  style="width:100%"
                  @change="(value: any) => onMergeRightSourceTypeChange(relation, value)"
                >
                  <a-select-option value="table">数据表</a-select-option>
                  <a-select-option value="node">上游结果</a-select-option>
                </a-select>
              </label>
              <label v-if="mergeRightSourceType(relation) === 'table'">
                <span>关联数据集</span>
                <a-select
                  v-model:value="relation.rightDatasetId"
                  size="small"
                  style="width:100%"
                  :loading="mergeDatasetLoading"
                @change="onMergeRightDatasetChange(relation)"
                >
                  <a-select-option v-for="dataset in mergeDatasetList" :key="dataset.id" :value="String(dataset.id)">
                    {{ dataset.datasetName || dataset.datasetCode || dataset.id }}
                  </a-select-option>
                </a-select>
              </label>
              <label v-if="mergeRightSourceType(relation) === 'table'">
                <span>关联表</span>
                <a-select
                  v-model:value="relation.rightTableName"
                  size="small"
                  style="width:100%"
                  @change="onMergeRightTableChange(relation)"
                >
                  <a-select-option v-for="tbl in mergeTablesForDataset(relation.rightDatasetId || datasetId)" :key="tbl" :value="tbl">{{ tbl }}</a-select-option>
                </a-select>
              </label>
              <label v-else>
                <span>关联上游结果</span>
                <a-select
                  v-model:value="relation.rightInputNodeId"
                  size="small"
                  style="width:100%"
                  show-search
                  placeholder="选择数据源节点或上游结果"
                  @change="(value: any) => onMergeRightInputNodeChange(relation, value)"
                >
                  <a-select-option v-for="option in mergeRightInputOptions(ri)" :key="option.value" :value="option.value">
                    {{ option.label }}
                  </a-select-option>
                </a-select>
              </label>
              <label>
                <span>Join Type</span>
                <a-select v-model:value="relation.joinType" size="small" style="width:100%">
                  <a-select-option value="LEFT">左连接</a-select-option>
                  <a-select-option value="INNER">内连接</a-select-option>
                  <a-select-option value="RIGHT">右连接</a-select-option>
                  <a-select-option value="FULL">全连接</a-select-option>
                </a-select>
              </label>
              <label>
                <span>一对多粒度</span>
                <a-select v-model:value="relation.cardinality" size="small" style="width:100%">
                  <a-select-option value="many_to_one">多对一 / 一对一</a-select-option>
                  <a-select-option value="one_to_many">一对多</a-select-option>
                </a-select>
              </label>
            </div>

            <div class="merge-config-section">
              <div class="merge-section-head">
                <span>Join Key</span>
                <small>{{ getMergeSourceLabel(ri) }}</small>
                <a-button size="small" type="link" @click="addMergeCondition(relation)">添加关联字段</a-button>
              </div>
              <div v-for="(condition, ci) in relation.conditions" :key="ci" class="merge-condition-row">
                <a-select v-model:value="condition.leftField" :placeholder="getMergeLeftFieldPlaceholder(ri)" size="small" show-search style="width:220px">
                  <a-select-option v-for="field in mergeLeftFieldsForRelation(ri)" :key="field.code" :value="field.code">
                    {{ getFieldTypeIcon(field) }} {{ formatMergeLeftFieldLabel(field) }}
                  </a-select-option>
                </a-select>
                <a-select v-model:value="condition.leftTransform" size="small" style="width:108px">
                  <a-select-option value="none">原值</a-select-option>
                  <a-select-option value="date">转日期</a-select-option>
                  <a-select-option value="month_start">月初</a-select-option>
                </a-select>
                <a-select v-model:value="condition.operator" size="small" style="width:86px">
                  <a-select-option value="=">=</a-select-option>
                  <a-select-option value="<>">不等于</a-select-option>
                  <a-select-option value=">">大于</a-select-option>
                  <a-select-option value=">=">大于等于</a-select-option>
                  <a-select-option :value="'<'">小于</a-select-option>
                  <a-select-option :value="'<='">小于等于</a-select-option>
                </a-select>
                <a-select v-model:value="condition.rightField" placeholder="关联表字段" size="small" show-search style="width:220px">
                  <a-select-option v-for="field in rightTableFields(relation)" :key="field.code" :value="field.code">
                    {{ getFieldTypeIcon(field) }} {{ getDisplayName(field.code) }}
                  </a-select-option>
                </a-select>
                <a-select v-model:value="condition.rightTransform" size="small" style="width:108px">
                  <a-select-option value="none">原值</a-select-option>
                  <a-select-option value="date">转日期</a-select-option>
                  <a-select-option value="month_start">月初</a-select-option>
                </a-select>
                <a-button size="small" type="link" danger @click="removeMergeCondition(relation, ci)">删除</a-button>
              </div>
            </div>

            <div class="merge-config-section">
              <div class="merge-section-head">
                <span>输出字段与别名</span>
                <a-button size="small" type="link" @click="addMergeSelectedField(relation)">添加字段</a-button>
              </div>
              <div v-if="!relation.selectedFields?.length" class="empty-config-hint">选择需要从关联表带入的字段，并设置在后续步骤中展示的别名。</div>
              <div v-for="(field, fi) in relation.selectedFields || []" :key="fi" class="merge-field-row">
                <a-select v-model:value="field.field" placeholder="右表字段" size="small" show-search style="width:220px" @change="onMergeSelectedFieldChange(relation, field, $event)">
                  <a-select-option v-for="option in rightTableFields(relation)" :key="option.code" :value="option.code">
                    {{ getFieldTypeIcon(option) }} {{ getDisplayName(option.code) }}
                  </a-select-option>
                </a-select>
                <a-input v-model:value="field.alias" placeholder="字段别名" size="small" style="width:220px" />
                <a-select v-model:value="field.type" size="small" style="width:110px">
                  <a-select-option value="string">文本</a-select-option>
                  <a-select-option value="number">数值</a-select-option>
                  <a-select-option value="date">日期</a-select-option>
                  <a-select-option value="boolean">布尔</a-select-option>
                </a-select>
                <a-button size="small" type="link" danger @click="removeMergeSelectedField(relation, fi)">移除</a-button>
              </div>
            </div>
            </template>
          </div>
        </div>
      </div>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, nextTick, watch, h, onBeforeUnmount } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { PlusOutlined, FilterOutlined, ApartmentOutlined, FieldNumberOutlined, FunctionOutlined, BarChartOutlined, DeleteOutlined, CaretRightOutlined, LinkOutlined, EditOutlined, SearchOutlined, ArrowLeftOutlined, ClockCircleOutlined } from '@ant-design/icons-vue';
import { message, Modal } from 'ant-design-vue';
import { buildChartDataResult, buildChartQueryPlan, chartVisualSpecForNewWrite, migrateLegacyChartConfigToSpec } from '@sanqingqi/schemas';
import type { ChartDataResult, ChartDataSource, ChartSpec, ChartVisualSpec } from '@sanqingqi/schemas';
import { get, put, post } from '@/utils/request';
import { getDatasetFields, getDatasetPreview, listDatasets } from '@/services/dataCenter';
import { defaultFieldFormat, defaultNumberFormat, formatFieldValue } from '@/utils/fieldFormat';
import { buildAvailableFlowSourceNodes, makeFlowSourceNodeId } from '@/utils/analysisFlow';
import { isRequestCanceled } from '@shared/apiError';
import { splitComboMeasures } from '@shared/chartConfig';
import { consumeFocusReturnContext } from '@shared/productNavigation';
import RuntimeChartRenderer from '@shared/components/RuntimeChartRenderer.vue';
import { resolveDashboardThemeRuntime } from '@shared/dashboardThemes';
import { resolveDashboardComponentRenderState } from '@shared/dashboardVisualState';
import { resolveMetricDisplayParts } from '@shared/dashboardValueFormat';
import { createRenderMetrics } from '@shared/renderMetrics';
import {
  barGeometryModelFromVisual,
  barVisualOverridesFromViewConfig,
  mergeBarVisualGeometry,
  mergeChartVisual,
  normalizeBarGeometryModel,
} from '@shared/chartVisualConfig';
import ComputedFieldModal from './ComputedFieldModal.vue';
import ChartBarGeometryControls from '@/components/chart/ChartBarGeometryControls.vue';
import {
  appendAnalysisMetricItem,
  buildRatioFormulaPreview,
  getMeasureConfigSummary,
  getRatioMeasureWarning,
  isRatioMeasure,
  moveAnalysisMetricItem,
  normalizeAnalysisMetricItems,
  removeAnalysisMetricItem,
} from './chartMeasureConfig';
import {
  METRIC_CARD_LAYOUT_OPTIONS,
  normalizeMetricCardConfig,
  metricDisplayNumber,
  resolveMetricRowValue,
  resolveMetricConditionalStyle,
  solveMetricCardLayout,
  solveMetricTypography,
  type MetricCardLayout,
  type MetricCardLayoutIntent,
  type MetricConditionalRule,
} from '@shared/metricCard';

const router = useRouter();
const route = useRoute();

async function leaveEditor() {
  const context = consumeFocusReturnContext(
    window.sessionStorage,
    'analysis',
    '/analysis/tables',
  );
  await router.push(context.path);
  await nextTick();
  window.requestAnimationFrame(() => window.scrollTo(context.scrollX, context.scrollY));
}

const tableId = computed(() => route.params.id as string);
const tableName = ref('');
const datasetId = ref('');
const saving = ref(false);
const previewLoading = ref(false);

// ===== 数据预览状态 =====
const previewRows = ref<any[]>([]);
const previewTotal = ref(0);
const previewSql = ref('');
const previewColumns = ref<any[]>([]);
const previewPageNo = ref(1);
const previewPageSize = ref(50);
const previewDateInfo = ref<{ field?: string; value?: string } | null>(null);
const previewRequestController = ref<AbortController | null>(null);
let previewRequestSeq = 0;
const chartDataRows = ref<any[]>([]);  // 图表全量聚合数据
const chartDataLoading = ref(false);
let chartQuerySeq = 0;
const chartQueryCacheTtlMs = 60_000;
const chartQueryCache = new Map<string, { rows: any[]; cachedAt: number }>();
let chartRequestController: AbortController | null = null;
const chartFilters = ref<Array<{ field: string; operator: string; value: any }>>([]);
const chartReady = computed(() => chartDataRows.value && chartDataRows.value.length > 0);

const previewVisibleCols = ref<string[]>([]);
const sqlExpanded = ref(false);
const previewFieldMetaCache = ref<Map<string, FieldOption>>(new Map());
const mergePreviewCollapsed = ref(false);
const mergePreviewExpanded = ref(false);
const mergeRelationsCollapsed = ref(false);
const mergeRelationsExpanded = ref(false);

// Persist preview column selection to localStorage
const PREVIEW_COLS_KEY = 'analysis_preview_cols_';
function loadPreviewCols() {
  try {
    const saved = localStorage.getItem(PREVIEW_COLS_KEY + tableId.value);
    if (saved) previewVisibleCols.value = JSON.parse(saved);
  } catch { /* ignore */ }
}
function savePreviewCols() {
  if (tableId.value) {
    localStorage.setItem(PREVIEW_COLS_KEY + tableId.value, JSON.stringify(previewVisibleCols.value));
  }
}
watch(previewVisibleCols, savePreviewCols, { deep: true });
const getPreviewColumnKey = (column: any) => column?.key || column?.dataIndex;
function withFormattedCell(column: any) {
  const key = getPreviewColumnKey(column);
  const title = getDisplayName(key) || key;
  return {
    ...column,
    dataIndex: key,
    key,
    title,
    width: getPreviewColumnWidth(title),
    ellipsis: true,
    customRender: ({ record }: { record: any }) => formatCell(record, key),
    customHeaderCell: () => ({
      class: 'analysis-preview-th',
      title,
    }),
    customCell: (record: any) => ({
      class: 'analysis-preview-td',
      title: formatCell(record, key),
    }),
  };
}
function getPreviewColumnWidth(title: string): number {
  const len = String(title || '').length;
  if (len <= 4) return 92;
  if (len <= 8) return 118;
  if (len <= 14) return 148;
  return 176;
}
const previewTablePagination = computed(() => ({
  current: previewPageNo.value,
  pageSize: previewPageSize.value,
  total: previewTotal.value,
  size: 'small',
  showSizeChanger: true,
  pageSizeOptions: ['20', '50', '100', '200', '500'],
  showQuickJumper: true,
  showTotal: (total: number, range: [number, number]) => {
    const dateHint = previewDateInfo.value?.value
      ? `最新日期 ${previewDateInfo.value.value}`
      : '最新日期';
    return `${dateHint} · ${range[0]}-${range[1]} / ${total} 行`;
  },
  onChange: handlePreviewPageChange,
  onShowSizeChange: handlePreviewPageChange,
}));
const previewTableScroll = computed(() => ({
  x: Math.max(1200, fullPreviewColumns.value.reduce((sum: number, column: any) => sum + (Number(column.width) || 132), 0)),
  y: 'calc(100vh - 300px)',
}));
function handlePreviewPageChange(page: number, pageSize?: number) {
  previewPageNo.value = page || 1;
  previewPageSize.value = pageSize || previewPageSize.value;
  refreshPreview({ keepPage: true });
}
const fullPreviewColumns = computed(() => previewColumns.value
  .filter((c: any) => getPreviewColumnKey(c) !== '__idx')
  .map((c: any) => withFormattedCell(c)));
const filteredPreviewColumns = computed(() => {
  const cols = fullPreviewColumns.value;
  if (!shouldFilterPreviewColumns()) return cols;
  const filtered = cols.filter((c: any) => previewVisibleCols.value.includes(getPreviewColumnKey(c)));
  // Safety: if no columns match the saved list (stale), return all
  return filtered.length > 0 ? filtered : cols;
});
const fieldSettingSearch = ref('');
const selectedTable = ref('');
const tableList = ref<string[]>([]);
const tableListLoading = ref(false);

interface FieldOption { code: string; name: string; type: string; sourceTableName?: string | null; origin?: string; sourceRelationIndex?: number; displayFormat?: string | null; numberFormat?: string | null; }
const availableFields = ref<FieldOption[]>([]);
const allDatasetFields = ref<FieldOption[]>([]);
const mergeDatasetList = ref<Array<{ id: string; datasetName: string; datasetCode?: string }>>([]);
const mergeDatasetLoading = ref(false);
const mergeDatasetMeta = ref<Record<string, { tables: string[]; fields: FieldOption[] }>>({});

const fieldAliases = ref<Record<string, string>>({});
interface FlowSourceNode { nodeId: string; datasetId: string; tableName: string; label: string; }
const flowSources = ref<FlowSourceNode[]>([]);
const sourceModalVisible = ref(false);
let sourceNodeCounter = 1;

function makeSourceNode(partial: Partial<FlowSourceNode> = {}): FlowSourceNode {
  const nodeId = partial.nodeId || 'source_' + (++sourceNodeCounter);
  return {
    nodeId,
    datasetId: String(partial.datasetId || datasetId.value || ''),
    tableName: partial.tableName || '',
    label: partial.label || partial.tableName || 'Source ' + sourceNodeCounter,
  };
}

function ensurePrimarySourceNode() {
  if (flowSources.value.length === 0) {
    flowSources.value.push(makeSourceNode({ nodeId: 'source_primary', datasetId: datasetId.value, tableName: selectedTable.value, label: selectedTable.value || 'Primary source' }));
  }
  const primary = flowSources.value[0];
  primary.nodeId = primary.nodeId || 'source_primary';
  primary.datasetId = String(datasetId.value || primary.datasetId || '');
  primary.tableName = selectedTable.value || primary.tableName || '';
  primary.label = primary.tableName || 'Primary source';
  return primary;
}

const extraFlowSources = computed(() => flowSources.value.slice(1));

function sourceLabel(source: FlowSourceNode): string {
  return source.label || source.tableName || source.nodeId;
}

function sourceNodeIdForDatasetTable(dsId: string, tableName: string): string {
  return makeFlowSourceNodeId(dsId, tableName);
}

function defaultDatasetSourceNodes(): FlowSourceNode[] {
  if (!datasetId.value) return [];
  return tableList.value
    .filter(Boolean)
    .map((table) => ({
      nodeId: table === selectedTable.value ? 'source_primary' : sourceNodeIdForDatasetTable(String(datasetId.value), table),
      datasetId: String(datasetId.value),
      tableName: table,
      label: table,
    }));
}

function allFlowSourceNodes(): FlowSourceNode[] {
  const datasetTablesById: Record<string, string[]> = {};
  if (datasetId.value) datasetTablesById[String(datasetId.value)] = tableList.value;
  for (const [dsId, meta] of Object.entries(mergeDatasetMeta.value)) {
    datasetTablesById[String(dsId)] = meta.tables || [];
  }
  return buildAvailableFlowSourceNodes({
    explicitSources: flowSources.value,
    datasetTablesById,
    primaryDatasetId: datasetId.value,
    primaryTableName: selectedTable.value,
  }) as FlowSourceNode[];
}

function sourceFields(source?: FlowSourceNode): FieldOption[] {
  if (!source?.datasetId || !source.tableName) return [];
  return fieldsForDatasetTable(source.datasetId, source.tableName);
}

function sourceFieldsByNodeId(nodeId?: string): FieldOption[] {
  const source = allFlowSourceNodes().find((item) => item.nodeId === nodeId);
  return sourceFields(source);
}

function nodeOutputId(step: ProcessingStep): string {
  return step.outputNodeId || step.stepId + '_out';
}

function stepOutputLabel(step: ProcessingStep): string {
  if (step.stepType === 'dataMerge') {
    const cfg = normalizeMergeConfig(step.config as any);
    if (cfg.resultName?.trim()) return cfg.resultName.trim();
  }
  return stepTypeLabel(step.stepType) + ' - ' + stepSummary(step);
}

function stepInputOptions(index: number) {
  const options: Array<{ value: string; label: string }> = [];
  for (const source of allFlowSourceNodes()) {
    if (source.tableName) options.push({ value: source.nodeId, label: sourceLabel(source) });
  }
  for (const step of steps.value.slice(0, Math.max(0, index))) {
    if (step.stepType === 'chart') continue;
    options.push({ value: nodeOutputId(step), label: stepOutputLabel(step) });
  }
  return options;
}

const mergeStepInputOptions = computed(() =>
  currentStep.value ? stepInputOptions(currentStepIndex.value) : [],
);

const mergeInputNodeId = computed({
  get: () => currentStep.value ? defaultInputNodeIdForStep(currentStep.value) : '',
  set: (value: string) => {
    if (!currentStep.value || currentStep.value.stepType !== 'dataMerge') return;
    currentStep.value.inputNodeId = value;
  },
});

function previousStepsForStep(step?: ProcessingStep): ProcessingStep[] {
  if (!step) return [];
  const index = steps.value.findIndex((item) => item.stepId === step.stepId);
  return index >= 0 ? steps.value.slice(0, index) : steps.value;
}

function defaultInputNodeIdForStep(step?: ProcessingStep): string {
  const options = step ? stepInputOptions(steps.value.findIndex((item) => item.stepId === step.stepId)) : [];
  return step?.inputNodeId || options[options.length - 1]?.value || flowSources.value[0]?.nodeId || 'source_primary';
}

function getInputNodeLabel(inputNodeId?: string): string {
  const nodeId = inputNodeId || flowSources.value[0]?.nodeId || 'source_primary';
  const source = allFlowSourceNodes().find((item) => item.nodeId === nodeId);
  if (source) return sourceLabel(source);
  const step = steps.value.find((item) => item.stepId === nodeId || nodeOutputId(item) === nodeId);
  if (step) return stepOutputLabel(step);
  return selectedTable.value || '未选择数据表';
}

function onStepInputChange(step: ProcessingStep) {
  const inputNodeId = step.inputNodeId || defaultInputNodeIdForStep(step);
  const inputFields = step.stepType === 'dataMerge'
    ? fieldsForMergeNodeInputNode(inputNodeId, previousStepsForStep(step))
    : fieldsForInputNode(inputNodeId, previousStepsForStep(step));
  const validInputFields = new Set(inputFields.map((field) => field.code));
  if (step.stepType === 'dataMerge') {
    const cfg = normalizeMergeConfig(step.config as any);
    cfg.relations = cfg.relations.map((relation: any) => ({
      ...relation,
      leftInputNodeId: step.inputNodeId,
      conditions: (relation.conditions || [createMergeCondition()]).map((condition: MergeCondition) => ({
        ...condition,
        leftField: !condition.leftField || validInputFields.has(condition.leftField) ? condition.leftField : '',
      })),
      selectedFields: (relation.selectedFields || []).map((field: MergeSelectedField) => ({
        ...field,
        leftField: !field.leftField || validInputFields.has(field.leftField) ? field.leftField : '',
      })),
    }));
    step.config = cfg as any;
  }
  if (step.stepType === 'groupBy') {
    const cfg = normalizeGroupByConfig(step.config as any);
    cfg.groupFields = cfg.groupFields.filter((field) => validInputFields.has(groupFieldCode(field)));
    cfg.aggregations = cfg.aggregations.filter((item) => item.field && validInputFields.has(item.field));
    step.config = cfg as any;
  }
  if (step.stepType === 'timeCompare') {
    const cfg = normalizeTimeCompareConfig(step.config as any);
    cfg.dateField = validInputFields.has(cfg.dateField) ? cfg.dateField : '';
    cfg.partitionFields = cfg.partitionFields.filter((field) => validInputFields.has(field));
    cfg.measureFields = cfg.measureFields.filter((item) => item.field && validInputFields.has(item.field));
    step.config = cfg as any;
  }
  if (step.stepType === 'chart') {
    const cfg = normalizeChartConfig(step.config as any);
    sanitizeChartConfigForFieldSet(cfg, validInputFields);
    step.config = cfg as any;
    if (currentStep.value?.stepId === step.stepId) {
      chartFilters.value = cfg.filters.map((filter) => ({ ...filter }));
    }
  }
  refreshPreview();
}

function onMergeInputNodeChange(value?: string) {
  if (!currentStep.value || currentStep.value.stepType !== 'dataMerge') return;
  currentStep.value.inputNodeId = value || undefined;
  onStepInputChange(currentStep.value);
}

async function addFlowSourceNode() {
  ensurePrimarySourceNode();
  await loadMergeDatasets();
  const otherDataset = mergeDatasetList.value.find((item) => String(item.id) !== String(datasetId.value));
  const source = makeSourceNode({ datasetId: otherDataset ? String(otherDataset.id) : '', tableName: '', label: '外部数据源' });
  flowSources.value.push(source);
  if (source.datasetId) await loadMergeDatasetMeta(source.datasetId);
}

async function openSourceModal() {
  ensurePrimarySourceNode();
  await loadMergeDatasets();
  sourceModalVisible.value = true;
}

function removeFlowSourceNode(index: number) {
  if (index <= 0) return;
  const removed = flowSources.value[index];
  flowSources.value.splice(index, 1);
  for (const step of steps.value) {
    if (step.inputNodeId === removed.nodeId) step.inputNodeId = undefined;
  }
}

async function onFlowSourceDatasetChange(source: FlowSourceNode, value?: string | number) {
  source.datasetId = value !== undefined && value !== null ? String(value) : '';
  source.tableName = '';
  source.label = sourceLabel(source);
  if (source.datasetId) await loadMergeDatasetMeta(source.datasetId);
}

async function onFlowSourceTableChange(source: FlowSourceNode, value?: string) {
  source.tableName = value || source.tableName || '';
  source.label = source.tableName || source.label;
  if (source.nodeId === 'source_primary') {
    selectedTable.value = source.tableName;
    await onTableChange();
  } else if (source.datasetId) {
    await loadMergeDatasetMeta(source.datasetId);
  }
}

function getDisplayName(code: string): string {
  const field = availableFields.value.find((f) => f.code === code);
  return fieldAliases.value[code] || field?.name || code;
}

function measureDisplayName(field: string): string {
  return getDisplayName(field) || field;
}

function ratioFormulaPreview(measure: ChartMeasure): string {
  return buildRatioFormulaPreview(measure, measureDisplayName);
}

function ratioMeasureWarning(measure: ChartMeasure): string {
  return getRatioMeasureWarning(measure, measureDisplayName);
}

function measureConfigSummary(measure: ChartMeasure): string {
  return getMeasureConfigSummary(measure, measureDisplayName);
}

function normalizeFieldType(type?: string): string {
  const t = (type || '').toUpperCase();
  if (['INTEGER', 'INT', 'BIGINT', 'SMALLINT', 'DECIMAL', 'NUMERIC', 'FLOAT', 'DOUBLE', 'REAL', 'NUMBER'].includes(t)) return 'number';
  if (['DATE', 'DATETIME', 'TIMESTAMP', 'TIME'].includes(t)) return 'date';
  if (['BOOLEAN', 'BOOL'].includes(t)) return 'boolean';
  return 'string';
}

function mapDatasetFields(fields: any[]): FieldOption[] {
  return fields
    .filter((f: any) => f.physicalFieldName)
    .map((f: any) => ({
      code: f.physicalFieldName,
      name: f.businessFieldName || f.physicalFieldName,
      type: normalizeFieldType(f.fieldType),
      sourceTableName: f.sourceTableName || null,
      displayFormat: f.displayFormat ?? defaultFieldFormat(f.fieldType),
      numberFormat: f.numberFormat ?? defaultNumberFormat(f.fieldType),
    }));
}

function extractTableNames(fields: FieldOption[]): string[] {
  return [...new Set(fields.map((field) => field.sourceTableName).filter(Boolean))] as string[];
}

function getFieldKind(code: string): string {
  const field = findFieldOptionByCode(code);
  return field?.type || 'string';
}

async function loadFields(dsId: string, tableName?: string) {
  try {
    const fields = await getDatasetFields(dsId);
    const mapped = mapDatasetFields(fields);
    allDatasetFields.value = mapped;
    mergeDatasetMeta.value = {
      ...mergeDatasetMeta.value,
      [dsId]: { tables: extractTableNames(mapped), fields: mapped },
    };
    let filtered = mapped;
    if (tableName) {
      filtered = filtered.filter((f: any) => !f.sourceTableName || f.sourceTableName === tableName);
    }
    availableFields.value = filtered;
    syncComputedFields();
  } catch { /* fields unavailable */ }
}

type ChartMeasure = {
  id?: string;
  field: string;
  displayName?: string;
  aggregation: string;
  metricKind?: 'value' | 'ratio';
  numeratorField?: string;
  denominatorField?: string;
  numeratorAggregation?: string;
  denominatorAggregation?: string;
  ratioMultiplier?: number;
  color?: string;
  colorOpacity?: number;
  unit?: string;
  unitSuffix?: string;
  decimalPlaces?: number;
  conditionalRules?: MetricConditionalRule[];
};
type MeasureConfigScope = 'measure' | 'bar' | 'line' | 'value' | 'currentValue' | 'targetValue' | 'metricCard';
const measureConfigModalVisible = ref(false);
const activeMeasureConfig = ref<{ scope: MeasureConfigScope; index: number; measure: ChartMeasure } | null>(null);
type ChartFilter = { field: string; operator: string; value: any };
type FilterCondition = { field: string; operator: string; value: any };
type GroupFieldGranularity = 'none' | 'day' | 'month' | 'quarter' | 'year';
type GroupFieldConfig = string | { field: string; alias?: string; granularity?: GroupFieldGranularity; dateGranularity?: GroupFieldGranularity };
type NormalizedGroupField = { field: string; alias?: string; granularity: GroupFieldGranularity };
type GroupAggregation = { field: string; method: string; alias?: string };
type TimeCompareMeasure = { field: string; alias?: string };
type MergeCondition = { leftField: string; rightField: string; operator: string; leftTransform?: string; rightTransform?: string };
type MergeSelectedField = { field: string; alias?: string; type?: string; leftField?: string; rightField?: string };
type MergeRelation = {
  leftInputNodeId?: string;
  rightInputNodeId?: string;
  rightSourceType?: 'table' | 'node';
  rightTableName: string;
  rightDatasetId?: string;
  joinType: string;
  conditions: MergeCondition[];
  cardinality: string;
  selectedFields?: MergeSelectedField[];
  mergeMode?: 'leftRight' | 'upDown';
};
interface ChartRoles {
  dimension?: string;
  dimensionAlias?: string;
  measures: ChartMeasure[];
  barMeasures?: ChartMeasure[];
  lineMeasures?: ChartMeasure[];
  category?: string;
  categoryAlias?: string;
  value?: ChartMeasure;
  currentValue?: ChartMeasure;
  targetValue?: ChartMeasure;
  tableFields: string[];
}

interface StepConfig {
  filter: { conditions: FilterCondition[] };
  groupBy: { groupFields: GroupFieldConfig[]; aggregations: GroupAggregation[]; resultName?: string };
  fieldSetting: { visibleFields: string[]; fieldAliases?: Record<string, string>; fieldTypes?: Record<string, string>; fieldFormats?: Record<string, string>; autoSelectNewFields?: boolean; visibleFieldsInitialized?: boolean };
  computedField: { fieldName: string; expression: string };
  timeCompare: { dateField: string; granularity: Exclude<GroupFieldGranularity, 'none'>; measureFields: TimeCompareMeasure[]; partitionFields: string[]; compareTypes: string[]; resultName?: string };
  dataMerge: { relations: MergeRelation[]; resultName?: string };
  chart: { chartType: string; title: string; roles: ChartRoles; metricItems: ChartMeasure[]; metricCardLayout: MetricCardLayout; metricCardSchemaVersion?: 2; bubbleSizeField?: string; sortOrder: string; sortField?: string; lineSmooth: boolean; showLabel: boolean; showXAxisLabels?: boolean; showGridLines: boolean; labelPosition?: string; maxValue?: number | null; gaugeDisplayMode?: 'value' | 'percent' | 'both'; gaugePercentLabel?: string; filters?: ChartFilter[]; visual: ChartVisualSpec };
}

interface ProcessingStep {
  stepId: string;
  stepType: 'filter' | 'groupBy' | 'fieldSetting' | 'computedField' | 'timeCompare' | 'dataMerge' | 'chart';
  config: StepConfig[keyof StepConfig];
  inputNodeId?: string;
  outputNodeId?: string;
}

const steps = ref<ProcessingStep[]>([]);
const currentStepIndex = ref(0);
let stepIdCounter = 0;

function stepIdNumber(stepId?: string): number {
  const match = String(stepId || '').match(/^step_(\d+)$/);
  return match ? Number(match[1]) : 0;
}

function syncStepIdCounterFromSteps(targetSteps: ProcessingStep[] = steps.value) {
  const maxId = targetSteps.reduce((max, step) => Math.max(max, stepIdNumber(step.stepId)), 0);
  stepIdCounter = Math.max(stepIdCounter, maxId);
}

function nextUniqueStepId(usedIds = new Set(steps.value.map((step) => step.stepId))) {
  syncStepIdCounterFromSteps();
  let candidate = '';
  do {
    stepIdCounter += 1;
    candidate = 'step_' + stepIdCounter;
  } while (usedIds.has(candidate));
  usedIds.add(candidate);
  return candidate;
}

function ensureUniqueProcessingStepIds(targetSteps: ProcessingStep[]) {
  stepIdCounter = 0;
  syncStepIdCounterFromSteps(targetSteps);
  const used = new Set<string>();
  for (const step of targetSteps) {
    if (!step.stepId || used.has(step.stepId)) {
      step.stepId = nextUniqueStepId(used);
    } else {
      used.add(step.stepId);
    }
  }
  syncStepIdCounterFromSteps(targetSteps);
}

const computedFieldValidateFlowConfig = ref<any>([]);

function refreshComputedFieldValidateFlowConfig() {
  if (!currentStep.value || currentStep.value.stepType !== 'computedField') return [];
  if (currentStepIndex.value <= 0) {
    computedFieldValidateFlowConfig.value = [];
    return [];
  }
  const context = buildRuntimeFlowContext({ upToIndex: currentStepIndex.value - 1 });
  computedFieldValidateFlowConfig.value = context.flowConfig;
  return context.flowConfig;
}

// Sync computed fields from steps into availableFields
function syncComputedFields() {
  // Remove previously synced computed fields
  availableFields.value = availableFields.value.filter((f: any) => f.origin !== 'computed');
  const activeComputedNames = new Set<string>();
  // Add current computed fields from pipeline steps
  for (const step of steps.value) {
    if (step.stepType === 'computedField') {
      const cfg = step.config as any;
      if (cfg.fieldName) {
        activeComputedNames.add(cfg.fieldName);
        availableFields.value.push({
          code: cfg.fieldName,
          name: cfg.fieldName,
          type: 'number',
          origin: 'computed',
          numberFormat: defaultNumberFormat('number'),
        } as any);
        const fieldSettingStep = steps.value.find((s) => s.stepType === 'fieldSetting');
        if (fieldSettingStep) {
          const fieldCfg = fieldSettingStep.config as StepConfig['fieldSetting'];
          if (!fieldCfg.fieldTypes) fieldCfg.fieldTypes = {};
          if (!fieldCfg.fieldFormats) fieldCfg.fieldFormats = {};
          fieldCfg.fieldTypes[cfg.fieldName] = 'number';
          fieldCfg.fieldFormats[cfg.fieldName] = fieldCfg.fieldFormats[cfg.fieldName] || '0,0.00';
          if (fieldCfg.autoSelectNewFields !== false) {
            if (!fieldCfg.visibleFields) fieldCfg.visibleFields = [];
            if (!fieldCfg.visibleFields.includes(cfg.fieldName)) fieldCfg.visibleFields.push(cfg.fieldName);
            fieldCfg.visibleFieldsInitialized = true;
          }
        }
      }
    }
  }
  pruneFieldSettingFields(activeComputedNames);
}

const currentStep = computed(() => {
  if (currentStepIndex.value < 0 || currentStepIndex.value >= steps.value.length) return null;
  return steps.value[currentStepIndex.value];
});

type AnalysisRuntimeContainerContext = {
  width: number;
  height: number;
  role: 'panel' | 'table' | 'metric';
  density: 'compact' | 'normal' | 'roomy';
};
function shouldFilterPreviewColumns(): boolean {
  const fieldSettingStep = steps.value.find((step) => step.stepType === 'fieldSetting');
  const cfg = fieldSettingStep?.config as StepConfig['fieldSetting'] | undefined;
  return !!cfg?.visibleFieldsInitialized && previewVisibleCols.value.length > 0;
}

function normalizeFilterConfig(raw: any = {}): StepConfig['filter'] {
  const conditions = Array.isArray(raw.conditions)
    ? raw.conditions
    : raw.field
      ? [{ field: raw.field, operator: raw.operator || 'eq', value: raw.value }]
      : [];
  return {
    conditions: conditions.map((condition: any) => ({
      field: condition?.field || '',
      operator: condition?.operator || 'eq',
      value: condition?.value ?? '',
    })),
  };
}

function normalizeGroupFieldConfig(raw: any): NormalizedGroupField {
  if (typeof raw === 'string') {
    return { field: raw, alias: raw, granularity: 'none' };
  }
  const field = String(raw?.field || raw?.code || raw?.name || '').trim();
  const alias = String(raw?.alias || raw?.outputName || raw?.name || field).trim();
  const granularity = String(raw?.granularity || raw?.dateGranularity || 'none').toLowerCase() as GroupFieldGranularity;
  return {
    field,
    alias: alias || field,
    granularity: ['day', 'month', 'quarter', 'year'].includes(granularity) ? granularity : 'none',
  };
}

function groupFieldCode(raw: GroupFieldConfig | NormalizedGroupField | string): string {
  return normalizeGroupFieldConfig(raw).field;
}

function groupFieldAlias(raw: GroupFieldConfig | NormalizedGroupField | string): string {
  const cfg = normalizeGroupFieldConfig(raw);
  return cfg.alias || cfg.field;
}

function groupFieldGranularity(raw: GroupFieldConfig | NormalizedGroupField | string): GroupFieldGranularity {
  return normalizeGroupFieldConfig(raw).granularity;
}

function groupFieldKey(raw: GroupFieldConfig | NormalizedGroupField | string): string {
  const cfg = normalizeGroupFieldConfig(raw);
  return cfg.field + ':' + cfg.granularity + ':' + (cfg.alias || '');
}

function normalizeGroupByConfig(raw: any = {}): StepConfig['groupBy'] {
  return {
    resultName: raw.resultName || raw.outputLabel || raw.outputName || '',
    groupFields: Array.isArray(raw.groupFields)
      ? raw.groupFields.map((item: any) => normalizeGroupFieldConfig(item)).filter((item: NormalizedGroupField) => item.field)
      : [],
    aggregations: Array.isArray(raw.aggregations)
      ? raw.aggregations.map((item: any) => ({
        field: item?.field || '',
        method: item?.method || item?.aggregation || 'SUM',
        alias: item?.alias || '',
      }))
      : [],
  };
}

function normalizeTimeCompareConfig(raw: any = {}): StepConfig['timeCompare'] {
  const granularity = String(raw.granularity || raw.period || 'month') as Exclude<GroupFieldGranularity, 'none'>;
  const compareTypes = Array.isArray(raw.compareTypes) && raw.compareTypes.length > 0
    ? raw.compareTypes.map((item: any) => String(item)).filter(Boolean)
    : ['mom', 'yoy'];
  return {
    dateField: String(raw.dateField || raw.timeField || ''),
    granularity: ['day', 'month', 'quarter', 'year'].includes(granularity) ? granularity : 'month',
    measureFields: (Array.isArray(raw.measureFields) ? raw.measureFields : Array.isArray(raw.measures) ? raw.measures : [])
      .map((item: any) => {
        const field = typeof item === 'string' ? item : item?.field;
        if (!field) return null;
        return {
          field: String(field),
          alias: typeof item === 'string' ? String(item) : String(item.alias || item.name || field),
        };
      })
      .filter(Boolean) as TimeCompareMeasure[],
    partitionFields: Array.isArray(raw.partitionFields)
      ? raw.partitionFields.map((field: any) => String(field || '')).filter(Boolean)
      : [],
    compareTypes,
    resultName: raw.resultName || raw.outputLabel || raw.outputName || '',
  };
}

function normalizeMergeConfig(raw: any = {}): StepConfig['dataMerge'] {
  return {
    resultName: raw.resultName || raw.outputLabel || raw.outputName || '',
    relations: Array.isArray(raw.relations)
      ? raw.relations.map((rel: any) => ({
        leftInputNodeId: rel?.leftInputNodeId || raw.leftInputNodeId || '',
        rightInputNodeId: rel?.rightInputNodeId || '',
        rightSourceType: rel?.rightSourceType || (rel?.rightInputNodeId ? 'node' : 'table'),
        rightTableName: rel?.rightTableName || '',
        rightDatasetId: rel?.rightDatasetId || '',
        joinType: rel?.joinType || 'LEFT',
        cardinality: rel?.cardinality || 'many_to_one',
        mergeMode: rel?.mergeMode || 'leftRight',
        conditions: Array.isArray(rel?.conditions)
          ? rel.conditions.map((condition: any) => ({
            leftField: condition?.leftField || '',
            rightField: condition?.rightField || '',
            operator: condition?.operator || '=',
            leftTransform: condition?.leftTransform || 'none',
            rightTransform: condition?.rightTransform || 'none',
          }))
          : [createMergeCondition()],
        selectedFields: Array.isArray(rel?.selectedFields)
          ? rel.selectedFields.map((field: any) => typeof field === 'string'
            ? { field, alias: field }
            : {
              field: field?.field || '',
              alias: field?.alias || '',
              type: field?.type,
              leftField: field?.leftField || '',
              rightField: field?.rightField || '',
            })
          : [],
      }))
      : [],
  };
}

function createDefaultChartRoles(): ChartRoles {
  return { measures: [], barMeasures: [], lineMeasures: [], tableFields: [] };
}

function createMeasure(field = ''): ChartMeasure {
  const measure: ChartMeasure = { field, displayName: '', aggregation: 'SUM', unit: '', color: undefined, colorOpacity: 100, decimalPlaces: 2 };
  return applyMeasureDefaults(measure);
}

function isRatioLikeField(field = ''): boolean {
  return /率|比|占比|完成|ROI|roi|Rate|Ratio/i.test(field);
}

function findComputedExpressionForField(field: string): string {
  const step = steps.value.find((item) =>
    item.stepType === 'computedField' &&
    String((item.config as StepConfig['computedField']).fieldName || '').trim() === field,
  );
  return step ? String((step.config as StepConfig['computedField']).expression || '') : '';
}

function inferRatioFields(field: string): { numeratorField?: string; denominatorField?: string } {
  const expression = findComputedExpressionForField(field);
  if (!expression || !expression.includes('/')) return {};
  const fields = extractExpressionFields(expression);
  if (fields.length < 2) return {};
  return { numeratorField: fields[0], denominatorField: fields[1] };
}

function applyMeasureDefaults(raw: ChartMeasure): ChartMeasure {
  const measure: ChartMeasure = {
    ...raw,
    aggregation: raw.aggregation || 'SUM',
    metricKind: raw.metricKind || 'value',
    colorOpacity: Number.isFinite(Number(raw.colorOpacity)) ? Number(raw.colorOpacity) : 100,
    decimalPlaces: raw.decimalPlaces ?? 2,
  };
  const shouldUseRatio = measure.metricKind === 'ratio'
    || String(measure.aggregation || '').toUpperCase() === 'RATIO'
    || (!!measure.field && isRatioLikeField(measure.field) && !!findComputedExpressionForField(measure.field));
  if (shouldUseRatio) {
    const inferred = inferRatioFields(measure.field);
    measure.metricKind = 'ratio';
    measure.aggregation = 'RATIO';
    measure.numeratorField = measure.numeratorField || inferred.numeratorField || '';
    measure.denominatorField = measure.denominatorField || inferred.denominatorField || '';
    measure.numeratorAggregation = measure.numeratorAggregation || 'SUM';
    measure.denominatorAggregation = measure.denominatorAggregation || 'SUM';
    measure.ratioMultiplier = Number.isFinite(Number(measure.ratioMultiplier)) ? Number(measure.ratioMultiplier) : 100;
    measure.unit = measure.unit || '%';
  }
  return measure;
}

function normalizeChartFilters(filters: any[] = []): ChartFilter[] {
  return filters
    .filter((f) => f && f.field && f.operator && f.value !== undefined && f.value !== null && f.value !== '')
    .map((f) => ({ field: f.field, operator: f.operator || 'eq', value: f.value }));
}

function normalizeChartConfig(raw: any = {}) {
  const roles: ChartRoles = {
    ...createDefaultChartRoles(),
    ...(raw.roles || {}),
    measures: Array.isArray(raw.roles?.measures) ? raw.roles.measures : [],
    barMeasures: Array.isArray(raw.roles?.barMeasures) ? raw.roles.barMeasures : [],
    lineMeasures: Array.isArray(raw.roles?.lineMeasures) ? raw.roles.lineMeasures : [],
    tableFields: Array.isArray(raw.roles?.tableFields) ? raw.roles.tableFields : [],
  };
  const oldYFields = Array.isArray(raw.yFields) ? raw.yFields : [];
  const firstOldMeasure = oldYFields.length > 0
    ? (typeof oldYFields[0] === 'string' ? createMeasure(oldYFields[0]) : oldYFields[0])
    : createMeasure('');
  const firstRoleMeasure = roles.measures?.[0] || firstOldMeasure;
  const secondRoleMeasure = roles.measures?.[1];

  if (!roles.dimension && raw.xField) roles.dimension = raw.xField;
  if (roles.measures.length === 0 && oldYFields.length > 0) {
    roles.measures = oldYFields.map((y: any) => typeof y === 'string' ? createMeasure(y) : applyMeasureDefaults({ ...createMeasure(y.field), ...y }));
  }
  if (raw.chartType === 'combo' && (roles.barMeasures || []).length === 0 && (roles.lineMeasures || []).length === 0) {
    const split = splitComboMeasures((roles.measures || []).filter((m) => m.field));
    roles.barMeasures = split.barMeasures.map((m) => applyMeasureDefaults({ ...createMeasure(m.field), ...m }));
    roles.lineMeasures = split.lineMeasures.map((m) => applyMeasureDefaults({ ...createMeasure(m.field), ...m }));
  }
  if (!roles.category && raw.chartType === 'pie') roles.category = raw.xField || roles.dimension;
  if (!roles.value?.field && raw.chartType === 'pie' && firstRoleMeasure.field) roles.value = applyMeasureDefaults({ ...createMeasure(firstRoleMeasure.field), ...firstRoleMeasure });
  if (!roles.currentValue?.field && ['metricCard', 'gauge', 'gaugeFull'].includes(raw.chartType) && firstRoleMeasure.field) {
    roles.currentValue = applyMeasureDefaults({ ...createMeasure(firstRoleMeasure.field), ...firstRoleMeasure });
  }
  if (!roles.targetValue?.field && ['metricCard', 'gauge', 'gaugeFull'].includes(raw.chartType) && secondRoleMeasure?.field) {
    roles.targetValue = applyMeasureDefaults({ ...createMeasure(secondRoleMeasure.field), ...secondRoleMeasure });
  }
  if (roles.tableFields.length === 0 && raw.chartType === 'table') {
    roles.tableFields = [
      raw.xField || roles.dimension || roles.category,
      ...oldYFields.map((y: any) => typeof y === 'string' ? y : y.field),
      ...(roles.measures || []).map((y: any) => y.field),
      roles.value?.field,
      roles.currentValue?.field,
      roles.targetValue?.field,
    ].filter(Boolean);
  }

  const chartType = raw.chartType || 'bar';
  const normalizedMetricItems = normalizeAnalysisMetricItems({
    metricItems: raw.metricItems,
    yFields: raw.yFields,
    roles,
    metricCardLayout: raw.metricCardLayout,
  }).map((item) => applyMeasureDefaults({ ...createMeasure(item.field), ...item } as ChartMeasure));
  const normalizedMetricCard = normalizeMetricCardConfig({
    metricItems: normalizedMetricItems,
    metricCardLayout: raw.metricCardLayout,
    metricCardSchemaVersion: raw.metricCardSchemaVersion,
  });
  const normalizedRoles: ChartRoles = createDefaultChartRoles();
  if (axisChartTypes.includes(chartType)) {
    normalizedRoles.dimension = roles.dimension || '';
    normalizedRoles.dimensionAlias = roles.dimensionAlias || raw.dimensionAlias || '';
    if (chartType === 'combo') {
      normalizedRoles.barMeasures = (roles.barMeasures || []).filter((m) => m.field).map((m) => applyMeasureDefaults({ ...createMeasure(m.field), ...m }));
      normalizedRoles.lineMeasures = (roles.lineMeasures || []).filter((m) => m.field).map((m) => applyMeasureDefaults({ ...createMeasure(m.field), ...m }));
      normalizedRoles.measures = [...normalizedRoles.barMeasures, ...normalizedRoles.lineMeasures];
    } else {
      normalizedRoles.measures = (roles.measures || []).filter((m) => m.field).map((m) => applyMeasureDefaults({ ...createMeasure(m.field), ...m }));
      normalizedRoles.barMeasures = chartType === 'bar' || chartType === 'horizontalBar' || chartType === 'funnel' ? [...normalizedRoles.measures] : [];
      normalizedRoles.lineMeasures = chartType === 'line' || chartType === 'area' || chartType === 'miniTrend' ? [...normalizedRoles.measures] : [];
    }
  } else if (chartType === 'pie') {
    normalizedRoles.category = roles.category || '';
    normalizedRoles.categoryAlias = roles.categoryAlias || raw.categoryAlias || '';
    normalizedRoles.value = roles.value?.field ? applyMeasureDefaults({ ...createMeasure(roles.value.field), ...roles.value }) : undefined;
  } else if (chartType === 'metricCard') {
    normalizedRoles.currentValue = normalizedMetricItems[0];
  } else if (['gauge', 'gaugeFull'].includes(chartType)) {
    normalizedRoles.currentValue = roles.currentValue?.field ? applyMeasureDefaults({ ...createMeasure(roles.currentValue.field), ...roles.currentValue }) : undefined;
    normalizedRoles.targetValue = roles.targetValue?.field ? applyMeasureDefaults({ ...createMeasure(roles.targetValue.field), ...roles.targetValue }) : undefined;
  } else if (chartType === 'table') {
    normalizedRoles.tableFields = [...new Set((roles.tableFields || []).filter(Boolean))];
  }

  const savedVisual = chartVisualSpecForNewWrite(raw.visual);
  const legacyBar = barVisualOverridesFromViewConfig(raw);
  const mergedBarVisual = mergeChartVisual(
    legacyBar ? { bar: legacyBar } : undefined,
    savedVisual,
  ).bar;
  const sortableChartTypes = ['bar', 'line', 'area', 'horizontalBar', 'combo', 'funnel', 'scatter', 'bubble', 'miniTrend', 'table'];
  const normalizedSortOrder = sortableChartTypes.includes(chartType) && (raw.sortOrder === 'asc' || raw.sortOrder === 'desc')
    ? raw.sortOrder
    : 'none';
  const normalizedSortField = normalizedSortOrder === 'none'
    ? ''
    : (raw.sortField || (chartType === 'table' ? normalizedRoles.tableFields[0] : '') || '');
  return {
    chartType,
    title: raw.title || '',
    roles: normalizedRoles,
    metricItems: chartType === 'metricCard' ? normalizedMetricItems : [],
    metricCardLayout: normalizedMetricCard.metricCardLayout,
    bubbleSizeField: String(raw.bubbleSizeField || '').trim() || undefined,
    ...(normalizedMetricCard.schemaVersion === 2 ? { metricCardSchemaVersion: 2 as const } : {}),
    sortOrder: normalizedSortOrder,
    sortField: raw.sortOrder === 'none' ? '' : normalizedSortField,
    lineSmooth: raw.lineSmooth !== false,
    showLabel: raw.showLabel !== false,
    showXAxisLabels: raw.showXAxisLabels !== false,
    showGridLines: raw.showGridLines !== false,
    labelPosition: raw.labelPosition || 'auto',
    maxValue: raw.maxValue ?? null,
    gaugeDisplayMode: raw.gaugeDisplayMode || 'value',
    gaugePercentLabel: raw.gaugePercentLabel || '完成率',
    visual: {
      ...savedVisual,
      bar: mergeBarVisualGeometry(
        mergedBarVisual,
        barGeometryModelFromVisual(mergedBarVisual),
      ),
    },
    filters: normalizeChartFilters(raw.filters || []),
  };
}

function isNormalizedChartConfig(raw: any): raw is StepConfig['chart'] {
  const chartType = raw?.chartType || 'bar';
  const comboRolesReady = chartType !== 'combo'
    || (Array.isArray(raw?.roles?.barMeasures) && Array.isArray(raw?.roles?.lineMeasures));
  return !!raw
    && typeof raw === 'object'
    && !!raw.roles
    && typeof raw.roles === 'object'
    && Array.isArray(raw.roles.measures)
    && Array.isArray(raw.roles.tableFields)
    && Array.isArray(raw.metricItems)
    && comboRolesReady
    && raw.visual
    && typeof raw.visual === 'object'
    && raw.visual.bar
    && typeof raw.visual.bar === 'object'
    && (raw.visual.bar.widthMode === 'auto' || raw.visual.bar.widthMode === 'fixed')
    && typeof raw.visual.bar.categoryGapPercent === 'number'
    && Number.isFinite(raw.visual.bar.categoryGapPercent)
    && raw.visual.bar.categoryGapPercent >= 0
    && raw.visual.bar.categoryGapPercent <= 80
    && typeof raw.visual.bar.seriesGapPercent === 'number'
    && Number.isFinite(raw.visual.bar.seriesGapPercent)
    && raw.visual.bar.seriesGapPercent >= 0
    && raw.visual.bar.seriesGapPercent <= 100
    && (raw.visual.bar.fixedWidth === undefined
      || (typeof raw.visual.bar.fixedWidth === 'number'
        && Number.isFinite(raw.visual.bar.fixedWidth)
        && raw.visual.bar.fixedWidth >= 8
        && raw.visual.bar.fixedWidth <= 96))
    && (raw.visual.bar.widthMode !== 'fixed'
      || typeof raw.visual.bar.fixedWidth === 'number')
    && !Object.prototype.hasOwnProperty.call(raw, 'xField')
    && !Object.prototype.hasOwnProperty.call(raw, 'yFields');
}

function ensureCurrentChartConfig(): StepConfig['chart'] {
  const step = currentStep.value;
  if (!step || step.stepType !== 'chart') {
    return { chartType: 'bar', title: '', roles: createDefaultChartRoles(), metricItems: [], metricCardLayout: 'hero-support', sortOrder: 'none', sortField: '', lineSmooth: true, showLabel: true, showXAxisLabels: true, showGridLines: true, labelPosition: 'auto', maxValue: null, visual: { bar: normalizeBarGeometryModel(undefined) } };
  }
  if (isNormalizedChartConfig(step.config)) {
    return step.config;
  }
  const normalized = normalizeChartConfig(step.config as any) as StepConfig['chart'];
  step.config = normalized as any;
  return normalized;
}

const stepConfig = computed(() => {
  const defaultConfig: StepConfig = {
    filter: { conditions: [] },
    groupBy: { groupFields: [], aggregations: [], resultName: '' },
    fieldSetting: { visibleFields: [], fieldAliases: {}, fieldTypes: {}, fieldFormats: {}, autoSelectNewFields: true, visibleFieldsInitialized: false },
    computedField: { fieldName: '', expression: '' },
    timeCompare: { dateField: '', granularity: 'month', measureFields: [], partitionFields: [], compareTypes: ['mom', 'yoy'], resultName: '' },
    dataMerge: { relations: [], resultName: '' },
    chart: { chartType: 'bar', title: '', roles: createDefaultChartRoles(), metricItems: [], metricCardLayout: 'hero-support', sortOrder: 'none', sortField: '', lineSmooth: true, showLabel: true, showXAxisLabels: true, showGridLines: true, labelPosition: 'auto', maxValue: null, visual: { bar: normalizeBarGeometryModel(undefined) } },
  };
  if (!currentStep.value) return defaultConfig;
  const s = currentStep.value;
  const config = s.config as any;
  return {
    filter: s.stepType === 'filter' ? config : defaultConfig.filter,
    groupBy: s.stepType === 'groupBy' ? config : defaultConfig.groupBy,
    fieldSetting: s.stepType === 'fieldSetting' ? config : defaultConfig.fieldSetting,
    computedField: s.stepType === 'computedField' ? config : defaultConfig.computedField,
    timeCompare: s.stepType === 'timeCompare' ? config : defaultConfig.timeCompare,
    dataMerge: s.stepType === 'dataMerge' ? config : defaultConfig.dataMerge,
    chart: s.stepType === 'chart' ? config : defaultConfig.chart,
  } as StepConfig;
});

function stepTypeLabel(type: string): string {
  const map: Record<string, string> = { filter: '筛选', groupBy: '分类汇总', fieldSetting: '字段设置', computedField: '计算字段', timeCompare: '同环比', dataMerge: '数据合并', chart: '图表' };
  return map[type] || type;
}

function chartStepDataChartType(step: ProcessingStep): string {
  if (step.stepType !== 'chart') return '';
  return normalizeChartConfig(step.config as any).chartType || 'bar';
}

function chartStepDataTitle(step: ProcessingStep): string {
  if (step.stepType !== 'chart') return '';
  return normalizeChartConfig(step.config as any).title || '';
}

function stepSummary(step: ProcessingStep): string {
  switch (step.stepType) {
    case 'filter': {
      const cfg = normalizeFilterConfig(step.config as any);
      const valid = cfg.conditions.filter((condition) => condition.field && conditionHasValue(condition));
      return valid.length ? valid.map((condition) => getDisplayName(condition.field)).join('、') : '未配置';
    }
    case 'groupBy': {
      const cfg = normalizeGroupByConfig(step.config as any);
      if (cfg.resultName?.trim()) return cfg.resultName.trim();
      const parts: string[] = [];
      if (cfg.groupFields.length) parts.push('分类: ' + cfg.groupFields.map(getGroupFieldDisplayName).join(','));
      if (cfg.aggregations.length) parts.push('聚合: ' + cfg.aggregations.length + '项');
      return parts.join(' | ') || '未配置';
    }
    case 'fieldSetting': {
      const cfg = step.config as StepConfig['fieldSetting'];
      return cfg.visibleFields.length ? '显示 ' + cfg.visibleFields.length + ' 个字段' : '全部字段';
    }
    case 'computedField': {
      const cfg = step.config as StepConfig['computedField'];
      return cfg.fieldName ? cfg.fieldName + ' = ' + cfg.expression : '未配置';
    }
    case 'timeCompare': {
      const cfg = normalizeTimeCompareConfig(step.config as any);
      if (cfg.resultName?.trim()) return cfg.resultName.trim();
      const measures = cfg.measureFields.map((item) => item.alias || item.field).filter(Boolean);
      return cfg.dateField && measures.length
        ? getDisplayName(cfg.dateField) + ' · ' + measures.join('、')
        : '未配置';
    }
    case 'chart': {
      const cfg = normalizeChartConfig(step.config as any);
      const title = cfg.title || '未命名图表';
      const dimension = getChartDimension(cfg);
      const measures = getChartMeasures(cfg).map((m) => m.field).filter(Boolean);
      if (cfg.chartType === 'table') {
        return cfg.roles.tableFields.length ? title + ' · ' + cfg.roles.tableFields.length + '列' : title;
      }
      if (dimension || measures.length) {
        return [title, dimension, measures.join(',')].filter(Boolean).join(' · ');
      }
      return title;
    }
    case 'dataMerge': {
      const cfg = normalizeMergeConfig(step.config as any);
      if (cfg.resultName?.trim()) return cfg.resultName.trim();
      const rel = cfg.relations[0];
      if (!rel?.rightTableName && !rel?.rightInputNodeId) return '未配置';
      const rightName = rel.rightInputNodeId ? getInputNodeLabel(rel.rightInputNodeId) : rel.rightTableName;
      return rel.mergeMode === 'upDown'
        ? '上下合并 ' + rightName
        : rel.joinType + ' ' + rightName;
    }
    default: return '未配置';
  }
}

function resolveUnit(unit?: string, unitSuffix?: string): { factor: number; name: string } {
  const name = unitSuffix || unit || '';
  const u = (unit || '').trim();
  if (!u || u === 'none') return { factor: 1, name };
  if (u === 'auto') return { factor: 1, name };
  if (u === 'custom') return { factor: 1, name: unitSuffix || '' };
  if (u === '万') return { factor: 10000, name: name || '万' };
  if (u === '亿') return { factor: 100000000, name: name || '亿' };
  if (u === '千') return { factor: 1000, name: name || '千' };
  if (u === '%') return { factor: 1, name: name || '%' };
  if (u.includes('万')) return { factor: 10000, name: u };
  if (u.includes('亿')) return { factor: 100000000, name: u };
  const num = parseFloat(u);
  return isNaN(num) ? { factor: 1, name: u } : { factor: num, name: u };
}
function formatChartValue(val: number, decimalPlaces?: number): number {
  const dp = decimalPlaces ?? 2;
  const m = Math.pow(10, dp);
  return Math.round(val * m) / m;
}

// ===== WYSIWYG 画布状态 =====
const canvasShowFilter = ref(false);
const hasChartConfig = computed(() => {
  const cfg = stepConfig.value.chart;
  if (!cfg) return false;
  const roles = cfg.roles || createDefaultChartRoles();
  if (cfg.chartType === 'combo') return !!(roles.dimension && [...(roles.barMeasures || []), ...(roles.lineMeasures || [])].some((m) => m.field));
  if (isAxisChart.value) return !!(roles.dimension && roles.measures?.some((m) => m.field));
  if (cfg.chartType === 'pie') return !!(roles.category && roles.value?.field);
  if (cfg.chartType === 'metricCard') return cfg.metricItems.some((item) => item.field);
  if (isGaugeChart.value) return !!roles.currentValue?.field;
  if (cfg.chartType === 'table') return roles.tableFields.length > 0;
  return false;
});

const selectedMetricCardLayout = computed<MetricCardLayoutIntent>(() =>
  normalizeMetricCardConfig({
    metricCardLayout: stepConfig.value.chart.metricCardLayout,
    metricCardSchemaVersion: stepConfig.value.chart.metricCardSchemaVersion,
  }).requestedLayout,
);

function onMetricCardLayoutChange(layout: MetricCardLayoutIntent) {
  stepConfig.value.chart.metricCardLayout = layout;
  stepConfig.value.chart.metricCardSchemaVersion = 2;
  refreshChartIfReady();
}

function canQueryChart(cfg = stepConfig.value.chart): boolean {
  const roles = cfg.roles || createDefaultChartRoles();
  if (cfg.chartType === 'combo') return !!(roles.dimension && [...(roles.barMeasures || []), ...(roles.lineMeasures || [])].some((m) => m.field));
  if (axisChartTypes.includes(cfg.chartType)) return !!(roles.dimension && roles.measures?.some((m) => m.field));
  if (cfg.chartType === 'pie') return !!(roles.category && roles.value?.field);
  if (cfg.chartType === 'metricCard') return cfg.metricItems.some((item) => item.field);
  if (['gauge', 'gaugeFull'].includes(cfg.chartType)) return !!roles.currentValue?.field;
  if (cfg.chartType === 'table') return roles.tableFields.length > 0;
  return false;
}

function refreshChartIfReady() {
  if (!currentStep.value || currentStep.value.stepType !== 'chart') return;
  ensureCurrentChartConfig();
  commitChartConfig();
  if (!canQueryChart()) {
    chartDataRows.value = [];
    chartDataLoading.value = false;
    return;
  }
  fetchChartData();
}

function commitChartConfig() {
  if (!currentStep.value || currentStep.value.stepType !== 'chart') return;
  ensureCurrentChartConfig();
  const cfg = stepConfig.value.chart;
  const persistedSortField = cfg.sortOrder === 'none'
    ? ''
    : (cfg.sortField || (cfg.chartType === 'table' ? cfg.roles.tableFields[0] : '') || '');
  currentStep.value.config = {
    chartType: cfg.chartType,
    title: cfg.title,
    roles: cfg.roles,
    metricItems: cfg.metricItems,
    metricCardLayout: cfg.metricCardLayout,
    sortOrder: cfg.sortOrder,
    sortField: cfg.sortOrder === 'none' ? '' : persistedSortField,
    lineSmooth: cfg.lineSmooth,
    showLabel: cfg.showLabel,
    showXAxisLabels: cfg.showXAxisLabels !== false,
    showGridLines: cfg.showGridLines,
    labelPosition: cfg.labelPosition || 'auto',
    maxValue: cfg.maxValue ?? null,
    gaugeDisplayMode: cfg.gaugeDisplayMode || 'value',
    gaugePercentLabel: cfg.gaugePercentLabel || '完成率',
    visual: cfg.visual,
    filters: normalizeChartFilters(chartFilters.value),
  } as any;
}

// 配色预设
const colorPresets = [
  { name: '默认', colors: ['#1677ff','#52c41a','#fa8c16','#722ed1'] },
  { name: '暖色', colors: ['#f5222d','#fa8c16','#fadb14','#eb2f96'] },
  { name: '冷色', colors: ['#1677ff','#13c2c2','#52c41a','#2f54eb'] },
  { name: '柔和', colors: ['#5b8ff9','#5ad8a6','#f6bd16','#e8684a'] },
  { name: '暗色', colors: ['#434343','#595959','#8c8c8c','#bfbfbf'] },
];
function applyColorPreset(preset: typeof colorPresets[0]) {
  const cfg = stepConfig.value.chart;
  if (!cfg.roles?.measures) return;
  const targets = cfg.chartType === 'combo'
    ? [...(cfg.roles.barMeasures || []), ...(cfg.roles.lineMeasures || [])]
    : cfg.roles.measures;
  targets.forEach((yf: any, i: number) => {
    yf.color = preset.colors[i % preset.colors.length];
  });
}
const configTab = ref('data');
const activeDropSlot = ref('');
const cartesianChartTypes = ['bar', 'horizontalBar', 'line', 'area', 'combo'];
const axisChartTypes = ['bar', 'line', 'area', 'horizontalBar', 'combo', 'funnel', 'scatter', 'bubble', 'miniTrend'];
const isAxisChart = computed(() => axisChartTypes.includes(stepConfig.value.chart.chartType));
const isCartesianChart = computed(() => cartesianChartTypes.includes(stepConfig.value.chart.chartType));
const isGaugeChart = computed(() => ['gauge', 'gaugeFull'].includes(stepConfig.value.chart.chartType));
const isSortableChart = computed(() => ['bar', 'line', 'area', 'horizontalBar', 'combo', 'funnel', 'scatter', 'bubble', 'miniTrend', 'table'].includes(stepConfig.value.chart.chartType));
const chartRoles = computed(() => stepConfig.value.chart.roles);
const barSeriesCount = computed(() => {
  const cfg = stepConfig.value.chart;
  if (cfg.chartType === 'combo') return cfg.roles.barMeasures?.length || 0;
  return cfg.chartType === 'bar' || cfg.chartType === 'horizontalBar'
    ? cfg.roles.measures?.length || 0
    : 0;
});
const barGeometryModel = computed({
  get() {
    const cfg = stepConfig.value.chart;
    return barGeometryModelFromVisual(cfg.visual?.bar, cfg as unknown as Record<string, unknown>);
  },
  set(model) {
    const cfg = stepConfig.value.chart;
    cfg.visual = {
      ...(cfg.visual || {}),
      bar: mergeBarVisualGeometry(cfg.visual?.bar, model),
    };
    refreshChartIfReady();
  },
});
const hasMixedAxisUnits = computed(() => {
  const cfg = stepConfig.value.chart;
  const unitKey = (measure: ChartMeasure) => String(measure.unitSuffix || measure.unit || '').trim();
  const hasMixed = (items: ChartMeasure[] = []) => new Set(items.filter((item) => item.field).map(unitKey).filter(Boolean)).size > 1;
  if (cfg.chartType === 'combo') return hasMixed(cfg.roles.barMeasures || []) || hasMixed(cfg.roles.lineMeasures || []);
  return hasMixed(cfg.roles.measures || []);
});

const effectiveVisibleFields = computed(() => {
  const cfg = stepConfig.value.fieldSetting;
  if (!cfg.visibleFieldsInitialized) return availableFields.value.map((f) => f.code);
  return cfg.visibleFields;
});
const fieldSettingPreviewColumns = computed(() => {
  const visible = new Set(effectiveVisibleFields.value);
  return previewColumns.value
    .filter((c: any) => c.key !== '__idx' && visible.has(c.key || c.dataIndex))
    .map((c: any) => {
      const key = c.key || c.dataIndex;
      const displayTitle = getDisplayName(key);
      return {
        ...c,
        dataIndex: key,
        key,
        width: Math.max(getPreviewColumnWidth(displayTitle), 210),
        ellipsis: true,
        title: () => h('div', { class: 'field-setting-column-head' }, [
          h('span', { class: 'field-setting-column-title', title: displayTitle }, displayTitle),
          h(
            'select',
            {
              class: 'field-type-native-select',
              value: getFieldKind(key),
              onChange: (event: Event) => setFieldType(key, (event.target as HTMLSelectElement).value),
              onClick: (event: Event) => event.stopPropagation(),
            },
            [
              h('option', { value: 'string' }, '文本'),
              h('option', { value: 'number' }, '数值'),
              h('option', { value: 'date' }, '日期'),
              h('option', { value: 'boolean' }, '布尔'),
            ],
          ),
          ['date', 'number'].includes(getFieldKind(key))
            ? h(
              'select',
              {
                class: 'field-format-native-select',
                value: getFieldFormat(key),
                onChange: (event: Event) => setFieldFormat(key, (event.target as HTMLSelectElement).value),
                onClick: (event: Event) => event.stopPropagation(),
              },
              getFieldKind(key) === 'date'
                ? [
                  h('option', { value: 'YYYY-MM-DD' }, '2026-01-31'),
                  h('option', { value: 'YYYY/MM/DD' }, '2026/01/31'),
                  h('option', { value: 'YYYY年MM月DD日' }, '2026年01月31日'),
                  h('option', { value: 'YYYY-MM-DD HH:mm' }, '2026-01-31 18:30'),
                ]
                : [
                  h('option', { value: '0,0.00' }, '1,234.56'),
                  h('option', { value: '0.00' }, '1234.56'),
                  h('option', { value: '0,0' }, '1,235'),
                  h('option', { value: '0.00%' }, '12.34%'),
                ],
            )
            : null,
        ]),
        customRender: ({ record }: { record: any }) => formatCell(record, key),
        customHeaderCell: () => ({ class: 'field-setting-th' }),
        customCell: (record: any) => ({ class: 'analysis-preview-td', title: formatCell(record, key) }),
      };
    });
});
const filteredFieldSettingFields = computed(() => {
  const kw = fieldSettingSearch.value.trim().toLowerCase();
  if (!kw) return availableFields.value;
  return availableFields.value.filter((field) => field.code.toLowerCase().includes(kw) || getDisplayName(field.code).toLowerCase().includes(kw));
});
const allVisibleFieldsChecked = computed(() => availableFields.value.length > 0 && effectiveVisibleFields.value.length === availableFields.value.length);
const someVisibleFieldsChecked = computed(() => effectiveVisibleFields.value.length > 0 && effectiveVisibleFields.value.length < availableFields.value.length);

// 字段分组（按类型）
type FieldGroup = { type: string; label: string; fields: FieldOption[] };
const groupedFields = computed<FieldGroup[]>(() => {
  const fieldPool = fieldOptionsForCurrentFlow();
  if (!chartFieldSearch.value) {
    const numeric = fieldPool.filter(f => f.type === 'number');
    const date = fieldPool.filter(f => f.type === 'date');
    const text = fieldPool.filter(f => f.type !== 'number' && f.type !== 'date');
    const groups: FieldGroup[] = [];
    if (numeric.length) groups.push({ type: 'number', label: '# 数值', fields: numeric });
    if (date.length) groups.push({ type: 'date', label: '日期', fields: date });
    if (text.length) groups.push({ type: 'string', label: 'T 文本', fields: text });
    return groups;
  }
  const kw = chartFieldSearch.value.toLowerCase();
  const filtered = fieldPool.filter(f => f.code.toLowerCase().includes(kw) || f.name.toLowerCase().includes(kw));
  return filtered.length ? [{ type: 'search', label: '搜索结果', fields: filtered }] : [];
});

function getFieldTypeIcon(f: FieldOption): string {
  if (f.type === 'number') return '#';
  if (f.type === 'date') return 'D';
  return 'T';
}

function getFieldTypeIconByCode(code: string): string {
  const field = availableFields.value.find((f) => f.code === code);
  return field ? getFieldTypeIcon(field) : 'T';
}

function findFieldOptionByCode(code: string): FieldOption | undefined {
  return fieldOptionsForCurrentFlow().find((field) => field.code === code)
    || availableFields.value.find((field) => field.code === code)
    || allDatasetFields.value.find((field) => field.code === code);
}

function isDateGroupField(raw: GroupFieldConfig | NormalizedGroupField | string): boolean {
  const code = groupFieldCode(raw);
  const field = findFieldOptionByCode(code);
  const type = String(field?.type || '').toLowerCase();
  return type.includes('date') || type.includes('time') || /日期|时间|date|time/i.test(code);
}

function defaultGroupFieldGranularity(fieldCode: string): GroupFieldGranularity {
  return isDateGroupField(fieldCode) ? 'month' : 'none';
}

function getGroupFieldDisplayName(raw: GroupFieldConfig | NormalizedGroupField | string): string {
  const cfg = normalizeGroupFieldConfig(raw);
  const base = getDisplayName(cfg.field);
  const granularityMap: Record<GroupFieldGranularity, string> = {
    none: '',
    day: '按日',
    month: '按月',
    quarter: '按季',
    year: '按年',
  };
  const suffix = granularityMap[cfg.granularity];
  return suffix ? base + ' · ' + suffix : base;
}

function setGroupFieldGranularity(raw: GroupFieldConfig | NormalizedGroupField | string, value?: string) {
  const code = groupFieldCode(raw);
  const nextGranularity = String(value || 'none') as GroupFieldGranularity;
  const cfg = stepConfig.value.groupBy;
  cfg.groupFields = cfg.groupFields.map((item) => {
    const normalized = normalizeGroupFieldConfig(item);
    if (normalized.field !== code) return item;
    return {
      ...normalized,
      granularity: ['day', 'month', 'quarter', 'year'].includes(nextGranularity) ? nextGranularity : 'none',
    };
  });
  refreshPreview();
}

function fieldsForTable(tableName?: string): FieldOption[] {
  if (!tableName) return [];
  return allDatasetFields.value.filter((field) => !field.sourceTableName || field.sourceTableName === tableName);
}

function fieldsForDatasetTable(dsId?: string, tableName?: string): FieldOption[] {
  if (!dsId || !tableName) return [];
  const fields = dsId === datasetId.value
    ? allDatasetFields.value
    : mergeDatasetMeta.value[dsId]?.fields || [];
  return fields.filter((field) => !field.sourceTableName || field.sourceTableName === tableName);
}

function fieldsForInputNodeFromMap(inputNodeId: string | undefined, nodeFields: Map<string, Map<string, FieldOption>>): FieldOption[] {
  const nodeId = inputNodeId || flowSources.value[0]?.nodeId || 'source_primary';
  const map = nodeFields.get(nodeId);
  if (map) return Array.from(map.values());
  const step = steps.value.find((item) => item.stepId === nodeId || nodeOutputId(item) === nodeId);
  if (!step) return [];
  const fallbackMap = nodeFields.get(step.outputNodeId || nodeOutputId(step)) || nodeFields.get(step.stepId);
  return fallbackMap ? Array.from(fallbackMap.values()) : [];
}

function mergeTablesForDataset(dsId?: string): string[] {
  if (!dsId) return [];
  const cached = mergeDatasetMeta.value[dsId]?.tables || [];
  if (cached.length > 0) return cached;
  return dsId === datasetId.value ? tableList.value : [];
}

function rightTableFields(relation: MergeRelation, scopedSteps: ProcessingStep[] = previousStepsForStep(currentStep.value || undefined)): FieldOption[] {
  if (relation.rightInputNodeId) {
    return fieldsForMergeNodeInputNode(relation.rightInputNodeId, scopedSteps);
  }
  return fieldsForDatasetTable(relation.rightDatasetId || datasetId.value, relation.rightTableName);
}

function rightTableFieldsFromMap(relation: MergeRelation, nodeFields: Map<string, Map<string, FieldOption>>): FieldOption[] {
  if (relation.rightInputNodeId) {
    return fieldsForInputNodeFromMap(relation.rightInputNodeId, nodeFields);
  }
  return fieldsForDatasetTable(relation.rightDatasetId || datasetId.value, relation.rightTableName);
}

function currentStepInputFieldOptions(): FieldOption[] {
  const step = currentStep.value;
  if (!step) return availableFields.value;
  return fieldsForInputNode(step.inputNodeId || defaultInputNodeIdForStep(step), previousStepsForStep(step));
}

function fieldOptionsForCurrentFlow(): FieldOption[] {
  if (currentStep.value?.stepType === 'dataMerge') return mergeLeftFieldsForCurrentStep();
  return currentStepInputFieldOptions();
}

const computedFieldModalFields = computed(() => {
  if (currentStep.value?.stepType !== 'computedField') return availableFields.value;
  const fields = currentStepInputFieldOptions();
  return fields.length > 0 ? fields : availableFields.value;
});

function collectMergeOutputFields(step: ProcessingStep, configOverride?: any, nodeFields?: Map<string, Map<string, FieldOption>>): FieldOption[] {
  if (step.stepType !== 'dataMerge') return [];
  const cfg = normalizeMergeConfig(configOverride || step.config as any);
  const stepIndex = steps.value.findIndex((item) => item.stepId === step.stepId);
  const scopedSteps = stepIndex >= 0 ? steps.value.slice(0, stepIndex) : previousStepsForStep(currentStep.value || undefined);
  const fieldMap = nodeFields || getInputNodeFieldMap(scopedSteps);
  const fields: FieldOption[] = [];
  cfg.relations.forEach((rel, index) => {
    for (const selected of rel.selectedFields || []) {
      if (!selected.field && !selected.rightField) continue;
      const alias = selected.alias || selected.field;
      const sourceFields = rightTableFieldsFromMap(rel, fieldMap);
      const sourceCode = getMergeSelectedSourceCode(rel, selected);
      const sourceField = sourceFields.find((field) => field.code === sourceCode);
      const resolvedType = normalizeFieldType(sourceField?.type || selected.type || 'string');
      fields.push({
        code: alias,
        name: alias,
        type: resolvedType,
        origin: 'merged',
        sourceTableName: rel.rightInputNodeId ? getInputNodeLabel(rel.rightInputNodeId) : (rel.rightTableName || '合并结果'),
        sourceRelationIndex: index,
        displayFormat: sourceField?.displayFormat || defaultFieldFormat(resolvedType),
        numberFormat: sourceField?.numberFormat || defaultNumberFormat(resolvedType),
      } as FieldOption);
    }
  });
  return fields;
}

function mergeLeftFieldsForCurrentStep(extraRelations: MergeRelation[] = []): FieldOption[] {
  const fields = new Map<string, FieldOption>();
  const addField = (field: FieldOption) => {
    if (field?.code && !fields.has(field.code)) fields.set(field.code, field);
  };
  const step = currentStep.value;
  const scopedSteps = previousStepsForStep(step || undefined);
  const scopedNodeFields = getInputNodeFieldMap(scopedSteps);
  const inputNodeId = defaultInputNodeIdForStep(step || undefined);
  fieldsForMergeNodeInputNode(inputNodeId, scopedSteps).forEach(addField);
  const virtualStep: ProcessingStep = {
    stepId: 'current_merge_scope',
    stepType: 'dataMerge',
    config: { relations: extraRelations },
  };
  collectMergeOutputFields(virtualStep, undefined, scopedNodeFields).forEach(addField);
  return Array.from(fields.values());
}

function mergeLeftFieldsForRelation(relationIndex: number): FieldOption[] {
  const cfg = readMergeConfig();
  const previousRelations = cfg.relations.slice(0, Math.max(0, relationIndex));
  return mergeLeftFieldsForCurrentStep(previousRelations);
}

function hasPreviousMergeResult(extraRelations: MergeRelation[] = []): boolean {
  const step = currentStep.value;
  const scopedSteps = previousStepsForStep(step || undefined);
  const scopedNodeFields = getInputNodeFieldMap(scopedSteps);
  return extraRelations.length > 0 && collectMergeOutputFields({
      stepId: 'current_merge_scope',
      stepType: 'dataMerge',
      config: { relations: extraRelations },
    }, undefined, scopedNodeFields).length > 0;
}

function mergeResultFieldCount(extraRelations: MergeRelation[] = []): number {
  return mergeLeftFieldsForCurrentStep(extraRelations).filter((field) => field.origin === 'merged' || field.origin === 'computed').length;
}

function getPreviousMergeTableNames(extraRelations: MergeRelation[] = []): string[] {
  const names = extraRelations
    .map((rel) => rel.rightInputNodeId ? getInputNodeLabel(rel.rightInputNodeId) : rel.rightTableName)
    .filter(Boolean) as string[];
  return [...new Set(names)];
}

function getMergeSourceLabel(relationIndex = 0): string {
  const previousRelations = readMergeConfig().relations.slice(0, Math.max(0, relationIndex));
  const baseLabel = getInputNodeLabel(defaultInputNodeIdForStep(currentStep.value || undefined));
  if (!hasPreviousMergeResult(previousRelations)) return baseLabel;
  const count = mergeResultFieldCount(previousRelations);
  const mergedNames = getPreviousMergeTableNames(previousRelations);
  const latestMergedName = mergedNames[mergedNames.length - 1] || '上一张关联表';
  const fieldHint = count ? '，含字段 ' + count + ' 个' : '';
  return '第 ' + relationIndex + ' 条合并后的结果（输入：' + baseLabel + '；最近合并：' + latestMergedName + fieldHint + '）';
}

function getMergeLeftFieldPlaceholder(relationIndex = 0): string {
  const previousRelations = readMergeConfig().relations.slice(0, Math.max(0, relationIndex));
  return hasPreviousMergeResult(previousRelations) ? '当前结果字段 / 上一步合并字段' : '当前输入来源字段';
}

function formatMergeLeftFieldLabel(field: FieldOption): string {
  const name = getDisplayName(field.code);
  if (field.origin === 'merged') return name + '（已合并：' + (field.sourceTableName || '上一步') + '）';
  if (field.origin === 'computed') return name + '（计算字段）';
  return name;
}

function ensureFieldSettingConfig() {
  const cfg = stepConfig.value.fieldSetting;
  if (!cfg.visibleFields) cfg.visibleFields = [];
  if (!cfg.fieldAliases) cfg.fieldAliases = {};
  if (!cfg.fieldTypes) cfg.fieldTypes = {};
  if (!cfg.fieldFormats) cfg.fieldFormats = {};
  if (cfg.autoSelectNewFields === undefined) cfg.autoSelectNewFields = true;
  if (cfg.visibleFieldsInitialized === undefined) cfg.visibleFieldsInitialized = cfg.visibleFields.length > 0;
  return cfg;
}

function isFieldVisible(code: string): boolean {
  return effectiveVisibleFields.value.includes(code);
}

function setVisibleFields(fields: string[]) {
  const cfg = ensureFieldSettingConfig();
  cfg.visibleFields = [...new Set(fields)];
  cfg.visibleFieldsInitialized = true;
  previewVisibleCols.value = [...cfg.visibleFields];
}

function toggleVisibleField(code: string, checked: boolean) {
  const visible = new Set(effectiveVisibleFields.value);
  if (checked) visible.add(code);
  else visible.delete(code);
  setVisibleFields([...visible]);
}

function selectAllVisibleFields() {
  setVisibleFields(availableFields.value.map((field) => field.code));
}

function clearVisibleFields() {
  setVisibleFields([]);
}

function toggleAllVisibleFields(event: any) {
  if (event?.target?.checked) selectAllVisibleFields();
  else clearVisibleFields();
}

function pruneFieldSettingFields(extraAllowed = new Set<string>()) {
  const allowed = new Set(availableFields.value.map((field) => field.code));
  extraAllowed.forEach((code) => allowed.add(code));
  for (const step of steps.value) {
    if (step.stepType !== 'fieldSetting') continue;
    const cfg = step.config as StepConfig['fieldSetting'];
    if (Array.isArray(cfg.visibleFields)) {
      cfg.visibleFields = cfg.visibleFields.filter((field) => allowed.has(field));
    }
    if (cfg.fieldAliases) {
      Object.keys(cfg.fieldAliases).forEach((field) => {
        if (!allowed.has(field)) delete cfg.fieldAliases![field];
      });
    }
    if (cfg.fieldTypes) {
      Object.keys(cfg.fieldTypes).forEach((field) => {
        if (!allowed.has(field)) delete cfg.fieldTypes![field];
      });
    }
    if (cfg.fieldFormats) {
      Object.keys(cfg.fieldFormats).forEach((field) => {
        if (!allowed.has(field)) delete cfg.fieldFormats![field];
      });
    }
  }
  previewVisibleCols.value = previewVisibleCols.value.filter((field) => allowed.has(field));
}

function setFieldType(code: string, type: string) {
  const cfg = ensureFieldSettingConfig();
  cfg.fieldTypes![code] = type;
  const field = availableFields.value.find((f) => f.code === code);
  if (field) {
    field.type = type;
    field.displayFormat = defaultFieldFormat(type);
    field.numberFormat = defaultNumberFormat(type);
  }
  if (cfg.fieldFormats) {
    const defaultFormat = type === 'date' ? 'YYYY-MM-DD' : type === 'number' ? '0,0.00' : '';
    if (defaultFormat) cfg.fieldFormats[code] = cfg.fieldFormats[code] || defaultFormat;
    else delete cfg.fieldFormats[code];
  }
}

function getFieldFormat(code: string): string {
  const cfg = ensureFieldSettingConfig();
  const field = availableFields.value.find((f) => f.code === code);
  return cfg.fieldFormats?.[code] || field?.displayFormat || field?.numberFormat || '';
}

function setFieldFormat(code: string, format: string) {
  const cfg = ensureFieldSettingConfig();
  if (!cfg.fieldFormats) cfg.fieldFormats = {};
  if (format) cfg.fieldFormats[code] = format;
  else delete cfg.fieldFormats[code];
}

function applyFieldSettingConfig() {
  const fieldSettingStep = steps.value.find((step) => step.stepType === 'fieldSetting');
  if (!fieldSettingStep) return;
  const cfg = fieldSettingStep.config as StepConfig['fieldSetting'];
  if (cfg.fieldAliases) fieldAliases.value = { ...cfg.fieldAliases };
  if (cfg.fieldTypes) {
    availableFields.value.forEach((field) => {
      if (cfg.fieldTypes?.[field.code]) field.type = cfg.fieldTypes[field.code];
    });
  }
  if (cfg.fieldFormats) {
    availableFields.value.forEach((field) => {
      const format = cfg.fieldFormats?.[field.code];
      if (!format) return;
      if (field.type === 'date') field.displayFormat = format;
      if (field.type === 'number') field.numberFormat = format;
    });
  }
  if (cfg.visibleFields && cfg.visibleFields.length > 0) {
    previewVisibleCols.value = [...cfg.visibleFields];
  }
}

function isFieldBound(code: string): boolean {
  if (currentStep.value?.stepType === 'filter') {
    return stepConfig.value.filter.conditions.some((condition) => condition.field === code);
  }
  if (currentStep.value?.stepType === 'groupBy') {
    return stepConfig.value.groupBy.groupFields.some((field) => groupFieldCode(field) === code)
      || stepConfig.value.groupBy.aggregations.some((item) => item.field === code);
  }
  if (currentStep.value?.stepType !== 'chart') return false;
  const cfg = (currentStep.value?.config as any) || {};
  const roles = normalizeChartConfig(cfg).roles;
  const metricItems = normalizeChartConfig(cfg).metricItems;
  if (roles.dimension === code || roles.category === code) return true;
  if (metricItems.some((item) => item.field === code)) return true;
  if (roles.value?.field === code || roles.currentValue?.field === code || roles.targetValue?.field === code) return true;
  if (roles.measures?.some((y: any) => y.field === code)) return true;
  if (roles.barMeasures?.some((y: any) => y.field === code)) return true;
  if (roles.lineMeasures?.some((y: any) => y.field === code)) return true;
  if (roles.tableFields?.includes(code)) return true;
  return false;
}

function onFieldClick(code: string) {
  if (currentStep.value?.stepType === 'filter') {
    fillFilterField(code);
    return;
  }
  if (currentStep.value?.stepType === 'groupBy') {
    addGroupField(code);
    return;
  }
  if (currentStep.value?.stepType === 'chart') {
    bindFieldToDefaultSlot(code);
  }
}

function onFieldDragStart(e: DragEvent, code: string) {
  if (!e.dataTransfer) return;
  e.dataTransfer.effectAllowed = 'copy';
  e.dataTransfer.setData('fieldCode', code);
  e.dataTransfer.setData('text/plain', code);
  e.dataTransfer.setData('application/x-analysis-field', code);
}

function onCanvasDrop(e: DragEvent) {
  const code = getDraggedFieldCode(e);
  activeDropSlot.value = '';
  if (!code) return;
  bindFieldToDefaultSlot(code);
}

function getDraggedFieldCode(e: DragEvent): string {
  return e.dataTransfer?.getData('application/x-analysis-field')
    || e.dataTransfer?.getData('fieldCode')
    || e.dataTransfer?.getData('text/plain')
    || '';
}

function clearActiveDropSlot(slot: string) {
  if (activeDropSlot.value === slot) activeDropSlot.value = '';
}

function cloneConfig<T>(config: T): T {
  return JSON.parse(JSON.stringify(config ?? {}));
}

function extractExpressionFields(expression: string): string[] {
  const refs: string[] = [];
  const reg = /`([^`]*)`/g;
  let match: RegExpExecArray | null;
  while ((match = reg.exec(expression || '')) !== null) {
    const field = (match[1] || '').trim();
    if (field) refs.push(field);
  }
  return [...new Set(refs)];
}

function getChartRequiredFields(cfg: StepConfig['chart']): string[] {
  const roles = cfg.roles || createDefaultChartRoles();
  const fields: string[] = [];
  const pushMeasureFields = (measure?: ChartMeasure) => {
    if (!measure?.field) return;
    fields.push(measure.field);
    if (measure.metricKind === 'ratio' || String(measure.aggregation || '').toUpperCase() === 'RATIO') {
      if (measure.numeratorField) fields.push(measure.numeratorField);
      if (measure.denominatorField) fields.push(measure.denominatorField);
    }
  };
  if (axisChartTypes.includes(cfg.chartType)) {
    if (roles.dimension) fields.push(roles.dimension);
    if (cfg.chartType === 'combo') {
      (roles.barMeasures || []).forEach(pushMeasureFields);
      (roles.lineMeasures || []).forEach(pushMeasureFields);
    } else {
      (roles.measures || []).forEach(pushMeasureFields);
    }
  } else if (cfg.chartType === 'pie') {
    if (roles.category) fields.push(roles.category);
    pushMeasureFields(roles.value);
  } else if (cfg.chartType === 'metricCard') {
    cfg.metricItems.forEach(pushMeasureFields);
  } else if (['gauge', 'gaugeFull'].includes(cfg.chartType)) {
    pushMeasureFields(roles.currentValue);
    pushMeasureFields(roles.targetValue);
  } else if (cfg.chartType === 'table') {
    fields.push(...(roles.tableFields || []));
  }
  return [...new Set(fields)];
}

function sanitizeMeasureForFieldSet(measure: ChartMeasure | undefined, validFields: Set<string>): ChartMeasure | undefined {
  if (!measure?.field || !validFields.has(measure.field)) return undefined;
  const next = { ...measure };
  if (next.numeratorField && !validFields.has(next.numeratorField)) next.numeratorField = '';
  if (next.denominatorField && !validFields.has(next.denominatorField)) next.denominatorField = '';
  if ((next.metricKind === 'ratio' || String(next.aggregation || '').toUpperCase() === 'RATIO') && (!next.numeratorField || !next.denominatorField)) {
    next.metricKind = 'value';
    next.aggregation = 'SUM';
  }
  return next;
}

function sanitizeChartConfigForFieldSet(cfg: StepConfig['chart'], validFields: Set<string>): boolean {
  let changed = false;
  const roles = cfg.roles || createDefaultChartRoles();
  if (roles.dimension && !validFields.has(roles.dimension)) {
    roles.dimension = '';
    roles.dimensionAlias = '';
    changed = true;
  }
  if (roles.category && !validFields.has(roles.category)) {
    roles.category = '';
    roles.categoryAlias = '';
    changed = true;
  }
  const filterMeasureList = (list: ChartMeasure[] = []) => {
    const next = list
      .map((measure) => sanitizeMeasureForFieldSet(measure, validFields))
      .filter(Boolean) as ChartMeasure[];
    if (next.length !== list.length || next.some((measure, index) => measure !== list[index])) changed = true;
    return next;
  };
  roles.measures = filterMeasureList(roles.measures || []);
  roles.barMeasures = filterMeasureList(roles.barMeasures || []);
  roles.lineMeasures = filterMeasureList(roles.lineMeasures || []);
  const nextValue = sanitizeMeasureForFieldSet(roles.value, validFields);
  if (nextValue !== roles.value) {
    roles.value = nextValue;
    changed = true;
  }
  const nextCurrentValue = sanitizeMeasureForFieldSet(roles.currentValue, validFields);
  if (nextCurrentValue !== roles.currentValue) {
    roles.currentValue = nextCurrentValue;
    changed = true;
  }
  const nextTargetValue = sanitizeMeasureForFieldSet(roles.targetValue, validFields);
  if (nextTargetValue !== roles.targetValue) {
    roles.targetValue = nextTargetValue;
    changed = true;
  }
  const metricItems = filterMeasureList(cfg.metricItems || []);
  if (metricItems.length !== cfg.metricItems.length || metricItems.some((measure, index) => measure !== cfg.metricItems[index])) changed = true;
  cfg.metricItems = metricItems;
  if (cfg.chartType === 'metricCard') roles.currentValue = metricItems[0];
  const tableFields = (roles.tableFields || []).filter((field) => validFields.has(field));
  if (tableFields.length !== (roles.tableFields || []).length) changed = true;
  roles.tableFields = tableFields;
  const filters = normalizeChartFilters(cfg.filters || []).filter((filter) => validFields.has(filter.field));
  if (filters.length !== (cfg.filters || []).length) changed = true;
  cfg.filters = filters;
  const sortableFields = new Set([
    ...roles.measures.map((measure) => measure.field),
    ...(roles.barMeasures || []).map((measure) => measure.field),
    ...(roles.lineMeasures || []).map((measure) => measure.field),
    roles.value?.field,
    roles.currentValue?.field,
    roles.targetValue?.field,
    ...(cfg.metricItems || []).map((measure) => measure.field),
    ...(roles.tableFields || []),
  ].filter(Boolean) as string[]);
  if (cfg.sortField && !sortableFields.has(cfg.sortField)) {
    cfg.sortField = '';
    cfg.sortOrder = 'none';
    changed = true;
  }
  cfg.roles = roles;
  return changed;
}

function availableFieldCodeSet(): Set<string> {
  return new Set(availableFields.value.map((field) => field.code));
}

function computedFieldNames(): string[] {
  return steps.value
    .filter((step) => step.stepType === 'computedField')
    .map((step) => String((step.config as StepConfig['computedField']).fieldName || '').trim())
    .filter(Boolean);
}

function findStaleComputedReplacement(fieldCode: string, validFields = availableFieldCodeSet()): string {
  if (!fieldCode || validFields.has(fieldCode)) return fieldCode;
  const candidates = computedFieldNames().filter((name) =>
    name !== fieldCode
    && validFields.has(name)
    && (
      name === fieldCode + '额'
      || name === fieldCode + '金额'
      || name.startsWith(fieldCode)
      || fieldCode.startsWith(name)
    )
  );
  return candidates.length === 1 ? candidates[0] : '';
}

function replaceFieldInChartConfig(config: StepConfig['chart'], oldCode: string, newCode: string): number {
  let changed = 0;
  const roles = config.roles || createDefaultChartRoles();
  if (roles.dimension === oldCode) { roles.dimension = newCode; changed++; }
  if (roles.category === oldCode) { roles.category = newCode; changed++; }
  if (roles.value?.field === oldCode) { roles.value.field = newCode; changed++; }
  if (roles.currentValue?.field === oldCode) { roles.currentValue.field = newCode; changed++; }
  if (roles.targetValue?.field === oldCode) { roles.targetValue.field = newCode; changed++; }
  for (const measure of config.metricItems || []) {
    if (measure.field === oldCode) { measure.field = newCode; changed++; }
    if (measure.numeratorField === oldCode) { measure.numeratorField = newCode; changed++; }
    if (measure.denominatorField === oldCode) { measure.denominatorField = newCode; changed++; }
  }
  for (const measure of roles.measures || []) {
    if (measure.field === oldCode) {
      measure.field = newCode;
      changed++;
    }
  }
  for (const measure of roles.barMeasures || []) {
    if (measure.field === oldCode) {
      measure.field = newCode;
      changed++;
    }
  }
  for (const measure of roles.lineMeasures || []) {
    if (measure.field === oldCode) {
      measure.field = newCode;
      changed++;
    }
  }
  roles.tableFields = (roles.tableFields || []).map((field) => {
    if (field === oldCode) {
      changed++;
      return newCode;
    }
    return field;
  });
  config.filters = (config.filters || []).map((filter) => {
    if (filter.field === oldCode) {
      changed++;
      return { ...filter, field: newCode };
    }
    return filter;
  });
  return changed;
}

function replaceFieldReferences(oldCode: string, newCode: string, startIndex = 0): number {
  if (!oldCode || !newCode || oldCode === newCode) return 0;
  let changed = 0;
  for (let i = Math.max(0, startIndex); i < steps.value.length; i++) {
    const step = steps.value[i];
    if (step.stepType === 'filter') {
      const cfg = normalizeFilterConfig(step.config as any);
      for (const condition of cfg.conditions) {
        if (condition.field === oldCode) {
          condition.field = newCode;
          changed++;
        }
      }
      step.config = cfg;
    } else if (step.stepType === 'groupBy') {
      const cfg = normalizeGroupByConfig(step.config as any);
      cfg.groupFields = cfg.groupFields.map((field) => {
        const normalized = normalizeGroupFieldConfig(field);
        if (normalized.field === oldCode) {
          changed++;
          return {
            ...normalized,
            field: newCode,
            alias: normalized.alias === oldCode ? newCode : normalized.alias,
          };
        }
        return field;
      });
      for (const item of cfg.aggregations) {
        if (item.field === oldCode) {
          item.field = newCode;
          if (!item.alias || item.alias === oldCode + aggregationLabel(item.method)) {
            item.alias = newCode + aggregationLabel(item.method);
          }
          changed++;
        }
      }
      step.config = cfg;
    } else if (step.stepType === 'fieldSetting') {
      const cfg = step.config as StepConfig['fieldSetting'];
      if (Array.isArray(cfg.visibleFields)) {
        cfg.visibleFields = cfg.visibleFields.map((field) => {
          if (field === oldCode) {
            changed++;
            return newCode;
          }
          return field;
        });
      }
      for (const key of ['fieldAliases', 'fieldTypes', 'fieldFormats'] as const) {
        const map = cfg[key];
        if (map && Object.prototype.hasOwnProperty.call(map, oldCode)) {
          if (!Object.prototype.hasOwnProperty.call(map, newCode)) map[newCode] = map[oldCode];
          delete map[oldCode];
          changed++;
        }
      }
    } else if (step.stepType === 'dataMerge') {
      const cfg = normalizeMergeConfig(step.config as any);
      for (const relation of cfg.relations) {
        for (const condition of relation.conditions || []) {
          if (condition.leftField === oldCode) {
            condition.leftField = newCode;
            changed++;
          }
        }
      }
      step.config = cfg;
    } else if (step.stepType === 'timeCompare') {
      const cfg = normalizeTimeCompareConfig(step.config as any);
      if (cfg.dateField === oldCode) {
        cfg.dateField = newCode;
        changed++;
      }
      cfg.partitionFields = cfg.partitionFields.map((field) => {
        if (field === oldCode) {
          changed++;
          return newCode;
        }
        return field;
      });
      cfg.measureFields.forEach((item) => {
        if (item.field === oldCode) {
          item.field = newCode;
          if (!item.alias || item.alias === oldCode) item.alias = newCode;
          changed++;
        }
      });
      step.config = cfg;
    } else if (step.stepType === 'chart') {
      const cfg = normalizeChartConfig(step.config as any) as StepConfig['chart'];
      changed += replaceFieldInChartConfig(cfg, oldCode, newCode);
      step.config = cfg as any;
    }
  }
  previewVisibleCols.value = previewVisibleCols.value.map((field) => field === oldCode ? newCode : field);
  chartFilters.value = chartFilters.value.map((filter) => filter.field === oldCode ? { ...filter, field: newCode } : filter);
  return changed;
}

function collectFieldReferenceUsages(fieldCodes: string[], startIndex = 0): string[] {
  const removed = new Set(fieldCodes.filter(Boolean));
  if (removed.size === 0) return [];
  const usages: string[] = [];
  const addUsage = (step: ProcessingStep, index: number, detail: string) => {
    usages.push((index + 1) + '. ' + stepTypeLabel(step.stepType) + '：' + detail);
  };
  for (let i = Math.max(0, startIndex); i < steps.value.length; i++) {
    const step = steps.value[i];
    if (step.stepType === 'computedField') {
      const cfg = step.config as StepConfig['computedField'];
      const refs = extractExpressionFields(cfg.expression).filter((field) => removed.has(field));
      if (refs.length) addUsage(step, i, (cfg.fieldName || '未命名字段') + ' 公式引用 ' + refs.map(getDisplayName).join('、'));
    } else if (step.stepType === 'filter') {
      const cfg = normalizeFilterConfig(step.config as any);
      const refs = cfg.conditions.map((condition) => condition.field).filter((field) => removed.has(field));
      if (refs.length) addUsage(step, i, refs.map(getDisplayName).join('、'));
    } else if (step.stepType === 'groupBy') {
      const cfg = normalizeGroupByConfig(step.config as any);
      const refs = [
        ...cfg.groupFields.map(groupFieldCode).filter((field) => removed.has(field)),
        ...cfg.aggregations.map((item) => item.field).filter((field) => removed.has(field)),
      ];
      if (refs.length) addUsage(step, i, refs.map(getDisplayName).join('、'));
    } else if (step.stepType === 'fieldSetting') {
      const cfg = step.config as StepConfig['fieldSetting'];
      const refs = [
        ...(cfg.visibleFields || []).filter((field) => removed.has(field)),
        ...Object.keys(cfg.fieldAliases || {}).filter((field) => removed.has(field)),
        ...Object.keys(cfg.fieldTypes || {}).filter((field) => removed.has(field)),
        ...Object.keys(cfg.fieldFormats || {}).filter((field) => removed.has(field)),
      ];
      if (refs.length) addUsage(step, i, [...new Set(refs)].map(getDisplayName).join('、'));
    } else if (step.stepType === 'dataMerge') {
      const cfg = normalizeMergeConfig(step.config as any);
      const refs = cfg.relations
        .flatMap((relation) => relation.conditions || [])
        .map((condition) => condition.leftField)
        .filter((field) => removed.has(field));
      if (refs.length) addUsage(step, i, '关联键 ' + refs.map(getDisplayName).join('、'));
    } else if (step.stepType === 'timeCompare') {
      const cfg = normalizeTimeCompareConfig(step.config as any);
      const refs = [
        cfg.dateField,
        ...cfg.partitionFields,
        ...cfg.measureFields.map((item) => item.field),
      ].filter((field) => removed.has(field));
      if (refs.length) addUsage(step, i, refs.map(getDisplayName).join('、'));
    } else if (step.stepType === 'chart') {
      const cfg = normalizeChartConfig(step.config as any) as StepConfig['chart'];
      const refs = [
        ...getChartRequiredFields(cfg).filter((field) => removed.has(field)),
        ...(cfg.filters || []).map((filter) => filter.field).filter((field) => removed.has(field)),
      ];
      if (refs.length) addUsage(step, i, refs.map(getDisplayName).join('、'));
    }
  }
  return [...new Set(usages)];
}

function removeFieldReferences(fieldCodes: string[], startIndex = 0): number {
  const toRemove = new Set(fieldCodes.filter(Boolean));
  if (toRemove.size === 0) return 0;
  const processed = new Set<string>();
  let changed = 0;
  const addRemovedField = (field?: string) => {
    if (field) toRemove.add(field);
  };

  while (true) {
    const batch = [...toRemove].filter((field) => !processed.has(field));
    if (batch.length === 0) break;
    batch.forEach((field) => processed.add(field));
    const removed = new Set(batch);

    for (let i = Math.max(0, startIndex); i < steps.value.length; i++) {
      const step = steps.value[i];
      if (step.stepType === 'computedField') {
        const cfg = step.config as StepConfig['computedField'];
        const refs = extractExpressionFields(cfg.expression || '');
        if ((cfg.fieldName && removed.has(cfg.fieldName)) || refs.some((field) => removed.has(field))) {
          addRemovedField(cfg.fieldName);
          steps.value.splice(i, 1);
          if (currentStepIndex.value > i) currentStepIndex.value -= 1;
          if (currentStepIndex.value >= steps.value.length) currentStepIndex.value = Math.max(0, steps.value.length - 1);
          changed++;
          i--;
          continue;
        }
      } else if (step.stepType === 'filter') {
        const cfg = normalizeFilterConfig(step.config as any);
        const next = cfg.conditions.filter((condition) => !removed.has(condition.field));
        if (next.length !== cfg.conditions.length) changed++;
        step.config = { conditions: next };
      } else if (step.stepType === 'groupBy') {
        const cfg = normalizeGroupByConfig(step.config as any);
        const removedAggregations = cfg.aggregations.filter((item) => removed.has(item.field));
        removedAggregations.forEach((item) => addRemovedField(item.alias || item.field + aggregationLabel(item.method)));
        const groupFields = cfg.groupFields.filter((field) => !removed.has(groupFieldCode(field)));
        const aggregations = cfg.aggregations.filter((item) => !removed.has(item.field));
        if (groupFields.length !== cfg.groupFields.length || aggregations.length !== cfg.aggregations.length) changed++;
        step.config = { ...cfg, groupFields, aggregations };
      } else if (step.stepType === 'fieldSetting') {
        const cfg = step.config as StepConfig['fieldSetting'];
        if (Array.isArray(cfg.visibleFields)) {
          const next = cfg.visibleFields.filter((field) => !removed.has(field));
          if (next.length !== cfg.visibleFields.length) changed++;
          cfg.visibleFields = next;
        }
        for (const key of ['fieldAliases', 'fieldTypes', 'fieldFormats'] as const) {
          const map = cfg[key];
          if (!map) continue;
          for (const field of removed) {
            if (Object.prototype.hasOwnProperty.call(map, field)) {
              delete map[field];
              changed++;
            }
          }
        }
      } else if (step.stepType === 'dataMerge') {
        const cfg = normalizeMergeConfig(step.config as any);
        const nextRelations = cfg.relations.filter((relation) => {
          const dependsOnRemoved = (relation.conditions || []).some((condition) => removed.has(condition.leftField));
          if (dependsOnRemoved) {
            for (const selected of relation.selectedFields || []) {
              addRemovedField(selected.alias || selected.field);
            }
          }
          return !dependsOnRemoved;
        });
        if (nextRelations.length !== cfg.relations.length) changed++;
        step.config = { relations: nextRelations };
      } else if (step.stepType === 'timeCompare') {
        const cfg = normalizeTimeCompareConfig(step.config as any);
        const outputFields = collectStepOutputFieldCodes(step);
        const dateRemoved = cfg.dateField && removed.has(cfg.dateField);
        const partitionRemoved = cfg.partitionFields.some((field) => removed.has(field));
        const nextMeasures = cfg.measureFields.filter((item) => !removed.has(item.field));
        if (dateRemoved || partitionRemoved || nextMeasures.length === 0) {
          outputFields.forEach(addRemovedField);
          steps.value.splice(i, 1);
          if (currentStepIndex.value > i) currentStepIndex.value -= 1;
          if (currentStepIndex.value >= steps.value.length) currentStepIndex.value = Math.max(0, steps.value.length - 1);
          changed++;
          i--;
          continue;
        }
        if (nextMeasures.length !== cfg.measureFields.length) {
          outputFields.forEach(addRemovedField);
          cfg.measureFields = nextMeasures;
          step.config = cfg;
          changed++;
        }
      } else if (step.stepType === 'chart') {
        const cfg = normalizeChartConfig(step.config as any) as StepConfig['chart'];
        const roles = cfg.roles || createDefaultChartRoles();
        if (roles.dimension && removed.has(roles.dimension)) { roles.dimension = ''; changed++; }
        if (roles.category && removed.has(roles.category)) { roles.category = ''; changed++; }
        if (roles.value?.field && removed.has(roles.value.field)) { roles.value = undefined; changed++; }
        if (roles.currentValue?.field && removed.has(roles.currentValue.field)) { roles.currentValue = undefined; changed++; }
        if (roles.targetValue?.field && removed.has(roles.targetValue.field)) { roles.targetValue = undefined; changed++; }
        const metricItems = (cfg.metricItems || []).filter((measure) => !removed.has(measure.field));
        if (metricItems.length !== cfg.metricItems.length) changed++;
        cfg.metricItems = metricItems;
        if (cfg.chartType === 'metricCard') roles.currentValue = metricItems[0];
        const measures = (roles.measures || []).filter((measure) => !removed.has(measure.field));
        if (measures.length !== roles.measures.length) changed++;
        roles.measures = measures;
        const barMeasures = (roles.barMeasures || []).filter((measure) => !removed.has(measure.field));
        if (barMeasures.length !== (roles.barMeasures || []).length) changed++;
        roles.barMeasures = barMeasures;
        const lineMeasures = (roles.lineMeasures || []).filter((measure) => !removed.has(measure.field));
        if (lineMeasures.length !== (roles.lineMeasures || []).length) changed++;
        roles.lineMeasures = lineMeasures;
        const tableFields = (roles.tableFields || []).filter((field) => !removed.has(field));
        if (tableFields.length !== roles.tableFields.length) changed++;
        roles.tableFields = tableFields;
        const filters = (cfg.filters || []).filter((filter) => !removed.has(filter.field));
        if (filters.length !== (cfg.filters || []).length) changed++;
        cfg.filters = filters;
        step.config = cfg as any;
      }
    }

    const nextPreviewVisibleCols = previewVisibleCols.value.filter((field) => !removed.has(field));
    if (nextPreviewVisibleCols.length !== previewVisibleCols.value.length) changed++;
    previewVisibleCols.value = nextPreviewVisibleCols;
    const nextChartFilters = chartFilters.value.filter((filter) => !removed.has(filter.field));
    if (nextChartFilters.length !== chartFilters.value.length) changed++;
    chartFilters.value = nextChartFilters;
  }
  return changed;
}

function collectStepOutputFieldCodes(step?: ProcessingStep): string[] {
  if (!step) return [];
  if (step.stepType === 'computedField') {
    const fieldName = String((step.config as StepConfig['computedField']).fieldName || '').trim();
    return fieldName ? [fieldName] : [];
  }
  if (step.stepType === 'dataMerge') {
    return collectMergeOutputFields(step).map((field) => field.code);
  }
  if (step.stepType === 'groupBy') {
    const cfg = normalizeGroupByConfig(step.config as any);
    return [
      ...cfg.groupFields.map(groupFieldAlias),
      ...cfg.aggregations.map((item) => item.alias || item.field + aggregationLabel(item.method)),
    ].filter(Boolean);
  }
  if (step.stepType === 'timeCompare') {
    const cfg = normalizeTimeCompareConfig(step.config as any);
    const fields: string[] = [];
    const compareTypes = new Set(cfg.compareTypes.map((item) => String(item).toLowerCase()));
    cfg.measureFields.forEach((item) => {
      const prefix = item.alias || item.field;
      if (!prefix) return;
      if (compareTypes.has('mom')) fields.push(prefix + '_上期', prefix + '_环比');
      if (compareTypes.has('yoy')) fields.push(prefix + '_去年同期', prefix + '_同比');
    });
    return fields;
  }
  return [];
}

function repairStaleFieldReferences(): number {
  const validFields = availableFieldCodeSet();
  const replacements = new Map<string, string>();
  const remember = (field?: string) => {
    if (!field || validFields.has(field) || replacements.has(field)) return;
    const replacement = findStaleComputedReplacement(field, validFields);
    if (replacement) replacements.set(field, replacement);
  };
  for (const step of steps.value) {
    if (step.stepType === 'filter') {
      normalizeFilterConfig(step.config as any).conditions.forEach((condition) => remember(condition.field));
    } else if (step.stepType === 'groupBy') {
      const cfg = normalizeGroupByConfig(step.config as any);
      cfg.groupFields.map(groupFieldCode).forEach(remember);
      cfg.aggregations.forEach((item) => remember(item.field));
    } else if (step.stepType === 'dataMerge') {
      normalizeMergeConfig(step.config as any).relations.forEach((relation) => {
        relation.conditions.forEach((condition) => remember(condition.leftField));
      });
    } else if (step.stepType === 'timeCompare') {
      const cfg = normalizeTimeCompareConfig(step.config as any);
      remember(cfg.dateField);
      cfg.partitionFields.forEach(remember);
      cfg.measureFields.forEach((item) => remember(item.field));
    } else if (step.stepType === 'chart') {
      getChartRequiredFields(normalizeChartConfig(step.config as any) as StepConfig['chart']).forEach(remember);
      normalizeChartConfig(step.config as any).filters?.forEach((filter) => remember(filter.field));
    }
  }
  let changed = 0;
  replacements.forEach((next, prev) => {
    changed += replaceFieldReferences(prev, next);
  });
  if (changed > 0) {
    const summary = [...replacements.entries()].map(([prev, next]) => prev + ' -> ' + next).join('、');
    message.info('已同步旧字段引用：' + summary);
  }
  return changed;
}

function baseAvailableFieldsForSource(sourceNodeId?: string): FieldOption[] {
  const fields = sourceFieldsByNodeId(sourceNodeId);
  if (fields.length > 0) return fields;
  return availableFields.value.filter((field) => field.origin !== 'computed' && field.origin !== 'merged');
}

function buildGroupByOutputFieldMap(cfg: StepConfig['groupBy'], inputMap: Map<string, FieldOption>): Map<string, FieldOption> {
  const grouped = new Map<string, FieldOption>();
  cfg.groupFields.forEach((field) => {
    const normalized = normalizeGroupFieldConfig(field);
    const sourceField = inputMap.get(normalized.field);
    const alias = normalized.alias || normalized.field;
    grouped.set(alias, {
      ...(sourceField || { code: normalized.field, name: normalized.field, type: 'string' }),
      code: alias,
      name: alias,
      type: normalized.granularity !== 'none' ? 'date' : (sourceField?.type || 'string'),
      displayFormat: normalized.granularity !== 'none' ? 'YYYY-MM-DD' : sourceField?.displayFormat,
    });
  });
  cfg.aggregations.forEach((item) => {
    const alias = item.alias || item.field + aggregationLabel(item.method);
    if (alias) {
      grouped.set(alias, {
        code: alias,
        name: alias,
        type: 'number',
        origin: 'computed',
        numberFormat: defaultNumberFormat('number'),
      });
    }
  });
  return grouped;
}

function buildTimeCompareOutputFieldMap(cfg: StepConfig['timeCompare'], inputMap: Map<string, FieldOption>): Map<string, FieldOption> {
  const output = new Map(inputMap);
  const compareTypes = new Set((cfg.compareTypes || []).map((item) => String(item).toLowerCase()));
  for (const measure of cfg.measureFields || []) {
    if (!measure.field || !inputMap.has(measure.field)) continue;
    const prefix = measure.alias || measure.field;
    const add = (code: string) => {
      output.set(code, {
        code,
        name: code,
        type: 'number',
        origin: 'computed',
        numberFormat: defaultNumberFormat('number'),
      });
    };
    if (compareTypes.has('mom')) {
      add(prefix + '_上期');
      add(prefix + '_环比');
    }
    if (compareTypes.has('yoy')) {
      add(prefix + '_去年同期');
      add(prefix + '_同比');
    }
  }
  return output;
}

function fallbackGroupByOutputFields(step: ProcessingStep, scopedSteps: ProcessingStep[]): FieldOption[] {
  if (step.stepType !== 'groupBy') return [];
  const cfg = normalizeGroupByConfig(step.config as any);
  const stepIndex = scopedSteps.findIndex((item) => item.stepId === step.stepId);
  const previousSteps = stepIndex >= 0 ? scopedSteps.slice(0, stepIndex) : previousStepsForStep(step);
  const inputNodeId = step.inputNodeId || defaultInputNodeIdForStep(step);
  const fieldMap = getInputNodeFieldMap(previousSteps);
  const inputMap = fieldMap.get(inputNodeId) || new Map<string, FieldOption>();
  return Array.from(buildGroupByOutputFieldMap(cfg, inputMap).values());
}

function getInputNodeFieldMap(scopedSteps: ProcessingStep[]) {
  ensurePrimarySourceNode();
  const nodeFields = new Map<string, Map<string, FieldOption>>();
  for (const source of allFlowSourceNodes()) {
    const fields = new Map<string, FieldOption>();
    baseAvailableFieldsForSource(source.nodeId).forEach((field) => fields.set(field.code, field));
    nodeFields.set(source.nodeId, fields);
  }
  let currentInputNodeId = flowSources.value[0]?.nodeId || 'source_primary';
  for (const step of scopedSteps) {
    if (step.stepType === 'chart') continue;
    const inputNodeId = step.inputNodeId || (step.stepType === 'dataMerge'
      ? (normalizeMergeConfig(step.config as any).relations[0]?.leftInputNodeId || currentInputNodeId)
      : currentInputNodeId);
    const sourceMap = nodeFields.get(inputNodeId) || new Map<string, FieldOption>();
    const outputMap = new Map(sourceMap);
    if (step.stepType === 'computedField') {
      const cfg = step.config as StepConfig['computedField'];
      const fieldName = String(cfg.fieldName || '').trim();
      if (fieldName) {
        outputMap.set(fieldName, {
          code: fieldName,
          name: fieldName,
          type: 'number',
          origin: 'computed',
          numberFormat: defaultNumberFormat('number'),
        });
      }
    } else if (step.stepType === 'dataMerge') {
      collectMergeOutputFields(step, undefined, nodeFields).forEach((field) => outputMap.set(field.code, field));
    } else if (step.stepType === 'groupBy') {
      const cfg = normalizeGroupByConfig(step.config as any);
      const grouped = buildGroupByOutputFieldMap(cfg, outputMap);
      outputMap.clear();
      grouped.forEach((field, key) => outputMap.set(key, field));
    } else if (step.stepType === 'timeCompare') {
      const cfg = normalizeTimeCompareConfig(step.config as any);
      const compared = buildTimeCompareOutputFieldMap(cfg, outputMap);
      outputMap.clear();
      compared.forEach((field, key) => outputMap.set(key, field));
    }
    const outputNodeId = nodeOutputId(step);
    step.outputNodeId = outputNodeId;
    step.inputNodeId = step.inputNodeId || inputNodeId;
    if (step.stepType === 'computedField' && inputNodeId) {
      nodeFields.set(inputNodeId, outputMap);
    }
    nodeFields.set(outputNodeId, outputMap);
    nodeFields.set(step.stepId, outputMap);
    currentInputNodeId = outputNodeId;
  }
  return nodeFields;
}

function fieldsForInputNode(inputNodeId?: string, scopedSteps: ProcessingStep[] = steps.value): FieldOption[] {
  const fieldMap = getInputNodeFieldMap(scopedSteps);
  const map = fieldMap.get(inputNodeId || flowSources.value[0]?.nodeId || 'source_primary');
  if (map) return Array.from(map.values());
  const step = scopedSteps.find((item) => item.stepId === inputNodeId || nodeOutputId(item) === inputNodeId);
  if (!step) return [];
  const fallbackMap = fieldMap.get(step.outputNodeId || nodeOutputId(step)) || fieldMap.get(step.stepId);
  if (fallbackMap) return Array.from(fallbackMap.values());
  return fallbackGroupByOutputFields(step, scopedSteps);
}

function mergeNodeFieldScopes(scopedSteps?: ProcessingStep[]): ProcessingStep[][] {
  const step = currentStep.value || undefined;
  const candidateScopes: ProcessingStep[][] = [];
  if (scopedSteps) candidateScopes.push(scopedSteps);
  candidateScopes.push(previousStepsForStep(step));
  if (currentStepIndex.value >= 0) {
    candidateScopes.push(steps.value.slice(0, currentStepIndex.value));
  }
  candidateScopes.push(step ? steps.value.filter((item) => item.stepId !== step.stepId) : steps.value);
  return candidateScopes;
}

function fieldsForMergeNodeInputNode(inputNodeId?: string, scopedSteps?: ProcessingStep[]): FieldOption[] {
  if (!inputNodeId) return [];
  const seen = new Set<string>();
  for (const candidateScope of mergeNodeFieldScopes(scopedSteps)) {
    const scopeKey = candidateScope.map((item) => item.stepId).join('|');
    if (seen.has(scopeKey)) continue;
    seen.add(scopeKey);
    const fields = fieldsForInputNode(inputNodeId, candidateScope);
    if (fields.length > 0) return fields;
  }
  return [];
}

function fieldsForMergePickInputNode(inputNodeId?: string): FieldOption[] {
  return fieldsForMergeNodeInputNode(inputNodeId);
}

function buildCurrentPreviewFieldMetaMap(): Map<string, FieldOption> {
  const result = new Map<string, FieldOption>();
  availableFields.value.forEach((field) => {
    if (field.code) result.set(field.code, field);
  });
  const step = currentStep.value;
  if (step) {
    const scopedSteps = currentStepIndex.value >= 0 ? steps.value.slice(0, currentStepIndex.value + 1) : steps.value;
    const fieldMap = getInputNodeFieldMap(scopedSteps);
    const outputId = step.stepType === 'chart'
      ? (step.inputNodeId || defaultInputNodeIdForStep(step))
      : nodeOutputId(step);
    const outputMap = fieldMap.get(outputId) || fieldMap.get(step.stepId);
    outputMap?.forEach((field, code) => result.set(code, field));
  }
  return result;
}

function refreshPreviewFieldMetaCache() {
  previewFieldMetaCache.value = buildCurrentPreviewFieldMetaMap();
}

function currentPreviewFieldMeta(key: string): FieldOption | undefined {
  if (!key) return undefined;
  return previewFieldMetaCache.value.get(key) || availableFields.value.find((item) => item.code === key);
}

function inferPreviewFieldMeta(key: string, value: any): FieldOption | undefined {
  const field = currentPreviewFieldMeta(key);
  if (field) return field;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) {
    return { code: key, name: key, type: 'date', displayFormat: defaultFieldFormat('date') };
  }
  if (String(key || '').includes('日期')) {
    return { code: key, name: key, type: 'date', displayFormat: defaultFieldFormat('date') };
  }
  return undefined;
}

function normalizeSavedFlowConfig(raw: any): any {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return [];
    }
  }
  return raw;
}

function flowConfigToSteps(raw: any): ProcessingStep[] {
  const parsed = normalizeSavedFlowConfig(raw);
  if (Array.isArray(parsed)) return parsed as ProcessingStep[];
  if (parsed && parsed.flowVersion === 2 && Array.isArray(parsed.nodes)) {
    const sourceNodes = parsed.nodes.filter((node: any) => node?.nodeType === 'source');
    if (sourceNodes.length > 0) {
      flowSources.value = sourceNodes.map((node: any, index: number) => makeSourceNode({
        nodeId: node.nodeId || (index === 0 ? 'source_primary' : 'source_' + (index + 1)),
        datasetId: String(node.config?.datasetId || datasetId.value || ''),
        tableName: node.config?.tableName || '',
        label: node.config?.label || node.config?.tableName || 'Source ' + (index + 1),
      }));
      const primary = flowSources.value[0];
      if (primary?.tableName) selectedTable.value = primary.tableName;
    }
    return parsed.nodes
      .filter((node: any) => node?.nodeType && node.nodeType !== 'source')
      .map((node: any) => ({
        stepId: node.nodeId || 'step_' + (++stepIdCounter),
        stepType: node.nodeType,
        inputNodeId: node.inputNodeId,
        outputNodeId: node.outputNodeId,
        config: node.config || {},
      })) as ProcessingStep[];
  }
  return [];
}

function buildFlowConfigV2(flowSteps: ProcessingStep[] = steps.value) {
  ensurePrimarySourceNode();
  const referencedSourceIds = new Set<string>();
  for (const step of flowSteps) {
    if (step.inputNodeId) referencedSourceIds.add(step.inputNodeId);
    if (step.stepType === 'dataMerge') {
      normalizeMergeConfig(step.config as any).relations.forEach((relation) => {
        if (relation.leftInputNodeId) referencedSourceIds.add(relation.leftInputNodeId);
        if (relation.rightInputNodeId) referencedSourceIds.add(relation.rightInputNodeId);
      });
    }
  }
  const isConfiguredSource = (source: FlowSourceNode) =>
    flowSources.value.some((item) =>
      item.nodeId === source.nodeId ||
      (
        String(item.datasetId || '') === String(source.datasetId || '') &&
        (!item.tableName || item.tableName === source.tableName)
      ),
    );
  const activeSources = allFlowSourceNodes().filter((source, index) =>
    index === 0 || referencedSourceIds.has(source.nodeId) || isConfiguredSource(source),
  );
  const nodes: any[] = activeSources.map((source) => ({
    nodeId: source.nodeId,
    nodeType: 'source',
    config: {
      datasetId: String(source.datasetId || datasetId.value || ''),
      tableName: source.tableName,
      label: source.label || source.tableName,
    },
  }));
  let currentInputNodeId = activeSources[0]?.nodeId || 'source_primary';
  let chartNodeId = '';

  flowSteps.forEach((step, index) => {
    const nodeId = step.stepId || 'step_' + (index + 1);
    if (step.stepType === 'chart') {
      chartNodeId = nodeId;
      nodes.push({
        nodeId,
        nodeType: 'chart',
        inputNodeId: step.inputNodeId || currentInputNodeId,
        config: cloneConfig(step.config as any),
      });
      return;
    }
    const outputNodeId = step.outputNodeId || nodeId + '_out';
    const config = cloneConfig(step.config as any) as any;
    if (step.stepType === 'dataMerge') {
      const normalized = normalizeMergeConfig(config);
      normalized.relations = normalized.relations.map((relation) => ({
        ...relation,
        leftInputNodeId: (relation as any).leftInputNodeId || step.inputNodeId || currentInputNodeId,
      }));
      Object.assign(config, normalized);
      config.leftInputNodeId = config.leftInputNodeId || step.inputNodeId || currentInputNodeId;
    }
    nodes.push({
      nodeId,
      nodeType: step.stepType,
      inputNodeId: step.inputNodeId || currentInputNodeId,
      outputNodeId,
      config,
    });
    currentInputNodeId = outputNodeId;
  });

  return {
    flowVersion: 2,
    nodes,
    chartNodeId: chartNodeId || undefined,
  };
}

function buildRuntimeFlowContextLegacy(options: { upToIndex?: number } = {}) {
  const validFields = new Set(
    availableFields.value
      .filter((field) => field.origin !== 'computed' && field.origin !== 'merged')
      .map((field) => field.code),
  );
  const flowConfig: ProcessingStep[] = [];
  const skippedMessages: string[] = [];
  const scopedSteps = typeof options.upToIndex === 'number'
    ? steps.value.slice(0, options.upToIndex + 1)
    : steps.value;

  for (const step of scopedSteps) {
    const cfg = cloneConfig(step.config as any) as any;

    if (step.stepType === 'chart') continue;

    if (step.stepType === 'computedField') {
      const fieldName = String(cfg.fieldName || '').trim();
      const expression = String(cfg.expression || '').trim();
      if (!fieldName || !expression) continue;
      const missing = extractExpressionFields(expression).filter((field) => !validFields.has(field));
      if (missing.length > 0) {
        skippedMessages.push('计算字段“' + fieldName + '”引用了当前数据表不存在的字段：' + missing.join('、'));
        continue;
      }
      flowConfig.push({ ...step, config: cfg });
      validFields.add(fieldName);
      continue;
    }

    if (step.stepType === 'filter') {
      const filterConfig = normalizeFilterConfig(cfg);
      const conditions = filterConfig.conditions.filter((condition) =>
        condition.field &&
        validFields.has(condition.field) &&
        condition.value !== undefined &&
        condition.value !== null &&
        condition.value !== ''
      );
      if (conditions.length > 0) {
        flowConfig.push({ ...step, config: { conditions } });
      }
      continue;
    }

    if (step.stepType === 'groupBy') {
      const groupFields = Array.isArray(cfg.groupFields)
        ? cfg.groupFields
          .map((field: any) => normalizeGroupFieldConfig(field))
          .filter((field: NormalizedGroupField) => field.field && validFields.has(field.field))
        : [];
      const aggregations = Array.isArray(cfg.aggregations)
        ? cfg.aggregations.filter((item: any) => item?.field && validFields.has(item.field))
        : [];
      if (groupFields.length > 0 || aggregations.length > 0) {
        flowConfig.push({ ...step, config: { ...normalizeGroupByConfig(cfg), groupFields, aggregations } });
      }
      continue;
    }

    if (step.stepType === 'fieldSetting') {
      if (Array.isArray(cfg.visibleFields) && cfg.visibleFields.length > 0) {
        const visibleFields = cfg.visibleFields.filter((field: string) => validFields.has(field));
        if (visibleFields.length > 0) {
          flowConfig.push({ ...step, config: { ...cfg, visibleFields } });
        }
      }
      continue;
    }

    if (step.stepType === 'dataMerge') {
      collectMergeOutputFields(step, cfg).forEach((field) => validFields.add(field.code));
      flowConfig.push({ ...step, config: cfg });
    }
  }

  return { flowConfig: buildFlowConfigV2(flowConfig), legacyFlowConfig: flowConfig, validFields, skippedMessages };
}

function buildRuntimeFlowContext(options: { upToIndex?: number } = {}) {
  ensurePrimarySourceNode();
  const flowConfig: ProcessingStep[] = [];
  const skippedMessages: string[] = [];
  const scopedSteps = typeof options.upToIndex === 'number'
    ? steps.value.slice(0, options.upToIndex + 1)
    : steps.value;
  let currentInputNodeId = flowSources.value[0]?.nodeId || 'source_primary';
  const nodeFields = getInputNodeFieldMap([]);
  const validFields = new Set<string>();

  for (const step of scopedSteps) {
    const cfg = cloneConfig(step.config as any) as any;
    const inputNodeId = step.inputNodeId || (step.stepType === 'dataMerge'
      ? (normalizeMergeConfig(cfg).relations[0]?.leftInputNodeId || currentInputNodeId)
      : currentInputNodeId);
    const inputFields = nodeFields.get(inputNodeId) || new Map<string, FieldOption>();
    const inputFieldCodes = new Set(inputFields.keys());

    if (step.stepType === 'chart') {
      flowConfig.push({ ...step, inputNodeId, config: cfg });
      inputFields.forEach((_field, code) => validFields.add(code));
      continue;
    }

    if (step.stepType === 'computedField') {
      const fieldName = String(cfg.fieldName || '').trim();
      const expression = String(cfg.expression || '').trim();
      if (!fieldName || !expression) continue;
      const missing = extractExpressionFields(expression).filter((field) => !inputFieldCodes.has(field));
      if (missing.length > 0) {
        skippedMessages.push('计算字段“' + fieldName + '”引用了当前输入来源不存在的字段：' + missing.join('、'));
        continue;
      }
      const nextStep = { ...step, inputNodeId, outputNodeId: nodeOutputId(step), config: cfg };
      flowConfig.push(nextStep);
      const outputFields = new Map(inputFields);
      outputFields.set(fieldName, { code: fieldName, name: fieldName, type: 'number', origin: 'computed', numberFormat: defaultNumberFormat('number') });
      nodeFields.set(inputNodeId, outputFields);
      nodeFields.set(nextStep.outputNodeId!, outputFields);
      outputFields.forEach((_field, code) => validFields.add(code));
      currentInputNodeId = nextStep.outputNodeId!;
      continue;
    }

    if (step.stepType === 'filter') {
      const filterConfig = normalizeFilterConfig(cfg);
      const conditions = filterConfig.conditions.filter((condition) =>
        condition.field &&
        inputFieldCodes.has(condition.field) &&
        condition.value !== undefined &&
        condition.value !== null &&
        condition.value !== ''
      );
      const nextStep = { ...step, inputNodeId, outputNodeId: nodeOutputId(step), config: { conditions } };
      if (conditions.length > 0) flowConfig.push(nextStep);
      nodeFields.set(nextStep.outputNodeId!, new Map(inputFields));
      inputFields.forEach((_field, code) => validFields.add(code));
      currentInputNodeId = nextStep.outputNodeId!;
      continue;
    }

    if (step.stepType === 'groupBy') {
      const groupFields = Array.isArray(cfg.groupFields)
        ? cfg.groupFields
          .map((field: any) => normalizeGroupFieldConfig(field))
          .filter((field: NormalizedGroupField) => field.field && inputFieldCodes.has(field.field))
        : [];
      const aggregations = Array.isArray(cfg.aggregations)
        ? cfg.aggregations.filter((item: any) => item?.field && inputFieldCodes.has(item.field))
        : [];
      if (groupFields.length > 0 || aggregations.length > 0) {
        const nextStep = { ...step, inputNodeId, outputNodeId: nodeOutputId(step), config: { ...normalizeGroupByConfig(cfg), groupFields, aggregations } };
        flowConfig.push(nextStep);
        const outputFields = new Map<string, FieldOption>();
        groupFields.forEach((field: NormalizedGroupField) => {
          const alias = field.alias || field.field;
          const sourceField = inputFields.get(field.field);
          outputFields.set(alias, {
            ...(sourceField || { code: field.field, name: field.field, type: 'string' }),
            code: alias,
            name: alias,
            type: field.granularity !== 'none' ? 'date' : (sourceField?.type || 'string'),
            displayFormat: field.granularity !== 'none' ? 'YYYY-MM-DD' : sourceField?.displayFormat,
          });
        });
        aggregations.forEach((item: any) => {
          const alias = item.alias || item.field + aggregationLabel(item.method);
          if (alias) outputFields.set(alias, { code: alias, name: alias, type: 'number', origin: 'computed', numberFormat: defaultNumberFormat('number') });
        });
        nodeFields.set(nextStep.outputNodeId!, outputFields);
        outputFields.forEach((_field, code) => validFields.add(code));
        currentInputNodeId = nextStep.outputNodeId!;
      }
      continue;
    }

    if (step.stepType === 'timeCompare') {
      const compareCfg = normalizeTimeCompareConfig(cfg);
      const measureFields = compareCfg.measureFields.filter((item) => item.field && inputFieldCodes.has(item.field));
      const partitionFields = compareCfg.partitionFields.filter((field) => inputFieldCodes.has(field));
      if (!compareCfg.dateField || !inputFieldCodes.has(compareCfg.dateField)) {
        if (compareCfg.measureFields.length > 0) skippedMessages.push('同环比步骤缺少可用日期字段');
        continue;
      }
      if (measureFields.length === 0) {
        skippedMessages.push('同环比步骤缺少可用指标字段');
        continue;
      }
      const nextStep = {
        ...step,
        inputNodeId,
        outputNodeId: nodeOutputId(step),
        config: { ...compareCfg, measureFields, partitionFields },
      };
      flowConfig.push(nextStep);
      const outputFields = buildTimeCompareOutputFieldMap(nextStep.config as StepConfig['timeCompare'], inputFields);
      nodeFields.set(nextStep.outputNodeId!, outputFields);
      outputFields.forEach((_field, code) => validFields.add(code));
      currentInputNodeId = nextStep.outputNodeId!;
      continue;
    }

    if (step.stepType === 'fieldSetting') {
      if (Array.isArray(cfg.visibleFields) && cfg.visibleFields.length > 0) {
        const visibleFields = cfg.visibleFields.filter((field: string) => inputFieldCodes.has(field));
        if (visibleFields.length > 0) {
          const nextStep = { ...step, inputNodeId, outputNodeId: nodeOutputId(step), config: { ...cfg, visibleFields } };
          flowConfig.push(nextStep);
          nodeFields.set(nextStep.outputNodeId!, new Map(inputFields));
          inputFields.forEach((_field, code) => validFields.add(code));
          currentInputNodeId = nextStep.outputNodeId!;
        }
      }
      continue;
    }

    if (step.stepType === 'dataMerge') {
      const mergeCfg = normalizeMergeConfig(cfg);
      mergeCfg.relations = mergeCfg.relations.map((relation) => ({
        ...relation,
        leftInputNodeId: relation.leftInputNodeId || inputNodeId,
      }));
      const nextStep = { ...step, inputNodeId, outputNodeId: nodeOutputId(step), config: mergeCfg };
      const outputFields = new Map(inputFields);
      collectMergeOutputFields(step, mergeCfg, nodeFields).forEach((field) => outputFields.set(field.code, field));
      flowConfig.push(nextStep);
      nodeFields.set(nextStep.outputNodeId!, outputFields);
      outputFields.forEach((_field, code) => validFields.add(code));
      currentInputNodeId = nextStep.outputNodeId!;
    }
  }

  return { flowConfig: buildFlowConfigV2(flowConfig), legacyFlowConfig: flowConfig, validFields, skippedMessages };
}

let lastRuntimeWarning = '';
function showRuntimeWarning(messages: string[]) {
  const warning = messages[0] || '';
  if (!warning) {
    lastRuntimeWarning = '';
    return;
  }
  if (warning !== lastRuntimeWarning) {
    message.warning(warning);
    lastRuntimeWarning = warning;
  }
}

function persistCurrentChartFilters() {
  if (!currentStep.value || currentStep.value.stepType !== 'chart') return;
  const cfg = normalizeChartConfig(currentStep.value.config as any);
  const filters = sanitizeChartFiltersForCurrentInput(chartFilters.value);
  chartFilters.value = filters.map((filter) => ({ ...filter }));
  cfg.filters = filters;
  currentStep.value.config = cfg as any;
}

function loadCurrentChartFilters() {
  if (!currentStep.value || currentStep.value.stepType !== 'chart') {
    chartFilters.value = [];
    return;
  }
  const cfg = ensureCurrentChartConfig();
  const filters = sanitizeChartFiltersForCurrentInput(cfg.filters || []);
  chartFilters.value = filters.map((f) => ({ ...f }));
  if (filters.length !== (cfg.filters || []).length) {
    cfg.filters = filters;
    currentStep.value.config = cfg as any;
  }
}

const chartFilterFieldOptions = computed(() => {
  if (!currentStep.value || currentStep.value.stepType !== 'chart') return fieldOptionsForCurrentFlow();
  return fieldOptionsForCurrentFlow();
});

function sanitizeChartFiltersForCurrentInput(filters: any[] = chartFilters.value): ChartFilter[] {
  const normalized = normalizeChartFilters(filters);
  const validFields = new Set(chartFilterFieldOptions.value.map((field) => field.code));
  if (validFields.size === 0) return [];
  return normalized.filter((filter) => validFields.has(filter.field));
}

// 画布图表类型快捷切换（双向同步 stepConfig）
const canvasChartType = computed({
  get: () => stepConfig.value.chart?.chartType || 'bar',
  set: (val: string) => {
    const cfg = stepConfig.value.chart as any;
    if (cfg) cfg.chartType = val;
  }
});

function onCanvasChartTypeChange() {
  if (!currentStep.value || currentStep.value.stepType !== 'chart') return;
  ensureCurrentChartConfig();
  refreshChartIfReady();
}
function onConfigChartTypeChange() {
  if (!currentStep.value || currentStep.value.stepType !== 'chart') return;
  ensureCurrentChartConfig();
  refreshChartIfReady();
}

const currentChartTitle = computed(() => stepConfig.value.chart?.title || '');

function clearChartFilter() {
  chartFilters.value = [];
  persistCurrentChartFilters();
  refreshChartIfReady();
}

function addChartFilter() {
  chartFilters.value.push({ field: '', operator: 'eq', value: '' });
}

function removeChartFilter(index: number) {
  chartFilters.value.splice(index, 1);
  persistCurrentChartFilters();
  refreshChartIfReady();
}

function applyChartFilters() {
  persistCurrentChartFilters();
  refreshChartIfReady();
}

function bindFieldToDefaultSlot(code: string) {
  const cfg = stepConfig.value.chart;
  if (isAxisChart.value) {
    if (!cfg.roles.dimension) setChartRoleField('dimension', code);
    else if (cfg.chartType === 'combo') addComboMeasure('bar', code);
    else addChartMeasure(code);
  } else if (cfg.chartType === 'pie') {
    if (!cfg.roles.category) setChartRoleField('category', code);
    else setChartRoleField('value', code);
  } else if (cfg.chartType === 'metricCard') {
    addMetricCardItem(code);
  } else if (isGaugeChart.value) {
    if (!cfg.roles.currentValue?.field) setChartRoleField('currentValue', code);
    else setChartRoleField('targetValue', code);
  } else if (cfg.chartType === 'table') {
    setChartRoleField('tableField', code);
  }
  refreshChartIfReady();
}

function onFieldDropToSlot(slot: string, e: DragEvent) {
  const code = getDraggedFieldCode(e);
  activeDropSlot.value = '';
  if (!code) return;
  setChartRoleField(slot, code);
  refreshChartIfReady();
}

function setChartRoleField(slot: string, code: string) {
  const roles = stepConfig.value.chart.roles;
  if (slot === 'dimension') {
    if (roles.dimension !== code) roles.dimensionAlias = '';
    roles.dimension = code;
  }
  else if (slot === 'category') {
    if (roles.category !== code) roles.categoryAlias = '';
    roles.category = code;
  }
  else if (slot === 'measure') addChartMeasure(code);
  else if (slot === 'barMeasure') addComboMeasure('bar', code);
  else if (slot === 'lineMeasure') addComboMeasure('line', code);
  else if (slot === 'metricCard') addMetricCardItem(code);
  else if (slot === 'value') roles.value = { ...createMeasure(code), ...(roles.value || {}) as any, field: code };
  else if (slot === 'currentValue') roles.currentValue = { ...createMeasure(code), ...(roles.currentValue || {}) as any, field: code };
  else if (slot === 'targetValue') roles.targetValue = { ...createMeasure(code), ...(roles.targetValue || {}) as any, field: code };
  else if (slot === 'tableField' && !roles.tableFields.includes(code)) roles.tableFields.push(code);
}

function clearChartRole(slot: string) {
  const roles = stepConfig.value.chart.roles;
  if (slot === 'dimension') {
    roles.dimension = '';
    roles.dimensionAlias = '';
  }
  else if (slot === 'category') {
    roles.category = '';
    roles.categoryAlias = '';
  }
  else if (slot === 'value') roles.value = undefined;
  else if (slot === 'currentValue') roles.currentValue = undefined;
  else if (slot === 'targetValue') roles.targetValue = undefined;
  refreshChartIfReady();
}

function addChartMeasure(field: string) {
  const measures = stepConfig.value.chart.roles.measures;
  if (!measures.some((m) => m.field === field)) measures.push(createMeasure(field));
}

function syncMetricCardLegacyProjection() {
  const cfg = stepConfig.value.chart;
  cfg.roles.currentValue = cfg.metricItems[0];
}

function addMetricCardItem(field: string) {
  const cfg = stepConfig.value.chart;
  cfg.metricItems = appendAnalysisMetricItem(cfg.metricItems, field).map((item) => applyMeasureDefaults(item as ChartMeasure));
  syncMetricCardLegacyProjection();
}

function removeMetricCardItem(index: number) {
  const cfg = stepConfig.value.chart;
  cfg.metricItems = removeAnalysisMetricItem(cfg.metricItems, index).map((item) => applyMeasureDefaults(item as ChartMeasure));
  syncMetricCardLegacyProjection();
  refreshChartIfReady();
}

function moveMetricCardItem(index: number, offset: number) {
  const cfg = stepConfig.value.chart;
  cfg.metricItems = moveAnalysisMetricItem(cfg.metricItems, index, offset).map((item) => applyMeasureDefaults(item as ChartMeasure));
  syncMetricCardLegacyProjection();
  refreshChartIfReady();
}

function addMetricConditionalRule(metric: ChartMeasure) {
  if (!metric.conditionalRules) metric.conditionalRules = [];
  metric.conditionalRules.push({
    id: `rule-${Date.now()}-${metric.conditionalRules.length}`,
    operator: 'gt',
    value: 0,
    textColor: '#d4380d',
    icon: 'arrow-up',
  });
}

function removeMetricConditionalRule(metric: ChartMeasure, ruleIndex: number) {
  metric.conditionalRules?.splice(ruleIndex, 1);
}

function metricRuleThreshold(rule: MetricConditionalRule): number {
  return Array.isArray(rule.value) ? Number(rule.value[0]) || 0 : Number(rule.value) || 0;
}

function setMetricRuleThreshold(rule: MetricConditionalRule, value: number | null) {
  rule.value = Number(value) || 0;
}

function metricRuleBoundary(rule: MetricConditionalRule, index: number): number {
  return Array.isArray(rule.value) ? Number(rule.value[index]) || 0 : Number(rule.value) || 0;
}

function setMetricRuleBoundary(rule: MetricConditionalRule, index: number, value: number | null) {
  const next: [number, number] = Array.isArray(rule.value)
    ? [Number(rule.value[0]) || 0, Number(rule.value[1]) || 0]
    : [Number(rule.value) || 0, Number(rule.value) || 0];
  next[index] = Number(value) || 0;
  rule.value = next;
}

function addComboMeasure(kind: 'bar' | 'line', field: string) {
  const roles = stepConfig.value.chart.roles;
  if (!roles.barMeasures) roles.barMeasures = [];
  if (!roles.lineMeasures) roles.lineMeasures = [];
  const target: ChartMeasure[] = kind === 'bar' ? roles.barMeasures : roles.lineMeasures;
  const other: ChartMeasure[] = kind === 'bar' ? roles.lineMeasures : roles.barMeasures;
  const existing = [...(target || []), ...(other || [])].some((m) => m.field === field);
  if (!existing) {
    const measure = createMeasure(field);
    if (kind === 'line' && isRatioLikeField(field)) prepareRatioMeasure(measure);
    target.push(measure);
  }
}

function prepareRatioMeasure(measure: ChartMeasure) {
  const inferred = inferRatioFields(measure.field);
  measure.metricKind = 'ratio';
  measure.aggregation = 'RATIO';
  measure.numeratorField = measure.numeratorField || inferred.numeratorField || '';
  measure.denominatorField = measure.denominatorField || inferred.denominatorField || '';
  measure.numeratorAggregation = measure.numeratorAggregation || 'SUM';
  measure.denominatorAggregation = measure.denominatorAggregation || 'SUM';
  measure.ratioMultiplier = Number.isFinite(Number(measure.ratioMultiplier)) ? Number(measure.ratioMultiplier) : 100;
  measure.unit = measure.unit || '%';
}

function onMeasureKindChange(measure: ChartMeasure) {
  if (measure.metricKind === 'ratio') {
    prepareRatioMeasure(measure);
  } else {
    measure.metricKind = 'value';
    measure.aggregation = measure.aggregation === 'RATIO' ? 'SUM' : (measure.aggregation || 'SUM');
  }
  refreshChartIfReady();
}

function measureScopeLabel(scope: MeasureConfigScope): string {
  if (scope === 'bar') return '柱状指标';
  if (scope === 'line') return '折线指标';
  if (scope === 'value') return '饼图数值';
  if (scope === 'currentValue') return '当前值';
  if (scope === 'targetValue') return '目标值';
  if (scope === 'metricCard') return '指标卡指标';
  return '指标字段';
}

function openMeasureConfigModal(scope: MeasureConfigScope, index: number, measure?: ChartMeasure) {
  if (!measure) return;
  activeMeasureConfig.value = { scope, index, measure };
  measureConfigModalVisible.value = true;
}

function closeMeasureConfigModal() {
  measureConfigModalVisible.value = false;
  activeMeasureConfig.value = null;
}

function applyMeasureConfigModal() {
  measureConfigModalVisible.value = false;
  refreshChartIfReady();
  activeMeasureConfig.value = null;
}

function removeChartMeasure(index: number) {
  stepConfig.value.chart.roles.measures.splice(index, 1);
  refreshChartIfReady();
}

function removeComboMeasure(kind: 'bar' | 'line', index: number) {
  const roles = stepConfig.value.chart.roles;
  if (!roles.barMeasures) roles.barMeasures = [];
  if (!roles.lineMeasures) roles.lineMeasures = [];
  const target: ChartMeasure[] = kind === 'bar' ? roles.barMeasures : roles.lineMeasures;
  target.splice(index, 1);
  refreshChartIfReady();
}

function moveChartMeasure(index: number, offset: number) {
  const target = stepConfig.value.chart.roles.measures;
  const nextIndex = index + offset;
  if (nextIndex < 0 || nextIndex >= target.length) return;
  const [item] = target.splice(index, 1);
  target.splice(nextIndex, 0, item);
  refreshChartIfReady();
}

function moveComboMeasure(kind: 'bar' | 'line', index: number, offset: number) {
  const roles = stepConfig.value.chart.roles;
  const target: ChartMeasure[] = kind === 'bar' ? (roles.barMeasures || []) : (roles.lineMeasures || []);
  const nextIndex = index + offset;
  if (nextIndex < 0 || nextIndex >= target.length) return;
  const [item] = target.splice(index, 1);
  target.splice(nextIndex, 0, item);
  refreshChartIfReady();
}

function removeTableField(field: string) {
  const fields = stepConfig.value.chart.roles.tableFields;
  const index = fields.indexOf(field);
  if (index >= 0) fields.splice(index, 1);
  refreshChartIfReady();
}

function getChartMeasures(cfg: StepConfig['chart']): ChartMeasure[] {
  const roles = cfg.roles || createDefaultChartRoles();
  if (cfg.chartType === 'combo') return [...(roles.barMeasures || []), ...(roles.lineMeasures || [])].filter((m) => m.field);
  if (axisChartTypes.includes(cfg.chartType)) return (roles.measures || []).filter((m) => m.field);
  if (cfg.chartType === 'pie') return roles.value?.field ? [roles.value] : [];
  if (cfg.chartType === 'metricCard') return (cfg.metricItems || []).filter((item) => item.field);
  if (cfg.chartType === 'table') return (roles.tableFields || []).filter(Boolean).map((field) => ({ field, aggregation: 'RAW' as any }));
  if (['gauge', 'gaugeFull'].includes(cfg.chartType)) {
    const result: ChartMeasure[] = [];
    if (roles.currentValue?.field) result.push(roles.currentValue);
    if (roles.targetValue?.field) result.push(roles.targetValue);
    return result;
  }
  return [];
}

function getChartDimension(cfg: StepConfig['chart']): string {
  const roles = cfg.roles || createDefaultChartRoles();
  if (axisChartTypes.includes(cfg.chartType)) return roles.dimension || '';
  if (cfg.chartType === 'pie') return roles.category || '';
  return '';
}

function getChartDimensionAlias(cfg: StepConfig['chart']): string {
  const roles = cfg.roles || createDefaultChartRoles();
  if (axisChartTypes.includes(cfg.chartType)) return String(roles.dimensionAlias || '').trim();
  if (cfg.chartType === 'pie') return String(roles.categoryAlias || '').trim();
  return '';
}

function getChartDimensionResultField(cfg: StepConfig['chart']): string {
  return getChartDimensionAlias(cfg) || getChartDimension(cfg);
}

function getChartDimensionQueryConfig(cfg: StepConfig['chart']): string | { field: string; alias: string } | '' {
  const field = getChartDimension(cfg);
  if (!field) return '';
  const alias = getChartDimensionAlias(cfg);
  return alias && alias !== field ? { field, alias } : field;
}

const runtimeChartTypes = new Set<ChartSpec['chartType']>([
  'bar',
  'horizontalBar',
  'line',
  'area',
  'combo',
  'pie',
  'funnel',
  'scatter',
  'bubble',
  'gauge',
  'gaugeFull',
  'metricCard',
  'table',
  'miniTrend',
]);
const ANALYSIS_RUNTIME_FALLBACK_SIZE = { width: 760, height: 420 };
const analysisChartHostRef = ref<HTMLElement | null>(null);
const analysisRuntimeSize = ref({ ...ANALYSIS_RUNTIME_FALLBACK_SIZE });
let analysisChartResizeObserver: ResizeObserver | null = null;

function commitAnalysisRuntimeSize(width: number, height: number) {
  const next = {
    width: Math.max(1, Math.round(Number(width) || 0)),
    height: Math.max(1, Math.round(Number(height) || 0)),
  };
  if (next.width === analysisRuntimeSize.value.width && next.height === analysisRuntimeSize.value.height) return;
  analysisRuntimeSize.value = next;
}

watch(analysisChartHostRef, (element) => {
  analysisChartResizeObserver?.disconnect();
  analysisChartResizeObserver = null;
  if (!element || typeof ResizeObserver === 'undefined') return;
  analysisChartResizeObserver = new ResizeObserver(([entry]) => {
    if (!entry) return;
    commitAnalysisRuntimeSize(entry.contentRect.width, entry.contentRect.height);
  });
  analysisChartResizeObserver.observe(element);
}, { flush: 'post' });

function normalizeRuntimeChartType(value: unknown): ChartSpec['chartType'] {
  const text = String(value || 'bar').trim() as ChartSpec['chartType'];
  return runtimeChartTypes.has(text) ? text : 'bar';
}

function analysisChartSourceNodeId(): string {
  if (currentStep.value) return currentStep.value.inputNodeId || defaultInputNodeIdForStep(currentStep.value);
  return flowSources.value[0]?.nodeId || 'source_primary';
}

function analysisChartDataSource(): ChartDataSource {
  return {
    kind: 'analysis',
    analysisTableId: tableId.value || 'analysis_editor_preview',
    inputNodeId: analysisChartSourceNodeId(),
    datasetId: datasetId.value || undefined,
  };
}

function analysisRuntimeDimensionFields(cfg: StepConfig['chart']): string[] {
  const roles = cfg.roles || createDefaultChartRoles();
  if (axisChartTypes.includes(cfg.chartType)) return [getChartDimensionResultField(cfg)].filter(Boolean);
  if (cfg.chartType === 'pie') return [getChartDimensionResultField(cfg)].filter(Boolean);
  if (cfg.chartType === 'table') return [...(roles.tableFields || [])].filter(Boolean);
  return [];
}

function analysisRuntimeDimensionDisplayName(cfg: StepConfig['chart'], field: string): string {
  const rawField = getChartDimension(cfg);
  const alias = getChartDimensionAlias(cfg);
  if (field === alias && rawField) return alias || getDisplayName(rawField) || rawField;
  if (field === rawField) return getDisplayName(rawField) || rawField;
  return getDisplayName(field) || field;
}

function analysisRuntimeMeasureConfigs(cfg: StepConfig['chart']): ChartMeasure[] {
  const roles = cfg.roles || createDefaultChartRoles();
  if (cfg.chartType === 'combo') return [...(roles.barMeasures || []), ...(roles.lineMeasures || [])].filter((item) => item.field);
  if (cfg.chartType === 'pie') return roles.value?.field ? [roles.value] : [];
  if (cfg.chartType === 'metricCard') return (cfg.metricItems || []).filter((item) => item.field);
  if (cfg.chartType === 'gauge' || cfg.chartType === 'gaugeFull') {
    return [roles.currentValue, roles.targetValue].filter((item): item is ChartMeasure => Boolean(item?.field));
  }
  if (axisChartTypes.includes(cfg.chartType)) return (roles.measures || []).filter((item) => item.field);
  return [];
}

function analysisRuntimeViewConfig(cfg: StepConfig['chart']): Record<string, unknown> {
  const roles = cfg.roles || createDefaultChartRoles();
  const chartType = normalizeRuntimeChartType(cfg.chartType);
  const dimensions = analysisRuntimeDimensionFields(cfg);
  const measures = analysisRuntimeMeasureConfigs(cfg);
  return {
    ...cfg,
    chartType,
    xField: dimensions,
    yFields: chartType === 'table' ? [] : measures,
    barMeasures: roles.barMeasures || [],
    lineMeasures: roles.lineMeasures || [],
    tableFields: roles.tableFields || [],
    metricItems: cfg.metricItems,
    customStyle: {
      valueUnit: measures[0]?.unit,
      valueSuffix: measures[0]?.unitSuffix,
      decimalPlaces: measures[0]?.decimalPlaces,
    },
  };
}

function runtimeMeasureIdsFor(
  measures: ChartMeasure[] | undefined,
  specMeasures: ChartSpec['measures'],
): string[] {
  if (!measures?.length) return [];
  return measures
    .map((measure) => {
      const field = String(measure.field || '').trim();
      const displayName = String(measure.displayName || '').trim();
      const match = specMeasures.find((item) =>
        item.id === field ||
        item.displayName === displayName ||
        (item.kind === 'value' && item.field === field),
      );
      return match?.id;
    })
    .filter((id): id is string => Boolean(id));
}

const analysisRuntimeChartSpec = computed<ChartSpec>(() => {
  const cfg = normalizeChartConfig(currentStep.value?.stepType === 'chart' ? currentStep.value.config as any : {});
  const chartType = normalizeRuntimeChartType(cfg.chartType);
  const migrated = migrateLegacyChartConfigToSpec({
    chartId: currentStep.value?.stepId || tableId.value || 'analysis_chart_preview',
    viewConfig: analysisRuntimeViewConfig(cfg),
    dataSource: analysisChartDataSource(),
  });
  const dimensions = analysisRuntimeDimensionFields(cfg).map((field) => ({
    id: field,
    field,
    displayName: analysisRuntimeDimensionDisplayName(cfg, field),
  }));
  const roles = cfg.roles || createDefaultChartRoles();
  const allMeasureIds = migrated.measures.map((measure) => measure.id);
  const metricIds = chartType === 'metricCard'
    ? runtimeMeasureIdsFor(cfg.metricItems, migrated.measures)
    : undefined;
  const barIds = chartType === 'combo'
    ? runtimeMeasureIdsFor(roles.barMeasures, migrated.measures)
    : allMeasureIds;
  const lineIds = chartType === 'combo'
    ? runtimeMeasureIdsFor(roles.lineMeasures, migrated.measures)
    : chartType === 'line' || chartType === 'area' || chartType === 'miniTrend'
      ? allMeasureIds
      : [];
  const pieValueId = chartType === 'pie'
    ? runtimeMeasureIdsFor(roles.value ? [roles.value] : [], migrated.measures)[0] || allMeasureIds[0]
    : undefined;
  const funnelValueId = chartType === 'funnel'
    ? allMeasureIds[0]
    : undefined;
  const gaugeValueId = chartType === 'gauge' || chartType === 'gaugeFull'
    ? runtimeMeasureIdsFor(roles.currentValue ? [roles.currentValue] : [], migrated.measures)[0] || allMeasureIds[0]
    : undefined;
  const gaugeTargetId = chartType === 'gauge' || chartType === 'gaugeFull'
    ? runtimeMeasureIdsFor(roles.targetValue ? [roles.targetValue] : [], migrated.measures)[0] || allMeasureIds[1]
    : undefined;
  return {
    ...migrated,
    chartType,
    title: cfg.title || migrated.title,
    dataSource: analysisChartDataSource(),
    dimensions,
    encodings: {
      ...migrated.encodings,
      x: dimensions.map((dimension) => dimension.id),
      y: chartType === 'table' ? [] : allMeasureIds,
      bar: barIds,
      line: lineIds,
      value: pieValueId || funnelValueId || gaugeValueId,
      target: gaugeTargetId,
      metrics: metricIds,
    },
    visual: {
      ...migrated.visual,
      ...cfg.visual,
      axis: {
        ...(migrated.visual.axis || {}),
        xLabelsVisible: cfg.showXAxisLabels !== false,
      },
      bar: cfg.visual?.bar || migrated.visual.bar,
      showLabel: cfg.showLabel,
      labelPosition: cfg.labelPosition || 'auto',
      showGridLines: cfg.showGridLines,
      lineSmooth: cfg.lineSmooth,
      gaugeDisplayMode: cfg.gaugeDisplayMode,
      gaugePercentLabel: cfg.gaugePercentLabel,
    },
  };
});

const analysisRuntimeThemeId = computed(() => 'business-management-light');
const analysisThemeRuntime = computed(() => resolveDashboardThemeRuntime({
  layoutMode: 'business',
  themeId: analysisRuntimeThemeId.value,
}));
const analysisRenderTokens = computed(() => analysisThemeRuntime.value.tokens);
const analysisRuntimePreviewStyle = computed(() => ({
  background: 'transparent',
  color: analysisRenderTokens.value.text.primary,
  borderColor: 'transparent',
  boxShadow: 'none',
}));

const analysisRuntimeChartResult = computed<ChartDataResult>(() =>
  buildChartDataResult(analysisRuntimeChartSpec.value, chartDataRows.value || [], {
    sourceFingerprint: `analysis-preview:${tableId.value || 'new'}:${currentStep.value?.stepId || 'chart'}`,
  }),
);

const analysisRuntimeTableRows = computed(() =>
  chartDataRows.value.map((row, index) => ({
    ...row,
    __idx: (row as Record<string, unknown>).__idx ?? index,
  })),
);

function analysisRuntimeContainerForMode(
  activeChartKind: ChartSpec['chartType'] = analysisRuntimeChartSpec.value.chartType,
): AnalysisRuntimeContainerContext {
  const roleForMode = (fallback: AnalysisRuntimeContainerContext['role']): AnalysisRuntimeContainerContext['role'] => {
    if (activeChartKind === 'metricCard') return 'metric';
    if (activeChartKind === 'table') return 'table';
    return fallback;
  };
  return { ...analysisRuntimeSize.value, role: roleForMode('panel'), density: 'normal' };
}

const analysisRuntimeContainer = computed(() => analysisRuntimeContainerForMode());
const analysisRuntimePresentation = computed(() => ({
  enabled: true,
  fontWeight: 650,
} as const));

const analysisRenderMetrics = computed(() =>
  createRenderMetrics(
    {
      width: analysisRuntimeContainer.value.width || ANALYSIS_RUNTIME_FALLBACK_SIZE.width,
      height: analysisRuntimeContainer.value.height || ANALYSIS_RUNTIME_FALLBACK_SIZE.height,
    },
    1,
    typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1,
  ),
);

const analysisMetricCardConfig = computed(() =>
  normalizeMetricCardConfig({
    metricItems: stepConfig.value.chart.metricItems,
    metricCardLayout: stepConfig.value.chart.metricCardLayout,
    metricCardSchemaVersion: stepConfig.value.chart.metricCardSchemaVersion,
  } as Record<string, unknown>),
);

const analysisMetricLayout = computed(() =>
  solveMetricCardLayout({
    layout: analysisMetricCardConfig.value.requestedLayout,
    itemCount: analysisMetricCardConfig.value.metricItems.length,
    metrics: analysisRenderMetrics.value,
    spacing: analysisRenderTokens.value.metric.itemGap,
    legacyMode: analysisMetricCardConfig.value.legacyMode,
  }),
);

const analysisMetricRenderItems = computed(() => {
  const row = chartDataRows.value[0] || {};
  return analysisMetricCardConfig.value.metricItems.map((item, index) => {
    const seriesValue = analysisRuntimeChartResult.value.series[index]?.data?.[0];
    const rawValue = resolveMetricRowValue(row, item as any, seriesValue);
    const displayNumber = metricDisplayNumber(rawValue, item);
    const conditional = resolveMetricConditionalStyle(displayNumber, item.conditionalRules || []);
    const displayParts = resolveMetricDisplayParts(rawValue, {}, item as any);
    return {
      id: item.id || `${item.field}-${index}`,
      label: item.displayName || getDisplayName(item.field) || item.field || '指标',
      displayParts,
      statusText: conditional.icon
        ? conditional.icon === 'arrow-up'
          ? '↑'
          : conditional.icon === 'arrow-down'
            ? '↓'
            : '—'
        : undefined,
    };
  });
});

const analysisMetricTypography = computed(() =>
  solveMetricTypography({
    metrics: analysisRenderMetrics.value,
    layout: analysisMetricLayout.value,
    items: analysisMetricRenderItems.value.map((item) => ({
      label: item.label,
      fullText: item.displayParts.fullText,
      unit: item.displayParts.unit,
      status: item.statusText,
    })),
    unitRatio: analysisRenderTokens.value.metric.unitRatio,
    measureText: ({ text, size }) => String(text || '').length * size * 0.56,
  }),
);

const analysisRuntimeMetricPayload = computed(() =>
  analysisRuntimeChartSpec.value.chartType === 'metricCard'
    ? {
        items: analysisMetricRenderItems.value,
        metrics: analysisRenderMetrics.value,
        layout: analysisMetricLayout.value,
        typography: analysisMetricTypography.value,
      }
    : undefined,
);

const analysisRenderState = computed(() =>
  resolveDashboardComponentRenderState({
    configured: hasChartConfig.value,
    pending: chartDataLoading.value,
    rows: analysisRuntimeChartSpec.value.chartType === 'table' ? analysisRuntimeTableRows.value : chartDataRows.value,
    hasLastSuccess: chartDataRows.value.length > 0,
    runtimeState: chartDataLoading.value ? 'loading' : analysisRuntimeChartResult.value.state,
  }),
);

function analysisMeasureByField(field: string): ChartMeasure | null {
  const measures = getChartMeasures(stepConfig.value.chart);
  return measures.find((measure) =>
    measure.field === field ||
    measure.id === field ||
    measure.displayName === field ||
    `${measure.field}(${measure.aggregation || 'SUM'})` === field,
  ) || null;
}

function analysisRuntimeFormatValue(value: number, measure: { field: string }): string {
  const configuredMeasure = analysisMeasureByField(measure.field);
  const resolved = resolveUnit(configuredMeasure?.unit, configuredMeasure?.unitSuffix);
  return String(formatChartValue(Number(value) / (resolved.factor || 1), configuredMeasure?.decimalPlaces)) + (resolved.name || '');
}

const tableChartColumns = computed(() => {
  if (!currentStep.value || currentStep.value.stepType !== 'chart') return [];
  const cfg = normalizeChartConfig(currentStep.value.config as any);
  const fields = cfg.roles.tableFields || [];
  return fields.map((field) => ({
    title: getDisplayName(field),
    dataIndex: field,
    key: field,
    width: 140,
    ellipsis: true,
    customRender: ({ record }: { record: any }) => formatCell(record, field),
  }));
});

const analysisRuntimeTableColumns = computed(() => tableChartColumns.value);

function createProcessingStep(type: string): ProcessingStep {
  const newStep: ProcessingStep = {
    stepId: nextUniqueStepId(),
    stepType: type as ProcessingStep['stepType'],
    config: type === 'filter' ? { conditions: [] }
      : type === 'groupBy' ? { groupFields: [], aggregations: [] }
      : type === 'fieldSetting' ? { visibleFields: availableFields.value.map((field) => field.code), fieldAliases: { ...fieldAliases.value }, fieldTypes: Object.fromEntries(availableFields.value.map((field) => [field.code, field.type])), fieldFormats: Object.fromEntries(availableFields.value.map((field) => [field.code, field.displayFormat || field.numberFormat || '']).filter((item) => item[1])), autoSelectNewFields: true, visibleFieldsInitialized: true }
      : type === 'dataMerge' ? { relations: [] as any[] }
      : type === 'timeCompare' ? { dateField: '', granularity: 'month', measureFields: [] as TimeCompareMeasure[], partitionFields: [] as string[], compareTypes: ['mom', 'yoy'], resultName: '' }
      : type === 'chart' ? { chartType: 'bar', title: '', roles: createDefaultChartRoles(), metricItems: [], metricCardLayout: 'hero-support', sortOrder: 'none', sortField: '', lineSmooth: true, showLabel: true, showXAxisLabels: true, showGridLines: true, labelPosition: 'auto', maxValue: null, gaugeDisplayMode: 'value', gaugePercentLabel: '完成率', visual: { bar: normalizeBarGeometryModel(undefined) } }
      : { fieldName: '', expression: '' },
  };
  return newStep;
}

function firstChartIndex(): number {
  return steps.value.findIndex((step) => step.stepType === 'chart');
}

function handleAddStep(e: any) {
  const type = e.key as string;
  const chartIndex = firstChartIndex();
  const insertIndex = chartIndex >= 0 ? chartIndex : steps.value.length;
  insertStepAt(insertIndex, type);
}

function handleAddStepAt(index: number, e: any) {
  insertStepAt(index, e.key as string);
}

function canInsertBeforeStep(index: number) {
  return index <= steps.value.length && (steps.value[index]?.stepType !== 'chart' || index === firstChartIndex());
}

function insertStepAt(index: number, type: string) {
  if (type === 'chart') {
    handleAddChartStep();
    return;
  }
  const newStep = createProcessingStep(type);
  const chartIndex = firstChartIndex();
  const maxInsertIndex = chartIndex >= 0 ? chartIndex : steps.value.length;
  const insertIndex = Math.max(0, Math.min(index, maxInsertIndex));
  const inputOptions = stepInputOptions(insertIndex);
  newStep.inputNodeId = inputOptions[inputOptions.length - 1]?.value || flowSources.value[0]?.nodeId || 'source_primary';
  steps.value.splice(insertIndex, 0, newStep);
  currentStepIndex.value = insertIndex;
  if (type === 'filter') addFilterCondition();
  if (type === 'groupBy') addGroupAggregation();
  if (type === 'dataMerge') {
    nextTick(() => openMergeModal());
  }
}

function handleAddChartStep() {
  const newStep = createProcessingStep('chart');
  steps.value.push(newStep);
  sortPipelineSteps();
  currentStepIndex.value = steps.value.length - 1;
  chartFilters.value = [];
}

function removeStep(index: number) {
  const removedStep = steps.value[index];
  const removedFields = collectStepOutputFieldCodes(removedStep);
  const usages = collectFieldReferenceUsages(removedFields, index + 1);
  if (removedFields.length > 0 && usages.length > 0) {
    Modal.confirm({
      title: '删除步骤会同步移除下游引用',
      content: h('div', [
        h('p', '以下字段将被删除：' + removedFields.map(getDisplayName).join('、')),
        h('p', '这些字段正在被后续步骤引用。确认删除后，相关计算字段、分类汇总、数据合并、图表配置会一起清理。'),
        h('div', { style: 'max-height:160px;overflow:auto;color:#64748b;font-size:12px;line-height:1.6;' }, usages.slice(0, 12).map((item) => h('div', item))),
        usages.length > 12 ? h('div', { style: 'color:#64748b;font-size:12px;margin-top:4px;' }, '还有 ' + (usages.length - 12) + ' 项引用将同步清理') : null,
      ]),
      okText: '确认删除',
      cancelText: '取消',
      okType: 'danger',
      onOk: () => removeStepConfirmed(index, removedFields),
    });
    return;
  }
  removeStepConfirmed(index, removedFields);
}

function removeStepConfirmed(index: number, removedFields = collectStepOutputFieldCodes(steps.value[index])) {
  cancelActiveChartQuery();
  clearChartQueryCache();
  steps.value.splice(index, 1);
  removeFieldReferences(removedFields, index);
  if (currentStepIndex.value >= steps.value.length) currentStepIndex.value = Math.max(0, steps.value.length - 1);
  syncMergedFields();
  syncComputedFields();
  pruneFieldSettingFields();
  previewRows.value = [];
  previewColumns.value = [];
  previewTotal.value = 0;
  previewDateInfo.value = null;
  chartDataRows.value = [];
  chartDataLoading.value = false;
  chartQuerySeq++;
  nextTick(() => { setTimeout(refreshPreview, 100); });
}

function selectStep(index: number) {
  persistCurrentChartFilters();
  currentStepIndex.value = index;
}

function addYField() {
  if (!currentStep.value || currentStep.value.stepType !== 'chart') return;
  stepConfig.value.chart.roles.measures.push(createMeasure(''));
}

function conditionHasValue(condition: FilterCondition): boolean {
  if (Array.isArray(condition.value)) return condition.value.length > 0 && condition.value.every((item) => item !== undefined && item !== null && item !== '');
  return condition.value !== undefined && condition.value !== null && condition.value !== '';
}

function filterOperatorOptions(fieldCode?: string) {
  const kind = fieldCode ? getFieldKind(fieldCode) : 'string';
  if (kind === 'date') {
    return [
      { value: 'between', label: '介于' },
      { value: 'eq', label: '等于' },
      { value: 'gte', label: '晚于等于' },
      { value: 'lte', label: '早于等于' },
    ];
  }
  if (kind === 'number') {
    return [
      { value: 'eq', label: '等于' },
      { value: 'ne', label: '不等于' },
      { value: 'gt', label: '大于' },
      { value: 'gte', label: '大于等于' },
      { value: 'lt', label: '小于' },
      { value: 'lte', label: '小于等于' },
      { value: 'between', label: '区间' },
      { value: 'in', label: '多值' },
    ];
  }
  return [
    { value: 'contains', label: '包含' },
    { value: 'eq', label: '等于' },
    { value: 'ne', label: '不等于' },
    { value: 'in', label: '多值' },
  ];
}

function onFilterFieldChange(condition: FilterCondition) {
  const kind = getFieldKind(condition.field);
  condition.operator = kind === 'date' ? 'between' : kind === 'string' ? 'contains' : 'eq';
  condition.value = kind === 'date' && condition.operator === 'between' ? [] : '';
}

function addFilterCondition(field = '') {
  const cfg = stepConfig.value.filter;
  if (!cfg.conditions) cfg.conditions = [];
  const kind = field ? getFieldKind(field) : 'string';
  cfg.conditions.push({
    field,
    operator: kind === 'date' ? 'between' : kind === 'string' ? 'contains' : 'eq',
    value: kind === 'date' ? [] : '',
  });
}

function removeFilterCondition(index: number) {
  stepConfig.value.filter.conditions.splice(index, 1);
  refreshPreview();
}

function fillFilterField(code: string) {
  const cfg = stepConfig.value.filter;
  let target = cfg.conditions.find((condition) => !condition.field);
  if (!target) {
    addFilterCondition(code);
    return;
  }
  target.field = code;
  onFilterFieldChange(target);
}

function applyCurrentFilter() {
  refreshPreview();
}

function clearFilterConditions() {
  stepConfig.value.filter.conditions = [];
  refreshPreview();
}

function addGroupField(field: string) {
  const cfg = stepConfig.value.groupBy;
  if (!cfg.groupFields.some((item) => groupFieldCode(item) === field)) {
    const granularity = defaultGroupFieldGranularity(field);
    cfg.groupFields.push(granularity === 'none' ? field : { field, alias: field, granularity });
  }
  refreshPreview();
}

function handleGroupFieldSelect(field: string) {
  addGroupField(field);
}

function removeGroupField(field: string) {
  const cfg = stepConfig.value.groupBy;
  cfg.groupFields = cfg.groupFields.filter((item) => groupFieldCode(item) !== field);
  refreshPreview();
}

function addGroupAggregation(field = '') {
  const cfg = stepConfig.value.groupBy as StepConfig['groupBy'];
  if (!cfg.aggregations) cfg.aggregations = [];
  cfg.aggregations.push({ field, method: 'SUM', alias: field ? field + '求和' : '' });
}

function removeGroupAggregation(index: number) {
  const cfg = stepConfig.value.groupBy as StepConfig['groupBy'];
  cfg.aggregations.splice(index, 1);
  refreshPreview();
}

function onGroupAggregationFieldChange(item: GroupAggregation) {
  if (!item.alias && item.field) item.alias = item.field + aggregationLabel(item.method);
}

function aggregationLabel(method: string): string {
  const map: Record<string, string> = { SUM: '求和', AVG: '平均', MAX: '最大值', MIN: '最小值', COUNT: '计数' };
  return map[method] || method;
}

function applyGroupByConfig() {
  refreshPreview();
}

function addTimeCompareMeasure(field = '') {
  const cfg = stepConfig.value.timeCompare;
  cfg.measureFields.push({ field, alias: field });
}

function removeTimeCompareMeasure(index: number) {
  const cfg = stepConfig.value.timeCompare;
  cfg.measureFields.splice(index, 1);
  refreshPreview();
}

function onTimeCompareMeasureFieldChange(item: TimeCompareMeasure) {
  if (!item.alias && item.field) item.alias = item.field;
}

function applyTimeCompareConfig() {
  refreshPreview();
}

const mergeModalVisible = ref(false);
const mergeWizardStage = ref<'pick' | 'configure'>('configure');
const mergePickMode = ref<'leftRight' | 'upDown'>('leftRight');
const mergePickSourceType = ref<'table' | 'node'>('table');
const mergePickDatasetId = ref('');
const mergePickTableName = ref('');
const mergePickInputNodeId = ref('');
const mergePickFieldSearch = ref('');
const mergePickFieldCodes = ref<string[]>([]);
const mergePickPreviewLoading = ref(false);
const mergePickPreviewRows = ref<any[]>([]);
const mergePickPreviewFields = ref<FieldOption[]>([]);
const mergePickPreviewDateInfo = ref<{ field?: string; value?: string } | null>(null);
const mergeActiveRelationIndex = ref(0);

function createMergeCondition(): MergeCondition {
  return { leftField: '', rightField: '', operator: '=', leftTransform: 'none', rightTransform: 'none' };
}

function createMergeRelation(partial: Partial<MergeRelation> = {}): MergeRelation {
  const mergeMode = partial.mergeMode || 'leftRight';
  const rightSourceType = partial.rightSourceType || (partial.rightInputNodeId ? 'node' : 'table');
  return {
    leftInputNodeId: partial.leftInputNodeId || '',
    rightInputNodeId: partial.rightInputNodeId || '',
    rightSourceType,
    rightTableName: partial.rightTableName || '',
    rightDatasetId: rightSourceType === 'node' ? '' : (partial.rightDatasetId || datasetId.value),
    joinType: partial.joinType || 'LEFT',
    cardinality: partial.cardinality || 'many_to_one',
    conditions: mergeMode === 'upDown' ? (partial.conditions || []) : (partial.conditions?.length ? partial.conditions : [createMergeCondition()]),
    selectedFields: partial.selectedFields || [],
    mergeMode,
  };
}

function getMergeConfig(): StepConfig['dataMerge'] {
  if (!currentStep.value || currentStep.value.stepType !== 'dataMerge') return { relations: [] };
  const normalized = normalizeMergeConfig(currentStep.value.config as any);
  currentStep.value.config = normalized as any;
  return normalized;
}

function readMergeConfig(): StepConfig['dataMerge'] {
  if (!currentStep.value || currentStep.value.stepType !== 'dataMerge') return { relations: [] };
  return normalizeMergeConfig(currentStep.value.config as any);
}

function openMergeModal() {
  if (!currentStep.value || currentStep.value.stepType !== 'dataMerge') return;
  loadMergeDatasets();
  const cfg = getMergeConfig();
  if (cfg.relations.length === 0) {
    openMergePicker();
  } else {
    mergeWizardStage.value = 'configure';
    mergeActiveRelationIndex.value = Math.min(mergeActiveRelationIndex.value, cfg.relations.length - 1);
    const active = cfg.relations[mergeActiveRelationIndex.value];
    mergePickMode.value = active?.mergeMode || 'leftRight';
    loadMergeDatasetMeta(active.rightDatasetId || datasetId.value);
  }
  mergeModalVisible.value = true;
}

async function loadMergeDatasets() {
  if (mergeDatasetList.value.length > 0 || mergeDatasetLoading.value) return;
  mergeDatasetLoading.value = true;
  try {
    const result = await listDatasets('', undefined, 1, 100, 'active');
    mergeDatasetList.value = result.list || [];
  } catch {
    mergeDatasetList.value = datasetId.value ? [{ id: datasetId.value, datasetName: '当前数据集' }] : [];
  } finally {
    mergeDatasetLoading.value = false;
  }
}

async function loadMergeDatasetMeta(dsId?: string) {
  const key = dsId ? String(dsId) : '';
  if (!key || mergeDatasetMeta.value[key]) return;
  try {
    const fields = mapDatasetFields(await getDatasetFields(key));
    let tables = extractTableNames(fields);
    if (tables.length === 0) {
      const preview = await getDatasetPreview(key).catch(() => null);
      tables = Array.isArray(preview?.tables) ? preview.tables : [];
    }
    mergeDatasetMeta.value = {
      ...mergeDatasetMeta.value,
      [key]: { tables, fields },
    };
  } catch {
    delete mergeDatasetMeta.value[key];
  }
}

function onMergeRightDatasetChange(relation: MergeRelation, value?: string | number) {
  if (value !== undefined && value !== null) relation.rightDatasetId = String(value);
  relation.rightSourceType = 'table';
  relation.rightInputNodeId = '';
  relation.rightTableName = '';
  resetMergeRelationFields(relation);
  loadMergeDatasetMeta(relation.rightDatasetId || datasetId.value);
}

function onMergeRightTableChange(relation: MergeRelation, value?: string) {
  if (value !== undefined && value !== null) relation.rightTableName = value;
  relation.rightSourceType = 'table';
  relation.rightInputNodeId = '';
  relation.rightDatasetId = relation.rightDatasetId || datasetId.value;
  resetMergeRelationFields(relation);
  loadMergeDatasetMeta(relation.rightDatasetId);
}

function selectMergeRelation(index: number) {
  mergeActiveRelationIndex.value = index;
  const relation = stepConfig.value.dataMerge.relations[index];
  mergePickMode.value = relation?.mergeMode || 'leftRight';
  if (relation?.rightDatasetId) loadMergeDatasetMeta(relation.rightDatasetId);
}

function resetMergePicker(defaultDatasetId = datasetId.value, defaultMode: 'leftRight' | 'upDown' = 'leftRight') {
  mergePickMode.value = defaultMode;
  mergePickSourceType.value = 'table';
  mergePickDatasetId.value = defaultDatasetId ? String(defaultDatasetId) : '';
  mergePickTableName.value = '';
  mergePickInputNodeId.value = '';
  mergePickFieldSearch.value = '';
  mergePickFieldCodes.value = [];
  mergePickPreviewRows.value = [];
  mergePickPreviewFields.value = [];
  mergePickPreviewDateInfo.value = null;
}

function openMergePicker() {
  const activeMode = stepConfig.value.dataMerge.relations[mergeActiveRelationIndex.value]?.mergeMode || 'leftRight';
  resetMergePicker(datasetId.value, activeMode);
  mergeWizardStage.value = 'pick';
  loadMergeDatasets();
  if (mergePickDatasetId.value) loadMergeDatasetMeta(mergePickDatasetId.value);
}

function mergeRightSourceType(relation: MergeRelation): 'table' | 'node' {
  return relation.rightInputNodeId || relation.rightSourceType === 'node' ? 'node' : 'table';
}

function mergeRightInputOptions(_relationIndex = 0) {
  return currentStep.value ? stepInputOptions(currentStepIndex.value) : [];
}

const mergePickInputOptions = computed(() =>
  currentStep.value ? stepInputOptions(currentStepIndex.value) : [],
);

const mergePickPreviewTitle = computed(() => {
  if (mergePickSourceType.value === 'node') {
    return mergePickInputNodeId.value ? getInputNodeLabel(mergePickInputNodeId.value) : '未选择上游结果';
  }
  return mergePickTableName.value || '未选择数据表';
});

const mergePickPreviewEmptyText = computed(() => {
  if (mergePickPreviewLoading.value) return '正在加载预览...';
  if (mergePickSourceType.value === 'node') {
    return mergePickInputNodeId.value
      ? '上游结果字段已加载，保存后刷新主预览查看数据'
      : '请选择上游结果查看字段';
  }
  return '请选择左侧数据表查看预览';
});

function getMergeRightSourceLabel(relation: MergeRelation): string {
  if (relation.rightInputNodeId) return getInputNodeLabel(relation.rightInputNodeId);
  return relation.rightTableName || '待选择关联表';
}

function resetMergeRelationFields(relation: MergeRelation) {
  relation.conditions = relation.mergeMode === 'upDown' ? [] : [createMergeCondition()];
  relation.selectedFields = [];
}

function onMergeRightSourceTypeChange(relation: MergeRelation, value?: string) {
  const nextType = value === 'node' ? 'node' : 'table';
  relation.rightSourceType = nextType;
  relation.rightInputNodeId = '';
  relation.rightTableName = '';
  relation.rightDatasetId = nextType === 'table' ? (relation.rightDatasetId || datasetId.value) : '';
  resetMergeRelationFields(relation);
}

function onMergeRightInputNodeChange(relation: MergeRelation, value?: string) {
  relation.rightSourceType = 'node';
  relation.rightInputNodeId = value || '';
  relation.rightDatasetId = '';
  relation.rightTableName = value ? getInputNodeLabel(value) : '';
  resetMergeRelationFields(relation);
}

function resetMergePickPreviewState() {
  mergePickFieldCodes.value = [];
  mergePickPreviewRows.value = [];
  mergePickPreviewFields.value = [];
  mergePickPreviewDateInfo.value = null;
}

function loadMergePickNodeFields() {
  if (!mergePickInputNodeId.value) {
    resetMergePickPreviewState();
    return;
  }
  const fields = fieldsForMergePickInputNode(mergePickInputNodeId.value);
  mergePickPreviewFields.value = fields;
  mergePickFieldCodes.value = fields.map((field) => field.code);
  mergePickPreviewRows.value = [];
  mergePickPreviewDateInfo.value = null;
}

function onMergePickSourceTypeChange(value?: string) {
  const nextType = value === 'node' ? 'node' : 'table';
  mergePickSourceType.value = nextType;
  resetMergePickPreviewState();
  if (nextType === 'node') {
    mergePickDatasetId.value = '';
    mergePickTableName.value = '';
    if (!mergePickInputNodeId.value && mergePickInputOptions.value.length > 0) {
      mergePickInputNodeId.value = mergePickInputOptions.value[0].value;
    }
    loadMergePickNodeFields();
  } else {
    mergePickInputNodeId.value = '';
    mergePickDatasetId.value = datasetId.value ? String(datasetId.value) : '';
    if (mergePickDatasetId.value) loadMergeDatasetMeta(mergePickDatasetId.value);
  }
}

function onMergePickInputNodeChange(value?: string) {
  mergePickInputNodeId.value = value || '';
  loadMergePickNodeFields();
}

async function onMergePickDatasetChange(value?: string | number) {
  mergePickDatasetId.value = value !== undefined && value !== null ? String(value) : '';
  mergePickTableName.value = '';
  resetMergePickPreviewState();
  if (mergePickDatasetId.value) {
    await loadMergeDatasetMeta(mergePickDatasetId.value);
    const tables = mergeTablesForDataset(mergePickDatasetId.value);
    if (tables.length === 1) {
      mergePickTableName.value = tables[0];
      await loadMergePickPreview();
    }
  }
}

async function onMergePickTableChange(value?: string) {
  mergePickTableName.value = value || '';
  mergePickFieldCodes.value = [];
  mergePickPreviewDateInfo.value = null;
  await loadMergePickPreview();
}

const filteredMergePickPreviewFields = computed(() => {
  const kw = mergePickFieldSearch.value.trim().toLowerCase();
  if (!kw) return mergePickPreviewFields.value;
  return mergePickPreviewFields.value.filter((field) =>
    field.code.toLowerCase().includes(kw) || field.name.toLowerCase().includes(kw)
  );
});

const mergePickPreviewColumns = computed(() => {
  return mergePickPreviewFields.value
    .filter((field) => mergePickFieldCodes.value.includes(field.code))
    .slice(0, 12)
    .map((field) => ({
      title: field.name || field.code,
      key: field.code,
      dataIndex: field.code,
      width: 160,
      customRender: ({ record }: { record: any }) => formatMergePreviewCell(record, field),
    }));
});

function formatMergePreviewCell(record: any, field: FieldOption): string {
  return formatFieldValue(record[field.code], {
    type: field.type,
    displayFormat: field.displayFormat,
    numberFormat: field.numberFormat,
  });
}

async function loadMergePickPreview() {
  if (mergePickSourceType.value === 'node') {
    loadMergePickNodeFields();
    return;
  }
  if (!mergePickDatasetId.value || !mergePickTableName.value) return;
  mergePickPreviewLoading.value = true;
  try {
    await loadMergeDatasetMeta(mergePickDatasetId.value);
    const preview = await getDatasetPreview(mergePickDatasetId.value, mergePickTableName.value, {
      previewMode: 'latestDate',
      pageNo: 1,
      pageSize: 100,
    });
    let fields = mapDatasetFields(preview.fields || [])
      .filter((field) => !field.sourceTableName || field.sourceTableName === mergePickTableName.value);
    if (fields.length === 0) {
      fields = fieldsForDatasetTable(mergePickDatasetId.value, mergePickTableName.value);
    }
    if (fields.length === 0 && preview.rows?.length) {
      fields = Object.keys(preview.rows[0]).map((key) => ({
        code: key,
        name: key,
        type: normalizeFieldType(typeof preview.rows[0][key]),
        sourceTableName: mergePickTableName.value,
      }));
    }
    mergePickPreviewFields.value = fields;
    mergePickPreviewRows.value = (preview.rows || []).map((row: any, index: number) => ({ ...row, __idx: index }));
    mergePickPreviewDateInfo.value = preview.previewDate || null;
    mergePickFieldCodes.value = fields.map((field) => field.code);
  } catch (e: any) {
    mergePickPreviewFields.value = [];
    mergePickPreviewRows.value = [];
    mergePickFieldCodes.value = [];
    mergePickPreviewDateInfo.value = null;
    message.error(e?.message || '关联表预览加载失败');
  } finally {
    mergePickPreviewLoading.value = false;
  }
}

function toggleAllMergePickFields(event: any) {
  mergePickFieldCodes.value = event?.target?.checked
    ? mergePickPreviewFields.value.map((field) => field.code)
    : [];
}

function createUpDownSelectedFields(rightFields: FieldOption[]): MergeSelectedField[] {
  const leftFields = mergeLeftFieldsForCurrentStep();
  const leftMap = new Map(leftFields.map((field) => [field.code, field]));
  const rightMap = new Map(rightFields.map((field) => [field.code, field]));
  const picked = mergePickFieldCodes.value.length > 0
    ? mergePickFieldCodes.value
    : rightFields.map((field) => field.code);
  const aliases = [...new Set([
    ...leftFields.map((field) => field.code),
    ...picked,
  ].filter(Boolean))];
  return aliases.map((alias) => {
    const leftField = leftMap.get(alias);
    const rightField = rightMap.get(alias);
    const type = resolveUpDownFieldType(leftField?.type, rightField?.type);
    return {
      field: rightField?.code || alias,
      alias,
      type,
      leftField: leftField?.code || '',
      rightField: rightField?.code || '',
    };
  });
}

function resolveUpDownFieldType(leftType?: string | null, rightType?: string | null): string {
  const types = [leftType, rightType].map((type) => String(type || '').toLowerCase()).filter(Boolean);
  if (types.length === 0) return 'string';
  if (types.some((type) => ['string', 'text', 'varchar', 'char'].some((keyword) => type.includes(keyword)))) return 'string';
  if (types.every((type) => ['number', 'numeric', 'decimal', 'integer', 'int', 'bigint', 'float', 'double'].some((keyword) => type.includes(keyword)))) return 'number';
  if (types.every((type) => type.includes('date') || type.includes('time'))) return 'date';
  if (types.every((type) => type.includes('bool'))) return 'boolean';
  return 'string';
}

async function confirmMergePickedTable() {
  const isNodeSource = mergePickSourceType.value === 'node';
  if (isNodeSource) {
    if (!mergePickInputNodeId.value) {
      message.warning('请选择要合并的上游结果');
      return;
    }
  } else if (!mergePickDatasetId.value || !mergePickTableName.value) {
    message.warning('请选择要合并的数据集和数据表');
    return;
  }
  if (mergePickFieldCodes.value.length === 0) {
    message.warning('请选择至少一个输出字段');
    return;
  }
  if (isNodeSource) {
    loadMergePickNodeFields();
  } else {
    await loadMergeDatasetMeta(mergePickDatasetId.value);
  }
  const rightFields = isNodeSource
    ? fieldsForMergePickInputNode(mergePickInputNodeId.value)
    : fieldsForDatasetTable(mergePickDatasetId.value, mergePickTableName.value);
  if (rightFields.length === 0) {
    message.warning(isNodeSource ? '所选上游结果没有可用字段' : '所选数据表没有可用字段');
    return;
  }
  const usedAliases: string[] = [];
  const selectedFields = mergePickMode.value === 'upDown'
    ? createUpDownSelectedFields(rightFields)
    : mergePickFieldCodes.value.map((fieldCode) => {
      const field = rightFields.find((item) => item.code === fieldCode);
      const alias = getSafeMergeAlias(fieldCode, usedAliases);
      usedAliases.push(alias);
      return {
        field: fieldCode,
        alias,
        type: field?.type || 'string',
      };
    });
  const cfg = getMergeConfig();
  cfg.relations.push(createMergeRelation({
    leftInputNodeId: defaultInputNodeIdForStep(currentStep.value || undefined),
    rightSourceType: isNodeSource ? 'node' : 'table',
    rightInputNodeId: isNodeSource ? mergePickInputNodeId.value : '',
    rightDatasetId: isNodeSource ? '' : mergePickDatasetId.value,
    rightTableName: isNodeSource ? getInputNodeLabel(mergePickInputNodeId.value) : mergePickTableName.value,
    selectedFields,
    conditions: mergePickMode.value === 'upDown' ? [] : [createMergeCondition()],
    mergeMode: mergePickMode.value,
  }));
  currentStep.value!.config = cfg as any;
  mergeActiveRelationIndex.value = cfg.relations.length - 1;
  syncMergedFields();
  if (mergePickMode.value === 'upDown') {
    mergeModalVisible.value = false;
    refreshPreview();
  } else {
    mergeWizardStage.value = 'configure';
  }
}

async function handleMergeModalOk() {
  if (mergeWizardStage.value === 'pick') {
    await confirmMergePickedTable();
    return;
  }
  confirmMergeConfig();
}

function addMergeCondition(relation: MergeRelation) {
  relation.conditions.push(createMergeCondition());
}

function removeMergeCondition(relation: MergeRelation, index: number) {
  relation.conditions.splice(index, 1);
  if (relation.conditions.length === 0) addMergeCondition(relation);
}

function addMergeSelectedField(relation: MergeRelation, field = '') {
  if (!relation.selectedFields) relation.selectedFields = [];
  if (field && relation.selectedFields.some((item) => item.field === field)) return;
  const option = rightTableFields(relation).find((item) => item.code === field);
  const existingAliases = relation.selectedFields.map((item) => item.alias || item.field);
  relation.selectedFields.push({ field, alias: field ? getSafeMergeAlias(field, existingAliases) : '', type: normalizeFieldType(option?.type || 'string') });
}

function getMergeSelectedSourceCode(relation: MergeRelation, selected: MergeSelectedField): string {
  return relation.mergeMode === 'upDown'
    ? String(selected.rightField || selected.field || '').trim()
    : String(selected.field || '').trim();
}

function resolveMergeSelectedSourceField(
  relation: MergeRelation,
  selected: MergeSelectedField,
  scopedSteps?: ProcessingStep[],
): FieldOption | undefined {
  const sourceCode = getMergeSelectedSourceCode(relation, selected);
  if (!sourceCode) return undefined;
  const fields = scopedSteps ? rightTableFields(relation, scopedSteps) : rightTableFields(relation);
  return fields.find((field) => field.code === sourceCode);
}

function resolveMergeSelectedType(
  relation: MergeRelation,
  selected: MergeSelectedField,
  scopedSteps?: ProcessingStep[],
): string {
  const sourceField = resolveMergeSelectedSourceField(relation, selected, scopedSteps);
  return normalizeFieldType(sourceField?.type || selected.type || 'string');
}

function onMergeSelectedFieldChange(relation: MergeRelation, selected: MergeSelectedField, value: unknown) {
  selected.field = String(value || '').trim();
  selected.type = resolveMergeSelectedType(relation, selected);
  if (!selected.alias && selected.field) {
    const existingAliases = (relation.selectedFields || [])
      .filter((item) => item !== selected)
      .map((item) => item.alias || item.field);
    selected.alias = getSafeMergeAlias(selected.field, existingAliases);
  }
}

function onMergeUpDownRightFieldChange(relation: MergeRelation, selected: MergeSelectedField, value: unknown) {
  selected.rightField = String(value || '').trim();
  selected.field = selected.rightField || selected.field || '';
  selected.type = resolveMergeSelectedType(relation, selected);
}

function removeMergeSelectedField(relation: MergeRelation, index: number) {
  relation.selectedFields?.splice(index, 1);
}

function removeMergeRelation(index: number) {
  const cfg = getMergeConfig();
  if (index < 0 || index >= cfg.relations.length) return;
  const relationName = getMergeRightSourceLabel(cfg.relations[index]);
  Modal.confirm({
    title: '删除关联关系',
    content: '确认删除“' + relationName + '”这条关联关系吗？删除后会重新生成当前步骤预览，并同步清理这条关系带入的字段。',
    okText: '确认删除',
    cancelText: '取消',
    okType: 'danger',
    onOk: () => {
      cfg.relations.splice(index, 1);
      currentStep.value!.config = cfg as any;
      mergeActiveRelationIndex.value = Math.max(0, Math.min(mergeActiveRelationIndex.value, cfg.relations.length - 1));
      syncMergedFields();
      refreshPreview();
    },
  });
}

function getSafeMergeAlias(field: string, extraExisting: string[] = []) {
  const existing = new Set([
    ...availableFields.value.map((item) => item.code),
    ...extraExisting.filter(Boolean),
  ]);
  if (!existing.has(field)) return field;
  let index = 1;
  let alias = field + '_关联';
  while (existing.has(alias)) {
    index += 1;
    alias = field + '_关联' + index;
  }
  return alias;
}

function confirmMergeConfig() {
  const validation = validateMergeConfig(stepConfig.value.dataMerge);
  if (!validation.valid) {
    message.warning(validation.message);
    return;
  }
  syncMergedFields();
  mergeModalVisible.value = false;
  refreshPreview();
}

function validateMergeConfig(config: StepConfig['dataMerge']): { valid: boolean; message: string } {
  if (!config.relations || config.relations.length === 0) {
    return { valid: false, message: '请至少添加一个关联关系' };
  }
  for (const [index, relation] of config.relations.entries()) {
    const label = '第 ' + (index + 1) + ' 个关联关系';
    if (relation.rightInputNodeId) {
      if (!mergeRightInputOptions(index).some((option) => option.value === relation.rightInputNodeId)) {
        return { valid: false, message: label + ' 选择的上游结果不存在，请重新选择' };
      }
    } else if (!relation.rightDatasetId || !relation.rightTableName) {
      return { valid: false, message: label + ' 未选择关联数据集或关联表' };
    }
    if (!(relation.selectedFields || []).some((field) => field.field)) {
      return { valid: false, message: label + ' 至少选择一个输出字段' };
    }
    if (relation.mergeMode !== 'upDown') {
      const validConditions = (relation.conditions || []).filter((condition) => condition.leftField && condition.rightField);
      if (validConditions.length === 0) {
        return { valid: false, message: label + ' 至少需要一个完整 Join Key' };
      }
    }
  }
  return { valid: true, message: '' };
}

function syncMergedFields() {
  availableFields.value = availableFields.value.filter((field) => field.origin !== 'merged');
  const mergedFieldCodes: string[] = [];
  for (const step of steps.value) {
    if (step.stepType !== 'dataMerge') continue;
    const cfg = normalizeMergeConfig(step.config as any);
    step.config = cfg;
    const stepIndex = steps.value.findIndex((item) => item.stepId === step.stepId);
    const scopedSteps = stepIndex >= 0 ? steps.value.slice(0, stepIndex) : previousStepsForStep(currentStep.value || undefined);
    cfg.relations.forEach((rel, index) => {
      for (const selected of rel.selectedFields || []) {
        if (!selected.field && !selected.rightField) continue;
        const alias = selected.alias || selected.field;
        const sourceField = resolveMergeSelectedSourceField(rel, selected, scopedSteps);
        const resolvedType = normalizeFieldType(sourceField?.type || selected.type || 'string');
        selected.type = resolvedType;
        if (availableFields.value.some((field) => field.code === alias)) continue;
        availableFields.value.push({
          code: alias,
          name: alias,
          type: resolvedType,
          sourceTableName: rel.rightInputNodeId ? getInputNodeLabel(rel.rightInputNodeId) : rel.rightTableName,
          origin: 'merged',
          sourceRelationIndex: index,
          displayFormat: sourceField?.displayFormat || defaultFieldFormat(resolvedType),
          numberFormat: sourceField?.numberFormat || defaultNumberFormat(resolvedType),
        });
        mergedFieldCodes.push(alias);
      }
    });
  }
  syncComputedFields();
  syncMergedFieldVisibility(mergedFieldCodes);
  refreshPreviewFieldMetaCache();
}

function ensureFieldSettingStepConfig(): StepConfig['fieldSetting'] | null {
  const fieldSettingStep = steps.value.find((step) => step.stepType === 'fieldSetting');
  if (!fieldSettingStep) return null;
  const cfg = fieldSettingStep.config as StepConfig['fieldSetting'];
  if (!cfg.visibleFields) cfg.visibleFields = [];
  if (!cfg.fieldAliases) cfg.fieldAliases = {};
  if (!cfg.fieldTypes) cfg.fieldTypes = {};
  if (!cfg.fieldFormats) cfg.fieldFormats = {};
  if (cfg.autoSelectNewFields === undefined) cfg.autoSelectNewFields = true;
  if (cfg.visibleFieldsInitialized === undefined) cfg.visibleFieldsInitialized = cfg.visibleFields.length > 0;
  return cfg;
}

function syncMergedFieldVisibility(fieldCodes: string[]) {
  const uniqueCodes = [...new Set(fieldCodes.filter(Boolean))];
  if (uniqueCodes.length === 0) return;
  const cfg = ensureFieldSettingStepConfig();
  if (!cfg) {
    previewVisibleCols.value = [];
    return;
  }
  for (const code of uniqueCodes) {
    const field = availableFields.value.find((item) => item.code === code);
    if (field) {
      cfg.fieldTypes![code] = field.type;
      const format = field.displayFormat || field.numberFormat || '';
      if (format) cfg.fieldFormats![code] = cfg.fieldFormats![code] || format;
    }
  }
  if (cfg.autoSelectNewFields !== false) {
    if (!cfg.visibleFieldsInitialized) {
      cfg.visibleFields = availableFields.value.map((field) => field.code);
      cfg.visibleFieldsInitialized = true;
    }
    for (const code of uniqueCodes) {
      if (!cfg.visibleFields.includes(code)) cfg.visibleFields.push(code);
    }
    previewVisibleCols.value = [...cfg.visibleFields];
  }
}

function sortPipelineSteps() {
  const currentId = currentStep.value?.stepId;
  steps.value = [
    ...steps.value.filter((step) => step.stepType !== 'chart'),
    ...steps.value.filter((step) => step.stepType === 'chart'),
  ];
  if (currentId) {
    const nextIndex = steps.value.findIndex((step) => step.stepId === currentId);
    if (nextIndex >= 0) currentStepIndex.value = nextIndex;
  }
}

// ===== 计算字段 SQL 编辑器增强 =====
const validateLoading = ref(false);
const validateResult = ref<{ valid: boolean; sampleValue: any; error: string | null } | null>(null);

const sqlFunctions = [
  { name: 'SUM()', template: 'SUM()' },
  { name: 'AVG()', template: 'AVG()' },
  { name: 'COUNT()', template: 'COUNT()' },
  { name: 'COALESCE(…,0)', template: 'COALESCE(, 0)' },
  { name: 'CAST(… AS …)', template: 'CAST( AS )' },
  { name: 'CASE WHEN', template: 'CASE WHEN  THEN  ELSE  END' },
  { name: 'ROUND(…,2)', template: 'ROUND(, 2)' },
];

const exprTextareaRef = ref<any>(null);

function getTextareaCursor(): { start: number; end: number } {
  const el = exprTextareaRef.value?.$el?.querySelector?.('textarea')
    || exprTextareaRef.value?.resizableTextArea?.textArea
    || exprTextareaRef.value?.$el;
  if (el) {
    return { start: el.selectionStart ?? 0, end: el.selectionEnd ?? 0 };
  }
  return { start: 0, end: 0 };
}

function insertSqlFn(template: string) {
  if (!currentStep.value || currentStep.value.stepType !== 'computedField') return;
  const cfg = currentStep.value.config as StepConfig['computedField'];
  const pos = getTextareaCursor();
  const expr = cfg.expression || '';
  cfg.expression = expr.substring(0, pos.start) + ' ' + template + ' ' + expr.substring(pos.end);
}

function insertAtCursor(op: string) {
  if (!currentStep.value || currentStep.value.stepType !== 'computedField') return;
  const cfg = currentStep.value.config as StepConfig['computedField'];
  const pos = getTextareaCursor();
  const expr = cfg.expression || '';
  cfg.expression = expr.substring(0, pos.start) + ' ' + op + ' ' + expr.substring(pos.end);
}

function insertField(fieldCode: string) {
  if (!currentStep.value || currentStep.value.stepType !== 'computedField') return;
  if (!fieldCode) return;
  const cfg = currentStep.value.config as StepConfig['computedField'];
  const pos = getTextareaCursor();
  const expr = cfg.expression || '';
  cfg.expression = expr.substring(0, pos.start) + '`' + fieldCode + '`' + expr.substring(pos.end);
}

// ===== 图表步骤字段列表面板 =====
const chartFieldSearch = ref('');
const filteredChartFields = computed(() => {
  if (!chartFieldSearch.value) return availableFields.value;
  const kw = chartFieldSearch.value.toLowerCase();
  return availableFields.value.filter((f: any) =>
    f.code.toLowerCase().includes(kw) || f.name.toLowerCase().includes(kw)
  );
});

function insertFieldToChart(fieldCode: string) {
  bindFieldToDefaultSlot(fieldCode);
}

async function validateComputedExpression() {
  if (!currentStep.value || currentStep.value.stepType !== 'computedField') return;
  const cfg = currentStep.value.config as StepConfig['computedField'];
  if (!cfg.expression || !cfg.expression.trim()) { validateResult.value = { valid: false, error: '表达式为空', sampleValue: null }; return; }
  if (cfg.expression.includes('""') || (/"[^"]+"/.test(cfg.expression) && !/`[^`]+`/.test(cfg.expression))) { validateResult.value = { valid: false, error: '表达式中存在空字段名(“”)，请检查并替换为实际字段', sampleValue: null }; return; }
  validateLoading.value = true;
  validateResult.value = null;
  try {
    const result = await post<any>('/api/admin/analysis-tables/' + tableId.value + '/validate-expression', {
      expression: cfg.expression,
      fieldName: cfg.fieldName,
      tableName: selectedTable.value,
      flowConfig: buildRuntimeFlowContext({ upToIndex: currentStepIndex.value - 1 }).flowConfig,
      inputNodeId: currentStep.value.inputNodeId || defaultInputNodeIdForStep(currentStep.value),
    });
    validateResult.value = result;
  } catch (e: any) {
    validateResult.value = { valid: false, error: e?.message || '验证失败', sampleValue: null };
  } finally {
    validateLoading.value = false;
  }
}

const addMergeRelation = () => {
  if (!currentStep.value || currentStep.value.stepType !== 'dataMerge') return;
  if (tableList.value.length === 0) loadTableList();
  openMergePicker();
};
const loadTableList = async () => {
  tableListLoading.value = true;
  try {
    const resp = await get<any>('/api/admin/analysis-tables/' + tableId.value + '/fields');
    tableList.value = resp.tables || [];
    ensurePrimarySourceNode();
  } catch { tableList.value = []; }
  finally { tableListLoading.value = false; }
};
const onTableChange = () => {
  if (!selectedTable.value) return;
  ensurePrimarySourceNode();
  // Reload fields filtered by the selected table
  const reload = datasetId.value ? loadFields(datasetId.value, selectedTable.value) : Promise.resolve();
  chartDataRows.value = [];
  chartDataLoading.value = false;
  chartQuerySeq++;
  // Trigger preview refresh
  reload.then(() => {
    syncMergedFields();
    nextTick(() => { setTimeout(refreshPreview, 100); });
  });
};

// ===== 计算字段弹窗 =====
const computedFieldModalVisible = ref(false);

function openComputedFieldModal() {
  syncMergedFields();
  syncComputedFields();
  refreshComputedFieldValidateFlowConfig();
  computedFieldModalVisible.value = true;
}

function handleComputedFieldConfirm(payload: { fieldName: string; expression: string }) {
  // Update the current step's config
  if (!currentStep.value || currentStep.value.stepType !== 'computedField') return;
  syncMergedFields();
  const cfg = currentStep.value.config as any;
  const oldFieldName = String(cfg.fieldName || '').trim();
  cfg.fieldName = payload.fieldName;
  cfg.expression = payload.expression;
  if (oldFieldName && oldFieldName !== payload.fieldName) {
    replaceFieldReferences(oldFieldName, payload.fieldName, currentStepIndex.value + 1);
  }
  computedFieldModalVisible.value = false;
  syncComputedFields();
  nextTick(() => { setTimeout(refreshPreview, 300); });
  message.success('计算字段已保存：' + payload.fieldName);
}

// ===== 数据预览刷新 =====
async function refreshPreview(options: { keepPage?: boolean } = {}) {
  if (!selectedTable.value) {
    message.warning('请先在右侧处理步骤中选择数据表');
    return;
  }
  if (!options.keepPage) {
    previewPageNo.value = 1;
    clearChartQueryCache();
  }
  const requestId = ++previewRequestSeq;
  previewRequestController.value?.abort();
  const controller = new AbortController();
  previewRequestController.value = controller;
  previewLoading.value = true;
  try {
    const body: any = {
      selectedTable: selectedTable.value,
      serverPaging: true,
      previewMode: 'latestDate',
      pageNo: previewPageNo.value,
      pageSize: previewPageSize.value,
    };
    const runtimeContext = buildRuntimeFlowContext({ upToIndex: currentStepIndex.value });
    body.flowConfig = runtimeContext.flowConfig;
    showRuntimeWarning(runtimeContext.skippedMessages);
    const result = await post<any>('/api/admin/analysis-tables/' + tableId.value + '/preview', body, {
      signal: controller.signal,
      suppressErrorMessage: true,
    });
    if (requestId !== previewRequestSeq) return;
    if (result.warning) {
      message.warning(result.warning);
    }

    // 为预览行添加行索引，用于 a-table row-key
    if (result.rows && result.rows.length > 0) {
      const rowOffset = ((result.pageNo || previewPageNo.value) - 1) * (result.pageSize || previewPageSize.value);
      previewRows.value = result.rows.map((r: any, i: number) => ({ ...r, __idx: rowOffset + i }));
    } else {
      previewRows.value = [];
    }
    previewTotal.value = result.total || 0;
    previewPageNo.value = result.pageNo || previewPageNo.value;
    previewPageSize.value = result.pageSize || previewPageSize.value;
    previewDateInfo.value = result.previewDate || null;
    previewSql.value = result.generatedSql || '';
    if (result.columns && result.columns.length > 0) {
      previewColumns.value = result.columns
        .filter((c: any) => c.key !== '__idx')
        .map((c: any) => ({ ...c, dataIndex: c.key || c.dataIndex }));
    } else if (previewRows.value.length > 0) {
      previewColumns.value = Object.keys(previewRows.value[0])
        .filter(k => k !== '__idx')
        .map(k => ({ key: k, dataIndex: k, title: k }));
    } else {
      previewColumns.value = [];
    }
    refreshPreviewFieldMetaCache();
  } catch (e: any) {
    if (isRequestCanceled(e) || requestId !== previewRequestSeq) return;
    message.error(e?.message || '预览失败');
    previewRows.value = [];
    previewColumns.value = [];
    previewDateInfo.value = null;
    refreshPreviewFieldMetaCache();
  } finally {
    if (previewRequestController.value === controller) previewRequestController.value = null;
    if (requestId === previewRequestSeq) {
      previewLoading.value = false;
      // 预览刷新后仅在图表步骤联动刷新图表数据
      refreshChartIfReady();
    }
  }
}

function stableChartQueryValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => stableChartQueryValue(item));
  if (!value || typeof value !== 'object') return value;
  const record = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(record)
      .sort()
      .map((key) => [key, stableChartQueryValue(record[key])]),
  );
}

function cloneChartRows(rows: any[]): any[] {
  return rows.map((row) => row && typeof row === 'object' && !Array.isArray(row) ? { ...row } : row);
}

function chartQueryCacheKey(payload: Record<string, unknown>): string {
  return JSON.stringify(stableChartQueryValue({
    tableId: tableId.value || '',
    stepId: currentStep.value?.stepId || '',
    payload,
  }));
}

function readChartQueryCache(cacheKey: string): any[] | null {
  const cached = chartQueryCache.get(cacheKey);
  if (!cached) return null;
  if (Date.now() - cached.cachedAt > chartQueryCacheTtlMs) {
    chartQueryCache.delete(cacheKey);
    return null;
  }
  return cloneChartRows(cached.rows);
}

function rememberChartQueryCache(cacheKey: string, rows: any[]) {
  chartQueryCache.set(cacheKey, { rows: cloneChartRows(rows), cachedAt: Date.now() });
  while (chartQueryCache.size > 24) {
    const oldestKey = chartQueryCache.keys().next().value;
    if (!oldestKey) break;
    chartQueryCache.delete(oldestKey);
  }
}

function clearChartQueryCache() {
  chartQueryCache.clear();
}

function cancelActiveChartQuery() {
  if (chartRequestController && !chartRequestController.signal.aborted) {
    chartRequestController.abort();
  }
  chartRequestController = null;
}

// ===== 图表数据查询（全量聚合） =====
async function fetchChartData() {
  if (!tableId.value || !currentStep.value || currentStep.value.stepType !== 'chart') {
    chartDataLoading.value = false;
    return;
  }
  const cfg = normalizeChartConfig(currentStep.value.config as any);
  const chartInputNodeId = currentStep.value.inputNodeId || defaultInputNodeIdForStep(currentStep.value);
  const scopedChartSteps = previousStepsForStep(currentStep.value);
  const chartInputFieldCodes = new Set(fieldsForInputNode(chartInputNodeId, scopedChartSteps).map((field) => field.code));
  const runtimeContext = buildRuntimeFlowContext();
  const activeFieldCodes = chartInputFieldCodes;
  showRuntimeWarning(runtimeContext.skippedMessages);
  const dimension = getChartDimension(cfg);
  const dimensionQuery = getChartDimensionQueryConfig(cfg);
  const measures = getChartMeasures(cfg);
  const tableFields = cfg.roles.tableFields || [];
  const ratioMeasures = measures.filter((measure) => isRatioMeasure(measure));
  const invalidRatioMeasures = ratioMeasures.filter((measure) => !measure.numeratorField || !measure.denominatorField);
  if (invalidRatioMeasures.length > 0) {
    chartQuerySeq++;
    chartDataRows.value = [];
    chartDataLoading.value = false;
    message.warning('比例指标需要选择分子字段和分母字段：' + invalidRatioMeasures.map((item) => getDisplayName(item.field)).join('、'));
    return;
  }
  const ratioMismatchWarnings = ratioMeasures
    .map((measure) => ratioMeasureWarning(measure))
    .filter((warning) => warning && !warning.includes('需要选择分子字段和分母字段'));
  if (ratioMismatchWarnings.length > 0) {
    message.warning([...new Set(ratioMismatchWarnings)].join(' '));
  }
  const requiredFields = getChartRequiredFields(cfg);
  const missingFields = requiredFields.filter((field) => !activeFieldCodes.has(field));
  if (missingFields.length > 0) {
    chartQuerySeq++;
    chartDataRows.value = [];
    chartDataLoading.value = false;
    message.warning('图表字段不在当前输入结果中：' + missingFields.map(getDisplayName).join('、') + '。请切换图表输入来源或重新选择字段。');
    return;
  }
  const activeFilters = normalizeChartFilters(chartFilters.value);
  const missingFilterFields = [...new Set(activeFilters.map((filter) => filter.field).filter((field) => !activeFieldCodes.has(field)))];
  if (missingFilterFields.length > 0) {
    chartQuerySeq++;
    chartDataRows.value = [];
    chartDataLoading.value = false;
    message.warning('图表筛选字段不在当前输入结果中：' + missingFilterFields.map(getDisplayName).join('、') + '。已停止查询，避免显示错误数据。');
    return;
  }
  if (cfg.chartType === 'table' && tableFields.length === 0) {
    chartDataRows.value = [];
    chartDataLoading.value = false;
    return;
  }
  if (['bar', 'line', 'horizontalBar', 'combo', 'pie'].includes(cfg.chartType) && (!dimension || measures.length === 0)) {
    chartDataRows.value = [];
    chartDataLoading.value = false;
    return;
  }
  if (['metricCard', 'gauge', 'gaugeFull'].includes(cfg.chartType) && measures.length === 0) {
    chartDataRows.value = [];
    chartDataLoading.value = false;
    return;
  }
  let seq = 0;
  let controller: AbortController | null = null;
  try {
    const payload: any = {
      tableName: selectedTable.value || undefined,
      fields: cfg.chartType === 'table' ? tableFields : undefined,
      dimensions: cfg.chartType === 'table' ? [] : (dimensionQuery ? [dimensionQuery] : []),
      measures: cfg.chartType === 'table' ? [] : measures.map((y: any) => ({ ...y, field: y.field, aggregation: y.aggregation || 'SUM', alias: y.alias || y.field })),
      flowConfig: runtimeContext.flowConfig,
      inputNodeId: chartInputNodeId,
      limit: 5000,
    };
    if (activeFilters.length > 0) {
      payload.filters = activeFilters;
    }
    let runtimeSort: { field: string; direction: string } | undefined;
    if (cfg.sortOrder && cfg.sortOrder !== 'none') {
      const sortField = cfg.chartType === 'table' ? (cfg.sortField || tableFields[0]) : (cfg.sortField || measures[0]?.field);
      if (cfg.sortField && !activeFieldCodes.has(cfg.sortField)) {
        cfg.sortField = '';
        cfg.sortOrder = 'none';
        currentStep.value.config = cfg as any;
      } else if (sortField && activeFieldCodes.has(sortField)) {
        runtimeSort = { field: sortField, direction: cfg.sortOrder };
      }
    }
    const queryPlan = buildChartQueryPlan(analysisRuntimeChartSpec.value, {
      filters: activeFilters,
      sort: runtimeSort,
    });
    if (queryPlan.orderBy.length > 0) {
      payload.orderBy = queryPlan.orderBy;
    }
    const cacheKey = chartQueryCacheKey(payload);
    const cachedRows = readChartQueryCache(cacheKey);
    if (cachedRows) {
      chartQuerySeq++;
      cancelActiveChartQuery();
      chartDataRows.value = cachedRows;
      chartDataLoading.value = false;
      return;
    }
    seq = ++chartQuerySeq;
    cancelActiveChartQuery();
    controller = new AbortController();
    chartRequestController = controller;
    chartDataLoading.value = true;
    const result = await post<any>('/api/admin/analysis-tables/' + tableId.value + '/query', payload, {
      signal: controller.signal,
      suppressErrorMessage: true,
    });
    if (seq !== chartQuerySeq) return;
    if (result.error) {
      message.error(result.error || '图表数据查询失败');
      return;
    }
    const rows = Array.isArray(result.rows) ? result.rows : [];
    chartDataRows.value = rows;
    rememberChartQueryCache(cacheKey, rows);
  } catch (e: any) {
    if (isRequestCanceled(e)) return;
    console.error('图表数据查询失败:', e);
    if (seq !== chartQuerySeq) return;
  } finally {
    if (chartRequestController === controller) chartRequestController = null;
    if (seq === chartQuerySeq) chartDataLoading.value = false;
  }
}

// ===== 复制 SQL =====
function copySql() {
  if (!previewSql.value) return;
  navigator.clipboard.writeText(previewSql.value).then(() => {
    message.success('SQL 已复制到剪贴板');
  }).catch(() => {
    message.error('复制失败');
  });
}

// ===== 保存分析表 =====
async function handleSave() {
  if (!tableId.value) return;
  saving.value = true;
  try {
    persistCurrentChartFilters();
  // Persist field aliases to fieldSetting step
  const fsIdx = steps.value.findIndex(s => s.stepType === 'fieldSetting');
  if (fsIdx >= 0) {
    const cfg = steps.value[fsIdx].config as StepConfig['fieldSetting'];
    steps.value[fsIdx].config = {
      ...cfg,
      fieldAliases: { ...fieldAliases.value },
      fieldTypes: Object.fromEntries(availableFields.value.map((field) => [field.code, field.type])),
      fieldFormats: {
        ...cfg.fieldFormats,
        ...Object.fromEntries(availableFields.value.map((field) => [field.code, field.displayFormat || field.numberFormat || '']).filter((item) => item[1])),
      },
      visibleFields: cfg.visibleFieldsInitialized ? cfg.visibleFields : availableFields.value.map((field) => field.code),
      visibleFieldsInitialized: cfg.visibleFieldsInitialized ?? true,
    };
  }
    steps.value.forEach((step) => {
      if (step.stepType === 'chart') {
        step.config = normalizeChartConfig(step.config as any) as any;
      } else if (step.stepType === 'filter') {
        step.config = normalizeFilterConfig(step.config as any) as any;
      } else if (step.stepType === 'groupBy') {
        step.config = normalizeGroupByConfig(step.config as any) as any;
      } else if (step.stepType === 'dataMerge') {
        step.config = normalizeMergeConfig(step.config as any) as any;
      }
    });
    sortPipelineSteps();
    syncMergedFields();
    await put('/api/admin/analysis-tables/' + tableId.value, {
      flowConfig: buildFlowConfigV2(),
      selectedTable: selectedTable.value,
    });
    message.success('保存成功');
  } catch (e: any) {
    message.error(e?.message || '保存失败');
  } finally {
    saving.value = false;
  }
}

// ===== 表格单元格格式化 =====
function formatCell(record: any, key: string): string {
  const val = record[key];
  const field = currentPreviewFieldMeta(key) || inferPreviewFieldMeta(key, val);
  const cfg = stepConfig.value.fieldSetting;
  const type = cfg.fieldTypes?.[key] || field?.type;
  const format = cfg.fieldFormats?.[key] || field?.displayFormat || field?.numberFormat || null;
  return formatFieldValue(val, {
    type,
    displayFormat: type === 'date' ? format : field?.displayFormat,
    numberFormat: type === 'number' ? format : field?.numberFormat,
  });
}




onMounted(async () => {
  if (!tableId.value) return;
  try {
    saving.value = true;
    const detail = await get<any>('/api/admin/analysis-tables/' + tableId.value);
    tableName.value = detail.tableName;
    datasetId.value = detail.datasetId;
    selectedTable.value = detail.selectedTable || '';
    ensurePrimarySourceNode();
    if (detail.datasetId) {
      await loadMergeDatasets();
      await loadTableList();
      // 恢复上次选中的表，若没有则默认选第一个
      if (!selectedTable.value && tableList.value.length > 0) {
        selectedTable.value = tableList.value[0];
      } else if (!selectedTable.value && tableList.value.length === 0) {
        message.warning('未检测到可用数据表，请先在数据中心同步数据');
      }
      // 按选中的表加载字段
      if (selectedTable.value) {
        await loadFields(detail.datasetId, selectedTable.value);
      } else {
        await loadFields(detail.datasetId);
      }
      loadPreviewCols();
    }
    if (detail.flowConfig) {
      const parsed = flowConfigToSteps(detail.flowConfig);
      for (const source of flowSources.value) {
        if (source.datasetId && source.datasetId !== datasetId.value) loadMergeDatasetMeta(source.datasetId);
      }
      steps.value = parsed;
      ensureUniqueProcessingStepIds(steps.value);
      // Migrate old chart xField/yFields to chart roles once.
      for (const step of steps.value) {
        if (step.stepType === 'chart') {
          step.config = normalizeChartConfig(step.config as any) as any;
        } else if (step.stepType === 'filter') {
          step.config = normalizeFilterConfig(step.config as any) as any;
        } else if (step.stepType === 'groupBy') {
          step.config = normalizeGroupByConfig(step.config as any) as any;
        } else if (step.stepType === 'dataMerge') {
          step.config = normalizeMergeConfig(step.config as any) as any;
        }
      }
      sortPipelineSteps();
      loadCurrentChartFilters();
      syncComputedFields();
      syncMergedFields();
      applyFieldSettingConfig();
      nextTick(() => { setTimeout(refreshPreview, 300); });
      // Restore field aliases from saved config
      const fsStep = steps.value.find(s => s.stepType === 'fieldSetting');
      if (fsStep && (fsStep.config as any).fieldAliases) {
        fieldAliases.value = { ...(fsStep.config as any).fieldAliases };
      }
    }
  } catch (e: any) { message.error(e?.message || '加载分析表失败'); }
  finally { saving.value = false; }
});




watch(currentStepIndex, () => {
  cancelActiveChartQuery();
  chartQuerySeq++;
  chartDataRows.value = [];
  chartDataLoading.value = false;
  if (currentStep.value?.stepType === 'chart') {
    loadCurrentChartFilters();
    refreshChartIfReady();
  } else if (currentStep.value) {
    if (currentStep.value.stepType === 'dataMerge' && normalizeMergeConfig(currentStep.value.config as any).relations.length === 0) {
      previewLoading.value = false;
      refreshPreviewFieldMetaCache();
      return;
    }
    refreshPreview();
  }
});

onBeforeUnmount(() => {
  analysisChartResizeObserver?.disconnect();
  analysisChartResizeObserver = null;
  previewRequestSeq++;
  previewRequestController.value?.abort();
  previewRequestController.value = null;
  cancelActiveChartQuery();
});
</script>


<style scoped>
.analysis-editor {
  --analysis-editor-page-background: #f5f7fb;
  --analysis-editor-panel-background: #ffffff;
  --analysis-editor-control-background: #f8fafc;
  --analysis-editor-border: #dbe5ef;
  --analysis-editor-inner-border: #e8eef5;
  --analysis-editor-list-background: #ffffff;
  --analysis-editor-selected-background: #eef4ff;
  --analysis-editor-row-hover-background: #f3f6fb;
  --analysis-editor-input-background: #ffffff;
  --analysis-editor-table-header-background: #f8fafc;
  --analysis-editor-accent: #2563eb;
  --analysis-editor-accent-soft: #eef4ff;
  --analysis-editor-accent-border: #bfd4ff;
  --analysis-editor-radius-panel: 8px;
  --analysis-editor-text-primary: #172033;
  --analysis-editor-text-secondary: #475569;
  --analysis-editor-text-muted: #7b8798;
  --product-surface-selected: var(--analysis-editor-selected-background);
  display: flex;
  flex-direction: column;
  height: 100%;
  max-height: 100dvh;
  min-height: 0;
  background: var(--analysis-editor-page-background);
  color: var(--analysis-editor-text-primary);
  overflow: hidden;
}

.analysis-editor :deep(.ant-input),
.analysis-editor :deep(.ant-input-affix-wrapper),
.analysis-editor :deep(.ant-picker),
.analysis-editor :deep(.ant-input-number),
.analysis-editor :deep(.ant-select:not(.ant-select-customize-input) .ant-select-selector) {
  border-color: var(--analysis-editor-inner-border) !important;
  background: var(--analysis-editor-input-background) !important;
  color: var(--analysis-editor-text-primary) !important;
  box-shadow: none !important;
}

.analysis-editor :deep(.ant-btn-default),
.analysis-editor :deep(.ant-btn-dashed) {
  border-color: var(--analysis-editor-inner-border) !important;
  background: var(--analysis-editor-control-background) !important;
  color: var(--analysis-editor-text-secondary) !important;
  box-shadow: none !important;
}

.analysis-editor :deep(.ant-input::placeholder),
.analysis-editor :deep(.ant-select-selection-placeholder) {
  color: var(--analysis-editor-text-muted) !important;
}

/* ===== 顶部操作栏 ===== */
.editor-topbar { display: flex; align-items: center; justify-content: space-between; padding: 0 12px; height: 42px; background: var(--analysis-editor-panel-background); border-bottom: 1px solid var(--analysis-editor-border); flex-shrink: 0; }
.topbar-left { display: flex; align-items: center; gap: 10px; }
.topbar-title { font-size: 14px; font-weight: 600; color: #262626; }

/* ===== 三栏主体 ===== */
.editor-body { display: flex; align-items: stretch; flex: 1; min-width: 0; min-height: 0; overflow: hidden; }

/* 左侧字段面板 */
.editor-left-panel { width: clamp(132px, 10vw, 190px); flex-shrink: 0; background: var(--analysis-editor-panel-background); border-right: 1px solid var(--analysis-editor-border); display: flex; flex-direction: column; padding: 8px; overflow: hidden; }
.left-panel-header { font-size: 13px; font-weight: 600; color: #262626; margin-bottom: 8px; }
.field-type-groups { flex: 1; overflow-y: auto; }
.field-type-group { margin-bottom: 8px; }
.field-type-label { font-size: 11px; color: #8c8c8c; padding: 2px 0; margin-bottom: 2px; font-weight: 500; text-transform: uppercase; letter-spacing: 0.5px; }
.field-item { display: flex; align-items: center; gap: 6px; padding: 5px 8px; border-radius: 4px; cursor: pointer; transition: background 0.15s; font-size: 12px; }
.field-item:hover { background: var(--product-surface-selected); }
.field-item-active { background: var(--product-surface-selected); border: 1px solid var(--product-border-strong); }
.field-type-icon { width: 16px; font-size: 11px; flex-shrink: 0; color: #8c8c8c; text-align: center; }
.field-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #434343; }

/* 中间画布 */
.editor-canvas { flex: 1; display: flex; flex-direction: column; min-width: 0; background: var(--analysis-editor-panel-background); border-right: 1px solid var(--analysis-editor-border); overflow: hidden; }
.canvas-toolbar { display: flex; align-items: center; gap: 6px; min-height: 34px; padding: 5px 10px; border-bottom: 1px solid var(--analysis-editor-inner-border); flex-shrink: 0; background: var(--analysis-editor-control-background); }
.canvas-title { font-size: 13px; font-weight: 500; color: #262626; margin-left: auto; }
.canvas-filter-bar { display: flex; align-items: center; gap: 6px; padding: 5px 10px; border-bottom: 1px solid #f0f0f0; background: #fffbe6; flex-shrink: 0; }
.canvas-chart-area { flex: 1; min-height: 0; padding: 8px; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.chart-canvas-host { flex: 1; min-height: 0; padding-top: 12px; border: 1px solid transparent; border-radius: 8px; box-sizing: border-box; }
.chart-canvas-host--dashboard-preview { margin: 10px; padding: 14px; overflow: hidden; }
.canvas-placeholder { text-align: center; color: #bfbfbf; user-select: none; }
.canvas-placeholder-text { font-size: 14px; margin: 12px 0 4px; }
.canvas-placeholder-hint { font-size: 12px; color: #d9d9d9; }

/* 图表配置面板（图表步骤左侧嵌入） */
.editor-center-chart { display: flex; flex: 1; min-width: 0; min-height: 0; background: var(--analysis-editor-panel-background); border-right: 1px solid var(--analysis-editor-border); overflow: hidden; }
.chart-config-panel { width: clamp(190px, 13vw, 250px); flex-shrink: 0; border-right: 1px solid var(--analysis-editor-inner-border); display: flex; flex-direction: column; overflow: hidden; background: var(--analysis-editor-control-background); }
.config-tabs-inline { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.config-tabs-inline :deep(.ant-tabs-nav) { margin-bottom: 0; padding: 0 10px; background: var(--analysis-editor-control-background); flex-shrink: 0; }
.config-tabs-inline :deep(.ant-tabs-content-holder) { flex: 1; min-height: 0; overflow: hidden; }
.config-tabs-inline :deep(.ant-tabs-content) { height: 100%; min-height: 0; }
.config-tabs-inline :deep(.ant-tabs-tabpane) { height: 100%; min-height: 0; overflow: hidden; }
.config-tabs-inline :deep(.ant-tabs-tabpane-active) { display: flex; flex-direction: column; }
.config-scroll-inline { padding: 8px 8px 18px; overflow-y: auto; flex: 1; min-height: 0; box-sizing: border-box; scrollbar-gutter: stable; overscroll-behavior: contain; }
.chart-preview-area { flex: 1; display: flex; flex-direction: column; min-width: 0; overflow: hidden; }

/* 右侧处理步骤面板 */
.editor-right-panel { position: relative; z-index: 6; width: clamp(216px, 14vw, 292px); min-width: 216px; min-height: 0; max-height: 100%; align-self: stretch; flex-shrink: 0; background: var(--analysis-editor-panel-background); border-left: 1px solid var(--analysis-editor-border); display: flex; flex-direction: column; overflow: hidden; }

/* Y字段配置 */
.yfield-config-item { margin-bottom: 6px; padding: 6px; background: #fafafa; border-radius: 4px; }
.yfield-extras { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.yfield-mini-label { font-size: 10px; color: #b8b8b8; white-space: nowrap; }

/* Pipeline 处理步骤 */
.pipeline-section { flex: 1 1 auto; min-height: 0; border-top: 1px solid var(--analysis-editor-inner-border); background: var(--analysis-editor-panel-background); display: flex; flex-direction: column; overflow: hidden; }
.pipeline-header { display: flex; align-items: center; justify-content: space-between; padding: 6px 9px; font-size: 13px; font-weight: 600; color: #262626; flex-shrink: 0; }
.pipeline-source { padding: 2px 9px 5px; flex-shrink: 0; }
.pipeline-source-title { display: flex; align-items: center; justify-content: space-between; }
.pipeline-source-label { font-size: 11px; color: #8c8c8c; display: block; margin-bottom: 2px; }
.pipeline-source-node { padding: 6px; border: 1px solid #eef1f5; border-radius: 6px; background: #fafafa; margin-bottom: 6px; }
.pipeline-source-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 4px; }
.pipeline-source-name { display: block; max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; color: #5f6b7a; margin-bottom: 4px; }
.pipeline-source-compact { width: 100%; display: flex; flex-direction: column; align-items: flex-start; gap: 1px; padding: 5px 8px; border: 1px solid #e5eaf2; border-radius: 7px; background: #fbfcfe; cursor: pointer; text-align: left; transition: border-color 0.15s, box-shadow 0.15s, background 0.15s; }
.pipeline-source-compact:hover { border-color: var(--analysis-editor-accent-border); background: var(--analysis-editor-accent-soft); box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.08); }
.pipeline-source-compact span { font-size: 11px; color: #8c8c8c; }
.pipeline-source-compact strong { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #26324a; font-size: 12px; font-weight: 600; }
.pipeline-source-compact small { color: #98a2b3; font-size: 11px; }
.source-modal-body { display: flex; flex-direction: column; gap: 12px; }
.source-modal-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 12px; border: 1px solid var(--analysis-editor-accent-border); border-radius: 8px; background: var(--analysis-editor-accent-soft); color: #4b5b6b; font-size: 12px; line-height: 18px; }
.source-modal-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; max-height: 430px; overflow: auto; padding-right: 2px; }
.source-modal-card { min-width: 0; padding: 10px; border: 1px solid #edf0f5; border-radius: 8px; background: #fff; }
.source-modal-card-title { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.source-modal-card-title strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; color: #26324a; }
.source-modal-card-title span { color: #98a2b3; font-size: 11px; }
.pipeline-steps { flex: 1 1 auto; min-height: 0; max-height: 100%; overflow-y: auto; overflow-x: hidden; padding: 0 9px 9px; scrollbar-gutter: stable both-edges; overscroll-behavior: contain; }
.pipeline-insert-control { position: relative; width: 100%; height: 12px; margin: 1px 0; display: flex; align-items: center; justify-content: center; border: 0; background: transparent; color: var(--analysis-editor-accent); cursor: pointer; opacity: 0.72; }
.pipeline-insert-control:hover { opacity: 1; }
.pipeline-insert-line { width: 100%; height: 1px; border-top: 1px dashed var(--analysis-editor-accent-border); transition: border-color 0.15s; }
.pipeline-insert-dot { position: absolute; width: 16px; height: 16px; display: inline-flex; align-items: center; justify-content: center; border: 1px solid var(--analysis-editor-accent-border); border-radius: 50%; background: #fff; font-size: 10px; transform: scale(0.82); transition: transform 0.15s, border-color 0.15s, background 0.15s; }
.pipeline-insert-control:hover .pipeline-insert-line { border-color: var(--analysis-editor-accent); }
.pipeline-insert-control:hover .pipeline-insert-dot { transform: scale(1); border-color: var(--analysis-editor-accent); background: var(--analysis-editor-accent-soft); }
.pipeline-step { display: grid; grid-template-columns: 18px auto minmax(0, 1fr) 18px; align-items: center; gap: 4px 6px; padding: 5px 6px; border-radius: 7px; cursor: pointer; font-size: 12px; transition: background 0.15s, border-color 0.15s; margin-bottom: 3px; border: 1px solid transparent; }
.pipeline-step:hover { background: var(--product-surface-selected); border-color: var(--product-border-strong); }
.pipeline-step-active { background: var(--analysis-editor-selected-background); border-color: var(--product-color-primary); }
.pipeline-step-icon { color: var(--product-color-primary); font-size: 13px; width: 18px; text-align: center; }
.pipeline-step-type { font-weight: 500; color: var(--product-color-primary); font-size: 11px; white-space: nowrap; }
.pipeline-step-summary { min-width: 0; color: #8c8c8c; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; }
.pipeline-step-del { opacity: 0; transition: opacity 0.15s; padding: 0; min-width: 16px; }
.pipeline-step:hover .pipeline-step-del { opacity: 1; }
.pipeline-step-input { grid-column: 2 / -1; display: none; width: 100%; margin-top: 2px; }
.pipeline-step-active .pipeline-step-input,
.pipeline-step:hover .pipeline-step-input { display: block; }

/* 保留原有样式 */
.config-title { font-size: 14px; font-weight: 600; margin-bottom: 12px; }
.agg-item { margin-bottom: 8px; padding: 8px; background: #fafafa; border-radius: 6px; }

/* 配置面板分节 */
.config-section { margin-bottom: 10px; }
.config-section-title { font-size: 12px; font-weight: 600; color: #595959; margin-bottom: 6px; padding-bottom: 4px; border-bottom: 1px solid #f0f0f0; }

/* 字段映射区 */
.mapping-slot-card { padding: 7px; background: #f7f8fb; border: 1px solid #eef1f5; border-radius: 8px; margin-bottom: 8px; }
.mapping-slot-card-primary { background: var(--analysis-editor-accent-soft); border-color: var(--analysis-editor-accent-border); }
.mapping-slot-card-line { background: #fffaf2; border-color: #ffe1b3; }
.mapping-slot-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 7px; font-size: 12px; font-weight: 600; color: #354052; }
.mapping-slot-header span:last-child { font-size: 11px; font-weight: 400; color: #8c8c8c; }
.drop-slot { min-height: 38px; display: flex; align-items: center; gap: 6px; padding: 6px 8px; background: #fff; border: 1px dashed #cfd8e3; border-radius: 6px; transition: border-color 0.15s, background 0.15s, box-shadow 0.15s; }
.drop-slot:hover,
.drop-slot-active { background: var(--analysis-editor-accent-soft); border-color: var(--analysis-editor-accent); box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.12); }
.drop-slot-add { justify-content: center; min-height: 34px; margin-top: 4px; }
.slot-placeholder { color: #98a2b3; font-size: 12px; }
.slot-field-pill { display: inline-flex; align-items: center; gap: 6px; min-width: 0; max-width: 145px; padding: 4px 8px; border-radius: 5px; background: #dbe4ff; color: #243b7a; font-size: 12px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.slot-field-pill-measure { background: var(--analysis-editor-accent-soft); color: var(--analysis-editor-accent); }
.slot-field-icon { width: 16px; height: 16px; display: inline-flex; align-items: center; justify-content: center; border-radius: 4px; background: rgba(255,255,255,0.65); font-size: 11px; flex-shrink: 0; }
.field-mapping-card { padding: 7px; background: #fff; border-radius: 6px; margin-bottom: 6px; border: 1px solid #dceeea; }
.field-mapping-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; gap: 6px; }
.field-mapping-index { font-size: 11px; color: #1677ff; font-weight: 500; }
.field-mapping-row { display: flex; gap: 4px; margin-bottom: 4px; }
.field-mapping-extras { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.field-mapping-extras-block { margin-top: 6px; }
.measure-card-summary { min-width: 0; padding: 5px 7px; border-radius: 6px; background: #f8fafc; color: #5f6b7a; font-size: 11px; line-height: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.measure-card-summary-block { margin-top: 6px; }
.measure-card-formula { margin-top: 5px; padding: 5px 7px; border: 1px solid #e8f2ff; border-radius: 6px; background: #f8fbff; color: #26324a; font-family: Consolas, Monaco, monospace; font-size: 11px; line-height: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.measure-card-warning { margin-top: 5px; padding: 5px 7px; border: 1px solid #ffe2a8; border-radius: 6px; background: #fff7e6; color: #ad6800; font-size: 11px; line-height: 16px; }
.metric-config-card { margin-bottom: 8px; padding: 8px; border: 1px solid #e8edf4; border-radius: 9px; background: #fbfcfe; }
.metric-rule-list { display: grid; gap: 6px; margin-top: 7px; }
.metric-rule-row { display: grid; grid-template-columns: 82px minmax(62px, 1fr) 32px 74px auto auto; gap: 5px; align-items: center; color: #637083; font-size: 11px; }
.metric-rule-row:has(.metric-rule-operator :deep(.ant-select-selection-item[title="区间"])) { grid-template-columns: 82px minmax(52px, 1fr) auto minmax(52px, 1fr) 32px 74px auto auto; }
.metric-rule-color { width: 32px; min-width: 32px; padding: 1px; }
.metric-rule-icon { width: 74px; }
.measure-config-body { display: flex; flex-direction: column; gap: 12px; max-height: 66vh; overflow: auto; padding-right: 4px; }
.measure-config-section { border: 1px solid #edf0f5; border-radius: 8px; background: #fff; padding: 10px; }
.measure-config-section-title { margin-bottom: 8px; color: #26324a; font-size: 12px; font-weight: 600; }
.measure-config-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.measure-config-row { display: grid; grid-template-columns: 72px minmax(0, 1fr); align-items: center; gap: 8px; margin-bottom: 8px; color: #5f6b7a; font-size: 12px; }
.measure-config-row:last-child { margin-bottom: 0; }
.measure-formula-preview { display: flex; flex-direction: column; gap: 5px; margin-top: 8px; padding: 8px; border: 1px solid #e8f2ff; border-radius: 7px; background: #f8fbff; color: #5f6b7a; font-size: 12px; }
.measure-formula-preview code { color: #26324a; font-family: Consolas, Monaco, monospace; white-space: normal; word-break: break-word; }
.measure-config-warning { margin-top: 8px; padding: 7px 9px; border: 1px solid #ffe2a8; border-radius: 7px; background: #fff7e6; color: #ad6800; font-size: 12px; line-height: 18px; }
.measure-config-empty { padding: 7px 9px; border-radius: 7px; background: #f8fafc; color: #8c98a8; font-size: 12px; }
.axis-name-caption { margin: 0 0 6px; color: #26324a; font-size: 12px; font-weight: 600; }
.axis-name-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; margin-bottom: 8px; padding: 8px; border: 1px solid #e8f2ff; border-radius: 8px; background: #f8fbff; }
.axis-unit-warning { color: #ad6800; background: #fff7e6; border: 1px solid #ffe2a8; border-radius: 6px; padding: 5px 7px; font-size: 11px; line-height: 17px; }
.mini-label { font-size: 10px; color: #b8b8b8; white-space: nowrap; }
.table-field-list { display: flex; flex-wrap: wrap; gap: 4px; min-height: 26px; margin-bottom: 6px; }

/* 样式面板 */
.style-row { display: flex; align-items: center; justify-content: space-between; padding: 4px 0; font-size: 12px; }
.color-presets { display: flex; flex-direction: column; gap: 4px; }
.color-preset-item { display: flex; align-items: center; gap: 8px; padding: 5px 8px; border-radius: 4px; cursor: pointer; transition: background 0.15s; }
.color-preset-item:hover { background: #f0f5ff; }
.color-preset-swatch { display: flex; gap: 3px; }
.color-preset-dot { width: 14px; height: 14px; border-radius: 50%; }
.color-preset-name { font-size: 11px; color: #595959; }

/* 画布加载态 */
.canvas-loading { display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; }

/* 计算字段 SQL 编辑器 */
.sql-textarea { font-family: 'Consolas', 'Monaco', monospace; font-size: 13px; }
.sql-toolbar { display: flex; flex-direction: column; gap: 6px; margin-top: 6px; }
.sql-toolbar-group { display: flex; flex-wrap: wrap; gap: 4px; }
.sql-tag { cursor: pointer; font-size: 11px; }
.sql-op-tag { display: inline-block; padding: 1px 6px; background: #f0f5ff; border: 1px solid #91caff; border-radius: 4px; font-size: 12px; cursor: pointer; font-family: 'Consolas', monospace; }
.field-tags { display: flex; flex-wrap: wrap; gap: 4px; }
.field-ref-tag { cursor: pointer; }
.validate-ok { font-size: 12px; color: #52c41a; }
.validate-err { font-size: 12px; color: #ff4d4f; }

/* 计算字段步骤左侧提示面板 */
.editor-left-panel-hint { display: flex; align-items: flex-start; justify-content: center; }
/* 计算字段/其他步骤中画面布 */
.editor-canvas-computed, .editor-canvas-other { flex-direction: column; overflow: hidden; }
.editor-canvas-computed .canvas-toolbar,
.editor-canvas-other .canvas-toolbar { gap: 8px; }
.editor-canvas-computed .canvas-chart-area,
.editor-canvas-other .canvas-chart-area {
  min-height: 0;
  overflow: hidden !important;
}
.editor-canvas-computed .canvas-chart-area > .ant-table-wrapper,
.editor-canvas-other .canvas-chart-area > .ant-table-wrapper {
  flex: 1;
  min-height: 0;
  padding: 10px 12px 8px;
}
.editor-canvas-filter, .editor-canvas-group, .editor-canvas-merge { flex-direction: column; overflow: hidden; }
.step-canvas-title { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; font-size: 13px; color: #26324a; }
.step-workspace { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; background: #fff; }
.step-config-strip { flex-shrink: 0; padding: 12px; border-bottom: 1px solid #edf0f5; background: #fbfcfe; display: flex; flex-direction: column; gap: 8px; }
.empty-config-hint { color: #98a2b3; font-size: 12px; padding: 6px 0; }
.filter-condition-card { display: flex; align-items: center; gap: 8px; padding: 8px; border: 1px solid #e8edf3; background: #fff; border-radius: 6px; flex-wrap: wrap; }
.merge-updown-config { display: flex; flex-direction: column; gap: 14px; }
.merge-updown-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 12px; border: 1px solid var(--analysis-editor-accent-border); background: var(--analysis-editor-accent-soft); border-radius: 8px; }
.merge-updown-head strong { display: block; color: #26324a; font-size: 14px; }
.merge-updown-head small { display: block; margin-top: 4px; color: #5f6b7a; line-height: 18px; }
.merge-updown-table { border: 1px solid #edf0f5; border-radius: 8px; overflow: hidden; }
.merge-updown-row { display: grid; grid-template-columns: minmax(150px, 1fr) minmax(190px, 1.2fr) minmax(190px, 1.2fr) 110px 60px; gap: 8px; align-items: center; padding: 8px 10px; border-top: 1px solid #edf0f5; }
.merge-updown-row:first-child { border-top: 0; }
.merge-updown-row-head { background: #f8fafc; color: #5f6b7a; font-size: 12px; font-weight: 600; }
.step-preview-table { flex: 1; min-width: 0; min-height: 0; overflow: auto; padding: 10px 12px 8px; }
.merge-preview-table { display: flex; flex-direction: column; transition: flex 0.18s ease, min-height 0.18s ease; }
.merge-preview-toolbar { flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 8px; padding: 7px 9px; border: 1px solid #edf0f5; border-radius: 7px; background: #fbfcfe; }
.merge-preview-title { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.merge-preview-title strong { color: #26324a; font-size: 12px; }
.merge-preview-title small { color: #98a2b3; font-size: 11px; }
.merge-preview-collapsed { flex: 0 0 auto; min-height: 48px; overflow: hidden; }
.merge-preview-collapsed .merge-preview-toolbar { margin-bottom: 0; }
.merge-preview-expanded { flex: 1.6 1 0; }
.step-preview-table :deep(.ant-table-wrapper),
.field-setting-preview :deep(.ant-table-wrapper),
.canvas-chart-area :deep(.ant-table-wrapper) {
  height: 100%;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.step-preview-table :deep(.ant-spin-nested-loading),
.step-preview-table :deep(.ant-spin-container),
.field-setting-preview :deep(.ant-spin-nested-loading),
.field-setting-preview :deep(.ant-spin-container),
.canvas-chart-area :deep(.ant-spin-nested-loading),
.canvas-chart-area :deep(.ant-spin-container) {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.step-preview-table :deep(.ant-table),
.field-setting-preview :deep(.ant-table),
.canvas-chart-area :deep(.ant-table) {
  flex: 1;
  min-width: 0;
  min-height: 0;
  border: 1px solid #edf0f5;
  border-radius: 8px;
  overflow: hidden;
}
.step-preview-table :deep(.ant-table-container),
.step-preview-table :deep(.ant-table-content),
.step-preview-table :deep(.ant-table-body),
.field-setting-preview :deep(.ant-table-container),
.field-setting-preview :deep(.ant-table-content),
.field-setting-preview :deep(.ant-table-body),
.canvas-chart-area :deep(.ant-table-container),
.canvas-chart-area :deep(.ant-table-content),
.canvas-chart-area :deep(.ant-table-body) {
  min-width: 0;
}
.step-preview-table :deep(.ant-table-content),
.field-setting-preview :deep(.ant-table-content),
.canvas-chart-area :deep(.ant-table-content) {
  overflow-x: auto !important;
}
.step-preview-table :deep(.ant-table-container) { overflow-x: auto !important; }
.step-preview-table :deep(.ant-table-body) { overflow-x: auto !important; }
.step-preview-table :deep(table) { min-width: max-content; }
.step-preview-table :deep(.ant-table-pagination),
.field-setting-preview :deep(.ant-table-pagination),
.canvas-chart-area :deep(.ant-table-pagination) {
  flex-shrink: 0;
  margin: 8px 0 0 !important;
  padding: 0 4px;
}
.step-preview-table :deep(.ant-table-cell),
.field-setting-preview :deep(.ant-table-cell),
.canvas-chart-area :deep(.ant-table-cell) {
  white-space: nowrap;
  word-break: keep-all;
}
.step-preview-table :deep(.ant-table-thead > tr > th),
.field-setting-preview :deep(.ant-table-thead > tr > th),
.canvas-chart-area :deep(.ant-table-thead > tr > th) {
  height: 44px;
  padding: 8px 10px;
  background: #f8fafc;
  color: #46546a;
  font-size: 12px;
  line-height: 18px;
  vertical-align: middle;
}
.step-preview-table :deep(.analysis-preview-th),
.field-setting-preview :deep(.analysis-preview-th),
.canvas-chart-area :deep(.analysis-preview-th) {
  writing-mode: horizontal-tb;
}
.step-preview-table :deep(.analysis-preview-td),
.field-setting-preview :deep(.analysis-preview-td),
.canvas-chart-area :deep(.analysis-preview-td) {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.step-preview-table :deep(.ant-pagination-options),
.field-setting-preview :deep(.ant-pagination-options),
.canvas-chart-area :deep(.ant-pagination-options) {
  margin-left: 8px;
}
.group-config-panel { flex-shrink: 0; padding: 12px; border-bottom: 1px solid #edf0f5; background: #fbfcfe; display: flex; flex-direction: column; gap: 10px; }
.group-config-row { display: grid; grid-template-columns: 86px 1fr; min-height: 52px; border: 1px solid #e8edf3; background: #fff; border-radius: 8px; overflow: hidden; }
.group-row-label { display: flex; align-items: center; justify-content: center; background: #f6f8fb; color: #26324a; font-weight: 600; border-right: 1px solid #e8edf3; }
.group-row-body { display: flex; align-items: center; gap: 8px; padding: 10px; flex-wrap: wrap; min-width: 0; }
.group-field-token { display: inline-flex; align-items: center; gap: 4px; max-width: 280px; padding: 2px 4px 2px 0; border: 1px solid #d9ecff; border-radius: 7px; background: #f7fbff; }
.group-field-token :deep(.ant-tag) { max-width: 168px; margin-inline-end: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.group-date-granularity { width: 76px; flex-shrink: 0; }
.group-date-granularity :deep(.ant-select-selector) { height: 22px !important; min-height: 22px !important; padding: 0 6px !important; border-color: var(--analysis-editor-accent-border) !important; background: var(--analysis-editor-input-background) !important; }
.group-date-granularity :deep(.ant-select-selection-item) { line-height: 20px !important; color: var(--analysis-editor-accent); font-size: 11px; }
.group-aggregation-list { align-items: stretch; flex-direction: column; }
.aggregation-card { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.merge-summary-panel { flex: 0 0 auto; max-height: min(27vh, 230px); padding: 10px 12px; border-bottom: 1px solid #edf0f5; background: #fbfcfe; display: flex; flex-direction: column; gap: 8px; overflow: hidden; transition: max-height 0.18s ease, flex-basis 0.18s ease, padding 0.18s ease; }
.merge-summary-toolbar { flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 7px 9px; border: 1px solid #edf0f5; border-radius: 7px; background: #fff; }
.merge-summary-toolbar-title { min-width: 0; display: flex; align-items: baseline; gap: 6px; }
.merge-summary-toolbar-title strong { color: #26324a; font-size: 12px; }
.merge-summary-toolbar-title small { color: #98a2b3; font-size: 11px; }
.merge-summary-list { min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 8px; padding-right: 2px; }
.merge-summary-collapsed { max-height: 52px; padding-top: 8px; padding-bottom: 8px; overflow: hidden; }
.merge-summary-expanded { max-height: min(45vh, 420px); }
.merge-relation-summary { border: 1px solid var(--analysis-editor-accent-border); background: var(--analysis-editor-accent-soft); border-radius: 8px; padding: 8px 10px; display: flex; flex-direction: column; gap: 5px; }
.merge-summary-title { display: flex; align-items: center; gap: 8px; color: #26324a; min-width: 0; }
.merge-summary-title span,
.merge-summary-title strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.merge-delete-link { margin-left: auto; padding: 0; min-width: 32px; }
.merge-summary-line { font-size: 12px; color: #5f6b7a; display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.merge-picker-body { display: grid; grid-template-columns: 260px 1fr; min-height: 620px; max-height: 72vh; border: 1px solid #e8edf3; border-radius: 8px; overflow: hidden; background: #fff; }
.merge-picker-side { padding: 16px; border-right: 1px solid #e8edf3; background: #f7f9fc; display: flex; flex-direction: column; gap: 10px; }
.merge-picker-title { color: #26324a; font-weight: 700; margin-bottom: 4px; }
.merge-mode-card { width: 100%; min-height: 78px; display: flex; align-items: center; gap: 12px; text-align: left; padding: 12px; border: 1px solid #d8e0ec; background: #fff; border-radius: 8px; color: #26324a; cursor: pointer; transition: border-color .18s, box-shadow .18s, background .18s; }
.merge-mode-card:hover, .merge-mode-card.active { border-color: var(--analysis-editor-accent); background: var(--analysis-editor-accent-soft); box-shadow: 0 0 0 2px rgba(37, 99, 235, .08); }
.merge-mode-card-disabled { opacity: .78; }
.merge-mode-icon { width: 32px; height: 32px; border-radius: 7px; display: inline-flex; align-items: center; justify-content: center; background: var(--analysis-editor-accent-soft); color: var(--analysis-editor-accent); font-weight: 700; flex-shrink: 0; }
.merge-mode-card strong { display: block; font-size: 14px; line-height: 20px; }
.merge-mode-card small { display: block; margin-top: 3px; color: #5f6b7a; line-height: 18px; }
.merge-picker-note { margin-top: auto; padding: 10px; border-radius: 8px; background: #fff7e6; color: #8a5a00; font-size: 12px; line-height: 18px; border: 1px solid #ffe2a8; }
.merge-picker-main { min-width: 0; display: flex; flex-direction: column; background: #fff; }
.merge-source-hint { flex-shrink: 0; display: flex; align-items: center; gap: 8px; padding: 10px 16px; border-bottom: 1px solid #e8edf3; background: var(--analysis-editor-accent-soft); color: #5f6b7a; font-size: 12px; }
.merge-source-hint strong { color: var(--analysis-editor-accent); font-size: 13px; }
.merge-source-hint small { color: #8c98a8; }
.merge-picker-toolbar { flex-shrink: 0; padding: 14px 16px; display: flex; align-items: flex-end; gap: 12px; border-bottom: 1px solid #e8edf3; background: #fbfcfe; }
.merge-picker-toolbar label { display: flex; flex-direction: column; gap: 6px; color: #5f6b7a; font-size: 12px; font-weight: 600; }
.merge-picker-content { flex: 1; min-height: 0; display: grid; grid-template-columns: 260px 1fr; overflow: hidden; }
.merge-picker-fields { min-width: 0; padding: 14px; border-right: 1px solid #e8edf3; display: flex; flex-direction: column; gap: 10px; background: #fff; }
.merge-picker-subtitle { color: #26324a; font-weight: 700; }
.merge-field-checks { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 8px; overflow: hidden; }
.merge-field-check-list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; padding-right: 4px; }
.merge-field-check-list :deep(.ant-checkbox-wrapper) { margin-inline-start: 0; color: #26324a; display: flex; align-items: center; gap: 6px; }
.merge-picker-preview { min-width: 0; display: flex; flex-direction: column; padding: 14px; overflow: hidden; }
.merge-picker-preview-head { height: 32px; display: flex; align-items: center; justify-content: space-between; color: #26324a; font-weight: 700; }
.merge-picker-preview-head small { color: #8c98a8; font-weight: 400; }
.merge-preview-empty { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; border: 1px dashed #d8e0ec; border-radius: 8px; background: #fbfcfe; }
.merge-modal-body { display: flex; min-height: 560px; max-height: 68vh; border: 1px solid #edf0f5; border-radius: 8px; overflow: hidden; }
.merge-modal-aside { width: 240px; flex-shrink: 0; background: #fbfcfe; border-right: 1px solid #edf0f5; padding: 14px; overflow-y: auto; }
.merge-modal-main { flex: 1; min-width: 0; padding: 14px; overflow-y: auto; background: #fff; }
.merge-modal-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; color: #5f6b7a; font-size: 12px; }
.merge-result-name-row { display: grid; grid-template-columns: 72px minmax(220px, 340px); align-items: center; gap: 10px; padding: 10px 14px; margin-bottom: 10px; background: #f8fafc; border: 1px solid #edf0f5; border-radius: 8px; color: #5f6b7a; font-size: 12px; }
.merge-modal-source-title { margin: 10px 0 8px; color: #8c98a8; font-size: 12px; font-weight: 600; }
.merge-source-select { padding: 10px; border: 1px solid var(--analysis-editor-accent-border); background: var(--analysis-editor-accent-soft); border-radius: 8px; }
.merge-source-select small { display: block; margin-top: 6px; color: #5f6b7a; line-height: 18px; }
.merge-add-relation-btn { color: #2563eb; background: #fff; border-color: #bfd4ff; box-shadow: none; }
.merge-add-relation-btn:hover { color: #1d4ed8; background: #f8fbff; border-color: #7aa7ff; }
.merge-table-node { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 6px; cursor: pointer; color: #26324a; }
.merge-table-node:hover, .merge-table-node.active { background: var(--analysis-editor-accent-soft); color: var(--analysis-editor-accent); }
.merge-table-button { width: 100%; border: none; background: transparent; text-align: left; }
.merge-table-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: inherit; }
.merge-empty-config { height: 360px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; border: 1px dashed #d8e0ec; border-radius: 8px; background: #fbfcfe; }
.merge-config-card { border: 1px solid #edf0f5; border-radius: 8px; padding: 14px; background: #fbfcfe; margin-bottom: 12px; }
.merge-config-card-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; color: #26324a; font-weight: 600; }
.merge-config-card-head span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.merge-config-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
.merge-config-grid label { display: flex; flex-direction: column; gap: 6px; color: #5f6b7a; font-size: 12px; }
.merge-config-section { border-top: 1px solid #edf0f5; padding-top: 12px; margin-top: 12px; }
.merge-section-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; color: #26324a; font-weight: 600; }
.merge-section-head small { flex: 1; min-width: 0; margin-left: 10px; color: #0f766e; font-size: 12px; font-weight: 400; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.merge-condition-row, .merge-field-row { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; flex-wrap: wrap; }

/* 字段设置步骤 */
.editor-canvas-field-setting { flex-direction: column; overflow: hidden; background: #fff; }
.field-setting-toolbar { height: 44px; display: flex; align-items: center; gap: 8px; padding: 0 12px; border-bottom: 1px solid #f0f0f0; background: #fafafa; flex-shrink: 0; }
.field-setting-actions { display: flex; align-items: center; gap: 4px; }
.field-setting-switch-text { font-size: 12px; color: #595959; }
.field-setting-count { margin-left: auto; color: #8c8c8c; font-size: 12px; }
.field-setting-body { flex: 1; min-height: 0; display: flex; overflow: hidden; }
.field-setting-list { width: 240px; flex-shrink: 0; border-right: 1px solid #f0f0f0; padding: 12px; display: flex; flex-direction: column; gap: 8px; background: #fbfbfb; }
.field-setting-check-all { padding: 4px 2px; font-size: 13px; }
.field-setting-items { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; }
.field-setting-item { display: flex; align-items: center; gap: 7px; padding: 6px 4px; border-radius: 4px; cursor: pointer; }
.field-setting-item:hover { background: #eefcff; }
.field-setting-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; color: #26324a; }
.field-setting-preview { flex: 1; min-width: 0; padding: 12px 12px 0; overflow: hidden; }
.preview-empty { height: 100%; display: flex; align-items: center; justify-content: center; }
.field-setting-column-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; min-width: 170px; flex-wrap: wrap; }
.field-setting-column-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.field-type-native-select { width: 68px; border: 1px solid #d9d9d9; border-radius: 4px; background: #fff; color: #26324a; font-size: 12px; padding: 2px 4px; }
.field-format-native-select { width: 112px; border: 1px solid #d9d9d9; border-radius: 4px; background: #fff; color: #26324a; font-size: 12px; padding: 2px 4px; }

/* 紧凑公式条 */
.formula-inline-bar {
  display: flex; align-items: center; gap: 6px;
  padding: 5px 12px; margin: 8px 12px;
  background: #f6f8fa; border: 1px solid #e1e4e8; border-radius: 6px;
  cursor: pointer; transition: all 0.2s; flex-shrink: 0;
}
.formula-inline-bar:hover { background: #edf1f5; border-color: #1677ff; box-shadow: 0 0 0 1px rgba(22,119,255,0.15); }
.formula-label { font-size: 11px; color: #8c8c8c; font-weight: 500; flex-shrink: 0; }
.formula-text { flex: 1; font-family: Consolas, Monaco, monospace; font-size: 13px; color: #262626; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.formula-edit-icon { color: #1677ff; font-size: 12px; flex-shrink: 0; opacity: 0.6; }
.formula-inline-bar:hover .formula-edit-icon { opacity: 1; }

.chart-preview-area :deep(.echarts),
.chart-preview-area :deep(.vue-echarts) { width: 100% !important; height: 100% !important; min-width: 0; }
.step-preview-table :deep(.ant-table-wrapper),
.field-setting-preview :deep(.ant-table-wrapper) { height: 100%; }
.step-preview-table :deep(.ant-table),
.field-setting-preview :deep(.ant-table) { max-width: 100%; }

/* White editor workspace shell */
.analysis-editor {
  box-sizing: border-box;
  gap: 0;
  padding: 0;
  background: var(--analysis-editor-page-background);
  color: var(--analysis-editor-text-primary);
}

.editor-topbar {
  height: 42px;
  padding: 0 16px;
  border: 0;
  border-bottom: 1px solid var(--analysis-editor-border);
  border-radius: 0;
  background: var(--analysis-editor-panel-background);
  box-shadow: 0 1px 0 rgba(15, 23, 42, 0.04);
}

.topbar-title {
  color: var(--analysis-editor-text-primary);
  font-weight: 700;
}

.editor-body {
  gap: 0;
}

.editor-left-panel,
.editor-center-chart,
.editor-canvas,
.editor-right-panel {
  border-color: var(--analysis-editor-border);
  border-radius: 0;
  background: var(--analysis-editor-panel-background);
  box-shadow: none;
}

.editor-left-panel,
.chart-config-panel,
.editor-right-panel {
  padding: 10px;
}

.chart-config-panel,
.pipeline-section,
.step-workspace,
.field-setting-list,
.merge-modal-aside,
.merge-picker-side,
.merge-picker-main,
.merge-modal-main {
  border-color: var(--analysis-editor-inner-border);
  background: var(--analysis-editor-control-background);
}

.chart-config-panel {
  border-right: 1px solid var(--analysis-editor-inner-border);
  border-radius: 4px 0 0 4px;
}

.config-tabs-inline :deep(.ant-tabs-nav),
.canvas-toolbar,
.field-setting-toolbar,
.step-config-strip,
.group-config-panel,
.merge-summary-panel,
.merge-picker-toolbar,
.merge-preview-toolbar {
  border-color: var(--analysis-editor-inner-border);
  background: var(--analysis-editor-control-background);
}

.canvas-filter-bar,
.merge-updown-head,
.merge-source-hint,
.merge-source-select,
.source-modal-head {
  border-color: var(--product-border-strong);
  background: var(--analysis-editor-selected-background);
  color: var(--product-text-secondary);
}

.left-panel-header,
.canvas-title,
.pipeline-header,
.config-title,
.config-section-title,
.step-canvas-title,
.mapping-slot-header,
.merge-picker-title,
.merge-picker-subtitle,
.merge-preview-title strong,
.merge-summary-toolbar-title strong,
.merge-summary-title,
.merge-updown-head strong,
.measure-config-section-title,
.axis-name-caption,
.field-setting-name,
.formula-text {
  color: var(--analysis-editor-text-primary);
}

.field-type-label,
.field-type-icon,
.pipeline-source-label,
.pipeline-step-summary,
.mapping-slot-header span:last-child,
.mini-label,
.formula-label,
.merge-preview-title small,
.merge-summary-toolbar-title small,
.merge-summary-line,
.merge-picker-toolbar label,
.merge-config-grid label,
.field-setting-count,
.field-setting-switch-text,
.slot-placeholder {
  color: var(--analysis-editor-text-muted);
}

.field-name,
.pipeline-source-name,
.pipeline-source-compact strong,
.source-modal-card-title strong,
.merge-mode-card,
.merge-table-node,
.measure-card-summary,
.measure-config-row,
.merge-modal-toolbar,
.merge-result-name-row {
  color: var(--analysis-editor-text-secondary);
}

.field-item,
.pipeline-step,
.color-preset-item,
.field-setting-item,
.merge-table-node {
  border: 1px solid transparent;
  transition: border-color 0.15s, background 0.15s, box-shadow 0.15s;
}

.field-item:hover,
.field-item-active,
.pipeline-step:hover,
.pipeline-step-active,
.color-preset-item:hover,
.field-setting-item:hover,
.merge-table-node:hover,
.merge-table-node.active,
.formula-inline-bar:hover {
  border-color: var(--product-border-strong);
  background: var(--analysis-editor-selected-background);
  color: var(--product-color-primary);
  box-shadow: inset 0 0 0 1px var(--analysis-editor-border);
}

.pipeline-step-icon,
.pipeline-step-type,
.field-mapping-index,
.formula-edit-icon,
.merge-add-relation-btn,
.drill-link {
  color: var(--product-color-primary);
}

.pipeline-step-active,
.field-item-active,
.drop-slot-active,
.merge-mode-card:hover,
.merge-mode-card.active {
  border-color: var(--product-color-primary);
  background: var(--analysis-editor-selected-background);
  box-shadow: 0 0 0 2px var(--product-focus-ring);
}

.pipeline-source-node,
.pipeline-source-compact,
.source-modal-card,
.agg-item,
.mapping-slot-card,
.drop-slot,
.field-mapping-card,
.measure-card-summary,
.metric-config-card,
.measure-config-section,
.measure-formula-preview,
.measure-config-empty,
.axis-name-grid,
.step-workspace,
.filter-condition-card,
.merge-updown-table,
.merge-summary-toolbar,
.merge-relation-summary,
.merge-picker-body,
.merge-mode-card,
.merge-preview-empty,
.merge-modal-body,
.merge-result-name-row,
.merge-config-card,
.merge-empty-config,
.formula-inline-bar {
  border-color: var(--analysis-editor-inner-border);
  background: var(--analysis-editor-list-background);
}

.mapping-slot-card-primary,
.slot-field-pill-measure,
.merge-mode-icon,
.slot-field-pill {
  border-color: var(--product-border-strong);
  background: var(--product-surface-selected);
  color: var(--product-text-primary);
}

.mapping-slot-card-line,
.measure-card-warning,
.measure-config-warning,
.axis-unit-warning,
.merge-picker-note {
  border-color: var(--product-color-warning);
  background: var(--product-color-warning-soft);
  color: var(--product-color-warning);
}

.drop-slot:hover,
.drop-slot-active {
  background: var(--analysis-editor-selected-background);
  border-color: var(--product-color-primary);
  box-shadow: 0 0 0 2px var(--product-focus-ring);
}

.canvas-chart-area,
.field-setting-preview,
.step-preview-table,
.merge-picker-preview,
.merge-picker-fields {
  background: transparent;
}

.step-preview-table :deep(.ant-table),
.field-setting-preview :deep(.ant-table),
.canvas-chart-area :deep(.ant-table) {
  border-color: var(--analysis-editor-inner-border);
  background: var(--analysis-editor-list-background);
}

.step-preview-table :deep(.ant-table-thead > tr > th),
.field-setting-preview :deep(.ant-table-thead > tr > th),
.canvas-chart-area :deep(.ant-table-thead > tr > th) {
  background: var(--analysis-editor-table-header-background);
  color: var(--product-text-secondary);
}

.step-preview-table :deep(.ant-table-tbody > tr > td),
.field-setting-preview :deep(.ant-table-tbody > tr > td),
.canvas-chart-area :deep(.ant-table-tbody > tr > td) {
  background: var(--analysis-editor-list-background);
  color: var(--product-text-primary);
  border-color: var(--analysis-editor-inner-border);
}

.editor-canvas :deep(.ant-empty-description),
.editor-center-chart :deep(.ant-empty-description),
.editor-left-panel :deep(.ant-empty-description) {
  color: var(--product-text-muted);
}

.canvas-placeholder,
.canvas-placeholder-hint {
  color: var(--product-text-muted);
}

.field-type-native-select,
.field-format-native-select {
  border-color: var(--analysis-editor-inner-border);
  background: var(--analysis-editor-panel-background);
  color: var(--analysis-editor-text-primary);
}

@media (max-width: 1440px) {
  .topbar-title { max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .editor-left-panel { width: 160px; padding: 8px; }
  .chart-config-panel { width: 220px; }
  .editor-right-panel { width: 260px; }
  .slot-field-pill { max-width: 112px; }
}

@media (max-width: 1180px) {
  .editor-body { overflow-x: auto; }
  .editor-center-chart { min-width: 680px; }
  .editor-left-panel { width: 140px; }
  .chart-config-panel { width: 200px; }
  .editor-right-panel { width: 220px; }
  .canvas-toolbar { padding: 5px 8px; flex-wrap: wrap; }
  .config-scroll-inline { padding: 7px 7px 16px; }
}

@media (max-width: 900px) {
  .editor-left-panel {
    display: none;
  }

  .chart-config-panel {
    width: 190px;
  }

  .editor-right-panel {
    width: 200px;
  }

  .canvas-toolbar {
    min-height: 32px;
  }

  .config-tabs-inline :deep(.ant-tabs-nav) {
    padding: 0 6px;
  }
}

@media (max-height: 760px) {
  .editor-topbar { height: 36px; padding: 0 10px; }
  .canvas-toolbar { min-height: 30px; padding: 4px 8px; }
  .config-scroll-inline { padding: 6px 6px 16px; }
  .pipeline-header { padding: 5px 8px; }
  .pipeline-source { padding: 1px 8px 4px; }
  .pipeline-source-title { margin-bottom: 0; }
  .pipeline-source-compact { padding: 4px 7px; }
  .pipeline-source-compact small { display: none; }
  .pipeline-steps { padding: 0 8px 7px; }
  .pipeline-insert-control { height: 9px; margin: 0; }
  .pipeline-insert-dot { width: 14px; height: 14px; }
  .pipeline-step { padding: 4px 6px; margin-bottom: 2px; }
  .pipeline-step-input { margin-top: 1px; }
  .config-section { margin-bottom: 7px; }
  .config-section-title { margin-bottom: 4px; padding-bottom: 3px; }
  .mapping-slot-card { padding: 6px; margin-bottom: 6px; }
  .drop-slot { min-height: 32px; padding: 5px 7px; }
  .canvas-chart-area { padding: 6px; }
}

</style>
