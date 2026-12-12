import { createRouter, createWebHistory } from 'vue-router';
import { getToken, getUser } from './api';
import RfqForm from './views/RfqForm.vue';
import RfqSuccess from './views/RfqSuccess.vue';
import MyOrders from './views/MyOrders.vue';
import Login from './views/Login.vue';
import RfqDetail from './views/RfqDetail.vue';
import OrderDetail from './views/OrderDetail.vue';
import About from './views/About.vue';
import Indices from './views/Indices.vue';
import Forwards from './views/Forwards.vue';
import Bills from './views/Bills.vue';
import Account from './views/Account.vue';
import Console from './views/Console.vue';
import SpotTrade from './views/SpotTrade.vue';
import Rights from './views/Rights.vue';
import AuctionDeals from './views/AuctionDeals.vue';
import AuctionDealDetail from './views/AuctionDealDetail.vue';
import Listings from './views/Listings.vue';

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', redirect: { name: 'listings' } },
    { path: '/listings', name: 'listings', component: Listings, meta: { auth: true } },
    { path: '/login', name: 'login', component: Login },
    { path: '/rfq', name: 'rfq', component: RfqForm, meta: { auth: true } },
    { path: '/rfq/success', name: 'rfq-success', component: RfqSuccess, meta: { auth: true } },
    { path: '/mine', name: 'mine', component: MyOrders, meta: { auth: true } },
    { path: '/auction-deals', name: 'auction-deals', component: AuctionDeals, meta: { auth: true } },
    { path: '/auction-deals/:id', name: 'auction-deal-detail', component: AuctionDealDetail, meta: { auth: true } },
    { path: '/account', name: 'account', component: Account, meta: { auth: true } },
    { path: '/console', name: 'console', component: Console, meta: { auth: true } },
    { path: '/spot', name: 'spot', component: SpotTrade, meta: { auth: true } },
    { path: '/rights', name: 'rights', component: Rights, meta: { auth: true } },
    { path: '/rfqs/:id', name: 'rfq-detail', component: RfqDetail, meta: { auth: true } },
    { path: '/orders/:id', name: 'order-detail', component: OrderDetail, meta: { auth: true } },
    { path: '/indices', name: 'indices', component: Indices },
    { path: '/forwards', name: 'forwards', component: Forwards, meta: { auth: true } },
    { path: '/bills', name: 'bills', component: Bills, meta: { auth: true } },
    { path: '/about', name: 'about', component: About },
  ],
  scrollBehavior(to) {
    if (to.hash) return { el: to.hash, top: 72 };
    return { top: 0 };
  },
});

router.beforeEach((to) => {
  if (to.meta.auth && !getToken()) {
    return { name: 'login', query: { redirect: to.fullPath } };
  }
  if (
    getUser()?.role === 'partner' &&
    !['listings', 'auction-deals', 'auction-deal-detail'].includes(to.name)
  ) {
    return { name: 'listings' };
  }
  if (to.name === 'login' && getToken()) {
    return { path: typeof to.query.redirect === 'string' ? to.query.redirect : '/listings' };
  }
});

export default router;
