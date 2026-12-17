import { useEffect, useMemo, useState } from 'react'
import { supabase, fetchAll } from './supabase.js'
import { tk, short, pct, slabFor, nextSlab } from './lib/incentive.js'
import ChangePin from './ChangePin.jsx'

const ALL_LEVELS = [
  { key: 'zone', label: 'Zone' },
  { key: 'region', label: 'Region' },
  { key: 'district', label: 'Sales District' },
  { key: 'sales_group', label: 'Sales Group' },
]
const ROLE_LABEL = { ADMIN: 'Admin', ZONE: 'Zone', ZSM: 'ZSM', FM: 'FM', SDO: 'SDO' }
const CATS = [['A', 'cat_a', 'inc_a'], ['B', 'cat_b', 'inc_b'], ['C', 'cat_c', 'inc_c']]

function totals(rows) {
  const t = { n: rows.length, a: 0, b: 0, c: 0, sales: 0, inc: 0, gifts: 0 }
  for (const r of rows) {
    t.a += +r.cat_a; t.b += +r.cat_b; t.c += +r.cat_c
    t.sales += +r.total_sales; t.inc += +r.total_incentive
    if (r.gift_eligible) t.gifts++
  }
  return t
}

export default function Dashboard({ me, signOut }) {
  // Zone is only a useful first level for admins and zone heads; a ZSM with two regions
  // in different zones should see their regions side by side.
  const LEVELS = useMemo(() => (me.role === 'ADMIN' || me.role === 'ZONE' ? ALL_LEVELS : ALL_LEVELS.slice(1)), [me.role])
  const [rows, setRows] = useState(null)
  const [rules, setRules] = useState(null)
  const [settings, setSettings] = useState(null)
  const [err, setErr] = useState('')
  const [path, setPath] = useState([]) // selected values, one per level from the top
  const [q, setQ] = useState('')
  const [sort, setSort] = useState('total_sales')
  const [limit, setLimit] = useState(100)
  const [detail, setDetail] = useState(null)
  const [pinOpen, setPinOpen] = useState(false)

  useEffect(() => {
    Promise.all([
      fetchAll(() => supabase.from('customer_incentive').select('*').order('customer_id')),
      supabase.from('incentive_rules').select('*'),
      supabase.from('settings').select('*').single(),
    ]).then(([data, r, s]) => {
      if (r.error) throw r.error
      setRows(data)
      setRules(Object.fromEntries(r.data.map((x) => [x.category, x])))
      setSettings(s.data)
    }).catch((e) => setErr(e.message))
  }, [])

  // Skip levels where everything this person can see has a single value.
  const autoPath = useMemo(() => {
    if (!rows) return []
    const p = []
    let cur = rows
    for (const L of LEVELS) {
      const vals = new Set(cur.map((r) => r[L.key]))
      if (vals.size !== 1) break
      const v = [...vals][0]
      p.push(v)
      cur = cur.filter((r) => r[L.key] === v)
    }
    return p
  }, [rows, LEVELS])
  const fullPath = path.length >= autoPath.length ? path : autoPath

  const scoped = useMemo(() => {
    if (!rows) return []
    return rows.filter((r) => fullPath.every((v, i) => r[LEVELS[i].key] === v))
  }, [rows, fullPath, LEVELS])

  const level = LEVELS[fullPath.length] // next level to break down by (undefined at group level)
  const breakdown = useMemo(() => {
    if (!level) return []
    const m = new Map()
    for (const r of scoped) {
      const k = r[level.key] ?? '(none)'
      if (!m.has(k)) m.set(k, [])
      m.get(k).push(r)
    }
    return [...m.entries()].map(([k, rs]) => ({ k, ...totals(rs) })).sort((x, y) => y.sales - x.sales)
  }, [scoped, level])

  const t = useMemo(() => totals(scoped), [scoped])

  const customers = useMemo(() => {
    const s = q.trim().toLowerCase()
    let list = s ? scoped.filter((r) => r.customer_id.includes(s) || (r.customer_name || '').toLowerCase().includes(s)) : scoped
    const key = sort
    list = [...list].sort((x, y) => (key === 'customer_name' ? String(x[key]).localeCompare(String(y[key])) : +y[key] - +x[key]))
    return list
  }, [scoped, q, sort])

  async function download() {
    const { default: ExcelJS } = await import('exceljs')
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Customers')
    ws.columns = [
      { header: 'Zone', key: 'zone', width: 12 }, { header: 'Region', key: 'region', width: 16 },
      { header: 'Sales District', key: 'district', width: 18 }, { header: 'Sales Group', key: 'sales_group', width: 22 },
      { header: 'Customer ID', key: 'customer_id', width: 12 }, { header: 'Customer Name', key: 'customer_name', width: 30 },
      { header: 'Cat A sales', key: 'cat_a', width: 14 }, { header: 'Cat B sales', key: 'cat_b', width: 14 },
      { header: 'Cat C sales', key: 'cat_c', width: 14 }, { header: 'Total sales', key: 'total_sales', width: 14 },
      { header: 'Cat A incentive', key: 'inc_a', width: 14 }, { header: 'Cat B incentive', key: 'inc_b', width: 14 },
      { header: 'Cat C incentive', key: 'inc_c', width: 14 }, { header: 'Total incentive', key: 'total_incentive', width: 14 },
      { header: 'Gift eligible', key: 'gift', width: 10 }, { header: 'Moved from', key: 'moved_from', width: 28 },
    ]
    for (const r of customers) {
      ws.addRow({ ...r, ...Object.fromEntries(['cat_a', 'cat_b', 'cat_c', 'total_sales', 'inc_a', 'inc_b', 'inc_c', 'total_incentive'].map((k) => [k, +r[k]])), gift: r.gift_eligible ? 'Yes' : '' })
    }
    ws.getRow(1).font = { bold: true }
    ws.views = [{ state: 'frozen', ySplit: 1 }]
    for (const c of [7, 8, 9, 10, 11, 12, 13, 14]) ws.getColumn(c).numFmt = '#,##0'
    const buf = await wb.xlsx.writeBuffer()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
    a.download = `CLP ${fullPath[fullPath.length - 1] || 'All'} ${settings?.period_label || ''}.xlsx`.replace(/\s+/g, ' ')
    a.click()
  }

  if (pinOpen) return <ChangePin me={me} onDone={() => setPinOpen(false)} onCancel={() => setPinOpen(false)} />

  return (
    <div className="page">
      <header className="top">
        <div>
          <div className="brand">CLP Sales &amp; Incentive</div>
          <div className="muted small">{settings?.period_label ? `Sales ${settings.period_label}` : ''}{settings?.data_updated_at ? ` · updated ${new Date(settings.data_updated_at).toLocaleDateString('en-GB')}` : ''}</div>
        </div>
        <div className="who">
          <div>{me.name}</div>
          <div className="muted small">{me.designation || ROLE_LABEL[me.role]}{me.scopes?.length ? `: ${me.scopes.join(', ')}` : ''}</div>
          <div className="actions">
            {me.role === 'ADMIN' && <a href="#admin">Admin</a>}
            <button className="link" onClick={() => setPinOpen(true)}>Change PIN</button>
            <button className="link" onClick={signOut}>Sign out</button>
          </div>
        </div>
      </header>

      {err && <div className="error">{err}</div>}
      {!rows && !err && <div className="muted pad">Loading data…</div>}
      {rows && rows.length === 0 && <div className="card pad">No customers are assigned to your area yet.</div>}

      {rows && rows.length > 0 && <>
        <nav className="crumbs">
          <button className="link" onClick={() => setPath(autoPath.length ? autoPath : [])} disabled={fullPath.length === autoPath.length}>
            {autoPath.length ? autoPath[autoPath.length - 1] : 'All'}
          </button>
          {fullPath.slice(autoPath.length).map((v, i) => (
            <span key={i}> › <button className="link" onClick={() => setPath(fullPath.slice(0, autoPath.length + i + 1))}>{v}</button></span>
          ))}
        </nav>

        <section className="kpis">
          <div className="kpi"><span>Customers</span><b>{tk(t.n)}</b></div>
          <div className="kpi"><span>Net sales</span><b>Tk {short(t.sales)}</b></div>
          <div className="kpi"><span>Incentive</span><b>Tk {short(t.inc)}</b></div>
          <div className="kpi"><span>Gift eligible</span><b>{tk(t.gifts)}</b><small>≥ Tk {short(settings?.gift_threshold)}</small></div>
        </section>

        {level && breakdown.length > 0 && (
          <section className="card">
            <h3>By {level.label}</h3>
            <div className="scroll">
              <table>
                <thead><tr><th>{level.label}</th><th>Cust.</th><th>Cat A</th><th>Cat B</th><th>Cat C</th><th>Total sales</th><th>Incentive</th><th>Gifts</th></tr></thead>
                <tbody>
                  {breakdown.map((b) => (
                    <tr key={b.k} className="click" onClick={() => setPath([...fullPath, b.k])}>
                      <td className="name">{b.k} ›</td><td>{tk(b.n)}</td><td>{tk(b.a)}</td><td>{tk(b.b)}</td><td>{tk(b.c)}</td>
                      <td><b>{tk(b.sales)}</b></td><td><b>{tk(b.inc)}</b></td><td>{b.gifts || ''}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><td>Total</td><td>{tk(t.n)}</td><td>{tk(t.a)}</td><td>{tk(t.b)}</td><td>{tk(t.c)}</td><td>{tk(t.sales)}</td><td>{tk(t.inc)}</td><td>{t.gifts || ''}</td></tr></tfoot>
              </table>
            </div>
          </section>
        )}

        <section className="card">
          <div className="row-between">
            <h3>Customers ({tk(customers.length)})</h3>
            <button onClick={download}>Download Excel</button>
          </div>
          <div className="filters">
            <input placeholder="Search name or ID" value={q} onChange={(e) => { setQ(e.target.value); setLimit(100) }} />
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="total_sales">Sort: total sales</option>
              <option value="total_incentive">Sort: incentive</option>
              <option value="cat_a">Sort: Cat A sales</option>
              <option value="cat_b">Sort: Cat B sales</option>
              <option value="cat_c">Sort: Cat C sales</option>
              <option value="customer_name">Sort: name</option>
            </select>
          </div>
          <div className="scroll">
            <table>
              <thead><tr><th>Customer</th><th>Cat A</th><th>Cat B</th><th>Cat C</th><th>Total sales</th><th>Incentive</th><th>Gift</th></tr></thead>
              <tbody>
                {customers.slice(0, limit).map((r) => (
                  <tr key={r.customer_id} className="click" onClick={() => setDetail(r)}>
                    <td className="name">{r.customer_name}<div className="muted small">{r.customer_id} · {r.sales_group}{r.moved_from ? ' · moved' : ''}</div></td>
                    <td>{tk(r.cat_a)}</td><td>{tk(r.cat_b)}</td><td>{tk(r.cat_c)}</td>
                    <td><b>{tk(r.total_sales)}</b></td><td><b>{tk(r.total_incentive)}</b></td><td>{r.gift_eligible ? '🎁' : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {customers.length > limit && <button className="more" onClick={() => setLimit(limit + 200)}>Show more ({tk(customers.length - limit)} left)</button>}
        </section>
      </>}

      {detail && rules && <CustomerDetail r={detail} rules={rules} settings={settings} onClose={() => setDetail(null)} />}
    </div>
  )
}

function CustomerDetail({ r, rules, settings, onClose }) {
  const giftNeed = (+settings?.gift_threshold || 0) - +r.total_sales
  return (
    <div className="modal" onClick={onClose}>
      <div className="card sheet" onClick={(e) => e.stopPropagation()}>
        <div className="row-between"><h3>{r.customer_name}</h3><button className="link" onClick={onClose}>Close</button></div>
        <p className="muted small">{r.customer_id} · {r.region} › {r.district} › {r.sales_group}
          {r.moved_from && <><br />Moved: {r.moved_from} (latest group from {r.latest_month})</>}</p>
        <table className="detail">
          <thead><tr><th>Category</th><th>Sales</th><th>Rate</th><th>Incentive</th><th>Next slab</th></tr></thead>
          <tbody>
            {CATS.map(([c, sk, ik]) => {
              const rule = rules[c], amt = +r[sk], s = slabFor(amt, rule), n = nextSlab(amt, rule)
              return (
                <tr key={c}>
                  <td>{c}<div className="muted small">{rule.label}</div></td>
                  <td>{tk(amt)}</td><td>{s.rate ? pct(s.rate) : '–'}</td><td><b>{tk(r[ik])}</b></td>
                  <td className="small">{n ? `Tk ${tk(n.need)} more → ${pct(n.rate)}` : 'Top slab'}</td>
                </tr>
              )
            })}
          </tbody>
          <tfoot><tr><td>Total</td><td>{tk(r.total_sales)}</td><td></td><td>{tk(r.total_incentive)}</td><td></td></tr></tfoot>
        </table>
        <p className="small">{r.gift_eligible
          ? `🎁 Gift eligible (up to Tk ${tk(settings?.gift_cap)}).`
          : `Gift: Tk ${tk(giftNeed)} more total sales needed (threshold Tk ${tk(settings?.gift_threshold)}).`}</p>
      </div>
    </div>
  )
}
