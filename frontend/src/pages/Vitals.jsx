import { useState } from 'react'
import { Trash2, Plus, HeartPulse, Share2, X } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api } from '../api.js'
import { Badge, Empty, ErrorNote, Field, Loading, PageHead, fmtDate, useLoad, useToast } from '../components/ui.jsx'

export const VITAL_META = {
  bp: { label: 'Blood pressure', unit: 'mmHg' },
  glucose: { label: 'Blood glucose', unit: 'mg/dL' },
  weight: { label: 'Weight', unit: 'kg' },
  heart_rate: { label: 'Heart rate', unit: 'bpm' },
  temperature: { label: 'Temperature', unit: '°C' },
  spo2: { label: 'Oxygen (SpO₂)', unit: '%' },
}
export const fmtVital = v => v.kind === 'bp' ? `${Math.round(v.value)}/${Math.round(v.value2)}` : String(Math.round(v.value * 10) / 10)

// Rough reference bands, shown as information only.
export function band(v) {
  if (v.kind === 'bp') return v.value >= 140 || v.value2 >= 90 ? ['High', 'red'] : v.value >= 130 || v.value2 >= 80 ? ['Raised', 'amber'] : v.value < 90 || v.value2 < 60 ? ['Low', 'amber'] : ['Normal', 'green']
  if (v.kind === 'glucose') return v.value > 180 ? ['High', 'red'] : v.value > 125 ? ['Raised', 'amber'] : v.value < 70 ? ['Low', 'red'] : ['In range', 'green']
  if (v.kind === 'spo2') return v.value < 92 ? ['Low', 'red'] : v.value < 95 ? ['Borderline', 'amber'] : ['Normal', 'green']
  if (v.kind === 'heart_rate') return v.value > 100 ? ['Fast', 'amber'] : v.value < 50 ? ['Slow', 'amber'] : ['Normal', 'green']
  if (v.kind === 'temperature') return v.value >= 38 ? ['Fever', 'red'] : ['Normal', 'green']
  return null
}

// Shared by the patient's own page and the doctor's read-only tab.
export function VitalsChart({ kind, rows }) {
  const chart = rows.map(v => ({ t: new Date(v.measured_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), a: v.value, b: v.value2 }))
  if (chart.length < 2) return <Empty icon={HeartPulse} title="Not enough readings yet" text="At least two readings are needed to show a trend." />
  return (
    <div className="chart-wrap" role="img" aria-label={`${VITAL_META[kind].label} trend`}>
      <ResponsiveContainer>
        <LineChart data={chart}>
          <CartesianGrid stroke="#EBF2F0" vertical={false} />
          <XAxis dataKey="t" tick={{ fontSize: 12, fill: '#62797A' }} tickLine={false} axisLine={{ stroke: '#DCE7E5' }} minTickGap={24} />
          <YAxis tick={{ fontSize: 12, fill: '#62797A' }} tickLine={false} axisLine={false} domain={['auto', 'auto']} width={44} />
          <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid #DCE7E5', fontSize: 13 }} />
          <Line type="monotone" dataKey="a" name={kind === 'bp' ? 'Systolic' : VITAL_META[kind].label} stroke="#0E7C7B" strokeWidth={2.4} dot={{ r: 3 }} isAnimationActive={false} />
          {kind === 'bp' && <Line type="monotone" dataKey="b" name="Diastolic" stroke="#2F6DB5" strokeWidth={2.4} dot={{ r: 3 }} isAnimationActive={false} />}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

export function KindTabs({ kind, setKind }) {
  return (
    <div className="tabs" role="tablist">
      {Object.entries(VITAL_META).map(([k, m]) => <button key={k} role="tab" aria-selected={kind === k} onClick={() => setKind(k)}>{m.label}</button>)}
    </div>
  )
}

function ShareVitals() {
  const doctors = useLoad(() => api.get('/doctors'))
  const shares = useLoad(() => api.get('/vitals/shares'))
  const [doc, setDoc] = useState(''), [days, setDays] = useState('30'), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const toast = useToast()
  const add = async e => {
    e.preventDefault(); setErr(''); setBusy(true)
    try { await api.post('/vitals/shares', { doctor_id: +doc, expires_days: days ? +days : null }); toast('Vitals shared'); setDoc(''); shares.reload() }
    catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  const revoke = async id => { await api.del(`/vitals/shares/${id}`); toast('Access removed'); shares.reload() }
  const taken = new Set((shares.data || []).map(s => s.doctor_id))
  return (
    <section className="card" style={{ marginTop: 20 }}>
      <h2><span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Share2 size={17} />Share your vitals with a doctor</span></h2>
      <p className="muted" style={{ marginBottom: 14, maxWidth: 640 }}>A doctor you choose can see all your logged readings (not your records) until the access expires. You can remove them at any time, and you'll see in Activity whenever they look.</p>
      <div className="grid-2" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)' }}>
        <form onSubmit={add}>
          <Field label="Doctor">
            <select value={doc} onChange={e => setDoc(e.target.value)} required>
              <option value="">Choose a doctor…</option>
              {(doctors.data || []).filter(d => !taken.has(d.id)).map(d => <option key={d.id} value={d.id}>{d.name} — {d.specialty}</option>)}
            </select>
          </Field>
          <Field label="Access lasts">
            <select value={days} onChange={e => setDays(e.target.value)}>
              <option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option><option value="">Until I remove it</option>
            </select>
          </Field>
          <ErrorNote msg={err} />
          <button className="btn btn-primary" disabled={busy || !doc}><Share2 size={17} />Share vitals</button>
        </form>
        <div>
          <h3 style={{ fontSize: 14.5, marginBottom: 4 }}>Who can see them now</h3>
          {shares.loading ? <Loading /> : !shares.data?.length ? <p className="muted">Nobody. Your vitals are private.</p> : shares.data.map(s => (
            <div className="item" key={s.id}>
              <div className="item-main"><div className="item-title">{s.doctor}</div>
                <div className="item-sub">{s.specialty} · {s.expires_at ? `until ${fmtDate(s.expires_at)}` : 'no expiry'}</div></div>
              <button className="btn btn-danger btn-sm" onClick={() => revoke(s.id)}><X size={14} />Remove</button>
            </div>))}
        </div>
      </div>
    </section>
  )
}

export default function Vitals() {
  const [kind, setKind] = useState('bp')
  const { data, loading, error, reload } = useLoad(() => api.get(`/vitals?kind=${kind}&days=365`), [kind])
  const [form, setForm] = useState({ value: '', value2: '', note: '' })
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const toast = useToast()

  const add = async e => {
    e.preventDefault(); setErr(''); setBusy(true)
    try {
      await api.post('/vitals', { kind, value: parseFloat(form.value), value2: kind === 'bp' ? parseFloat(form.value2) : null, note: form.note || null })
      setForm({ value: '', value2: '', note: '' }); toast('Reading saved'); reload()
    } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  const remove = async id => { await api.del(`/vitals/${id}`); toast('Reading deleted'); reload() }
  const last = data?.[data.length - 1]

  return (
    <>
      <PageHead title="Vitals" sub="Log readings at home and watch how they change over time." />
      <KindTabs kind={kind} setKind={setKind} />
      <div className="grid-2">
        <section className="card">
          <h2>{VITAL_META[kind].label}{last && band(last) && <Badge tone={band(last)[1]}>{band(last)[0]} · latest</Badge>}</h2>
          {loading ? <Loading /> : error ? <ErrorNote msg={error} /> : <VitalsChart kind={kind} rows={data} />}
          <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>Labels are general reference ranges, not a diagnosis. Talk to your doctor about your own targets.</p>
        </section>

        <div className="stack">
          <form className="card" onSubmit={add}>
            <h2>Add a reading</h2>
            {kind === 'bp' ? (
              <div className="row">
                <Field label="Systolic (top)"><input type="number" inputMode="decimal" value={form.value} onChange={e => setForm({ ...form, value: e.target.value })} required /></Field>
                <Field label="Diastolic (bottom)"><input type="number" inputMode="decimal" value={form.value2} onChange={e => setForm({ ...form, value2: e.target.value })} required /></Field>
              </div>
            ) : <Field label={`Value (${VITAL_META[kind].unit})`}><input type="number" step="any" inputMode="decimal" value={form.value} onChange={e => setForm({ ...form, value: e.target.value })} required /></Field>}
            <Field label="Note (optional)"><input value={form.note} maxLength={200} onChange={e => setForm({ ...form, note: e.target.value })} placeholder="e.g. after breakfast" /></Field>
            <ErrorNote msg={err} />
            <button className="btn btn-primary" disabled={busy}><Plus size={17} />Save reading</button>
          </form>
          <section className="card">
            <h2>History</h2>
            {data && data.length === 0 ? <p className="muted">No readings yet.</p> : (
              <div className="list" style={{ maxHeight: 300, overflow: 'auto' }}>
                {[...(data || [])].reverse().slice(0, 30).map(v => (
                  <div className="item" key={v.id}>
                    <div className="item-main"><div className="item-title">{fmtVital(v)} <span className="muted" style={{ fontWeight: 500 }}>{v.unit}</span></div>
                      <div className="item-sub">{fmtDate(v.measured_at, true)}{v.note && ` · ${v.note}`}</div></div>
                    <button className="icon-btn danger" onClick={() => remove(v.id)} aria-label="Delete reading"><Trash2 size={16} /></button>
                  </div>))}
              </div>)}
          </section>
        </div>
      </div>
      <ShareVitals />
    </>
  )
}
