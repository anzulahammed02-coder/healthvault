import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { X, FileText, FileImage, File as FileIcon } from 'lucide-react'

// ── formatting ──
export const fmtDate = (s, withTime = false) => {
  if (!s) return '—'
  const d = new Date(s.length === 10 ? s + 'T00:00:00' : s)
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', ...(withTime ? { hour: 'numeric', minute: '2-digit' } : {}) })
}
export const timeAgo = s => {
  const m = Math.round((Date.now() - new Date(s)) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  if (m < 1440) return `${Math.round(m / 60)} h ago`
  if (m < 10080) return `${Math.round(m / 1440)} d ago`
  return fmtDate(s)
}
export const fmtSize = b => b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`
export const ageOf = dob => dob ? Math.floor((Date.now() - new Date(dob)) / 31557600000) : null
export const initials = n => (n || '?').replace(/^Dr\.?\s+/i, '').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()

// ── data loading ──
export function useLoad(fn, deps = []) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const fnRef = useRef(fn); fnRef.current = fn
  const reload = useCallback(async () => {
    try { setData(await fnRef.current()); setError('') } catch (e) { setError(e.message) } finally { setLoading(false) }
  }, [])
  useEffect(() => { setLoading(true); reload() }, deps) // eslint-disable-line
  return { data, error, loading, reload, setData }
}

// ── toasts ──
const ToastCtx = createContext(() => {})
export const useToast = () => useContext(ToastCtx)
export function ToastProvider({ children }) {
  const [items, setItems] = useState([])
  const push = useCallback((text, kind = 'ok') => {
    const id = Math.random()
    setItems(i => [...i, { id, text, kind }])
    setTimeout(() => setItems(i => i.filter(x => x.id !== id)), 4200)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map(t => <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>)}
      </div>
    </ToastCtx.Provider>
  )
}

// ── building blocks ──
export const Spinner = () => <div className="spinner" role="progressbar" aria-label="Loading" />
export const Loading = () => <div className="center"><Spinner /></div>

export function PageHead({ title, sub, children }) {
  return (
    <div className="page-head">
      <div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
      {children && <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>{children}</div>}
    </div>
  )
}

export function Empty({ icon: Icon, title, text, action }) {
  return (
    <div className="empty">
      {Icon && <Icon size={34} strokeWidth={1.5} />}
      <strong>{title}</strong>{text}
      {action}
    </div>
  )
}

export const ErrorNote = ({ msg }) => msg ? <div className="notice error" role="alert">{msg}</div> : null

export function Field({ label, hint, children }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
}

export function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const k = e => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', k)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', k); document.body.style.overflow = prev }
  }, [onClose])
  return (
    <div className="overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  )
}

export function Confirm({ title, text, action, danger, onConfirm, onClose }) {
  const [busy, setBusy] = useState(false)
  return (
    <Modal title={title} onClose={onClose}>
      <p className="muted">{text}</p>
      <div className="modal-foot">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className={`btn ${danger ? 'btn-solid-danger' : 'btn-primary'}`} disabled={busy}
          onClick={async () => { setBusy(true); try { await onConfirm() } finally { setBusy(false) } }}>{action}</button>
      </div>
    </Modal>
  )
}

export const Badge = ({ tone = '', children }) => <span className={`badge ${tone}`}>{children}</span>

export const FileIco = ({ mime = '' }) => (
  <div className={`file-ico ${mime === 'application/pdf' ? 'pdf' : ''}`}>
    {mime.startsWith('image/') ? <FileImage size={20} /> : mime === 'application/pdf' ? <FileText size={20} /> : <FileIcon size={20} />}
  </div>
)

export const catTone = c => ({ 'Lab results': 'teal', Imaging: 'blue', Prescription: 'amber', Vaccination: 'green', Allergy: 'red' }[c] || '')

// Opens a record's file. Cookie auth means a plain URL works for <iframe>/<img>.
export const fileUrl = (id, inline = false) => `/api/records/${id}/file${inline ? '?inline=1' : ''}`

export function RecordPreview({ rec, onClose }) {
  const isImg = rec.mime?.startsWith('image/'), isPdf = rec.mime === 'application/pdf'
  return (
    <Modal title={rec.title} onClose={onClose} wide>
      {isPdf && <iframe className="preview-frame" title={rec.title} src={fileUrl(rec.id, true)} />}
      {isImg && <img className="preview-img" alt={rec.title} src={fileUrl(rec.id, true)} />}
      {!isPdf && !isImg && <div className="notice warn">This file type can't be previewed in the browser. Download it to open it.</div>}
      <div className="modal-foot">
        <a className="btn btn-primary" href={fileUrl(rec.id)}>Download</a>
      </div>
    </Modal>
  )
}
