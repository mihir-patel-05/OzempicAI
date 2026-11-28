import { useState } from 'react'
import { Banner } from '../../components/Banner'
import { Card } from '../../components/Card'
import { Field } from '../../components/Field'
import { IconButton } from '../../components/IconButton'
import { SectionHeader } from '../../components/PageHeader'
import { PrimaryButton } from '../../components/PrimaryButton'
import { ScreenHeader } from '../../components/ScreenHeader'
import {
  useAddMeasurement,
  useDeleteMeasurement,
  useMeasurements,
} from '../../hooks/useTracking'
import { useUnitSystem } from '../../hooks/useUserProfile'
import { heightFromCm, heightToCm, heightUnit, roundForDisplay } from '../../lib/units'
import type { BodyMeasurement, UnitSystem } from '../../types/db'

/** A typed amount within a range, null when blank, undefined when unusable. */
function parseAmount(value: string, min: number, max: number): number | null | undefined {
  if (value.trim() === '') return null
  const n = Number(value)
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined
}

export function MeasurementsScreen() {
  const logs = useMeasurements()
  const add = useAddMeasurement()
  const remove = useDeleteMeasurement()
  const unitSystem = useUnitSystem()
  const unit = heightUnit(unitSystem)
  const [waist, setWaist] = useState('')
  const [hips, setHips] = useState('')
  const [bodyFat, setBodyFat] = useState('')
  const [error, setError] = useState<string | null>(null)

  const maxLength = unitSystem === 'imperial' ? 196 : 500
  const waistValue = parseAmount(waist, 1, maxLength)
  const hipsValue = parseAmount(hips, 1, maxLength)
  const bodyFatValue = parseAmount(bodyFat, 1, 80)
  const values = [waistValue, hipsValue, bodyFatValue]
  const canSubmit = !values.includes(undefined) && values.some((value) => value != null)

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!canSubmit) return
    setError(null)
    const toCm = (value: number | null | undefined) =>
      value == null ? null : Math.round(heightToCm(value, unitSystem) * 10) / 10
    try {
      await add.mutateAsync({
        waist_cm: toCm(waistValue),
        hips_cm: toCm(hipsValue),
        body_fat_percent: bodyFatValue ?? null,
      })
      setWaist('')
      setHips('')
      setBodyFat('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save.')
    }
  }

  const rows = logs.data ?? []

  return (
    <div className="screen-stack">
      <ScreenHeader
        title="Measurements"
        subtitle="Progress the scale can miss. Fill in whichever you measured."
      />
      <div className="tracker-grid">
        <Card padding="lg">
          <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 'var(--space-ms)' }}>
              <Field label={`Waist (${unit})`} value={waist} onChange={setWaist} type="number" inputMode="decimal" step="0.1" min="1" placeholder="Optional" />
              <Field label={`Hips (${unit})`} value={hips} onChange={setHips} type="number" inputMode="decimal" step="0.1" min="1" placeholder="Optional" />
            </div>
            <Field label="Body fat (%)" value={bodyFat} onChange={setBodyFat} type="number" inputMode="decimal" step="0.1" min="1" max="80" placeholder="Optional" hint="From a smart scale, calipers or a scan." />
            {error && <Banner tone="error">{error}</Banner>}
            <PrimaryButton type="submit" loading={add.isPending} disabled={!canSubmit}>
              Log measurements
            </PrimaryButton>
          </form>
        </Card>

        <Card padding="lg">
          <SectionHeader title="History" meta={rows.length ? `${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}` : undefined} />
          {logs.isLoading && <p className="empty-note">Loading…</p>}
          {logs.isError && <Banner tone="error">Measurements could not be loaded.</Banner>}
          {!logs.isLoading && !logs.isError && rows.length === 0 && (
            <p className="empty-note">No measurements logged yet.</p>
          )}
          <ul className="row-list">
            {rows.map((row) => {
              const date = formatDate(row.logged_at)
              return (
                <li key={row.id}>
                  <span className="row-dot" style={{ background: 'var(--sage-deep)' }} aria-hidden="true" />
                  <div className="row-main">
                    <div className="row-title">{describe(row, unitSystem)}</div>
                    <div className="row-meta">{date}</div>
                  </div>
                  <IconButton icon="trash" tone="danger" label={`Delete measurements from ${date}`} onClick={() => remove.mutate(row.id)} style={{ marginRight: -10 }} />
                </li>
              )
            })}
          </ul>
        </Card>
      </div>
    </div>
  )
}

function describe(row: BodyMeasurement, unitSystem: UnitSystem): string {
  const unit = heightUnit(unitSystem)
  const length = (cm: number) => `${roundForDisplay(heightFromCm(cm, unitSystem), 1)} ${unit}`
  return [
    row.waist_cm !== null && `Waist ${length(row.waist_cm)}`,
    row.hips_cm !== null && `Hips ${length(row.hips_cm)}`,
    row.body_fat_percent !== null && `Body fat ${roundForDisplay(row.body_fat_percent, 1)}%`,
  ]
    .filter(Boolean)
    .join(' · ')
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
}
