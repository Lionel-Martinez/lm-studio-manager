import axios, { isAxiosError } from 'axios'

import { getServer, getToken } from '@/lib/nativeSession'
import { cacheKey, getCached, isCacheable, offlineSince, putCached } from '@/lib/offlineCache'
import { isNative } from '@/lib/platform'

/**
 * Cliente HTTP único de la aplicación.
 * En desarrollo, Vite redirige /api al backend de Laravel (ver vite.config.ts).
 * En producción el frontend puede estar en otro subdominio: se configura con VITE_API_URL.
 *
 * La sesión viaja en una cookie HttpOnly (el navegador la envía sola) y axios
 * copia la cookie XSRF-TOKEN al encabezado X-XSRF-TOKEN: protección CSRF de Laravel.
 */
const apiOrigin = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '')

export const api = axios.create({
  // Vacío = mismo origen (desarrollo con proxy de Vite). En producción: https://api.tudominio.com.ar
  baseURL: `${apiOrigin}/api`,
  headers: { Accept: 'application/json' },
  withCredentials: true,
  withXSRFToken: true,
})

/** Mientras no se elija un servidor, la app nativa no puede hacer pedidos. */
export const NO_SERVER = 'NO_SERVER'

// App nativa: la dirección del servidor se elige al instalarla y la sesión es un token por dispositivo
// (sin cookies ni CSRF). Las rutas son las mismas, bajo /api/app.
if (isNative) {
  api.defaults.withCredentials = false
  api.defaults.withXSRFToken = false

  api.interceptors.request.use((config) => {
    const server = getServer()
    if (!server) return Promise.reject(new Error(NO_SERVER))

    config.baseURL = `${server}/api/app`
    // Sin respuesta en 20 s se considera sin conexión (evita quedarse esperando con señal mala).
    config.timeout ??= 20000
    const token = getToken()
    if (token) config.headers.set('Authorization', `Bearer ${token}`)
    return config
  })

  // Lectura sin conexión: cada GET exitoso se guarda; si después no hay red, se muestra lo guardado.
  // Las escrituras nunca se guardan ni se reenvían solas (ver offlineCache.ts).
  api.interceptors.response.use(
    (response) => {
      offlineSince.value = null
      const url = String(response.config.url ?? '')
      if (response.config.method === 'get' && response.status === 200 && response.config.responseType !== 'blob' && isCacheable(url)) {
        void putCached(cacheKey(url, response.config.params), response.data)
      }
      return response
    },
    async (error) => {
      const config = error?.config
      const noResponse = isAxiosError(error) && !error.response
      const url = String(config?.url ?? '')

      if (noResponse && !prefetching && config?.method === 'get' && config.responseType !== 'blob' && isCacheable(url)) {
        const hit = await getCached(cacheKey(url, config.params))
        if (hit) {
          offlineSince.value = hit.savedAt
          return { data: hit.data, status: 200, statusText: 'OK (guardado)', headers: {}, config, request: null }
        }
      }
      return Promise.reject(error)
    },
  )
}

let prefetching = false

/** Durante la descarga manual no se usa lo guardado: hay que traer datos nuevos. */
export function setPrefetching(value: boolean) {
  prefetching = value
}

/** El pedido falló por falta de conexión (no por una respuesta del servidor). */
export function isOfflineError(error: unknown): boolean {
  return isAxiosError(error) && !error.response
}

export type FieldErrors = Record<string, string[]>

/** Devuelve los errores de validación (HTTP 422) de Laravel, o `null` si es otro tipo de error. */
export function getValidationErrors(error: unknown): FieldErrors | null {
  if (isAxiosError(error) && error.response?.status === 422) {
    return (error.response.data?.errors as FieldErrors | undefined) ?? {}
  }
  return null
}

/** Código HTTP de un error de axios, si lo hay. */
export function getStatus(error: unknown): number | undefined {
  return isAxiosError(error) ? error.response?.status : undefined
}

/**
 * Si el servidor dice que la sesión venció (401) o el token CSRF caducó (419),
 * se avisa a la app para que vuelva al login. Se registra desde main.ts.
 */
export function onSessionExpired(handler: () => void) {
  api.interceptors.response.use(
    (response) => response,
    (error) => {
      const status = getStatus(error)
      const url = String(error.config?.url ?? '')
      const isAuthProbe = url.startsWith('/login') || url.startsWith('/user') || url.startsWith('/csrf')

      if ((status === 401 || status === 419) && !isAuthProbe) handler()
      return Promise.reject(error)
    },
  )
}
