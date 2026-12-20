import { useEffect, useState } from 'react'
import { NavLink, Outlet, Link } from 'react-router-dom'
import { House, FileText, HeartPulse, Pill, MessageSquare, UserRound, History, Users, ShieldCheck, LogOut, Stethoscope, ScrollText, UserCog } from 'lucide-react'
import { useAuth } from '../auth.jsx'
import { api } from '../api.js'
import { initials } from './ui.jsx'

const NAV = {
  patient: [
    ['/', 'Home', House, true], ['/records', 'Records', FileText], ['/vitals', 'Vitals', HeartPulse],
    ['/prescriptions', 'Prescriptions', Pill], ['/messages', 'Messages', MessageSquare],
    ['/activity', 'Activity', History], ['/profile', 'Profile', UserRound],
  ],
  doctor: [
    ['/', 'Home', Stethoscope, true], ['/patients', 'Patients', Users], ['/prescriptions', 'Prescriptions', Pill],
    ['/messages', 'Messages', MessageSquare], ['/activity', 'Activity', History], ['/profile', 'Profile', UserRound],
  ],
  admin: [
    ['/', 'Overview', House, true], ['/admin/users', 'Users', UserCog], ['/admin/audit', 'Audit log', ScrollText], ['/profile', 'Security', ShieldCheck],
  ],
}

export const Brand = ({ to = '/' }) => (
  <Link to={to} className="brand">
    <span className="brand-mark"><ShieldCheck size={19} /></span>HealthVault
  </Link>
)

export default function Layout() {
  const { user, logout } = useAuth()
  const [unread, setUnread] = useState(0)

  useEffect(() => {
    if (user.role === 'admin') return
    const load = () => api.get('/messages?box=inbox').then(m => setUnread(m.filter(x => !x.read_at).length)).catch(() => {})
    load()
    window.addEventListener('hv:messages', load)
    const t = setInterval(load, 60000)
    return () => { window.removeEventListener('hv:messages', load); clearInterval(t) }
  }, [user.role])

  return (
    <div className="app">
      <header className="topbar">
        <Brand />
        <button className="icon-btn" onClick={logout} aria-label="Sign out"><LogOut size={19} /></button>
      </header>
      <aside className="sidebar">
        <Brand />
        <nav className="nav" aria-label="Main">
          {NAV[user.role].map(([to, label, Icon, end]) => (
            <NavLink key={to} to={to} end={end}>
              <Icon size={19} strokeWidth={1.8} />{label}
              {label === 'Messages' && unread > 0 && <span className="count">{unread}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="me">
          <div className="avatar">{initials(user.name)}</div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="me-name">{user.name}</div>
            <div className="me-role">{user.role}</div>
          </div>
          <button className="icon-btn" onClick={logout} aria-label="Sign out" title="Sign out"><LogOut size={18} /></button>
        </div>
      </aside>
      <main className="main"><Outlet /></main>
    </div>
  )
}
