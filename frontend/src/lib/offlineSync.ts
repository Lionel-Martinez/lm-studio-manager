import { api } from '@/lib/api'
import { setPrefetching } from '@/lib/api'
import { markSynced } from '@/lib/offlineCache'

interface Progress {
  done: number
  total: number
}

/**
 * Descarga lo principal para consultarlo sin conexión: resumen, listados, agenda, notas, comprobantes
 * y el estado de cuenta de cada cliente. Es manual a propósito: usa datos móviles, así que conviene
 * hacerlo con Wi‑Fi. Lo que se mira normalmente también se guarda solo.
 */
export async function downloadForOffline(onProgress: (p: Progress) => void): Promise<{ failed: number }> {
  setPrefetching(true)
  try {
    const base: [string, Record<string, unknown>?][] = [
      ['/user'],
      ['/dashboard'],
      ['/payments/summary'],
      ['/payments', { page: 1 }],
      ['/agenda', { days: 30 }],
      ['/agenda/summary'],
      ['/services'],
      ['/geography'],
      ['/geo/countries'],
      ['/clients', { page: 1 }],
      ['/clients', { per_page: 100 }],
      ['/notes', { page: 1 }],
      ['/receipts', { page: 1 }],
    ]

    let done = 0
    let failed = 0
    let total = base.length
    const tick = () => onProgress({ done, total })
    const get = async (url: string, params?: Record<string, unknown>) => {
      try {
        return (await api.get(url, { params })).data
      } catch {
        failed++
        return null
      } finally {
        done++
        tick()
      }
    }

    const pool = async (jobs: (() => Promise<unknown>)[], size = 4) => {
      const queue = [...jobs]
      await Promise.all(
        Array.from({ length: size }, async () => {
          for (let job = queue.shift(); job; job = queue.shift()) await job()
        }),
      )
    }

    tick()
    const results = new Map<string, { data?: { id: number }[] }>()
    await pool(
      base.map(([url, params]) => async () => {
        results.set(`${url}${params ? JSON.stringify(params) : ''}`, await get(url, params))
      }),
    )

    // Estado de cuenta de los clientes y detalle de los últimos comprobantes.
    const clients = (results.get('/clients{"per_page":100}')?.data ?? []).slice(0, 60)
    const receipts = (results.get('/receipts{"page":1}')?.data ?? []).slice(0, 20)
    total += clients.length + receipts.length
    tick()

    await pool([
      ...clients.map((c) => () => get(`/clients/${c.id}/statement`)),
      ...receipts.map((r) => () => get(`/receipts/${r.id}`)),
    ])

    if (failed === 0) markSynced()
    return { failed }
  } finally {
    setPrefetching(false)
  }
}
