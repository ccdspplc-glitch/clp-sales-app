import { useState } from 'react'
import { supabase } from './supabase.js'
import { isValidPhone, phoneEmail } from './lib/phone.js'

export default function Login({ notice }) {
  const [phone, setPhone] = useState('')
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function submit(e) {
    e.preventDefault()
    setErr('')
    if (!isValidPhone(phone)) return setErr('Enter your mobile number, e.g. 01711000000')
    if (!/^\d{6}$/.test(pin)) return setErr('PIN is 6 digits')
    setBusy(true)
    const { error } = await supabase.auth.signInWithPassword({ email: phoneEmail(phone), password: pin })
    setBusy(false)
    if (error) setErr(error.message === 'Invalid login credentials' ? 'Wrong mobile number or PIN' : error.message)
  }

  return (
    <div className="center">
      <form className="card login" onSubmit={submit}>
        <div className="brand">CLP Sales &amp; Incentive</div>
        <label>Mobile number
          <input inputMode="tel" autoComplete="username" placeholder="01XXXXXXXXX" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        <label>PIN
          <input inputMode="numeric" type="password" autoComplete="current-password" maxLength={6} placeholder="6 digits" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
        </label>
        {(err || notice) && <div className="error">{err || notice}</div>}
        <button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="muted small">Forgot your PIN? Ask the admin to reset it.</p>
      </form>
    </div>
  )
}
