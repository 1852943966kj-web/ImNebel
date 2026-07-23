import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { get, post } from "../utils/request";
import { resetSessionRecovery } from "../composables/useSessionRecovery";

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
  permissionCodes?: string[];
}

/** 登录响应 */
export interface LoginResponse {
  accessToken: string;
  expiresIn: number;
  user: UserInfo;
}

type ExternalSessionStatus = "ready" | "verifying" | "retryable-error";

export const useAuthStore = defineStore("auth", () => {
  // State
  const token = ref<string>(localStorage.getItem("accessToken") || "");
  const currentUser = ref<UserInfo | null>(null);
  const expiresIn = ref<number>(0);
  const externalSessionStatus = ref<ExternalSessionStatus>("ready");

  // Getters
  const isLoggedIn = computed(() => !!token.value);
  const userRoles = computed(() => currentUser.value?.roles || []);

  function hasPermission(permissionCode: string): boolean {
    const user = currentUser.value;
    if (!user) return false;
    if (user.adminLevel === "super_admin") return true;
    const permissionCodes = Array.isArray(user.permissionCodes)
      ? user.permissionCodes
      : [];
    return (
      permissionCodes.includes("*") || permissionCodes.includes(permissionCode)
    );
  }

  // Actions
  async function login(username: string, password: string) {
    const res = await post<LoginResponse>(
      "/api/common/auth/login",
      { username, password },
      {
        skipAuthorization: true,
        skipSessionRecovery: true,
        suppressErrorMessage: true,
      },
    );
    token.value = res.accessToken;
    expiresIn.value = res.expiresIn;
    currentUser.value = res.user;
    externalSessionStatus.value = "ready";
    localStorage.setItem("accessToken", res.accessToken);
    resetSessionRecovery();
    return res;
  }

  async function fetchUserInfo(
    options: { skipSessionRecovery?: boolean } = {},
  ): Promise<void> {
    const requestedToken = token.value;
    if (!requestedToken) return;
    const user = await get<UserInfo>("/api/common/auth/me", undefined, {
      skipSessionRecovery: options.skipSessionRecovery,
      suppressErrorMessage: true,
    });
    if (token.value === requestedToken) currentUser.value = user;
  }

  function setExternalToken(nextToken: string): void {
    token.value = nextToken;
    currentUser.value = null;
    expiresIn.value = 0;
    externalSessionStatus.value = "verifying";
  }

  function markExternalSessionRetryableError(): void {
    externalSessionStatus.value = "retryable-error";
  }

  function markExternalSessionReady(): void {
    externalSessionStatus.value = "ready";
  }

  function clearSession() {
    token.value = "";
    currentUser.value = null;
    expiresIn.value = 0;
    externalSessionStatus.value = "ready";
    localStorage.removeItem("accessToken");
  }

  function logout() {
    clearSession();
  }

  return {
    token,
    currentUser,
    expiresIn,
    externalSessionStatus,
    isLoggedIn,
    userRoles,
    hasPermission,
    login,
    fetchUserInfo,
    setExternalToken,
    markExternalSessionRetryableError,
    markExternalSessionReady,
    clearSession,
    logout,
  };
});
