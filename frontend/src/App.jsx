import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './auth.jsx'
import Layout from './components/Layout.jsx'
import { Loading } from './components/ui.jsx'
import AuthPage from './pages/AuthPage.jsx'
import { ForgotPassword, ResetPassword, VerifyEmail } from './pages/AccountPages.jsx'
import PatientHome from './pages/PatientHome.jsx'
import Records from './pages/Records.jsx'
import Vitals from './pages/Vitals.jsx'
import { PatientRx, DoctorRx } from './pages/Prescriptions.jsx'
import Messages from './pages/Messages.jsx'
import Profile from './pages/Profile.jsx'
import Activity from './pages/Activity.jsx'
import { DoctorHome, Patients, PatientDetail } from './pages/Doctor.jsx'
import { AdminHome, AdminUsers, AdminAudit } from './pages/Admin.jsx'

export default function App() {
  const { user, ready } = useAuth()
  const { pathname } = useLocation()
  if (!ready) return <Loading />
  // Emailed links must work whether or not someone is signed in on this browser.
  if (pathname === '/verify-email') return <VerifyEmail />
  if (pathname === '/reset-password') return <ResetPassword />
  if (!user && pathname === '/forgot-password') return <ForgotPassword />
  if (!user) return (
    <Routes>
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/register" element={<AuthPage mode="register" />} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  )
  const r = user.role
  return (
    <Routes>
      <Route element={<Layout />}>
        {r === 'patient' && <>
          <Route index element={<PatientHome />} />
          <Route path="records" element={<Records />} />
          <Route path="vitals" element={<Vitals />} />
          <Route path="prescriptions" element={<PatientRx />} />
        </>}
        {r === 'doctor' && <>
          <Route index element={<DoctorHome />} />
          <Route path="patients" element={<Patients />} />
          <Route path="patients/:id" element={<PatientDetail />} />
          <Route path="prescriptions" element={<DoctorRx />} />
        </>}
        {r === 'admin' && <>
          <Route index element={<AdminHome />} />
          <Route path="admin/users" element={<AdminUsers />} />
          <Route path="admin/audit" element={<AdminAudit />} />
        </>}
        {r !== 'admin' && <Route path="messages" element={<Messages />} />}
        {r !== 'admin' && <Route path="activity" element={<Activity />} />}
        <Route path="profile" element={<Profile />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
