import { useEffect } from 'react'
import { Navigate, Outlet, Route, Routes } from 'react-router'
import { AuthProvider, useAuth } from './auth/AuthProvider.tsx'
import { Header } from './components/Header.tsx'
import { Nav } from './components/Nav.tsx'
import { ToastProvider, useToast } from './components/Toast.tsx'
import { UpdatePrompt } from './components/UpdatePrompt.tsx'
import { BatchDetail } from './features/batches/BatchDetail.tsx'
import { BatchPage } from './features/batches/BatchPage.tsx'
import { LedgerPage } from './features/ledger/LedgerPage.tsx'
import { LoanPage } from './features/loans/LoanPage.tsx'
import { LoginPage } from './features/login/LoginPage.tsx'
import { PowerPage } from './features/power/PowerPage.tsx'
import { ReportsPage } from './features/reports/ReportsPage.tsx'
import { SettingsPage } from './features/settings/SettingsPage.tsx'
import { subscribeSync } from './sync/sync.ts'
import { useSync } from './sync/useSync.ts'

const SYNC_INTERVAL_MS = 30_000

function LoadingScreen() {
  return (
    <div className="app-shell">
      <main className="app-main">
        <p className="tone-muted">Loading...</p>
      </main>
    </div>
  )
}

function AuthenticatedShell() {
  const { farm } = useAuth()
  const { status, syncNow } = useSync()
  const showToast = useToast()

  useEffect(() => {
    const unsub = subscribeSync((result) => {
      if (result.failed.length === 0) return
      const codes = [...new Set(result.failed.map((item) => item.code))].join(', ')
      const count = result.failed.length
      const noun = count === 1 ? 'entry' : 'entries'
      showToast(`Sync removed ${count} rejected ${noun} (${codes}).`)
    })

    const handleOnline = () => {
      void syncNow()
    }

    void syncNow()
    window.addEventListener('online', handleOnline)
    const timer = window.setInterval(() => {
      void syncNow()
    }, SYNC_INTERVAL_MS)

    return () => {
      unsub()
      window.removeEventListener('online', handleOnline)
      window.clearInterval(timer)
    }
  }, [showToast, syncNow])

  return (
    <div className="app-shell">
      <Header title={farm?.name ?? 'Our Agro'} status={status} />
      <main className="app-main">
        <Outlet />
      </main>
      <Nav />
    </div>
  )
}

function RequireAuth() {
  const { user, loading } = useAuth()
  if (loading) return <LoadingScreen />
  if (!user) return <Navigate to="/login" replace />
  return <AuthenticatedShell />
}

function LoginRoute() {
  const { user, loading } = useAuth()
  if (loading) return <LoadingScreen />
  if (user) return <Navigate to="/batches" replace />
  return <LoginPage />
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<Navigate to="/batches" replace />} />
          <Route path="/login" element={<LoginRoute />} />
          <Route element={<RequireAuth />}>
            <Route path="/batches" element={<BatchPage />} />
            <Route path="/batches/:id" element={<BatchDetail />} />
            <Route path="/ledger" element={<LedgerPage />} />
            <Route path="/loans" element={<LoanPage />} />
            <Route path="/power" element={<PowerPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/batches" replace />} />
        </Routes>
      </AuthProvider>
      <UpdatePrompt />
    </ToastProvider>
  )
}
