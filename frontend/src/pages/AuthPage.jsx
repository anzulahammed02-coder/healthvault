import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Lock, Mail, Share2, ScrollText } from 'lucide-react'
import { useAuth } from '../auth.jsx'
import { api } from '../api.js'
import { Brand } from '../components/Layout.jsx'
import { ErrorNote, Field, Spinner, useToast } from '../components/ui.jsx'

export function AuthShell({ children }) {
  return (
    <div className="auth">
      <section className="auth-aside">
        <Brand to="/login" />
        <div>
          <h1>All your medical records in one private place.</h1>
          <ul>
            <li><Lock size={18} /><span><b>Encrypted at rest</b>Every file is stored with AES-256-GCM encryption.</span></li>
            <li><Share2 size={18} /><span><b>You decide who sees what</b>Share a record, or your vitals, with one doctor for as long as you choose, and take it back any time.</span></li>
            <li><ScrollText size={18} /><span><b>Every access is recorded</b>See exactly when something was opened and by whom.</span></li>
          </ul>
        </div>
        <span style={{ color: '#8DB9B5', fontSize: 13, position: 'relative' }}>For storing and sharing records. Not for emergencies — call your local emergency number.</span>
      </section>
      <section className="auth-main">{children}</section>
    </div>
  )
}

export function CheckEmail({ email, role }) {
  const toast = useToast()
  const [sent, setSent] = useState(false)
  const resend = async () => {
    try { await api.post('/auth/resend-verification', { email }); setSent(true); toast('If that address needs confirming, a new link is on its way') }
    catch (x) { toast(x.message, 'error') }
  }
  return (
    <div className="auth-form">
      <div className="state-icon"><Mail size={26} /></div>
      <h2>Check your email</h2>
      <p className="sub">We sent a confirmation link to <b>{email}</b>. It works once and expires in 24 hours.{role === 'doctor' && ' After you confirm, an administrator also needs to verify your medical licence before you can sign in.'}</p>
      <button className="btn btn-ghost" style={{ width: '100%' }} onClick={resend} disabled={sent}>{sent ? 'Link sent' : 'Send the link again'}</button>
      <p className="auth-switch"><Link to="/login">Back to sign in</Link></p>
    </div>
  )
}

export default function AuthPage({ mode }) {
  const register = mode === 'register'
  const { login } = useAuth()
  const nav = useNavigate()
  const [f, setF] = useState({ name: '', email: '', password: '', role: 'patient', specialty: '', license_no: '' })
  const [err, setErr] = useState(''), [unverified, setUnverified] = useState(false), [busy, setBusy] = useState(false), [done, setDone] = useState(false)
  const set = k => e => setF(s => ({ ...s, [k]: e.target.value }))

  const submit = async e => {
    e.preventDefault(); setErr(''); setUnverified(false); setBusy(true)
    try {
      if (register) { await api.post('/auth/register', f); setDone(true) }
      else { await login(f.email, f.password); nav('/') }
    } catch (x) { setErr(x.message); setUnverified(x.code === 'email_unverified') } finally { setBusy(false) }
  }

  if (done) return <AuthShell><CheckEmail email={f.email} role={f.role} /></AuthShell>

  return (
    <AuthShell>
      <form className="auth-form" onSubmit={submit} noValidate>
        <h2>{register ? 'Create your account' : 'Welcome back'}</h2>
        <p className="sub">{register ? 'It takes a minute.' : 'Sign in to open your vault.'}</p>

        {register && (
          <div className="seg" role="group" aria-label="Account type" style={{ marginBottom: 18 }}>
            <button type="button" aria-pressed={f.role === 'patient'} onClick={() => setF(s => ({ ...s, role: 'patient' }))}>I'm a patient</button>
            <button type="button" aria-pressed={f.role === 'doctor'} onClick={() => setF(s => ({ ...s, role: 'doctor' }))}>I'm a doctor</button>
          </div>
        )}
        {register && <Field label="Full name"><input value={f.name} onChange={set('name')} autoComplete="name" required /></Field>}
        <Field label="Email"><input type="email" value={f.email} onChange={set('email')} autoComplete="email" required /></Field>
        <Field label="Password" hint={register ? 'At least 8 characters, with a letter and a number.' : undefined}>
          <input type="password" value={f.password} onChange={set('password')} autoComplete={register ? 'new-password' : 'current-password'} required />
        </Field>
        {!register && <Link className="forgot" to="/forgot-password">Forgot your password?</Link>}
        {register && f.role === 'doctor' && (
          <div className="row">
            <Field label="Specialty"><input value={f.specialty} onChange={set('specialty')} placeholder="Cardiologist" /></Field>
            <Field label="Licence number"><input value={f.license_no} onChange={set('license_no')} /></Field>
          </div>
        )}
        <ErrorNote msg={err} />
        {unverified && <ResendInline email={f.email} />}
        <button className="btn btn-primary" disabled={busy}>{busy ? <Spinner /> : register ? 'Create account' : 'Sign in'}</button>
        <p className="auth-switch">
          {register ? <>Already have an account? <Link to="/login">Sign in</Link></> : <>New here? <Link to="/register">Create an account</Link></>}
        </p>
      </form>
    </AuthShell>
  )
}

function ResendInline({ email }) {
  const toast = useToast()
  const [sent, setSent] = useState(false)
  return (
    <p style={{ margin: '-6px 0 14px' }}>
      <button type="button" className="link-btn" disabled={sent} onClick={async () => { try { await api.post('/auth/resend-verification', { email }); setSent(true); toast('A new confirmation link is on its way') } catch (x) { toast(x.message, 'error') } }}>
        {sent ? 'Link sent — check your inbox' : 'Send the confirmation link again'}
      </button>
    </p>
  )
}
