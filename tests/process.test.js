// Run: node --test tests/  (set SALES_FILE and MONTH_FILE to run the real-file check)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import { readSales, readMonthGroups, buildCustomers, sheetRows, monthKey } from '../src/lib/process.js'
import { incentive, nextSlab } from '../src/lib/incentive.js'
import { normalizePhone } from '../src/lib/phone.js'

const A = { slab1_from: 25000, slab1_rate: 0.03, slab2_from: 40000, slab2_rate: 0.035 }

test('slabs apply the higher rate to the whole amount', () => {
  assert.equal(incentive(24999, A), 0)
  assert.equal(incentive(25000, A), 750)
  assert.equal(incentive(45000, A), 1575)
  assert.deepEqual(nextSlab(30000, A), { need: 10000, rate: 0.035 })
  assert.equal(nextSlab(40000, A), null)
})

test('month labels and phones parse', () => {
  assert.equal(monthKey('NOV 2026'), 2026 * 12 + 11)
  assert.equal(monthKey('2026-03'), 2026 * 12 + 3)
  assert.equal(normalizePhone('+880 1711-000000'), '8801711000000')
  assert.equal(normalizePhone('01711000000'), '8801711000000')
})

test('moved customer goes to latest group with combined sales', () => {
  const sales = [{ name: 'Pabna-PE', rows: [
    ['Sales Region', 'Pabna-PE'], [], ['Sum of Net Sales Amount'],
    ['Sales District', 'Sales Group', 'Customer ID', 'Customer Name', 'Basket 1', 'Basket 2', 'Other Than Basket', 'Grand Total'],
    ['Kushtia-PE', 'Bheramara-PE', '191108', 'Mothurapur', 10000, 0, 0, 10000],
    ['Kushtia-PE', 'Daulatpur-PE', '191108', 'Mothurapur', 20000, 0, 0, 20000],
    ['Grand Total', null, null, null, 30000, 0, 0, 30000],
  ] }]
  const months = [{ name: 'Sheet1', rows: [
    ['Cal. Year / Month', 'Customer ID', 'Customer Name', 'Sales Group', 'Sales District', 'Sales Region'],
    ['MAR 2026', '191108', 'M', 'Daulatpur-PE', 'Kushtia-PE', 'Pabna-PE'],
    ['OCT 2026', '191108', 'M', 'Bheramara-PE', 'Kushtia-PE', 'Pabna-PE'],
    ['DEC 2026', '191108', 'M', 'Other-Orga', 'Orga-SD', 'Orga-PE-RG'],
  ] }]
  const { lines } = readSales(sales)
  const { rows } = buildCustomers(lines, readMonthGroups(months))
  assert.equal(rows.length, 1)
  assert.equal(rows[0].sales_group, 'Bheramara-PE')
  assert.equal(rows[0].cat_a, 30000)
  assert.equal(rows[0].zone, 'Zone-B PE')
  assert.equal(rows[0].latest_month, 'Oct 2026')
})

const { SALES_FILE, MONTH_FILE } = process.env
test('real files match the checked totals', { skip: !SALES_FILE }, async () => {
  const load = async (p) => {
    const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(p)
    return wb.worksheets.map((ws) => ({ name: ws.name, rows: sheetRows(ws) }))
  }
  const { lines, layout } = readSales(await load(SALES_FILE))
  const { rows, moved, warnings } = buildCustomers(lines, readMonthGroups(await load(MONTH_FILE)))
  const total = rows.reduce((s, r) => s + r.cat_a + r.cat_b + r.cat_c, 0)
  console.log(layout, rows.length, Math.round(total), moved, warnings)
  assert.equal(rows.length, 14809)
  assert.equal(Math.round(total), 2480336845)
  assert.equal(moved, 1129) // 8 more appear twice under the same group in the pivot; not moves
  const c = rows.find((r) => r.customer_id === '194169')
  assert.equal(c.sales_group, 'Panchagarh-PE')
})
