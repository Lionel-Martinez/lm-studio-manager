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

/** Comprobante en formato ticket: tarjeta angosta con muescas y línea de puntos; cuota o puesta en producción. */
export function receiptPdf(receipt: Receipt): { filename: string; bytes: ArrayBuffer } {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const isInstallment = receipt.kind === 'installment'

  const W = 120
  const X = (PAGE_W - W) / 2
  const PAD = 9
  const L = X + PAD
  const R = X + W - PAD
  const TOP = 24
  const inner = R - L

  const label = (text: string, x: number, y: number) => doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...MUTED).text(text, x, y)
  const value = (text: string, x: number, y: number, bold = false, size = 10.5) =>
    doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(...INK).text(text, x, y)

  // --- Mitad superior ---
  let y = TOP + 11
  doc.setFont('helvetica', 'bold').setFontSize(14).setTextColor(...INK).text(receipt.business.name, L, y)
  const meta = [receipt.business.tax_id ? `CUIT ${receipt.business.tax_id}` : '', receipt.business.address ?? '', receipt.business.contact ?? ''].filter(Boolean)
  doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...MUTED)
  for (const line of meta) {
    y += 4
    doc.text(line, L, y)
  }

  const tag = isInstallment ? 'CUOTA' : 'PRODUCCION'
  doc.setFont('helvetica', 'bold').setFontSize(7).setDrawColor(...RULE).setLineWidth(0.3)
  const tagW = doc.getTextWidth(tag) + 5
  doc.rect(R - tagW, TOP + 6, tagW, 6)
  doc.setTextColor(...INK).text(tag, R - tagW / 2, TOP + 10.2, { align: 'center' })

  y += 11
  label(isInstallment ? 'COMPROBANTE DE CUOTA' : 'COMPROBANTE DE PAGO - PUESTA EN PRODUCCION', L, y)
  y += 8
  if (isInstallment) {
    const head = `Cuota ${receipt.installment_number ?? ''}${receipt.installment_total ? ` de ${receipt.installment_total}` : ''}`
    doc.setFont('helvetica', 'bold').setFontSize(20).setTextColor(...INK).text(head, L, y)
    y += 4
  } else {
    const lines = wrap(doc.setFont('helvetica', 'bold').setFontSize(15), receipt.project_name ?? receipt.concept, inner)
    doc.setTextColor(...INK).text(lines, L, y)
    y += (lines.length - 1) * 6.5 + 4
  }

  y += 5
  label('Cliente', L, y)
  value(receipt.client_name, L, y + 5, true)
  y += 5
  if (receipt.client_tax_id) {
    label(`CUIT/DNI ${receipt.client_tax_id}`, L, y + 4)
    y += 4
  }

  y += 9
  if (isInstallment && receipt.project_name) {
    label('Proyecto', L, y)
    const pl = wrap(doc.setFont('helvetica', 'normal').setFontSize(10.5), receipt.project_name, inner)
    value(pl.join(' '), L, y + 5)
    y += 5 + (pl.length - 1) * 4.5 + 8
  } else if (!isInstallment) {
    label('Concepto', L, y)
    const cl = wrap(doc.setFont('helvetica', 'normal').setFontSize(10.5), receipt.concept, inner)
    doc.setTextColor(...INK).text(cl, L, y + 5)
    y += 5 + (cl.length - 1) * 4.5 + 8
  }

  const col2 = L + inner / 2
  label('Fecha de pago', L, y)
  value(dateShort(receipt.paid_at), L, y + 5)
  if (isInstallment && receipt.due_date) {
    label('Vencimiento', col2, y)
    value(dateShort(receipt.due_date), col2, y + 5)
  } else if (receipt.method) {
    label('Medio', col2, y)
    value(receipt.method, col2, y + 5)
  }
  y += 5
  if (isInstallment && receipt.method) {
    y += 8
    label('Medio', L, y)
    value(receipt.method, L, y + 5)
    y += 5
  }

  const cutY = y + 10

  // --- Mitad inferior ---
  let by = cutY + 11
  label('IMPORTE RECIBIDO', L, by)
  doc.setFont('helvetica', 'bold').setFontSize(18).setTextColor(...INK).text(money(receipt.amount), R, by + 1, { align: 'right' })
  by += 6
  if (receipt.project_total) {
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...MUTED).text(`Precio del proyecto: ${money(receipt.project_total)}`, R, by, { align: 'right' })
    by += 2
  }
  by += 9
  doc.setFont('helvetica', 'bold').setFontSize(12).setTextColor(...INK).text(receipt.code, L, by)
  doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...MUTED)
  doc.text(`Emitido el ${dateLong(receipt.issued_at)}`, L, by + 4.5)
  doc.text('Comprobante interno. No es factura', R, by, { align: 'right' })
  doc.text('ni tiene validez fiscal.', R, by + 4, { align: 'right' })
  by += 4.5
  if (receipt.voided_at) {
    by += 6
    doc.setTextColor(...DANGER).setFont('helvetica', 'bold').setFontSize(8.5)
    doc.text(`Comprobante anulado el ${dateLong(receipt.voided_at)}.`, L, by)
  }
  const bottom = by + 8

  // --- Contorno del ticket y muescas ---
  const r = 4.5
  doc.setDrawColor(190, 183, 172).setLineWidth(0.4).roundedRect(X, TOP, W, bottom - TOP, 2, 2, 'S')
  doc.setFillColor(255, 255, 255).setDrawColor(190, 183, 172)
  for (const cx of [X, X + W]) doc.circle(cx, cutY, r, 'FD')
  // Tapa la mitad del círculo que quedó fuera del ticket para que la muesca se vea como un corte.
  doc.setFillColor(255, 255, 255).setDrawColor(255, 255, 255)
  doc.rect(X - r - 0.6, cutY - r - 0.6, r + 0.6, 2 * r + 1.2, 'F')
  doc.rect(X + W, cutY - r - 0.6, r + 0.6, 2 * r + 1.2, 'F')
  doc.setDrawColor(190, 183, 172).setLineWidth(0.4).setLineDashPattern([1.2, 1.2], 0)
  doc.line(X + r + 1, cutY, X + W - r - 1, cutY)
  doc.setLineDashPattern([], 0)

  if (receipt.voided_at) {
    doc.setFontSize(54).setFont('helvetica', 'bold').setTextColor(235, 200, 200)
    doc.text('ANULADO', PAGE_W / 2, (TOP + bottom) / 2 + 10, { align: 'center', angle: 25 })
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
