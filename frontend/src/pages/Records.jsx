import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Download, Eye, FileText, Pencil, Search, Share2, Trash2, Upload, UploadCloud, Users, X } from 'lucide-react'
import { api } from '../api.js'
import { Badge, Confirm, Empty, ErrorNote, Field, FileIco, Loading, Modal, PageHead, RecordPreview, Spinner, catTone, fileUrl, fmtDate, fmtSize, useLoad, useToast } from '../components/ui.jsx'

function UploadModal({ cats, onClose, onDone }) {
  const [file, setFile] = useState(null), [over, setOver] = useState(false)
  const [f, setF] = useState({ title: '', category: 'Lab results', record_date: '', notes: '' })
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const input = useRef()
  const pick = x => { if (!x) return; setFile(x); setF(s => ({ ...s, title: s.title || x.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') })) }
  const submit = async e => {
    e.preventDefault(); setErr('')
    if (!file) return setErr('Choose a file to upload.')
    if (file.size > 15 * 1024 * 1024) return setErr('That file is larger than 15 MB.')
    setBusy(true)
    try {
      const fd = new FormData(); fd.append('file', file); Object.entries(f).forEach(([k, v]) => fd.append(k, v))
      await api.upload('/records', fd); onDone()
    } catch (x) { setErr(x.message); setBusy(false) }
  }
  return (
    <Modal title="Add a record" onClose={onClose}>
      <form onSubmit={submit}>
        <div className={`drop ${over ? 'over' : ''} ${file ? 'has' : ''}`} tabIndex={0} role="button" aria-label="Choose a file"
          onClick={() => input.current.click()} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && input.current.click()}
          onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
          onDrop={e => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files[0]) }}>
          <input ref={input} type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx" onChange={e => pick(e.target.files[0])} />
          <UploadCloud size={28} strokeWidth={1.6} style={{ color: 'var(--teal)' }} />
          <div style={{ fontWeight: 600, marginTop: 6 }}>{file ? file.name : 'Drop a file here, or click to browse'}</div>
          <div className="muted" style={{ fontSize: 13 }}>{file ? fmtSize(file.size) : 'PDF, JPG, PNG, WEBP, DOC, DOCX or TXT · up to 15 MB'}</div>
        </div>
        <Field label="Title"><input value={f.title} maxLength={120} onChange={e => setF({ ...f, title: e.target.value })} required /></Field>
        <div className="row">
          <Field label="Category"><select value={f.category} onChange={e => setF({ ...f, category: e.target.value })}>{cats.map(c => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Date of report"><input type="date" max={new Date().toISOString().slice(0, 10)} value={f.record_date} onChange={e => setF({ ...f, record_date: e.target.value })} /></Field>
        </div>
        <Field label="Notes (optional)"><textarea rows={2} maxLength={1000} value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} /></Field>
        <ErrorNote msg={err} />
        <div className="modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? <><Spinner /> Encrypting…</> : <><Upload size={17} />Save to vault</>}</button>
        </div>
      </form>
    </Modal>
  )
}

function ShareModal({ rec, onClose, onChange }) {
  const doctors = useLoad(() => api.get('/doctors'))
  const shares = useLoad(() => api.get(`/records/${rec.id}/shares`), [rec.id])
  const [doc, setDoc] = useState(''), [days, setDays] = useState('30'), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const toast = useToast()
  const add = async e => {
    e.preventDefault(); setErr(''); setBusy(true)
    try { await api.post(`/records/${rec.id}/shares`, { doctor_id: +doc, expires_days: days ? +days : null }); toast('Shared'); setDoc(''); shares.reload(); onChange() }
    catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  const revoke = async id => { await api.del(`/shares/${id}`); toast('Access removed'); shares.reload(); onChange() }
  const taken = new Set((shares.data || []).map(s => s.doctor_id))
  return (
    <Modal title={`Share “${rec.title}”`} onClose={onClose}>
      <form onSubmit={add}>
        <Field label="Doctor">
          <select value={doc} onChange={e => setDoc(e.target.value)} required>
            <option value="">Choose a doctor…</option>
            {(doctors.data || []).filter(d => !taken.has(d.id)).map(d => <option key={d.id} value={d.id}>{d.name} — {d.specialty}</option>)}
          </select>
        </Field>
        <Field label="Access lasts" hint="They can view and download this one record until it expires. You can remove access any time.">
          <select value={days} onChange={e => setDays(e.target.value)}>
            <option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option><option value="">Until I remove it</option>
          </select>
        </Field>
        <ErrorNote msg={err} />
        <button className="btn btn-primary" disabled={busy || !doc}><Share2 size={17} />Share record</button>
      </form>
      <h3 style={{ fontSize: 15, margin: '24px 0 4px' }}>Who has access</h3>
      {shares.loading ? <Loading /> : !shares.data?.length ? <p className="muted">Only you can see this record.</p> :
        shares.data.map(s => (
          <div className="item" key={s.id}>
            <div className="item-main"><div className="item-title">{s.doctor}</div>
              <div className="item-sub">{s.specialty} · {s.expires_at ? `until ${fmtDate(s.expires_at)}` : 'no expiry'}</div></div>
            <button className="btn btn-danger btn-sm" onClick={() => revoke(s.id)}><X size={14} />Remove</button>
          </div>))}
    </Modal>
  )
}

function EditModal({ rec, cats, onClose, onDone }) {
  const [f, setF] = useState({ title: rec.title, category: rec.category, notes: rec.notes || '' })
  const [err, setErr] = useState('')
  const save = async e => { e.preventDefault(); try { await api.put(`/records/${rec.id}`, f); onDone() } catch (x) { setErr(x.message) } }
  return (
    <Modal title="Edit record" onClose={onClose}>
      <form onSubmit={save}>
        <Field label="Title"><input value={f.title} onChange={e => setF({ ...f, title: e.target.value })} required /></Field>
        <Field label="Category"><select value={f.category} onChange={e => setF({ ...f, category: e.target.value })}>{cats.map(c => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Notes"><textarea value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} /></Field>
        <ErrorNote msg={err} />
        <div className="modal-foot"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary">Save changes</button></div>
      </form>
    </Modal>
  )
}

export default function Records() {
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(''), [cat, setCat] = useState('')
  const [dq, setDq] = useState('')
  const [modal, setModal] = useState(params.get('upload') ? { type: 'upload' } : null)
  const cats = useLoad(() => api.get('/categories'))
  const { data, loading, error, reload } = useLoad(() => api.get(`/records?q=${encodeURIComponent(dq)}&category=${encodeURIComponent(cat)}`), [dq, cat])
  const toast = useToast()
  useEffect(() => { const t = setTimeout(() => setDq(q), 250); return () => clearTimeout(t) }, [q])
  useEffect(() => { if (params.get('upload')) setParams({}, { replace: true }) }, []) // eslint-disable-line
  const close = () => setModal(null)
  const filtered = dq || cat

  return (
    <>
      <PageHead title="Records" sub="Everything stored here is encrypted. Only you can open it unless you share it.">
        <button className="btn btn-primary" onClick={() => setModal({ type: 'upload' })}><Upload size={17} />Add a record</button>
      </PageHead>

      <div className="toolbar">
        <div className="grow"><Search size={17} /><input type="search" placeholder="Search by title or notes" value={q} onChange={e => setQ(e.target.value)} aria-label="Search records" /></div>
        <select value={cat} onChange={e => setCat(e.target.value)} aria-label="Filter by category"><option value="">All categories</option>{(cats.data || []).map(c => <option key={c}>{c}</option>)}</select>
      </div>

      <section className="card" style={{ padding: '8px 22px' }}>
        {loading ? <Loading /> : error ? <ErrorNote msg={error} /> : data.length === 0 ? (
          filtered ? <Empty icon={Search} title="No matching records" text="Try a different search or category." />
            : <Empty icon={FileText} title="No records yet" text="Add lab reports, scans, prescriptions and vaccination cards." action={<button className="btn btn-primary" onClick={() => setModal({ type: 'upload' })}>Add your first record</button>} />
        ) : <div className="list">{data.map(r => (
          <div className="item" key={r.id} style={{ padding: '15px 0' }}>
            <FileIco mime={r.mime} />
            <div className="item-main">
              <div className="item-title">{r.title}</div>
              <div className="item-sub">
                <Badge tone={catTone(r.category)}>{r.category}</Badge>
                {fmtDate(r.record_date || r.created_at)} · {fmtSize(r.size)}
                {r.share_count > 0 && <Badge tone="teal"><Users size={12} />Shared with {r.share_count}</Badge>}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 2 }}>
              <button className="icon-btn" title="Preview" aria-label={`Preview ${r.title}`} onClick={() => setModal({ type: 'preview', r })}><Eye size={18} /></button>
              <a className="icon-btn" title="Download" aria-label={`Download ${r.title}`} href={fileUrl(r.id)}><Download size={18} /></a>
              <button className="icon-btn" title="Share with a doctor" aria-label={`Share ${r.title}`} onClick={() => setModal({ type: 'share', r })}><Share2 size={18} /></button>
              <button className="icon-btn" title="Edit" aria-label={`Edit ${r.title}`} onClick={() => setModal({ type: 'edit', r })}><Pencil size={17} /></button>
              <button className="icon-btn danger" title="Delete" aria-label={`Delete ${r.title}`} onClick={() => setModal({ type: 'delete', r })}><Trash2 size={17} /></button>
            </div>
          </div>))}</div>}
      </section>

      {modal?.type === 'upload' && <UploadModal cats={cats.data || []} onClose={close} onDone={() => { close(); toast('Record saved and encrypted'); reload() }} />}
      {modal?.type === 'preview' && <RecordPreview rec={modal.r} onClose={close} />}
      {modal?.type === 'share' && <ShareModal rec={modal.r} onClose={() => { close(); reload() }} onChange={reload} />}
      {modal?.type === 'edit' && <EditModal rec={modal.r} cats={cats.data || []} onClose={close} onDone={() => { close(); toast('Changes saved'); reload() }} />}
      {modal?.type === 'delete' && <Confirm title="Delete this record?" danger action="Delete record"
        text={`“${modal.r.title}” will be permanently deleted, and any doctor who had access will lose it. This can't be undone.`}
        onClose={close} onConfirm={async () => { await api.del(`/records/${modal.r.id}`); close(); toast('Record deleted'); reload() }} />}
    </>
  )
}
