import { createApp } from 'vue';
import ElementPlus, { vLoading } from 'element-plus';
import 'element-plus/dist/index.css';
import './style.css';
import zhCn from 'element-plus/es/locale/lang/zh-cn';
import App from './App.vue';
import router from './router';
import { vAppLoading } from './directives/loading';

document.documentElement.style.setProperty(
  '--app-loading-mask',
  `url(${import.meta.env.BASE_URL}admin-favicon.png)`,
);

createApp(App)
  .use(router)
  .use(ElementPlus, { locale: zhCn })
  .directive('loading', vAppLoading(vLoading))
  .mount('#app');
