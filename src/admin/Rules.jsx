import { useEffect, useState } from 'react'
import { supabase } from '../supabase.js'

export default function Rules() {
  const [rules, setRules] = useState([])
  const [settings, setSettings] = useState(null)
  const [msg, setMsg] = useState('')

  useEffect(() => {
    supabase.from('incentive_rules').select('*').order('category').then(({ data }) => setRules(data || []))
    supabase.from('settings').select('*').single().then(({ data }) => setSettings(data))
  }, [])

  const setRule = (i, k, v) => setRules(rules.map((r, j) => (j === i ? { ...r, [k]: v } : r)))

  async function save() {
    setMsg('Saving…')
    for (const r of rules) {
      const { error } = await supabase.from('incentive_rules').update({
        slab1_from: +r.slab1_from, slab1_rate: +r.slab1_rate, slab2_from: +r.slab2_from, slab2_rate: +r.slab2_rate,
      }).eq('category', r.category)
      if (error) return setMsg(error.message)
    }
    const { error } = await supabase.from('settings').update({ gift_threshold: +settings.gift_threshold, gift_cap: +settings.gift_cap }).eq('id', 1)
    setMsg(error ? error.message : 'Saved. Everyone sees the new incentive the next time they open the app.')
  }

  return (
    <section className="card">
      <h3>Incentive slabs (yearly, on net value sale)</h3>
      <p className="muted small">Rates are fractions: 0.035 = 3.5%. The higher slab rate applies to the whole category amount.</p>
      <div className="scroll">
        <table>
          <thead><tr><th>Category</th><th>Slab 1 from (Tk)</th><th>Slab 1 rate</th><th>Slab 2 from (Tk)</th><th>Slab 2 rate</th></tr></thead>
          <tbody>
            {rules.map((r, i) => (
              <tr key={r.category}>
                <td>{r.category} <span className="muted small">{r.label}</span></td>
                {['slab1_from', 'slab1_rate', 'slab2_from', 'slab2_rate'].map((k) => (
                  <td key={k}><input className="num" value={r[k]} onChange={(e) => setRule(i, k, e.target.value)} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {settings && (
        <div className="filters">
          <label>Gift threshold, A+B+C (Tk)<input className="num" value={settings.gift_threshold} onChange={(e) => setSettings({ ...settings, gift_threshold: e.target.value })} /></label>
          <label>Gift cap (Tk)<input className="num" value={settings.gift_cap} onChange={(e) => setSettings({ ...settings, gift_cap: e.target.value })} /></label>
        </div>
      )}
      <button className="primary" onClick={save}>Save rules</button>
      {msg && <p className="small">{msg}</p>}
    </section>
  )
}
