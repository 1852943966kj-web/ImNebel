import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import router from '../router';

const API_BASE = String(import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');

export interface UserInfo {
  userId: string;
  userCode: string;
  username: string;
  deptId: string | null;
  deptName: string | null;
  adminLevel: string;
  roles: Array<{ roleId: string; roleCode: string; roleName: string }>;
}

interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
}

async function apiGet<T>(path: string): Promise<ApiResponse<T>> {
  const token = localStorage.getItem('accessToken');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE}${path}`, { headers });
  const json: ApiResponse<T> = await res.json();
  if (json.code === 401) {
    localStorage.removeItem('accessToken');
    router.push('/login');
    throw new Error(json.message || '未授权访问');
  }
  return json;
}

async function apiPost<T>(path: string, body?: unknown): Promise<ApiResponse<T>> {
  const token = localStorage.getItem('accessToken');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json: ApiResponse<T> = await res.json();
  if (json.code === 401) {
    localStorage.removeItem('accessToken');
    router.push('/login');
    throw new Error(json.message || '未授权访问');
  }
  return json;
}

export { apiGet, apiPost };

export const useAuthStore = defineStore('auth', () => {
  const token = ref<string | null>(localStorage.getItem('accessToken'));
  const currentUser = ref<UserInfo | null>(null);
  const expiresIn = ref<number | null>(null);

  const isLoggedIn = computed(() => !!token.value);

  async function login(username: string, password: string) {
    const res = await apiPost<{ accessToken: string; expiresIn: number; user: UserInfo }>(
      '/api/common/auth/login',
      { username, password }
    );
    if (res.code === 0 && res.data) {
      token.value = res.data.accessToken;
      expiresIn.value = res.data.expiresIn;
      currentUser.value = res.data.user;
      localStorage.setItem('accessToken', res.data.accessToken);
    } else {
      throw new Error(res.message || '登录失败');
    }
  }

  async function fetchUserInfo() {
    try {
      const res = await apiGet<UserInfo>('/api/common/auth/me');
      if (res.code === 0 && res.data) {
        currentUser.value = res.data;
      }
    } catch {
      // ignore
    }
  }

  function logout() {
    token.value = null;
    currentUser.value = null;
    expiresIn.value = null;
    localStorage.removeItem('accessToken');
    router.push('/login');
  }

  return {
    token,
    currentUser,
    expiresIn,
    isLoggedIn,
    login,
    fetchUserInfo,
    logout,
  };
});
