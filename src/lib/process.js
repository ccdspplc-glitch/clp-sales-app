// Turns the monthly Excel files into one row per customer.
//
// Sales file: any of these layouts is accepted (first one found wins, so a
// workbook that holds several layouts of the same data is never double counted):
//   1. Line-level raw sheet: Sales Zone?, Sales Region, Sales District, Sales Group,
//      Customer ID, Customer Name, Net Sales Amount, Basket
//   2. One combined pivot sheet: Sales Region, Sales District, Sales Group, Customer ID,
//      Customer Name, Basket 1, Basket 2, Other Than Basket
//   3. One pivot sheet per region ("Sales Region" | <name> in the first row), with
//      Sales District, Sales Group, Customer ID, Customer Name, Basket 1, Basket 2, Other Than Basket
//
// Month-wise group file: Cal. Year / Month, Customer ID, Sales Group, Sales District, Sales Region.
// Each customer is placed under the group of their latest month. All of the year's sales
// count toward the slab.

import { DEFAULT_REGION_ZONES } from './zones.js'

const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 }
const MONTH_NAMES = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// --- cell helpers ----------------------------------------------------------
export function cellValue(v) {
  if (v === null || v === undefined) return null
  if (typeof v === 'object') {
    if (v instanceof Date) return v
    if ('result' in v) return cellValue(v.result)
    if ('richText' in v) return v.richText.map((t) => t.text).join('')
    if ('text' in v) return v.text
    if ('error' in v) return null
  }
  return v
}
const str = (v) => {
  const x = cellValue(v)
  return x === null ? '' : String(x).trim()
}
const num = (v) => {
  const x = cellValue(v)
  if (x === null || x === '') return 0
  const n = typeof x === 'number' ? x : Number(String(x).replace(/,/g, ''))
  return Number.isFinite(n) ? n : 0
}
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

// Reads an ExcelJS worksheet into an array of plain arrays (0-based columns).
export function sheetRows(ws) {
  const out = []
  ws.eachRow({ includeEmpty: true }, (row, n) => {
    const vals = row.values // 1-based, may be sparse
    const arr = []
    for (let i = 1; i < vals.length; i++) arr.push(cellValue(vals[i]))
    out[n - 1] = arr
  })
  for (let i = 0; i < out.length; i++) if (!out[i]) out[i] = []
  return out
}

// Finds the header row (within the first 15 rows) that contains all wanted columns.
function findHeader(rows, wanted) {
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const idx = {}
    const cells = rows[r].map((c) => norm(str(c)))
    for (const [key, label] of Object.entries(wanted)) {
      const j = cells.indexOf(norm(label))
      if (j >= 0) idx[key] = j
    }
    if (Object.keys(wanted).every((k) => k in idx)) return { row: r, idx, cells }
  }
  return null
}
const colOf = (cells, label) => cells.indexOf(norm(label))

// --- sales file ------------------------------------------------------------
// sheets: [{ name, rows }] where rows come from sheetRows()
export function readSales(sheets) {
  const raw = [], combined = [], perRegion = []
  for (const s of sheets) {
    const h1 = findHeader(s.rows, { district: 'Sales District', group: 'Sales Group', cid: 'Customer ID', amount: 'Net Sales Amount', basket: 'Basket' })
    if (h1) { raw.push({ s, h: h1 }); continue }
    const h2 = findHeader(s.rows, { region: 'Sales Region', district: 'Sales District', group: 'Sales Group', cid: 'Customer ID', b1: 'Basket 1', b2: 'Basket 2', b3: 'Other Than Basket' })
    if (h2) { combined.push({ s, h: h2 }); continue }
    const h3 = findHeader(s.rows, { district: 'Sales District', group: 'Sales Group', cid: 'Customer ID', b1: 'Basket 1', b2: 'Basket 2', b3: 'Other Than Basket' })
    if (h3) perRegion.push({ s, h: h3 })
  }

  const lines = [] // { region, zone, district, group, cid, name, a, b, c }
  let layout
  if (raw.length) {
    layout = `line-level sheet "${raw[0].s.name}"`
    for (const { s, h } of raw.slice(0, 1)) {
      const zi = colOf(h.cells, 'Sales Zone'), ri = colOf(h.cells, 'Sales Region'), ni = colOf(h.cells, 'Customer Name')
      for (let r = h.row + 1; r < s.rows.length; r++) {
        const row = s.rows[r]
        const cid = str(row[h.idx.cid])
        if (!cid || cid === '#') continue
        const basket = norm(str(row[h.idx.basket]))
        const amt = num(row[h.idx.amount])
        lines.push({
          zone: zi >= 0 ? str(row[zi]) : '', region: ri >= 0 ? str(row[ri]) : '',
          district: str(row[h.idx.district]), group: str(row[h.idx.group]), cid,
          name: ni >= 0 ? str(row[ni]) : '',
          a: basket === 'basket1' ? amt : 0, b: basket === 'basket2' ? amt : 0,
          c: basket === 'basket1' || basket === 'basket2' ? 0 : amt,
        })
      }
    }
  } else if (combined.length) {
    layout = `combined pivot sheet "${combined[0].s.name}"`
    for (const { s, h } of combined.slice(0, 1)) pivotLines(s, h, null, lines)
  } else if (perRegion.length) {
    layout = `${perRegion.length} region pivot sheets`
    for (const { s, h } of perRegion) {
      let region = ''
      for (let r = 0; r < h.row; r++) {
        const row = s.rows[r]
        const j = row.findIndex((c) => norm(str(c)) === 'salesregion')
        if (j >= 0) { region = str(row[j + 1]); break }
      }
      pivotLines(s, h, region || s.name, lines)
    }
  } else {
    throw new Error('Could not find customer sales in this file. It needs columns Sales District, Sales Group, Customer ID and either Basket 1 / Basket 2 / Other Than Basket, or Net Sales Amount + Basket.')
  }
  return { lines, layout }
}

function pivotLines(s, h, region, lines) {
  const ni = colOf(h.cells, 'Customer Name')
  for (let r = h.row + 1; r < s.rows.length; r++) {
    const row = s.rows[r]
    const cid = str(row[h.idx.cid])
    const district = str(row[h.idx.district])
    if (!cid || !district || /total/i.test(district)) continue
    lines.push({
      zone: '', region: region ?? str(row[h.idx.region]), district, group: str(row[h.idx.group]), cid,
      name: ni >= 0 ? str(row[ni]) : '',
      a: num(row[h.idx.b1]), b: num(row[h.idx.b2]), c: num(row[h.idx.b3]),
    })
  }
}

// --- month-wise group file -------------------------------------------------
export function readMonthGroups(sheets) {
  for (const s of sheets) {
    const h = findHeader(s.rows, { month: 'Cal. Year / Month', cid: 'Customer ID', group: 'Sales Group', district: 'Sales District', region: 'Sales Region' })
    if (!h) continue
    const out = []
    for (let r = h.row + 1; r < s.rows.length; r++) {
      const row = s.rows[r]
      const cid = str(row[h.idx.cid])
      if (!cid || cid === '#') continue
      const key = monthKey(row[h.idx.month])
      if (!key) continue
      out.push({ cid, key, label: monthLabel(key), group: str(row[h.idx.group]), district: str(row[h.idx.district]), region: str(row[h.idx.region]) })
    }
    return out
  }
  throw new Error('Could not find the month-wise group sheet. It needs columns Cal. Year / Month, Customer ID, Sales Group, Sales District, Sales Region.')
}

export function monthKey(v) {
  const x = cellValue(v)
  if (x instanceof Date) return x.getUTCFullYear() * 12 + x.getUTCMonth() + 1
  const s = String(x ?? '').trim().toUpperCase()
  let m = s.match(/^([A-Z]{3})[A-Z]*[\s\-/.]+(\d{4})$/)
  if (m && MONTHS[m[1]]) return Number(m[2]) * 12 + MONTHS[m[1]]
  m = s.match(/^(\d{1,2})[\s\-/.]+(\d{4})$/) // 11.2026
  if (m) return Number(m[2]) * 12 + Number(m[1])
  m = s.match(/^(\d{4})[\s\-/.]*(\d{1,2})$/) // 2026-11 or 202611
  if (m) return Number(m[1]) * 12 + Number(m[2])
  return null
}
const monthLabel = (key) => {
  const y = Math.floor((key - 1) / 12), m = key - y * 12
  return `${MONTH_NAMES[m]} ${y}`
}

// --- combine ---------------------------------------------------------------
export function buildCustomers(salesLines, monthRows, regionZones = DEFAULT_REGION_ZONES) {
  const warnings = []
  const zones = { ...regionZones }
  for (const l of salesLines) if (l.zone && l.region) zones[l.region] = l.zone
  const knownRegions = new Set(salesLines.map((l) => l.region).filter(Boolean))

  // Sum sales per customer, and remember every (district, group) they appear under.
  const cust = new Map()
  for (const l of salesLines) {
    let c = cust.get(l.cid)
    if (!c) { c = { cid: l.cid, name: l.name, a: 0, b: 0, c: 0, places: new Map() }; cust.set(l.cid, c) }
    if (l.name) c.name = l.name
    c.a += l.a; c.b += l.b; c.c += l.c
    const k = `${l.region}|${l.district}|${l.group}`
    if (!c.places.has(k)) c.places.set(k, { region: l.region, district: l.district, group: l.group })
  }

  // Latest month per customer, only inside the sales regions of this app.
  const latest = new Map()
  for (const m of monthRows) {
    if (!knownRegions.has(m.region)) continue
    const cur = latest.get(m.cid)
    if (!cur || m.key >= cur.key) latest.set(m.cid, m)
  }

  const rows = []
  let fromSales = 0
  for (const c of cust.values()) {
    const places = [...c.places.values()]
    let place = latest.get(c.cid)
    let latestMonth = place?.label ?? null
    if (!place) { place = places[places.length - 1]; fromSales++ }
    const groupsSeen = [...new Set(places.map((p) => p.group))]
    const moved = places.length > 1
    rows.push({
      customer_id: c.cid,
      customer_name: c.name,
      zone: zones[place.region] ?? null,
      region: place.region,
      district: place.district,
      sales_group: place.group,
      cat_a: round2(c.a), cat_b: round2(c.b), cat_c: round2(c.c),
      moved_from: moved ? groupsSeen.join(' / ') : null,
      latest_month: latestMonth,
    })
  }
  if (fromSales) warnings.push(`${fromSales} customers were not in the month-wise file; they stay under the group shown in the sales file.`)
  const noZone = new Set(rows.filter((r) => !r.zone).map((r) => r.region))
  if (noZone.size) warnings.push(`No zone known for region(s): ${[...noZone].join(', ')}. Zone-level users will not see these customers.`)
  rows.sort((x, y) => (x.region + x.district + x.sales_group + x.customer_id).localeCompare(y.region + y.district + y.sales_group + y.customer_id))
  return { rows, warnings, moved: rows.filter((r) => r.moved_from).length }
}

const round2 = (x) => Math.round(x * 100) / 100
