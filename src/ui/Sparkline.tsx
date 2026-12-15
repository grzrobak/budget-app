/** Mini-wykres salda – wartości rysowane w prostokącie 100 × 30. */
export default function Sparkline({ values, label }: { values: readonly number[]; label: string }) {
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || 1
  const points = values
    .map((v, i) => `${(i / Math.max(1, values.length - 1)) * 100},${28 - ((v - min) / range) * 26}`)
    .join(' ')
  return (
    <svg className="sparkline" viewBox="0 0 100 30" preserveAspectRatio="none" role="img" aria-label={label}>
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
