import { HeartPulse, Mail, Download, Eye, FileUp, KeyRound, LogIn, Share2, ShieldAlert, Stethoscope, Trash2, UserRound, Undo2, Pill, History } from 'lucide-react'
import { useAuth } from '../auth.jsx'
import { api } from '../api.js'
import { Empty, ErrorNote, Loading, PageHead, fmtDate, useLoad } from '../components/ui.jsx'

const MAP = {
  LOGIN: [LogIn, 'Signed in'], LOGIN_FAILED: [ShieldAlert, 'Failed sign-in attempt', 'alert'], REGISTER: [UserRound, 'Account created'],
  UPLOAD: [FileUp, 'Added a record', 'good'], VIEW: [Eye, 'Opened a record'], DOWNLOAD: [Download, 'Downloaded a record'],
  SHARE: [Share2, 'Shared', 'good'], REVOKE: [Undo2, 'Removed access'], DELETE: [Trash2, 'Deleted a record', 'alert'],
  SHARE_VITALS: [HeartPulse, 'Shared vitals', 'good'], REVOKE_VITALS: [Undo2, 'Removed vitals access'], VITALS_VIEW: [HeartPulse, 'Viewed vitals'],
  EMAIL_VERIFIED: [Mail, 'Email confirmed', 'good'], RESET_REQUESTED: [KeyRound, 'Password reset requested', 'alert'], PASSWORD_RESET: [KeyRound, 'Password reset', 'alert'],
  NOTE: [Stethoscope, 'Doctor note added'], PRESCRIPTION: [Pill, 'Prescription issued'], PASSWORD: [KeyRound, 'Password changed'], PROFILE: [UserRound, 'Profile updated'],
}

export default function Activity() {
  const { user } = useAuth()
  const { data, loading, error } = useLoad(() => api.get('/activity'))
  return (
    <>
      <PageHead title="Activity" sub={user.role === 'patient' ? 'Everything that touched your data — including when doctors opened shared records.' : 'Your recent actions.'} />
      <section className="card timeline">
        {loading ? <Loading /> : error ? <ErrorNote msg={error} /> : data.length === 0 ? <Empty icon={History} title="No activity yet" /> : data.map(a => {
          const [Icon, label, tone] = MAP[a.action] || [History, a.action]
          const byOther = a.actor && a.actor !== user.name
          return (
            <div className="item" key={a.id}>
              <div className={`ico ${tone || ''}`}><Icon size={16} /></div>
              <div className="item-main">
                <div className="item-title" style={{ whiteSpace: 'normal' }}>{byOther ? `${a.actor}: ` : ''}{label}{a.detail ? <span style={{ fontWeight: 400 }}> — {a.detail}</span> : null}</div>
                <div className="item-sub">{fmtDate(a.created_at, true)}</div>
              </div>
            </div>)
        })}
      </section>
    </>
  )
}
