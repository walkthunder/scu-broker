<script setup>
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  ArrowDown,
  Coin,
  Document,
  Odometer,
  PriceTag,
  Shop,
  SwitchButton,
  TrendCharts,
  UserFilled,
} from '@element-plus/icons-vue';
import { clearAuth, getUser } from '../api';

const route = useRoute();
const router = useRouter();
const user = computed(() => getUser());
const adminLogo = `${import.meta.env.BASE_URL}admin-favicon.png`;

const menuGroups = computed(() => [
  {
    title: '总览',
    icon: Odometer,
    items: [{ path: '/', label: 'Dashboard' }],
  },
  /*
   * 临时隐藏以下后台导航分组；页面路由和后台接口保持不变。
   * {
   *   title: '行情与指数',
   *   icon: TrendCharts,
   *   items: [
   *     { path: '/skus', label: 'SKU 管理' },
   *     { path: '/prices', label: '参考价管理' },
   *     { path: '/indices', label: '价格指数' },
   *     { path: '/price-discovery', label: '价格发现 FRD' },
   *   ],
   * },
   * {
   *   title: '远期与交割',
   *   icon: Coin,
   *   items: [
   *     { path: '/forwards', label: '远期/预售台' },
   *     { path: '/rights', label: '认购/认沽' },
   *     { path: '/settlement-bills', label: '远期结算' },
   *     { path: '/delivery', label: '实物交割' },
   *     { path: '/risk', label: '风控与作业' },
   *     { path: '/partners', label: '伙伴入驻' },
   *   ],
   * },
   * {
   *   title: '现货运营',
   *   icon: Shop,
   *   items: [
   *     { path: '/rfqs', label: '询价管理' },
   *     { path: '/orders', label: '订单管理' },
   *     { path: '/finance', label: '财务管理' },
   *     { path: '/crm', label: '销售 CRM' },
   *   ],
   * },
   */
  {
    title: '用户管理',
    icon: UserFilled,
    items: [
      { path: '/user-management/customers', label: '客户管理' },
      { path: '/user-management/suppliers', label: '供应商管理' },
      ...(user.value?.role === 'admin'
        ? [{ path: '/user-management/accounts', label: '账号管理' }]
        : []),
    ],
  },
  {
    title: '标的与挂牌',
    icon: PriceTag,
    items: [
      { path: '/auction-deals', label: '拍卖交易' },
      { path: '/listing-platforms', label: '挂牌渠道' },
    ],
  },
  /*
   * {
   *   title: '内容',
   *   icon: Document,
   *   items: [
   *     { path: '/announcements', label: '通告管理' },
   *     { path: '/deal-feeds', label: '成交动态' },
   *   ],
   * },
   */
]);

const activeGroup = computed(() =>
  menuGroups.value.find((group) => group.items.some((item) => item.path === route.path))?.title,
);

const roleLabel = computed(() => {
  const r = user.value?.role;
  if (r === 'admin') return 'Admin';
  if (r === 'broker') return 'Broker';
  return r || 'Staff';
});

function onUserCommand(cmd) {
  if (cmd === 'logout') {
    clearAuth();
    router.push('/login');
  }
}
</script>

<template>
  <el-container class="admin-shell" direction="vertical">
    <el-header class="admin-header" height="56px">
      <div class="admin-brand">
        <img class="admin-brand-logo" :src="adminLogo" alt="" />
        <span class="admin-brand-name">硅元引擎</span>
      </div>
      <div class="admin-header-spacer" />
      <el-dropdown class="admin-header-dropdown" trigger="click" @command="onUserCommand">
        <div class="admin-header-user">
          <el-avatar
            class="admin-header-avatar"
            :size="32"
            :src="user?.avatar || undefined"
          >
            <el-icon><UserFilled /></el-icon>
          </el-avatar>
          <el-icon class="admin-header-caret"><ArrowDown /></el-icon>
        </div>
        <template #dropdown>
          <el-dropdown-menu>
            <div class="admin-user-meta">
              <div class="admin-user-name">{{ user?.name || user?.phone || '运营' }}</div>
              <div class="admin-user-role">{{ roleLabel }}</div>
            </div>
            <el-dropdown-item divided command="logout">
              <el-icon><SwitchButton /></el-icon>
              退出登录
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </el-header>
    <el-container class="admin-body">
      <el-aside class="admin-aside" width="232px">
        <el-menu
          :key="route.path"
          class="admin-menu"
          :default-active="route.path"
          :default-openeds="activeGroup ? [activeGroup] : []"
          background-color="transparent"
          text-color="#8a94a6"
          active-text-color="#ffffff"
          router
        >
          <el-sub-menu v-for="g in menuGroups" :key="g.title" :index="g.title">
            <template #title>
              <el-icon><component :is="g.icon" /></el-icon>
              <span>{{ g.title }}</span>
            </template>
            <el-menu-item v-for="m in g.items" :key="m.path" :index="m.path">
              {{ m.label }}
            </el-menu-item>
          </el-sub-menu>
        </el-menu>
      </el-aside>
      <el-main class="admin-main">
        <router-view />
      </el-main>
    </el-container>
  </el-container>
</template>
