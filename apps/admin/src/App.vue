<template>
  <ExternalSessionStatePanel
    v-if="authStore.externalSessionStatus !== 'ready'"
    :status="authStore.externalSessionStatus"
    @retry="retryExternalSession"
  />
  <SessionExpiredStatePanel
    v-else-if="blockProtectedContent"
    @login="handleSessionExpiredLogin"
  />
  <template v-else>
    <a href="#main-content" class="skip-link">跳到主要内容</a>

    <router-view
      v-if="isFocusMode"
      id="main-content"
      :class="['app-focus-view', { 'app-focus-view--editor': isEditorFocusMode }]"
    />

    <section
      v-else-if="!isLoginPage"
      :class="[
        'app-layout',
        'product-glass-shell',
        {
          'app-layout--collapsed': !isMobile && collapsed,
          'app-layout--mobile-nav-open': mobileMenuOpen,
        },
      ]"
    >
      <aside class="app-sider product-glass-sidebar">
        <div class="sider-brand">
          <ProductBrand :compact="!isMobile && collapsed" subtitle="内部看板发布与管理平台" />
        </div>
        <a-segmented
          :value="currentProductArea"
          :options="sceneOptions"
          class="product-area-switcher"
          @change="handleProductAreaChange"
        />
        <div class="sider-area-label">{{ currentAreaLabel }}</div>
        <nav :aria-label="currentAreaLabel" class="product-navigation">
          <ul class="product-navigation__list">
            <li v-for="item in currentNavigation" :key="item.key" class="product-navigation__item">
              <template v-if="item.children?.length">
                <button
                  type="button"
                  class="product-navigation__group-button"
                  :aria-expanded="isNavigationGroupOpen(item.key) && (isMobile || !collapsed)"
                  :aria-controls="`product-navigation-group-${item.key}`"
                  :aria-label="!isMobile && collapsed ? item.label : undefined"
                  @click="toggleNavigationGroup(item.key)"
                >
                  <component :is="navigationIcons[item.icon || '']" v-if="item.icon" aria-hidden="true" />
                  <span class="product-navigation__label">{{ item.label }}</span>
                  <DownOutlined class="product-navigation__chevron" aria-hidden="true" />
                </button>
                <ul
                  v-show="isNavigationGroupOpen(item.key) && (isMobile || !collapsed)"
                  :id="`product-navigation-group-${item.key}`"
                  class="product-navigation__children"
                >
                  <li v-for="child in item.children" :key="child.key">
                    <router-link
                      :to="child.path || '/'"
                      :class="['product-navigation__link', { 'is-selected': isNavigationSelected(child.key) }]"
                      :aria-current="isNavigationSelected(child.key) ? 'page' : undefined"
                      @click="closeMobileNavigation"
                    >
                      {{ child.label }}
                    </router-link>
                  </li>
                </ul>
              </template>
              <router-link
                v-else
                :to="item.path || '/'"
                :class="['product-navigation__link', 'product-navigation__link--root', { 'is-selected': isNavigationSelected(item.key) }]"
                :aria-current="isNavigationSelected(item.key) ? 'page' : undefined"
                :aria-label="!isMobile && collapsed ? item.label : undefined"
                @click="closeMobileNavigation"
              >
                <component :is="navigationIcons[item.icon || '']" v-if="item.icon" aria-hidden="true" />
                <span class="product-navigation__label">{{ item.label }}</span>
              </router-link>
            </li>
          </ul>
        </nav>
        <a-dropdown placement="topRight">
          <button type="button" class="sider-user-card" aria-label="打开用户菜单">
            <img src="/product-frame/avatar.png" alt="" />
            <span>
              <strong>{{ authStore.currentUser?.username || '用户' }}</strong>
              <small>{{ currentAreaLabel || '产品管理员' }}</small>
            </span>
            <DownOutlined aria-hidden="true" />
          </button>
          <template #overlay>
            <a-menu @click="handleUserMenuClick">
              <a-menu-item key="logout">
                <LogoutOutlined aria-hidden="true" />
                退出登录
              </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown>
      </aside>

      <main class="app-main-shell product-glass-main">
        <header class="app-header product-glass-header">
        <div class="header-context">
          <a-button
            type="text"
            class="header-icon-button"
            :aria-label="navigationControlLabel"
            @click="toggleNavigation"
          >
            <template #icon>
              <MenuUnfoldOutlined v-if="isMobile ? !mobileMenuOpen : collapsed" aria-hidden="true" />
              <MenuFoldOutlined v-else aria-hidden="true" />
            </template>
          </a-button>
          <div class="header-title">
            <span>{{ currentAreaLabel }}</span>
            <strong>{{ currentTitle || '工作台' }}</strong>
          </div>
        </div>

        <label class="header-search product-glass-control">
          <SearchOutlined aria-hidden="true" />
          <span class="sr-only">搜索</span>
          <input
            v-model="headerSearchValue"
            type="search"
            placeholder="搜索看板 / 分析表 / 数据集 / 成员"
            @keydown.enter="handleHeaderSearch"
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
              <span class="notification-badge">8</span>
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
            <a-button type="text" class="header-user-button">
              <UserOutlined aria-hidden="true" />
              <span class="header-user-name">{{ authStore.currentUser?.username || '用户' }}</span>
              <DownOutlined class="header-user-caret" aria-hidden="true" />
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

        <section
        id="main-content"
        tabindex="-1"
        :class="['app-content', 'product-glass-content', { 'app-content--workspace': isWorkspaceRoute }]"
      >
        <router-view />
        </section>
      </main>

      <button
        v-if="isMobile && mobileMenuOpen"
        type="button"
        class="app-sider-backdrop"
        aria-label="关闭导航"
        @click="mobileMenuOpen = false"
      />
    </section>

    <main v-else id="main-content" class="app-login-view" tabindex="-1">
      <router-view />
    </main>
  </template>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch, type Component } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { message, Modal } from 'ant-design-vue';
import {
  ApartmentOutlined,
  AuditOutlined,
  BarChartOutlined,
  BellOutlined,
  DashboardOutlined,
  DatabaseOutlined,
  DownOutlined,
  ExperimentOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  NodeIndexOutlined,
  QuestionCircleOutlined,
  SafetyOutlined,
  SearchOutlined,
  SendOutlined,
  SettingOutlined,
  UserOutlined,
} from '@ant-design/icons-vue';
import ExternalSessionStatePanel from '@shared/components/ExternalSessionStatePanel.vue';
import ProductBrand from '@shared/components/ProductBrand.vue';
import SessionExpiredStatePanel from '@shared/components/SessionExpiredStatePanel.vue';
import {
  attemptSessionExpiredLoginNavigation,
  shouldBlockProtectedContent,
} from '@shared/authStorageSync';
import {
  adminNavigationGroups,
  navigationToggleLabel,
  productAreaDefaultPaths,
  productAreaOptions,
  readProductAreaRoute,
  saveProductAreaRoute,
  storeFocusReturnContext,
  type ProductArea,
  type ProductNavigationItem,
} from '@shared/productNavigation';
import { retryAuthStorageSync } from './router';
import { useAuthStore } from './stores/auth';

type AdminProductArea = Extract<ProductArea, 'analysis' | 'admin'>;

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();

const collapsed = ref(false);
const isMobile = ref(
  typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches,
);
const mobileMenuOpen = ref(false);
const headerSearchValue = ref('');
const selectedKeys = ref<string[]>([]);
const openKeys = ref<string[]>([]);
let mobileMediaQuery: MediaQueryList | null = null;

const navigationIcons: Record<string, Component> = {
  workspace: DashboardOutlined,
  data: DatabaseOutlined,
  semantic: NodeIndexOutlined,
  analysis: ExperimentOutlined,
  dashboard: BarChartOutlined,
  publish: SendOutlined,
  organization: ApartmentOutlined,
  permission: SafetyOutlined,
  audit: AuditOutlined,
  settings: SettingOutlined,
};

const isLoginPage = computed(() => route.path === '/login');
const isFocusMode = computed(() => route.meta.focusMode === true);
const isEditorFocusMode = computed(() =>
  route.name === 'DashboardEditor' || route.name === 'AnalysisTableEditor',
);
const blockProtectedContent = computed(() =>
  shouldBlockProtectedContent({
    isLoggedIn: authStore.isLoggedIn,
    routeName: route.name,
    requiresAuth: route.meta.requiresAuth,
  }),
);
const currentProductArea = computed<AdminProductArea>(() =>
  route.meta.productArea === 'admin' ? 'admin' : 'analysis',
);
const currentTitle = computed(() => (route.meta.title as string) || '');
const navigationControlLabel = computed(() =>
  navigationToggleLabel({
    isMobile: isMobile.value,
    mobileMenuOpen: mobileMenuOpen.value,
    collapsed: collapsed.value,
  }),
);
const currentAreaLabel = computed(
  () => productAreaOptions.find((area) => area.value === currentProductArea.value)?.label || '',
);
const sceneOptions = computed(() =>
  productAreaOptions.map((area) => ({
    value: area.value,
    label: isMobile.value
      ? area.value === 'analysis'
        ? '分析'
        : area.value === 'admin'
          ? '管理'
          : '门户'
      : area.label,
  })),
);
const currentNavigation = computed<ProductNavigationItem[]>(() =>
  adminNavigationGroups[currentProductArea.value]
    .map((item) => ({
      ...item,
      children: item.children?.filter(
        (child) => !child.permission || authStore.hasPermission(child.permission),
      ),
    }))
    .filter((item) => !item.children || item.children.length > 0),
);
const isWorkspaceRoute = computed(() => {
  const routeName = String(route.name || '');
  return (
    routeName === 'DashboardPreview' ||
    routeName === 'SemanticModelWorkbench' ||
    routeName === 'AiHtmlMockPreview' ||
    route.name === 'AiHtmlAssetEditor'
  );
});

function syncNavigationSelection(): void {
  const navKey = String(route.meta.navKey || route.name || '');
  selectedKeys.value = navKey ? [navKey] : [];
  const parent = currentNavigation.value.find((item) =>
    item.children?.some((child) => child.key === navKey),
  );
  openKeys.value = parent ? [parent.key] : [];
}

watch(
  () => [route.fullPath, route.meta.productArea, route.meta.focusMode, route.meta.navKey, route.name],
  () => {
    if (!isFocusMode.value && (route.meta.productArea === 'analysis' || route.meta.productArea === 'admin')) {
      saveProductAreaRoute(window.sessionStorage, currentProductArea.value, route.fullPath);
    }
    syncNavigationSelection();
  },
  { immediate: true },
);

const removeFocusCaptureGuard = router.beforeEach((to, from) => {
  if (
    to.meta.focusMode === true
    && from.meta.focusMode !== true
    && (from.meta.productArea === 'analysis' || from.meta.productArea === 'admin')
  ) {
    storeFocusReturnContext(window.sessionStorage, {
      productArea: from.meta.productArea,
      path: from.fullPath,
      scrollX: window.scrollX,
      scrollY: window.scrollY,
    });
  }
});

function isNavigationSelected(key: string): boolean {
  return selectedKeys.value.includes(key);
}

function isNavigationGroupOpen(key: string): boolean {
  return openKeys.value.includes(key);
}

function toggleNavigationGroup(key: string): void {
  if (!isMobile.value && collapsed.value) {
    collapsed.value = false;
    openKeys.value = [key];
    return;
  }
  openKeys.value = isNavigationGroupOpen(key)
    ? openKeys.value.filter((candidate) => candidate !== key)
    : [...openKeys.value, key];
}

function closeMobileNavigation(): void {
  mobileMenuOpen.value = false;
}

function handleProductAreaChange(value: string | number): void {
  const area = String(value) as ProductArea;
  if (area === 'portal') {
    const configuredBase = String(import.meta.env.VITE_PORTAL_BASE_URL || '').trim();
    if (!configuredBase) {
      message.warning('数据门户地址尚未配置');
      return;
    }
    const target = `${configuredBase.replace(/\/+$/, '')}${productAreaDefaultPaths.portal}`;
    window.location.assign(target);
    return;
  }
  if (area === currentProductArea.value) return;
  saveProductAreaRoute(window.sessionStorage, currentProductArea.value, route.fullPath);
  void router.push(readProductAreaRoute(window.sessionStorage, area));
}

function toggleNavigation(): void {
  if (isMobile.value) {
    mobileMenuOpen.value = !mobileMenuOpen.value;
    return;
  }
  collapsed.value = !collapsed.value;
}

function syncMobileState(event: MediaQueryListEvent | MediaQueryList): void {
  isMobile.value = event.matches;
  if (!event.matches) mobileMenuOpen.value = false;
}

function handleHelp(): void {
  message.info('帮助中心暂未开放');
}

function handleNotifications(): void {
  message.info('暂无新的系统通知');
}

function handleHeaderSearch(): void {
  const keyword = headerSearchValue.value.trim();
  if (!keyword) return;
  message.info(`搜索“${keyword}”功能即将开放`);
}

function handleUserMenuClick({ key }: { key: string }): void {
  if (key === 'logout') handleLogout();
}

function handleLogout(): void {
  Modal.confirm({
    title: '提示',
    content: '确定要退出登录吗？',
    okText: '确定',
    cancelText: '取消',
    onOk() {
      authStore.logout();
      void router.push('/login');
    },
  });
}

onMounted(() => {
  if (authStore.isLoggedIn && authStore.externalSessionStatus === 'ready') {
    void authStore.fetchUserInfo().catch(() => {});
  }
  mobileMediaQuery = window.matchMedia('(max-width: 900px)');
  syncMobileState(mobileMediaQuery);
  mobileMediaQuery.addEventListener('change', syncMobileState);
});

onUnmounted(() => {
  removeFocusCaptureGuard();
  mobileMediaQuery?.removeEventListener('change', syncMobileState);
  mobileMediaQuery = null;
});

function retryExternalSession(): void {
  void retryAuthStorageSync();
}

function handleSessionExpiredLogin(): void {
  void attemptSessionExpiredLoginNavigation({
    currentPath: route.fullPath,
    fallbackPath: '/workspace',
    replace: (target) => router.replace(target),
  });
}
</script>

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

.app-login-view {
  min-height: 100dvh;
}

.app-layout {
  display: grid;
  grid-template-columns: var(--product-desktop-sidebar-width) minmax(0, 1fr);
  gap: 14px;
  width: 100%;
  min-width: 1024px;
  min-height: 100vh;
  margin: 0;
  padding: 12px 14px;
  background: transparent;
}

.app-focus-view {
  width: 100%;
  height: 100dvh;
  min-height: 0;
  overflow: hidden;
}

.app-focus-view--editor {
  background: #f5f7fb;
}

.product-glass-main,
.product-glass-sidebar,
.product-glass-header,
.product-glass-control {
  border: 1px solid var(--product-glass-border);
  backdrop-filter: blur(28px) saturate(145%);
  -webkit-backdrop-filter: blur(28px) saturate(145%);
}

.product-glass-main,
.product-glass-sidebar {
  background: var(--product-glass-shell-background);
  box-shadow: var(--product-glass-shadow-shell);
}

.app-sider {
  position: sticky;
  top: 12px;
  z-index: 100;
  display: flex;
  flex-direction: column;
  height: calc(100vh - 24px);
  min-height: 0;
  padding: 28px 14px 20px;
  overflow: hidden;
  border-radius: var(--product-glass-radius-shell);
}

.sider-brand {
  padding: 2px 12px 18px;
}

.product-area-switcher {
  display: grid;
  margin: 0 6px 20px;
  padding: 7px;
  border-radius: 18px;
  background: var(--product-nav-switcher-background);
}

.product-area-switcher :deep(.ant-segmented-group) {
  display: grid;
  grid-template-columns: 1fr;
  gap: 8px;
}

.product-area-switcher :deep(.ant-segmented-item) {
  min-height: 38px;
  border-radius: 13px;
  color: var(--product-nav-item-text);
  font-size: 14px;
  font-weight: 750;
}

.product-area-switcher :deep(.ant-segmented-thumb),
.product-area-switcher :deep(.ant-segmented-item-selected) {
  border-radius: 13px;
  background: var(--product-nav-item-selected-background);
  box-shadow: var(--product-nav-item-selected-shadow);
}

.product-area-switcher :deep(.ant-segmented-item-selected) {
  color: var(--product-color-primary);
}

.sider-area-label {
  padding: 0 14px 10px;
  overflow: hidden;
  color: var(--product-text-muted);
  font-size: 12px;
  font-weight: 780;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.product-navigation {
  min-height: 0;
  overflow-y: auto;
  padding: 2px 2px 14px;
}

.product-navigation__list,
.product-navigation__children {
  margin: 0;
  padding: 0;
  list-style: none;
}

.product-navigation__item + .product-navigation__item {
  margin-top: 4px;
}

.product-navigation__group-button,
.product-navigation__link {
  display: flex;
  width: 100%;
  min-width: 0;
  min-height: 43px;
  align-items: center;
  gap: 13px;
  padding: 0 14px;
  border: 0;
  border-radius: 15px;
  background: transparent;
  color: var(--product-text-secondary);
  font: inherit;
  font-size: 15px;
  font-weight: 720;
  text-align: left;
  text-decoration: none;
  cursor: pointer;
}

.product-navigation__group-button:hover,
.product-navigation__link:hover,
.product-navigation__link.is-selected {
  background: var(--product-surface-selected);
  color: var(--product-glass-accent-strong);
}

.product-navigation__link.is-selected {
  font-weight: 840;
}

.product-navigation__group-button:focus-visible,
.product-navigation__link:focus-visible {
  outline: 2px solid var(--product-focus-ring);
  outline-offset: 1px;
}

.product-navigation__label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.product-navigation__chevron {
  margin-left: auto;
  color: var(--product-text-muted);
  font-size: 12px;
  transition: transform 0.18s ease;
}

.product-navigation__group-button[aria-expanded='true'] .product-navigation__chevron {
  transform: rotate(180deg);
}

.product-navigation__children {
  padding-left: 42px;
}

.product-navigation__children .product-navigation__link {
  min-height: 34px;
  padding: 0 12px;
  font-size: 13px;
}

.sider-user-card {
  display: grid;
  grid-template-columns: 46px 1fr 14px;
  align-items: center;
  gap: 11px;
  min-height: 78px;
  width: 100%;
  margin-top: auto;
  padding: 10px;
  border: 0;
  border-radius: 18px;
  background: var(--product-user-card-background);
  color: var(--product-text-primary);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.sider-user-card img {
  width: 46px;
  height: 46px;
  border-radius: 50%;
}

.sider-user-card strong,
.sider-user-card small {
  display: block;
}

.sider-user-card strong {
  min-width: 0;
  overflow: hidden;
  font-weight: 850;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sider-user-card small {
  margin-top: 3px;
  color: var(--product-text-muted);
  font-size: 12px;
}

.app-main-shell {
  position: relative;
  min-height: calc(100vh - 24px);
  padding: 18px 20px 22px;
  overflow: hidden;
  border-radius: var(--product-glass-radius-shell);
}

.app-main-shell::before {
  position: absolute;
  inset: 0;
  z-index: -1;
  background: var(--product-glass-main-glow);
  content: "";
}

.app-header {
  display: grid;
  grid-template-columns: 230px minmax(260px, 1fr) auto;
  align-items: center;
  gap: 16px;
  min-height: 48px;
  margin-bottom: 14px;
  line-height: normal;
  background: transparent;
  border: 0;
  box-shadow: none;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}

.header-context {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 16px;
}

.header-title span,
.header-title strong {
  display: block;
}

.header-title span {
  color: var(--product-text-muted);
  font-size: 12px;
  font-weight: 780;
}

.header-title strong {
  min-width: 0;
  overflow: hidden;
  color: var(--product-text-primary);
  font-size: 20px;
  font-weight: 900;
  text-overflow: ellipsis;
  white-space: nowrap;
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

.header-search input::placeholder {
  color: var(--product-text-muted);
}

.header-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
}

.header-icon-button,
.header-user-button {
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
.header-user-button:hover {
  color: var(--product-color-primary);
}

.header-icon-button--badge {
  overflow: visible;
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

.header-user-button {
  gap: 8px;
  min-width: 0;
  height: 45px;
  padding: 0 14px;
  font-weight: 780;
}

.header-user-name {
  max-width: 140px;
  overflow: hidden;
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.header-user-caret {
  font-size: 10px;
}

.app-content {
  width: 100%;
  min-width: 0;
  min-height: calc(100vh - 150px);
  padding: 0;
  overflow-x: hidden;
  border-radius: var(--product-glass-radius-panel);
  background: var(--product-glass-panel-background);
  border: 1px solid var(--product-glass-border);
  box-shadow: var(--product-glass-shadow-panel);
  backdrop-filter: blur(18px) saturate(140%);
  -webkit-backdrop-filter: blur(18px) saturate(140%);
}

.app-content--workspace {
  height: calc(100vh - 88px);
  min-height: 0;
  overflow: hidden;
}

.app-sider-backdrop {
  position: fixed;
  inset: 0;
  z-index: 99;
  padding: 0;
  border: 0;
  background: var(--product-overlay-scrim);
}

.app-layout--collapsed {
  grid-template-columns: 88px minmax(0, 1fr);
}

.app-layout--collapsed .app-sider {
  padding-inline: 10px;
}

.app-layout--collapsed .sider-brand {
  padding-inline: 0;
  text-align: center;
}

.app-layout--collapsed .product-area-switcher,
.app-layout--collapsed .sider-area-label,
.app-layout--collapsed .sider-user-card span,
.app-layout--collapsed .sider-user-card :deep(.anticon),
.app-layout--collapsed .product-navigation__label,
.app-layout--collapsed .product-navigation__chevron,
.app-layout--collapsed .product-navigation__children {
  display: none;
}

.app-layout--collapsed .product-navigation__group-button,
.app-layout--collapsed .product-navigation__link--root {
  justify-content: center;
  padding-inline: 0;
}

.app-layout--collapsed .sider-user-card {
  grid-template-columns: 1fr;
  min-height: 58px;
  padding: 6px;
}

.app-layout--collapsed .sider-user-card img {
  margin: 0 auto;
}

@media (max-width: 1100px) {
  .app-layout {
    width: 100%;
    min-width: 1024px;
    grid-template-columns: 220px minmax(0, 1fr);
    padding: 12px;
  }

  .app-sider {
    top: 12px;
    height: calc(100vh - 24px);
  }

  .app-main-shell {
    min-height: calc(100vh - 24px);
    padding: 20px;
  }

  .app-header {
    grid-template-columns: 190px minmax(180px, 1fr) auto;
    gap: 12px;
  }

  .header-user-name {
    max-width: 88px;
  }
}

@media (max-width: 900px) {
  .app-layout {
    display: block;
    width: calc(100vw - 24px);
  }

  .app-header {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .header-search,
  .header-user-name {
    display: none;
  }

  .header-user-button {
    width: 40px;
    padding: 0;
  }

  .app-sider {
    position: fixed;
    top: 12px;
    left: 12px;
    width: 246px;
    height: calc(100vh - 24px);
    transform: translateX(-100%);
    transition: transform 0.18s ease;
  }

  .app-layout--mobile-nav-open .app-sider {
    transform: translateX(0);
  }

  .app-main-shell {
    min-height: calc(100vh - 24px);
  }
}
</style>
