import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CheckCircle2, Mail, TriangleAlert } from 'lucide-react'
import { api } from '../api.js'
import { ErrorNote, Field, Loading, Spinner } from '../components/ui.jsx'
import { AuthShell } from './AuthPage.jsx'

export function ForgotPassword() {
  const [email, setEmail] = useState(''), [sent, setSent] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const submit = async e => {
    e.preventDefault(); setErr(''); setBusy(true)
    try { await api.post('/auth/forgot-password', { email }); setSent(true) } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  return (
    <AuthShell>
      {sent ? (
        <div className="auth-form">
          <div className="state-icon"><Mail size={26} /></div>
          <h2>Check your email</h2>
          <p className="sub">If an account exists for <b>{email}</b>, we've sent a link to choose a new password. It works once and expires in 1 hour.</p>
          <Link className="btn btn-ghost" style={{ width: '100%' }} to="/login">Back to sign in</Link>
        </div>
      ) : (
        <form className="auth-form" onSubmit={submit}>
          <h2>Reset your password</h2>
          <p className="sub">Enter your email and we'll send you a link.</p>
          <Field label="Email"><input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" required autoFocus /></Field>
          <ErrorNote msg={err} />
          <button className="btn btn-primary" disabled={busy}>{busy ? <Spinner /> : 'Send reset link'}</button>
          <p className="auth-switch"><Link to="/login">Back to sign in</Link></p>
        </form>)}
    </AuthShell>
  )
}

function strength(pw) {
  let s = 0
  if (pw.length >= 8) s++
  if (pw.length >= 12) s++
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++
  return s
}

export function ResetPassword() {
  const [params] = useSearchParams()
  const token = params.get('token') || ''
  const [pw, setPw] = useState(''), [pw2, setPw2] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState(false)
  const s = strength(pw)
  const submit = async e => {
    e.preventDefault(); setErr('')
    if (pw !== pw2) return setErr("The two passwords don't match.")
    setBusy(true)
    try { await api.post('/auth/reset-password', { token, password: pw }); setDone(true) } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  if (!token) return <AuthShell><div className="auth-form"><div className="state-icon bad"><TriangleAlert size={26} /></div><h2>This link isn't valid</h2><p className="sub">Open the link from your email again, or request a new one.</p><Link className="btn btn-primary" to="/forgot-password">Request a new link</Link></div></AuthShell>
  return (
    <AuthShell>
      {done ? (
        <div className="auth-form">
          <div className="state-icon"><CheckCircle2 size={26} /></div>
          <h2>Password updated</h2>
          <p className="sub">You've been signed out everywhere. Sign in with your new password.</p>
          <Link className="btn btn-primary" to="/login">Sign in</Link>
        </div>
      ) : (
        <form className="auth-form" onSubmit={submit}>
          <h2>Choose a new password</h2>
          <p className="sub">At least 8 characters, with a letter and a number.</p>
          <Field label="New password"><input type="password" value={pw} onChange={e => setPw(e.target.value)} autoComplete="new-password" required autoFocus /></Field>
          <div className="pw-meter" aria-hidden="true"><i style={{ width: `${(s / 4) * 100}%`, background: s < 2 ? 'var(--red)' : s < 3 ? 'var(--amber)' : 'var(--green)' }} /></div>
          <Field label="Confirm new password"><input type="password" value={pw2} onChange={e => setPw2(e.target.value)} autoComplete="new-password" required /></Field>
          <ErrorNote msg={err} />
          {err.includes('expired') && <p style={{ margin: '-6px 0 14px' }}><Link to="/forgot-password">Request a new link</Link></p>}
          <button className="btn btn-primary" disabled={busy}>{busy ? <Spinner /> : 'Update password'}</button>
        </form>)}
    </AuthShell>
  )
}

export function VerifyEmail() {
  const [params] = useSearchParams()
  const token = params.get('token') || ''
  const [state, setState] = useState(token ? 'loading' : 'bad'), [role, setRole] = useState(''), [msg, setMsg] = useState('')
  const ran = useRef(false)   // links are single-use, so never submit twice (React dev mode runs effects twice)
  useEffect(() => {
    if (!token || ran.current) return
    ran.current = true
    api.post('/auth/verify-email', { token }).then(r => { setRole(r.role); setState('ok') }).catch(x => { setMsg(x.message); setState('bad') })
  }, [token])

  return (
    <AuthShell>
      {state === 'loading' && <Loading />}
      {state === 'ok' && (
        <div className="auth-form">
          <div className="state-icon"><CheckCircle2 size={26} /></div>
          <h2>Email confirmed</h2>
          <p className="sub">{role === 'doctor' ? 'Thanks. An administrator will verify your medical licence next. You can sign in once your account is approved.' : 'Your account is ready. Sign in to open your vault.'}</p>
          <Link className="btn btn-primary" to="/login">Go to sign in</Link>
        </div>)}
      {state === 'bad' && (
        <div className="auth-form">
          <div className="state-icon bad"><TriangleAlert size={26} /></div>
          <h2>This link didn't work</h2>
          <p className="sub">{msg || 'The link is missing or incomplete.'} Sign in with your email and password and we'll offer to send a fresh one.</p>
          <Link className="btn btn-primary" to="/login">Go to sign in</Link>
        </div>)}
    </AuthShell>
  )
}
