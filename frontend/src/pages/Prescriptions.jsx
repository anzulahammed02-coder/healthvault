import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Pill, Plus, Printer, Trash2 } from 'lucide-react'
import { api } from '../api.js'
import { Empty, ErrorNote, Field, Loading, Modal, PageHead, fmtDate, useLoad, useToast } from '../components/ui.jsx'

export function RxCard({ rx, who }) {
  const print = e => {
    const card = e.currentTarget.closest('.rx')
    card.classList.add('rx-printing'); document.body.classList.add('printing')
    window.print()
    setTimeout(() => { card.classList.remove('rx-printing'); document.body.classList.remove('printing') }, 300)
  }
  return (
    <article className="card rx">
      <div className="rx-head">
        <div><h3>{rx.diagnosis}</h3>
          <div className="muted">{who === 'doctor' ? `For ${rx.patient}` : `${rx.doctor}${rx.specialty ? `, ${rx.specialty}` : ''}`} · {fmtDate(rx.created_at)}</div>
          {who !== 'doctor' && rx.license_no && <div className="muted" style={{ fontSize: 13 }}>Licence {rx.license_no}</div>}
        </div>
        <button className="btn btn-ghost btn-sm no-print" onClick={print}><Printer size={15} />Print</button>
      </div>
      <div className="scroll-x">
        <table className="table">
          <thead><tr><th>Medicine</th><th>Dose</th><th>How often</th><th>For</th></tr></thead>
          <tbody>{rx.medications.map((m, i) => <tr key={i}><td><b>{m.name}</b></td><td>{m.dose}</td><td>{m.frequency}</td><td>{m.duration || '—'}</td></tr>)}</tbody>
        </table>
      </div>
      {rx.instructions && <p style={{ marginTop: 12 }}><b>Instructions: </b>{rx.instructions}</p>}
    </article>
  )
}

export function RxForm({ patients, patientId, onClose, onDone }) {
  const [pid, setPid] = useState(patientId || '')
  const [dx, setDx] = useState('')
  const [meds, setMeds] = useState([{ name: '', dose: '', frequency: '', duration: '' }])
  const [ins, setIns] = useState('')
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const upd = (i, k, v) => setMeds(m => m.map((x, j) => j === i ? { ...x, [k]: v } : x))
  const submit = async e => {
    e.preventDefault(); setErr(''); setBusy(true)
    try { await api.post('/prescriptions', { patient_id: +pid, diagnosis: dx, medications: meds, instructions: ins || null }); onDone() }
    catch (x) { setErr(x.message); setBusy(false) }
  }
  return (
    <Modal title="New prescription" onClose={onClose} wide>
      <form onSubmit={submit}>
        {!patientId && (
          <Field label="Patient" hint="You can prescribe to patients who have shared records with you or written to you.">
            <select value={pid} onChange={e => setPid(e.target.value)} required><option value="">Choose a patient…</option>{patients.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          </Field>)}
        <Field label="Diagnosis"><input value={dx} onChange={e => setDx(e.target.value)} maxLength={200} required /></Field>
        <div className="field"><span style={{ display: 'block', fontSize: 13.5, fontWeight: 600, color: 'var(--ink-2)', marginBottom: 5 }}>Medicines</span>
          {meds.map((m, i) => (
            <div className="med-row" key={i}>
              <input placeholder="Medicine" aria-label="Medicine" value={m.name} onChange={e => upd(i, 'name', e.target.value)} required />
              <input placeholder="Dose, e.g. 500 mg" aria-label="Dose" value={m.dose} onChange={e => upd(i, 'dose', e.target.value)} required />
              <input placeholder="e.g. Twice daily" aria-label="Frequency" value={m.frequency} onChange={e => upd(i, 'frequency', e.target.value)} required />
              <input placeholder="e.g. 7 days" aria-label="Duration" value={m.duration} onChange={e => upd(i, 'duration', e.target.value)} />
              <button type="button" className="icon-btn danger" aria-label="Remove medicine" disabled={meds.length === 1} onClick={() => setMeds(x => x.filter((_, j) => j !== i))}><Trash2 size={16} /></button>
            </div>))}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMeds([...meds, { name: '', dose: '', frequency: '', duration: '' }])}><Plus size={15} />Add medicine</button>
        </div>
        <Field label="Instructions for the patient"><textarea value={ins} onChange={e => setIns(e.target.value)} maxLength={1500} /></Field>
        <ErrorNote msg={err} />
        <div className="modal-foot"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}>Issue prescription</button></div>
      </form>
    </Modal>
  )
}

export function PatientRx() {
  const rx = useLoad(() => api.get('/prescriptions'))
  const notes = useLoad(() => api.get('/notes'))
  if (rx.loading) return <Loading />
  return (
    <>
      <PageHead title="Prescriptions" sub="Issued by your doctors. Print one to take to a pharmacy." />
      {rx.error && <ErrorNote msg={rx.error} />}
      {rx.data?.length === 0 ? <section className="card"><Empty icon={Pill} title="No prescriptions yet" text="When a doctor issues one, it shows up here." /></section>
        : <div className="stack">{rx.data?.map(r => <RxCard key={r.id} rx={r} />)}</div>}
      {notes.data?.length > 0 && (
        <section className="card" style={{ marginTop: 24 }}>
          <h2>Notes from your doctors</h2>
          {notes.data.map(n => <div className="item" key={n.id} style={{ alignItems: 'flex-start' }}><div className="item-main"><div style={{ whiteSpace: 'pre-wrap' }}>{n.content}</div><div className="item-sub">{n.doctor} · {fmtDate(n.created_at)}</div></div></div>)}
        </section>)}
    </>
  )
}

export function DoctorRx() {
  const rx = useLoad(() => api.get('/prescriptions'))
  const contacts = useLoad(() => api.get('/contacts'))
  const [open, setOpen] = useState(false)
  const toast = useToast()
  if (rx.loading) return <Loading />
  return (
    <>
      <PageHead title="Prescriptions" sub="Everything you've issued.">
        <button className="btn btn-primary" onClick={() => setOpen(true)}><Plus size={17} />New prescription</button>
      </PageHead>
      {rx.data?.length === 0 ? <section className="card"><Empty icon={Pill} title="Nothing issued yet" text={<>Open a patient from <Link to="/patients">Patients</Link> or start a prescription here.</>} /></section>
        : <div className="stack">{rx.data?.map(r => <RxCard key={r.id} rx={r} who="doctor" />)}</div>}
      {open && <RxForm patients={contacts.data || []} onClose={() => setOpen(false)} onDone={() => { setOpen(false); toast('Prescription issued'); rx.reload() }} />}
    </>
  )
}
