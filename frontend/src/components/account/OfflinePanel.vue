<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import Button from 'primevue/button'

import SectionBlock from '@/components/ui/SectionBlock.vue'
import { cachedCount, clearOfflineCache, lastSync } from '@/lib/offlineCache'
import { downloadForOffline } from '@/lib/offlineSync'

const count = ref(0)
const running = ref(false)
const progress = ref({ done: 0, total: 0 })
const message = ref('')
const error = ref(false)

const syncedOn = computed(() =>
  lastSync.value ? new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(lastSync.value)) : 'nunca',
)

onMounted(async () => (count.value = await cachedCount()))

async function download() {
  running.value = true
  message.value = ''
  error.value = false
  try {
    const { failed } = await downloadForOffline((p) => (progress.value = p))
    error.value = failed > 0
    message.value = failed > 0 ? `Terminó, pero ${failed} datos no se pudieron descargar. Revisá la conexión e intentá de nuevo.` : 'Datos descargados.'
  } finally {
    running.value = false
    count.value = await cachedCount()
  }
}

async function clear() {
  if (!window.confirm('¿Borrar los datos guardados en este dispositivo? Vas a poder volver a descargarlos con conexión.')) return
  await clearOfflineCache()
  count.value = 0
  message.value = 'Datos guardados borrados.'
  error.value = false
}
</script>

<template>
  <SectionBlock title="Datos sin conexión" description="Copia de lo que consultaste, para verlo sin internet. Solo lectura.">
    <p class="text-sm text-app-muted">
      Última descarga completa: {{ syncedOn }}. Además se guarda solo lo que vas mirando.
      Descargar usa datos móviles: conviene hacerlo con Wi‑Fi.
    </p>
    <p v-if="message" class="mt-2 text-sm" :class="error ? 'text-app-danger' : ''" role="status">{{ message }}</p>
    <p v-if="running" class="mt-2 text-xs text-app-muted">Descargando {{ progress.done }} de {{ progress.total }}…</p>

    <div class="mt-3 flex flex-wrap items-center gap-3">
      <Button label="Descargar ahora" size="small" :loading="running" @click="download" />
      <Button label="Borrar datos guardados" size="small" severity="secondary" text :disabled="running || count === 0" @click="clear" />
      <span class="text-xs text-app-muted">{{ count }} pantallas guardadas</span>
    </div>
  </SectionBlock>
</template>
