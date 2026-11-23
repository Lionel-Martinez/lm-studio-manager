<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'

import EmptyState from '@/components/ui/EmptyState.vue'
import { api } from '@/lib/api'
import type { ReceiptListItem } from '@/types/payment'
import { formatCurrency, formatShortDate } from '@/utils/dates'

const router = useRouter()

const items = ref<ReceiptListItem[]>([])
const page = ref(1)
const lastPage = ref(1)
const total = ref(0)
const loading = ref(false)
const error = ref('')

const search = ref('')
const status = ref<'all' | 'active' | 'voided'>('all')
const from = ref('')
const to = ref('')

const statuses = [
  { value: 'all', label: 'Todos' },
  { value: 'active', label: 'Vigentes' },
  { value: 'voided', label: 'Anulados' },
] as const

let request = 0

async function load(nextPage = 1) {
  const mine = ++request
  loading.value = true
  error.value = ''

  try {
    const { data } = await api.get('/receipts', {
      params: {
        page: nextPage,
        q: search.value.trim() || undefined,
        status: status.value === 'all' ? undefined : status.value,
        from: from.value || undefined,
        to: to.value || undefined,
      },
    })
    if (mine !== request) return // llegó una respuesta más nueva
    items.value = nextPage === 1 ? data.data : [...items.value, ...data.data]
    page.value = data.meta.current_page
    lastPage.value = data.meta.last_page
    total.value = data.meta.total
  } catch {
    if (mine === request) error.value = 'No se pudieron cargar los comprobantes.'
  } finally {
    if (mine === request) loading.value = false
  }
}

let timer: ReturnType<typeof setTimeout> | undefined
watch(search, () => {
  clearTimeout(timer)
  timer = setTimeout(() => load(1), 350)
})
watch([status, from, to], () => load(1))
onMounted(() => load(1))
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-end gap-x-6 gap-y-3">
      <div class="w-full sm:w-72">
        <label for="rc-search" class="text-xs text-app-muted">Buscar</label>
        <InputText id="rc-search" v-model="search" placeholder="Cliente, concepto o C-000123" fluid />
      </div>
      <div>
        <label for="rc-from" class="text-xs text-app-muted">Cobrado desde</label>
        <input id="rc-from" v-model="from" type="date" class="block rounded border border-app-border bg-app-surface px-2 py-1.5 text-sm" />
      </div>
      <div>
        <label for="rc-to" class="text-xs text-app-muted">hasta</label>
        <input id="rc-to" v-model="to" type="date" :min="from || undefined" class="block rounded border border-app-border bg-app-surface px-2 py-1.5 text-sm" />
      </div>
    </div>

    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex gap-4 text-sm" role="group" aria-label="Filtrar comprobantes">
        <button
          v-for="f in statuses"
          :key="f.value"
          type="button"
          class="cursor-pointer border-b-2 px-0.5 pb-1 transition-colors"
          :class="status === f.value ? 'border-app-accent font-semibold' : 'border-transparent text-app-muted hover:text-app-text'"
          :aria-pressed="status === f.value"
          @click="status = f.value"
        >
          {{ f.label }}
        </button>
      </div>
      <p class="text-xs text-app-muted">{{ total }} {{ total === 1 ? 'comprobante' : 'comprobantes' }}</p>
    </div>

    <p v-if="error" class="border-l-2 border-app-danger bg-app-accent-soft px-3 py-2 text-sm text-app-danger" role="alert">{{ error }}</p>

    <EmptyState
      v-else-if="!loading && items.length === 0"
      title="No hay comprobantes para mostrar"
      description="Los comprobantes se emiten desde Pagos, en un pago ya cobrado (señas, cuotas o abonos)."
    />

    <div v-else class="overflow-x-auto">
      <table class="w-full min-w-[760px] border-collapse text-sm">
        <thead>
          <tr class="border-b-2 border-app-rule text-left text-xs text-app-muted">
            <th scope="col" class="py-2 pr-4 font-medium">Número</th>
            <th scope="col" class="py-2 pr-4 font-medium">Cliente</th>
            <th scope="col" class="py-2 pr-4 font-medium">Concepto</th>
            <th scope="col" class="py-2 pr-4 font-medium">Cobrado</th>
            <th scope="col" class="py-2 pr-4 text-right font-medium">Importe</th>
            <th scope="col" class="py-2 font-medium"><span class="sr-only">Acciones</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in items" :key="r.id" class="border-b border-app-border align-top" :class="r.voided_at ? 'text-app-muted' : ''">
            <td class="tabular py-3 pr-4 font-semibold" :class="r.voided_at ? 'line-through' : ''">
              {{ r.code }}
              <p v-if="r.voided_at" class="text-xs font-normal text-app-danger no-underline">Anulado</p>
            </td>
            <td class="py-3 pr-4">{{ r.client_name }}</td>
            <td class="py-3 pr-4">
              {{ r.concept }}
              <p v-if="r.project_name" class="text-xs text-app-muted">{{ r.project_name }}</p>
            </td>
            <td class="tabular py-3 pr-4">
              {{ formatShortDate(r.paid_at) }}
              <p v-if="r.method" class="text-xs text-app-muted">{{ r.method }}</p>
            </td>
            <td class="tabular py-3 pr-4 text-right">{{ formatCurrency(r.amount) }}</td>
            <td class="whitespace-nowrap py-3 text-right text-xs">
              <button type="button" class="mr-3 cursor-pointer underline underline-offset-4 hover:text-app-accent" @click="router.push({ name: 'comprobante', params: { id: r.id } })">Ver</button>
              <button
                v-if="r.client_id"
                type="button"
                class="cursor-pointer underline underline-offset-4 hover:text-app-accent"
                @click="router.push({ name: 'estado-de-cuenta', params: { id: r.client_id } })"
              >
                Estado de cuenta
              </button>
            </td>
          </tr>
        </tbody>
      </table>

      <div v-if="page < lastPage" class="pt-4 text-center">
        <Button label="Cargar más" severity="secondary" text :loading="loading" @click="load(page + 1)" />
      </div>
    </div>
  </div>
</template>
