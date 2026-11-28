import { IconButton } from '../../components/IconButton'
import { shiftDateKey } from '../../lib/date'
import { resolveWeekStart, weekLabel, weekStartKey } from './range'

/**
 * Which week Analytics shows: step a week back or forward, or jump to the
 * week of any past day with the native date picker. Future weeks are off
 * limits.
 */
export function WeekPicker({
  value,
  todayKey,
  onChange,
}: {
  /** The Monday of the week on show. */
  value: string
  todayKey: string
  onChange: (weekStart: string) => void
}) {
  const thisWeek = weekStartKey(todayKey)
  const isThisWeek = value === thisWeek

  return (
    <div className="week-picker">
      <div className="day-picker">
        <IconButton
          icon="chevron"
          label="Previous week"
          className="day-picker-prev"
          onClick={() => onChange(shiftDateKey(value, -7))}
        />
        <div className="day-picker-main">
          <span className="day-picker-label" aria-live="polite">
            {weekLabel(value, todayKey)}
          </span>
          <input
            type="date"
            className="field-input day-picker-input"
            aria-label="Jump to the week of this day"
            value={value}
            max={todayKey}
            required
            onChange={(e) => {
              // Clearing the field (or typing half a date) leaves it blank; ignore that.
              if (e.target.value) onChange(resolveWeekStart(e.target.value, todayKey))
            }}
          />
        </div>
        <IconButton
          icon="chevron"
          label="Next week"
          disabled={isThisWeek}
          onClick={() => onChange(shiftDateKey(value, 7))}
        />
      </div>
      {!isThisWeek && (
        <button
          type="button"
          className="chip day-picker-today"
          onClick={() => onChange(thisWeek)}
        >
          Back to this week
        </button>
      )}
    </div>
  )
}
