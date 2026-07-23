import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import { message } from 'ant-design-vue';
import { sanitizeReturnPath } from '@shared/authReturnPath';
import { apiErrorStatus } from '@shared/apiError';
import {
  createAuthStorageSynchronizer,
  createExternalSessionCompletion,
} from '@shared/authStorageSync';
import {
  configureSessionRecovery,
  resetSessionRecovery,
} from '../composables/useSessionRecovery';
import { useAuthStore } from '../stores/auth';

declare module 'vue-router' {
  interface RouteMeta {
    requiresAuth?: boolean;
    title?: string;
    productArea?: 'portal';
    navKey?: string;
  }
}

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    redirect: '/dashboards',
  },
  {
    path: '/login',
    name: 'Login',
    component: () => import('../views/LoginView.vue'),
    meta: { requiresAuth: false, productArea: 'portal' },
  },
  {
    path: '/dashboards',
    name: 'PortalHome',
    component: () => import('../views/portal/PortalHomeView.vue'),
    meta: { requiresAuth: true, title: '看板目录', productArea: 'portal' },
  },
  {
    path: '/dashboards/:id',
    name: 'PortalDashboard',
    component: () => import('../views/portal/PortalDashboardView.vue'),
    meta: {
      requiresAuth: true,
      title: '看板详情',
      productArea: 'portal',
      navKey: 'PortalHome',
    },
  },
  {
    path: '/favorites',
    name: 'Favorites',
    component: () => import('../views/portal/FavoritesView.vue'),
    meta: { requiresAuth: true, title: '我的收藏', productArea: 'portal' },
  },
  {
    path: '/recent',
    name: 'Recent',
    component: () => import('../views/portal/RecentView.vue'),
    meta: { requiresAuth: true, title: '最近查看', productArea: 'portal' },
  },
  {
    path: '/forbidden',
    name: 'Forbidden',
    component: () => import('@shared/components/RouteStatusView.vue'),
    props: {
      status: '403',
      title: '无法访问此看板',
      description: '当前账号没有查看该看板的权限。',
      actionLabel: '返回看板目录',
      actionTo: '/dashboards',
    },
    meta: { requiresAuth: true, title: '无权访问', productArea: 'portal' },
  },
  {
    path: '/not-found',
    name: 'NotFoundResource',
    component: () => import('@shared/components/RouteStatusView.vue'),
    props: {
      status: '404',
      title: '看板不存在',
      description: '该看板可能已下线、删除或链接已失效。',
      actionLabel: '返回看板目录',
      actionTo: '/dashboards',
    },
    meta: { requiresAuth: false, title: '页面不存在', productArea: 'portal' },
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'NotFound',
    component: () => import('@shared/components/RouteStatusView.vue'),
    props: {
      status: '404',
      title: '页面不存在',
      description: '请检查链接是否正确，或返回看板目录继续浏览。',
      actionLabel: '返回看板目录',
      actionTo: '/dashboards',
    },
    meta: { requiresAuth: false, title: '页面不存在', productArea: 'portal' },
  },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
});

const SESSION_EXPIRED_MESSAGE_KEY = 'portal-session-expired';
configureSessionRecovery({
  getActiveToken: () => localStorage.getItem('accessToken') || '',
  clearSession: () => useAuthStore().clearSession(),
  showSessionExpired: () => {
    message.warning({
      key: SESSION_EXPIRED_MESSAGE_KEY,
      content: '登录状态已失效，请重新登录后继续',
      duration: 0,
    });
  },
  dismissSessionExpired: () => message.destroy(SESSION_EXPIRED_MESSAGE_KEY),
  getCurrentPath: () => router.currentRoute.value.fullPath,
  navigateToLogin: (returnPath) => router.replace({
    path: '/login',
    query: { returnTo: sanitizeReturnPath(returnPath, '/dashboards') },
  }),
});

const completeExternalSession = createExternalSessionCompletion({
  fallbackPath: '/dashboards',
  getCurrentRoute: () => router.currentRoute.value,
  resetSessionRecovery,
  replace: (target) => router.replace(target),
  reload: () => window.location.reload(),
});

const authStorageSynchronizer = createAuthStorageSynchronizer({
  getCurrentToken: () => useAuthStore().token || '',
  setExternalToken: (token) => useAuthStore().setExternalToken(token),
  clearSession: () => useAuthStore().clearSession(),
  fetchUserInfo: () => useAuthStore().fetchUserInfo({ skipSessionRecovery: true }),
  isInvalidSessionError: (error) => apiErrorStatus(error) === 401,
  completeExternalSession,
  markExternalSessionRetryableError: () => useAuthStore().markExternalSessionRetryableError(),
  markExternalSessionReady: () => useAuthStore().markExternalSessionReady(),
  getCurrentPath: () => router.currentRoute.value.fullPath,
  navigateToLogin: (returnPath) => {
    const currentRoute = router.currentRoute.value;
    if (currentRoute.name === 'Login' || currentRoute.meta.requiresAuth === false) return;
    return router.replace({
      path: '/login',
      query: { returnTo: sanitizeReturnPath(returnPath, '/dashboards') },
    });
  },
});
let stopAuthStorageSync: (() => void) | null = null;

export function startAuthStorageSync(): Promise<void> {
  if (stopAuthStorageSync) return Promise.resolve();
  stopAuthStorageSync = authStorageSynchronizer.start(window);
  return authStorageSynchronizer.reconcileStoredToken(localStorage.getItem('accessToken'));
}

export function retryAuthStorageSync(): Promise<void> {
  return authStorageSynchronizer.reconcileStoredToken(
    localStorage.getItem('accessToken'),
    { force: true },
  );
}

import.meta.hot?.dispose(() => {
  stopAuthStorageSync?.();
  stopAuthStorageSync = null;
});

router.beforeEach((to, _from, next) => {
  const auth = useAuthStore();
  if (to.meta.requiresAuth !== false && !auth.isLoggedIn) {
    next({
      path: '/login',
      query: { returnTo: sanitizeReturnPath(to.fullPath, '/dashboards') },
    });
  } else if (to.name === 'Login' && auth.isLoggedIn) {
    next(sanitizeReturnPath(to.query.returnTo ?? to.query.redirect, '/dashboards'));
  } else {
    next();
  }
});

router.afterEach((to) => {
  const pageTitle = typeof to.meta.title === 'string' ? to.meta.title : '';
  document.title = pageTitle ? `${pageTitle} - 三青漆 BI` : '三青漆 BI';
});

export default router;
