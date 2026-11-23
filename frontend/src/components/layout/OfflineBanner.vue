<script setup lang="ts">
import { computed } from 'vue'

import { offlineSince } from '@/lib/offlineCache'

const reload = () => window.location.reload()

const since = computed(() =>
  offlineSince.value
    ? new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(offlineSince.value))
    : '',
)
</script>

<template>
  <div
    v-if="offlineSince"
    class="fixed inset-x-0 top-0 z-50 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-app-text px-4 py-1.5 text-center text-xs text-app-bg print:hidden"
    role="status"
  >
    <span>Sin conexión: se muestran los datos guardados el {{ since }}. No se puede crear ni editar hasta reconectar.</span>
    <button type="button" class="cursor-pointer font-semibold underline underline-offset-2" @click="reload">Reintentar</button>
  </div>
</template>
