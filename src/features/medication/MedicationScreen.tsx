import { useEffect, useState } from 'react'
import { Banner } from '../../components/Banner'
import { Card } from '../../components/Card'
import { Field } from '../../components/Field'
import { IconButton } from '../../components/IconButton'
import { SectionHeader } from '../../components/PageHeader'
import { PrimaryButton } from '../../components/PrimaryButton'
import { ScreenHeader } from '../../components/ScreenHeader'
import { useAddDose, useDeleteDose, useDoses } from '../../hooks/useTracking'
import { fromLocalInputValue, toLocalInputValue } from '../../lib/date'

export function MedicationScreen() {
  const doses = useDoses()
  const add = useAddDose()
  const remove = useDeleteDose()
  const [name, setName] = useState('')
  const [dose, setDose] = useState('')
  const [takenAt, setTakenAt] = useState(() => toLocalInputValue(Date.now()))
  const [prefilled, setPrefilled] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const rows = doses.data ?? []
  const latest = rows[0]

  // Most doses repeat the last one, so start from it.
  useEffect(() => {
    if (prefilled || !latest) return
    setName(latest.medication_name)
    setDose(String(latest.dose_mg))
    setPrefilled(true)
  }, [latest, prefilled])

  const doseValue = Number(dose)
  const takenMs = fromLocalInputValue(takenAt)
  const canSubmit =
    name.trim().length > 0 &&
    Number.isFinite(doseValue) &&
    doseValue > 0 &&
    doseValue <= 10_000 &&
    takenMs !== null

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!canSubmit || takenMs === null) return
    setError(null)
    if (takenMs > Date.now() + 60_000) {
      setError("The time taken can't be in the future.")
      return
    }
    try {
      await add.mutateAsync({
        medication_name: name.trim(),
        dose_mg: doseValue,
        taken_at: new Date(takenMs).toISOString(),
      })
      setTakenAt(toLocalInputValue(Date.now()))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save.')
    }
  }

  return (
    <div className="screen-stack">
      <ScreenHeader
        title="Medication"
        subtitle={latest ? `Last dose ${formatDateTime(latest.taken_at)}` : 'Record each dose you take'}
      />
      <div className="tracker-grid">
        <Card padding="lg">
          <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
            <Field label="Medication" value={name} onChange={setName} placeholder="Name on the label" autoCapitalize="words" maxLength={200} />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 'var(--space-ms)', alignItems: 'start' }}>
              <Field label="Dose (mg)" value={dose} onChange={setDose} type="number" inputMode="decimal" step="any" min="0" placeholder="mg" />
              <Field label="Taken" value={takenAt} onChange={setTakenAt} type="datetime-local" />
            </div>
            {error && <Banner tone="error">{error}</Banner>}
            <PrimaryButton type="submit" loading={add.isPending} disabled={!canSubmit}>
              Log dose
            </PrimaryButton>
            <p className="empty-note" style={{ margin: 0 }}>
              This is a record of what you took. For questions about dosing or side effects, ask your prescriber.
            </p>
          </form>
        </Card>

        <Card padding="lg">
          <SectionHeader title="History" meta={rows.length ? `${rows.length} ${rows.length === 1 ? 'dose' : 'doses'}` : undefined} />
          {doses.isLoading && <p className="empty-note">Loading…</p>}
          {doses.isError && <Banner tone="error">Doses could not be loaded.</Banner>}
          {!doses.isLoading && !doses.isError && rows.length === 0 && (
            <p className="empty-note">No doses logged yet.</p>
          )}
          <ul className="row-list">
            {rows.map((row) => {
              const when = formatDateTime(row.taken_at)
              const title = `${row.medication_name} · ${row.dose_mg} mg`
              return (
                <li key={row.id}>
                  <span className="row-dot" style={{ background: 'var(--saffron)' }} aria-hidden="true" />
                  <div className="row-main">
                    <div className="row-title">{title}</div>
                    <div className="row-meta">{when}</div>
                  </div>
                  <IconButton icon="trash" tone="danger" label={`Delete ${title}, ${when}`} onClick={() => remove.mutate(row.id)} style={{ marginRight: -10 }} />
                </li>
              )
            })}
          </ul>
        </Card>
      </div>
    </div>
  )
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}
