import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Banner } from '../../components/Banner'
import { Card } from '../../components/Card'
import { PageHeader, SectionHeader } from '../../components/PageHeader'
import { SegmentedPicker } from '../../components/SegmentedPicker'
import { useAnalyticsDashboard } from '../../hooks/useAnalyticsDashboard'
import { useUnitSystem, useUserProfile } from '../../hooks/useUserProfile'
import {
  distanceFromKm,
  distanceUnit,
  formatDistance,
  formatWeight,
  roundForDisplay,
  weightFromKg,
  weightUnit,
} from '../../lib/units'
import { workoutTypeLabel } from '../workouts/constants'
import type { MealType, UnitSystem } from '../../types/db'
import { AnalyticsBarChart, AnalyticsLineChart } from './AnalyticsCharts'
import { toLocalDateKey } from '../../lib/date'
import {
  ANALYTICS_RANGE_OPTIONS,
  getAnalyticsDateRange,
  getWeekDateRange,
  isAnalyticsRange,
  resolveWeekStart,
} from './range'
import { WeekPicker } from './WeekPicker'
import {
  buildCalorieSummary,
  buildCardioSummary,
  buildEatingWindow,
  buildEnergyBalance,
  buildMealSplit,
  buildMealTiming,
  buildOverview,
  buildStrengthSummary,
  buildWeeklyActivity,
  buildWeeklyStrengthVolume,
  buildWeightSummary,
  buildWellnessSummary,
  getExerciseOptions,
  LATE_EATING_MINUTE,
  MEAL_TYPES,
} from './transform'
import type {
  AnalyticsDailyRow,
  AnalyticsRange,
  ExerciseOption,
} from './types'

const RANGE_STORAGE_KEY = 'ozempicai.analytics.range'
const WEEK_STORAGE_KEY = 'ozempicai.analytics.week'

const MEAL_LABELS: Record<MealType, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snack',
}

const MEAL_COLORS: Record<MealType, string> = {
  breakfast: 'var(--meal-breakfast)',
  lunch: 'var(--meal-lunch)',
  dinner: 'var(--meal-dinner)',
  snack: 'var(--meal-snack)',
}

export function AnalyticsScreen() {
  const [range, setRange] = useState<AnalyticsRange>(readStoredRange)
  const [strengthKey, setStrengthKey] = useState<string | null>(null)
  const [cardioKey, setCardioKey] = useState<string | null>(null)
  const todayKey = toLocalDateKey()
  const [weekStart, setWeekStart] = useState(() =>
    resolveWeekStart(sessionStorage.getItem(WEEK_STORAGE_KEY), todayKey),
  )
  const isWeek = range === 'week'
  const dateRange = isWeek
    ? getWeekDateRange(weekStart, todayKey)
    : getAnalyticsDateRange(range)
  const analytics = useAnalyticsDashboard(dateRange)
  const profile = useUserProfile()
  const unitSystem = useUnitSystem()
  const rows = analytics.data?.daily ?? []
  const exercises = analytics.data?.exercises ?? []
  const meals = analytics.data?.meals ?? []
  const calorieGoal = profile.data?.daily_calorie_goal ?? 2000

  const overview = useMemo(() => buildOverview(rows), [rows])
  const weights = useMemo(() => buildWeightSummary(rows), [rows])
  const weeklyActivity = useMemo(() => buildWeeklyActivity(rows), [rows])
  const strengthOptions = useMemo(
    () => getExerciseOptions(exercises, 'strength'),
    [exercises],
  )
  const cardioOptions = useMemo(
    () => getExerciseOptions(exercises, 'cardio'),
    [exercises],
  )

  useEffect(() => {
    sessionStorage.setItem(RANGE_STORAGE_KEY, range)
  }, [range])

  useEffect(() => {
    sessionStorage.setItem(WEEK_STORAGE_KEY, weekStart)
  }, [weekStart])

  useEffect(() => {
    if (!strengthOptions.some((option) => option.key === strengthKey)) {
      setStrengthKey(strengthOptions[0]?.key ?? null)
    }
  }, [strengthKey, strengthOptions])

  useEffect(() => {
    if (!cardioOptions.some((option) => option.key === cardioKey)) {
      setCardioKey(cardioOptions[0]?.key ?? null)
    }
  }, [cardioKey, cardioOptions])

  const strength = useMemo(
    () => buildStrengthSummary(exercises, strengthKey),
    [exercises, strengthKey],
  )
  const cardio = useMemo(
    () => buildCardioSummary(exercises, cardioKey),
    [exercises, cardioKey],
  )
  const wellness = useMemo(
    () =>
      buildWellnessSummary(
        rows,
        profile.data?.daily_water_goal_ml ?? 2500,
      ),
    [profile.data?.daily_water_goal_ml, rows],
  )
  const calorieSummary = useMemo(
    () => buildCalorieSummary(rows, calorieGoal),
    [calorieGoal, rows],
  )
  const mealTiming = useMemo(() => buildMealTiming(meals), [meals])
  const eatingWindow = useMemo(() => buildEatingWindow(meals), [meals])
  const mealSplit = useMemo(() => buildMealSplit(meals), [meals])
  const energyBalance = useMemo(() => buildEnergyBalance(rows), [rows])
  const hasData = rows.some(hasAnalyticsData)
  const activeDays = rows.filter((row) => row.workout_count > 0).length

  return (
    <div className="screen-stack analytics-screen">
      <PageHeader
        title="Analytics"
        subtitle={`${formatRange(dateRange.start, dateRange.end)} · Times use your device timezone`}
      />

      <div className="analytics-range-controls">
        <SegmentedPicker
          options={ANALYTICS_RANGE_OPTIONS}
          value={range}
          onChange={setRange}
          ariaLabel="Analytics date range"
        />
        {isWeek && (
          <Card padding="md">
            <WeekPicker
              value={weekStart}
              todayKey={todayKey}
              onChange={setWeekStart}
            />
          </Card>
        )}
      </div>

      {analytics.isLoading && <AnalyticsLoading />}
      {analytics.isError && (
        <Banner tone="error">
          Analytics could not be loaded. Try refreshing this screen.
        </Banner>
      )}

      {!analytics.isLoading && !analytics.isError && !hasData && (
        <Card padding="lg">
          <EmptyState
            title={isWeek ? 'Nothing logged this week' : 'Your trends will build here'}
            body={
              isWeek
                ? 'Pick another week above, or log weight, meals, hydration, heart rate, or a workout.'
                : 'Log weight, meals, hydration, heart rate, or a workout to start seeing progress over time.'
            }
            to="/log"
            action={isWeek ? 'Log an entry' : 'Log your first entry'}
          />
        </Card>
      )}

      {!analytics.isLoading && !analytics.isError && hasData && (
        <>
          <section aria-labelledby="analytics-overview-heading">
            <SectionHeading
              id="analytics-overview-heading"
              title="At a glance"
              hint="Only entries in the selected range are included."
            />
            <div className="analytics-summary-grid">
              <MetricCard
                label="Weight change"
                value={formatWeightChange(weights.changeKg, unitSystem)}
                detail={weights.latestKg === null ? 'No weight entries' : `${weights.points.length} logged days`}
              />
              <MetricCard
                label="Workouts"
                value={overview.totalWorkouts.toLocaleString()}
                detail={
                  isWeek
                    ? `${overview.totalWorkoutMinutes.toLocaleString()} min`
                    : `${roundForDisplay(overview.averageWorkoutsPerWeek, 1)} per week`
                }
              />
              {isWeek ? (
                <MetricCard
                  label="Active days"
                  value={`${activeDays}/${rows.length}`}
                  detail="Days with a structured workout"
                />
              ) : (
                <MetricCard
                  label="Active weeks"
                  value={`${overview.activeWeeks}/${overview.totalWeeks}`}
                  detail={`${Math.round(overview.activeWeekPercent)}% consistency`}
                />
              )}
              <MetricCard
                label="Top workout"
                value={
                  overview.mostFrequentWorkoutType
                    ? workoutTypeLabel(overview.mostFrequentWorkoutType)
                    : '—'
                }
                detail={`${overview.totalWorkoutMinutes.toLocaleString()} structured minutes`}
              />
            </div>
          </section>

          <section aria-labelledby="weight-trend-heading">
            <Card padding="lg">
              <SectionHeading
                id="weight-trend-heading"
                title="Weight trend"
                hint="The softer line is a seven-calendar-day rolling average."
              />
              {weights.points.length > 0 ? (
                <>
                  <div className="analytics-inline-metrics">
                    <InlineMetric
                      label="Latest"
                      value={formatNullableWeight(weights.latestKg, unitSystem)}
                    />
                    <InlineMetric
                      label="Range"
                      value={formatWeightRange(weights.minimumKg, weights.maximumKg, unitSystem)}
                    />
                    <InlineMetric
                      label="Change"
                      value={formatWeightChange(weights.changeKg, unitSystem)}
                    />
                  </div>
                  <AnalyticsLineChart
                    data={weights.points.map((point) => ({
                      day: point.day,
                      weight: weightFromKg(point.weightKg, unitSystem),
                      trend: weightFromKg(point.trendKg, unitSystem),
                    }))}
                    xKey="day"
                    series={[
                      { dataKey: 'weight', label: 'Logged weight', color: 'var(--terracotta)' },
                      { dataKey: 'trend', label: '7-day trend', color: 'var(--sage-deep)' },
                    ]}
                    ariaLabel={`Weight history in ${weightUnit(unitSystem)}. Latest ${formatNullableWeight(weights.latestKg, unitSystem)}.`}
                    valueFormatter={(value) => `${roundForDisplay(value, 1)} ${weightUnit(unitSystem)}`}
                  />
                </>
              ) : (
                <EmptyState
                  title="No weight history in this range"
                  body="A few entries over time will make the trend more useful."
                  to="/log/weight"
                  action="Log weight"
                />
              )}
            </Card>
          </section>

          <section aria-labelledby="nutrition-heading">
            <SectionHeading
              id="nutrition-heading"
              title="Nutrition"
              hint="Averages use logged days only. Goal comparisons use your current goal."
            />
            {calorieSummary.loggedDays > 0 ? (
              <div className="screen-stack">
                <Card padding="lg">
                  <SectionHeading
                    title="Calorie intake"
                    hint="The softer line is a seven-calendar-day rolling average."
                  />
                  <div className="analytics-inline-metrics">
                    <InlineMetric
                      label="Avg / day"
                      value={formatNullableCalories(calorieSummary.averageCalories)}
                    />
                    <InlineMetric
                      label="Days on goal"
                      value={`${calorieSummary.daysOnGoal}/${calorieSummary.loggedDays}`}
                    />
                    <InlineMetric
                      label="Days logged"
                      value={`${calorieSummary.loggedDays}/${calorieSummary.totalDays}`}
                    />
                  </div>
                  <AnalyticsLineChart
                    data={calorieSummary.points.map((point) => ({
                      day: point.day,
                      calories: point.calories,
                      trend: point.trend,
                    }))}
                    xKey="day"
                    series={[
                      { dataKey: 'calories', label: 'Logged calories', color: 'var(--terracotta)' },
                      { dataKey: 'trend', label: '7-day average', color: 'var(--chart-trend)' },
                    ]}
                    referenceLine={{
                      value: calorieGoal,
                      label: `Goal ${calorieGoal.toLocaleString()} kcal`,
                    }}
                    ariaLabel={`Daily calories on ${calorieSummary.loggedDays} logged days, averaging ${formatNullableCalories(calorieSummary.averageCalories)} against a ${calorieGoal} kcal goal.`}
                    valueFormatter={(value) => formatCalories(value)}
                  />
                </Card>

                <div className="analytics-two-column">
                  <Card padding="lg">
                    <SectionHeading
                      title="When you eat"
                      hint="Average calories per logged day, by hour. Meals logged before the eaten-at time was added use the time they were logged."
                    />
                    <div className="analytics-inline-metrics">
                      <InlineMetric
                        label="Peak hour"
                        value={
                          mealTiming.peakHour === null
                            ? '—'
                            : formatMinuteOfDay(mealTiming.peakHour * 60)
                        }
                      />
                      <InlineMetric
                        label="First meal"
                        value={formatNullableMinute(eatingWindow.averageFirstMinute)}
                      />
                      <InlineMetric
                        label="Last meal"
                        value={formatNullableMinute(eatingWindow.averageLastMinute)}
                      />
                    </div>
                    <AnalyticsBarChart
                      data={mealTiming.buckets.map((bucket) => ({
                        hour: bucket.hour,
                        breakfast: bucket.breakfast,
                        lunch: bucket.lunch,
                        dinner: bucket.dinner,
                        snack: bucket.snack,
                      }))}
                      xKey="hour"
                      stacked
                      series={MEAL_TYPES.map((mealType) => ({
                        dataKey: mealType,
                        label: MEAL_LABELS[mealType],
                        color: MEAL_COLORS[mealType],
                      }))}
                      xTickFormatter={(value) => formatHourTick(Number(value))}
                      tooltipLabelFormatter={(value) => formatHourRange(Number(value))}
                      ariaLabel={`Calories by hour of day across ${mealTiming.loggedDays} logged days.${mealTiming.peakHour === null ? '' : ` Most calories are eaten around ${formatMinuteOfDay(mealTiming.peakHour * 60)}.`}`}
                      valueFormatter={(value) => formatCalories(value)}
                    />
                  </Card>

                  <Card padding="lg">
                    <SectionHeading
                      title="Meal split"
                      hint="Share of logged calories by meal type."
                    />
                    <div className="meal-split-bar" role="img" aria-label={mealSplit.map((entry) => `${MEAL_LABELS[entry.mealType]} ${Math.round(entry.percent)}%`).join(', ')}>
                      {mealSplit
                        .filter((entry) => entry.percent > 0)
                        .map((entry) => (
                          <span
                            key={entry.mealType}
                            style={{
                              flexGrow: entry.percent,
                              background: MEAL_COLORS[entry.mealType],
                            }}
                          />
                        ))}
                    </div>
                    <ul className="meal-split-list">
                      {mealSplit.map((entry) => (
                        <li key={entry.mealType}>
                          <span
                            className="analytics-legend-swatch"
                            style={{ background: MEAL_COLORS[entry.mealType] }}
                          />
                          <span>{MEAL_LABELS[entry.mealType]}</span>
                          <strong>{Math.round(entry.percent)}%</strong>
                          <small>
                            {entry.entries > 0
                              ? `${formatCalories(entry.calories)} total · ${formatNullableCalories(entry.averagePerEntry)} per entry`
                              : 'Nothing logged'}
                          </small>
                        </li>
                      ))}
                    </ul>
                  </Card>

                  <Card padding="lg">
                    <SectionHeading
                      title="Energy balance"
                      hint="Estimated from logged intake and your weight trend (about 7,700 kcal per kg). Treat it as a guide, not a measurement."
                    />
                    {energyBalance.maintenance ? (
                      <>
                        <span className="metric-label">Estimated maintenance</span>
                        <strong className="wellness-value">
                          {formatCalories(energyBalance.maintenance.estimatedCalories)}
                        </strong>
                        <p className="wellness-detail">
                          {`${energyBalance.maintenance.loggedDays} logged days over ${energyBalance.maintenance.spanDays} days · weight trend ${formatWeightChange(energyBalance.maintenance.trendChangeKg, unitSystem)}`}
                          {energyBalance.maintenance.coveragePercent < 80 &&
                            '. Some days are missing, so this may be off.'}
                        </p>
                      </>
                    ) : (
                      <p className="analytics-muted">
                        {energyBalance.insufficientReason}
                      </p>
                    )}
                    <div className="analytics-inline-metrics compact">
                      <InlineMetric
                        label="Avg intake"
                        value={formatNullableCalories(calorieSummary.averageCalories)}
                      />
                      <InlineMetric
                        label="Exercise"
                        value={formatNullableCalories(energyBalance.averageExerciseCalories)}
                      />
                      <InlineMetric
                        label="Net"
                        value={formatNullableCalories(energyBalance.averageNetCalories)}
                      />
                    </div>
                  </Card>

                  <Card padding="lg">
                    <SectionHeading
                      title="Eating habits"
                      hint="The eating window uses days with at least two meals."
                    />
                    <div className="analytics-inline-metrics pairs">
                      <InlineMetric
                        label="Eating window"
                        value={
                          eatingWindow.averageWindowHours === null
                            ? '—'
                            : `${roundForDisplay(eatingWindow.averageWindowHours, 1)} h`
                        }
                      />
                      <InlineMetric
                        label={`After ${formatMinuteOfDay(LATE_EATING_MINUTE)}`}
                        value={
                          mealTiming.lateCaloriesPercent === null
                            ? '—'
                            : `${Math.round(mealTiming.lateCaloriesPercent)}% of kcal`
                        }
                      />
                      <InlineMetric
                        label="Weekdays"
                        value={formatNullableCalories(calorieSummary.weekdayAverage)}
                      />
                      <InlineMetric
                        label="Weekends"
                        value={formatNullableCalories(calorieSummary.weekendAverage)}
                      />
                    </div>
                  </Card>
                </div>
              </div>
            ) : (
              <Card padding="lg">
                <EmptyState
                  title="No meals in this range"
                  body="Log meals with the time you ate them to see intake trends, meal timing, and energy balance."
                  to="/log/calories"
                  action="Log a meal"
                />
              </Card>
            )}
          </section>

          <section aria-labelledby="training-heading">
            <SectionHeading
              id="training-heading"
              title="Training"
              hint="General exercise logs stay separate from structured workouts to avoid double counting."
            />
            <div className="analytics-two-column">
              <Card padding="lg">
                <SectionHeading
                  title="Workout consistency"
                  hint={`${overview.totalWorkoutMinutes.toLocaleString()} structured minutes total`}
                />
                <AnalyticsBarChart
                  data={
                    isWeek
                      ? rows.map((row) => ({ day: row.day, workouts: row.workout_count }))
                      : weeklyActivity.map((point) => ({
                          day: point.week,
                          workouts: point.workouts,
                        }))
                  }
                  xKey="day"
                  xTickFormatter={isWeek ? formatWeekdayTick : undefined}
                  series={[
                    { dataKey: 'workouts', label: 'Workouts', color: 'var(--terracotta)' },
                  ]}
                  integerTicks
                  ariaLabel={
                    isWeek
                      ? `${overview.totalWorkouts} structured workouts on ${activeDays} days this week.`
                      : `${overview.totalWorkouts} structured workouts across ${overview.activeWeeks} active weeks.`
                  }
                />
                <PlanAndActivity rows={rows} />
              </Card>

              <Card padding="lg">
                <SectionHeading
                  title="Strength progress"
                  hint="Volume is sets × reps × load. One-rep max is an estimate."
                />
                {strengthOptions.length > 0 ? (
                  <>
                    <ExerciseSelect
                      label="Strength exercise"
                      options={strengthOptions}
                      value={strengthKey}
                      onChange={setStrengthKey}
                    />
                    <div className="analytics-inline-metrics compact">
                      <InlineMetric
                        label="Best load"
                        value={formatNullableWeight(strength.bestWeightKg, unitSystem)}
                      />
                      <InlineMetric
                        label="Est. 1RM"
                        value={formatNullableWeight(
                          strength.bestEstimatedOneRepMaxKg,
                          unitSystem,
                        )}
                      />
                      <InlineMetric
                        label="Volume"
                        value={formatNullableWeight(strength.totalVolumeKg, unitSystem, 0)}
                      />
                    </div>
                    <AnalyticsBarChart
                      data={
                        isWeek
                          ? strength.points.map((point) => ({
                              day: point.day,
                              volume: weightFromKg(point.volumeKg, unitSystem),
                            }))
                          : buildWeeklyStrengthVolume(strength.points).map((point) => ({
                              day: point.week,
                              volume: weightFromKg(point.volumeKg, unitSystem),
                            }))
                      }
                      xKey="day"
                      series={[
                        {
                          dataKey: 'volume',
                          label: isWeek ? 'Session volume' : 'Weekly volume',
                          color: 'var(--plum)',
                        },
                      ]}
                      ariaLabel={`${isWeek ? 'Session' : 'Weekly'} strength volume for ${selectedLabel(strengthOptions, strengthKey)}.`}
                      valueFormatter={(value) => `${Math.round(value).toLocaleString()} ${weightUnit(unitSystem)}`}
                    />
                  </>
                ) : (
                  <EmptyState
                    title="No strength sessions in this range"
                    body="Structured strength workouts with load, sets, and reps unlock volume and estimated one-rep-max trends."
                    to="/log/workout"
                    action="Log a workout"
                  />
                )}
              </Card>

              <Card padding="lg">
                <SectionHeading
                  title="Cardio progress"
                  hint="Pace appears only when a session has both time and distance."
                />
                {cardioOptions.length > 0 ? (
                  <>
                    <ExerciseSelect
                      label="Cardio exercise"
                      options={cardioOptions}
                      value={cardioKey}
                      onChange={setCardioKey}
                    />
                    <div className="analytics-inline-metrics compact">
                      <InlineMetric
                        label="Distance"
                        value={formatDistance(cardio.totalDistanceKm, unitSystem)}
                      />
                      <InlineMetric
                        label="Time"
                        value={`${cardio.totalDurationMinutes} min`}
                      />
                      <InlineMetric
                        label="Best pace"
                        value={formatPace(cardio.bestPaceMinutesPerKm, unitSystem)}
                      />
                    </div>
                    <AnalyticsLineChart
                      data={cardio.points.map((point) => ({
                        day: point.day,
                        distance: distanceFromKm(point.distanceKm, unitSystem),
                      }))}
                      xKey="day"
                      series={[
                        { dataKey: 'distance', label: 'Distance', color: 'var(--saffron)' },
                      ]}
                      ariaLabel={`Cardio distance history for ${selectedLabel(cardioOptions, cardioKey)}.`}
                      valueFormatter={(value) => `${roundForDisplay(value, 2)} ${distanceUnit(unitSystem)}`}
                    />
                  </>
                ) : (
                  <EmptyState
                    title="No cardio sessions in this range"
                    body="Time and distance from structured cardio workouts will appear here."
                    to="/log/workout"
                    action="Log cardio"
                  />
                )}
              </Card>
            </div>
          </section>

          <section aria-labelledby="wellness-heading">
            <SectionHeading
              id="wellness-heading"
              title="Wellness logs"
              hint="Averages use logged days only; missing days are not treated as zero."
            />
            <div className="analytics-two-column">
              <WellnessCard
                title="Hydration"
                value={
                  wellness.waterAverageMl === null
                    ? '—'
                    : `${Math.round(wellness.waterAverageMl).toLocaleString()} ml`
                }
                detail={`${wellness.waterGoalDays} of ${wellness.waterLoggedDays} logged days met the current goal`}
                rows={rows.filter((row) => row.water_entries > 0).map((row) => ({ day: row.day, value: row.water_ml }))}
                color="var(--saffron)"
                ariaLabel="Logged hydration by day"
                to="/log/water"
              />
              <WellnessCard
                title="Heart rate"
                value={
                  wellness.heartRateAverage === null
                    ? '—'
                    : `${Math.round(wellness.heartRateAverage)} bpm`
                }
                detail={
                  wellness.heartRateReadings > 0
                    ? `${wellness.heartRateReadings} readings · ${wellness.heartRateMinimum}–${wellness.heartRateMaximum} bpm`
                    : 'No readings in this range'
                }
                rows={rows.filter((row) => row.heart_rate_readings > 0).map((row) => ({ day: row.day, value: row.heart_rate_avg }))}
                color="var(--ember)"
                ariaLabel="Heart-rate readings by day"
                to="/log/heart-rate"
              />
            </div>
          </section>
        </>
      )}
    </div>
  )
}

function AnalyticsLoading() {
  return (
    <div className="analytics-summary-grid" aria-label="Loading analytics">
      {[0, 1, 2, 3].map((key) => (
        <Card key={key} padding="lg">
          <div className="analytics-skeleton" />
          <div className="analytics-skeleton short" />
        </Card>
      ))}
    </div>
  )
}

function MetricCard({
  label,
  value,
  detail,
}: {
  label: string
  value: string
  detail: string
}) {
  return (
    <Card padding="lg">
      <span className="metric-label">{label}</span>
      <strong className="metric-value">{value}</strong>
      <span className="metric-detail">{detail}</span>
    </Card>
  )
}

function InlineMetric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="metric-label">{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

function SectionHeading({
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

function ExerciseSelect({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: ExerciseOption[]
  value: string | null
  onChange: (value: string) => void
}) {
  return (
    <label className="analytics-select">
      <span>{label}</span>
      <select value={value ?? ''} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.key} value={option.key}>
            {option.label}{option.machine ? ` · ${option.machine}` : ''}
          </option>
        ))}
      </select>
    </label>
  )
}

function WellnessCard({
  title,
  value,
  detail,
  rows,
  color,
  ariaLabel,
  to,
}: {
  title: string
  value: string
  detail: string
  rows: { day: string; value: number | null }[]
  color: string
  ariaLabel: string
  to: string
}) {
  return (
    <Card padding="lg">
      <SectionHeading title={title} />
      <strong className="wellness-value">{value}</strong>
      <p className="wellness-detail">{detail}</p>
      {rows.length > 0 ? (
        <AnalyticsLineChart
          data={rows}
          xKey="day"
          series={[{ dataKey: 'value', label: title, color }]}
          ariaLabel={ariaLabel}
        />
      ) : (
        <p className="analytics-muted">Nothing logged in this range.</p>
      )}
      <Link className="analytics-card-link" to={to}>
        Add a log <span aria-hidden="true">→</span>
      </Link>
    </Card>
  )
}

function PlanAndActivity({ rows }: { rows: AnalyticsDailyRow[] }) {
  const planned = rows.reduce((total, row) => total + row.planned_workouts, 0)
  const completed = rows.reduce((total, row) => total + row.completed_plans, 0)
  const otherMinutes = rows.reduce(
    (total, row) => total + row.exercise_minutes,
    0,
  )

  return (
    <div className="analytics-note-grid">
      <span>
        <strong>{otherMinutes.toLocaleString()} min</strong>
        Other activity
      </span>
      <span>
        <strong>{planned > 0 ? `${completed}/${planned}` : '—'}</strong>
        Planned workouts completed
      </span>
    </div>
  )
}

function EmptyState({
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

function formatNullableWeight(
  kg: number | null,
  unitSystem: UnitSystem,
  decimals = 1,
): string {
  return kg === null ? '—' : formatWeight(kg, unitSystem, decimals)
}

function formatWeightChange(
  kg: number | null,
  unitSystem: UnitSystem,
): string {
  if (kg === null) return '—'
  const value = roundForDisplay(weightFromKg(kg, unitSystem), 1)
  return `${value > 0 ? '+' : ''}${value} ${weightUnit(unitSystem)}`
}

function formatWeightRange(
  minimumKg: number | null,
  maximumKg: number | null,
  unitSystem: UnitSystem,
): string {
  if (minimumKg === null || maximumKg === null) return '—'
  return `${roundForDisplay(weightFromKg(minimumKg, unitSystem), 1)}–${roundForDisplay(weightFromKg(maximumKg, unitSystem), 1)} ${weightUnit(unitSystem)}`
}

function formatPace(
  minutesPerKm: number | null,
  unitSystem: UnitSystem,
): string {
  if (minutesPerKm === null) return '—'
  const pace = unitSystem === 'imperial' ? minutesPerKm / 0.6213711922 : minutesPerKm
  const minutes = Math.floor(pace)
  const seconds = Math.round((pace - minutes) * 60)
  const normalizedMinutes = seconds === 60 ? minutes + 1 : minutes
  const normalizedSeconds = seconds === 60 ? 0 : seconds
  return `${normalizedMinutes}:${String(normalizedSeconds).padStart(2, '0')} /${distanceUnit(unitSystem)}`
}

function selectedLabel(options: ExerciseOption[], key: string | null): string {
  return options.find((option) => option.key === key)?.label ?? 'selected exercise'
}

function formatCalories(value: number): string {
  return `${Math.round(value).toLocaleString()} kcal`
}

function formatNullableCalories(value: number | null): string {
  return value === null ? '—' : formatCalories(value)
}

function formatMinuteOfDay(minute: number): string {
  const date = new Date(2000, 0, 1, Math.floor(minute / 60), Math.round(minute % 60))
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

function formatNullableMinute(minute: number | null): string {
  return minute === null ? '—' : formatMinuteOfDay(minute)
}

function formatWeekdayTick(day: string): string {
  return new Date(`${day}T00:00:00`).toLocaleDateString([], { weekday: 'short' })
}

function formatHourTick(hour: number): string {
  return `${hour % 12 || 12}${hour < 12 ? 'a' : 'p'}`
}

function formatHourRange(hour: number): string {
  return `${formatMinuteOfDay(hour * 60)}–${formatMinuteOfDay(((hour + 1) % 24) * 60)}`
}

function hasAnalyticsData(row: AnalyticsDailyRow): boolean {
  return (
    row.weight_kg !== null ||
    row.calorie_entries > 0 ||
    row.water_entries > 0 ||
    row.exercise_entries > 0 ||
    row.workout_count > 0 ||
    row.heart_rate_readings > 0 ||
    row.planned_workouts > 0
  )
}

function formatRange(start: string, end: string): string {
  const format = (day: string) =>
    new Date(`${day}T00:00:00`).toLocaleDateString([], {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  return `${format(start)} – ${format(end)}`
}

function readStoredRange(): AnalyticsRange {
  const stored = sessionStorage.getItem(RANGE_STORAGE_KEY)
  return isAnalyticsRange(stored) ? stored : '30d'
}
