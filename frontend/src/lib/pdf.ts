/**
 * PDF de comprobantes y estados de cuenta, generados en el dispositivo (sin servidor ni impresora).
 * Se usa en el celular, donde no se puede imprimir. Solo usa la tipografía estándar del PDF
 * (letras con tilde y ñ incluidas); por eso se evitan símbolos como «·» o «→».
 */
import { jsPDF } from 'jspdf'

import { paymentStatusLabels, type Receipt, type Statement } from '@/types/payment'
import { formatCurrency } from '@/utils/dates'

const INK: [number, number, number] = [32, 30, 28]
const MUTED: [number, number, number] = [110, 104, 98]
const RULE: [number, number, number] = [60, 56, 52]
const DANGER: [number, number, number] = [170, 40, 40]

const PAGE_W = 210
const MARGIN = 18
const RIGHT = PAGE_W - MARGIN
const BOTTOM = 280

const money = (n: number) => formatCurrency(n).replace(/[  ]/g, ' ')

const dateLong = (iso: string) =>
  new Intl.DateTimeFormat('es-AR', { dateStyle: 'long', timeZone: iso.length === 10 ? 'UTC' : undefined }).format(
    new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso),
  )

const dateShort = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

type Business = { name: string; tax_id: string | null; address: string | null; contact: string | null }

function businessHeader(doc: jsPDF, business: Business, y: number): number {
  doc.setTextColor(...INK).setFont('helvetica', 'bold').setFontSize(18)
  doc.text(business.name, MARGIN, y)
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...MUTED)
  for (const line of [business.tax_id ? `CUIT ${business.tax_id}` : '', business.address ?? '', business.contact ?? ''].filter(Boolean)) {
    y += 5
    doc.text(line, MARGIN, y)
  }
  return y
}

function rule(doc: jsPDF, y: number, width = 0.6) {
  doc.setDrawColor(...RULE).setLineWidth(width).line(MARGIN, y, RIGHT, y)
}

function wrap(doc: jsPDF, text: string, width: number): string[] {
  return doc.splitTextToSize(text, width) as string[]
}

export function receiptPdf(receipt: Receipt): { filename: string; bytes: ArrayBuffer } {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const headEnd = businessHeader(doc, receipt.business, 24)

  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...MUTED)
  doc.text('COMPROBANTE DE PAGO', RIGHT, 22, { align: 'right' })
  doc.setFont('helvetica', 'bold').setFontSize(18).setTextColor(...INK)
  doc.text(receipt.code, RIGHT, 30, { align: 'right' })
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...MUTED)
  doc.text(`Emitido el ${dateLong(receipt.issued_at)}`, RIGHT, 35, { align: 'right' })

  const top = Math.max(headEnd, 35) + 6
  rule(doc, top, 0.8)

  let y = top + 12
  const label = (text: string, x: number, yy: number) => doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...MUTED).text(text, x, yy)
  const value = (text: string, x: number, yy: number, bold = false) =>
    doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(11).setTextColor(...INK).text(text, x, yy)

  label('Recibimos de', MARGIN, y)
  value(receipt.client_name, MARGIN, y + 6, true)
  if (receipt.client_tax_id) label(`CUIT/DNI ${receipt.client_tax_id}`, MARGIN, y + 11)

  label('Fecha de pago', 115, y)
  value(dateLong(receipt.paid_at), 115, y + 6)
  if (receipt.method) label(`Medio: ${receipt.method}`, 115, y + 11)

  y += 24
  label('Concepto', MARGIN, y)
  const concept = wrap(doc, receipt.concept, RIGHT - MARGIN)
  doc.setFont('helvetica', 'normal').setFontSize(11).setTextColor(...INK).text(concept, MARGIN, y + 6)
  y += 6 + concept.length * 5
  if (receipt.project_name) {
    label(`Proyecto: ${receipt.project_name}`, MARGIN, y + 1)
    y += 6
  }

  y += 8
  rule(doc, y, 0.8)
  doc.setFont('helvetica', 'normal').setFontSize(11).setTextColor(...INK).text('Importe recibido', MARGIN, y + 11)
  doc.setFont('helvetica', 'bold').setFontSize(22).text(money(receipt.amount), RIGHT, y + 12, { align: 'right' })
  rule(doc, y + 18, 0.8)

  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...MUTED)
  doc.text('Comprobante interno de pago. No es una factura ni tiene validez fiscal.', MARGIN, y + 28)

  if (receipt.voided_at) {
    doc.setTextColor(...DANGER).setFont('helvetica', 'bold').setFontSize(9)
    doc.text(`Comprobante anulado el ${dateLong(receipt.voided_at)}.`, MARGIN, y + 34)
    doc.setFontSize(70).setTextColor(235, 200, 200)
    doc.text('ANULADO', PAGE_W / 2, 150, { align: 'center', angle: 25 })
  }

  return { filename: `comprobante-${receipt.code}.pdf`, bytes: doc.output('arraybuffer') }
}

export function statementPdf(statement: Statement): { filename: string; bytes: ArrayBuffer } {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const headEnd = businessHeader(doc, statement.business, 24)

  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...MUTED)
  doc.text('ESTADO DE CUENTA', RIGHT, 22, { align: 'right' })
  doc.setFont('helvetica', 'bold').setFontSize(14).setTextColor(...INK)
  doc.text(statement.client.name, RIGHT, 29, { align: 'right' })
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...MUTED)
  if (statement.client.tax_id) doc.text(`CUIT/DNI ${statement.client.tax_id}`, RIGHT, 34, { align: 'right' })
  doc.text(`Al ${dateLong(statement.generated_at)}`, RIGHT, statement.client.tax_id ? 39 : 34, { align: 'right' })

  let y = Math.max(headEnd, 39) + 6
  rule(doc, y, 0.8)
  y += 10

  const ensure = (needed: number) => {
    if (y + needed > BOTTOM) {
      doc.addPage()
      y = 20
    }
  }

  const COL = { due: 112, status: 138 }

  if (statement.projects.length === 0) {
    doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...MUTED)
    doc.text('Este cliente todavía no tiene pagos registrados.', MARGIN, y)
  }

  for (const project of statement.projects) {
    ensure(30)
    doc.setFont('helvetica', 'bold').setFontSize(12).setTextColor(...INK).text(project.project_name, MARGIN, y)
    if (project.total_price) {
      doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...MUTED)
      doc.text(`Precio del proyecto: ${money(project.total_price)}`, RIGHT, y, { align: 'right' })
    }
    y += 4
    rule(doc, y, 0.4)
    y += 5
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...MUTED)
    doc.text('Concepto', MARGIN, y)
    doc.text('Vence', COL.due, y)
    doc.text('Estado', COL.status, y)
    doc.text('Importe', RIGHT, y, { align: 'right' })
    y += 5

    for (const p of project.payments) {
      const lines = wrap(doc, p.concept, COL.due - MARGIN - 4)
      ensure(lines.length * 4.5 + 9)
      doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...INK)
      doc.text(lines, MARGIN, y)
      doc.text(dateShort(p.due_date), COL.due, y)
      const overdue = p.status === 'overdue'
      doc.setFont('helvetica', overdue ? 'bold' : 'normal').setTextColor(...(overdue ? DANGER : p.status === 'paid' ? MUTED : INK))
      doc.text(paymentStatusLabels[p.status], COL.status, y)
      doc.setFont('helvetica', 'normal').setTextColor(...INK).text(money(p.amount), RIGHT, y, { align: 'right' })

      let rowEnd = y + (lines.length - 1) * 4.5
      doc.setFontSize(8).setTextColor(...MUTED)
      const notes = [p.receipt_code ? `Comprobante ${p.receipt_code}` : '', p.paid_at ? `Cobrado el ${dateShort(p.paid_at)}` : ''].filter(Boolean)
      if (notes.length) {
        rowEnd += 4
        doc.text(notes.join('  -  '), MARGIN, rowEnd)
      }
      y = rowEnd + 3
      doc.setDrawColor(220, 216, 210).setLineWidth(0.2).line(MARGIN, y, RIGHT, y)
      y += 5
    }

    ensure(8)
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...MUTED)
    const t = project.totals
    doc.text(
      `Cobrado ${money(t.paid)}   Pendiente ${money(t.pending)}${t.overdue > 0 ? `   Vencido ${money(t.overdue)}` : ''}`,
      RIGHT,
      y,
      { align: 'right' },
    )
    y += 12
  }

  if (statement.projects.length) {
    ensure(36)
    rule(doc, y, 0.8)
    const cols: [string, number, boolean][] = [
      ['Total cobrado', statement.totals.paid, false],
      ['Pendiente', statement.totals.pending, false],
      ['Vencido', statement.totals.overdue, statement.totals.overdue > 0],
    ]
    cols.forEach(([name, amount, bad], i) => {
      const x = MARGIN + i * 58
      doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...MUTED).text(name, x, y + 7)
      doc.setFont('helvetica', 'bold').setFontSize(14).setTextColor(...(bad ? DANGER : INK)).text(money(amount), x, y + 14)
    })
    rule(doc, y + 20, 0.8)
    y += 30
  }

  ensure(10)
  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...MUTED)
  doc.text('Documento informativo del estado de los pagos. No es una factura ni tiene validez fiscal.', MARGIN, y)

  const slug = statement.client.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return { filename: `estado-de-cuenta-${slug || 'cliente'}.pdf`, bytes: doc.output('arraybuffer') }
}
