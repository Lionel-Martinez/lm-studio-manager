/**
 * Lectura de planillas (.xlsx o .csv) para la carga masiva. Se lee en el dispositivo y al servidor
 * solo llegan filas con claves fijas; el servidor vuelve a validar todo.
 */
import { readSheet } from 'read-excel-file/universal'

export type ImportType = 'price-items' | 'projects' | 'payments'

export const MAX_FILE_BYTES = 5 * 1024 * 1024
export const MAX_ROWS = 1000

type ColumnSpec = { required: boolean; label: string; example: string; aliases: string[] }

/** Columnas de cada planilla; los alias permiten encabezados parecidos («Importe», «Monto»...). */
export const IMPORT_SPECS: Record<ImportType, { title: string; hint: string; columns: Record<string, ColumnSpec> }> = {
  'price-items': {
    title: 'Lista de precios',
    hint: 'Si el nombre y la categoría ya existen, se actualiza el precio.',
    columns: {
      name: { required: true, label: 'Nombre', example: 'Menú digital básico', aliases: ['nombre', 'item', 'producto', 'servicio'] },
      category: { required: false, label: 'Categoría', example: 'Menú digital', aliases: ['categoria', 'tipo', 'rubro'] },
      price: { required: true, label: 'Precio', example: '85000', aliases: ['precio', 'importe', 'valor', 'monto'] },
      description: { required: false, label: 'Descripción', example: 'Hasta 30 productos', aliases: ['descripcion', 'detalle'] },
      active: { required: false, label: 'Activo', example: 'si', aliases: ['activo', 'activa', 'vigente'] },
    },
  },
  projects: {
    title: 'Proyectos',
    hint: 'El cliente tiene que estar cargado antes. Si el proyecto ya existe, se omite.',
    columns: {
      client: { required: true, label: 'Cliente', example: 'Café Pepe', aliases: ['cliente'] },
      service_type: { required: true, label: 'Servicio', example: 'Aplicación web', aliases: ['servicio', 'tipo de servicio', 'tipo'] },
      name: { required: false, label: 'Proyecto', example: 'Sistema de turnos', aliases: ['proyecto', 'nombre'] },
      status: { required: false, label: 'Estado', example: 'En desarrollo', aliases: ['estado'] },
      entry_date: { required: false, label: 'Ingreso', example: '01/11/2026', aliases: ['ingreso', 'fecha de ingreso', 'entrada', 'fecha de entrada'] },
      due_date: { required: false, label: 'Entrega', example: '15/12/2026', aliases: ['entrega', 'entrega estimada', 'fecha de entrega'] },
      total_price: { required: false, label: 'Precio total', example: '300000', aliases: ['precio total', 'precio', 'total', 'importe'] },
    },
  },
  payments: {
    title: 'Pagos',
    hint: 'El cliente (y el proyecto, si lo ponés) tienen que estar cargados. Si el pago ya existe, se omite.',
    columns: {
      client: { required: true, label: 'Cliente', example: 'Café Pepe', aliases: ['cliente'] },
      project: { required: false, label: 'Proyecto', example: 'Sistema de turnos', aliases: ['proyecto'] },
      concept: { required: true, label: 'Concepto', example: 'Seña', aliases: ['concepto', 'detalle'] },
      amount: { required: true, label: 'Importe', example: '100000', aliases: ['importe', 'importe ars', 'monto', 'precio'] },
      due_date: { required: false, label: 'Vence', example: '05/11/2026', aliases: ['vence', 'vencimiento', 'fecha de vencimiento'] },
      paid_at: { required: false, label: 'Cobrado el', example: '05/11/2026', aliases: ['cobrado el', 'fecha de cobro', 'cobrado', 'pagado el', 'fecha de pago'] },
      method: { required: false, label: 'Medio de pago', example: 'Transferencia', aliases: ['medio de pago', 'medio', 'metodo de pago'] },
      notes: { required: false, label: 'Notas', example: '', aliases: ['notas', 'observaciones'] },
    },
  },
}

export type ImportRow = Record<string, string | number | null>

const norm = (s: unknown) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')

/** CSV simple con comillas; detecta «;», «,» o tabulación. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '')
  const first = src.split(/\r?\n/, 1)[0] ?? ''
  const delimiter = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0]!
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false

  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === delimiter) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

function cellValue(v: unknown): string | number | null {
  if (v === null || v === undefined || v === '') return null
  if (v instanceof Date) {
    const iso = v.toISOString()
    return iso.slice(0, 10)
  }
  if (typeof v === 'number') return v
  return String(v).trim() || null
}

export async function readTable(file: File, type: ImportType): Promise<ImportRow[]> {
  if (file.size > MAX_FILE_BYTES) throw new Error('El archivo es muy grande (máximo 5 MB).')

  const name = file.name.toLowerCase()
  let table: unknown[][]
  if (name.endsWith('.csv')) {
    table = parseCsv(await file.text())
  } else if (name.endsWith('.xlsx')) {
    table = (await readSheet(file)) as unknown[][]
  } else {
    throw new Error('Usá un archivo .xlsx o .csv (si es .xls, guardalo como .xlsx desde Excel).')
  }

  if (table.length < 2) throw new Error('El archivo no tiene filas de datos (la primera fila son los encabezados).')

  const spec = IMPORT_SPECS[type].columns
  // «Importe (ARS)» se lee como «Importe».
  const headers = (table[0] ?? []).map((h) => norm(String(h ?? '').replace(/\(.*?\)/g, '')))
  const index: Record<string, number> = {}
  for (const [key, col] of Object.entries(spec)) {
    const at = headers.findIndex((h) => col.aliases.some((a) => norm(a) === h) || norm(col.label) === h)
    if (at >= 0) index[key] = at
  }

  const missing = Object.entries(spec).filter(([key, col]) => col.required && !(key in index)).map(([, col]) => col.label)
  if (missing.length) throw new Error(`Faltan columnas obligatorias: ${missing.join(', ')}. Bajá la plantilla para ver los encabezados.`)

  const rows: ImportRow[] = []
  for (const raw of table.slice(1)) {
    const row: ImportRow = {}
    for (const [key, at] of Object.entries(index)) row[key] = cellValue(raw[at])
    if (Object.values(row).some((v) => v !== null)) rows.push(row)
  }

  if (rows.length === 0) throw new Error('No se encontraron filas con datos.')
  if (rows.length > MAX_ROWS) throw new Error(`El archivo tiene ${rows.length} filas; el máximo es ${MAX_ROWS} por vez.`)
  return rows
}

/** Descarga una plantilla CSV (con «;» y BOM para que Excel en español la abra bien). */
export function downloadTemplate(type: ImportType) {
  const cols = Object.values(IMPORT_SPECS[type].columns)
  const csv = `﻿${cols.map((c) => c.label).join(';')}\r\n${cols.map((c) => c.example).join(';')}\r\n`
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `plantilla-${type}.csv`
  a.click()
  URL.revokeObjectURL(url)
}
