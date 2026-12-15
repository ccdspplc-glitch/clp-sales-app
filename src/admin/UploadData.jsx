import { useState } from 'react'
import { supabase } from '../supabase.js'
import { readSales, readMonthGroups, buildCustomers } from '../lib/process.js'
import { tk, short } from '../lib/incentive.js'
import { readWorkbook } from './excel.js'

export default function UploadData() {
  const [salesFile, setSalesFile] = useState(null)
  const [monthFile, setMonthFile] = useState(null)
  const [period, setPeriod] = useState('')
  const [step, setStep] = useState('')
  const [err, setErr] = useState('')
  const [result, setResult] = useState(null)
  const [done, setDone] = useState(null)

  async function prepare() {
    setErr(''); setResult(null); setDone(null)
    try {
      const sales = readSales(await readWorkbook(salesFile, setStep))
      const months = readMonthGroups(await readWorkbook(monthFile, setStep))
      setStep('Combining…')
      const built = buildCustomers(sales.lines, months)
      const t = built.rows.reduce((s, r) => s + r.cat_a + r.cat_b + r.cat_c, 0)
      const regions = new Set(built.rows.map((r) => r.region))
      const districts = new Set(built.rows.map((r) => r.district))
      const groups = new Set(built.rows.map((r) => r.sales_group))
      setResult({ ...built, layout: sales.layout, total: t, regions: regions.size, districts: districts.size, groups: groups.size })
    } catch (e) {
      setErr(e.message)
    }
    setStep('')
  }

  async function publish() {
    setErr(''); setStep('Uploading…')
    const { data, error } = await supabase.rpc('admin_replace_customers', { p_rows: result.rows, p_period: period.trim() })
    setStep('')
    if (error) return setErr(error.message)
    setDone(data); setResult(null)
  }

  return (
    <section className="card">
      <h3>Upload this month's files</h3>
      <p className="muted small">Both files cover sales from 1 January to the latest month. The new upload replaces the old data for everyone.</p>
      <label>1. Sales file (CLP Final File, or the raw line-level file)
        <input type="file" accept=".xlsx" onChange={(e) => setSalesFile(e.target.files[0])} />
      </label>
      <label>2. Month-wise customer group file
        <input type="file" accept=".xlsx" onChange={(e) => setMonthFile(e.target.files[0])} />
      </label>
      <label>3. Period shown to users
        <input placeholder="e.g. Jan–Nov 2026" value={period} onChange={(e) => setPeriod(e.target.value)} />
      </label>
      <button className="primary" disabled={!salesFile || !monthFile || !period.trim() || !!step} onClick={prepare}>Check files</button>
      {step && <p className="muted">{step} (large files can take up to a minute)</p>}
      {err && <div className="error">{err}</div>}

      {result && (
        <div className="preview">
          <h4>Check before publishing</h4>
          <ul>
            <li>Read from: {result.layout}</li>
            <li><b>{tk(result.rows.length)}</b> customers in {result.regions} regions, {result.districts} districts, {result.groups} sales groups</li>
            <li>Total net sales: <b>Tk {tk(result.total)}</b> ({short(result.total)})</li>
            <li>{tk(result.moved)} customers moved group during the year; each is shown under their latest group</li>
            {result.warnings.map((w, i) => <li key={i} className="warn">{w}</li>)}
          </ul>
          <button className="primary" onClick={publish} disabled={!!step}>Publish to all users</button>
        </div>
      )}
      {done && <div className="ok">Published {tk(done.customers)} customers, Tk {tk(done.total_sales)} net sales, for "{period}".</div>}
    </section>
  )
}
