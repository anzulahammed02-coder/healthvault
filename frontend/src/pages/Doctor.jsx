import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Download, Eye, FileText, Plus, TriangleAlert, Users } from 'lucide-react'
import { useAuth } from '../auth.jsx'
import { api } from '../api.js'
import { Badge, Empty, ErrorNote, Field, FileIco, Loading, PageHead, RecordPreview, ageOf, catTone, fileUrl, fmtDate, fmtSize, timeAgo, useLoad, useToast, initials } from '../components/ui.jsx'
import { RxCard, RxForm } from './Prescriptions.jsx'
import { KindTabs, VITAL_META, VitalsChart, band, fmtVital } from './Vitals.jsx'

export function DoctorHome() {
  const { user } = useAuth()
  const { data: d, loading, error } = useLoad(() => api.get('/dashboard'))
  if (loading) return <Loading />
  if (error) return <ErrorNote msg={error} />
  return (
    <>
      <PageHead title={`Welcome, ${user.name}`} sub={user.specialty} />
      <p className="summary-line">
        <b>{d.patients}</b> {d.patients === 1 ? 'patient has' : 'patients have'} shared <b>{d.records}</b> {d.records === 1 ? 'record' : 'records'} with you
        · <b>{d.prescriptions}</b> prescriptions issued
        {d.unread > 0 && <> · <Link to="/messages"><b>{d.unread}</b> unread {d.unread === 1 ? 'message' : 'messages'}</Link></>}
      </p>
      <section className="card">
        <h2>Recently shared with you <Link to="/patients" className="btn btn-ghost btn-sm">All patients</Link></h2>
        {d.recent.length === 0
          ? <Empty icon={Users} title="No shared records yet" text="Patients choose which records to share with you. Once they do, they appear here, and access ends when they remove it or it expires." />
          : d.recent.map((r, i) => (
            <div className="item" key={i}>
              <div className="avatar">{initials(r.patient)}</div>
              <div className="item-main"><div className="item-title">{r.title}</div><div className="item-sub"><Badge tone={catTone(r.category)}>{r.category}</Badge>from {r.patient} · {timeAgo(r.created_at)}</div></div>
              <Link to={`/patients/${r.patient_id}`} className="btn btn-ghost btn-sm">Open patient</Link>
            </div>))}
      </section>
    </>
  )
}

export function Patients() {
  const { data, loading, error } = useLoad(() => api.get('/doctor/patients'))
  return (
    <>
      <PageHead title="Patients" sub="Patients who currently share records with you." />
      <section className="card">
        {loading ? <Loading /> : error ? <ErrorNote msg={error} /> : data.length === 0
          ? <Empty icon={Users} title="No patients yet" text="You'll see a patient here once they share a record with you." />
          : <div className="scroll-x"><table className="table">
            <thead><tr><th>Patient</th><th>Age</th><th>Blood group</th><th>Shared with you</th><th>Last shared</th><th></th></tr></thead>
            <tbody>{data.map(p => (
              <tr key={p.id}>
                <td><div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><div className="avatar">{initials(p.name)}</div><b>{p.name}</b></div></td>
                <td>{ageOf(p.dob) ?? '—'}</td><td>{p.blood_group || '—'}</td><td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{p.shared_records > 0 && <Badge tone="teal">{p.shared_records} {p.shared_records === 1 ? 'record' : 'records'}</Badge>}{p.vitals_shared ? <Badge tone="blue">Vitals</Badge> : null}</td><td>{timeAgo(p.last_shared)}</td>
                <td style={{ textAlign: 'right' }}><Link className="btn btn-ghost btn-sm" to={`/patients/${p.id}`}>Open</Link></td>
              </tr>))}</tbody>
          </table></div>}
      </section>
    </>
  )
}

export function PatientDetail() {
  const { id } = useParams()
  const { data, loading, error, reload } = useLoad(() => api.get(`/doctor/patients/${id}`), [id])
  const [tab, setTab] = useState('records')
  const [preview, setPreview] = useState(null)
  const [note, setNote] = useState(''), [vis, setVis] = useState(true), [nErr, setNErr] = useState('')
  const [rxOpen, setRxOpen] = useState(false)
  const toast = useToast()

  if (loading) return <Loading />
  if (error) return <><Link to="/patients" className="btn btn-ghost btn-sm" style={{ marginBottom: 16 }}><ArrowLeft size={15} />Patients</Link><ErrorNote msg={error} /></>
  const { patient: p, records, notes, prescriptions } = data

  const addNote = async e => {
    e.preventDefault(); setNErr('')
    try { await api.post('/doctor/notes', { patient_id: p.id, content: note, visible_to_patient: vis }); setNote(''); toast('Note saved'); reload() } catch (x) { setNErr(x.message) }
  }

  return (
    <>
      <Link to="/patients" className="btn btn-ghost btn-sm" style={{ marginBottom: 16 }}><ArrowLeft size={15} />Patients</Link>
      <PageHead title={p.name} sub={[ageOf(p.dob) != null && `${ageOf(p.dob)} years`, p.blood_group && `Blood group ${p.blood_group}`, p.conditions].filter(Boolean).join(' · ')}>
        <button className="btn btn-primary" onClick={() => setRxOpen(true)}><Plus size={17} />New prescription</button>
      </PageHead>
      {p.allergies && <div className="notice error"><TriangleAlert size={18} /><span><b>Allergies:</b> {p.allergies}</span></div>}

      <div className="tabs" role="tablist">
        {[['records', `Shared records (${records.length})`], ['notes', `Notes (${notes.length})`], ['vitals', 'Vitals'], ['rx', `Prescriptions (${prescriptions.length})`]].map(([k, l]) =>
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}
      </div>

      {tab === 'records' && <section className="card">
        <p className="muted" style={{ marginBottom: 8, fontSize: 13.5 }}>Each time you open a record, the patient can see it in their activity log.</p>
        {records.length === 0 && <p className="muted">This patient isn't sharing any records with you right now.</p>}
        {records.map(r => (
          <div className="item" key={r.id}>
            <FileIco mime={r.mime} />
            <div className="item-main"><div className="item-title">{r.title}</div>
              <div className="item-sub"><Badge tone={catTone(r.category)}>{r.category}</Badge>{fmtDate(r.record_date || r.created_at)} · {fmtSize(r.size)} · {r.expires_at ? `access until ${fmtDate(r.expires_at)}` : 'no expiry'}</div></div>
            <button className="icon-btn" aria-label={`Preview ${r.title}`} onClick={() => setPreview(r)}><Eye size={18} /></button>
            <a className="icon-btn" aria-label={`Download ${r.title}`} href={fileUrl(r.id)}><Download size={18} /></a>
          </div>))}
      </section>}

      {tab === 'notes' && <div className="grid-2">
        <section className="card"><h2>Clinical notes</h2>
          {notes.length === 0 ? <Empty icon={FileText} title="No notes yet" /> : notes.map(n => (
            <div className="item" key={n.id} style={{ alignItems: 'flex-start' }}>
              <div className="item-main"><div style={{ whiteSpace: 'pre-wrap' }}>{n.content}</div>
                <div className="item-sub">{fmtDate(n.created_at, true)} · {n.visible_to_patient ? <Badge tone="teal">Visible to patient</Badge> : <Badge>Private</Badge>}</div></div>
            </div>))}
        </section>
        <form className="card" onSubmit={addNote}><h2>Add a note</h2>
          <Field label="Note"><textarea rows={5} value={note} maxLength={3000} onChange={e => setNote(e.target.value)} required /></Field>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 14 }}><input type="checkbox" checked={vis} onChange={e => setVis(e.target.checked)} />Let the patient see this note</label>
          <ErrorNote msg={nErr} /><button className="btn btn-primary">Save note</button>
        </form>
      </div>}

      {tab === 'vitals' && <DoctorVitals pid={p.id} shared={data.vitals_shared} />}

      {tab === 'rx' && (prescriptions.length === 0
        ? <section className="card"><Empty icon={FileText} title="No prescriptions for this patient" action={<button className="btn btn-primary" onClick={() => setRxOpen(true)}>New prescription</button>} /></section>
        : <div className="stack">{prescriptions.map(r => <RxCard key={r.id} rx={{ ...r, medications: JSON.parse(r.medications), patient: p.name }} who="doctor" />)}</div>)}

      {preview && <RecordPreview rec={preview} onClose={() => setPreview(null)} />}
      {rxOpen && <RxForm patients={[p]} patientId={p.id} onClose={() => setRxOpen(false)} onDone={() => { setRxOpen(false); toast('Prescription issued'); setTab('rx'); reload() }} />}
    </>
  )
}

function DoctorVitals({ pid, shared }) {
  const [kind, setKind] = useState('bp')
  const { data, loading, error } = useLoad(() => shared ? api.get(`/doctor/patients/${pid}/vitals?days=365`) : Promise.resolve([]), [pid, shared])
  if (!shared) return <section className="card"><Empty icon={Users} title="Vitals aren't shared" text="This patient hasn't shared their vitals with you, or the access has ended. Records they share don't include vitals." /></section>
  if (loading) return <Loading />
  if (error) return <ErrorNote msg={error} />
  const rows = data.filter(v => v.kind === kind)
  const last = rows[rows.length - 1]
  return (
    <>
      <p className="muted" style={{ marginBottom: 12, fontSize: 13.5 }}>Read-only. The patient can see in their activity log that you viewed their vitals.</p>
      <KindTabs kind={kind} setKind={setKind} />
      <div className="grid-2">
        <section className="card">
          <h2>{VITAL_META[kind].label}{last && band(last) && <Badge tone={band(last)[1]}>{band(last)[0]} · latest</Badge>}</h2>
          <VitalsChart kind={kind} rows={rows} />
        </section>
        <section className="card">
          <h2>Readings</h2>
          {rows.length === 0 ? <p className="muted">No {VITAL_META[kind].label.toLowerCase()} readings logged.</p> : (
            <div className="list" style={{ maxHeight: 340, overflow: 'auto' }}>
              {[...rows].reverse().slice(0, 40).map(v => (
                <div className="item" key={v.id}><div className="item-main"><div className="item-title">{fmtVital(v)} <span className="muted" style={{ fontWeight: 500 }}>{v.unit}</span></div>
                  <div className="item-sub">{fmtDate(v.measured_at, true)}{v.note && ` · ${v.note}`}</div></div></div>))}
            </div>)}
        </section>
      </div>
    </>
  )
}
