import { useEffect, useState } from 'react'
import { Banner } from '../../components/Banner'
import { Card } from '../../components/Card'
import { CapsLabel, Field } from '../../components/Field'
import { IconButton } from '../../components/IconButton'
import { SectionHeader } from '../../components/PageHeader'
import { PrimaryButton } from '../../components/PrimaryButton'
import { ScreenHeader } from '../../components/ScreenHeader'
import { useCheckins, useDeleteCheckin, useSaveCheckin } from '../../hooks/useTracking'
import { useNow } from '../../hooks/useNow'
import { toLocalDateKey } from '../../lib/date'
import type { DailyCheckin } from '../../types/db'
import { dayLabel } from '../calories/day'
import { DayPicker } from '../calories/DayPicker'

export const APPETITE_LABELS = ['Very low', 'Low', 'Normal', 'High', 'Very high']
export const SIDE_EFFECT_LABELS = ['None', 'Mild', 'Moderate', 'Strong', 'Severe']

export function CheckinScreen() {
  const todayKey = toLocalDateKey(new Date(useNow(60_000)))
  const [dayKey, setDayKey] = useState(todayKey)
  const checkins = useCheckins()
  const save = useSaveCheckin()
  const remove = useDeleteCheckin()
  const [steps, setSteps] = useState('')
  const [sleep, setSleep] = useState('')
  const [appetite, setAppetite] = useState<number | null>(null)
  const [sideEffects, setSideEffects] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const rows = checkins.data ?? []
  const existing = rows.find((row) => row.day === dayKey) ?? null
  const existingId = existing?.id ?? null

  // Show what is already saved for the day, so saving edits it rather than starting over.
  useEffect(() => {
    setSteps(existing?.steps?.toString() ?? '')
    setSleep(existing?.sleep_hours?.toString() ?? '')
    setAppetite(existing?.appetite ?? null)
    setSideEffects(existing?.side_effects ?? null)
    setError(null)
    setSaved(false)
    // Runs only when the day or its saved row changes, so typing isn't overwritten.
  }, [dayKey, existingId])

  const stepsValue = steps.trim() === '' ? null : Math.round(Number(steps))
  const sleepValue = sleep.trim() === '' ? null : Math.round(Number(sleep) * 4) / 4
  const stepsOk = stepsValue === null || (Number.isFinite(stepsValue) && stepsValue >= 0 && stepsValue <= 200_000)
  const sleepOk = sleepValue === null || (Number.isFinite(sleepValue) && sleepValue >= 0 && sleepValue <= 24)
  const hasValue = [stepsValue, sleepValue, appetite, sideEffects].some((value) => value !== null)
  const canSubmit = stepsOk && sleepOk && hasValue

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!canSubmit) return
    setError(null)
    try {
      await save.mutateAsync({
        day: dayKey,
        existingId,
        values: { steps: stepsValue, sleep_hours: sleepValue, appetite, side_effects: sideEffects },
      })
      setSaved(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save.')
    }
  }

  return (
    <div className="screen-stack">
      <ScreenHeader title="Daily check-in" subtitle="Steps, sleep and how the day felt. Fill in what you know." />
      <div className="tracker-grid">
        <div className="screen-stack">
          <DayPicker value={dayKey} todayKey={todayKey} onChange={setDayKey} />
          <Card padding="lg">
            <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 'var(--space-ms)', alignItems: 'start' }}>
                <Field label="Steps" value={steps} onChange={setSteps} type="number" inputMode="numeric" min="0" placeholder="Optional" />
                <Field label="Sleep (hours)" value={sleep} onChange={setSleep} type="number" inputMode="decimal" min="0" max="24" step="0.25" placeholder="Optional" hint="The night before" />
              </div>
              <Rating label="Appetite" labels={APPETITE_LABELS} value={appetite} onChange={setAppetite} />
              <Rating label="Side effects" labels={SIDE_EFFECT_LABELS} value={sideEffects} onChange={setSideEffects} />
              {error && <Banner tone="error">{error}</Banner>}
              {saved && <Banner tone="info">Saved.</Banner>}
              <PrimaryButton type="submit" loading={save.isPending} disabled={!canSubmit}>
                {existing ? 'Update check-in' : 'Save check-in'}
              </PrimaryButton>
            </form>
          </Card>
        </div>

        <Card padding="lg">
          <SectionHeader title="Recent days" meta={rows.length ? `${rows.length} ${rows.length === 1 ? 'day' : 'days'}` : undefined} />
          {checkins.isLoading && <p className="empty-note">Loading…</p>}
          {checkins.isError && <Banner tone="error">Check-ins could not be loaded.</Banner>}
          {!checkins.isLoading && !checkins.isError && rows.length === 0 && (
            <p className="empty-note">No check-ins yet.</p>
          )}
          <ul className="row-list">
            {rows.map((row) => {
              const label = dayLabel(row.day, todayKey)
              return (
                <li key={row.id}>
                  <span className="row-dot" style={{ background: 'var(--plum)' }} aria-hidden="true" />
                  <div className="row-main">
                    <div className="row-title">{label}</div>
                    <div className="row-meta">{describe(row)}</div>
                  </div>
                  <IconButton icon="pencil" label={`Edit check-in for ${label}`} onClick={() => setDayKey(row.day)} />
                  <IconButton icon="trash" tone="danger" label={`Delete check-in for ${label}`} onClick={() => remove.mutate(row.id)} style={{ marginRight: -10 }} />
                </li>
              )
            })}
          </ul>
        </Card>
      </div>
    </div>
  )
}

/** A 1-to-5 rating; pressing the chosen one again clears it. */
function Rating({
  label,
  labels,
  value,
  onChange,
}: {
  label: string
  labels: string[]
  value: number | null
  onChange: (value: number | null) => void
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <CapsLabel>{label}</CapsLabel>
      <div className="chip-row" role="group" aria-label={label}>
        {labels.map((text, index) => {
          const rating = index + 1
          return (
            <button
              key={text}
              type="button"
              className="chip chip-toggle"
              aria-pressed={value === rating}
              onClick={() => onChange(value === rating ? null : rating)}
            >
              {text}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function describe(row: DailyCheckin): string {
  return [
    row.steps !== null && `${row.steps.toLocaleString()} steps`,
    row.sleep_hours !== null && `${row.sleep_hours} h sleep`,
    row.appetite !== null && `Appetite ${APPETITE_LABELS[row.appetite - 1].toLowerCase()}`,
    row.side_effects !== null && `Side effects ${SIDE_EFFECT_LABELS[row.side_effects - 1].toLowerCase()}`,
  ]
    .filter(Boolean)
    .join(' · ')
}
