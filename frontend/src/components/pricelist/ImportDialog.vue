<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'

import { api, getValidationErrors } from '@/lib/api'
import { isMobileApp } from '@/lib/platform'
import { downloadTemplate, IMPORT_SPECS, readTable, type ImportRow, type ImportType } from '@/lib/spreadsheet'
import type { ImportOutcome } from '@/types/pricelist'

const props = defineProps<{ visible: boolean }>()
const emit = defineEmits<{ 'update:visible': [boolean]; done: [] }>()

const type = ref<ImportType>('price-items')
const rows = ref<ImportRow[]>([])
const fileName = ref('')
const preview = ref<ImportOutcome | null>(null)
const result = ref<ImportOutcome | null>(null)
const error = ref('')
const busy = ref(false)

const spec = computed(() => IMPORT_SPECS[type.value])
const validCount = computed(() => (preview.value ? preview.value.summary.created + preview.value.summary.updated : 0))

function reset() {
  rows.value = []
  fileName.value = ''
  preview.value = null
  result.value = null
  error.value = ''
}

watch(() => props.visible, (open) => open && reset())
watch(type, reset)

async function send(dryRun: boolean): Promise<ImportOutcome> {
  try {
    const { data } = await api.post(`/import/${type.value}`, { rows: rows.value, dry_run: dryRun })
    return data.data as ImportOutcome
  } catch (e) {
    const errs = getValidationErrors(e)
    throw new Error(errs ? Object.values(errs).flat()[0] ?? 'El archivo no es válido.' : 'No se pudo conectar con el servidor.')
  }
}

async function onFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  reset()
  busy.value = true
  try {
    rows.value = await readTable(file, type.value)
    fileName.value = file.name
    preview.value = await send(true)
  } catch (e) {
    rows.value = []
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}

async function confirm() {
  busy.value = true
  error.value = ''
  try {
    result.value = await send(false)
    emit('done')
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}

const statusText = { created: 'Nuevo', updated: 'Actualiza', skipped: 'Omitido', error: 'Error' } as const
const shown = computed(() => (result.value ?? preview.value)?.results ?? [])
</script>

<template>
  <Dialog :visible="visible" modal header="Importar desde Excel" :draggable="false" :style="{ width: '44rem', maxWidth: '95vw' }" @update:visible="(v: boolean) => emit('update:visible', v)">
    <div class="space-y-5 text-sm">
      <div class="flex flex-wrap gap-4" role="group" aria-label="Qué querés importar">
        <button
          v-for="(s, key) in IMPORT_SPECS"
          :key="key"
          type="button"
          class="cursor-pointer border-b-2 px-0.5 pb-1"
          :class="type === key ? 'border-app-accent font-semibold' : 'border-transparent text-app-muted hover:text-app-text'"
          :aria-pressed="type === key"
          @click="type = key as ImportType"
        >
          {{ s.title }}
        </button>
      </div>

      <div>
        <p class="text-app-muted">{{ spec.hint }}</p>
        <p class="mt-2 text-xs text-app-muted">
          Columnas (primera fila = encabezados):
          <span v-for="(c, key) in spec.columns" :key="key" class="mr-2 whitespace-nowrap" :class="c.required ? 'font-semibold text-app-text' : ''">{{ c.label }}{{ c.required ? '*' : '' }}</span>
        </p>
        <p class="mt-1 text-xs text-app-muted">Archivos .xlsx o .csv, hasta 1000 filas. Fechas como 31/12/2026 y precios como 1.500,50 o 1500.</p>
      </div>

      <div class="flex flex-wrap items-center gap-3">
        <label class="inline-flex cursor-pointer items-center rounded-md bg-app-accent px-3 py-2 text-sm font-medium text-white hover:opacity-90" :class="busy ? 'pointer-events-none opacity-60' : ''">
          Elegir archivo
          <input type="file" class="sr-only" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" :disabled="busy" @change="onFile" />
        </label>
        <button v-if="!isMobileApp" type="button" class="cursor-pointer text-xs underline underline-offset-4 hover:text-app-accent" @click="downloadTemplate(type)">Bajar plantilla</button>
        <span v-if="fileName" class="text-xs text-app-muted">{{ fileName }} ({{ rows.length }} filas)</span>
        <span v-if="busy" class="text-xs text-app-muted">Procesando…</span>
      </div>

      <p v-if="error" class="border-l-2 border-app-danger bg-app-accent-soft px-3 py-2 text-app-danger" role="alert">{{ error }}</p>

      <template v-if="preview || result">
        <p class="font-semibold">
          {{ result ? 'Importación terminada' : 'Vista previa (todavía no se guardó nada)' }}:
          <span class="font-normal">
            {{ (result ?? preview)!.summary.created }} nuevos · {{ (result ?? preview)!.summary.updated }} actualizados ·
            {{ (result ?? preview)!.summary.skipped }} omitidos · {{ (result ?? preview)!.summary.error }} con error
          </span>
        </p>

        <div class="max-h-72 overflow-auto border border-app-border">
          <table class="w-full border-collapse text-xs">
            <thead class="sticky top-0 bg-app-sunken text-left text-app-muted">
              <tr>
                <th class="px-2 py-1 font-medium">Fila</th>
                <th class="px-2 py-1 font-medium">Detalle</th>
                <th class="px-2 py-1 font-medium">Resultado</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in shown" :key="r.line" class="border-t border-app-border align-top">
                <td class="tabular px-2 py-1">{{ r.line }}</td>
                <td class="px-2 py-1">{{ r.label }}</td>
                <td class="px-2 py-1" :class="r.status === 'error' ? 'text-app-danger' : r.status === 'skipped' ? 'text-app-muted' : ''">
                  <strong>{{ statusText[r.status] }}</strong><span v-if="r.message"> — {{ r.message }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </div>

    <template #footer>
      <Button :label="result ? 'Cerrar' : 'Cancelar'" severity="secondary" text @click="emit('update:visible', false)" />
      <Button v-if="preview && !result" :label="`Importar ${validCount} fila${validCount === 1 ? '' : 's'}`" :disabled="validCount === 0" :loading="busy" @click="confirm" />
    </template>
  </Dialog>
</template>
