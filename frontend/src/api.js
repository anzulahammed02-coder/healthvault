// Thin fetch wrapper. Auth is an httpOnly cookie set by the server; the X-HV header is a CSRF guard.
async function req(path, { method = 'GET', body, form } = {}) {
  const opts = { method, headers: { 'X-HV': '1' }, credentials: 'same-origin' }
  if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body) }
  if (form) opts.body = form
  let r
  try { r = await fetch('/api' + path, opts) }
  catch { throw new Error("Can't reach the server. Check that the backend is running.") }
  const isJson = r.headers.get('content-type')?.includes('json')
  const data = isJson ? await r.json() : null
  if (r.status === 401 && !path.startsWith('/auth/login')) window.dispatchEvent(new Event('hv:unauth'))
  if (!r.ok) {
    const d = data?.detail
    const msg = typeof d === 'string' ? d
      : Array.isArray(d) ? d.map(x => `${String(x.loc?.at(-1) ?? '').replace('_', ' ')}: ${x.msg}`).join('. ')
      : d?.message || 'Something went wrong. Please try again.'
    const err = new Error(msg); err.status = r.status; err.code = d?.code
    throw err
  }
  return data
}

export const api = {
  get: p => req(p),
  post: (p, body) => req(p, { method: 'POST', body }),
  put: (p, body) => req(p, { method: 'PUT', body }),
  del: p => req(p, { method: 'DELETE' }),
  upload: (p, form) => req(p, { method: 'POST', form }),
}
