import { lazy, Suspense, useEffect, useState } from 'react'
import { Navigate, Outlet, Route, Routes, useMatch } from 'react-router-dom'
import { useScrollToTop } from '@/hooks/useScrollToTop'
import { isSupabaseConfigured } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { useAuth } from '@/app/useAuth'
import { SessionProvider, SignedInContext } from '@/app/session'
import { wantsWizardAfterOnboarding } from '@/app/onboardingIntent'
import { ensureProfile } from '@/services/profile'
import { displayNameFrom } from '@/domain/today'
import type { Profile } from '@/lib/types'
import { LoadingScreen } from '@/components/LoadingScreen'
import { AppShell } from '@/components/AppShell'
import { ConfigNeeded } from '@/screens/ConfigNeeded'
import { Auth } from '@/screens/Auth'
import { ConfirmAccount } from '@/screens/ConfirmAccount'
import { UpdatePassword } from '@/screens/UpdatePassword'
import { PRIVACY, TERMS } from '@/content/legal'
import { LEGAL_READY } from '@/content/legalOwner'

// Pantallas cargadas bajo demanda (code-splitting por ruta): bajan el bundle
// inicial y aceleran el primer render. <Suspense> muestra el loader mientras carga.
const Onboarding = lazy(() => import('@/screens/Onboarding').then((m) => ({ default: m.Onboarding })))
const Wizard = lazy(() => import('@/screens/Wizard').then((m) => ({ default: m.Wizard })))
const GoalCreated = lazy(() => import('@/screens/GoalCreated').then((m) => ({ default: m.GoalCreated })))
const GoalSuggestions = lazy(() =>
  import('@/screens/GoalSuggestions').then((m) => ({ default: m.GoalSuggestions })),
)
const Review = lazy(() => import('@/screens/Review').then((m) => ({ default: m.Review })))
const SessionRun = lazy(() => import('@/screens/SessionRun').then((m) => ({ default: m.SessionRun })))
const TaskFocus = lazy(() => import('@/screens/TaskFocus').then((m) => ({ default: m.TaskFocus })))
const Today = lazy(() => import('@/screens/Today').then((m) => ({ default: m.Today })))
const Goals = lazy(() => import('@/screens/Goals').then((m) => ({ default: m.Goals })))
const GoalDetail = lazy(() => import('@/screens/GoalDetail').then((m) => ({ default: m.GoalDetail })))
const Calendar = lazy(() => import('@/screens/Calendar').then((m) => ({ default: m.Calendar })))
const Progress = lazy(() => import('@/screens/Progress').then((m) => ({ default: m.Progress })))
const ProfileScreen = lazy(() => import('@/screens/Profile').then((m) => ({ default: m.ProfileScreen })))
const Habits = lazy(() => import('@/screens/Habits').then((m) => ({ default: m.Habits })))
const HabitDetail = lazy(() =>
  import('@/screens/HabitDetail').then((m) => ({ default: m.HabitDetail })),
)
const Learn = lazy(() => import('@/screens/Learn').then((m) => ({ default: m.Learn })))
const Notes = lazy(() => import('@/screens/Notes').then((m) => ({ default: m.Notes })))
const Legal = lazy(() => import('@/screens/Legal').then((m) => ({ default: m.Legal })))

/**
 * Punto de entrada de la app. Resuelve las capas en orden:
 *   0) ¿Es privacidad o términos? -> se muestran sin sesión ni configuración.
 *   1) ¿Hay claves de Supabase?  -> si no, pantalla de configuración.
 *   2) ¿Hay sesión?              -> si no, pantalla de login.
 *   3) ¿Hay perfil cargado?      -> lo asegura y lo provee por contexto.
 *   4) ¿Completó el onboarding?  -> si no, lo manda a /onboarding.
 */
export default function App() {
  const privacy = useMatch(PRIVACY.path)
  const terms = useMatch(TERMS.path)
  if (LEGAL_READY && (privacy || terms)) {
    return (
      <div className="app">
        <Suspense fallback={<LoadingScreen />}>
          <Legal doc={privacy ? PRIVACY : TERMS} />
        </Suspense>
      </div>
    )
  }
  if (!isSupabaseConfigured) {
    return (
      <div className="app">
        <ConfigNeeded />
      </div>
    )
  }
  return <AuthedApp />
}

function AuthedApp() {
  const { user, loading, recovery, clearRecovery, unconfirmed, confirmAccount } = useAuth()

  if (loading) {
    return (
      <div className="app">
        <LoadingScreen />
      </div>
    )
  }
  if (!user) {
    return (
      <div className="app">
        <Auth />
      </div>
    )
  }
  if (unconfirmed) {
    return (
      <div className="app">
        <ConfirmAccount email={user.email ?? ''} onConfirm={confirmAccount} />
      </div>
    )
  }
  // Sesión entrada por el enlace de recuperación: primero la contraseña nueva.
  if (recovery) {
    return (
      <div className="app">
        <UpdatePassword onDone={clearRecovery} />
      </div>
    )
  }
  return (
    <SignedInContext value={user.id}>
      <ProfiledApp
        // Otra cuenta sin pasar por el login vuelve a montar todo: nada de la anterior sigue en pantalla.
        key={user.id}
        userId={user.id}
        email={user.email ?? ''}
        // El nombre visible sale de los metadatos del proveedor y, si no hay, del
        // email: la cabecera de Hoy saluda por nombre sin pedir nada extra.
        displayName={displayNameFrom(user.user_metadata, user.email ?? '')}
      />
    </SignedInContext>
  )
}

function ProfiledApp({
  userId,
  email,
  displayName,
}: Readonly<{
  userId: string
  email: string
  displayName: string
}>) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    ensureProfile(userId)
      .then((p) => active && setProfile(p))
      .catch((e: unknown) => active && setError(friendlyError(e, 'No se pudo cargar tu perfil.')))
    return () => {
      active = false
    }
  }, [userId])

  if (error) {
    return (
      <div className="app">
        <LoadingScreen error={error} />
      </div>
    )
  }
  if (!profile) {
    return (
      <div className="app">
        <LoadingScreen />
      </div>
    )
  }

  const onboarded = Boolean(profile.onboardedAt)

  return (
    <SessionProvider value={{ userId, email, displayName, profile, setProfile }}>
      <div className="app">
        <RouteScrollManager />
        <Suspense fallback={<LoadingScreen />}>
          <Routes>
            <Route
              path="/onboarding"
              element={
                onboarded ? (
                  // Terminado el onboarding, la ruta redirige sola. Si el usuario
                  // pidió crear su primera meta, lo lleva al asistente; si no, a Hoy.
                  <Navigate to={wantsWizardAfterOnboarding() ? '/meta/nueva' : '/'} replace />
                ) : (
                  <Onboarding />
                )
              }
            />
            <Route element={<RequireOnboarded onboarded={onboarded} />}>
              <Route path="/meta/nueva" element={<Wizard />} />
              <Route path="/meta/creada/:goalId" element={<GoalCreated />} />
              <Route path="/ideas" element={<GoalSuggestions />} />
              <Route path="/sesion/:sessionId" element={<SessionRun />} />
              <Route path="/tarea/:taskId/enfoque" element={<TaskFocus />} />
              {/* Revisión: flujo de foco a pantalla completa (como la sesión), con
                  su propia salida. Fuera del AppShell para no mostrar una barra de
                  navegación sin ninguna pestaña marcada. */}
              <Route path="/revision" element={<Review />} />
              <Route element={<AppShell />}>
                <Route path="/" element={<Today />} />
                <Route path="/metas" element={<Goals />} />
                <Route path="/metas/:goalId" element={<GoalDetail />} />
                <Route path="/calendario" element={<Calendar />} />
                <Route path="/progreso" element={<Progress />} />
                <Route path="/aprender" element={<Learn />} />
                <Route path="/notas" element={<Notes />} />
                <Route path="/habitos" element={<Habits />} />
                <Route path="/habitos/:habitId" element={<HabitDetail />} />
                <Route path="/perfil" element={<ProfileScreen />} />
              </Route>
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </div>
    </SessionProvider>
  )
}

/** Bloquea el acceso a la app hasta completar el onboarding. */
function RequireOnboarded({ onboarded }: Readonly<{ onboarded: boolean }>) {
  if (!onboarded) return <Navigate to="/onboarding" replace />
  return <Outlet />
}

/** Reset de scroll al cambiar de ruta — feel nativo. */
function RouteScrollManager() {
  useScrollToTop()
  return null
}
