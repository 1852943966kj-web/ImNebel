<template>
  <div class="permission-functions-view">
    <PageHeader title="功能权限" description="管理角色的功能权限分配" />

    <a-card :bordered="false">
      <div class="toolbar">
        <a-select
          v-model:value="selectedRole"
          placeholder="请选择"
          style="width: 300px"
          @change="handleRoleChange"
        >
          <a-select-option v-for="role in roleOptions" :key="role.id" :value="role.id">
            {{ role.roleName }}
          </a-select-option>
        </a-select>
        <a-button
          v-if="selectedRole"
          type="primary"
          :loading="saving"
          @click="handleSave"
        >
          保存权限
        </a-button>
      </div>

      <a-empty v-if="!selectedRole" description="请先选择角色" />

      <a-spin v-else :spinning="loadingTree">
        <div style="max-height: 600px; overflow-y: auto;">
          <a-tree
            v-model:checkedKeys="checkedKeys"
            :tree-data="permissionTreeData"
            checkable
            :default-expand-all="true"
          />
        </div>
      </a-spin>
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { message } from 'ant-design-vue';
import PageHeader from '../components/PageHeader.vue';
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

const selectedRole = ref<string>(undefined as unknown as string);
const roleOptions = ref<RoleOption[]>([]);
const checkedKeys = ref<string[]>([]);
const permissionTreeData = ref<PermissionNode[]>([]);
const loadingTree = ref(false);
const saving = ref(false);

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
  try {
    const result = await listRoles(1, 100);
    roleOptions.value = result.list.map((r: Role) => ({ id: r.id, roleName: r.roleName }));
  } catch (error) {
    message.error('操作失败');
  }
}

async function handleRoleChange() {
  if (!selectedRole.value) return;
  loadingTree.value = true;
  try {
    const permissions = await listPermissions();
    permissionTreeData.value = buildPermissionTree(permissions);

    const rolePerm = await listRolePermissions(selectedRole.value);
    checkedKeys.value = rolePerm.permIds;
  } catch (error) {
    message.error('操作失败');
  } finally {
    loadingTree.value = false;
  }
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
</style>
