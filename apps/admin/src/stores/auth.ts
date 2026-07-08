import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { post } from '../utils/request';

/** 用户角色 */
export interface UserRole {
  roleId: string;
  roleCode: string;
  roleName: string;
}

/** 用户信息 */
export interface UserInfo {
  userId: string;
  userCode: string;
  username: string;
  deptId: string | null;
  deptName: string | null;
  adminLevel: string;
  roles: UserRole[];
}

/** 登录响应 */
export interface LoginResponse {
  accessToken: string;
  expiresIn: number;
  user: UserInfo;
}

export const useAuthStore = defineStore('auth', () => {
  // State
  const token = ref<string>(localStorage.getItem('accessToken') || '');
  const currentUser = ref<UserInfo | null>(null);
  const expiresIn = ref<number>(0);

  // Getters
  const isLoggedIn = computed(() => !!token.value);
  const userRoles = computed(() => currentUser.value?.roles || []);

  // Actions
  async function login(username: string, password: string) {
    const res = await post<LoginResponse>('/api/common/auth/login', { username, password });
    token.value = res.accessToken;
    expiresIn.value = res.expiresIn;
    currentUser.value = res.user;
    localStorage.setItem('accessToken', res.accessToken);
    return res;
  }

  async function fetchUserInfo() {
    // 如果有需要可以调用用户信息接口，目前登录时已返回完整信息
    // 如果后端有单独的用户信息接口，可在此调用
    // const res = await get<UserInfo>('/api/common/auth/user-info');
    // currentUser.value = res;
  }

  function logout() {
    token.value = '';
    currentUser.value = null;
    expiresIn.value = 0;
    localStorage.removeItem('accessToken');
  }

  return {
    token,
    currentUser,
    expiresIn,
    isLoggedIn,
    userRoles,
    login,
    fetchUserInfo,
    logout,
  };
});
