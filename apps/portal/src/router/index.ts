import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import { useAuthStore } from '../stores/auth';

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    redirect: '/dashboards',
  },
  {
    path: '/login',
    name: 'Login',
    component: () => import('../views/LoginView.vue'),
    meta: { requiresAuth: false },
  },
  {
    path: '/dashboards',
    name: 'PortalHome',
    component: () => import('../views/portal/PortalHomeView.vue'),
    meta: { requiresAuth: true, title: '我的看板' },
  },
  {
    path: '/dashboards/:id',
    name: 'PortalDashboard',
    component: () => import('../views/portal/PortalDashboardView.vue'),
    meta: { requiresAuth: true, title: '看板详情' },
  },
  {
    path: '/favorites',
    name: 'Favorites',
    component: () => import('../views/portal/FavoritesView.vue'),
    meta: { requiresAuth: true, title: '我的收藏' },
  },
  {
    path: '/recent',
    name: 'Recent',
    component: () => import('../views/portal/RecentView.vue'),
    meta: { requiresAuth: true, title: '最近查看' },
  },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
});

router.beforeEach((to, _from, next) => {
  const auth = useAuthStore();
  if (to.meta.requiresAuth !== false && !auth.isLoggedIn) {
    next('/login');
  } else {
    next();
  }
});

export default router;
