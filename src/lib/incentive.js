// Mirrors the customer_incentive view, plus "what it takes to reach the next slab".
export function slabFor(amount, rule) {
  if (amount >= rule.slab2_from) return { rate: rule.slab2_rate, slab: 2 }
  if (amount >= rule.slab1_from) return { rate: rule.slab1_rate, slab: 1 }
  return { rate: 0, slab: 0 }
}
export function incentive(amount, rule) {
  return Math.round(amount * slabFor(amount, rule).rate * 100) / 100
}
// For one category: how much more is needed for the next slab, and the rate it unlocks.
export function nextSlab(amount, rule) {
  if (amount >= rule.slab2_from) return null
  const target = amount >= rule.slab1_from ? rule.slab2_from : rule.slab1_from
  const rate = amount >= rule.slab1_from ? rule.slab2_rate : rule.slab1_rate
  return { need: target - amount, rate }
}

const fmt0 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })
export const tk = (x) => fmt0.format(Math.round(Number(x) || 0))
export const pct = (r) => `${(r * 100).toFixed(r * 100 % 1 ? 1 : 0)}%`
// 1,23,45,678 -> "1.23 Cr", 4,50,000 -> "4.50 L"
export function short(x) {
  const n = Number(x) || 0, a = Math.abs(n)
  if (a >= 1e7) return (n / 1e7).toFixed(2) + ' Cr'
  if (a >= 1e5) return (n / 1e5).toFixed(2) + ' L'
  return tk(n)
}
