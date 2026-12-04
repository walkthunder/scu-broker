import { createApp } from 'vue';
import {
  ElButton,
  ElDatePicker,
  ElInput,
  ElLoading,
  ElOption,
  ElSelect,
  ElTable,
  ElTableColumn,
  ElTag,
} from 'element-plus';
import 'element-plus/es/components/button/style/css';
import 'element-plus/es/components/date-picker/style/css';
import 'element-plus/es/components/input/style/css';
import 'element-plus/es/components/loading/style/css';
import 'element-plus/es/components/select/style/css';
import 'element-plus/es/components/table/style/css';
import 'element-plus/es/components/tag/style/css';
import App from './App.vue';
import router from './router';
import './style.css';

const app = createApp(App);

app.use(router);
app.use(ElButton);
app.use(ElDatePicker);
app.use(ElInput);
app.use(ElLoading);
app.use(ElOption);
app.use(ElSelect);
app.use(ElTable);
app.use(ElTableColumn);
app.use(ElTag);
app.mount('#app');
