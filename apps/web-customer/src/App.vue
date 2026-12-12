<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { ElConfigProvider } from 'element-plus';
import zhCn from 'element-plus/es/locale/lang/zh-cn';
import { currentUser, clearAuth } from './api';

const router = useRouter();
const route = useRoute();
const user = currentUser;
const menuOpen = ref(false);
const accountMenuOpen = ref(false);
const logo = `${import.meta.env.BASE_URL}favicon.png`;
const groups = [
  { title: '标的与交易', icon: 'chart', items: [
    { to: '/listings', label: '标的列表', icon: 'tag', names: ['listings'] },
    /*
     * 暂时隐藏的客户端模块；路由保持不变。
     * { to: '/indices', label: '价格指数', icon: 'trend', names: ['indices'] },
     * { to: '/spot', label: '现货交易', icon: 'swap', names: ['spot'] },
     * { to: '/rfq', label: '发起询价', icon: 'message', names: ['rfq', 'rfq-success'] },
     */
  ] },
  { title: '我的业务', icon: 'layers', items: [
    { to: '/auction-deals', label: '我的交易', icon: 'deal', names: ['auction-deals', 'auction-deal-detail'] },
    /*
     * { to: '/mine', label: '我的订单', icon: 'order', names: ['mine', 'rfq-detail', 'order-detail'] },
     * { to: '/forwards', label: '预售 / 持仓', icon: 'layers', names: ['forwards'] },
     * { to: '/rights', label: '权益', icon: 'shield', names: ['rights'] },
     * { to: '/bills', label: '账单', icon: 'receipt', names: ['bills'] },
     * { to: '/console', label: '控制台', icon: 'dashboard', names: ['console'] },
     */
  ] },
  /*
  { title: '其他', icon: 'info', items: [
    { to: '/account', label: '账号设置', icon: 'user', names: ['account'] },
    { to: '/about', label: '服务保障', icon: 'info', names: ['about'] },
  ] },
  */
];
const visibleGroups = computed(() => {
  if (user.value?.role !== 'partner') return groups;
  const allowedRoutes = new Set(['listings', 'auction-deals', 'auction-deal-detail']);
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => item.names.some((name) => allowedRoutes.has(name))),
    }))
    .filter((group) => group.items.length);
});
const iconPaths = {
  chart: 'M4 19V5m0 14h16M7 15l4-5 3 2 5-7m-4 0h4v4',
  dashboard: 'M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z',
  tag: 'M20 13L11 22 2 13V4h9zM7 8h.01',
  trend: 'M3 17l6-6 4 4 8-9M15 6h6v6',
  swap: 'M7 7h14l-4-4M17 17H3l4 4M21 7l-4 4M3 17l4-4',
  message: 'M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z',
  deal: 'M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3M7 12l3 3 7-7',
  order: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  layers: 'M12 3 2 8l10 5 10-5-10-5zM2 12l10 5 10-5M2 16l10 5 10-5',
  shield: 'M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11zM9 12l2 2 4-4',
  receipt: 'M4 3h16v18l-4-2-4 2-4-2-4 2zM8 8h8M8 12h8M8 16h4',
  user: 'M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10z',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 11v6M12 7h.01',
};
const activeGroup = computed(() => groups.find((group) =>
  group.items.some((item) => item.names.includes(route.name)),
));
const expandedGroups = ref(new Set(activeGroup.value ? [activeGroup.value.title] : []));
const accountInitial = computed(() => {
  const label = user.value?.name || user.value?.email || user.value?.phone || '客';
  return [...label][0]?.toUpperCase() || '客';
});

watch(() => route.fullPath, () => {
  menuOpen.value = false;
  expandedGroups.value = new Set(activeGroup.value ? [activeGroup.value.title] : []);
});

function toggleGroup(title) {
  const next = new Set(expandedGroups.value);
  if (next.has(title)) next.delete(title);
  else next.add(title);
  expandedGroups.value = next;
}

function closeAccountMenu(event) {
  if (!event.target.closest('.customer-account-menu')) accountMenuOpen.value = false;
}

onMounted(() => document.addEventListener('click', closeAccountMenu));
onBeforeUnmount(() => document.removeEventListener('click', closeAccountMenu));

function logout() {
  accountMenuOpen.value = false;
  clearAuth();
  router.replace({ name: 'login' });
}
</script>

<template>
  <ElConfigProvider :locale="zhCn">
    <router-view v-if="route.name === 'login'" :key="route.fullPath" />
    <div v-else class="customer-shell">
      <header class="customer-header">
        <button class="customer-menu-toggle" type="button" aria-label="打开导航" :aria-expanded="menuOpen" @click="menuOpen = !menuOpen">☰</button>
        <router-link class="customer-brand" to="/listings">
          <img :src="logo" alt="" />
          <span>硅元引擎</span>
        </router-link>
        <span class="customer-header-spacer" />
        <template v-if="user">
          <div class="customer-account-menu">
            <button class="customer-account-trigger" type="button" :aria-expanded="accountMenuOpen" aria-haspopup="menu" @click="accountMenuOpen = !accountMenuOpen">
              <span class="customer-avatar">{{ accountInitial }}</span>
              <span class="customer-account">{{ user.name || user.email || user.phone }}</span>
              <svg class="customer-account-caret" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
            </button>
            <div v-if="accountMenuOpen" class="customer-account-dropdown" role="menu">
              <div class="customer-account-meta">
                <strong>{{ user.name || user.email || user.phone }}</strong>
                <span>{{ user.role === 'partner' ? '供应商账户' : '客户账户' }}</span>
              </div>
              <router-link v-if="user.role !== 'partner'" to="/account" role="menuitem" @click="accountMenuOpen = false">账号设置</router-link>
              <button type="button" role="menuitem" @click="logout">退出登录</button>
            </div>
          </div>
        </template>
        <router-link v-else class="customer-header-action" to="/login">登录</router-link>
      </header>
      <div class="customer-body">
        <button v-if="menuOpen" class="customer-menu-backdrop" aria-label="关闭导航" @click="menuOpen = false" />
        <aside class="customer-sidebar" :class="{ 'is-open': menuOpen }">
          <nav aria-label="主导航">
            <div v-for="group in visibleGroups" :key="group.title" class="customer-nav-group">
                <button class="customer-nav-title" :class="{ 'has-active': group.title === activeGroup?.title }" type="button" :title="group.title"
                :aria-expanded="expandedGroups.has(group.title)" @click="toggleGroup(group.title)">
                <svg class="customer-nav-icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="iconPaths[group.icon]" /></svg>
                <span class="customer-nav-label">{{ group.title }}</span>
                <svg class="customer-nav-arrow" :class="{ expanded: expandedGroups.has(group.title) }" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
              </button>
              <div v-show="expandedGroups.has(group.title)" class="customer-nav-submenu">
                <router-link v-for="item in group.items" :key="item.to" :to="item.to"
                  class="customer-nav-link" :class="{ active: item.names.includes(route.name) }" :title="item.label">
                  <svg class="customer-nav-item-icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="iconPaths[item.icon]" /></svg>
                  <span class="customer-nav-label">{{ item.label }}</span>
                </router-link>
              </div>
            </div>
          </nav>
        </aside>
        <main class="app-main customer-main">
          <router-view :key="route.fullPath" />
        </main>
      </div>
    </div>
  </ElConfigProvider>
</template>
