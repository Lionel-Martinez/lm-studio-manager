export interface PriceItem {
  id: number
  name: string
  category: string
  category_label: string
  price: number
  description: string | null
  is_active: boolean
}

export const priceCategories: { value: string; label: string }[] = [
  { value: 'mobile_app', label: 'Aplicación móvil' },
  { value: 'web_app', label: 'Aplicación web' },
  { value: 'digital_menu', label: 'Menú digital' },
  { value: 'static_site', label: 'Página web estática' },
  { value: 'composition', label: 'Composición' },
  { value: 'other', label: 'Otro' },
]

export interface ImportResultRow {
  line: number
  status: 'created' | 'updated' | 'skipped' | 'error'
  message: string | null
  label: string
}

export interface ImportOutcome {
  results: ImportResultRow[]
  summary: Record<'created' | 'updated' | 'skipped' | 'error', number>
  dry_run: boolean
}
