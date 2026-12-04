import { createRouter, createWebHashHistory, createWebHistory } from 'vue-router'
import AppLayout from '@/components/layout/AppLayout.vue'
import { isOfflineError } from '@/lib/api'
import { getServer } from '@/lib/nativeSession'
import { isNative } from '@/lib/platform'
import { useAuthStore } from '@/stores/auth'

const router = createRouter({
  // En las apps nativas se sirve desde archivos locales: la ruta va después del #.
  history: isNative ? createWebHashHistory() : createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      // Solo apps nativas: dirección del servidor al que se conecta el dispositivo.
      path: '/servidor',
      name: 'servidor',
      component: () => import('@/views/ServerSetupView.vue'),
      meta: { title: 'Servidor' },
    },
    {
      path: '/login',
      name: 'login',
      component: () => import('@/views/LoginView.vue'),
      meta: { guest: true, title: 'Acceso' },
    },
    {
      // Fuera del layout: es una página limpia pensada para imprimir o guardar como PDF.
      path: '/comprobantes/:id',
      name: 'comprobante',
      component: () => import('@/views/ReceiptView.vue'),
      meta: { requiresAuth: true, title: 'Comprobante' },
    },
    {
      // Fuera del layout, igual que el comprobante: página limpia para imprimir o compartir.
      path: '/clientes/:id(\\d+)/estado-de-cuenta',
      name: 'estado-de-cuenta',
      component: () => import('@/views/StatementView.vue'),
      meta: { requiresAuth: true, title: 'Estado de cuenta' },
    },
    {
      path: '/',
      component: AppLayout,
      meta: { requiresAuth: true },
      children: [
        {
          path: '',
          name: 'dashboard',
          component: () => import('@/views/HomeView.vue'),
          meta: {
            title: 'Resumen',
            description: 'Resumen general de LM Studio.',
          },
        },
        {
          path: 'clientes',
          name: 'clientes',
          component: () => import('@/views/ClientsView.vue'),
          meta: {
            title: 'Clientes',
            description: 'Administrá tus contactos y relaciones comerciales.',
          },
        },
        {
          path: 'servicios',
          name: 'servicios',
          component: () => import('@/views/ServicesView.vue'),
          meta: {
            title: 'Servicios',
            description: 'Gestioná los servicios y proyectos contratados.',
          },
        },
        {
          path: 'agenda',
          name: 'agenda',
          component: () => import('@/views/AgendaView.vue'),
          meta: {
            title: 'Agenda',
            description: 'Entregas, cobros y recordatorios por fecha.',
          },
        },
        {
          path: 'pagos',
          name: 'pagos',
          component: () => import('@/views/PaymentsView.vue'),
          meta: {
            title: 'Pagos',
            description: 'Controlá ingresos, cuotas y vencimientos.',
          },
        },
        {
          path: 'precios',
          name: 'precios',
          component: () => import('@/views/PriceListView.vue'),
          meta: {
            title: 'Lista de precios',
            description: 'Tus servicios con precio; importá precios, proyectos y pagos desde Excel.',
          },
        },
        {
          path: 'comprobantes',
          name: 'comprobantes',
          component: () => import('@/views/ReceiptsView.vue'),
          meta: {
            title: 'Comprobantes',
            description: 'Comprobantes de pago y de cuotas emitidos.',
          },
        },
        {
          path: 'reportes',
          name: 'reportes',
          component: () => import('@/views/ReportsView.vue'),
          meta: {
            title: 'Reportes',
            description: 'Analizá el rendimiento de tu negocio.',
          },
        },
        {
          path: 'notas',
          name: 'notas',
          component: () => import('@/views/NotesView.vue'),
          meta: {
            title: 'Notas',
            description: 'Documentación, acuerdos y plantillas en Markdown.',
          },
        },
        {
          path: 'ayuda',
          name: 'ayuda',
          component: () => import('@/views/HelpView.vue'),
          meta: {
            title: 'Ayuda',
            description: 'Guía para entender y usar todo el sistema.',
          },
        },
        {
          path: 'cuenta',
          name: 'cuenta',
          component: () => import('@/views/AccountView.vue'),
          meta: {
            title: 'Cuenta',
            description: 'Contraseña y actividad de tu sesión.',
          },
        },
        {
          path: 'geografia',
          name: 'geografia',
          component: () => import('@/views/GeographyView.vue'),
          meta: {
            title: 'Geografía',
            description: 'Distribución geográfica de tus clientes.',
          },
        },
      ],
    },
  ],
})

// Todo lo que no sea el login exige sesión iniciada.
router.beforeEach(async (to) => {
  const auth = useAuthStore()

  if (isNative) {
    if (!getServer() && to.name !== 'servidor') return { name: 'servidor' }
    if (to.name === 'servidor') return
  } else if (to.name === 'servidor') {
    return { path: '/' }
  }

  if (!auth.checked) {
    try {
      await auth.fetchUser()
    } catch (e) {
      // App nativa sin conexión y sin copia del usuario: no se cierra la sesión (el token sigue
      // siendo válido); simplemente no se puede entrar hasta tener conexión.
      if (isNative && isOfflineError(e)) auth.checked = true
      else auth.clear()
    }
  }

  if (to.meta.requiresAuth && !auth.isLoggedIn) {
    return { name: 'login', query: to.fullPath !== '/' ? { redirect: to.fullPath } : undefined }
  }

  if (to.meta.guest && auth.isLoggedIn) return { path: '/' }
})

export default router
