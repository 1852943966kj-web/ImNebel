<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '../stores/auth';

const router = useRouter();
const auth = useAuthStore();

const username = ref('');
const password = ref('');
const loading = ref(false);
const errorMsg = ref('');

async function handleLogin() {
  if (!username.value || !password.value) {
    errorMsg.value = '请输入用户名和密码';
    return;
  }
  errorMsg.value = '';
  loading.value = true;
  try {
    await auth.login(username.value, password.value);
    router.push('/dashboards');
  } catch (e: unknown) {
    errorMsg.value = e instanceof Error ? e.message : '登录失败，请检查用户名和密码';
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div class="login-wrapper">
    <div class="login-card">
      <div class="login-header">
        <div class="brand-icon">&#9670;</div>
        <h1 class="brand-name">三青漆BI</h1>
        <p class="brand-desc">内部看板发布与管理平台</p>
      </div>
      <a-form layout="vertical" @submit.prevent="handleLogin">
        <a-form-item label="用户名">
          <a-input
            v-model:value="username"
            placeholder="请输入用户名"
            size="large"
            :disabled="loading"
          >
            <template #prefix><UserOutlined /></template>
          </a-input>
        </a-form-item>
        <a-form-item label="密码">
          <a-input-password
            v-model:value="password"
            placeholder="请输入密码"
            size="large"
            :disabled="loading"
            @press-enter="handleLogin"
          >
            <template #prefix><LockOutlined /></template>
          </a-input-password>
        </a-form-item>
        <a-form-item>
          <a-alert
            v-if="errorMsg"
            :message="errorMsg"
            type="error"
            show-icon
            closable
            @close="errorMsg = ''"
          />
        </a-form-item>
        <a-form-item>
          <a-button
            type="primary"
            block
            size="large"
            :loading="loading"
            @click="handleLogin"
          >
            登录
          </a-button>
        </a-form-item>
      </a-form>
    </div>
  </div>
</template>

<style scoped>
.login-wrapper {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 100vh;
  background: linear-gradient(135deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%);
}

.login-card {
  width: 400px;
  padding: 40px 32px 24px;
  background: #fff;
  border-radius: 12px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.2);
}

.login-header {
  text-align: center;
  margin-bottom: 32px;
}

.brand-icon {
  font-size: 48px;
  color: #1890ff;
  margin-bottom: 8px;
}

.brand-name {
  font-size: 28px;
  font-weight: 700;
  color: rgba(0, 0, 0, 0.85);
  margin: 0 0 8px 0;
}

.brand-desc {
  font-size: 14px;
  color: rgba(0, 0, 0, 0.45);
  margin: 0;
}
</style>
