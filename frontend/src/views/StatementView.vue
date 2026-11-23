<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'

import { api } from '@/lib/api'
import { statementPdf } from '@/lib/pdf'
import { isMobileApp } from '@/lib/platform'
import { sharePdf } from '@/lib/sharePdf'
import { paymentStatusLabels, type Statement } from '@/types/payment'
import { formatCurrency, formatShortDate } from '@/utils/dates'

const route = useRoute()
const router = useRouter()

const statement = ref<Statement | null>(null)
const error = ref('')

onMounted(async () => {
  try {
    const { data } = await api.get(`/clients/${route.params.id}/statement`)
    statement.value = data.data
    document.title = `Estado de cuenta - ${data.data.client.name}`
  } catch {
    error.value = 'No se pudo cargar el estado de cuenta.'
  }
})

const generatedOn = computed(() =>
  statement.value ? new Intl.DateTimeFormat('es-AR', { dateStyle: 'long' }).format(new Date(statement.value.generated_at)) : '',
)

const print = () => window.print()

const sharing = ref(false)

async function share() {
  if (!statement.value) return
  sharing.value = true
  error.value = ''
  try {
    const { filename, bytes } = statementPdf(statement.value)
    await sharePdf(filename, bytes, `Estado de cuenta - ${statement.value.client.name}`)
  } catch (e) {
    if (!/cancel/i.test(String((e as Error)?.message))) error.value = 'No se pudo preparar el PDF para compartir.'
  } finally {
    sharing.value = false
  }
}
</script>

<template>
  <main class="min-h-screen bg-app-bg px-5 py-8 text-app-text print:bg-white print:p-0">
    <div class="mx-auto mb-6 flex max-w-3xl flex-wrap items-center justify-between gap-3 print:hidden">
      <button type="button" class="cursor-pointer text-sm underline underline-offset-4 hover:text-app-accent" @click="router.back()">← Volver</button>
      <div v-if="statement" class="flex items-center gap-2">
        <Button v-if="!isMobileApp" label="Imprimir o guardar PDF" size="small" @click="print" />
        <Button v-else label="Compartir PDF" size="small" :loading="sharing" @click="share" />
      </div>
    </div>

    <p v-if="error" class="mx-auto max-w-3xl border-l-2 border-app-danger bg-app-accent-soft px-3 py-2 text-sm text-app-danger" role="alert">{{ error }}</p>

    <article v-if="statement" class="mx-auto max-w-3xl border border-app-border bg-app-surface p-8 sm:p-12 print:max-w-none print:border-0 print:bg-white print:p-0">
      <header class="flex flex-wrap items-start justify-between gap-4 border-b-2 border-app-rule pb-5">
        <div>
          <p class="font-display text-2xl font-semibold">{{ statement.business.name }}</p>
          <p v-if="statement.business.tax_id" class="text-xs text-app-muted">CUIT {{ statement.business.tax_id }}</p>
          <p v-if="statement.business.address" class="text-xs text-app-muted">{{ statement.business.address }}</p>
          <p v-if="statement.business.contact" class="text-xs text-app-muted">{{ statement.business.contact }}</p>
        </div>
        <div class="text-right">
          <p class="text-xs uppercase tracking-wide text-app-muted">Estado de cuenta</p>
          <p class="font-display text-xl font-medium">{{ statement.client.name }}</p>
          <p v-if="statement.client.tax_id" class="text-xs text-app-muted">CUIT/DNI {{ statement.client.tax_id }}</p>
          <p class="text-xs text-app-muted">Al {{ generatedOn }}</p>
        </div>
      </header>

      <p v-if="statement.projects.length === 0" class="mt-8 text-sm text-app-muted">Este cliente todavía no tiene pagos registrados.</p>

      <section v-for="project in statement.projects" :key="project.project_id ?? 'none'" class="mt-8 break-inside-avoid">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h2 class="font-display text-lg font-medium">{{ project.project_name }}</h2>
          <p v-if="project.total_price" class="text-xs text-app-muted">Precio del proyecto: {{ formatCurrency(project.total_price) }}</p>
        </div>

        <table class="mt-2 w-full border-collapse text-sm">
          <thead>
            <tr class="border-b-2 border-app-rule text-left text-xs text-app-muted">
              <th scope="col" class="py-1.5 pr-3 font-medium">Concepto</th>
              <th scope="col" class="py-1.5 pr-3 font-medium">Vence</th>
              <th scope="col" class="py-1.5 pr-3 font-medium">Estado</th>
              <th scope="col" class="py-1.5 text-right font-medium">Importe</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in project.payments" :key="p.id" class="border-b border-app-border align-top">
              <td class="py-2 pr-3">
                {{ p.concept }}
                <p v-if="p.receipt_code" class="text-xs text-app-muted">Comprobante {{ p.receipt_code }}</p>
              </td>
              <td class="tabular py-2 pr-3">{{ formatShortDate(p.due_date) }}</td>
              <td class="py-2 pr-3" :class="p.status === 'overdue' ? 'font-semibold text-app-danger' : p.status === 'paid' ? 'text-app-muted' : ''">
                {{ paymentStatusLabels[p.status] }}
                <p v-if="p.paid_at" class="text-xs font-normal text-app-muted">{{ formatShortDate(p.paid_at) }}</p>
              </td>
              <td class="tabular py-2 text-right">{{ formatCurrency(p.amount) }}</td>
            </tr>
          </tbody>
        </table>

        <p class="tabular mt-2 text-right text-xs text-app-muted">
          Cobrado {{ formatCurrency(project.totals.paid) }} · Pendiente {{ formatCurrency(project.totals.pending) }}
          <template v-if="project.totals.overdue > 0"> · <span class="font-semibold text-app-danger">Vencido {{ formatCurrency(project.totals.overdue) }}</span></template>
        </p>
      </section>

      <div v-if="statement.projects.length" class="mt-8 grid gap-4 border-y-2 border-app-rule py-4 text-sm sm:grid-cols-3">
        <div>
          <p class="text-xs text-app-muted">Total cobrado</p>
          <p class="tabular font-display text-2xl font-medium">{{ formatCurrency(statement.totals.paid) }}</p>
        </div>
        <div>
          <p class="text-xs text-app-muted">Pendiente</p>
          <p class="tabular font-display text-2xl font-medium">{{ formatCurrency(statement.totals.pending) }}</p>
        </div>
        <div>
          <p class="text-xs text-app-muted">Vencido</p>
          <p class="tabular font-display text-2xl font-medium" :class="statement.totals.overdue > 0 ? 'text-app-danger' : ''">{{ formatCurrency(statement.totals.overdue) }}</p>
        </div>
      </div>

      <p class="mt-8 text-xs text-app-muted">Documento informativo del estado de los pagos. No es una factura ni tiene validez fiscal.</p>
    </article>
  </main>
</template>
