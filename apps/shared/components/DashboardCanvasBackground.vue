<template>
  <div class="dashboard-canvas-background" :style="rootStyle">
    <img
      v-if="backgroundImage && !imageFailed"
      class="dashboard-canvas-background__image"
      :src="backgroundImage"
      :style="imageStyle"
      alt=""
      aria-hidden="true"
      @load="handleImageLoad"
      @error="handleImageError"
    />
    <div
      v-if="backgroundOverlay"
      class="dashboard-canvas-background__overlay"
      :style="overlayStyle"
      aria-hidden="true"
    />
    <div
      v-if="imageFailed"
      class="dashboard-canvas-background__failure"
      role="status"
      aria-live="polite"
    >
      背景资源不可用
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';

type BackgroundFit = 'cover' | 'contain' | 'fill';

const props = withDefaults(defineProps<{
  backgroundColor?: string;
  backgroundImage?: string | null;
  backgroundFit?: BackgroundFit;
  backgroundPosition?: string;
  backgroundImageHeight?: number | null;
  backgroundOverlay?: string | null;
}>(), {
  backgroundColor: 'transparent',
  backgroundImage: null,
  backgroundFit: 'cover',
  backgroundPosition: 'center',
  backgroundImageHeight: null,
  backgroundOverlay: null,
});

const imageFailed = ref(false);

const rootStyle = computed(() => ({
  backgroundColor: props.backgroundColor,
}));

const imageStyle = computed(() => ({
  height: props.backgroundImageHeight && props.backgroundImageHeight > 0
    ? `${props.backgroundImageHeight}px`
    : '100%',
  objectFit: props.backgroundFit,
  objectPosition: props.backgroundPosition,
}));

const overlayStyle = computed(() => ({
  backgroundColor: props.backgroundOverlay || 'transparent',
}));

watch(() => props.backgroundImage, () => {
  imageFailed.value = false;
});

function handleImageLoad() {
  imageFailed.value = false;
}

function handleImageError() {
  imageFailed.value = true;
}
</script>

<style scoped>
.dashboard-canvas-background {
  position: absolute;
  inset: 0;
  z-index: 0;
  overflow: hidden;
  pointer-events: none;
}

.dashboard-canvas-background__image {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 0;
  display: block;
  width: 100%;
  pointer-events: none;
}

.dashboard-canvas-background__overlay {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
}

.dashboard-canvas-background__failure {
  position: absolute;
  top: 12px;
  right: 12px;
  z-index: 2;
  padding: 4px 8px;
  border: 1px solid rgba(239, 68, 68, 0.28);
  border-radius: 4px;
  background: rgba(255, 247, 237, 0.92);
  color: #b42318;
  font-size: 12px;
  line-height: 18px;
  pointer-events: none;
}
</style>
