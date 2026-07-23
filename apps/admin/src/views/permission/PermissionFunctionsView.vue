<template>
  <div class="permission-functions-view">
    <PageHeader title="功能权限" description="管理角色的功能权限分配" />

    <a-card :bordered="false">
      <div class="toolbar product-filter-bar">
        <a-select
          v-model:value="selectedRole"
          placeholder="请选择角色"
          style="width: 300px"
          show-search
          option-filter-prop="label"
          :options="roleSelectOptions"
          @change="handleRoleChange"
        />
        <a-button
          v-if="selectedRole"
          type="primary"
          :loading="saving"
          @click="handleSave"
        >
          保存权限
        </a-button>
      </div>

      <PageStatePanel :state="pageState" @retry="retryPage" @login="handleLogin">
        <div class="permission-tree-scroll">
          <a-tree
            v-model:checkedKeys="checkedKeys"
            :tree-data="permissionTreeData"
            checkable
            :default-expand-all="true"
          />
        </div>
      </PageStatePanel>
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { message } from 'ant-design-vue';
import PageHeader from '../components/PageHeader.vue';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';
import { listRoles, listPermissions, listRolePermissions, saveRolePermissions } from '@/services/permission';
import type { Role, Permission } from '@/services/permission';

interface RoleOption {
  id: string;
  roleName: string;
}

interface PermissionNode {
  title: string;
  key: string;
  children?: PermissionNode[];
}

const router = useRouter();
const selectedRole = ref<string>(undefined as unknown as string);
const roleOptions = ref<RoleOption[]>([]);
const roleSelectOptions = computed(() => roleOptions.value.map((role) => ({
  value: role.id,
  label: role.roleName,
})));
const checkedKeys = ref<string[]>([]);
const permissionTreeData = ref<PermissionNode[]>([]);
const loadingTree = ref(false);
const optionsLoading = ref(true);
const pageError = ref<unknown>();
const saving = ref(false);
const pageState = computed(() => {
  const selected = Boolean(selectedRole.value);
  return resolvePageState({
    pending: optionsLoading.value || (selected && loadingTree.value),
    authorized: Boolean(localStorage.getItem('accessToken')),
    error: pageError.value,
    itemCount: selected ? permissionTreeData.value.length : 0,
    emptyTitle: selected ? '该角色暂无可配置权限' : '请先选择角色',
    emptyDescription: selected ? '请刷新权限定义后重试' : '选择角色后可查看并调整功能权限',
  });
});

function buildPermissionTree(permissions: Permission[]): PermissionNode[] {
  const sorted = [...permissions].sort((a, b) =>
    a.moduleCode.localeCompare(b.moduleCode) || a.permissionName.localeCompare(b.permissionName)
  );
  const map = new Map<string, PermissionNode>();
  const roots: PermissionNode[] = [];
  sorted.forEach((p) => {
    map.set(p.id, { title: p.permissionName, key: p.permissionCode, children: [] });
  });
  sorted.forEach((p) => {
    const node = map.get(p.id)!;
    if (p.parentId && map.has(p.parentId)) {
      map.get(p.parentId)!.children!.push(node);
    } else {
      roots.push(node);
    }
  });
  return roots;
}

async function fetchRoles() {
  optionsLoading.value = true;
  pageError.value = undefined;
  try {
    const result = await listRoles(1, 100);
    roleOptions.value = result.list.map((r: Role) => ({ id: r.id, roleName: r.roleName }));
  } catch (error) {
    pageError.value = error;
    message.error('操作失败');
  } finally {
    optionsLoading.value = false;
  }
}

async function handleRoleChange() {
  if (!selectedRole.value) return;
  loadingTree.value = true;
  pageError.value = undefined;
  try {
    const permissions = await listPermissions();
    permissionTreeData.value = buildPermissionTree(permissions);

    const rolePerm = await listRolePermissions(selectedRole.value);
    checkedKeys.value = rolePerm.permIds;
  } catch (error) {
    pageError.value = error;
    message.error('操作失败');
  } finally {
    loadingTree.value = false;
  }
}

function retryPage() {
  if (selectedRole.value) {
    void handleRoleChange();
    return;
  }
  void fetchRoles();
}

function handleLogin() {
  void router.push({ name: 'login' });
}

async function handleSave() {
  saving.value = true;
  try {
    await saveRolePermissions({ roleId: selectedRole.value, permissionCodes: checkedKeys.value });
    message.success('操作成功');
  } catch (error) {
    message.error('操作失败');
  } finally {
    saving.value = false;
  }
}

onMounted(() => {
  fetchRoles();
});
</script>

<style scoped>
.toolbar {
  display: flex;
  justify-content: space-between;
  margin-bottom: 16px;
}

.permission-functions-view {
  color: var(--product-text-primary);
}

.permission-tree-scroll {
  max-height: 600px;
  overflow-y: auto;
}
</style>
