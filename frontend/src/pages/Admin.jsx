import { useState } from 'react'
import { Check, ShieldAlert, X } from 'lucide-react'
import { api } from '../api.js'
import { Badge, Empty, ErrorNote, Loading, PageHead, fmtDate, fmtSize, useLoad, useToast } from '../components/ui.jsx'

export function AdminHome() {
  const { data: d, loading, error, reload } = useLoad(() => api.get('/dashboard'))
  const toast = useToast()
  if (loading) return <Loading />
  if (error) return <ErrorNote msg={error} />
  const act = async (u, status) => { await api.put(`/admin/users/${u.id}`, { status }); toast(status === 'active' ? `${u.name} approved` : `${u.name} rejected`); reload() }
  return (
    <>
      <PageHead title="Overview" sub="Administrators manage accounts. They can't open anyone's medical files." />
      <div className="vital-tiles" style={{ marginBottom: 24, gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))' }}>
        {[['Patients', d.patients], ['Verified doctors', d.doctors], ['Records stored', d.records], ['Storage used', fmtSize(d.storage)], ['Failed sign-ins (24 h)', d.failed_logins]].map(([k, v]) =>
          <div className="tile" key={k}><div className="k">{k}</div><div className="v">{v}</div></div>)}
      </div>
      <section className="card">
        <h2>Doctors awaiting verification {d.pending.length > 0 && <Badge tone="amber">{d.pending.length}</Badge>}</h2>
        {d.pending.length === 0 ? <Empty icon={Check} title="All caught up" text="New doctor registrations appear here for you to verify." /> : d.pending.map(u => (
          <div className="item" key={u.id}>
            <div className="item-main"><div className="item-title">{u.name}</div><div className="item-sub">{u.specialty} · Licence {u.license_no} · {u.email} · applied {fmtDate(u.created_at)}</div></div>
            <button className="btn btn-primary btn-sm" onClick={() => act(u, 'active')}><Check size={15} />Approve</button>
            <button className="btn btn-danger btn-sm" onClick={() => act(u, 'disabled')}><X size={15} />Reject</button>
          </div>))}
        <p className="muted" style={{ fontSize: 13, marginTop: 10 }}>Check the licence number against your medical council's register before approving.</p>
      </section>
    </>
  )
}

export function AdminUsers() {
  const [role, setRole] = useState('')
  const { data, loading, error, reload } = useLoad(() => api.get(`/admin/users?role=${role}`), [role])
  const toast = useToast()
  const set = async (u, status) => { await api.put(`/admin/users/${u.id}`, { status }); toast('Account updated'); reload() }
  const tone = { active: 'green', pending: 'amber', disabled: 'red' }
  return (
    <>
      <PageHead title="Users"><select value={role} onChange={e => setRole(e.target.value)} aria-label="Filter by role" style={{ width: 'auto' }}>
        <option value="">Everyone</option><option value="patient">Patients</option><option value="doctor">Doctors</option></select></PageHead>
      <section className="card">
        {loading ? <Loading /> : error ? <ErrorNote msg={error} /> : data.length === 0 ? <Empty icon={ShieldAlert} title="No users" /> :
          <div className="scroll-x"><table className="table">
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Joined</th><th></th></tr></thead>
            <tbody>{data.map(u => (
              <tr key={u.id}><td><b>{u.name}</b>{u.specialty && <div className="muted" style={{ fontSize: 13 }}>{u.specialty}</div>}</td><td>{u.email}</td>
                <td style={{ textTransform: 'capitalize' }}>{u.role}</td><td><Badge tone={tone[u.status]}>{u.status}</Badge>{!u.email_verified && <> <Badge tone="amber">email unconfirmed</Badge></>}</td><td>{fmtDate(u.created_at)}</td>
                <td style={{ textAlign: 'right' }}>
                  {u.status === 'disabled' || u.status === 'pending'
                    ? <button className="btn btn-ghost btn-sm" onClick={() => set(u, 'active')}>{u.status === 'pending' ? 'Approve' : 'Enable'}</button>
                    : <button className="btn btn-danger btn-sm" onClick={() => set(u, 'disabled')}>Disable</button>}
                </td></tr>))}</tbody>
          </table></div>}
      </section>
    </>
  )
}

export function AdminAudit() {
  const { data, loading, error } = useLoad(() => api.get('/admin/audit'))
  return (
    <>
      <PageHead title="Audit log" sub="The latest 300 security-relevant events across the system." />
      <section className="card">
        {loading ? <Loading /> : error ? <ErrorNote msg={error} /> :
          <div className="scroll-x"><table className="table">
            <thead><tr><th>When</th><th>Action</th><th>By</th><th>About</th><th>Detail</th><th>IP</th></tr></thead>
            <tbody>{data.map(a => (
              <tr key={a.id}><td style={{ whiteSpace: 'nowrap' }}>{fmtDate(a.created_at, true)}</td>
                <td><Badge tone={a.action === 'LOGIN_FAILED' ? 'red' : ''}>{a.action.replace('_', ' ').toLowerCase()}</Badge></td>
                <td>{a.actor || '—'}</td><td>{a.subject || '—'}</td><td className="muted">{a.detail}</td><td className="muted">{a.ip || '—'}</td></tr>))}</tbody>
          </table></div>}
      </section>
    </>
  )
}
