import { Link } from 'react-router-dom'
import { SectionHeader } from '../../components/PageHeader'

/** Small building blocks shared by the Analytics cards. */

export function InlineMetric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="metric-label">{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

export function SectionHeading({
  id,
  title,
  hint,
}: {
  id?: string
  title: string
  hint?: string
}) {
  return (
    <div style={hint ? { marginBottom: 'var(--space-ms)' } : undefined}>
      <SectionHeader id={id} title={title} />
      {hint && (
        <p
          style={{
            margin: 'calc(-1 * var(--space-sm)) 0 0',
            color: 'var(--text-tertiary)',
            fontSize: 'var(--text-xs)',
            lineHeight: 1.5,
          }}
        >
          {hint}
        </p>
      )}
    </div>
  )
}

export function EmptyState({
  title,
  body,
  to,
  action,
}: {
  title: string
  body: string
  to: string
  action: string
}) {
  return (
    <div className="analytics-empty">
      <strong>{title}</strong>
      <p>{body}</p>
      <Link to={to}>{action} →</Link>
    </div>
  )
}
