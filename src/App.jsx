import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom'
import { useEffect } from 'react'
import { useAuthStore } from './store/authStore'
import DashboardLayout from './components/layout/DashboardLayout'

// Pages
import Login from './pages/Login'
import AdminDashboard from './pages/AdminDashboard'
import MasterData from './pages/MasterData'
import ManagementUser from './pages/ManagementUser'
import PelatihDashboard from './pages/PelatihDashboard'
import PendampingDashboard from './pages/PendampingDashboard'
import KoordinatorDashboard from './pages/KoordinatorDashboard'

const ProtectedRoute = ({ children, allowedRoles }) => {
  const { user, profile, loading } = useAuthStore()

  if (loading) return <div className="h-screen w-screen flex items-center justify-center">Loading...</div>
  if (!user) return <Navigate to="/login" />
  
  if (allowedRoles && !allowedRoles.includes(profile?.role)) {
    return <Navigate to="/" />
  }

  return children
}

const HomeRedirect = () => {
  const { profile } = useAuthStore()
  
  if (!profile) return <Navigate to="/login" />
  
  switch (profile.role) {
    case 'master_data': return <Navigate to="/admin" />
    case 'pelatih': return <Navigate to="/input-nilai" />
    case 'pendamping': return <Navigate to="/pendamping" />
    case 'koordinator': return <Navigate to="/koordinator" />
    default: return <Navigate to="/login" />
  }
}

function App() {
  const { refreshSession, initAuthListener } = useAuthStore()

  useEffect(() => {
    refreshSession()
    const unsubscribe = initAuthListener()
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe()
    }
  }, [refreshSession, initAuthListener])

  return (
    <Router basename={import.meta.env.BASE_URL}>
      <Routes>
        <Route path="/login" element={<Login />} />
        
        <Route element={<DashboardLayout />}>
          <Route path="/" element={<HomeRedirect />} />
          
          <Route path="/admin" element={
            <ProtectedRoute allowedRoles={['master_data']}>
              <AdminDashboard />
            </ProtectedRoute>
          } />
          
          <Route path="/master-data" element={
            <ProtectedRoute allowedRoles={['master_data']}>
              <MasterData />
            </ProtectedRoute>
          } />
          
          <Route path="/management-user" element={
            <ProtectedRoute allowedRoles={['master_data']}>
              <ManagementUser />
            </ProtectedRoute>
          } />
          
          <Route path="/input-nilai" element={
            <ProtectedRoute allowedRoles={['pelatih', 'pendamping']}>
              <PelatihDashboard />
            </ProtectedRoute>
          } />
          
          <Route path="/pendamping" element={
            <ProtectedRoute allowedRoles={['pendamping']}>
              <PendampingDashboard />
            </ProtectedRoute>
          } />
          
          <Route path="/koordinator" element={
            <ProtectedRoute allowedRoles={['koordinator']}>
              <KoordinatorDashboard pageMode="dashboard" />
            </ProtectedRoute>
          } />

          <Route path="/koordinator/monitoring" element={
            <ProtectedRoute allowedRoles={['koordinator']}>
              <KoordinatorDashboard pageMode="monitoring" />
            </ProtectedRoute>
          } />

          <Route path="/koordinator/rekap" element={
            <ProtectedRoute allowedRoles={['koordinator']}>
              <KoordinatorDashboard pageMode="rekap" />
            </ProtectedRoute>
          } />

          <Route path="/koordinator-monitoring" element={
            <Navigate to="/koordinator/monitoring" replace />
          } />
        </Route>
      </Routes>
    </Router>
  )
}

export default App
