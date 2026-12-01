/** The bingo account's number, then every account's in parentheses (feature 081, FR-001). */
export function StatValue({
  value,
  total,
  className,
}: {
  value: string
  /** Null hides the parentheses (no alts, so both numbers are the same). */
  total: string | null
  className: string
}) {
  return (
    <>
      <strong className={`tabular-nums text-rs-gold-bright ${className}`}>{value}</strong>
      {total !== null && (
        <span className="ml-1 text-xs font-normal tabular-nums text-rs-muted">({total})</span>
      )}
    </>
  )
}
