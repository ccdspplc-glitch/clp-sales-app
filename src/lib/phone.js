// Same rules as public.normalize_phone() in the database.
export function normalizePhone(p) {
  const d = String(p ?? '').replace(/[^0-9]/g, '')
  if (/^01[0-9]{9}$/.test(d)) return '88' + d
  if (/^1[0-9]{9}$/.test(d)) return '880' + d
  return d
}
export const isValidPhone = (p) => /^8801[0-9]{9}$/.test(normalizePhone(p))
export const phoneEmail = (p) => normalizePhone(p) + '@phone.clp-app.local'
export const displayPhone = (p) => {
  const n = normalizePhone(p)
  return n.startsWith('880') ? '0' + n.slice(3) : n
}
export function randomPin() {
  const a = new Uint32Array(1)
  crypto.getRandomValues(a)
  return String(a[0] % 1000000).padStart(6, '0')
}
