import type { Ref } from 'vue';
import type { Router } from 'vue-router';
import { authLoginErrorMessage } from '@shared/authErrorMessage';
import { sanitizeReturnPath } from '@shared/authReturnPath';

interface LoginCredentials {
  username: string;
  password: string;
}

interface LoginSubmissionOptions {
  loading: Ref<boolean>;
  errorMessage: Ref<string>;
  navigationPending?: Ref<boolean>;
  isAuthenticated: () => boolean;
  getReturnTarget: () => unknown;
  login: (username: string, password: string) => Promise<unknown>;
  router: Pick<Router, 'replace'>;
}

const NAVIGATION_ERROR_MESSAGE = '登录成功，但页面跳转失败，请重试进入';

export function createPortalLoginSubmission(options: LoginSubmissionOptions) {
  const navigationPending = options.navigationPending ?? { value: false };
  let pendingReturnPath: string | null = null;

  return async (credentials: LoginCredentials): Promise<void> => {
    if (options.loading.value) return;
    if (pendingReturnPath !== null && !options.isAuthenticated()) {
      pendingReturnPath = null;
      navigationPending.value = false;
    }
    const isNavigationRetry = pendingReturnPath !== null;
    const returnPath = sanitizeReturnPath(options.getReturnTarget(), '/dashboards');
    const navigationTarget = pendingReturnPath ?? returnPath;
    if (!isNavigationRetry && (!credentials.username || !credentials.password)) {
      options.errorMessage.value = '请输入用户名和密码';
      return;
    }
    options.errorMessage.value = '';
    options.loading.value = true;
    try {
      if (!isNavigationRetry) {
        try {
          await options.login(credentials.username, credentials.password);
          pendingReturnPath = navigationTarget;
        } catch (error: unknown) {
          navigationPending.value = false;
          options.errorMessage.value = authLoginErrorMessage(error);
          return;
        }
      }

      let navigationFailed = false;
      try {
        navigationFailed = Boolean(await options.router.replace(navigationTarget));
      } catch {
        navigationFailed = true;
      }
      if (navigationFailed) {
        navigationPending.value = true;
        options.errorMessage.value = NAVIGATION_ERROR_MESSAGE;
        return;
      }

      pendingReturnPath = null;
      navigationPending.value = false;
      options.errorMessage.value = '';
    } finally {
      options.loading.value = false;
    }
  };
}
