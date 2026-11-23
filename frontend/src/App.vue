<script setup lang="ts">
import OfflineBanner from '@/components/layout/OfflineBanner.vue'
import { isNative } from '@/lib/platform'
</script>

<template>
  <OfflineBanner v-if="isNative" />
  <RouterView />
</template>
