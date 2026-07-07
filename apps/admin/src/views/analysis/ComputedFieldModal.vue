<template>
  <a-modal
    :visible="visible"
    title="计算字段"
    width="820px"
    :confirm-loading="saving"
    @ok="handleOk"
    @cancel="handleCancel"
    :maskClosable="false"
  >
    <!-- 字段名 -->
    <div style="margin-bottom:16px;">
      <span style="font-weight:600;margin-right:12px;">新增字段</span>
      <a-input
        v-model:value="fieldName"
        placeholder="输入新字段名称，如：利润率"
        style="width:260px;"
        :status="nameError ? 'error' : ''"
      />
      <span v-if="nameError" style="color:#ff4d4f;font-size:12px;margin-left:8px;">{{ nameError }}</span>
    </div>

    <!-- 公式编辑区 -->
    <div style="margin-bottom:12px;">
      <div style="font-weight:600;margin-bottom:6px;">公式</div>
      <a-textarea
        ref="formulaTextareaRef"
        v-model:value="formula"
        :rows="3"
        placeholder="例如：[实际金额（元）] - [销售金额（元）]"
        style="font-family:'Consolas','Monaco',monospace;font-size:14px;"
        @input="onFormulaInput"
      />
    </div>

    <!-- 验证按钮 -->
    <div style="margin-bottom:16px;">
      <a-space>
        <a-button size="small" @click="validateFormula" :loading="validating">
          <CheckOutlined v-if="!validating" /> 验证公式
        </a-button>
        <span v-if="validateMsg" :style="{ color: validateOk ? '#52c41a' : '#ff4d4f', fontSize:'12px' }">
          {{ validateOk ? '✓' : '✗' }} {{ validateMsg }}
        </span>
      </a-space>
    </div>

    <!-- 三栏布局 -->
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;border-top:1px solid #f0f0f0;padding-top:12px;">
      <!-- 左：可选字段 -->
      <div>
        <div style="font-weight:600;font-size:13px;margin-bottom:6px;">可选字段</div>
        <a-input
          v-model:value="fieldSearch"
          placeholder="搜索字段..."
          size="small"
          style="margin-bottom:8px;"
          allow-clear
        />
        <div style="max-height:200px;overflow-y:auto;">
          <template v-for="group in filteredFieldGroups" :key="group.type">
            <div style="font-size:11px;color:#999;margin:6px 0 2px;">{{ group.type }}</div>
            <a-tag
              v-for="f in group.fields"
              :key="f.code"
              style="cursor:pointer;margin:2px;display:inline-block;"
              :color="f.code === hoveredField ? 'blue' : 'default'"
              @click="insertFieldRef(f)"
              @mouseenter="hoveredField = f.code"
              @mouseleave="hoveredField = null"
            >
              {{ f.name }}
            </a-tag>
          </template>
          <a-empty v-if="filteredFieldGroups.length === 0" description="无匹配字段" :image="false" style="margin-top:16px;" />
        </div>
      </div>

      <!-- 中：函数列表 -->
      <div>
        <div style="font-weight:600;font-size:13px;margin-bottom:6px;">函数</div>
        <a-input
          v-model:value="funcSearch"
          placeholder="搜索函数..."
          size="small"
          style="margin-bottom:8px;"
          allow-clear
        />
        <div style="max-height:200px;overflow-y:auto;">
          <template v-for="group in filteredFuncGroups" :key="group.type">
            <div style="font-size:11px;color:#999;margin:6px 0 2px;">{{ group.type }}</div>
            <a-tag
              v-for="fn in group.funcs"
              :key="fn.name"
              style="cursor:pointer;margin:2px;display:inline-block;"
              @click="insertFunction(fn)"
            >
              {{ fn.name }}
            </a-tag>
          </template>
        </div>
      </div>

      <!-- 右：帮助 -->
      <div>
        <div style="font-weight:600;font-size:13px;margin-bottom:6px;">说明</div>
        <div style="font-size:12px;color:#666;line-height:1.8;">
          <div>• 字段用 <b>[字段名]</b> 引用</div>
          <div>• 点击左侧字段名插入</div>
          <div>• 支持运算符：<b>+ - * / ( )</b></div>
          <div style="margin-top:8px;"><b>示例：</b></div>
          <div style="background:#fafafa;padding:4px 8px;border-radius:4px;font-family:monospace;font-size:11px;">
            [金额] * [折扣]
          </div>
          <div style="background:#fafafa;padding:4px 8px;border-radius:4px;font-family:monospace;font-size:11px;margin-top:4px;">
            ROUND([金额]*[折扣], 2)
          </div>
          <div style="background:#fafafa;padding:4px 8px;border-radius:4px;font-family:monospace;font-size:11px;margin-top:4px;">
            IF([金额]&gt;100, [金额]*0.9, [金额])
          </div>
        </div>
      </div>
    </div>

    <template #footer>
      <a-button @click="handleCancel">取消</a-button>
      <a-button type="primary" @click="handleOk" :loading="saving">确定</a-button>
    </template>
  </a-modal>
</template>

<script setup lang="ts">
import { ref, reactive, computed, watch, nextTick } from 'vue';
import { CheckOutlined } from '@ant-design/icons-vue';
import { message } from 'ant-design-vue';
import { post } from '@/utils/request';

interface FieldOption { code: string; name: string; type?: string; }

const props = defineProps<{
  visible: boolean;
  fields: FieldOption[];
  initialName?: string;
  initialExpression?: string;
  tableId?: string;
  tableName?: string;
  flowConfig?: any;
  inputNodeId?: string;
}>();

const emit = defineEmits<{
  (e: 'update:visible', v: boolean): void;
  (e: 'confirm', payload: { fieldName: string; expression: string }): void;
}>();

const fieldName = ref('');
const formula = ref('');
const fieldSearch = ref('');
const funcSearch = ref('');
const hoveredField = ref<string | null>(null);
const saving = ref(false);
const validating = ref(false);
const validateOk = ref(false);
const validateMsg = ref('');
const nameError = ref('');
const formulaTextareaRef = ref<any>(null);

function findFieldByNameOrCode(nameOrCode: string): FieldOption | undefined {
  const key = String(nameOrCode || '').trim();
  return props.fields.find(ff => ff.name === key || ff.code === key);
}

// Reset when modal opens
watch(() => props.visible, (v) => {
  if (v) {
    fieldName.value = props.initialName || '';
    // Convert "code" syntax back to [name] syntax for display
    formula.value = props.initialExpression ? sqlToDisplay(props.initialExpression) : '';
    fieldSearch.value = '';
    funcSearch.value = '';
    validateMsg.value = '';
    validateOk.value = false;
    nameError.value = '';
  }
});

// Convert SQL expression ("field" + "field2") to display ([name] + [name2])
function sqlToDisplay(expr: string): string {
  // Convert `code` or "code" back to [name] for display
  return expr.replace(/`([^`]+)`/g, (_m: string, code: string) => {
    const f = findFieldByNameOrCode(code);
    return f ? '[' + f.name + ']' : '[' + code + ']';
  }).replace(/"([^"]+)"/g, (_m: string, code: string) => {
    const f = findFieldByNameOrCode(code);
    return f ? '[' + f.name + ']' : '[' + code + ']';
  });
}

// Convert display formula ([name]) to SQL expression ("code")
function displayToSql(formulaText: string): string {
  return formulaText.replace(/\[([^\]]+)\]/g, (_m: string, name: string) => {
    const f = findFieldByNameOrCode(name);
    if (f && f.code && f.code.trim()) return '`' + f.code.trim() + '`';
    return '[' + name + ']';
  });
}

// Field groups by type
const fieldGroups = computed(() => {
  const groups: Record<string, FieldOption[]> = { '数值': [], '文本': [], '日期': [], '其他': [] };
  for (const f of props.fields) {
    const t = f.type || '';
    if (t.includes('int') || t.includes('float') || t.includes('double') || t.includes('decimal') || t.includes('numeric') || t.includes('number')) {
      groups['数值'].push(f);
    } else if (t.includes('char') || t.includes('text') || t.includes('varchar') || t.includes('string')) {
      groups['文本'].push(f);
    } else if (t.includes('date') || t.includes('time') || t.includes('timestamp')) {
      groups['日期'].push(f);
    } else {
      groups['其他'].push(f);
    }
  }
  return Object.entries(groups)
    .filter(([, arr]) => arr.length > 0)
    .map(([type, fields]) => ({ type, fields }));
});

const filteredFieldGroups = computed(() => {
  if (!fieldSearch.value) return fieldGroups.value;
  const q = fieldSearch.value.toLowerCase();
  return fieldGroups.value.map(g => ({
    type: g.type,
    fields: g.fields.filter(f => f.name.toLowerCase().includes(q) || f.code.toLowerCase().includes(q))
  })).filter(g => g.fields.length > 0);
});

// Functions
interface FuncItem { name: string; template: string; type: string; }
const allFunctions: FuncItem[] = [
  { name: 'ABS()', template: 'ABS()', type: '数学' },
  { name: 'CEIL()', template: 'CEIL()', type: '数学' },
  { name: 'FLOOR()', template: 'FLOOR()', type: '数学' },
  { name: 'ROUND(,)', template: 'ROUND(, )', type: '数学' },
  { name: 'SAFE_DIVIDE(,)', template: 'SAFE_DIVIDE(, )', type: '数学' },
  { name: 'SUM()', template: 'SUM()', type: '聚合' },
  { name: 'AVG()', template: 'AVG()', type: '聚合' },
  { name: 'MAX()', template: 'MAX()', type: '聚合' },
  { name: 'MIN()', template: 'MIN()', type: '聚合' },
  { name: 'COUNT()', template: 'COUNT()', type: '聚合' },
  { name: 'IF(,,)', template: 'IF(, , )', type: '逻辑' },
  { name: 'INT()', template: 'INT()', type: '转换' },
  { name: 'CONCAT()', template: 'CONCAT()', type: '文本' },
  { name: 'LEFT(,)', template: 'LEFT(, )', type: '文本' },
  { name: 'UPPER()', template: 'UPPER()', type: '文本' },
];

const filteredFuncGroups = computed(() => {
  const groups: Record<string, FuncItem[]> = {};
  for (const fn of allFunctions) {
    if (funcSearch.value && !fn.name.toLowerCase().includes(funcSearch.value.toLowerCase()) && !fn.type.includes(funcSearch.value)) continue;
    if (!groups[fn.type]) groups[fn.type] = [];
    groups[fn.type].push(fn);
  }
  return Object.entries(groups).map(([type, funcs]) => ({ type, funcs }));
});

// Insert field reference at cursor
function insertFieldRef(f: FieldOption) {
  const text = '[' + f.name + ']';
  insertAtCursorInTextarea(text);
}

function insertFunction(fn: FuncItem) {
  insertAtCursorInTextarea(fn.template);
}

function insertAtCursorInTextarea(text: string) {
  const el = formulaTextareaRef.value?.$el?.querySelector?.('textarea')
    || formulaTextareaRef.value?.resizableTextArea?.textArea
    || formulaTextareaRef.value?.$el;
  if (el) {
    const start = el.selectionStart ?? formula.value.length;
    const end = el.selectionEnd ?? formula.value.length;
    formula.value = formula.value.substring(0, start) + text + formula.value.substring(end);
    // Set cursor after inserted text (or inside first parens)
    nextTick(() => {
      const parenIdx = text.indexOf('()');
      if (parenIdx >= 0) {
        el.focus();
        el.setSelectionRange(start + parenIdx + 1, start + parenIdx + 1);
      } else {
        el.focus();
        el.setSelectionRange(start + text.length, start + text.length);
      }
    });
  } else {
    formula.value += text;
  }
}



function onFormulaInput() {
  validateMsg.value = '';
}

function validateFormula() {
  const expr = formula.value.trim();
  if (!expr) {
    validateMsg.value = '公式不能为空';
    validateOk.value = false;
    return;
  }
  // Check for unconverted [field] references
  const unconverted = expr.match(/\[([^\]]+)\]/g);
  if (unconverted) {
    const names = unconverted.map((r: string) => r.slice(1, -1));
    const missing = names.filter((n: string) => !findFieldByNameOrCode(n));
    if (missing.length > 0) {
      validateMsg.value = '字段不存在：' + missing.join(', ');
      validateOk.value = false;
      return;
    }
  }
  // Check bracket balance
  let depth = 0;
  for (const ch of expr) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (depth < 0) { validateMsg.value = '括号不匹配：多余的右括号'; validateOk.value = false; return; }
  }
  if (depth !== 0) { validateMsg.value = '括号不匹配：缺少右括号'; validateOk.value = false; return; }
  // Check bracket [] balance for field refs
  let bdepth = 0;
  for (const ch of expr) {
    if (ch === '[') bdepth++;
    if (ch === ']') bdepth--;
    if (bdepth < 0) { validateMsg.value = '字段引用格式错误：多余的 ]'; validateOk.value = false; return; }
  }
  if (bdepth !== 0) { validateMsg.value = '字段引用格式错误：缺少 ]'; validateOk.value = false; return; }
  // Check field existence
  const refs = expr.match(/\[([^\]]+)\]/g);
  if (refs) {
    for (const ref of refs) {
      const name = ref.slice(1, -1);
      const found = findFieldByNameOrCode(name);
      if (!found) {
        validateMsg.value = '字段不存在：' + name;
        validateOk.value = false;
        return;
      }
    }
  }
  // If all checks pass, try backend validation
  if (props.tableId) {
    validating.value = true;
    const sqlExpr = displayToSql(expr);
    post<any>('/api/admin/analysis-tables/' + props.tableId + '/validate-expression', {
      expression: sqlExpr,
      fieldName: fieldName.value.trim(),
      tableName: props.tableName,
      flowConfig: props.flowConfig || [],
      inputNodeId: props.inputNodeId,
    })
      .then(r => {
        validateOk.value = r.valid;
        validateMsg.value = r.valid
          ? '公式合法' + (r.sampleValue !== null ? '（样例结果：' + r.sampleValue + '）' : '')
          : (r.error || '验证失败');
      })
      .catch((e: any) => {
        validateOk.value = false;
        validateMsg.value = e?.message || '验证失败';
      })
      .finally(() => { validating.value = false; });
  } else {
    validateOk.value = true;
    validateMsg.value = '格式检查通过（需保存后验证计算结果）';
  }
}

function handleOk() {
  nameError.value = '';
  // Validate field name
  if (!fieldName.value.trim()) {
    nameError.value = '字段名不能为空';
    return;
  }
  if (!/^[\u4e00-\u9fa5a-zA-Z_][\u4e00-\u9fa5a-zA-Z0-9_]*$/.test(fieldName.value)) {
    nameError.value = '字段名只能包含中文、字母、数字和下划线';
    return;
  }
  // Check duplicate with existing fields
  const dupField = props.fields.find(f => f.name === fieldName.value || f.code === fieldName.value);
  if (dupField) {
    nameError.value = '字段名与已有字段重复：' + dupField.name;
    return;
  }
  // Validate formula
  if (!formula.value.trim()) {
    validateMsg.value = '公式不能为空';
    validateOk.value = false;
    return;
  }
  // Convert to SQL expression
  const sqlExpr = displayToSql(formula.value);
  saving.value = true;
  emit('confirm', { fieldName: fieldName.value.trim(), expression: sqlExpr });
  // Don't close here - parent controls visibility after save
  setTimeout(() => { saving.value = false; }, 300);
}

function handleCancel() {
  emit('update:visible', false);
}
</script>

<style scoped>
/* minimal override */
</style>
