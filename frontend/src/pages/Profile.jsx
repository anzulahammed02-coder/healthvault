import { useState } from 'react'
import { useAuth } from '../auth.jsx'
import { api } from '../api.js'
import { Confirm, ErrorNote, Field, PageHead, useToast } from '../components/ui.jsx'

const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']

export default function Profile() {
  const { user, refresh, logout } = useAuth()
  const toast = useToast()
  const patient = user.role === 'patient'
  const [f, setF] = useState(() => Object.fromEntries(['name', 'phone', 'dob', 'blood_group', 'allergies', 'conditions', 'emergency_name', 'emergency_phone', 'specialty'].map(k => [k, user[k] || ''])))
  const [pw, setPw] = useState({ current: '', new: '' })
  const [err, setErr] = useState(''), [pwErr, setPwErr] = useState('')
  const [del, setDel] = useState(false), [delPw, setDelPw] = useState(''), [delErr, setDelErr] = useState('')
  const set = k => e => setF(s => ({ ...s, [k]: e.target.value }))

  const save = async e => {
    e.preventDefault(); setErr('')
    try {
      const body = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v === '' ? null : v])); body.name = f.name
      await api.put('/profile', body); await refresh(); toast('Profile saved')
    } catch (x) { setErr(x.message) }
  }
  const changePw = async e => {
    e.preventDefault(); setPwErr('')
    try { await api.post('/auth/change-password', pw); setPw({ current: '', new: '' }); toast('Password changed') } catch (x) { setPwErr(x.message) }
  }

  return (
    <>
      <PageHead title={user.role === 'admin' ? 'Security' : 'Profile'} sub={user.email} />
      <div className="stack" style={{ maxWidth: 760 }}>
        {user.role !== 'admin' && (
          <form className="card" onSubmit={save}>
            <h2>Personal details</h2>
            <div className="row">
              <Field label="Full name"><input value={f.name} onChange={set('name')} required /></Field>
              <Field label="Phone"><input value={f.phone} onChange={set('phone')} autoComplete="tel" /></Field>
            </div>
            {patient ? (
              <>
                <div className="row">
                  <Field label="Date of birth"><input type="date" value={f.dob} onChange={set('dob')} /></Field>
                  <Field label="Blood group"><select value={f.blood_group} onChange={set('blood_group')}><option value="">Not set</option>{BLOOD.map(b => <option key={b}>{b}</option>)}</select></Field>
                </div>
                <Field label="Allergies" hint="Shown on your emergency card and to doctors you share a record or your vitals with."><input value={f.allergies} onChange={set('allergies')} placeholder="e.g. Penicillin, peanuts" /></Field>
                <Field label="Ongoing conditions"><input value={f.conditions} onChange={set('conditions')} placeholder="e.g. Type 2 diabetes" /></Field>
                <div className="row">
                  <Field label="Emergency contact name"><input value={f.emergency_name} onChange={set('emergency_name')} /></Field>
                  <Field label="Emergency contact phone"><input value={f.emergency_phone} onChange={set('emergency_phone')} /></Field>
                </div>
              </>
            ) : <Field label="Specialty"><input value={f.specialty} onChange={set('specialty')} /></Field>}
            <ErrorNote msg={err} />
            <button className="btn btn-primary">Save changes</button>
          </form>)}

        <form className="card" onSubmit={changePw}>
          <h2>Change password</h2>
          <div className="row">
            <Field label="Current password"><input type="password" autoComplete="current-password" value={pw.current} onChange={e => setPw({ ...pw, current: e.target.value })} required /></Field>
            <Field label="New password" hint="At least 8 characters, with a letter and a number."><input type="password" autoComplete="new-password" value={pw.new} onChange={e => setPw({ ...pw, new: e.target.value })} required /></Field>
          </div>
          <ErrorNote msg={pwErr} />
          <button className="btn btn-ghost">Update password</button>
        </form>

        {user.role !== 'admin' && (
          <section className="card danger-zone">
            <h2>Delete account</h2>
            <p className="muted" style={{ marginBottom: 14 }}>{patient ? 'This permanently deletes your profile, every record, vitals, and messages.' : 'This permanently deletes your account and prescriptions you issued.'} It can't be undone.</p>
            <button className="btn btn-danger" onClick={() => setDel(true)}>Delete my account</button>
          </section>)}
      </div>

      {del && (
        <Confirm title="Delete your account?" danger action="Delete permanently" onClose={() => setDel(false)}
          text={<><span>Enter your password to confirm.</span><input type="password" style={{ marginTop: 12 }} value={delPw} onChange={e => setDelPw(e.target.value)} aria-label="Password" /><span style={{ color: 'var(--red)', display: 'block', marginTop: 8 }}>{delErr}</span></>}
          onConfirm={async () => { try { await api.del(`/account?password=${encodeURIComponent(delPw)}`); await logout() } catch (x) { setDelErr(x.message) } }} />)}
    </>
  )
}
