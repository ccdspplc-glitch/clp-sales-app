import { sheetRows } from '../lib/process.js'

// Reads an uploaded .xlsx into [{ name, rows }].
export async function readWorkbook(file, onStep) {
  const { default: ExcelJS } = await import('exceljs')
  onStep?.(`Reading ${file.name}…`)
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await file.arrayBuffer())
  return wb.worksheets.map((ws) => ({ name: ws.name, rows: sheetRows(ws) }))
}

export async function downloadSheet(filename, columns, rows) {
  const { default: ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Sheet1')
  ws.columns = columns
  rows.forEach((r) => ws.addRow(r))
  ws.getRow(1).font = { bold: true }
  const buf = await wb.xlsx.writeBuffer()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  a.download = filename
  a.click()
}
