import { createApp } from 'vue';
import { createPinia } from 'pinia';
import Antd from 'ant-design-vue';
import App from './App.vue';
import router, { startAuthStorageSync } from './router';
import { installAntSelectAccessibilityRepair } from './accessibility/antSelectAccessibility';
import 'ant-design-vue/dist/reset.css';
import '@shared/productUiTokens.css';
import '@shared/productGlassSurfaces.css';
import './style.css';

const app = createApp(App);
app.use(createPinia());
app.use(router);
app.use(Antd);

async function bootstrap() {
  await router.isReady();
  await startAuthStorageSync();
  app.mount('#app');
  installAntSelectAccessibilityRepair(document);
}

void bootstrap();
