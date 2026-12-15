import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase, fetchAll } from '../supabase.js'
import { normalizePhone, isValidPhone, displayPhone, randomPin } from '../lib/phone.js'
import { readWorkbook, downloadSheet } from './excel.js'

const ROLES = ['SDO', 'FM', 'ZSM', 'ZONE', 'ADMIN']
const SCOPE_OF = { SDO: 'sales_group', FM: 'district', ZSM: 'region', ZONE: 'zone', ADMIN: null }
const SCOPE_LABEL = { SDO: 'Sales Group', FM: 'Sales District', ZSM: 'Region', ZONE: 'Zone', ADMIN: '(all)' }

function waLink(phone, pin, name) {
  const text = `Assalamu Alaikum ${name}.\nCLP Sales & Incentive app: ${location.origin}\nMobile: ${displayPhone(phone)}\nPIN: ${pin}\nPlease set your own PIN after the first sign in.`
  return `https://wa.me/${normalizePhone(phone)}?text=${encodeURIComponent(text)}`
}

export default function Users({ me }) {
  const [users, setUsers] = useState([])
  const [known, setKnown] = useState(null) // valid scope names from the data
  const [q, setQ] = useState('')
  const [err, setErr] = useState('')
  const [results, setResults] = useState(null) // PINs just issued
  const [busy, setBusy] = useState('')
  const [form, setForm] = useState({ name: '', phone: '', role: 'SDO', scope: '' })
  const knownP = useRef(null)

  const load = () => supabase.from('app_users').select('*').order('role').order('name').then(({ data, error }) => {
    if (error) setErr(error.message); else setUsers(data)
  })
  useEffect(() => {
    load()
    knownP.current = fetchAll(() => supabase.from('customers').select('zone,region,district,sales_group').order('customer_id')).then((rows) => {
      const k = { zone: new Set(), region: new Set(), district: new Set(), sales_group: new Set() }
      for (const r of rows) for (const f in k) if (r[f]) k[f].add(r[f])
      const ready = rows.length ? k : null // no data uploaded yet: names cannot be checked
      setKnown(ready)
      return ready
    }).catch(() => null)
  }, [])

  const byPhone = useMemo(() => new Map(users.map((u) => [u.phone, u])), [users])
  const unknownScopes = (role, scopes) => {
    const f = SCOPE_OF[role]
    if (!f || !known) return []
    return scopes.filter((s) => !known[f].has(s))
  }

  // Creates or updates people. New people get a random PIN; existing ones keep theirs.
  async function apply(list, skipped = []) {
    setErr(''); const out = []
    for (let i = 0; i < list.length; i++) {
      const p = list[i]
      setBusy(`Saving ${i + 1} of ${list.length}…`)
      const phone = normalizePhone(p.phone)
      const isNew = !byPhone.has(phone)
      const pin = isNew ? randomPin() : null
      const warn = unknownScopes(p.role, p.scopes)
      const { error } = await supabase.rpc('admin_upsert_user', { p_phone: phone, p_name: p.name, p_role: p.role, p_scopes: p.scopes, p_pin: pin, p_designation: p.designation || null })
      out.push({ ...p, phone, pin: error ? '' : pin, status: error ? `Error: ${error.message}` : isNew ? 'Created' : 'Updated', warn: warn.length ? `Not in data: ${warn.join(', ')}` : '' })
    }
    setBusy(''); setResults([...skipped, ...out]); load()
  }

  async function uploadRoster(file) {
    setErr('')
    try {
      const sheets = await readWorkbook(file, setBusy)
      const list = parseRoster(sheets)
      const k = await knownP.current
      if (k) for (const p of list) {
        const f = SCOPE_OF[p.role]
        const bad = f ? p.scopes.filter((s) => !k[f].has(s)) : []
        if (!p.problem && bad.length) p.problem = `${SCOPE_LABEL[p.role]} not found in the sales data: ${bad.join(', ')}`
      }
      if (!list.length) throw new Error('No people found. Columns needed: Name, Phone, Role, and Zone / Region / Sales District / Sales Group.')
      const bad = list.filter((p) => p.problem)
      await apply(list.filter((p) => !p.problem), bad.map((p) => ({ ...p, status: `Not saved: ${p.problem}` })))
      if (bad.length) setErr(`${bad.length} row(s) were skipped (marked "Not saved" below). Fix them in the file and upload it again; people already saved keep their PIN.`)
    } catch (e) { setBusy(''); setErr(e.message) }
  }

  async function addOne(e) {
    e.preventDefault()
    const scopes = form.role === 'ADMIN' ? [] : form.scope.split(/[,;]/).map((s) => s.trim()).filter(Boolean)
    if (!form.name.trim() || !isValidPhone(form.phone)) return setErr('Enter a name and a valid mobile number')
    if (form.role !== 'ADMIN' && !scopes.length) return setErr(`Enter the ${SCOPE_LABEL[form.role]}`)
    const bad = unknownScopes(form.role, scopes)
    if (bad.length) return setErr(`${SCOPE_LABEL[form.role]} not found in the sales data: ${bad.join(', ')}. Pick a name from the list.`)
    await apply([{ name: form.name.trim(), phone: form.phone, role: form.role, scopes }])
    setForm({ name: '', phone: '', role: form.role, scope: '' })
  }

  async function resetPin(u) {
    if (!confirm(`Reset the PIN for ${u.name}? Their old PIN stops working.`)) return
    const pin = randomPin()
    const { error } = await supabase.rpc('admin_reset_pin', { p_user: u.user_id, p_pin: pin })
    if (error) return setErr(error.message)
    setResults([{ name: u.name, phone: u.phone, role: u.role, designation: u.designation, scopes: u.scopes, pin, status: 'PIN reset' }])
    load()
  }

  async function toggle(u) {
    const { error } = await supabase.rpc('admin_set_active', { p_user: u.user_id, p_active: !u.active })
    if (error) setErr(error.message); else load()
  }

  const shown = users.filter((u) => {
    const s = q.trim().toLowerCase()
    return !s || u.name.toLowerCase().includes(s) || u.phone.includes(normalizePhone(s) || s) || u.scopes.join(' ').toLowerCase().includes(s)
  })

  return (
    <>
      <section className="card">
        <h3>Add people from Excel</h3>
        <p className="muted small">One row per person with columns <b>Name, Mobile, Role</b> (SDO, FM, ZSM, ZONE or ADMIN), optionally <b>Designation</b> (e.g. SSDO In Charge), and the area column for that role:
          <b> Sales Group</b> for SDO, <b>Sales District</b> for FM, <b>Region</b> for ZSM, <b>Zone</b> for ZONE. Several areas can be separated with commas.
          People already in the list are updated and keep their PIN.</p>
        <input type="file" accept=".xlsx" onChange={(e) => e.target.files[0] && uploadRoster(e.target.files[0])} disabled={!!busy} />
        <h4>Or add one person</h4>
        <form className="filters" onSubmit={addOne}>
          <input placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input placeholder="Mobile 01XXXXXXXXX" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
          {form.role !== 'ADMIN' && <input placeholder={SCOPE_LABEL[form.role]} list={`opts-${form.role}`} value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value })} />}
          {known && Object.entries(SCOPE_OF).filter(([, f]) => f).map(([r, f]) => (
            <datalist key={r} id={`opts-${r}`}>{[...known[f]].sort().map((v) => <option key={v} value={v} />)}</datalist>
          ))}
          <button className="primary" disabled={!!busy}>Add</button>
        </form>
        {busy && <p className="muted">{busy}</p>}
        {err && <div className="error">{err}</div>}
      </section>

      {results && (
        <section className="card">
          <div className="row-between">
            <h3>PINs to send</h3>
            <div>
              <button onClick={() => downloadSheet('CLP new PINs.xlsx', [
                { header: 'Name', key: 'name', width: 26 }, { header: 'Mobile', key: 'mobile', width: 14 }, { header: 'Role', key: 'role', width: 8 }, { header: 'Designation', key: 'designation', width: 16 },
                { header: 'Area', key: 'area', width: 28 }, { header: 'PIN', key: 'pin', width: 8 }, { header: 'Status', key: 'status', width: 30 },
              ], results.map((r) => ({ ...r, mobile: displayPhone(r.phone), area: (r.scopes || []).join(', ') })))}>Download</button>
              <button className="link" onClick={() => setResults(null)}>Close</button>
            </div>
          </div>
          <p className="muted small">PINs are shown only now. Send each one on WhatsApp, or download the list. Each person sets their own PIN at first sign in.</p>
          <div className="scroll">
            <table>
              <thead><tr><th>Name</th><th>Mobile</th><th>Role</th><th>Designation</th><th>Area</th><th>PIN</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {results.map((r, i) => (
                  <tr key={i}>
                    <td>{r.name}</td><td>{displayPhone(r.phone)}</td><td>{r.role}</td><td>{r.designation || ''}</td><td>{(r.scopes || []).join(', ')}</td>
                    <td className="mono">{r.pin || ''}</td>
                    <td className="small">{r.status}{r.warn && <div className="warn">{r.warn}</div>}</td>
                    <td>{r.pin && <a className="wa" href={waLink(r.phone, r.pin, r.name)} target="_blank" rel="noreferrer">WhatsApp</a>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="card">
        <div className="row-between">
          <h3>People ({users.length})</h3>
          <input placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="scroll">
          <table>
            <thead><tr><th>Name</th><th>Mobile</th><th>Role</th><th>Designation</th><th>Area</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {shown.map((u) => {
                const warn = unknownScopes(u.role, u.scopes)
                return (
                  <tr key={u.user_id} className={u.active ? '' : 'off'}>
                    <td>{u.name}</td><td>{displayPhone(u.phone)}</td><td>{u.role}</td><td>{u.designation || ''}</td>
                    <td>{u.scopes.join(', ')}{warn.length > 0 && <div className="warn small">Not in data: {warn.join(', ')}</div>}</td>
                    <td className="small">{!u.active ? 'Inactive' : u.must_change_pin ? 'Not signed in yet' : 'Active'}</td>
                    <td className="nowrap">
                      <button className="link" onClick={() => resetPin(u)}>Reset PIN</button>
                      {u.user_id !== me.user_id && <button className="link" onClick={() => toggle(u)}>{u.active ? 'Deactivate' : 'Activate'}</button>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
const ALIASES = {
  name: ['name', 'fullname', 'employeename'],
  phone: ['phone', 'mobile', 'mobileno', 'phoneno', 'phonenumber', 'mobilenumber', 'whatsapp', 'whatsappno', 'whatsappnumber'],
  role: ['role', 'approle', 'accesslevel'],
  designation: ['designation'],
  zone: ['zone', 'saleszone'],
  region: ['region', 'salesregion'],
  district: ['district', 'salesdistrict'],
  sales_group: ['group', 'salesgroup'],
}

export function parseRoster(sheets) {
  for (const s of sheets) {
    for (let h = 0; h < Math.min(10, s.rows.length); h++) {
      const cells = s.rows[h].map(norm)
      const idx = {}
      for (const [k, names] of Object.entries(ALIASES)) {
        const j = cells.findIndex((c) => names.includes(c))
        if (j >= 0) idx[k] = j
      }
      if (!('name' in idx && 'phone' in idx && 'role' in idx)) continue
      const out = []
      for (let r = h + 1; r < s.rows.length; r++) {
        const row = s.rows[r]
        const name = String(row[idx.name] ?? '').trim()
        const phoneRaw = String(row[idx.phone] ?? '').trim()
        if (!name && !phoneRaw) continue
        const role = String(row[idx.role] ?? '').trim().toUpperCase()
        const field = SCOPE_OF[role]
        const scopes = field && field in idx ? String(row[idx[field]] ?? '').split(/[,;]/).map((x) => x.trim()).filter(Boolean) : []
        let problem = ''
        if (!name) problem = 'missing name'
        else if (!isValidPhone(phoneRaw)) problem = `invalid mobile "${phoneRaw}"`
        else if (!ROLES.includes(role)) problem = `role must be one of ${ROLES.join(', ')}`
        else if (field && !scopes.length) problem = `missing ${SCOPE_LABEL[role]}`
        const designation = 'designation' in idx ? String(row[idx.designation] ?? '').trim() : ''
        out.push({ name, phone: normalizePhone(phoneRaw), role, designation, scopes, problem })
      }
      return out
    }
  }
  return []
}
