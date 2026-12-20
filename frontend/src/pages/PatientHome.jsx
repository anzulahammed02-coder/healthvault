import { Link } from 'react-router-dom'
import { Upload, Phone, TriangleAlert, FileText } from 'lucide-react'
import { useAuth } from '../auth.jsx'
import { api } from '../api.js'
import { Badge, Empty, FileIco, Loading, PageHead, catTone, fmtDate, fmtSize, useLoad, ErrorNote, ageOf } from '../components/ui.jsx'
import { VITAL_META, fmtVital } from './Vitals.jsx'

export default function PatientHome() {
  const { user } = useAuth()
  const { data: d, loading, error } = useLoad(() => api.get('/dashboard'))
  if (loading) return <Loading />
  if (error) return <ErrorNote msg={error} />
  const hour = new Date().getHours()
  const hello = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const incomplete = !user.blood_group || !user.emergency_phone
  const age = ageOf(user.dob)

  return (
    <>
      <PageHead title={`${hello}, ${user.name.split(' ')[0]}`}>
        <Link to="/records?upload=1" className="btn btn-primary"><Upload size={17} />Add a record</Link>
      </PageHead>

      <p className="summary-line">
        <b>{d.records}</b> {d.records === 1 ? 'record' : 'records'} in your vault
        {d.shared > 0 && <> · <b>{d.shared}</b> shared with <b>{d.doctors}</b> {d.doctors === 1 ? 'doctor' : 'doctors'}</>}
        {d.unread > 0 && <> · <Link to="/messages"><b>{d.unread}</b> unread {d.unread === 1 ? 'message' : 'messages'}</Link></>}
      </p>

      {incomplete && (
        <div className="notice warn"><TriangleAlert size={18} />
          <span>Your emergency card is incomplete. <Link to="/profile">Add your blood group and an emergency contact</Link> so it's useful when it matters.</span>
        </div>
      )}

      <div className="idcard" style={{ marginBottom: 24 }}>
        <div className="idcard-band">
          <small>Blood group</small>
          <div className="idcard-blood">{user.blood_group || '—'}</div>
        </div>
        <div className="idcard-body">
          <div className="name"><span>{user.name}</span><span className="muted" style={{ fontFamily: 'var(--font)', fontSize: 14, fontWeight: 500 }}>{age != null ? `${age} years` : ''}</span></div>
          <dl><dt>Allergies</dt><dd className={user.allergies ? 'alert' : ''}>{user.allergies || 'None recorded'}</dd></dl>
          <dl><dt>Conditions</dt><dd>{user.conditions || 'None recorded'}</dd></dl>
          <dl><dt>Emergency contact</dt><dd>{user.emergency_name ? <>{user.emergency_name}{user.emergency_phone && <> · <a href={`tel:${user.emergency_phone}`}><Phone size={13} style={{ verticalAlign: -1 }} /> {user.emergency_phone}</a></>}</> : 'Not set'}</dd></dl>
        </div>
      </div>

      <div className="grid-2">
        <div className="stack">
          <section className="card">
            <h2>Recent records <Link to="/records" className="btn btn-ghost btn-sm">See all</Link></h2>
            {d.recent.length === 0
              ? <Empty icon={FileText} title="Your vault is empty" text="Add a lab report, scan or prescription to get started." action={<Link to="/records?upload=1" className="btn btn-primary">Add your first record</Link>} />
              : <div className="list">{d.recent.map(r => (
                <div className="item" key={r.id}>
                  <FileIco mime={r.mime} />
                  <div className="item-main"><div className="item-title">{r.title}</div>
                    <div className="item-sub"><Badge tone={catTone(r.category)}>{r.category}</Badge>{fmtDate(r.created_at)} · {fmtSize(r.size)}</div></div>
                </div>))}</div>}
          </section>
        </div>

        <div className="stack">
          <section className="card">
            <h2>Latest vitals <Link to="/vitals" className="btn btn-ghost btn-sm">Log reading</Link></h2>
            {d.vitals.length === 0 ? <p className="muted">No readings yet. Track blood pressure, glucose, weight and more.</p> : (
              <div className="vital-tiles" style={{ gridTemplateColumns: '1fr 1fr' }}>
                {d.vitals.map(v => (
                  <div className="tile" key={v.id}>
                    <div className="k">{VITAL_META[v.kind].label}</div>
                    <div className="v">{fmtVital(v)}<small>{v.unit}</small></div>
                    <div className="muted" style={{ fontSize: 12.5 }}>{fmtDate(v.measured_at)}</div>
                  </div>))}
              </div>)}
          </section>
          <section className="card">
            <h2>From your doctors <Link to="/prescriptions" className="btn btn-ghost btn-sm">Open</Link></h2>
            {d.prescriptions.length === 0 ? <p className="muted">Prescriptions your doctors issue will appear here.</p> :
              d.prescriptions.map(p => (
                <div className="item" key={p.id}><div className="item-main"><div className="item-title">{p.diagnosis}</div>
                  <div className="item-sub">{p.doctor} · {fmtDate(p.created_at)}</div></div></div>))}
          </section>
        </div>
      </div>
    </>
  )
}
