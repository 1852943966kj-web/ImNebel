<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { message } from 'ant-design-vue';
import {
  BellOutlined,
  ClockCircleOutlined,
  DashboardOutlined,
  DownOutlined,
  LogoutOutlined,
  QuestionCircleOutlined,
  SearchOutlined,
  StarOutlined,
  UserOutlined,
} from '@ant-design/icons-vue';
import ExternalSessionStatePanel from '@shared/components/ExternalSessionStatePanel.vue';
import SessionExpiredStatePanel from '@shared/components/SessionExpiredStatePanel.vue';
import ProductBrand from '@shared/components/ProductBrand.vue';
import {
  attemptSessionExpiredLoginNavigation,
  shouldBlockProtectedContent,
} from '@shared/authStorageSync';
import { useAuthStore } from './stores/auth';
import { retryAuthStorageSync } from './router';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();

const isLoginPage = computed(() => route.path === '/login');
const blockProtectedContent = computed(() => shouldBlockProtectedContent({
  isLoggedIn: auth.isLoggedIn,
  routeName: route.name,
  requiresAuth: route.meta.requiresAuth,
}));
const currentRouteName = computed(() => String(route.meta.navKey || route.name || ''));
const currentTitle = computed(() => (route.meta.title as string) || '看板目录');
const isDashboardReadingRoute = computed(() => route.name === 'PortalDashboard');
const portalLayoutClass = computed(() => [
  'portal-layout',
  'product-glass-shell',
  { 'portal-layout--reading': isDashboardReadingRoute.value },
]);
const headerSearchValue = ref('');
const portalNavItems = [
  { key: 'PortalHome', to: '/dashboards', label: '看板目录', icon: DashboardOutlined },
  { key: 'Favorites', to: '/favorites', label: '我的收藏', icon: StarOutlined },
  { key: 'Recent', to: '/recent', label: '最近查看', icon: ClockCircleOutlined },
];

watch(
  () => route.query.search,
  (search) => {
    headerSearchValue.value = typeof search === 'string' ? search : '';
  },
  { immediate: true },
);

onMounted(() => {
  if (auth.isLoggedIn && auth.externalSessionStatus === 'ready') {
    void auth.fetchUserInfo().catch(() => {});
  }
});

function handleLogout() {
  auth.logout();
  router.replace('/login');
}

function handlePortalSearch(value: string) {
  const search = value.trim();
  void router.push({
    name: 'PortalHome',
    query: search ? { search } : {},
  });
}

function handleUserMenuClick(info: { key: string }) {
  if (info.key === 'logout') handleLogout();
}

function handleNotifications() {
  message.info('暂无新的门户通知');
}

function handleHelp() {
  message.info('帮助中心暂未开放');
}

function retryExternalSession(): void {
  void retryAuthStorageSync();
}

function handleSessionExpiredLogin(): void {
  void attemptSessionExpiredLoginNavigation({
    currentPath: route.fullPath,
    fallbackPath: '/dashboards',
    replace: (target) => router.replace(target),
  });
}
</script>

<template>
  <ExternalSessionStatePanel
    v-if="auth.externalSessionStatus !== 'ready'"
    :status="auth.externalSessionStatus"
    @retry="retryExternalSession"
  />
  <SessionExpiredStatePanel
    v-else-if="blockProtectedContent"
    @login="handleSessionExpiredLogin"
  />
  <main v-else-if="isLoginPage" id="main-content" class="portal-login-shell portal-content--login" tabindex="-1">
    <router-view />
  </main>
  <section v-else :class="portalLayoutClass">
    <a href="#main-content" class="skip-link">跳到主要内容</a>
    <header class="portal-header product-glass-header">
      <div class="portal-header__brand">
        <ProductBrand subtitle="数据门户与业务看板中心" />
      </div>
      <nav class="portal-navigation" aria-label="数据门户导航">
        <router-link
          v-for="item in portalNavItems"
          :key="item.key"
          :to="item.to"
          :class="['portal-navigation__link', { 'is-selected': currentRouteName === item.key }]"
          :aria-current="currentRouteName === item.key ? 'page' : undefined"
        >
          <component :is="item.icon" aria-hidden="true" />
          <span>{{ item.label }}</span>
        </router-link>
      </nav>
      <label class="header-search product-glass-control">
        <SearchOutlined aria-hidden="true" />
        <span class="sr-only">搜索</span>
        <input
          v-model="headerSearchValue"
          type="search"
          placeholder="搜索看板"
          @keydown.enter="handlePortalSearch(headerSearchValue)"
        />
      </label>
      <div class="header-actions">
        <a-tooltip title="通知">
          <a-button
            type="text"
            class="header-icon-button header-icon-button--badge"
            aria-label="通知"
            @click="handleNotifications"
          >
            <template #icon><BellOutlined aria-hidden="true" /></template>
            <span class="notification-badge">3</span>
          </a-button>
        </a-tooltip>
        <a-tooltip title="帮助中心">
          <a-button
            type="text"
            class="header-icon-button"
            aria-label="帮助中心"
            @click="handleHelp"
          >
            <template #icon><QuestionCircleOutlined aria-hidden="true" /></template>
          </a-button>
        </a-tooltip>
        <a-dropdown placement="bottomRight">
          <a-button type="text" class="user-entry">
            <UserOutlined aria-hidden="true" />
            <span>{{ auth.currentUser?.username || '用户' }}</span>
            <DownOutlined class="user-entry-caret" aria-hidden="true" />
          </a-button>
          <template #overlay>
            <a-menu @click="handleUserMenuClick">
              <a-menu-item key="logout">
                <LogoutOutlined aria-hidden="true" />
                退出登录
              </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown>
      </div>
    </header>

    <main class="portal-main-shell product-glass-main">
      <section id="main-content" tabindex="-1" class="portal-content product-glass-content">
        <router-view />
      </section>
    </main>
  </section>
</template>

<style scoped>
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
}

.skip-link {
  position: fixed;
  top: 8px;
  left: 12px;
  z-index: 2000;
  padding: 8px 12px;
  transform: translateY(-160%);
  border-radius: var(--product-radius-control);
  background: var(--product-glass-panel-background);
  color: var(--product-color-primary);
  box-shadow: var(--product-glass-shadow-panel);
}

.skip-link:focus-visible {
  transform: translateY(0);
  outline: 2px solid var(--product-focus-ring);
  outline-offset: 2px;
}

.portal-login-shell {
  min-height: 100dvh;
}

.portal-content--login {
  padding: 0;
  background: transparent;
}

.portal-layout {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  gap: 14px;
  width: 100%;
  min-width: 1024px;
  min-height: 100vh;
  margin: 0;
  padding: 12px 16px 16px;
  background: transparent;
}

.portal-layout--reading {
  --portal-reading-outer-background: #f6f8fb;
  grid-template-rows: minmax(0, 1fr);
  gap: 0;
  height: 100dvh;
  min-height: 100dvh;
  padding: 0;
  background: var(--portal-reading-outer-background);
}

.product-glass-main,
.product-glass-header,
.product-glass-control {
  border: 1px solid var(--product-glass-border);
  backdrop-filter: blur(28px) saturate(145%);
  -webkit-backdrop-filter: blur(28px) saturate(145%);
}

.product-glass-main {
  background: var(--product-glass-shell-background);
  box-shadow: var(--product-glass-shadow-shell);
}

.portal-main-shell {
  position: relative;
  min-height: calc(100vh - 104px);
  padding: 16px;
  overflow: hidden;
  border-radius: var(--product-glass-radius-shell);
}

.portal-main-shell::before {
  position: absolute;
  inset: 0;
  z-index: -1;
  background: var(--product-glass-main-glow);
  content: "";
}

.portal-header {
  display: grid;
  grid-template-columns: auto auto minmax(240px, 420px) auto;
  align-items: center;
  gap: 18px;
  min-height: 66px;
  padding: 9px 16px;
  border-radius: var(--product-glass-radius-shell);
  background: var(--product-glass-shell-background);
  box-shadow: var(--product-glass-shadow-panel);
}

.portal-layout--reading .portal-header {
  display: none;
}

.portal-layout--reading .portal-main-shell {
  height: 100%;
  min-height: 0;
  padding: 0;
  border: 0;
  background: transparent;
  box-shadow: none;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}

.portal-layout--reading .portal-main-shell::before {
  display: none;
}

.portal-layout--reading .portal-content {
  height: 100%;
  min-height: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}

.portal-header__brand {
  min-width: 0;
  padding-right: 8px;
}

.portal-navigation {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.portal-navigation__link {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding: 0 14px;
  border-radius: 999px;
  color: var(--product-text-secondary);
  font-size: 14px;
  font-weight: 760;
  text-decoration: none;
  white-space: nowrap;
}

.portal-navigation__link:hover,
.portal-navigation__link.is-selected {
  background: var(--product-surface-selected);
  color: var(--product-glass-accent-strong);
}

.portal-navigation__link.is-selected {
  font-weight: 860;
}

.header-search {
  justify-self: center;
  display: flex;
  align-items: center;
  gap: 12px;
  width: min(360px, 100%);
  height: 48px;
  padding: 0 20px;
  border-color: var(--product-header-control-border);
  border-radius: 25px;
  background: var(--product-glass-input-background);
}

.header-search input {
  width: 100%;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--product-header-input-text);
  font-size: 14px;
  font-weight: 650;
}

.header-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
}

.header-icon-button,
.user-entry {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  background: var(--product-header-action-surface);
  color: var(--product-header-action-text);
}

.header-icon-button {
  position: relative;
  width: 45px;
  height: 45px;
  padding: 0;
}

.header-icon-button:hover,
.user-entry:hover {
  color: var(--product-color-primary);
}

.notification-badge {
  position: absolute;
  top: 4px;
  right: 7px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--product-color-coral);
  color: var(--product-text-on-accent);
  font-size: 10px;
  font-weight: 900;
  line-height: 16px;
}

.user-entry {
  gap: 7px;
  min-width: 0;
  height: 45px;
  padding: 0 14px;
  font-size: 14px;
  font-weight: 780;
}

.user-entry-caret {
  font-size: 10px;
}

.user-entry:hover {
  color: var(--product-color-primary);
}

.portal-content {
  min-width: 0;
  min-height: calc(100vh - 138px);
  padding: 0;
  border-radius: var(--product-glass-radius-panel);
  background: var(--product-glass-panel-background);
  border: 1px solid var(--product-glass-border);
  box-shadow: var(--product-glass-shadow-panel);
  backdrop-filter: blur(18px) saturate(140%);
  -webkit-backdrop-filter: blur(18px) saturate(140%);
}

@media (max-width: 1100px) {
  .portal-layout {
    width: 100%;
    min-width: 1024px;
    padding: 12px;
  }

  .portal-main-shell {
    min-height: calc(100vh - 104px);
    padding: 14px;
  }

  .portal-header {
    grid-template-columns: auto minmax(0, 1fr) minmax(200px, 300px) auto;
    gap: 12px;
  }
}
</style>
