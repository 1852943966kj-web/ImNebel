<template>
  <div class="picture-component">
    <img v-if="element.pictureConfig?.src" :src="element.pictureConfig.src" :style="{ objectFit: element.pictureConfig?.fit || 'cover' }" />
    <div v-else class="pic-placeholder"><PictureOutlined /><span>暂无图片</span></div>
  </div>
</template>

<script setup lang="ts">
import { PictureOutlined } from '@ant-design/icons-vue';
import type { EditorComponent } from '@/types/dashboard-center';
defineProps<{ element: EditorComponent }>();
</script>

<style scoped>
.picture-component { width: 100%; height: 100%; overflow: hidden; }
.picture-component img { width: 100%; height: 100%; display: block; }
.pic-placeholder { display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: #bfbfbf; font-size: 40px; gap: 8px; }
.pic-placeholder span { font-size: 14px; }
</style>
