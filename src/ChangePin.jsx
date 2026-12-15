import { useState } from 'react'
import { supabase } from './supabase.js'

export default function ChangePin({ me, onDone, onCancel }) {
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setErr('')
    if (!/^\d{6}$/.test(a)) return setErr('PIN must be 6 digits')
    if (/^(\d)\1{5}$/.test(a) || a === '123456' || a === '654321') return setErr('Choose a less obvious PIN')
    if (a !== b) return setErr('The two PINs do not match')
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: a })
    if (error) { setBusy(false); return setErr(error.message) }
    await supabase.rpc('mark_pin_changed')
    setBusy(false)
    onDone()
  }

  const digits = (f) => (e) => f(e.target.value.replace(/\D/g, ''))
  return (
    <div className="center">
      <form className="card login" onSubmit={submit}>
        <div className="brand">Set your own PIN</div>
        <p className="muted small">Hello {me.name}. {onCancel ? 'Choose a new 6-digit PIN.' : 'Please replace the PIN you were given with your own 6-digit PIN.'}</p>
        <label>New PIN<input type="password" inputMode="numeric" maxLength={6} value={a} onChange={digits(setA)} autoComplete="new-password" /></label>
        <label>Repeat new PIN<input type="password" inputMode="numeric" maxLength={6} value={b} onChange={digits(setB)} autoComplete="new-password" /></label>
        {err && <div className="error">{err}</div>}
        <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save PIN'}</button>
        {onCancel && <button type="button" className="link" onClick={onCancel}>Cancel</button>}
      </form>
    </div>
  )
}
