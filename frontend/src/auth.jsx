import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { api } from './api.js'

const Ctx = createContext(null)
export const useAuth = () => useContext(Ctx)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    api.get('/auth/me').then(setUser).catch(() => setUser(null)).finally(() => setReady(true))
    const off = () => setUser(null)
    window.addEventListener('hv:unauth', off)
    return () => window.removeEventListener('hv:unauth', off)
  }, [])

  const login = useCallback(async (email, password) => setUser(await api.post('/auth/login', { email, password })), [])
  const logout = useCallback(async () => { try { await api.post('/auth/logout') } finally { setUser(null) } }, [])
  const refresh = useCallback(async () => setUser(await api.get('/auth/me')), [])

  return <Ctx.Provider value={{ user, ready, login, logout, refresh }}>{children}</Ctx.Provider>
}
