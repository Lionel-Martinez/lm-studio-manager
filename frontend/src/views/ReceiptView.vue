<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'

import { api } from '@/lib/api'
import type { Receipt } from '@/types/payment'
import { formatCurrency } from '@/utils/dates'
import { receiptPdf } from '@/lib/pdf'
import { isMobileApp } from '@/lib/platform'
import { sharePdf } from '@/lib/sharePdf'

const route = useRoute()
const router = useRouter()

const receipt = ref<Receipt | null>(null)
const error = ref('')
const voiding = ref(false)
const confirmingVoid = ref(false)

onMounted(async () => {
  try {
    const { data } = await api.get(`/receipts/${route.params.id}`)
    receipt.value = data.data
    document.title = `Comprobante ${data.data.code}`
  } catch {
    error.value = 'No se encontró el comprobante.'
  }
})

const longDate = (iso: string) =>
  new Intl.DateTimeFormat('es-AR', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso))

const issuedOn = computed(() => (receipt.value ? new Intl.DateTimeFormat('es-AR', { dateStyle: 'long' }).format(new Date(receipt.value.issued_at)) : ''))

const isInstallment = computed(() => receipt.value?.kind === 'installment')

const shortDate = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

const print = () => window.print()

const sharing = ref(false)

/** Celular: genera el PDF y abre «Compartir» (WhatsApp, correo, guardar...). */
async function share() {
  if (!receipt.value) return
  sharing.value = true
  error.value = ''
  try {
    const { filename, bytes } = receiptPdf(receipt.value)
    await sharePdf(filename, bytes, `Comprobante ${receipt.value.code}`)
  } catch (e) {
    // Cerrar el menú de compartir sin elegir nada no es un error.
    if (!/cancel/i.test(String((e as Error)?.message))) error.value = 'No se pudo preparar el PDF para compartir.'
  } finally {
    sharing.value = false
  }
}

async function voidReceipt() {
  if (!receipt.value) return
  voiding.value = true
  try {
    const { data } = await api.post(`/receipts/${receipt.value.id}/void`)
    receipt.value = data.data
    confirmingVoid.value = false
  } catch {
    error.value = 'No se pudo anular el comprobante.'
  } finally {
    voiding.value = false
  }
}
</script>

<template>
  <main class="min-h-screen bg-app-bg px-5 py-8 text-app-text print:bg-white print:p-0">
    <div class="mx-auto mb-6 flex max-w-2xl flex-wrap items-center justify-between gap-3 print:hidden">
      <button type="button" class="cursor-pointer text-sm underline underline-offset-4 hover:text-app-accent" @click="router.back()">← Volver</button>

      <div v-if="receipt" class="flex items-center gap-2">
        <template v-if="!receipt.voided_at">
          <Button v-if="!confirmingVoid" label="Anular" severity="secondary" text size="small" @click="confirmingVoid = true" />
          <template v-else>
            <span class="text-xs text-app-muted">¿Anular este comprobante?</span>
            <Button label="Sí, anular" severity="danger" size="small" :loading="voiding" @click="voidReceipt" />
            <Button label="No" severity="secondary" text size="small" :disabled="voiding" @click="confirmingVoid = false" />
          </template>
        </template>
        <Button v-if="!isMobileApp" label="Imprimir o guardar PDF" size="small" @click="print" />
        <Button v-else label="Compartir PDF" size="small" :loading="sharing" @click="share" />
      </div>
    </div>

    <p v-if="error" class="mx-auto max-w-2xl border-l-2 border-app-danger bg-app-accent-soft px-3 py-2 text-sm text-app-danger" role="alert">{{ error }}</p>

    <div v-if="receipt" class="ticket-wrap relative mx-auto max-w-md print:max-w-none">
      <p
        v-if="receipt.voided_at"
        class="pointer-events-none absolute inset-0 z-10 flex items-center justify-center font-display text-7xl font-semibold uppercase tracking-widest text-app-danger/25 [transform:rotate(-20deg)]"
        aria-hidden="true"
      >
        Anulado
      </p>

      <section class="ticket-top bg-app-surface px-7 pb-6 pt-7 print:bg-white">
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="font-display text-xl font-semibold leading-tight">{{ receipt.business.name }}</p>
            <p v-if="receipt.business.tax_id" class="text-[11px] text-app-muted">CUIT {{ receipt.business.tax_id }}</p>
            <p v-if="receipt.business.address" class="text-[11px] text-app-muted">{{ receipt.business.address }}</p>
            <p v-if="receipt.business.contact" class="text-[11px] text-app-muted">{{ receipt.business.contact }}</p>
          </div>
          <p class="shrink-0 border border-app-rule px-2 py-1 text-[10px] font-semibold uppercase tracking-widest">
            {{ isInstallment ? 'Cuota' : 'Producción' }}
          </p>
        </div>

        <p class="mt-6 text-[11px] uppercase tracking-widest text-app-muted">{{ isInstallment ? 'Comprobante de cuota' : 'Comprobante de pago · puesta en producción' }}</p>

        <p v-if="isInstallment" class="tabular mt-1 font-display text-3xl font-medium">
          Cuota {{ receipt.installment_number }}<span v-if="receipt.installment_total" class="text-app-muted"> de {{ receipt.installment_total }}</span>
        </p>
        <p v-else class="mt-1 font-display text-2xl font-medium leading-snug">{{ receipt.project_name ?? receipt.concept }}</p>

        <dl class="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
          <div class="col-span-2">
            <dt class="text-[11px] text-app-muted">Cliente</dt>
            <dd class="font-semibold">{{ receipt.client_name }}</dd>
            <dd v-if="receipt.client_tax_id" class="text-[11px] text-app-muted">CUIT/DNI {{ receipt.client_tax_id }}</dd>
          </div>
          <div v-if="receipt.project_name && isInstallment" class="col-span-2">
            <dt class="text-[11px] text-app-muted">Proyecto</dt>
            <dd>{{ receipt.project_name }}</dd>
          </div>
          <div v-if="!isInstallment" class="col-span-2">
            <dt class="text-[11px] text-app-muted">Concepto</dt>
            <dd>{{ receipt.concept }}</dd>
          </div>
          <div>
            <dt class="text-[11px] text-app-muted">Fecha de pago</dt>
            <dd class="tabular">{{ shortDate(receipt.paid_at) }}</dd>
          </div>
          <div v-if="isInstallment && receipt.due_date">
            <dt class="text-[11px] text-app-muted">Vencimiento</dt>
            <dd class="tabular">{{ shortDate(receipt.due_date) }}</dd>
          </div>
          <div v-if="receipt.method">
            <dt class="text-[11px] text-app-muted">Medio</dt>
            <dd>{{ receipt.method }}</dd>
          </div>
        </dl>
      </section>

      <div class="ticket-cut" aria-hidden="true" />

      <section class="ticket-bottom bg-app-surface px-7 pb-7 pt-6 print:bg-white">
        <div class="flex items-baseline justify-between">
          <span class="text-[11px] uppercase tracking-widest text-app-muted">Importe recibido</span>
          <span class="tabular font-display text-3xl font-medium">{{ formatCurrency(receipt.amount) }}</span>
        </div>
        <p v-if="receipt.project_total" class="mt-1 text-right text-[11px] text-app-muted">Precio del proyecto: {{ formatCurrency(receipt.project_total) }}</p>

        <div class="mt-5 flex items-end justify-between gap-3 text-[11px] text-app-muted">
          <div>
            <p class="tabular font-display text-base font-medium text-app-text">{{ receipt.code }}</p>
            <p>Emitido el {{ issuedOn }}</p>
          </div>
          <p class="max-w-[11rem] text-right">Comprobante interno. No es factura ni tiene validez fiscal.</p>
        </div>
        <p v-if="receipt.voided_at" class="mt-3 text-xs font-semibold text-app-danger">Comprobante anulado el {{ longDate(receipt.voided_at) }}.</p>
      </section>
    </div>
  </main>
</template>

<style scoped>
/* Ticket con "ranuras": dos mitades con muescas semicirculares en el corte, unidas por una línea de puntos. */
.ticket-wrap {
  filter: drop-shadow(0 1px 2px rgb(0 0 0 / 0.18));
}
.ticket-top {
  --r: 11px;
  border-radius: 6px 6px 0 0;
  -webkit-mask:
    radial-gradient(var(--r) at 0 100%, #0000 98%, #000) left / 51% 100% no-repeat,
    radial-gradient(var(--r) at 100% 100%, #0000 98%, #000) right / 51% 100% no-repeat;
  mask:
    radial-gradient(var(--r) at 0 100%, #0000 98%, #000) left / 51% 100% no-repeat,
    radial-gradient(var(--r) at 100% 100%, #0000 98%, #000) right / 51% 100% no-repeat;
}
.ticket-bottom {
  --r: 11px;
  border-radius: 0 0 6px 6px;
  -webkit-mask:
    radial-gradient(var(--r) at 0 0, #0000 98%, #000) left / 51% 100% no-repeat,
    radial-gradient(var(--r) at 100% 0, #0000 98%, #000) right / 51% 100% no-repeat;
  mask:
    radial-gradient(var(--r) at 0 0, #0000 98%, #000) left / 51% 100% no-repeat,
    radial-gradient(var(--r) at 100% 0, #0000 98%, #000) right / 51% 100% no-repeat;
}
/* Línea de puntos entre las dos muescas. */
.ticket-cut {
  height: 0;
  position: relative;
  z-index: 1;
}
.ticket-cut::before {
  content: '';
  position: absolute;
  left: 18px;
  right: 18px;
  top: -1px;
  border-top: 2px dashed var(--color-app-border, #cfc8bd);
}
@media print {
  .ticket-wrap {
    filter: none;
  }
}
</style>
