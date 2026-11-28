import { parseDateKey, shiftDateKey, toLocalDateKey } from '../../lib/date'
import type { AnalyticsDateRange, AnalyticsRange } from './types'

export const ANALYTICS_RANGE_OPTIONS: {
  value: AnalyticsRange
  label: string
}[] = [
  { value: 'week', label: 'Week' },
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' },
  { value: '6m', label: '6 months' },
  { value: '1y', label: '1 year' },
]

type RollingRange = Exclude<AnalyticsRange, 'week'>

const RANGE_DAYS: Record<RollingRange, number> = {
  '30d': 30,
  '90d': 90,
  '6m': 183,
  '1y': 366,
}

export function isAnalyticsRange(value: unknown): value is AnalyticsRange {
  return ANALYTICS_RANGE_OPTIONS.some((option) => option.value === value)
}

export function getAnalyticsDateRange(
  range: RollingRange,
  now = new Date(),
): AnalyticsDateRange {
  const days = RANGE_DAYS[range]
  const start = new Date(now)
  start.setHours(12, 0, 0, 0)
  start.setDate(start.getDate() - (days - 1))

  return {
    start: toLocalDateKey(start),
    end: toLocalDateKey(now),
    days,
  }
}

/** The Monday of the week a day falls in, matching how charts group weeks. */
export function weekStartKey(dayKey: string): string {
  const day = parseDateKey(dayKey) ?? new Date()
  const daysFromMonday = (day.getDay() + 6) % 7
  return shiftDateKey(toLocalDateKey(day), -daysFromMonday)
}

/**
 * The week to show for a stored or picked day. Anything missing, malformed
 * or in the future falls back to the current week.
 */
export function resolveWeekStart(value: string | null, todayKey: string): string {
  if (!value || !parseDateKey(value) || value > todayKey) return weekStartKey(todayKey)
  return weekStartKey(value)
}

/** Monday to Sunday, cut off at today so the days still to come aren't counted as unlogged. */
export function getWeekDateRange(
  weekStart: string,
  todayKey: string,
): AnalyticsDateRange {
  const sunday = shiftDateKey(weekStart, 6)
  const end = sunday > todayKey ? todayKey : sunday
  const days =
    Math.round(
      (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${weekStart}T00:00:00Z`)) /
        86_400_000,
    ) + 1
  return { start: weekStart, end, days }
}

/** "This week", "Last week", or "Nov 9 – Nov 15" (with years when outside this one). */
export function weekLabel(weekStart: string, todayKey: string): string {
  const thisWeek = weekStartKey(todayKey)
  if (weekStart === thisWeek) return 'This week'
  if (weekStart === shiftDateKey(thisWeek, -7)) return 'Last week'
  const sunday = shiftDateKey(weekStart, 6)
  const sameYear =
    weekStart.slice(0, 4) === todayKey.slice(0, 4) &&
    sunday.slice(0, 4) === todayKey.slice(0, 4)
  const format = (key: string) =>
    (parseDateKey(key) ?? new Date()).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      ...(sameYear ? {} : { year: 'numeric' }),
    })
  return `${format(weekStart)} – ${format(sunday)}`
}

/**
 * The period just before a range, to compare against: the full week before
 * a week, or the same number of days before a rolling range.
 */
export function previousDateRange(
  range: AnalyticsDateRange,
  isWeek: boolean,
): AnalyticsDateRange {
  const days = isWeek ? 7 : range.days
  return {
    start: shiftDateKey(range.start, -days),
    end: shiftDateKey(range.start, -1),
    days,
  }
}
