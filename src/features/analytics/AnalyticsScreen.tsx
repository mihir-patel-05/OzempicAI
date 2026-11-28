import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Banner } from '../../components/Banner'
import { Card } from '../../components/Card'
import { PageHeader } from '../../components/PageHeader'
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
  previousDateRange,
  resolveWeekStart,
  weekStartKey,
} from './range'
import { WeekPicker } from './WeekPicker'
import { EmptyState, InlineMetric, SectionHeading } from './ui'
import {
  ConsistencyCard,
  ExpectedLossBlock,
  FastingCard,
  MeasurementsCard,
  MedicationCard,
  PhotosCard,
  PlateauNote,
  ReportCardView,
  SleepCard,
  StepsCard,
  WeekdayCard,
} from './InsightCards'
import {
  buildActivitySleep,
  buildConsistency,
  buildExpectedLoss,
  buildFastingInsights,
  buildMeasurementSummary,
  buildMedicationInsights,
  buildPlateau,
  buildReportCard,
  buildWeekdayPattern,
} from './insights'
import type { DoseMarker } from './insights'
import {
  buildCalorieSummary,
  buildCardioSummary,
  buildEatingWindow,
  buildEnergyBalance,
  buildMealSplit,
  buildMealTiming,
  buildOverview,
  buildPeriodComparison,
  buildProteinSummary,
  buildStrengthSummary,
  buildWeeklyActivity,
  buildWeeklyStrengthVolume,
  buildWeightProjection,
  buildWeightSummary,
  buildWellnessSummary,
  getExerciseOptions,
  LATE_EATING_MINUTE,
  MEAL_TYPES,
  SAFE_LOSS_PERCENT,
  shiftDay,
} from './transform'
import type {
  ComparisonRow,
  WeightPace,
  WeightProjectionResult,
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
  const previous = useAnalyticsDashboard(previousDateRange(dateRange, isWeek))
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
  const hasData =
    rows.some(hasAnalyticsData) ||
    [analytics.data?.fasts, analytics.data?.measurements, analytics.data?.checkins].some(
      (list) => (list?.length ?? 0) > 0,
    ) ||
    (analytics.data?.doses ?? []).some((dose) => dose.day >= dateRange.start)
  const activeDays = rows.filter((row) => row.workout_count > 0).length
  const goalWeightKg = profile.data?.goal_weight_kg ?? null
  const proteinGoal = profile.data?.daily_protein_goal_g ?? null
  const previousRows = previous.data?.daily
  // One week is too short to read a rate from, so Week view leans on the week before as well.
  const pace = useMemo(
    () =>
      buildWeightProjection(
        isWeek ? [...(previousRows ?? []), ...rows] : rows,
        goalWeightKg,
      ),
    [goalWeightKg, isWeek, previousRows, rows],
  )
  const comparison = useMemo(
    () =>
      analytics.data && previous.data
        ? buildPeriodComparison(analytics.data, previous.data)
        : null,
    [analytics.data, previous.data],
  )
  const protein = useMemo(
    () =>
      buildProteinSummary(
        meals,
        proteinGoal,
        weights.latestKg ?? profile.data?.weight_kg ?? null,
      ),
    [meals, profile.data?.weight_kg, proteinGoal, weights.latestKg],
  )
  const waterGoal = profile.data?.daily_water_goal_ml ?? 2500
  const data = analytics.data
  // The plateau check looks back six weeks, so it borrows the period before.
  const plateau = useMemo(
    () => buildPlateau([...(previousRows ?? []), ...rows], dateRange.end, calorieGoal),
    [calorieGoal, dateRange.end, previousRows, rows],
  )
  const expectedLoss = useMemo(
    () =>
      buildExpectedLoss(rows, {
        weightKg: profile.data?.weight_kg ?? null,
        heightCm: profile.data?.height_cm ?? null,
        age: profile.data?.age ?? null,
        sex: profile.data?.sex ?? null,
      }),
    [profile.data?.age, profile.data?.height_cm, profile.data?.sex, profile.data?.weight_kg, rows],
  )
  const consistency = useMemo(() => buildConsistency(rows, calorieGoal), [calorieGoal, rows])
  const weekdayPattern = useMemo(() => buildWeekdayPattern(rows, calorieGoal), [calorieGoal, rows])
  const fasting = useMemo(() => buildFastingInsights(data?.fasts ?? [], rows), [data?.fasts, rows])
  const reportCard = useMemo(
    () =>
      buildReportCard(
        rows,
        meals,
        { calories: calorieGoal, proteinG: proteinGoal, waterMl: waterGoal },
        pace.projection?.pace ?? null,
      ),
    [calorieGoal, meals, pace.projection?.pace, proteinGoal, rows, waterGoal],
  )
  const measurementSummary = useMemo(
    () => buildMeasurementSummary(data?.measurements ?? [], profile.data?.height_cm ?? null),
    [data?.measurements, profile.data?.height_cm],
  )
  const medication = useMemo(
    () => buildMedicationInsights(data?.doses ?? [], data?.checkins ?? [], dateRange.start),
    [data?.checkins, data?.doses, dateRange.start],
  )
  const activitySleep = useMemo(
    () => buildActivitySleep(data?.checkins ?? [], rows),
    [data?.checkins, rows],
  )
  const previousLabel = isWeek
    ? weekStart === weekStartKey(todayKey)
      ? 'last week'
      : 'the week before'
    : `the previous ${dateRange.days} days`
  const weightChart = buildWeightChart(
    weights,
    pace,
    goalWeightKg,
    dateRange.days,
    unitSystem,
  )
  const doseMarkers = snapDoseMarkers(
    medication.markers,
    weights.points.map((point) => point.day),
  )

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
          {isWeek && (
            <section aria-labelledby="report-heading">
              <ReportCardView
                card={reportCard}
                paceText={pace.projection ? PACE_SHORT[pace.projection.pace] : null}
              />
            </section>
          )}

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

          {comparison && comparison.some((row) => row.delta !== null) && (
            <section aria-labelledby="comparison-heading">
              <Card padding="lg">
                <SectionHeading
                  id="comparison-heading"
                  title={`Compared with ${previousLabel}`}
                  hint={
                    isWeek && dateRange.days < 7
                      ? 'This week is still in progress, so totals will keep climbing. Averages use logged days only.'
                      : 'Averages use logged days only.'
                  }
                />
                <ul className="analytics-compare">
                  {comparison
                    .filter((row) => row.current !== null || row.previous !== null)
                    .map((row) => (
                      <ComparisonLine key={row.key} row={row} unitSystem={unitSystem} />
                    ))}
                </ul>
              </Card>
            </section>
          )}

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
                    data={weightChart.data}
                    xKey="day"
                    series={[
                      { dataKey: 'weight', label: 'Logged weight', color: 'var(--terracotta)' },
                      { dataKey: 'trend', label: '7-day trend', color: 'var(--sage-deep)' },
                      ...(weightChart.hasForecast
                        ? [
                            {
                              dataKey: 'forecast',
                              label: 'At this pace',
                              color: 'var(--sage-deep)',
                              dashed: true,
                            },
                          ]
                        : []),
                    ]}
                    referenceLine={weightChart.goalLine ?? undefined}
                    markers={doseMarkers}
                    markerLabel="Dose taken"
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

          <section aria-labelledby="pace-heading">
            <Card padding="lg">
              <SectionHeading
                id="pace-heading"
                title="Pace and goal"
                hint="The rate is a line fitted through every weigh-in, so one odd reading doesn't swing it."
              />
              <PaceCard pace={pace} unitSystem={unitSystem} usesPreviousWeek={isWeek} />
              <PlateauNote plateau={plateau} />
            </Card>
          </section>

          <section aria-labelledby="consistency-heading">
            <ConsistencyCard summary={consistency} />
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
                      title="Protein"
                      hint="Counts days with protein on at least one entry. Around 1.2–2 g per kg of body weight is a common target when losing weight; your clinician can set yours."
                    />
                    {protein.loggedDays > 0 ? (
                      <>
                        <div className="analytics-inline-metrics">
                          <InlineMetric
                            label="Avg / day"
                            value={`${Math.round(protein.averageGrams ?? 0)} g`}
                          />
                          <InlineMetric
                            label={unitSystem === 'imperial' ? 'Per lb' : 'Per kg'}
                            value={formatProteinPerWeight(protein.gramsPerKg, unitSystem)}
                          />
                          <InlineMetric
                            label="Days on goal"
                            value={
                              proteinGoal === null
                                ? '—'
                                : `${protein.daysOnGoal}/${protein.loggedDays}`
                            }
                          />
                        </div>
                        <AnalyticsBarChart
                          data={protein.points.map((point) => ({
                            day: point.day,
                            protein: point.protein,
                          }))}
                          xKey="day"
                          series={[
                            { dataKey: 'protein', label: 'Protein', color: 'var(--sage-deep)' },
                          ]}
                          referenceLine={
                            proteinGoal === null
                              ? undefined
                              : { value: proteinGoal, label: `Goal ${proteinGoal} g` }
                          }
                          xTickFormatter={isWeek ? formatWeekdayTick : undefined}
                          ariaLabel={`Protein on ${protein.loggedDays} days, averaging ${Math.round(protein.averageGrams ?? 0)} grams a day.`}
                          valueFormatter={(value) => `${Math.round(value)} g`}
                        />
                        <p className="wellness-detail">
                          {protein.percentOfCalories !== null &&
                            `${Math.round(protein.percentOfCalories)}% of calories from protein. `}
                          {protein.entriesWithProtein < protein.entriesOnLoggedDays &&
                            `${protein.entriesWithProtein} of ${protein.entriesOnLoggedDays} entries on these days have protein, so totals may run low. `}
                          {proteinGoal === null && (
                            <Link to="/profile">Set a protein goal</Link>
                          )}
                        </p>
                      </>
                    ) : (
                      <EmptyState
                        title="No protein logged in this range"
                        body="Add grams of protein when you log a meal to track it against your goal and body weight."
                        to="/log/calories"
                        action="Log a meal"
                      />
                    )}
                  </Card>

                  {!isWeek && (
                    <WeekdayCard
                      points={weekdayPattern.points}
                      highest={weekdayPattern.highest}
                      calorieGoal={calorieGoal}
                    />
                  )}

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
                    <span className="metric-label" style={{ margin: 'var(--space-sm) 0 8px' }}>
                      Expected vs actual change
                    </span>
                    <ExpectedLossBlock expected={expectedLoss} unitSystem={unitSystem} />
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

          <section aria-labelledby="fasting-heading">
            <FastingCard fasting={fasting} />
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

          <section aria-labelledby="body-heading">
            <SectionHeading
              id="body-heading"
              title="Body and medication"
              hint="Measurements, photos and doses, alongside the scale."
            />
            <div className="analytics-two-column">
              <MeasurementsCard summary={measurementSummary} unitSystem={unitSystem} />
              <PhotosCard range={dateRange} rows={rows} unitSystem={unitSystem} />
              <MedicationCard medication={medication} />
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
              <StepsCard activity={activitySleep} />
              <SleepCard activity={activitySleep} />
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

const COMPARISON_LABELS: Record<ComparisonRow['key'], string> = {
  weight: 'Average weight',
  calories: 'Calories / day',
  protein: 'Protein / day',
  workouts: 'Workouts',
  water: 'Water / day',
}

function ComparisonLine({
  row,
  unitSystem,
}: {
  row: ComparisonRow
  unitSystem: UnitSystem
}) {
  const format = (value: number, signed: boolean): string => {
    const sign = signed && value > 0 ? '+' : ''
    switch (row.key) {
      case 'weight':
        return `${sign}${roundForDisplay(weightFromKg(value, unitSystem), 1)} ${weightUnit(unitSystem)}`
      case 'calories':
        return `${sign}${Math.round(value).toLocaleString()} kcal`
      case 'protein':
        return `${sign}${Math.round(value)} g`
      case 'workouts':
        return `${sign}${Math.round(value)}`
      case 'water':
        return `${sign}${Math.round(value).toLocaleString()} ml`
    }
  }
  const delta = row.delta
  const direction =
    delta === null || format(delta, false) === format(0, false)
      ? 'same'
      : delta > 0
        ? 'up'
        : 'down'

  return (
    <li>
      <span className="analytics-compare-label">{COMPARISON_LABELS[row.key]}</span>
      <strong>{row.current === null ? '—' : format(row.current, false)}</strong>
      <span className={`analytics-compare-delta ${direction}`}>
        {delta === null ? (
          row.previous === null ? 'Nothing to compare' : `Was ${format(row.previous, false)}`
        ) : direction === 'same' ? (
          'No change'
        ) : (
          <>
            <span aria-hidden="true">{direction === 'up' ? '▲' : '▼'}</span>{' '}
            {format(delta, true)}
          </>
        )}
      </span>
    </li>
  )
}

const PACE_SHORT: Record<WeightPace, string> = {
  gaining: 'Trend heading up',
  flat: 'Holding steady',
  slow: 'Losing slowly',
  steady: 'Losing at a sustainable pace',
  fast: 'Losing faster than 1% a week',
}

/**
 * Doses as chart markers. The weight chart only has the days you weighed in,
 * so each dose sits on the next weigh-in (or the last one). Only a changed
 * dose is labelled, to keep weekly repeats from crowding the chart.
 */
function snapDoseMarkers(
  markers: DoseMarker[],
  weighDays: string[],
): { x: string; label?: string }[] {
  const byDay = new Map<string, string | undefined>()
  for (const marker of markers) {
    const x = weighDays.find((day) => day >= marker.day) ?? weighDays.at(-1)
    if (!x) continue
    const label = marker.changed ? `${marker.doseMg} mg` : undefined
    byDay.set(x, label ?? byDay.get(x))
  }
  return [...byDay.entries()].map(([x, label]) => ({ x, label }))
}

const PACE_COPY: Record<WeightPace, string> = {
  gaining: 'Your trend is heading up.',
  flat: 'Your weight is holding steady.',
  slow: `Losing slowly: under ${SAFE_LOSS_PERCENT.min}% of body weight a week.`,
  steady: `In the sustainable range of ${SAFE_LOSS_PERCENT.min}–${SAFE_LOSS_PERCENT.max}% of body weight a week.`,
  fast: `Faster than ${SAFE_LOSS_PERCENT.max}% of body weight a week. Losing this quickly for long can cost muscle, so it is worth raising with your clinician.`,
}

/** The gauge runs from no loss to this weekly percentage; faster pins to the end. */
const GAUGE_MAX_PERCENT = 1.5

function PaceCard({
  pace,
  unitSystem,
  usesPreviousWeek,
}: {
  pace: WeightProjectionResult
  unitSystem: UnitSystem
  usesPreviousWeek: boolean
}) {
  const projection = pace.projection
  if (!projection) {
    return (
      <p className="analytics-muted">
        {pace.insufficientReason}
        {usesPreviousWeek && ' Week view counts the week before too.'}
      </p>
    )
  }

  const percent = projection.lossPercentPerWeek
  const marker = (Math.min(Math.max(percent, 0), GAUGE_MAX_PERCENT) / GAUGE_MAX_PERCENT) * 100
  const goalText =
    projection.goalKg === null
      ? null
      : projection.goalReached
        ? "You've reached your goal weight."
        : projection.projectedDay
          ? `At this pace you reach ${formatWeight(projection.goalKg, unitSystem, 1)} around ${formatLongDay(projection.projectedDay)}.`
          : "At this pace the trend isn't heading towards your goal."

  return (
    <>
      <div className="analytics-inline-metrics pairs">
        <InlineMetric
          label="Rate"
          value={`${formatWeightChange(projection.ratePerWeekKg, unitSystem)}/wk`}
        />
        <InlineMetric
          label="Of body weight"
          value={`${percent < 0 ? '+' : percent > 0 ? '−' : ''}${roundForDisplay(Math.abs(percent), 2)}%/wk`}
        />
        <InlineMetric
          label="To goal"
          value={
            projection.remainingKg === null
              ? '—'
              : projection.goalReached
                ? 'Reached'
                : formatWeight(Math.abs(projection.remainingKg), unitSystem, 1)
          }
        />
        <InlineMetric
          label="Goal date"
          value={projection.projectedDay ? formatLongDay(projection.projectedDay) : '—'}
        />
      </div>
      <div
        className="pace-gauge"
        role="img"
        aria-label={`Losing ${roundForDisplay(Math.max(percent, 0), 2)}% of body weight a week. The sustainable range is ${SAFE_LOSS_PERCENT.min} to ${SAFE_LOSS_PERCENT.max}%.`}
      >
        <span
          className="pace-gauge-band"
          style={{
            left: `${(SAFE_LOSS_PERCENT.min / GAUGE_MAX_PERCENT) * 100}%`,
            right: `${100 - (SAFE_LOSS_PERCENT.max / GAUGE_MAX_PERCENT) * 100}%`,
          }}
        />
        <span className="pace-gauge-marker" style={{ left: `${marker}%` }} />
      </div>
      <div className="pace-gauge-scale" aria-hidden="true">
        <span>0%</span>
        <span>Sustainable {SAFE_LOSS_PERCENT.min}–{SAFE_LOSS_PERCENT.max}% / wk</span>
        <span>{GAUGE_MAX_PERCENT}%+</span>
      </div>
      <p className="wellness-detail">
        {PACE_COPY[projection.pace]} {goalText}{' '}
        {projection.goalKg === null && <Link to="/profile">Set a goal weight</Link>}
      </p>
      <p className="analytics-muted">
        {`Based on ${projection.entries} weigh-ins over ${projection.spanDays} days`}
        {usesPreviousWeek ? ', including the week before.' : '.'}
      </p>
    </>
  )
}

/** Weight points for the chart, plus a dashed forecast and the goal line when they fit. */
function buildWeightChart(
  weights: ReturnType<typeof buildWeightSummary>,
  pace: WeightProjectionResult,
  goalKg: number | null,
  rangeDays: number,
  unitSystem: UnitSystem,
) {
  const data: Record<string, string | number | null>[] = weights.points.map((point) => ({
    day: point.day,
    weight: weightFromKg(point.weightKg, unitSystem),
    trend: weightFromKg(point.trendKg, unitSystem),
    forecast: null,
  }))
  const last = weights.points.at(-1)
  const projection = pace.projection
  let hasForecast = false

  if (last && projection && projection.pace !== 'flat' && !projection.goalReached) {
    const horizon = Math.min(
      Math.max(7, Math.min(60, Math.round(rangeDays / 3))),
      projection.daysToGoal ?? Infinity,
    )
    data[data.length - 1].forecast = weightFromKg(last.trendKg, unitSystem)
    data.push({
      day: shiftDay(last.day, horizon),
      weight: null,
      trend: null,
      forecast: weightFromKg(
        last.trendKg + (projection.ratePerWeekKg / 7) * horizon,
        unitSystem,
      ),
    })
    hasForecast = true
  }

  // A goal far below the chart would flatten every line, so only draw it when it is close.
  let goalLine: { value: number; label: string } | null = null
  if (goalKg !== null && weights.minimumKg !== null && weights.maximumKg !== null) {
    const reach = Math.max((weights.maximumKg - weights.minimumKg) * 1.5, 2)
    if (goalKg >= weights.minimumKg - reach && goalKg <= weights.maximumKg + reach) {
      goalLine = {
        value: weightFromKg(goalKg, unitSystem),
        label: `Goal ${formatWeight(goalKg, unitSystem, 1)}`,
      }
    }
  }

  return { data, hasForecast, goalLine }
}

function formatLongDay(day: string): string {
  return new Date(`${day}T00:00:00`).toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function formatProteinPerWeight(
  gramsPerKg: number | null,
  unitSystem: UnitSystem,
): string {
  if (gramsPerKg === null) return '—'
  return unitSystem === 'imperial'
    ? `${roundForDisplay(gramsPerKg / 2.2046226218, 2)} g/lb`
    : `${roundForDisplay(gramsPerKg, 1)} g/kg`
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
