<template>
  <div class="semantic-workbench">
    <header class="workbench-header">
      <div class="header-identity">
        <a-button type="text" aria-label="返回语义模型列表" @click="goBack">
          <template #icon><ArrowLeftOutlined /></template>
        </a-button>
        <div class="model-heading">
          <div class="model-heading-line">
            <strong>{{ snapshot?.model.modelName || '语义模型工作台' }}</strong>
            <a-tag v-if="snapshot" :color="isReadonly ? 'green' : 'blue'">
              {{ isReadonly ? '已发布' : '草稿' }} v{{ snapshot.version.versionNo }}
            </a-tag>
            <span v-if="dirty" class="dirty-indicator">未保存</span>
          </div>
          <span>{{ snapshot?.model.modelCode || '加载中' }}</span>
        </div>
      </div>

      <div class="header-actions">
        <a-select
          :value="selectedVersionId"
          class="version-select"
          :loading="loading"
          @change="changeVersion"
        >
          <a-select-option
            v-for="version in versions"
            :key="version.id"
            :value="version.id"
          >
            v{{ version.versionNo }} · {{ version.status === 'draft' ? '草稿' : '已发布' }}
          </a-select-option>
        </a-select>
        <a-button v-if="isReadonly" aria-label="基于此版本新建草稿" @click="createDraftFromCurrent">
          <template #icon><CopyOutlined /></template>
          基于此版本新建草稿
        </a-button>
        <template v-else>
          <a-button aria-label="导入 Schema" @click="openSchemaModal">
            <template #icon><CloudUploadOutlined /></template>
            导入 Schema
          </a-button>
          <a-button aria-label="校验" :loading="validating" @click="runValidation(true)">
            <template #icon><SafetyCertificateOutlined /></template>
            校验
          </a-button>
          <a-button aria-label="保存草稿" :loading="saving" :disabled="!dirty" @click="saveDefinition">
            <template #icon><SaveOutlined /></template>
            保存草稿
          </a-button>
          <a-button aria-label="发布版本" type="primary" :loading="publishing" @click="publishVersion">
            <template #icon><SendOutlined /></template>
            发布版本
          </a-button>
        </template>
      </div>
    </header>

    <a-spin :spinning="loading" class="workbench-loading" tip="正在加载语义模型...">
      <div v-if="loadError" class="workbench-error">
        <a-result status="error" title="语义模型加载失败" :sub-title="errorMessage(loadError)">
          <template #extra>
            <a-button type="primary" @click="loadWorkbench">重新加载</a-button>
          </template>
        </a-result>
      </div>

      <main v-else class="workbench-body">
        <aside class="resource-panel">
          <div class="panel-heading">
            <div>
              <strong>模型资源</strong>
              <span>{{ definition.tables.length }} 表 · {{ definition.fields.length }} 字段</span>
            </div>
            <a-button
              v-if="!isReadonly"
              type="text"
              size="small"
              aria-label="从资源区导入 Schema"
              @click="openSchemaModal"
            >
              <template #icon><PlusOutlined /></template>
            </a-button>
          </div>

          <div class="resource-scroll">
            <section v-for="source in modelSources" :key="source.sourceId" class="source-group">
              <div class="source-heading">
                <span>{{ source.sourceName }}</span>
                <a-tag>{{ source.tables.length }}</a-tag>
              </div>
              <div v-for="table in source.tables" :key="table.tableCode" class="resource-table">
                <button
                  type="button"
                  class="resource-table-button"
                  :class="{ selected: selectedKey === `table:${table.tableCode}` }"
                  @click="selectTable(table.tableCode)"
                >
                  <TableOutlined />
                  <span>{{ table.tableName }}</span>
                  <small>{{ fieldsForTable(table.tableCode).length }}</small>
                </button>
                <button
                  v-for="field in fieldsForTable(table.tableCode)"
                  :key="field.fieldCode"
                  type="button"
                  class="resource-field-button"
                  :class="{ selected: selectedKey === `field:${field.fieldCode}` }"
                  @click="selectField(field.fieldCode)"
                >
                  <span class="field-dot" :class="`field-dot--${field.semanticRole}`" />
                  <span>{{ field.fieldName }}</span>
                  <small>{{ field.dataType }}</small>
                </button>
              </div>
            </section>

            <section class="relationship-group">
              <div class="source-heading">
                <span>表关系</span>
                <a-tag>{{ definition.relationships.length }}</a-tag>
              </div>
              <button
                v-for="relationship in definition.relationships"
                :key="relationship.relationshipCode"
                type="button"
                class="resource-metric-button"
                :class="{ selected: selectedKey === `relationship:${relationship.relationshipCode}` }"
                @click="selectRelationship(relationship.relationshipCode)"
              >
                <LinkOutlined />
                <span>{{ relationship.relationshipName }}</span>
                <small>{{ cardinalityLabel(relationship.cardinality) }}</small>
              </button>
              <a-empty
                v-if="definition.relationships.length === 0"
                :image="simpleEmptyImage"
                description="暂无表关系"
                class="compact-empty"
              />
            </section>

            <section class="metric-group">
              <div class="source-heading">
                <span>业务指标</span>
                <a-tag>{{ definition.metrics.length }}</a-tag>
              </div>
              <button
                v-for="metric in definition.metrics"
                :key="metric.metricCode"
                type="button"
                class="resource-metric-button"
                :class="{ selected: selectedKey === `metric:${metric.metricCode}` }"
                @click="selectMetric(metric.metricCode)"
              >
                <CalculatorOutlined />
                <span>{{ metric.metricName }}</span>
                <a-tag v-if="metric.isAuthoritative" color="gold">权威</a-tag>
              </button>
              <a-empty
                v-if="definition.metrics.length === 0"
                :image="simpleEmptyImage"
                description="暂无业务指标"
                class="compact-empty"
              />
            </section>
          </div>
        </aside>

        <section class="canvas-panel">
          <div class="canvas-toolbar">
            <div class="canvas-summary">
              <strong>关系画布</strong>
              <span>{{ definition.relationships.length }} 条关系</span>
            </div>
            <a-space v-if="!isReadonly">
              <a-button
                size="small"
                aria-label="新建关系"
                :disabled="definition.tables.length < 2"
                @click="openRelationshipModal()"
              >
                <template #icon><LinkOutlined /></template>
                新建关系
              </a-button>
              <a-button
                size="small"
                aria-label="新建指标"
                :disabled="definition.fields.length === 0"
                @click="openMetricModal()"
              >
                <template #icon><CalculatorOutlined /></template>
                新建指标
              </a-button>
            </a-space>
          </div>
          <SemanticRelationshipCanvas
            :tables="definition.tables"
            :fields="definition.fields"
            :relationships="definition.relationships"
            :selected-key="selectedKey"
            @select-table="selectTable"
            @select-field="selectField"
            @select-relationship="selectRelationship"
          />
        </section>

        <aside class="inspector-panel">
          <div class="panel-heading inspector-heading">
            <div>
              <strong>属性与校验</strong>
              <span>{{ inspectorSubtitle }}</span>
            </div>
          </div>
          <div class="inspector-scroll">
            <template v-if="selectedTable">
              <a-form layout="vertical" size="small">
                <a-form-item label="业务表名">
                  <a-input v-model:value="selectedTable.tableName" :disabled="isReadonly" :maxlength="128" @change="markChanged" />
                </a-form-item>
                <a-form-item label="表别名">
                  <a-input v-model:value="selectedTable.tableAlias" :disabled="isReadonly" :maxlength="64" @change="markChanged" />
                </a-form-item>
                <a-form-item label="物理位置">
                  <a-input :value="physicalTableLabel(selectedTable)" disabled />
                </a-form-item>
                <a-form-item label="业务说明">
                  <a-textarea v-model:value="selectedTable.description" :disabled="isReadonly" :rows="3" :maxlength="512" @change="markChanged" />
                </a-form-item>
              </a-form>
            </template>

            <template v-else-if="selectedField">
              <a-form layout="vertical" size="small">
                <a-form-item label="字段业务名称">
                  <a-input v-model:value="selectedField.fieldName" :disabled="isReadonly" :maxlength="128" @change="markChanged" />
                </a-form-item>
                <div class="form-grid-2">
                  <a-form-item label="语义角色">
                    <a-select v-model:value="selectedField.semanticRole" :disabled="isReadonly" @change="markChanged">
                      <a-select-option value="dimension">维度</a-select-option>
                      <a-select-option value="measure">度量</a-select-option>
                      <a-select-option value="attribute">属性</a-select-option>
                    </a-select>
                  </a-form-item>
                  <a-form-item label="默认聚合">
                    <a-select v-model:value="selectedField.defaultAggregation" allow-clear :disabled="isReadonly || selectedField.semanticRole !== 'measure'" @change="markChanged">
                      <a-select-option value="sum">求和</a-select-option>
                      <a-select-option value="avg">平均</a-select-option>
                      <a-select-option value="count">计数</a-select-option>
                      <a-select-option value="min">最小值</a-select-option>
                      <a-select-option value="max">最大值</a-select-option>
                    </a-select>
                  </a-form-item>
                </div>
                <a-form-item label="显示格式">
                  <a-input v-model:value="selectedField.displayFormat" :disabled="isReadonly" :maxlength="64" placeholder="#，##0.00 / yyyy-MM-dd" @change="markChanged" />
                </a-form-item>
                <a-form-item label="敏感标签">
                  <a-select v-model:value="selectedField.sensitiveTag" allow-clear :disabled="isReadonly" @change="markChanged">
                    <a-select-option value="pii">个人信息</a-select-option>
                    <a-select-option value="secret">密钥/机密</a-select-option>
                    <a-select-option value="financial">财务敏感</a-select-option>
                    <a-select-option value="internal">内部字段</a-select-option>
                  </a-select>
                </a-form-item>
                <div class="switch-list">
                  <label><span>模型可见</span><a-switch v-model:checked="selectedField.isVisible" :disabled="isReadonly" @change="markChanged" /></label>
                  <label><span>RLS 候选字段</span><a-switch v-model:checked="selectedField.isRlsCandidate" :disabled="isReadonly" @change="markChanged" /></label>
                </div>
                <a-form-item label="业务说明">
                  <a-textarea v-model:value="selectedField.description" :disabled="isReadonly" :rows="3" :maxlength="512" @change="markChanged" />
                </a-form-item>
                <div class="readonly-meta">
                  <span>物理字段</span><strong>{{ selectedField.physicalFieldName }}</strong>
                  <span>数据类型</span><strong>{{ selectedField.dataType }}</strong>
                </div>
              </a-form>
            </template>

            <template v-else-if="selectedRelationship">
              <div class="inspector-card">
                <div class="inspector-card-title">
                  <LinkOutlined />
                  <strong>{{ selectedRelationship.relationshipName }}</strong>
                </div>
                <dl>
                  <dt>连接方向</dt><dd>{{ tableName(selectedRelationship.leftTableCode) }} → {{ tableName(selectedRelationship.rightTableCode) }}</dd>
                  <dt>JOIN</dt><dd>{{ joinLabel(selectedRelationship.joinType) }}</dd>
                  <dt>基数</dt><dd>{{ cardinalityLabel(selectedRelationship.cardinality) }}</dd>
                  <dt>条件数</dt><dd>{{ selectedRelationship.joinConditions.length }}</dd>
                </dl>
                <a-space v-if="!isReadonly" class="inspector-actions">
                  <a-button
                    size="small"
                    aria-label="编辑关系"
                    @click="openRelationshipModal(selectedRelationship)"
                  >
                    <template #icon><EditOutlined /></template>编辑
                  </a-button>
                  <a-popconfirm title="删除此关系？" @confirm="deleteRelationship(selectedRelationship.relationshipCode)">
                    <a-button size="small" danger aria-label="删除关系"><template #icon><DeleteOutlined /></template>删除</a-button>
                  </a-popconfirm>
                </a-space>
              </div>
            </template>

            <template v-else-if="selectedMetric">
              <div class="inspector-card">
                <div class="inspector-card-title">
                  <CalculatorOutlined />
                  <strong>{{ selectedMetric.metricName }}</strong>
                  <a-tag v-if="selectedMetric.isAuthoritative" color="gold">权威指标</a-tag>
                </div>
                <code class="metric-expression">{{ selectedMetric.expression }}</code>
                <dl>
                  <dt>字段依赖</dt><dd>{{ selectedMetric.fieldDependencies.length }}</dd>
                  <dt>指标依赖</dt><dd>{{ selectedMetric.metricDependencies.length }}</dd>
                  <dt>显示格式</dt><dd>{{ selectedMetric.displayFormat || '-' }}</dd>
                </dl>
                <p v-if="selectedMetric.description" class="metric-description">{{ selectedMetric.description }}</p>
                <a-space v-if="!isReadonly" class="inspector-actions">
                  <a-button size="small" aria-label="编辑指标" @click="openMetricModal(selectedMetric)"><template #icon><EditOutlined /></template>编辑</a-button>
                  <a-popconfirm title="删除此指标及依赖它的指标？" @confirm="deleteMetric(selectedMetric.metricCode)">
                    <a-button size="small" danger aria-label="删除指标"><template #icon><DeleteOutlined /></template>删除</a-button>
                  </a-popconfirm>
                </a-space>
              </div>
            </template>

            <a-empty v-else description="选择表、字段、关系或指标后编辑属性" class="inspector-empty" />

            <section class="validation-panel">
              <div class="validation-heading">
                <strong>完整性检查</strong>
                <a-tag v-if="validationResult" :color="validationResult.valid ? 'green' : 'red'">
                  {{ validationResult.valid ? '通过' : `${validationResult.issues.length} 项问题` }}
                </a-tag>
                <span v-else>待校验</span>
              </div>
              <a-alert
                v-if="validationResult?.valid"
                type="success"
                show-icon
                message="关系、字段和指标定义有效"
              />
              <div v-else-if="validationResult?.issues.length" class="validation-issues">
                <button
                  v-for="(issue, index) in validationResult.issues"
                  :key="`${issue.code}:${index}`"
                  type="button"
                  @click="focusValidationIssue(issue.path)"
                >
                  <WarningOutlined />
                  <span>{{ issue.message }}</span>
                  <small>{{ issue.code }}</small>
                </button>
              </div>
              <p v-else>保存草稿前可保留非结构性问题，但发布前必须全部通过。</p>
            </section>
          </div>
        </aside>
      </main>
    </a-spin>

    <a-modal
      v-model:open="schemaVisible"
      title="从数据源导入 Schema"
      width="760px"
      :confirm-loading="schemaApplying"
      ok-text="应用到当前草稿"
      cancel-text="取消"
      :cancel-button-props="{ 'aria-label': '取消' }"
      :ok-button-props="{
        disabled: selectedSchemaTableKeys.length === 0 || !schemaDiscovery,
        'aria-label': '应用到当前草稿',
      }"
      @ok="applySchemaSelection"
      @cancel="closeSchemaModal"
    >
      <a-alert
        type="info"
        show-icon
        message="只读取表、字段和主外键元数据，不导入正式数据或样例值。"
        class="modal-alert"
      />
      <a-form layout="vertical">
        <a-form-item label="数据源">
          <a-select
            v-model:value="schemaSourceId"
            show-search
            option-filter-prop="label"
            :options="schemaSourceOptions"
            placeholder="选择活动数据源"
            @change="discoverSchema"
          />
        </a-form-item>
      </a-form>
      <a-spin :spinning="schemaDiscovering" tip="正在读取 Schema 元数据...">
        <div v-if="schemaDiscovery" class="schema-selection">
          <div class="schema-selection-summary">
            <span>选择要加入模型的表</span>
            <strong>{{ selectedSchemaTableKeys.length }} / {{ schemaDiscovery.tables.length }}</strong>
          </div>
          <a-checkbox-group v-model:value="selectedSchemaTableKeys" class="schema-table-list">
            <label v-for="table in schemaDiscovery.tables" :key="table.tableKey" class="schema-table-option">
              <a-checkbox :value="table.tableKey" />
              <span>
                <strong>{{ table.displayName }}</strong>
                <small>{{ table.schemaName ? `${table.schemaName}.` : '' }}{{ table.physicalTableName }}</small>
              </span>
              <a-tag>{{ table.kind }}</a-tag>
              <em>{{ table.columns.length }} 字段</em>
            </label>
          </a-checkbox-group>
          <a-alert
            v-for="warning in schemaDiscovery.warnings"
            :key="warning.code"
            type="warning"
            show-icon
            :message="warning.message"
            class="schema-warning"
          />
        </div>
        <a-empty v-else-if="schemaSourceId && !schemaDiscovering" description="未读取到 Schema" />
      </a-spin>
    </a-modal>

    <a-modal
      v-model:open="relationshipVisible"
      :title="editingRelationshipCode ? '编辑表关系' : '新建表关系'"
      width="760px"
      ok-text="应用"
      cancel-text="取消"
      :ok-button-props="{ 'aria-label': '应用' }"
      :cancel-button-props="{ 'aria-label': '取消' }"
      @ok="applyRelationship"
      @cancel="resetRelationshipForm"
    >
      <a-form ref="relationshipFormRef" :model="relationshipForm" :rules="relationshipRules" layout="vertical">
        <div class="modal-form-grid">
          <a-form-item label="关系编码" name="relationshipCode">
            <a-input v-model:value="relationshipForm.relationshipCode" :disabled="Boolean(editingRelationshipCode)" :maxlength="64" />
          </a-form-item>
          <a-form-item label="关系名称" name="relationshipName">
            <a-input v-model:value="relationshipForm.relationshipName" :maxlength="128" />
          </a-form-item>
          <a-form-item label="左表" name="leftTableCode">
            <a-select v-model:value="relationshipForm.leftTableCode" @change="syncRelationshipFields">
              <a-select-option v-for="table in definition.tables" :key="table.tableCode" :value="table.tableCode">{{ table.tableName }}</a-select-option>
            </a-select>
          </a-form-item>
          <a-form-item label="右表" name="rightTableCode">
            <a-select v-model:value="relationshipForm.rightTableCode" @change="syncRelationshipFields">
              <a-select-option v-for="table in definition.tables" :key="table.tableCode" :value="table.tableCode">{{ table.tableName }}</a-select-option>
            </a-select>
          </a-form-item>
          <a-form-item label="JOIN 类型" name="joinType">
            <a-select v-model:value="relationshipForm.joinType">
              <a-select-option value="inner">INNER JOIN</a-select-option>
              <a-select-option value="left">LEFT JOIN</a-select-option>
              <a-select-option value="right">RIGHT JOIN</a-select-option>
              <a-select-option value="full">FULL JOIN</a-select-option>
            </a-select>
          </a-form-item>
          <a-form-item label="关系基数" name="cardinality">
            <a-select v-model:value="relationshipForm.cardinality">
              <a-select-option value="one_to_one">一对一</a-select-option>
              <a-select-option value="one_to_many">一对多</a-select-option>
              <a-select-option value="many_to_one">多对一</a-select-option>
              <a-select-option value="many_to_many">多对多</a-select-option>
            </a-select>
          </a-form-item>
        </div>
        <a-form-item label="JOIN 条件">
          <div v-for="(condition, index) in relationshipForm.joinConditions" :key="index" class="join-condition-row">
            <a-select v-model:value="condition.leftFieldCode" placeholder="左表字段">
              <a-select-option v-for="field in relationshipLeftFields" :key="field.fieldCode" :value="field.fieldCode">{{ field.fieldName }} · {{ field.dataType }}</a-select-option>
            </a-select>
            <span>=</span>
            <a-select v-model:value="condition.rightFieldCode" placeholder="右表字段">
              <a-select-option v-for="field in relationshipRightFields" :key="field.fieldCode" :value="field.fieldCode">{{ field.fieldName }} · {{ field.dataType }}</a-select-option>
            </a-select>
            <a-button
              type="text"
              danger
              aria-label="删除 JOIN 条件"
              :disabled="relationshipForm.joinConditions.length === 1"
              @click="removeJoinCondition(index)"
            ><DeleteOutlined /></a-button>
          </div>
          <a-button
            type="dashed"
            block
            aria-label="增加 JOIN 条件"
            :disabled="relationshipForm.joinConditions.length >= 16"
            @click="addJoinCondition"
          ><PlusOutlined />增加条件</a-button>
        </a-form-item>
        <a-form-item label="业务说明">
          <a-textarea v-model:value="relationshipForm.description" :rows="2" :maxlength="512" />
        </a-form-item>
      </a-form>
    </a-modal>

    <a-modal
      v-model:open="metricVisible"
      :title="editingMetricCode ? '编辑业务指标' : '新建业务指标'"
      width="720px"
      ok-text="应用"
      cancel-text="取消"
      :ok-button-props="{ 'aria-label': '应用' }"
      :cancel-button-props="{ 'aria-label': '取消' }"
      @ok="applyMetric"
      @cancel="resetMetricForm"
    >
      <a-form ref="metricFormRef" :model="metricForm" :rules="metricRules" layout="vertical">
        <div class="modal-form-grid">
          <a-form-item label="指标编码" name="metricCode">
            <a-input v-model:value="metricForm.metricCode" :disabled="Boolean(editingMetricCode)" :maxlength="128" />
          </a-form-item>
          <a-form-item label="指标名称" name="metricName">
            <a-input v-model:value="metricForm.metricName" :maxlength="128" />
          </a-form-item>
        </div>
        <a-form-item label="指标公式" name="expression">
          <a-textarea v-model:value="metricForm.expression" :rows="4" :maxlength="4096" placeholder="SUM(order_amount)" />
        </a-form-item>
        <a-form-item label="依赖字段">
          <a-select v-model:value="metricForm.fieldDependencies" mode="multiple" show-search option-filter-prop="label" :options="fieldDependencyOptions" />
        </a-form-item>
        <a-form-item label="依赖指标">
          <a-select v-model:value="metricForm.metricDependencies" mode="multiple" show-search option-filter-prop="label" :options="metricDependencyOptions" />
        </a-form-item>
        <div class="modal-form-grid">
          <a-form-item label="显示格式">
            <a-input v-model:value="metricForm.displayFormat" :maxlength="64" placeholder="#，##0.00 / 0.0%" />
          </a-form-item>
          <a-form-item label="权威口径">
            <a-switch v-model:checked="metricForm.isAuthoritative" checked-children="是" un-checked-children="否" />
          </a-form-item>
        </div>
        <a-form-item label="业务说明">
          <a-textarea v-model:value="metricForm.description" :rows="3" :maxlength="512" />
        </a-form-item>
      </a-form>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router';
import { Empty, message, Modal } from 'ant-design-vue';
import {
  ArrowLeftOutlined,
  CalculatorOutlined,
  CloudUploadOutlined,
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  LinkOutlined,
  PlusOutlined,
  SafetyCertificateOutlined,
  SaveOutlined,
  SendOutlined,
  TableOutlined,
  WarningOutlined,
} from '@ant-design/icons-vue';
import { ApiError } from '@/services/api';
import { listDataSources } from '@/services/dataCenter';
import {
  createSemanticModelDraft,
  discoverDataSourceSchema,
  getSemanticModel,
  getSemanticModelVersion,
  publishSemanticModelVersion,
  saveSemanticModelDefinition,
  validateSemanticModelDefinition,
} from '@/services/semanticModel';
import type { DataSource } from '@/types/data-center';
import type {
  SchemaDiscoveryResponse,
  SemanticJoinType,
  SemanticModelDefinition,
  SemanticModelFieldDefinition,
  SemanticModelMetricDefinition,
  SemanticModelRelationshipDefinition,
  SemanticModelSnapshot,
  SemanticModelTableDefinition,
  SemanticModelValidationIssue,
  SemanticModelValidationResult,
  SemanticModelVersionRecord,
  SemanticRelationshipCardinality,
} from '@/types/semantic-model';
import SemanticRelationshipCanvas from './SemanticRelationshipCanvas.vue';
import {
  cloneSemanticModelDefinition,
  emptySemanticModelDefinition,
  mergeDiscoveredSourceDefinition,
  selectedTableKeysForSource,
} from './semanticModelWorkbench';

const route = useRoute();
const router = useRouter();
const simpleEmptyImage = Empty.PRESENTED_IMAGE_SIMPLE;
const loading = ref(true);
const loadError = ref<unknown>();
const snapshot = ref<SemanticModelSnapshot>();
const versions = ref<SemanticModelVersionRecord[]>([]);
const selectedVersionId = ref('');
const definition = ref<SemanticModelDefinition>(emptySemanticModelDefinition());
const persistedDefinition = ref('');
const selectedKey = ref('');
const validationResult = ref<SemanticModelValidationResult>();
const validating = ref(false);
const saving = ref(false);
const publishing = ref(false);
const dataSources = ref<DataSource[]>([]);

const schemaVisible = ref(false);
const schemaSourceId = ref<string>();
const schemaDiscovery = ref<SchemaDiscoveryResponse>();
const selectedSchemaTableKeys = ref<string[]>([]);
const schemaDiscovering = ref(false);
const schemaApplying = ref(false);

const relationshipVisible = ref(false);
const relationshipFormRef = ref();
const editingRelationshipCode = ref('');
const relationshipForm = reactive<SemanticModelRelationshipDefinition>({
  relationshipCode: '',
  relationshipName: '',
  leftTableCode: '',
  rightTableCode: '',
  joinType: 'left',
  cardinality: 'many_to_one',
  joinConditions: [{ leftFieldCode: '', rightFieldCode: '', operator: 'eq' }],
  description: null,
  sortNo: 0,
});
const relationshipRules = {
  relationshipCode: [
    { required: true, message: '请输入关系编码', trigger: 'blur' },
    { pattern: /^[A-Za-z][A-Za-z0-9_]*$/, message: '编码格式无效', trigger: 'blur' },
  ],
  relationshipName: [{ required: true, message: '请输入关系名称', trigger: 'blur' }],
  leftTableCode: [{ required: true, message: '请选择左表', trigger: 'change' }],
  rightTableCode: [{ required: true, message: '请选择右表', trigger: 'change' }],
};

const metricVisible = ref(false);
const metricFormRef = ref();
const editingMetricCode = ref('');
const metricForm = reactive<SemanticModelMetricDefinition>({
  metricCode: '',
  metricName: '',
  expression: '',
  fieldDependencies: [],
  metricDependencies: [],
  displayFormat: null,
  description: null,
  isAuthoritative: false,
  sortNo: 0,
});
const metricRules = {
  metricCode: [
    { required: true, message: '请输入指标编码', trigger: 'blur' },
    { pattern: /^[A-Za-z][A-Za-z0-9_]*$/, message: '编码格式无效', trigger: 'blur' },
  ],
  metricName: [{ required: true, message: '请输入指标名称', trigger: 'blur' }],
  expression: [{ required: true, message: '请输入指标公式', trigger: 'blur' }],
};

const modelId = computed(() => String(route.params.modelId || ''));
const isReadonly = computed(() => snapshot.value?.version.status !== 'draft');
const dirty = computed(
  () =>
    Boolean(snapshot.value) &&
    JSON.stringify(definition.value) !== persistedDefinition.value,
);
const supportedDataSources = computed(() =>
  dataSources.value.filter(
    (source) =>
      source.status === 'active' &&
      ['postgresql', 'postgres', 'pg', 'mysql', 'excel', 'xlsx', 'xls', 'csv'].includes(
        String(source.sourceType || '').trim().toLowerCase(),
      ),
  ),
);
const dataSourceById = computed(
  () => new Map(dataSources.value.map((source) => [source.id, source])),
);
const modelSources = computed(() => {
  const grouped = new Map<string, SemanticModelTableDefinition[]>();
  for (const table of definition.value.tables) {
    const tables = grouped.get(table.sourceId) ?? [];
    tables.push(table);
    grouped.set(table.sourceId, tables);
  }
  return [...grouped].map(([sourceId, tables]) => ({
    sourceId,
    sourceName: dataSourceById.value.get(sourceId)?.sourceName || `数据源 ${sourceId}`,
    tables,
  }));
});
const selectedTable = computed(() => {
  if (!selectedKey.value.startsWith('table:')) return undefined;
  return definition.value.tables.find(
    (table) => table.tableCode === selectedKey.value.slice(6),
  );
});
const selectedField = computed(() => {
  if (!selectedKey.value.startsWith('field:')) return undefined;
  return definition.value.fields.find(
    (field) => field.fieldCode === selectedKey.value.slice(6),
  );
});
const selectedRelationship = computed(() => {
  if (!selectedKey.value.startsWith('relationship:')) return undefined;
  return definition.value.relationships.find(
    (relationship) =>
      relationship.relationshipCode === selectedKey.value.slice(13),
  );
});
const selectedMetric = computed(() => {
  if (!selectedKey.value.startsWith('metric:')) return undefined;
  return definition.value.metrics.find(
    (metric) => metric.metricCode === selectedKey.value.slice(7),
  );
});
const inspectorSubtitle = computed(() => {
  if (selectedTable.value) return '数据表';
  if (selectedField.value) return '字段';
  if (selectedRelationship.value) return '表关系';
  if (selectedMetric.value) return '业务指标';
  return '未选择资源';
});
const schemaSourceOptions = computed(() =>
  supportedDataSources.value.map((source) => ({
    value: source.id,
    label: `${source.sourceName} · ${source.sourceType}`,
  })),
);
const relationshipLeftFields = computed(() =>
  fieldsForTable(relationshipForm.leftTableCode),
);
const relationshipRightFields = computed(() =>
  fieldsForTable(relationshipForm.rightTableCode),
);
const fieldDependencyOptions = computed(() =>
  definition.value.fields.map((field) => ({
    value: field.fieldCode,
    label: `${tableName(field.tableCode)} / ${field.fieldName} (${field.fieldCode})`,
  })),
);
const metricDependencyOptions = computed(() =>
  definition.value.metrics
    .filter((metric) => metric.metricCode !== editingMetricCode.value)
    .map((metric) => ({ value: metric.metricCode, label: metric.metricName })),
);

function extractDefinition(value: SemanticModelSnapshot): SemanticModelDefinition {
  return {
    tables: value.tables,
    fields: value.fields,
    relationships: value.relationships,
    metrics: value.metrics,
  };
}

function setSnapshot(value: SemanticModelSnapshot) {
  snapshot.value = value;
  selectedVersionId.value = value.version.id;
  definition.value = cloneSemanticModelDefinition(extractDefinition(value));
  persistedDefinition.value = JSON.stringify(definition.value);
  validationResult.value = undefined;
  selectedKey.value = definition.value.tables[0]
    ? `table:${definition.value.tables[0].tableCode}`
    : '';
  void router.replace({
    name: 'SemanticModelWorkbench',
    params: { modelId: modelId.value },
    query: { versionId: value.version.id },
  });
}

async function loadDataSources() {
  const loaded: DataSource[] = [];
  for (let pageNo = 1; pageNo <= 20; pageNo += 1) {
    const result = await listDataSources('', pageNo, 100);
    loaded.push(...result.list);
    if (loaded.length >= result.total || result.list.length === 0) break;
  }
  dataSources.value = loaded;
}

async function loadWorkbench() {
  loading.value = true;
  loadError.value = undefined;
  try {
    const [detail] = await Promise.all([
      getSemanticModel(modelId.value),
      loadDataSources(),
    ]);
    versions.value = detail.versions;
    const requestedVersionId = String(route.query.versionId || '');
    const selectedVersion = detail.versions.find(
      (version) => version.id === requestedVersionId,
    );
    const target =
      selectedVersion ||
      detail.versions.find((version) => version.status === 'draft') ||
      detail.versions.find(
        (version) => version.id === detail.model.currentPublishedVersionId,
      ) ||
      detail.versions[0];
    if (!target) throw new Error('语义模型没有可用版本');
    setSnapshot(await getSemanticModelVersion(target.id));
  } catch (error) {
    loadError.value = error;
  } finally {
    loading.value = false;
  }
}

function confirmDiscard(onConfirm: () => void) {
  if (!dirty.value) {
    onConfirm();
    return;
  }
  Modal.confirm({
    title: '放弃未保存修改？',
    content: '切换版本后，当前草稿尚未保存的修改将丢失。',
    okText: '放弃并继续',
    cancelText: '继续编辑',
    onOk: onConfirm,
  });
}

function changeVersion(versionId: string) {
  if (versionId === selectedVersionId.value) return;
  confirmDiscard(async () => {
    loading.value = true;
    try {
      setSnapshot(await getSemanticModelVersion(versionId));
    } catch (error) {
      message.error(errorMessage(error));
    } finally {
      loading.value = false;
    }
  });
}

function goBack() {
  void router.push({ name: 'SemanticModels' });
}

async function createDraftFromCurrent() {
  if (!snapshot.value) return;
  loading.value = true;
  try {
    const created = await createSemanticModelDraft(
      modelId.value,
      snapshot.value.version.id,
    );
    const detail = await getSemanticModel(modelId.value);
    versions.value = detail.versions;
    setSnapshot(created);
    message.success(`已创建 v${created.version.versionNo} 草稿`);
  } catch (error) {
    message.error(errorMessage(error));
  } finally {
    loading.value = false;
  }
}

function fieldsForTable(tableCode: string) {
  return definition.value.fields
    .filter((field) => field.tableCode === tableCode)
    .sort((left, right) => left.sortNo - right.sortNo);
}

function selectTable(tableCode: string) {
  selectedKey.value = `table:${tableCode}`;
}

function selectField(fieldCode: string) {
  selectedKey.value = `field:${fieldCode}`;
}

function selectRelationship(relationshipCode: string) {
  selectedKey.value = `relationship:${relationshipCode}`;
}

function selectMetric(metricCode: string) {
  selectedKey.value = `metric:${metricCode}`;
}

function markChanged() {
  validationResult.value = undefined;
}

function physicalTableLabel(table: SemanticModelTableDefinition) {
  return `${table.schemaName ? `${table.schemaName}.` : ''}${table.physicalTableName}`;
}

function tableName(tableCode: string) {
  return (
    definition.value.tables.find((table) => table.tableCode === tableCode)
      ?.tableName || tableCode
  );
}

function joinLabel(joinType: SemanticJoinType) {
  return `${joinType.toUpperCase()} JOIN`;
}

function cardinalityLabel(cardinality: SemanticRelationshipCardinality) {
  return {
    one_to_one: '一对一',
    one_to_many: '一对多',
    many_to_one: '多对一',
    many_to_many: '多对多',
  }[cardinality];
}

async function runValidation(showSuccess = false) {
  if (!snapshot.value || isReadonly.value) return undefined;
  validating.value = true;
  try {
    const result = await validateSemanticModelDefinition(
      snapshot.value.version.id,
      definition.value,
      snapshot.value.version.definitionRevision,
    );
    validationResult.value = result;
    if (showSuccess) {
      if (result.valid) message.success('语义模型校验通过');
      else message.warning(`发现 ${result.issues.length} 项问题`);
    }
    return result;
  } catch (error) {
    applyValidationError(error);
    message.error(errorMessage(error));
    return undefined;
  } finally {
    validating.value = false;
  }
}

async function saveDefinition(showSuccess = true) {
  if (!snapshot.value || isReadonly.value) return false;
  saving.value = true;
  try {
    const saved = await saveSemanticModelDefinition(
      snapshot.value.version.id,
      definition.value,
      snapshot.value.version.definitionRevision,
    );
    snapshot.value = saved;
    definition.value = cloneSemanticModelDefinition(extractDefinition(saved));
    persistedDefinition.value = JSON.stringify(definition.value);
    validationResult.value = saved.validation;
    if (showSuccess) message.success('草稿已保存');
    return true;
  } catch (error) {
    applyValidationError(error);
    const data = apiErrorData(error);
    if (data?.code === 'SEMANTIC_MODEL_REVISION_CONFLICT') {
      message.error('草稿已被其他操作更新，请重新加载后再保存');
    } else {
      message.error(errorMessage(error));
    }
    return false;
  } finally {
    saving.value = false;
  }
}

async function publishVersion() {
  if (!snapshot.value || isReadonly.value) return;
  publishing.value = true;
  try {
    const validation = await runValidation();
    if (!validation?.valid) {
      message.error('模型校验未通过，不能发布');
      return;
    }
    if (dirty.value && !(await saveDefinition(false))) return;
    const published = await publishSemanticModelVersion(
      snapshot.value.version.id,
      snapshot.value.version.definitionRevision,
    );
    const detail = await getSemanticModel(modelId.value);
    versions.value = detail.versions;
    setSnapshot(published);
    message.success(`v${published.version.versionNo} 已发布`);
  } catch (error) {
    applyValidationError(error);
    message.error(errorMessage(error));
  } finally {
    publishing.value = false;
  }
}

function openSchemaModal() {
  if (isReadonly.value) return;
  schemaVisible.value = true;
  schemaDiscovery.value = undefined;
  selectedSchemaTableKeys.value = [];
  const firstCurrentSource = definition.value.tables[0]?.sourceId;
  schemaSourceId.value = supportedDataSources.value.some(
    (source) => source.id === firstCurrentSource,
  )
    ? firstCurrentSource
    : supportedDataSources.value[0]?.id;
  if (schemaSourceId.value) void discoverSchema(schemaSourceId.value);
}

function closeSchemaModal() {
  schemaVisible.value = false;
  schemaDiscovery.value = undefined;
  selectedSchemaTableKeys.value = [];
}

async function discoverSchema(sourceId: string) {
  schemaSourceId.value = sourceId;
  schemaDiscovering.value = true;
  schemaDiscovery.value = undefined;
  selectedSchemaTableKeys.value = [];
  try {
    const discovered = await discoverDataSourceSchema(sourceId, []);
    schemaDiscovery.value = discovered;
    selectedSchemaTableKeys.value = selectedTableKeysForSource(
      definition.value,
      sourceId,
      discovered.tables,
    );
  } catch (error) {
    message.error(errorMessage(error));
  } finally {
    schemaDiscovering.value = false;
  }
}

async function applySchemaSelection() {
  if (!schemaSourceId.value || selectedSchemaTableKeys.value.length === 0) return;
  if (selectedSchemaTableKeys.value.length > 128) {
    message.warning('一次最多选择 128 张表');
    return;
  }
  schemaApplying.value = true;
  try {
    const discovered = await discoverDataSourceSchema(
      schemaSourceId.value,
      selectedSchemaTableKeys.value,
    );
    const merged = mergeDiscoveredSourceDefinition(
      definition.value,
      schemaSourceId.value,
      discovered.semanticDraft,
    );
    const removalCount =
      merged.impact.removedTableCodes.length +
      merged.impact.removedFieldCodes.length +
      merged.impact.removedRelationshipCodes.length +
      merged.impact.removedMetricCodes.length;
    const apply = () => {
      definition.value = merged.definition;
      validationResult.value = undefined;
      selectedKey.value = merged.definition.tables[0]
        ? `table:${merged.definition.tables[0].tableCode}`
        : '';
      closeSchemaModal();
      message.success('Schema 已应用到当前草稿，请保存后生效');
    };
    if (removalCount > 0) {
      Modal.confirm({
        title: 'Schema 变更会移除依赖',
        content: `将移除 ${merged.impact.removedTableCodes.length} 张表、${merged.impact.removedRelationshipCodes.length} 条关系和 ${merged.impact.removedMetricCodes.length} 个指标。是否继续？`,
        okText: '确认应用',
        cancelText: '取消',
        onOk: apply,
      });
    } else {
      apply();
    }
  } catch (error) {
    message.error(errorMessage(error));
  } finally {
    schemaApplying.value = false;
  }
}

function resetRelationshipForm() {
  editingRelationshipCode.value = '';
  Object.assign(relationshipForm, {
    relationshipCode: '',
    relationshipName: '',
    leftTableCode: '',
    rightTableCode: '',
    joinType: 'left' as SemanticJoinType,
    cardinality: 'many_to_one' as SemanticRelationshipCardinality,
    joinConditions: [{ leftFieldCode: '', rightFieldCode: '', operator: 'eq' as const }],
    description: null,
    sortNo: definition.value.relationships.length,
  });
  relationshipFormRef.value?.clearValidate?.();
}

function openRelationshipModal(
  relationship?: SemanticModelRelationshipDefinition,
) {
  resetRelationshipForm();
  if (relationship) {
    editingRelationshipCode.value = relationship.relationshipCode;
    Object.assign(
      relationshipForm,
      cloneSemanticModelDefinition({
        tables: [],
        fields: [],
        relationships: [relationship],
        metrics: [],
      }).relationships[0],
    );
  } else if (definition.value.tables.length >= 2) {
    relationshipForm.leftTableCode = definition.value.tables[0].tableCode;
    relationshipForm.rightTableCode = definition.value.tables[1].tableCode;
    relationshipForm.relationshipCode = `${relationshipForm.leftTableCode}_${relationshipForm.rightTableCode}`.slice(0, 64);
    relationshipForm.relationshipName = `${definition.value.tables[0].tableName} - ${definition.value.tables[1].tableName}`;
    syncRelationshipFields();
  }
  relationshipVisible.value = true;
}

function syncRelationshipFields() {
  const leftCodes = new Set(relationshipLeftFields.value.map((field) => field.fieldCode));
  const rightCodes = new Set(relationshipRightFields.value.map((field) => field.fieldCode));
  relationshipForm.joinConditions = relationshipForm.joinConditions.map(
    (condition) => ({
      leftFieldCode: leftCodes.has(condition.leftFieldCode)
        ? condition.leftFieldCode
        : '',
      rightFieldCode: rightCodes.has(condition.rightFieldCode)
        ? condition.rightFieldCode
        : '',
      operator: 'eq',
    }),
  );
}

function addJoinCondition() {
  relationshipForm.joinConditions.push({
    leftFieldCode: '',
    rightFieldCode: '',
    operator: 'eq',
  });
}

function removeJoinCondition(index: number) {
  relationshipForm.joinConditions.splice(index, 1);
}

async function applyRelationship() {
  try {
    await relationshipFormRef.value?.validate();
    if (relationshipForm.leftTableCode === relationshipForm.rightTableCode) {
      message.warning('关系左右表不能相同');
      return;
    }
    if (
      relationshipForm.joinConditions.some(
        (condition) => !condition.leftFieldCode || !condition.rightFieldCode,
      )
    ) {
      message.warning('请完整选择 JOIN 条件字段');
      return;
    }
    const duplicate = definition.value.relationships.some(
      (relationship) =>
        relationship.relationshipCode === relationshipForm.relationshipCode &&
        relationship.relationshipCode !== editingRelationshipCode.value,
    );
    if (duplicate) {
      message.warning('关系编码已存在');
      return;
    }
    const next = JSON.parse(JSON.stringify(relationshipForm)) as SemanticModelRelationshipDefinition;
    const index = definition.value.relationships.findIndex(
      (relationship) =>
        relationship.relationshipCode === editingRelationshipCode.value,
    );
    if (index >= 0) definition.value.relationships[index] = next;
    else definition.value.relationships.push(next);
    definition.value.relationships.forEach(
      (relationship, relationshipIndex) =>
        (relationship.sortNo = relationshipIndex),
    );
    relationshipVisible.value = false;
    selectRelationship(next.relationshipCode);
    validationResult.value = undefined;
  } catch (error) {
    if (error && typeof error === 'object' && 'errorFields' in error) return;
    message.error(errorMessage(error));
  }
}

function deleteRelationship(relationshipCode: string) {
  definition.value.relationships = definition.value.relationships
    .filter((relationship) => relationship.relationshipCode !== relationshipCode)
    .map((relationship, index) => ({ ...relationship, sortNo: index }));
  selectedKey.value = '';
  validationResult.value = undefined;
}

function resetMetricForm() {
  editingMetricCode.value = '';
  Object.assign(metricForm, {
    metricCode: '',
    metricName: '',
    expression: '',
    fieldDependencies: [],
    metricDependencies: [],
    displayFormat: null,
    description: null,
    isAuthoritative: false,
    sortNo: definition.value.metrics.length,
  });
  metricFormRef.value?.clearValidate?.();
}

function openMetricModal(metric?: SemanticModelMetricDefinition) {
  resetMetricForm();
  if (metric) {
    editingMetricCode.value = metric.metricCode;
    Object.assign(metricForm, JSON.parse(JSON.stringify(metric)));
  }
  metricVisible.value = true;
}

async function applyMetric() {
  try {
    await metricFormRef.value?.validate();
    const duplicate = definition.value.metrics.some(
      (metric) =>
        metric.metricCode === metricForm.metricCode &&
        metric.metricCode !== editingMetricCode.value,
    );
    if (duplicate) {
      message.warning('指标编码已存在');
      return;
    }
    const next = JSON.parse(JSON.stringify(metricForm)) as SemanticModelMetricDefinition;
    const index = definition.value.metrics.findIndex(
      (metric) => metric.metricCode === editingMetricCode.value,
    );
    if (index >= 0) definition.value.metrics[index] = next;
    else definition.value.metrics.push(next);
    definition.value.metrics.forEach(
      (metric, metricIndex) => (metric.sortNo = metricIndex),
    );
    metricVisible.value = false;
    selectMetric(next.metricCode);
    validationResult.value = undefined;
  } catch (error) {
    if (error && typeof error === 'object' && 'errorFields' in error) return;
    message.error(errorMessage(error));
  }
}

function deleteMetric(metricCode: string) {
  const removed = new Set([metricCode]);
  for (;;) {
    const before = removed.size;
    for (const metric of definition.value.metrics) {
      if (metric.metricDependencies.some((dependency) => removed.has(dependency))) {
        removed.add(metric.metricCode);
      }
    }
    if (removed.size === before) break;
  }
  definition.value.metrics = definition.value.metrics
    .filter((metric) => !removed.has(metric.metricCode))
    .map((metric, index) => ({ ...metric, sortNo: index }));
  selectedKey.value = '';
  validationResult.value = undefined;
}

function focusValidationIssue(path: string) {
  const indexMatch = path.match(/^(tables|fields|relationships|metrics)\[(\d+)\]/);
  if (!indexMatch) return;
  const index = Number(indexMatch[2]);
  if (indexMatch[1] === 'tables' && definition.value.tables[index]) {
    selectTable(definition.value.tables[index].tableCode);
  } else if (indexMatch[1] === 'fields' && definition.value.fields[index]) {
    selectField(definition.value.fields[index].fieldCode);
  } else if (
    indexMatch[1] === 'relationships' &&
    definition.value.relationships[index]
  ) {
    selectRelationship(definition.value.relationships[index].relationshipCode);
  } else if (indexMatch[1] === 'metrics' && definition.value.metrics[index]) {
    selectMetric(definition.value.metrics[index].metricCode);
  }
}

function apiErrorData(error: unknown): Record<string, unknown> | undefined {
  if (!(error instanceof ApiError) || !error.data || typeof error.data !== 'object') {
    return undefined;
  }
  return error.data as Record<string, unknown>;
}

function applyValidationError(error: unknown) {
  const data = apiErrorData(error);
  const issues = Array.isArray(data?.issues)
    ? (data?.issues as SemanticModelValidationIssue[])
    : undefined;
  if (issues) validationResult.value = { valid: false, issues };
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : '操作失败，请稍后重试';
}

function confirmBrowserUnload(event: BeforeUnloadEvent) {
  if (!dirty.value) return;
  event.preventDefault();
  event.returnValue = '';
}

onBeforeRouteLeave((_to, _from, next) => {
  if (!dirty.value) {
    next();
    return;
  }
  Modal.confirm({
    title: '离开并放弃未保存修改？',
    content: '当前草稿尚未保存，离开后这些修改将丢失。',
    okText: '放弃并离开',
    cancelText: '继续编辑',
    onOk: () => next(),
    onCancel: () => next(false),
  });
});

onMounted(() => {
  window.addEventListener('beforeunload', confirmBrowserUnload);
  void loadWorkbench();
});
onBeforeUnmount(() =>
  window.removeEventListener('beforeunload', confirmBrowserUnload),
);
</script>

<style scoped>
.semantic-workbench {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--product-glass-page-background);
}

.workbench-header {
  display: flex;
  flex: 0 0 60px;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--product-glass-border);
  background: var(--product-glass-shell-background);
  box-shadow: var(--product-glass-shadow-panel);
  backdrop-filter: blur(18px) saturate(140%);
  -webkit-backdrop-filter: blur(18px) saturate(140%);
}

.header-identity,
.header-actions,
.model-heading-line,
.canvas-toolbar,
.canvas-summary,
.panel-heading,
.source-heading,
.validation-heading,
.inspector-card-title,
.schema-selection-summary {
  display: flex;
  align-items: center;
}

.header-identity,
.header-actions {
  gap: 10px;
}

.header-actions {
  justify-content: flex-end;
  min-width: 0;
}

.model-heading {
  display: grid;
  min-width: 160px;
}

.model-heading-line {
  gap: 8px;
}

.model-heading strong {
  max-width: 320px;
  overflow: hidden;
  color: #172033;
  font-size: 15px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.model-heading > span {
  color: #8491a5;
  font-size: 11px;
}

.dirty-indicator {
  color: #bd6a13;
  font-size: 11px;
}

.dirty-indicator::before {
  display: inline-block;
  width: 6px;
  height: 6px;
  margin-right: 5px;
  border-radius: 50%;
  background: #d78a2c;
  content: '';
}

.version-select {
  width: 150px;
}

.workbench-loading {
  display: block;
  flex: 1;
  min-height: 0;
}

.workbench-loading :deep(.ant-spin-container),
.workbench-loading :deep(.ant-spin-nested-loading) {
  height: 100%;
}

.workbench-error {
  display: grid;
  height: 100%;
  place-items: center;
}

.workbench-body {
  display: grid;
  grid-template-columns: 272px minmax(420px, 1fr) 324px;
  height: 100%;
  min-height: 0;
}

.resource-panel,
.inspector-panel,
.canvas-panel {
  min-width: 0;
  min-height: 0;
  background: var(--product-glass-panel-background);
  box-shadow: var(--product-glass-shadow-panel);
  backdrop-filter: blur(18px) saturate(140%);
  -webkit-backdrop-filter: blur(18px) saturate(140%);
}

.resource-panel {
  border-right: 1px solid var(--product-glass-border);
}

.inspector-panel {
  border-left: 1px solid var(--product-glass-border);
}

.panel-heading,
.canvas-toolbar {
  min-height: 50px;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--product-glass-border);
}

.panel-heading > div,
.canvas-summary {
  display: grid;
  min-width: 0;
}

.panel-heading strong,
.canvas-summary strong {
  color: #243047;
  font-size: 13px;
}

.panel-heading span,
.canvas-summary span {
  color: #8491a5;
  font-size: 11px;
}

.resource-scroll,
.inspector-scroll {
  height: calc(100% - 50px);
  overflow: auto;
}

.source-group,
.relationship-group,
.metric-group {
  padding: 10px 8px;
  border-bottom: 1px solid var(--product-glass-border);
}

.source-heading {
  justify-content: space-between;
  gap: 8px;
  padding: 0 6px 8px;
  color: #64748b;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
}

.resource-table {
  margin-bottom: 6px;
}

.resource-table-button,
.resource-field-button,
.resource-metric-button {
  display: grid;
  align-items: center;
  width: 100%;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: #334155;
  text-align: left;
  cursor: pointer;
}

.resource-table-button {
  grid-template-columns: 16px minmax(0, 1fr) auto;
  gap: 7px;
  min-height: 32px;
  padding: 5px 7px;
  font-size: 12px;
  font-weight: 600;
}

.resource-field-button {
  grid-template-columns: 7px minmax(0, 1fr) auto;
  gap: 7px;
  min-height: 28px;
  padding: 4px 7px 4px 30px;
  font-size: 12px;
}

.resource-metric-button {
  grid-template-columns: 16px minmax(0, 1fr) auto;
  gap: 7px;
  min-height: 32px;
  padding: 5px 7px;
  font-size: 12px;
}

.resource-table-button:hover,
.resource-field-button:hover,
.resource-metric-button:hover,
.resource-table-button.selected,
.resource-field-button.selected,
.resource-metric-button.selected {
  background: var(--product-glass-table-row-hover-background);
  color: var(--product-color-primary);
}

.resource-table-button span,
.resource-field-button span,
.resource-metric-button span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.resource-table-button small,
.resource-field-button small {
  color: #8a96a8;
  font-size: 10px;
  font-weight: 400;
}

.field-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #7c8aa5;
}

.field-dot--dimension {
  background: #2f8f78;
}

.field-dot--measure {
  background: #d18b27;
}

.field-dot--attribute {
  background: #7b61a8;
}

.compact-empty {
  margin: 12px 0;
}

.canvas-panel {
  display: grid;
  grid-template-rows: 50px minmax(0, 1fr);
}

.inspector-scroll {
  padding: 12px;
}

.inspector-scroll :deep(.ant-form-item) {
  margin-bottom: 12px;
}

.form-grid-2,
.modal-form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.switch-list {
  display: grid;
  gap: 8px;
  margin-bottom: 12px;
  padding: 10px;
  border: 1px solid var(--product-glass-border);
  border-radius: 4px;
  background: var(--product-glass-control-background);
}

.switch-list label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  color: #475569;
  font-size: 12px;
}

.readonly-meta,
.inspector-card dl {
  display: grid;
  grid-template-columns: 76px minmax(0, 1fr);
  gap: 6px 10px;
  margin: 0;
  font-size: 12px;
}

.readonly-meta span,
.inspector-card dt {
  color: #8491a5;
}

.readonly-meta strong,
.inspector-card dd {
  min-width: 0;
  margin: 0;
  color: #334155;
  overflow-wrap: anywhere;
}

.inspector-card {
  padding: 12px;
  border: 1px solid var(--product-glass-border);
  border-radius: 5px;
  background: var(--product-glass-control-background);
}

.inspector-card-title {
  gap: 7px;
  margin-bottom: 14px;
  color: #25324a;
}

.inspector-actions {
  margin-top: 16px;
}

.metric-expression {
  display: block;
  margin-bottom: 14px;
  padding: 9px;
  border: 1px solid var(--product-glass-border);
  border-radius: 4px;
  background: var(--product-glass-input-background);
  color: #2b4f80;
  font-size: 11px;
  white-space: pre-wrap;
}

.metric-description {
  margin: 12px 0 0;
  color: #64748b;
  font-size: 12px;
  line-height: 1.6;
}

.inspector-empty {
  margin: 36px 0;
}

.validation-panel {
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid var(--product-glass-border);
}

.validation-heading {
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}

.validation-heading strong {
  color: #334155;
  font-size: 12px;
}

.validation-heading > span,
.validation-panel > p {
  color: #8491a5;
  font-size: 11px;
}

.validation-issues {
  display: grid;
  gap: 6px;
}

.validation-issues button {
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr);
  gap: 3px 7px;
  padding: 8px;
  border: 1px solid #f1d8c6;
  border-radius: 4px;
  background: var(--product-color-warning-soft);
  color: #9a4d18;
  text-align: left;
  cursor: pointer;
}

.validation-issues small {
  grid-column: 2;
  color: #ae7955;
  font-size: 9px;
}

.modal-alert {
  margin-bottom: 16px;
}

.schema-selection {
  min-height: 240px;
}

.schema-selection-summary {
  justify-content: space-between;
  margin-bottom: 8px;
  color: #475569;
  font-size: 12px;
}

.schema-table-list {
  display: grid;
  max-height: 380px;
  overflow: auto;
  border: 1px solid var(--product-glass-border);
  border-radius: 5px;
}

.schema-table-option {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto 58px;
  align-items: center;
  gap: 10px;
  min-height: 48px;
  padding: 7px 10px;
  border-bottom: 1px solid var(--product-glass-border);
  cursor: pointer;
}

.schema-table-option:last-child {
  border-bottom: 0;
}

.schema-table-option > span {
  display: grid;
  min-width: 0;
}

.schema-table-option strong,
.schema-table-option small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.schema-table-option small,
.schema-table-option em {
  color: #8491a5;
  font-size: 10px;
  font-style: normal;
}

.schema-warning {
  margin-top: 8px;
}

.join-condition-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 18px minmax(0, 1fr) 32px;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.join-condition-row > span {
  color: #64748b;
  text-align: center;
}

@media (max-width: 1180px) {
  .workbench-body {
    grid-template-columns: 230px minmax(380px, 1fr) 290px;
  }

  .header-actions :deep(.ant-btn > span:not(.anticon)) {
    display: none;
  }
}

@media (max-width: 900px) {
  .workbench-header {
    flex-wrap: wrap;
    min-height: 96px;
  }

  .workbench-body {
    grid-template-columns: 1fr;
    grid-template-rows: 220px minmax(520px, 1fr) auto;
    overflow: auto;
  }

  .resource-panel,
  .inspector-panel {
    border: 0;
    border-bottom: 1px solid var(--product-glass-border);
  }

  .inspector-panel {
    min-height: 420px;
  }

  .canvas-panel {
    min-height: 520px;
  }
}
</style>
