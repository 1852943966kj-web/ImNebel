import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { createApiError } from '@shared/apiError';
import { apiGet, apiPost } from '../services/api';
import { resetSessionRecovery } from '../composables/useSessionRecovery';

export interface UserInfo {
  userId: string;
  userCode: string;
  username: string;
  deptId: string | null;
  deptName: string | null;
  adminLevel: string;
  roles: Array<{ roleId: string; roleCode: string; roleName: string }>;
}

type LoginResponse = {
  accessToken: string;
  expiresIn: number;
  user: UserInfo;
};

type ExternalSessionStatus = 'ready' | 'verifying' | 'retryable-error';

export const useAuthStore = defineStore('auth', () => {
  const token = ref<string | null>(localStorage.getItem('accessToken'));
  const currentUser = ref<UserInfo | null>(null);
  const expiresIn = ref<number | null>(null);
  const externalSessionStatus = ref<ExternalSessionStatus>('ready');

  const isLoggedIn = computed(() => !!token.value);

  async function login(username: string, password: string): Promise<void> {
    const response = await apiPost<LoginResponse>(
      '/api/common/auth/login',
      { username, password },
      { skipAuthorization: true, skipSessionRecovery: true },
    );
    if (!response.data?.accessToken) {
      throw createApiError({ status: 500, payload: { code: 500, message: '登录响应无效' } });
    }

    token.value = response.data.accessToken;
    expiresIn.value = response.data.expiresIn;
    currentUser.value = response.data.user;
    externalSessionStatus.value = 'ready';
    localStorage.setItem('accessToken', response.data.accessToken);
    resetSessionRecovery();
  }

  async function fetchUserInfo(options: { skipSessionRecovery?: boolean } = {}): Promise<void> {
    const requestedToken = token.value;
    if (!requestedToken) return;
    const response = await apiGet<UserInfo>('/api/common/auth/me', {
      skipSessionRecovery: options.skipSessionRecovery,
    });
    if (token.value === requestedToken) currentUser.value = response.data;
  }

  function setExternalToken(nextToken: string): void {
    token.value = nextToken;
    currentUser.value = null;
    expiresIn.value = null;
    externalSessionStatus.value = 'verifying';
  }

  function markExternalSessionRetryableError(): void {
    externalSessionStatus.value = 'retryable-error';
  }

  function markExternalSessionReady(): void {
    externalSessionStatus.value = 'ready';
  }

  function clearSession(): void {
    token.value = null;
    currentUser.value = null;
    expiresIn.value = null;
    externalSessionStatus.value = 'ready';
    localStorage.removeItem('accessToken');
  }

  function logout(): void {
    clearSession();
  }

  return {
    token,
    currentUser,
    expiresIn,
    externalSessionStatus,
    isLoggedIn,
    login,
    fetchUserInfo,
    setExternalToken,
    markExternalSessionRetryableError,
    markExternalSessionReady,
    clearSession,
    logout,
  };
});
