<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'

import ImportDialog from '@/components/pricelist/ImportDialog.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import { api, getValidationErrors } from '@/lib/api'
import { priceCategories, type PriceItem } from '@/types/pricelist'
import { formatCurrency } from '@/utils/dates'

const items = ref<PriceItem[]>([])
const loading = ref(true)
const loadError = ref('')
const q = ref('')
const category = ref('')

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    const { data } = await api.get('/price-items')
    items.value = data.data
  } catch {
    loadError.value = 'No se pudo cargar la lista de precios.'
  } finally {
    loading.value = false
  }
}
onMounted(load)

const filtered = computed(() => {
  const term = q.value.trim().toLowerCase()
  return items.value.filter((i) => (!category.value || i.category === category.value) && (!term || i.name.toLowerCase().includes(term)))
})

// --- Alta y edición ---
const dialog = ref(false)
const editing = ref<PriceItem | null>(null)
const form = reactive({ name: '', category: 'other', price: '' as string, description: '', is_active: true })
const errors = ref<Record<string, string[]>>({})
const saving = ref(false)
const formError = ref('')

function openForm(item?: PriceItem) {
  editing.value = item ?? null
  Object.assign(form, item
    ? { name: item.name, category: item.category, price: String(item.price), description: item.description ?? '', is_active: item.is_active }
    : { name: '', category: category.value || 'other', price: '', description: '', is_active: true })
  errors.value = {}
  formError.value = ''
  dialog.value = true
}

async function save() {
  saving.value = true
  errors.value = {}
  formError.value = ''
  const payload = { ...form, price: form.price.replace(',', '.'), description: form.description || null }
  try {
    if (editing.value) await api.put(`/price-items/${editing.value.id}`, payload)
    else await api.post('/price-items', payload)
    dialog.value = false
    await load()
  } catch (e) {
    const errs = getValidationErrors(e)
    if (errs) errors.value = errs
    else formError.value = 'No se pudo guardar.'
  } finally {
    saving.value = false
  }
}

// --- Baja ---
const toDelete = ref<PriceItem | null>(null)
const actionError = ref('')

async function confirmDelete() {
  if (!toDelete.value) return
  try {
    await api.delete(`/price-items/${toDelete.value.id}`)
    toDelete.value = null
    await load()
  } catch {
    actionError.value = 'No se pudo eliminar el ítem.'
    toDelete.value = null
  }
}

const importing = ref(false)
const field = 'w-full border border-app-border bg-app-surface px-2 py-1.5 text-sm'
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-wrap items-center gap-3">
        <input v-model="q" type="search" placeholder="Buscar por nombre" aria-label="Buscar por nombre" :class="field" class="!w-56" />
        <select v-model="category" aria-label="Filtrar por categoría" :class="field" class="!w-48">
          <option value="">Todas las categorías</option>
          <option v-for="c in priceCategories" :key="c.value" :value="c.value">{{ c.label }}</option>
        </select>
      </div>
      <div class="flex items-center gap-3">
        <Button label="Importar desde Excel" severity="secondary" @click="importing = true" />
        <Button label="Nuevo ítem" @click="openForm()" />
      </div>
    </div>

    <p v-if="loadError || actionError" class="border-l-2 border-app-danger bg-app-accent-soft px-3 py-2 text-sm text-app-danger" role="alert">{{ loadError || actionError }}</p>

    <EmptyState
      v-else-if="!loading && items.length === 0"
      title="Todavía no cargaste precios"
      description="Armá tu lista de precios a mano o importala de golpe desde un Excel. También podés importar proyectos y pagos."
    />

    <div v-else class="overflow-x-auto">
      <table class="w-full min-w-[640px] border-collapse text-sm">
        <thead>
          <tr class="border-b-2 border-app-rule text-left text-xs text-app-muted">
            <th scope="col" class="py-2 pr-4 font-medium">Ítem</th>
            <th scope="col" class="py-2 pr-4 font-medium">Categoría</th>
            <th scope="col" class="py-2 pr-4 text-right font-medium">Precio</th>
            <th scope="col" class="py-2 font-medium"><span class="sr-only">Acciones</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="i in filtered" :key="i.id" class="border-b border-app-border align-top" :class="i.is_active ? '' : 'text-app-muted'">
            <td class="py-3 pr-4">
              <span class="font-semibold">{{ i.name }}</span>
              <span v-if="!i.is_active" class="ml-2 text-xs">(inactivo)</span>
              <p v-if="i.description" class="text-xs text-app-muted">{{ i.description }}</p>
            </td>
            <td class="py-3 pr-4">{{ i.category_label }}</td>
            <td class="tabular py-3 pr-4 text-right">{{ formatCurrency(i.price) }}</td>
            <td class="whitespace-nowrap py-3 text-right text-xs">
              <button type="button" class="cursor-pointer underline underline-offset-4 hover:text-app-accent" @click="openForm(i)">Editar</button>
              <button type="button" class="ml-3 cursor-pointer underline underline-offset-4 hover:text-app-danger" @click="toDelete = i">Eliminar</button>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="filtered.length === 0" class="py-6 text-sm text-app-muted">Ningún ítem coincide con el filtro.</p>
    </div>

    <ImportDialog v-model:visible="importing" @done="load" />

    <Dialog v-model:visible="dialog" modal :header="editing ? 'Editar ítem' : 'Nuevo ítem'" :draggable="false" :style="{ width: '30rem', maxWidth: '95vw' }">
      <form class="space-y-4 text-sm" @submit.prevent="save">
        <label class="block">
          <span class="text-xs text-app-muted">Nombre</span>
          <input v-model="form.name" required maxlength="150" :class="field" />
          <span v-if="errors.name" class="text-xs text-app-danger">{{ errors.name[0] }}</span>
        </label>
        <div class="grid grid-cols-2 gap-4">
          <label class="block">
            <span class="text-xs text-app-muted">Categoría</span>
            <select v-model="form.category" :class="field">
              <option v-for="c in priceCategories" :key="c.value" :value="c.value">{{ c.label }}</option>
            </select>
            <span v-if="errors.category" class="text-xs text-app-danger">{{ errors.category[0] }}</span>
          </label>
          <label class="block">
            <span class="text-xs text-app-muted">Precio (ARS)</span>
            <input v-model="form.price" required inputmode="decimal" :class="field" />
            <span v-if="errors.price" class="text-xs text-app-danger">{{ errors.price[0] }}</span>
          </label>
        </div>
        <label class="block">
          <span class="text-xs text-app-muted">Descripción (opcional)</span>
          <input v-model="form.description" maxlength="255" :class="field" />
        </label>
        <label class="flex items-center gap-2"><input v-model="form.is_active" type="checkbox" /> Activo</label>
        <p v-if="formError" class="text-app-danger" role="alert">{{ formError }}</p>
        <div class="flex justify-end gap-2">
          <Button label="Cancelar" severity="secondary" text type="button" @click="dialog = false" />
          <Button label="Guardar" type="submit" :loading="saving" />
        </div>
      </form>
    </Dialog>

    <Dialog :visible="toDelete !== null" modal header="Eliminar ítem" :draggable="false" :style="{ width: '28rem', maxWidth: '95vw' }" @update:visible="(v: boolean) => { if (!v) toDelete = null }">
      <p class="text-sm">¿Eliminar «{{ toDelete?.name }}» de la lista de precios? Los proyectos y pagos ya cargados no se modifican.</p>
      <template #footer>
        <Button label="Cancelar" severity="secondary" text @click="toDelete = null" />
        <Button label="Eliminar" severity="danger" @click="confirmDelete" />
      </template>
    </Dialog>
  </div>
</template>
