/**
 * Lectura sin conexión (solo apps nativas).
 *
 * Cada respuesta GET exitosa se guarda en el almacenamiento privado de la app (IndexedDB).
 * Si más tarde no hay conexión con el servidor, se muestra lo último guardado. Las escrituras
 * (crear, editar, borrar) NO se guardan para después: se rechazan, así no hay conflictos de datos.
 *
 * Seguridad: la copia queda sin cifrar en el almacenamiento privado de la app (igual que el token);
 * se borra al cerrar sesión, al cambiar de servidor o con «Borrar datos guardados».
 */
import { ref } from 'vue'

const DB_NAME = 'lm-offline'
const STORE = 'responses'
const MAX_ENTRIES = 400
const SYNC_KEY = 'lm.offline.sync'

interface Entry {
  key: string
  data: unknown
  savedAt: number
}

/** Momento (ms) de los datos que se están mostrando sin conexión; `null` si hay conexión. */
export const offlineSince = ref<number | null>(null)
/** Última descarga manual completa (ms). */
export const lastSync = ref<number | null>(readSync())

function readSync(): number | null {
  try {
    const v = Number(localStorage.getItem(SYNC_KEY))
    return Number.isFinite(v) && v > 0 ? v : null
  } catch {
    return null
  }
}

export function markSynced() {
  lastSync.value = Date.now()
  try {
    localStorage.setItem(SYNC_KEY, String(lastSync.value))
  } catch {
    // sin almacenamiento: solo se pierde el recordatorio de la fecha
  }
}

let dbPromise: Promise<IDBDatabase | null> | null = null

function open(): Promise<IDBDatabase | null> {
  dbPromise ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'key' })
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return dbPromise
}

function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return open().then(
    (db) =>
      new Promise<T | undefined>((resolve) => {
        if (!db) return resolve(undefined)
        try {
          const req = fn(db.transaction(STORE, mode).objectStore(STORE))
          req.onsuccess = () => resolve(req.result)
          req.onerror = () => resolve(undefined)
        } catch {
          resolve(undefined)
        }
      }),
  )
}

/** Clave estable: ruta + parámetros ordenados (sin los vacíos). */
export function cacheKey(url: string, params?: Record<string, unknown>): string {
  const entries = Object.entries(params ?? {})
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => [k, String(v)] as [string, string])
    .sort(([a], [b]) => a.localeCompare(b))

  return `${url}?${new URLSearchParams(entries).toString()}`
}

/** Rutas que no se guardan: datos de seguridad de la cuenta y descargas de archivos. */
export const isCacheable = (url: string) => !url.startsWith('/account') && !url.startsWith('/export')

let writes = 0

export async function putCached(key: string, data: unknown): Promise<void> {
  await run('readwrite', (s) => s.put({ key, data, savedAt: Date.now() } satisfies Entry))

  // Cada tanto se recorta para que no crezca sin límite: se conservan las más recientes.
  if (++writes % 40 === 0) {
    const all = (await run<Entry[]>('readonly', (s) => s.getAll())) ?? []
    if (all.length > MAX_ENTRIES) {
      const old = all.sort((a, b) => a.savedAt - b.savedAt).slice(0, all.length - MAX_ENTRIES)
      for (const e of old) await run('readwrite', (s) => s.delete(e.key))
    }
  }
}

export async function getCached(key: string): Promise<Entry | undefined> {
  return run<Entry>('readonly', (s) => s.get(key))
}

export async function cachedCount(): Promise<number> {
  return (await run<number>('readonly', (s) => s.count())) ?? 0
}

/** Borra todo lo guardado (cerrar sesión, cambiar de servidor o a pedido). */
export async function clearOfflineCache(): Promise<void> {
  await run('readwrite', (s) => s.clear())
  offlineSince.value = null
  lastSync.value = null
  try {
    localStorage.removeItem(SYNC_KEY)
  } catch {
    // nada que borrar
  }
}
