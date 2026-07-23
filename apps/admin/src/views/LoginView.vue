<template>
  <div class="login-container">
    <div class="login-card">
      <div class="login-header">
        <ProductBrand
          as="h1"
          align="center"
          subtitle="内部看板发布与管理平台"
        />
      </div>
      <a-form
        :model="formState"
        :rules="formRules"
        layout="vertical"
        @finish="handleLogin"
      >
        <a-form-item label="用户名" name="username">
          <a-input
            v-model:value="formState.username"
            placeholder="请输入用户名"
            size="large"
            :disabled="loading"
            autocomplete="username"
            aria-describedby="admin-login-error"
          >
            <template #prefix>
              <UserOutlined />
            </template>
          </a-input>
        </a-form-item>
        <a-form-item label="密码" name="password">
          <a-input-password
            v-model:value="formState.password"
            placeholder="请输入密码"
            size="large"
            :disabled="loading"
            autocomplete="current-password"
            aria-describedby="admin-login-error"
          >
            <template #prefix>
              <LockOutlined />
            </template>
          </a-input-password>
        </a-form-item>
        <a-form-item v-if="errorMessage">
          <a-alert
            id="admin-login-error"
            ref="errorSummaryRef"
            :message="errorMessage"
            type="error"
            show-icon
            closable
            tabindex="-1"
            @close="errorMessage = ''"
          />
        </a-form-item>
        <a-form-item>
          <a-button
            v-if="!navigationPending"
            type="primary"
            html-type="submit"
            :loading="loading"
            :disabled="loading"
            block
            size="large"
          >
            登录
          </a-button>
          <a-button
            v-else
            type="primary"
            html-type="button"
            :loading="loading"
            :disabled="loading"
            block
            size="large"
            @click="retryNavigation"
          >
            继续进入
          </a-button>
        </a-form-item>
      </a-form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { nextTick, reactive, ref, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { UserOutlined, LockOutlined } from '@ant-design/icons-vue';
import ProductBrand from '@shared/components/ProductBrand.vue';
import { createAdminLoginSubmission } from '../composables/useLoginSubmission';
import { useAuthStore } from '../stores/auth';

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();

const loading = ref(false);
const errorMessage = ref('');
const navigationPending = ref(false);
const errorSummaryRef = ref<{ $el?: HTMLElement } | null>(null);

interface FormState {
  username: string;
  password: string;
}

const formState = reactive<FormState>({
  username: '',
  password: '',
});

const formRules = {
  username: [{ required: true, message: '请输入用户名', trigger: 'blur' }],
  password: [{ required: true, message: '请输入密码', trigger: 'blur' }],
};

const submitLogin = createAdminLoginSubmission({
  loading,
  errorMessage,
  navigationPending,
  getReturnTarget: () => route.query.returnTo ?? route.query.redirect,
  isAuthenticated: () => authStore.isLoggedIn,
  login: (username, password) => authStore.login(username, password),
  router,
});

function handleLogin() {
  return submitLogin(formState);
}

function retryNavigation() {
  return submitLogin(formState);
}

watch(errorMessage, async (message) => {
  if (!message) return;
  await nextTick();
  errorSummaryRef.value?.$el?.focus();
});
</script>

<style scoped>
.login-container {
  display: flex;
  justify-content: center;
  align-items: center;
  min-height: 100vh;
  padding: 16px;
  background: var(--product-glass-page-background);
}

.login-card {
  width: min(400px, calc(100vw - 32px));
  padding: 40px 36px 28px;
  border: 1px solid var(--product-glass-border);
  border-radius: var(--product-glass-radius-panel);
  background: var(--product-glass-panel-background);
  box-shadow: var(--product-glass-shadow-panel);
  backdrop-filter: blur(18px) saturate(140%);
  -webkit-backdrop-filter: blur(18px) saturate(140%);
}

.login-header {
  text-align: center;
  margin-bottom: 32px;
}

.login-container :deep(.ant-btn-primary) {
  height: 40px;
  font-size: 15px;
}
</style>
