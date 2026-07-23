<script setup lang="ts">
import { nextTick, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { LockOutlined, UserOutlined } from '@ant-design/icons-vue';
import ProductBrand from '@shared/components/ProductBrand.vue';
import { createPortalLoginSubmission } from '../composables/useLoginSubmission';
import { useAuthStore } from '../stores/auth';

const router = useRouter();
const route = useRoute();
const auth = useAuthStore();

const formState = reactive({
  username: '',
  password: '',
});
const loading = ref(false);
const errorMsg = ref('');
const navigationPending = ref(false);
const errorSummaryRef = ref<{ $el?: HTMLElement } | null>(null);

const formRules = {
  username: [{ required: true, message: '请输入用户名', trigger: 'blur' }],
  password: [{ required: true, message: '请输入密码', trigger: 'blur' }],
};

const handleLogin = createPortalLoginSubmission({
  loading,
  errorMessage: errorMsg,
  navigationPending,
  getReturnTarget: () => route.query.returnTo ?? route.query.redirect,
  isAuthenticated: () => auth.isLoggedIn,
  login: (username, password) => auth.login(username, password),
  router,
});

function retryNavigation() {
  return handleLogin(formState);
}

watch(errorMsg, async (message) => {
  if (!message) return;
  await nextTick();
  errorSummaryRef.value?.$el?.focus();
});
</script>

<template>
  <div class="login-wrapper">
    <div class="login-card">
      <div class="login-header">
        <ProductBrand
          as="h1"
          align="center"
          subtitle="内部看板发布与管理平台"
        />
      </div>
      <a-form :model="formState" :rules="formRules" layout="vertical" @finish="handleLogin">
        <a-form-item label="用户名" name="username">
          <a-input
            v-model:value="formState.username"
            placeholder="请输入用户名"
            size="large"
            :disabled="loading"
            autocomplete="username"
            aria-describedby="portal-login-error"
          >
            <template #prefix><UserOutlined /></template>
          </a-input>
        </a-form-item>
        <a-form-item label="密码" name="password">
          <a-input-password
            v-model:value="formState.password"
            placeholder="请输入密码"
            size="large"
            :disabled="loading"
            autocomplete="current-password"
            aria-describedby="portal-login-error"
          >
            <template #prefix><LockOutlined /></template>
          </a-input-password>
        </a-form-item>
        <a-form-item v-if="errorMsg">
          <a-alert
            id="portal-login-error"
            ref="errorSummaryRef"
            :message="errorMsg"
            type="error"
            show-icon
            closable
            tabindex="-1"
            @close="errorMsg = ''"
          />
        </a-form-item>
        <a-form-item>
          <a-button
            v-if="!navigationPending"
            type="primary"
            block
            size="large"
            :loading="loading"
            :disabled="loading"
            html-type="submit"
          >
            登录
          </a-button>
          <a-button
            v-else
            type="primary"
            block
            size="large"
            :loading="loading"
            :disabled="loading"
            html-type="button"
            @click="retryNavigation"
          >
            继续进入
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
  padding: 16px;
  background: var(--product-glass-page-background);
}

.login-card {
  width: min(400px, calc(100vw - 32px));
  padding: 40px 36px 28px;
  background: var(--product-glass-panel-background);
  border: 1px solid var(--product-glass-border);
  border-radius: var(--product-glass-radius-panel);
  box-shadow: var(--product-glass-shadow-panel);
  backdrop-filter: blur(18px) saturate(140%);
  -webkit-backdrop-filter: blur(18px) saturate(140%);
}

.login-header {
  text-align: center;
  margin-bottom: 32px;
}

.login-wrapper :deep(.ant-btn-primary) {
  height: 40px;
  font-size: 15px;
}
</style>
