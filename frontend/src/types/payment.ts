export type PaymentStatus = 'pending' | 'overdue' | 'paid'

export const paymentStatusLabels: Record<PaymentStatus, string> = {
  pending: 'Pendiente',
  overdue: 'Vencido',
  paid: 'Cobrado',
}

export interface Payment {
  id: number
  client_id: number
  client_name: string | null
  project_id: number | null
  project_name: string | null
  concept: string
  amount: number
  due_date: string
  paid_at: string | null
  status: PaymentStatus
  method: string | null
  notes: string | null
  receipt_id?: number | null
  receipt_code?: string | null
  receipt_voided?: boolean | null
}

/** Comprobante interno de pago (sin validez fiscal). */
export interface Receipt {
  id: number
  code: string
  /** `installment`: cuota de un plan (N de M). `production`: pago de un proyecto puesto en producción. */
  kind: 'installment' | 'production'
  installment_number: number | null
  installment_total: number | null
  installment_type: 'installment' | 'monthly' | null
  due_date: string | null
  project_total: number | null
  client_name: string
  client_tax_id: string | null
  concept: string
  project_name: string | null
  amount: number
  paid_at: string
  method: string | null
  issued_at: string
  voided_at: string | null
  business: { name: string; tax_id: string | null; address: string | null; contact: string | null }
}

/** Datos que se envían al crear (con `client_id`) o editar un pago. */
export interface PaymentPayload {
  client_id?: number
  project_id: number | null
  concept: string
  amount: number
  due_date: string
  paid_at: string | null
  method: string | null
  notes: string | null
}

export interface PaymentSummary {
  pending: number
  overdue: number
  overdue_count: number
  collected_this_month: number
}

/** Fila del listado de comprobantes. */
export interface ReceiptListItem {
  id: number
  code: string
  payment_id: number
  client_id: number | null
  project_id: number | null
  client_name: string
  concept: string
  project_name: string | null
  is_installment: boolean
  amount: number
  paid_at: string
  method: string | null
  issued_at: string
  voided_at: string | null
}

export interface StatementPayment {
  id: number
  concept: string
  is_installment: boolean
  amount: number
  due_date: string
  paid_at: string | null
  status: PaymentStatus
  method: string | null
  receipt_id: number | null
  receipt_code: string | null
}

export interface StatementTotals {
  paid: number
  pending: number
  overdue: number
  total: number
}

/** Estado de cuenta de un cliente (informativo, sin validez fiscal). */
export interface Statement {
  client: { id: number; name: string; tax_id: string | null }
  generated_at: string
  projects: {
    project_id: number | null
    project_name: string
    total_price: number | null
    payments: StatementPayment[]
    totals: StatementTotals
  }[]
  totals: StatementTotals
  business: { name: string; tax_id: string | null; address: string | null; contact: string | null }
}
