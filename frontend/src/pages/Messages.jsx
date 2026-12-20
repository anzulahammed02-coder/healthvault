import { useEffect, useState } from 'react'
import { MessageSquare, PenSquare } from 'lucide-react'
import { api } from '../api.js'
import { Empty, ErrorNote, Field, Loading, Modal, PageHead, fmtDate, timeAgo, useLoad, useToast } from '../components/ui.jsx'

function Compose({ contacts, preset, onClose, onDone }) {
  const [f, setF] = useState({ recipient_id: preset?.recipient_id || '', subject: preset?.subject || '', body: '' })
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const send = async e => {
    e.preventDefault(); setErr(''); setBusy(true)
    try { await api.post('/messages', { ...f, recipient_id: +f.recipient_id }); onDone() } catch (x) { setErr(x.message); setBusy(false) }
  }
  return (
    <Modal title={preset ? 'Reply' : 'New message'} onClose={onClose}>
      <form onSubmit={send}>
        <Field label="To"><select value={f.recipient_id} onChange={e => setF({ ...f, recipient_id: e.target.value })} required disabled={!!preset}>
          <option value="">Choose a recipient…</option>{contacts.map(c => <option key={c.id} value={c.id}>{c.name}{c.detail ? ` — ${c.detail}` : ''}</option>)}
        </select></Field>
        <Field label="Subject"><input value={f.subject} maxLength={120} onChange={e => setF({ ...f, subject: e.target.value })} required /></Field>
        <Field label="Message"><textarea rows={6} maxLength={4000} value={f.body} onChange={e => setF({ ...f, body: e.target.value })} required /></Field>
        <p className="muted" style={{ fontSize: 13 }}>Messages are for non-urgent questions. In an emergency, contact your local emergency number.</p>
        <ErrorNote msg={err} />
        <div className="modal-foot"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}>Send message</button></div>
      </form>
    </Modal>
  )
}

export default function Messages() {
  const [box, setBox] = useState('inbox')
  const { data, loading, error, reload } = useLoad(() => api.get(`/messages?box=${box}`), [box])
  const contacts = useLoad(() => api.get('/contacts'))
  const [sel, setSel] = useState(null)
  const [compose, setCompose] = useState(null)
  const toast = useToast()
  useEffect(() => setSel(null), [box])

  const open = async m => {
    setSel(m)
    if (box === 'inbox' && !m.read_at) {
      await api.post(`/messages/${m.id}/read`); reload(); window.dispatchEvent(new Event('hv:messages'))
    }
  }
  const cur = data?.find(m => m.id === sel?.id)

  return (
    <>
      <PageHead title="Messages" sub="Private conversations with your care team.">
        <button className="btn btn-primary" onClick={() => setCompose({})}><PenSquare size={17} />New message</button>
      </PageHead>
      <div className="tabs" role="tablist">
        {[['inbox', 'Inbox'], ['sent', 'Sent']].map(([k, l]) => <button key={k} role="tab" aria-selected={box === k} onClick={() => setBox(k)}>{l}</button>)}
      </div>
      {loading ? <Loading /> : error ? <ErrorNote msg={error} /> : data.length === 0 ? (
        <section className="card"><Empty icon={MessageSquare} title={box === 'inbox' ? 'Your inbox is empty' : 'Nothing sent yet'} text="Start a conversation with a doctor from New message." /></section>
      ) : (
        <div className="msg-layout">
          <section className="card" style={{ padding: '8px 14px' }}>
            {data.map(m => (
              <button key={m.id} className={`msg-item ${cur?.id === m.id ? 'sel' : ''}`} onClick={() => open(m)}>
                <div className="who">{box === 'inbox' && !m.read_at && <span className="dot" aria-label="Unread" />}{m.other}<span className="muted" style={{ marginLeft: 'auto', fontWeight: 400, fontSize: 12.5 }}>{timeAgo(m.created_at)}</span></div>
                <div style={{ fontWeight: !m.read_at && box === 'inbox' ? 600 : 400 }}>{m.subject}</div>
                <div className="muted" style={{ fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.body}</div>
              </button>))}
          </section>
          <section className="card" style={{ minHeight: 200 }}>
            {!cur ? <Empty icon={MessageSquare} title="Select a message" text="Pick one from the list to read it." /> : (
              <>
                <h2 style={{ marginBottom: 2 }}>{cur.subject}</h2>
                <div className="muted">{box === 'inbox' ? 'From' : 'To'} {cur.other} · {fmtDate(cur.created_at, true)}</div>
                <p className="msg-body">{cur.body}</p>
                {box === 'inbox' && <button className="btn btn-ghost" onClick={() => setCompose({ recipient_id: cur.sender_id, subject: cur.subject.startsWith('Re: ') ? cur.subject : `Re: ${cur.subject}` })}>Reply</button>}
              </>)}
          </section>
        </div>)}
      {compose && <Compose contacts={contacts.data || []} preset={compose.recipient_id ? compose : null} onClose={() => setCompose(null)}
        onDone={() => { setCompose(null); toast('Message sent'); reload() }} />}
    </>
  )
}
