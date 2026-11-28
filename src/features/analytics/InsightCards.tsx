import { Link } from 'react-router-dom'
import { Card } from '../../components/Card'
import { usePhotos } from '../../hooks/useTracking'
import {
  formatWeight,
  heightFromCm,
  heightUnit,
  roundForDisplay,
  weightFromKg,
  weightUnit,
} from '../../lib/units'
import type { UnitSystem } from '../../types/db'
import { APPETITE_LABELS, SIDE_EFFECT_LABELS } from '../checkin/CheckinScreen'
import { PhotoImage } from '../photos/PhotoImage'
import { formatDay } from '../photos/PhotosScreen'
import { AnalyticsBarChart, AnalyticsLineChart } from './AnalyticsCharts'
import { SHORT_SLEEP_HOURS } from './insights'
import type {
  ActivitySleepSummary,
  ConsistencySummary,
  DayStatus,
  ExpectedLossResult,
  FastingInsights,
  MeasureTrend,
  MeasurementSummary,
  MedicationInsights,
  PlateauSummary,
  ReportArea,
  ReportCard,
  ReportLine,
  WeekdayPoint,
} from './insights'
import type { AnalyticsDailyRow, AnalyticsDateRange } from './types'
import { EmptyState, InlineMetric, SectionHeading } from './ui'

const kcal = (value: number) => `${Math.round(value).toLocaleString()} kcal`
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const WEEKDAYS_LONG = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays']

// ─── Weekly report card ─────────────────────────────────────────────────────

const AREA_LABELS: Record<ReportArea, string> = {
  logging: 'Logging',
  calories: 'Calories',
  protein: 'Protein',
  hydration: 'Hydration',
  training: 'Training',
  weight: 'Weight pace',
}

const FOCUS_COPY: Record<ReportArea, string> = {
  logging: 'Log every meal, including on the days that go off plan.',
  calories: 'Aim for one more day at or under your calorie goal.',
  protein: 'Add a protein-rich food to the meal where you get the least.',
  hydration: 'Keep water within reach and log it as you go.',
  training: 'Put your workouts in Plans so each one has a day.',
  weight: 'Check your logging is complete before changing your calorie goal.',
}

function reportDetail(line: ReportLine, paceText: string | null): string {
  if (line.area === 'weight') return paceText ?? 'Needs more weigh-ins'
  if (line.grade === null) {
    if (line.area === 'protein') return 'Set a protein goal in Profile'
    if (line.area === 'hydration') return 'No water logged'
    return 'Nothing logged'
  }
  switch (line.area) {
    case 'logging':
      return `Meals logged on ${line.done} of ${line.of} days`
    case 'calories':
      return `${line.done} of ${line.of} logged days at or under goal`
    case 'protein':
    case 'hydration':
      return `${line.done} of ${line.of} days at goal`
    default:
      return `${line.done} of ${line.of} workouts`
  }
}

export function ReportCardView({
  card,
  paceText,
}: {
  card: ReportCard
  paceText: string | null
}) {
  return (
    <Card padding="lg">
      <div className="report-head">
        <SectionHeading
          id="report-heading"
          title="Weekly report card"
          hint="Each area is graded on this week's logs against your goals."
        />
        {card.overall && (
          <span className={`report-grade overall grade-${card.overall}`} aria-label={`Overall grade ${card.overall}`}>
            {card.overall}
          </span>
        )}
      </div>
      <ul className="report-list">
        {card.lines.map((line) => (
          <li key={line.area}>
            <span className={`report-grade grade-${line.grade ?? 'none'}`}>{line.grade ?? '–'}</span>
            <span>
              <strong>{AREA_LABELS[line.area]}</strong>
              <small>{reportDetail(line, paceText)}</small>
            </span>
          </li>
        ))}
      </ul>
      {card.focus && (
        <p className="report-focus">
          <strong>Focus for next week: {AREA_LABELS[card.focus].toLowerCase()}.</strong>{' '}
          {FOCUS_COPY[card.focus]}
        </p>
      )}
    </Card>
  )
}

// ─── Plateau ────────────────────────────────────────────────────────────────

export function PlateauNote({ plateau }: { plateau: PlateauSummary }) {
  if (!plateau.stalled) return null
  const changes = plateau.changes.map((change) => {
    switch (change.kind) {
      case 'intake':
        return `logged intake is up about ${kcal(change.kcalPerDay)} a day`
      case 'workouts':
        return `you are doing about ${roundForDisplay(change.perWeek, 1)} fewer workouts a week`
      case 'logging':
        return `meals were logged on ${change.days} fewer days`
    }
  })
  return (
    <div className="analytics-callout" role="note">
      <strong>
        {plateau.pace === 'gaining'
          ? 'Your trend has drifted up over the last three weeks.'
          : 'Your trend has been flat for three weeks.'}
      </strong>
      <p>
        {changes.length > 0
          ? `Compared with the three weeks before: ${changes.join('; ')}.`
          : 'Nothing obvious changed in your logs. Stalls of a few weeks are common, and water retention can hide fat loss.'}
        {plateau.underGoal && plateau.averageCalories !== null &&
          ` Logged intake averages ${kcal(plateau.averageCalories)}, at or under your goal, so unlogged food or portion sizes are worth a check.`}
      </p>
    </div>
  )
}

// ─── Expected against actual ────────────────────────────────────────────────

export function ExpectedLossBlock({
  expected,
  unitSystem,
}: {
  expected: ExpectedLossResult
  unitSystem: UnitSystem
}) {
  const result = expected.result
  if (!result) return <p className="analytics-muted">{expected.reason}</p>
  const change = (kg: number) => {
    const value = roundForDisplay(weightFromKg(kg, unitSystem), 1)
    return `${value > 0 ? '+' : ''}${value} ${weightUnit(unitSystem)}`
  }
  const gap = Math.round(Math.abs(result.gapCaloriesPerDay))
  return (
    <>
      <div className="analytics-inline-metrics compact">
        <InlineMetric label="Expected" value={change(result.expectedKg)} />
        <InlineMetric label="Actual" value={change(result.actualKg)} />
        <InlineMetric label="Gap / day" value={gap < 50 ? 'On track' : kcal(gap)} />
      </div>
      <p className="wellness-detail">
        {`Over ${result.spanDays} days, burning an estimated ${kcal(result.estimatedBurn)} a day. `}
        {gap < 50
          ? 'Your logs and the scale agree.'
          : result.gapCaloriesPerDay > 0
            ? `The scale moved less than your logs predict, as if about ${kcal(gap)} a day went unlogged or the burn estimate is high.`
            : `The scale moved more than your logs predict, so you may burn about ${kcal(gap)} a day more than estimated.`}
        {result.sexAssumed && ' Set your sex in Profile for a closer estimate.'}
      </p>
    </>
  )
}

// ─── Consistency ────────────────────────────────────────────────────────────

const STATUS_LABELS: Record<DayStatus, string> = {
  on: 'At or under goal',
  over: 'Over goal',
  other: 'Other logs only',
  none: 'Nothing logged',
}

export function ConsistencyCard({ summary }: { summary: ConsistencySummary }) {
  const weeks = Math.ceil(summary.cells.length / 7)
  return (
    <Card padding="lg">
      <SectionHeading
        id="consistency-heading"
        title="Consistency"
        hint="Each square is a day, with weeks running left to right and Monday at the top."
      />
      <div className="analytics-inline-metrics">
        <InlineMetric label="Days logged" value={`${summary.loggedDays}/${summary.totalDays}`} />
        <InlineMetric label="Current streak" value={`${summary.currentStreak} d`} />
        <InlineMetric label="Longest streak" value={`${summary.longestStreak} d`} />
      </div>
      <div
        className="heatmap"
        style={{ gridTemplateColumns: `repeat(${weeks}, minmax(0, 22px))` }}
        role="img"
        aria-label={`Meals logged on ${summary.loggedDays} of ${summary.totalDays} days. Current streak ${summary.currentStreak} days, longest ${summary.longestStreak}.`}
      >
        {summary.cells.map((cell, index) =>
          cell === null ? (
            <span key={`pad-${index}`} className="heatmap-cell empty" />
          ) : (
            <span
              key={cell.day}
              className={`heatmap-cell ${cell.status}`}
              title={`${formatDay(cell.day)}: ${cell.calories === null ? STATUS_LABELS[cell.status] : kcal(cell.calories)}`}
            />
          ),
        )}
      </div>
      <ul className="analytics-legend">
        {(Object.keys(STATUS_LABELS) as DayStatus[]).map((status) => (
          <li key={status}>
            <span className={`analytics-legend-swatch heatmap-cell ${status}`} />
            {STATUS_LABELS[status]}
          </li>
        ))}
      </ul>
    </Card>
  )
}

// ─── Weekday pattern ────────────────────────────────────────────────────────

export function WeekdayCard({
  points,
  highest,
  calorieGoal,
}: {
  points: WeekdayPoint[]
  highest: WeekdayPoint | null
  calorieGoal: number
}) {
  return (
    <Card padding="lg">
      <SectionHeading title="By day of the week" hint="Average calories on logged days." />
      <AnalyticsBarChart
        data={points.map((point) => ({ weekday: String(point.weekday), calories: point.average }))}
        xKey="weekday"
        series={[{ dataKey: 'calories', label: 'Average calories', color: 'var(--terracotta)' }]}
        referenceLine={{ value: calorieGoal, label: `Goal ${calorieGoal.toLocaleString()} kcal` }}
        xTickFormatter={(value) => WEEKDAYS[Number(value) - 1]}
        tooltipLabelFormatter={(value) => WEEKDAYS_LONG[Number(value) - 1]}
        valueFormatter={kcal}
        ariaLabel="Average calories by day of the week."
      />
      {highest && highest.average !== null && (
        <p className="wellness-detail">
          {`${WEEKDAYS_LONG[highest.weekday - 1]} run highest at ${kcal(highest.average)}`}
          {highest.overGoal > 0
            ? `, over goal on ${highest.overGoal} of ${highest.days}.`
            : ', still within goal.'}
        </p>
      )}
    </Card>
  )
}

// ─── Fasting ────────────────────────────────────────────────────────────────

export function FastingCard({ fasting }: { fasting: FastingInsights }) {
  const hours = (value: number | null) => (value === null ? '—' : `${roundForDisplay(value, 1)} h`)
  const difference =
    fasting.fastingDayCalories !== null && fasting.otherDayCalories !== null
      ? fasting.fastingDayCalories - fasting.otherDayCalories
      : null
  return (
    <Card padding="lg">
      <SectionHeading id="fasting-heading" title="Fasting" hint="Finished fasts, counted on the day they ended." />
      {fasting.count > 0 ? (
        <>
          <div className="analytics-inline-metrics">
            <InlineMetric label="Average" value={hours(fasting.averageHours)} />
            <InlineMetric label="Longest" value={hours(fasting.longestHours)} />
            <InlineMetric
              label="Goal met"
              value={fasting.goalPercent === null ? '—' : `${Math.round(fasting.goalPercent)}%`}
            />
          </div>
          <AnalyticsBarChart
            data={fasting.points.map((point) => ({ day: point.day, hours: point.hours }))}
            xKey="day"
            series={[{ dataKey: 'hours', label: 'Hours fasted', color: 'var(--plum)' }]}
            valueFormatter={(value) => `${roundForDisplay(value, 1)} h`}
            ariaLabel={`${fasting.count} fasts averaging ${hours(fasting.averageHours)}.`}
          />
          <p className="wellness-detail">
            {`${fasting.count} ${fasting.count === 1 ? 'fast' : 'fasts'}. `}
            {difference !== null &&
              (Math.abs(difference) < 25
                ? 'You eat about the same on fasting days as on other days.'
                : `On fasting days you eat ${kcal(Math.abs(difference))} ${difference < 0 ? 'less' : 'more'} than on other days.`)}
          </p>
        </>
      ) : (
        <EmptyState
          title="No fasts in this range"
          body="Finish a fast to see how long you fast and how it lines up with what you eat."
          to="/fasting"
          action="Start a fast"
        />
      )}
    </Card>
  )
}

// ─── Body measurements ──────────────────────────────────────────────────────

export function MeasurementsCard({
  summary,
  unitSystem,
}: {
  summary: MeasurementSummary
  unitSystem: UnitSystem
}) {
  const unit = heightUnit(unitSystem)
  const length = (trend: MeasureTrend) =>
    trend.latest === null ? '—' : `${roundForDisplay(heightFromCm(trend.latest, unitSystem), 1)} ${unit}`
  const lengthChange = (trend: MeasureTrend) => {
    if (trend.change === null) return null
    const value = roundForDisplay(heightFromCm(trend.change, unitSystem), 1)
    return `${value > 0 ? '+' : ''}${value} ${unit}`
  }
  const hasAny = summary.points.length > 0
  const waistChange = lengthChange(summary.waist)
  const fatChange =
    summary.bodyFat.change === null
      ? null
      : `${summary.bodyFat.change > 0 ? '+' : ''}${roundForDisplay(summary.bodyFat.change, 1)} points`

  return (
    <Card padding="lg">
      <SectionHeading title="Measurements" hint="Progress the scale can miss." />
      {hasAny ? (
        <>
          <div className="analytics-inline-metrics">
            <InlineMetric label="Waist" value={length(summary.waist)} />
            <InlineMetric label="Hips" value={length(summary.hips)} />
            <InlineMetric
              label="Body fat"
              value={summary.bodyFat.latest === null ? '—' : `${roundForDisplay(summary.bodyFat.latest, 1)}%`}
            />
          </div>
          <AnalyticsLineChart
            data={summary.points.map((point) => ({
              day: point.day,
              waist: point.waist === null ? null : heightFromCm(point.waist, unitSystem),
              hips: point.hips === null ? null : heightFromCm(point.hips, unitSystem),
            }))}
            xKey="day"
            series={[
              { dataKey: 'waist', label: 'Waist', color: 'var(--sage-deep)' },
              { dataKey: 'hips', label: 'Hips', color: 'var(--plum)' },
            ]}
            valueFormatter={(value) => `${roundForDisplay(value, 1)} ${unit}`}
            ariaLabel="Waist and hip measurements over time."
          />
          <p className="wellness-detail">
            {waistChange && `Waist ${waistChange} in this range. `}
            {fatChange && `Body fat ${fatChange}. `}
            {summary.waistToHeight !== null &&
              `Waist-to-height ratio ${roundForDisplay(summary.waistToHeight, 2)}; under 0.5 is the usual guide.`}
          </p>
          <Link className="analytics-card-link" to="/log/measurements">
            Add a measurement <span aria-hidden="true">→</span>
          </Link>
        </>
      ) : (
        <EmptyState
          title="No measurements in this range"
          body="Waist, hips and body fat show change when the scale stalls."
          to="/log/measurements"
          action="Log measurements"
        />
      )}
    </Card>
  )
}

// ─── Medication ─────────────────────────────────────────────────────────────

export function MedicationCard({ medication }: { medication: MedicationInsights }) {
  const latest = medication.latest
  const hasRatings = medication.bySinceDose.length > 0
  const scale = (value: number, labels: string[]) =>
    `${roundForDisplay(value, 1)} (${labels[Math.min(4, Math.max(0, Math.round(value) - 1))].toLowerCase()})`
  return (
    <Card padding="lg">
      <SectionHeading
        title="Medication"
        hint="Doses are marked on the weight chart. Ratings come from your daily check-ins."
      />
      {latest ? (
        <>
          <div className="analytics-inline-metrics pairs">
            <InlineMetric label="Latest dose" value={`${latest.doseMg} mg`} />
            <InlineMetric label="Doses in range" value={String(medication.markers.length)} />
          </div>
          {hasRatings ? (
            <AnalyticsLineChart
              data={medication.bySinceDose.map((point) => ({
                since: String(point.daysSince),
                appetite: point.appetite,
                sideEffects: point.sideEffects,
              }))}
              xKey="since"
              series={[
                { dataKey: 'appetite', label: 'Appetite', color: 'var(--terracotta)' },
                { dataKey: 'sideEffects', label: 'Side effects', color: 'var(--plum)' },
              ]}
              xTickFormatter={(value) => (value === '0' ? 'Dose day' : `+${value}d`)}
              tooltipLabelFormatter={(value) =>
                value === '0' ? 'Dose day' : `${value} ${value === '1' ? 'day' : 'days'} after a dose`
              }
              valueFormatter={(value, key) =>
                scale(value, key === 'appetite' ? APPETITE_LABELS : SIDE_EFFECT_LABELS)
              }
              ariaLabel="Average appetite and side-effect ratings by days since the last dose."
            />
          ) : (
            <p className="analytics-muted">
              Rate appetite and side effects in your daily check-in to see how they move through the days after a dose.
            </p>
          )}
          <p className="wellness-detail">
            {`${latest.name}, last taken ${formatDay(latest.day)}. Ratings run 1 to 5. `}
            Bring this pattern to your prescriber; they decide on dosing.
          </p>
          <Link className="analytics-card-link" to="/log/medication">
            Log a dose <span aria-hidden="true">→</span>
          </Link>
        </>
      ) : (
        <EmptyState
          title="No doses logged"
          body="Log each dose to mark it on your weight chart and see appetite and side effects by days since."
          to="/log/medication"
          action="Log a dose"
        />
      )}
    </Card>
  )
}

// ─── Steps and sleep ────────────────────────────────────────────────────────

export function StepsCard({ activity }: { activity: ActivitySleepSummary }) {
  return (
    <Card padding="lg">
      <SectionHeading title="Steps" />
      {activity.stepPoints.length > 0 ? (
        <>
          <strong className="wellness-value">
            {Math.round(activity.averageSteps ?? 0).toLocaleString()}
          </strong>
          <p className="wellness-detail">{`Average over ${activity.stepPoints.length} logged days`}</p>
          <AnalyticsBarChart
            data={activity.stepPoints}
            xKey="day"
            series={[{ dataKey: 'steps', label: 'Steps', color: 'var(--ember)' }]}
            ariaLabel="Steps by day."
          />
        </>
      ) : (
        <p className="analytics-muted">No steps logged in this range.</p>
      )}
      <Link className="analytics-card-link" to="/log/check-in">
        Add a check-in <span aria-hidden="true">→</span>
      </Link>
    </Card>
  )
}

export function SleepCard({ activity }: { activity: ActivitySleepSummary }) {
  const after =
    activity.caloriesAfterShortSleep !== null && activity.caloriesAfterLongerSleep !== null
      ? activity.caloriesAfterShortSleep - activity.caloriesAfterLongerSleep
      : null
  return (
    <Card padding="lg">
      <SectionHeading title="Sleep" />
      {activity.sleepPoints.length > 0 ? (
        <>
          <strong className="wellness-value">
            {`${roundForDisplay(activity.averageSleepHours ?? 0, 1)} h`}
          </strong>
          <p className="wellness-detail">
            {`${activity.shortNights} of ${activity.sleepPoints.length} nights under ${SHORT_SLEEP_HOURS} h. `}
            {after !== null &&
              (Math.abs(after) < 25
                ? 'You eat about the same after short nights.'
                : `After a short night you eat ${kcal(Math.abs(after))} ${after > 0 ? 'more' : 'less'}.`)}
          </p>
          <AnalyticsLineChart
            data={activity.sleepPoints}
            xKey="day"
            series={[{ dataKey: 'hours', label: 'Sleep', color: 'var(--plum)' }]}
            referenceLine={{ value: SHORT_SLEEP_HOURS, label: `${SHORT_SLEEP_HOURS} h` }}
            valueFormatter={(value) => `${roundForDisplay(value, 2)} h`}
            ariaLabel="Hours slept by night."
          />
        </>
      ) : (
        <p className="analytics-muted">No sleep logged in this range.</p>
      )}
      <Link className="analytics-card-link" to="/log/check-in">
        Add a check-in <span aria-hidden="true">→</span>
      </Link>
    </Card>
  )
}

// ─── Progress photos ────────────────────────────────────────────────────────

export function PhotosCard({
  range,
  rows,
  unitSystem,
}: {
  range: AnalyticsDateRange
  rows: AnalyticsDailyRow[]
  unitSystem: UnitSystem
}) {
  const photos = usePhotos()
  // Newest first from the API; compare the oldest and newest in the range.
  const inRange = (photos.data ?? []).filter(
    (photo) => photo.taken_on >= range.start && photo.taken_on <= range.end,
  )
  const pair = inRange.length > 1 ? [inRange.at(-1)!, inRange[0]] : inRange
  // The weigh-in on the photo's day, or the closest one before it in the range.
  const weightOn = (day: string) =>
    rows.filter((row) => row.weight_kg !== null && row.day <= day).at(-1)?.weight_kg ?? null

  return (
    <Card padding="lg">
      <SectionHeading
        title="Progress photos"
        hint={pair.length > 1 ? 'The first and latest photo in this range.' : undefined}
      />
      {pair.length > 0 ? (
        <>
          <div className="photo-compare">
            {pair.map((photo) => {
              const weight = weightOn(photo.taken_on)
              const date = formatDay(photo.taken_on)
              return (
                <figure key={photo.id}>
                  <PhotoImage id={photo.id} alt={`Progress photo from ${date}`} />
                  <figcaption>
                    <strong>{date}</strong>
                    {weight !== null && <span>{formatWeight(weight, unitSystem, 1)}</span>}
                  </figcaption>
                </figure>
              )
            })}
          </div>
          <Link className="analytics-card-link" to="/log/photos">
            {pair.length > 1 ? 'All photos' : 'Add another to compare'} <span aria-hidden="true">→</span>
          </Link>
        </>
      ) : (
        <EmptyState
          title="No photos in this range"
          body="A photo every week or two, same spot and light, shows change the numbers don't."
          to="/log/photos"
          action="Add a photo"
        />
      )}
    </Card>
  )
}
