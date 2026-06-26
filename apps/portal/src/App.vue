<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from './stores/auth';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();

const isLoginPage = computed(() => route.path === '/login');
const currentRouteName = computed(() => route.name as string);

onMounted(() => {
  if (auth.isLoggedIn) {
    auth.fetchUserInfo();
  }
});

function handleLogout() {
  auth.logout();
}

function handleMenuClick(info: { key: string }) {
  router.push({ name: info.key });
}
</script>

<template>
  <a-layout class="portal-layout">
    <a-layout-header v-if="!isLoginPage" class="portal-header">
      <div class="header-left">
        <div class="header-logo">
          <span class="logo-icon">&#9670;</span>
          <span class="logo-text">三青漆BI</span>
        </div>
        <a-menu
          :selected-keys="[currentRouteName as string]"
          mode="horizontal"
          theme="dark"
          class="header-nav"
          @click="handleMenuClick"
        >
          <a-menu-item key="PortalHome">
            <router-link to="/dashboards">看板目录</router-link>
          </a-menu-item>
          <a-menu-item key="Favorites">
            <router-link to="/favorites">我的收藏</router-link>
          </a-menu-item>
          <a-menu-item key="Recent">
            <router-link to="/recent">最近查看</router-link>
          </a-menu-item>
        </a-menu>
      </div>
      <div class="header-right">
        <span class="user-info" v-if="auth.currentUser">
          <UserOutlined />
          {{ auth.currentUser.username }}
        </span>
        <a-button type="text" class="logout-btn" @click="handleLogout">
          <template #icon><LogoutOutlined /></template>
          退出
        </a-button>
      </div>
    </a-layout-header>
    <a-layout-content class="portal-content">
      <router-view />
    </a-layout-content>
  </a-layout>
</template>

<style scoped>
.portal-layout {
  min-height: 100vh;
}

.portal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 24px;
  background: #001529;
  height: 56px;
  line-height: 56px;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 32px;
}

.header-logo {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: default;
}

.logo-icon {
  color: #1890ff;
  font-size: 22px;
}

.logo-text {
  color: #fff;
  font-size: 18px;
  font-weight: 600;
  letter-spacing: 1px;
}

.header-nav {
  flex: 1;
  border-bottom: none;
  background: transparent;
}

.header-nav .ant-menu-item {
  padding: 0 20px;
}

.header-nav .ant-menu-item a {
  color: rgba(255, 255, 255, 0.65);
}

.header-nav .ant-menu-item-selected a {
  color: #fff;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 16px;
}

.user-info {
  color: rgba(255, 255, 255, 0.85);
  font-size: 14px;
}

.logout-btn {
  color: rgba(255, 255, 255, 0.65);
}

.logout-btn:hover {
  color: #fff;
}

.portal-content {
  padding: 24px;
  min-height: calc(100vh - 56px);
  background: #f0f2f5;
}
</style>
