import { useEffect, useState } from 'react'
import { supabase, configured } from './supabase.js'
import Login from './Login.jsx'
import ChangePin from './ChangePin.jsx'
import Dashboard from './Dashboard.jsx'
import Admin from './admin/Admin.jsx'

export default function App() {
  const [session, setSession] = useState(undefined)
  const [me, setMe] = useState(null)
  const [error, setError] = useState('')
  const [page, setPage] = useState(() => (location.hash === '#admin' ? 'admin' : 'dash'))

  useEffect(() => {
    if (!configured) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    const onHash = () => setPage(location.hash === '#admin' ? 'admin' : 'dash')
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

  const userId = session?.user?.id
  useEffect(() => {
    if (!userId) { setMe(null); return }
    setError('')
    supabase.from('app_users').select('*').eq('user_id', userId).maybeSingle().then(({ data, error }) => {
      if (error) { setError(error.message); return }
      if (!data || !data.active) {
        setError('Your account is not active. Please contact the admin.')
        supabase.auth.signOut()
        return
      }
      setMe(data)
    })
  }, [userId])

  if (!configured) return <div className="center card"><h2>Setup needed</h2><p>Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, then rebuild.</p></div>
  if (session === undefined) return <div className="center muted">Loading…</div>
  if (!session) return <Login notice={error} />
  if (!me) return <div className="center muted">{error || 'Loading your access…'}</div>
  if (me.must_change_pin) return <ChangePin me={me} onDone={() => setMe({ ...me, must_change_pin: false })} />

  const signOut = () => supabase.auth.signOut()
  if (page === 'admin' && me.role === 'ADMIN') return <Admin me={me} signOut={signOut} />
  return <Dashboard me={me} signOut={signOut} />
}
