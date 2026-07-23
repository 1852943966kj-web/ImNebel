import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { resolve } from 'path';

export default defineConfig({
  plugins: [vue()],
  publicDir: resolve(__dirname, '../shared/public'),
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
      '@shared': resolve(__dirname, '../shared'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  build: {
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          const normalizedId = id.replace(/\\/g, '/');
          if (!normalizedId.includes('/node_modules/')) return undefined;
          if (normalizedId.includes('/ant-design-vue/') || normalizedId.includes('/@ant-design/icons-vue/')) return 'antd';
          if (normalizedId.includes('/echarts/') || normalizedId.includes('/vue-echarts/')) return 'echarts';
          if (normalizedId.includes('/@antv/')) return 'antv';
          if (normalizedId.includes('/vue/') || normalizedId.includes('/vue-router/') || normalizedId.includes('/pinia/')) return 'vendor';
          return 'vendor';
        },
      },
    },
  },
});
