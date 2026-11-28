import {
  buildProteinSummary,
  buildWeightProjection,
  buildWeightSummary,
  KCAL_PER_KG,
  MAINTENANCE_MIN_DAYS,
  shiftDay,
} from './transform'
import type { WeightPace } from './transform'
import type {
  AnalyticsCheckinRow,
  AnalyticsDailyRow,
  AnalyticsDoseRow,
  AnalyticsFastRow,
  AnalyticsMealEntryRow,
  AnalyticsMeasurementRow,
} from './types'

/**
 * The second layer of Analytics: readings that combine several logs (a
 * plateau, expected against actual loss, a weekly grade) and the summaries
 * for measurements, medication, fasting, steps and sleep. All pure.
 */

const DAY_MS = 86_400_000

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS)
}

function average(values: number[]): number | null {
  return values.length > 0 ? values.reduce((total, value) => total + value, 0) / values.length : null
}

function present<T>(values: (T | null)[]): T[] {
  return values.filter((value): value is T => value !== null)
}

/** 1 (Monday) to 7 (Sunday). */
function isoWeekday(day: string): number {
  return ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7) + 1
}

// ─── Plateau ────────────────────────────────────────────────────────────────

/** How long the trend must stay flat before it is called a plateau. */
export const PLATEAU_WINDOW_DAYS = 21

export type PlateauChange =
  | { kind: 'intake'; kcalPerDay: number }
  | { kind: 'workouts'; perWeek: number }
  | { kind: 'logging'; days: number }

export interface PlateauSummary {
  /** null when there aren't enough weigh-ins in the last three weeks to say. */
  stalled: boolean | null
  pace: WeightPace | null
  /** What differs from the three weeks before, for a stalled trend. */
  changes: PlateauChange[]
  averageCalories: number | null
  underGoal: boolean | null
}

/**
 * Whether the last three weeks' trend has stopped falling, and what changed
 * against the three weeks before. `rows` should reach back six weeks from
 * `endDay` where it can.
 */
export function buildPlateau(
  rows: AnalyticsDailyRow[],
  endDay: string,
  calorieGoal: number,
): PlateauSummary {
  const recentStart = shiftDay(endDay, -(PLATEAU_WINDOW_DAYS - 1))
  const priorStart = shiftDay(recentStart, -PLATEAU_WINDOW_DAYS)
  const recent = rows.filter((row) => row.day >= recentStart && row.day <= endDay)
  const prior = rows.filter((row) => row.day >= priorStart && row.day < recentStart)
  const pace = buildWeightProjection(recent, null).projection?.pace ?? null

  const calories = (list: AnalyticsDailyRow[]) =>
    list.filter((row) => row.calorie_entries > 0).map((row) => row.calories_logged)
  const averageCalories = average(calories(recent))
  const summary: PlateauSummary = {
    stalled: pace === null ? null : pace === 'flat' || pace === 'gaining',
    pace,
    changes: [],
    averageCalories,
    underGoal: averageCalories === null ? null : averageCalories <= calorieGoal,
  }
  if (!summary.stalled || prior.length === 0) return summary

  const priorCalories = average(calories(prior))
  if (averageCalories !== null && priorCalories !== null && averageCalories - priorCalories >= 75) {
    summary.changes.push({ kind: 'intake', kcalPerDay: averageCalories - priorCalories })
  }
  const perWeek = (list: AnalyticsDailyRow[]) =>
    (list.reduce((total, row) => total + row.workout_count, 0) / PLATEAU_WINDOW_DAYS) * 7
  if (perWeek(prior) - perWeek(recent) >= 0.75) {
    summary.changes.push({ kind: 'workouts', perWeek: perWeek(prior) - perWeek(recent) })
  }
  const loggedDrop = calories(prior).length - calories(recent).length
  if (loggedDrop >= 3) summary.changes.push({ kind: 'logging', days: loggedDrop })
  return summary
}

// ─── Expected against actual loss ───────────────────────────────────────────

export interface BodyProfile {
  weightKg: number | null
  heightCm: number | null
  age: number | null
  sex: 'female' | 'male' | null
}

/** Calories burned at rest (Mifflin-St Jeor), or null without height, weight and age. */
export function restingCalories(body: BodyProfile): number | null {
  if (!body.weightKg || !body.heightCm || !body.age) return null
  // With sex unknown, sit halfway between the two constants (+5 and -161).
  const constant = body.sex === 'male' ? 5 : body.sex === 'female' ? -161 : -78
  return 10 * body.weightKg + 6.25 * body.heightCm - 5 * body.age + constant
}

/** Resting calories are scaled by this for a mostly seated day before logged exercise is added. */
export const SEDENTARY_FACTOR = 1.2

export interface ExpectedLoss {
  /** Change the logged intake predicts; negative is a loss. */
  expectedKg: number
  actualKg: number
  /** Calories a day the gap is worth: positive when less was lost than predicted. */
  gapCaloriesPerDay: number
  estimatedBurn: number
  spanDays: number
  loggedDays: number
  sexAssumed: boolean
}

export interface ExpectedLossResult {
  result: ExpectedLoss | null
  reason: string | null
}

/**
 * What the logged deficit should have done to the scale beside what
 * happened. A persistent gap usually means meals are going unlogged or
 * portions run larger than entered.
 */
export function buildExpectedLoss(
  rows: AnalyticsDailyRow[],
  body: BodyProfile,
): ExpectedLossResult {
  const trend = buildWeightSummary(rows).points
  const first = trend[0]
  const last = trend.at(-1)
  const resting = restingCalories({ ...body, weightKg: last?.trendKg ?? body.weightKg })
  if (resting === null) {
    return { result: null, reason: 'Add your height and age in Profile to compare expected and actual loss.' }
  }
  const spanDays = first && last ? daysBetween(first.day, last.day) : 0
  if (!first || !last || spanDays < MAINTENANCE_MIN_DAYS) {
    return { result: null, reason: `Needs weight entries at least ${MAINTENANCE_MIN_DAYS} days apart.` }
  }
  const logged = rows.filter(
    (row) => row.calorie_entries > 0 && row.day >= first.day && row.day <= last.day,
  )
  if (logged.length < MAINTENANCE_MIN_DAYS) {
    return { result: null, reason: `Needs at least ${MAINTENANCE_MIN_DAYS} days of logged calories alongside your weight.` }
  }

  const base = resting * SEDENTARY_FACTOR
  const estimatedBurn = average(logged.map((row) => base + row.exercise_calories))!
  const dailyDeficit = average(
    logged.map((row) => base + row.exercise_calories - row.calories_logged),
  )!
  const expectedKg = (-dailyDeficit * spanDays) / KCAL_PER_KG
  const actualKg = last.trendKg - first.trendKg

  return {
    result: {
      expectedKg,
      actualKg,
      gapCaloriesPerDay: ((actualKg - expectedKg) * KCAL_PER_KG) / spanDays,
      estimatedBurn,
      spanDays,
      loggedDays: logged.length,
      sexAssumed: body.sex === null,
    },
    reason: null,
  }
}

// ─── Consistency ────────────────────────────────────────────────────────────

export type DayStatus = 'on' | 'over' | 'other' | 'none'

export interface ConsistencySummary {
  /** One cell per day in the range, padded so each column is a Monday-to-Sunday week. */
  cells: ({ day: string; status: DayStatus; calories: number | null } | null)[]
  loggedDays: number
  totalDays: number
  /** Days in a row with meals logged, up to the end; an unlogged last day doesn't break it. */
  currentStreak: number
  longestStreak: number
}

export function buildConsistency(
  rows: AnalyticsDailyRow[],
  calorieGoal: number,
): ConsistencySummary {
  const cells: ConsistencySummary['cells'] = rows.map((row) => ({
    day: row.day,
    calories: row.calorie_entries > 0 ? row.calories_logged : null,
    status:
      row.calorie_entries > 0
        ? row.calories_logged <= calorieGoal
          ? 'on'
          : 'over'
        : row.weight_kg !== null ||
            row.water_entries > 0 ||
            row.workout_count > 0 ||
            row.exercise_entries > 0
          ? 'other'
          : 'none',
  }))
  const padding = rows.length > 0 ? isoWeekday(rows[0].day) - 1 : 0

  const logged = rows.map((row) => row.calorie_entries > 0)
  let longestStreak = 0
  let run = 0
  for (const isLogged of logged) {
    run = isLogged ? run + 1 : 0
    longestStreak = Math.max(longestStreak, run)
  }
  let index = logged.length - 1
  if (index >= 0 && !logged[index]) index -= 1
  let currentStreak = 0
  while (index >= 0 && logged[index]) {
    currentStreak += 1
    index -= 1
  }

  return {
    cells: [...Array.from({ length: padding }, () => null), ...cells],
    loggedDays: logged.filter(Boolean).length,
    totalDays: rows.length,
    currentStreak,
    longestStreak,
  }
}

// ─── Weekday pattern ────────────────────────────────────────────────────────

export interface WeekdayPoint {
  /** 1 (Monday) to 7 (Sunday). */
  weekday: number
  average: number | null
  days: number
  overGoal: number
}

export function buildWeekdayPattern(
  rows: AnalyticsDailyRow[],
  calorieGoal: number,
): { points: WeekdayPoint[]; highest: WeekdayPoint | null } {
  const points = Array.from({ length: 7 }, (_, index): WeekdayPoint => {
    const logged = rows.filter(
      (row) => row.calorie_entries > 0 && isoWeekday(row.day) === index + 1,
    )
    return {
      weekday: index + 1,
      average: average(logged.map((row) => row.calories_logged)),
      days: logged.length,
      overGoal: logged.filter((row) => row.calories_logged > calorieGoal).length,
    }
  })
  const highest = points.reduce<WeekdayPoint | null>(
    (best, point) =>
      point.average !== null && (best === null || point.average > best.average!) ? point : best,
    null,
  )
  return { points, highest }
}

// ─── Fasting ────────────────────────────────────────────────────────────────

export interface FastingInsights {
  count: number
  averageHours: number | null
  longestHours: number | null
  /** Share of fasts that reached their goal, 0 to 100. */
  goalPercent: number | null
  points: { day: string; hours: number }[]
  /** Average calories on days a fast ended, and on logged days without one. */
  fastingDayCalories: number | null
  otherDayCalories: number | null
}

export function buildFastingInsights(
  fasts: AnalyticsFastRow[],
  rows: AnalyticsDailyRow[],
): FastingInsights {
  const hoursByDay = new Map<string, number>()
  for (const fast of fasts) {
    hoursByDay.set(fast.day, (hoursByDay.get(fast.day) ?? 0) + fast.minutes / 60)
  }
  const logged = rows.filter((row) => row.calorie_entries > 0)
  const met = fasts.filter((fast) => fast.minutes >= fast.target_minutes).length

  return {
    count: fasts.length,
    averageHours: average(fasts.map((fast) => fast.minutes / 60)),
    longestHours: fasts.length ? Math.max(...fasts.map((fast) => fast.minutes / 60)) : null,
    goalPercent: fasts.length ? (met / fasts.length) * 100 : null,
    points: [...hoursByDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, hours]) => ({ day, hours })),
    fastingDayCalories: average(
      logged.filter((row) => hoursByDay.has(row.day)).map((row) => row.calories_logged),
    ),
    otherDayCalories: average(
      logged.filter((row) => !hoursByDay.has(row.day)).map((row) => row.calories_logged),
    ),
  }
}

// ─── Report card ────────────────────────────────────────────────────────────

export type ReportArea = 'logging' | 'calories' | 'protein' | 'hydration' | 'training' | 'weight'
export type Grade = 'A' | 'B' | 'C' | 'D'

export interface ReportLine {
  area: ReportArea
  /** 0 to 100, or null when there is nothing to grade. */
  score: number | null
  grade: Grade | null
  /** The numbers behind the grade, e.g. { done: 5, of: 7 }. */
  done: number
  of: number
}

export interface ReportCard {
  lines: ReportLine[]
  /** The weakest graded area: next week's focus. */
  focus: ReportArea | null
  overall: Grade | null
}

export function gradeFor(score: number): Grade {
  return score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 55 ? 'C' : 'D'
}

const PACE_SCORES: Record<WeightPace, number> = {
  steady: 100,
  slow: 80,
  fast: 65,
  flat: 50,
  gaining: 25,
}

/** Workouts a full week is graded against when nothing was planned. */
const DEFAULT_WEEKLY_WORKOUTS = 3

export function buildReportCard(
  rows: AnalyticsDailyRow[],
  meals: AnalyticsMealEntryRow[],
  goals: { calories: number; proteinG: number | null; waterMl: number },
  pace: WeightPace | null,
): ReportCard {
  const days = rows.length
  const calorieDays = rows.filter((row) => row.calorie_entries > 0)
  const protein = buildProteinSummary(meals, goals.proteinG, null)
  const waterDays = rows.filter((row) => row.water_entries > 0)
  const planned = rows.reduce((total, row) => total + row.planned_workouts, 0)
  const completed = rows.reduce((total, row) => total + row.completed_plans, 0)
  const workouts = rows.reduce((total, row) => total + row.workout_count, 0)
  // Part-way through a week, expect a matching share of the workouts.
  const workoutTarget = Math.max(1, Math.round((DEFAULT_WEEKLY_WORKOUTS * days) / 7))

  const ratio = (area: ReportArea, done: number, of: number, graded: boolean): ReportLine => {
    const score = graded && of > 0 ? Math.min(100, (done / of) * 100) : null
    return { area, score, grade: score === null ? null : gradeFor(score), done, of }
  }

  const paceScore = pace === null ? null : PACE_SCORES[pace]
  const lines: ReportLine[] = [
    ratio('logging', calorieDays.length, days, days > 0),
    ratio(
      'calories',
      calorieDays.filter((row) => row.calories_logged <= goals.calories).length,
      calorieDays.length,
      true,
    ),
    ratio('protein', protein.daysOnGoal, protein.loggedDays, goals.proteinG !== null),
    ratio(
      'hydration',
      waterDays.filter((row) => row.water_ml >= goals.waterMl).length,
      days,
      waterDays.length > 0,
    ),
    planned > 0
      ? ratio('training', completed, planned, true)
      : ratio('training', workouts, workoutTarget, days > 0),
    {
      area: 'weight',
      score: paceScore,
      grade: paceScore === null ? null : gradeFor(paceScore),
      done: 0,
      of: 0,
    },
  ]

  const graded = lines.filter((line) => line.score !== null)
  const focus = graded.reduce<ReportLine | null>(
    (worst, line) => (worst === null || line.score! < worst.score! ? line : worst),
    null,
  )
  const overall = average(graded.map((line) => line.score!))

  return {
    lines,
    // An A needs no fixing.
    focus: focus && focus.grade !== 'A' ? focus.area : null,
    overall: overall === null ? null : gradeFor(overall),
  }
}

// ─── Body measurements ──────────────────────────────────────────────────────

export interface MeasureTrend {
  latest: number | null
  change: number | null
  entries: number
}

export interface MeasurementSummary {
  waist: MeasureTrend
  hips: MeasureTrend
  bodyFat: MeasureTrend
  /** Latest waist over height; under 0.5 is the usual guide. */
  waistToHeight: number | null
  points: { day: string; waist: number | null; hips: number | null; bodyFat: number | null }[]
}

export function buildMeasurementSummary(
  measurements: AnalyticsMeasurementRow[],
  heightCm: number | null,
): MeasurementSummary {
  const trend = (values: (number | null)[]): MeasureTrend => {
    const logged = present(values)
    return {
      latest: logged.at(-1) ?? null,
      change: logged.length > 1 ? logged.at(-1)! - logged[0] : null,
      entries: logged.length,
    }
  }
  const waist = trend(measurements.map((row) => row.waist_cm))
  // One chart point per day; a later reading that day replaces an earlier one.
  const byDay = new Map<string, MeasurementSummary['points'][number]>()
  for (const row of measurements) {
    const point = byDay.get(row.day) ?? { day: row.day, waist: null, hips: null, bodyFat: null }
    byDay.set(row.day, {
      day: row.day,
      waist: row.waist_cm ?? point.waist,
      hips: row.hips_cm ?? point.hips,
      bodyFat: row.body_fat_percent ?? point.bodyFat,
    })
  }
  return {
    waist,
    hips: trend(measurements.map((row) => row.hips_cm)),
    bodyFat: trend(measurements.map((row) => row.body_fat_percent)),
    waistToHeight: waist.latest !== null && heightCm ? waist.latest / heightCm : null,
    points: [...byDay.values()],
  }
}

// ─── Medication ─────────────────────────────────────────────────────────────

export interface DoseMarker {
  day: string
  doseMg: number
  name: string
  /** The dose differs from the one before it (or is the first on record). */
  changed: boolean
}

export interface SinceDosePoint {
  /** Whole days since the most recent dose; 0 is dose day. */
  daysSince: number
  appetite: number | null
  sideEffects: number | null
  checkins: number
}

export interface MedicationInsights {
  /** Doses inside the range. */
  markers: DoseMarker[]
  latest: DoseMarker | null
  bySinceDose: SinceDosePoint[]
}

/** Longest gap after a dose that a check-in is still tied to it. */
const MAX_DAYS_SINCE_DOSE = 13

export function buildMedicationInsights(
  doses: AnalyticsDoseRow[],
  checkins: AnalyticsCheckinRow[],
  rangeStart: string,
): MedicationInsights {
  const all: DoseMarker[] = doses.map((dose, index) => ({
    day: dose.day,
    doseMg: dose.dose_mg,
    name: dose.medication_name,
    changed:
      index === 0 ||
      doses[index - 1].dose_mg !== dose.dose_mg ||
      doses[index - 1].medication_name !== dose.medication_name,
  }))

  const buckets = new Map<number, { appetite: number[]; sideEffects: number[]; checkins: number }>()
  for (const checkin of checkins) {
    if (checkin.appetite === null && checkin.side_effects === null) continue
    const lastDose = all.filter((dose) => dose.day <= checkin.day).at(-1)
    if (!lastDose) continue
    const daysSince = daysBetween(lastDose.day, checkin.day)
    if (daysSince > MAX_DAYS_SINCE_DOSE) continue
    const bucket = buckets.get(daysSince) ?? { appetite: [], sideEffects: [], checkins: 0 }
    bucket.checkins += 1
    if (checkin.appetite !== null) bucket.appetite.push(checkin.appetite)
    if (checkin.side_effects !== null) bucket.sideEffects.push(checkin.side_effects)
    buckets.set(daysSince, bucket)
  }

  return {
    markers: all.filter((dose) => dose.day >= rangeStart),
    latest: all.at(-1) ?? null,
    bySinceDose: [...buckets.entries()]
      .sort(([a], [b]) => a - b)
      .map(([daysSince, bucket]) => ({
        daysSince,
        appetite: average(bucket.appetite),
        sideEffects: average(bucket.sideEffects),
        checkins: bucket.checkins,
      })),
  }
}

// ─── Steps and sleep ────────────────────────────────────────────────────────

/** A night under this many hours counts as short sleep. */
export const SHORT_SLEEP_HOURS = 7

export interface ActivitySleepSummary {
  stepPoints: { day: string; steps: number }[]
  averageSteps: number | null
  sleepPoints: { day: string; hours: number }[]
  averageSleepHours: number | null
  shortNights: number
  /** Average calories on days after a short night, and after a longer one. */
  caloriesAfterShortSleep: number | null
  caloriesAfterLongerSleep: number | null
}

/** A check-in's sleep is the night before that day, so it is compared with that day's intake. */
export function buildActivitySleep(
  checkins: AnalyticsCheckinRow[],
  rows: AnalyticsDailyRow[],
): ActivitySleepSummary {
  const stepPoints = checkins.flatMap((row) =>
    row.steps === null ? [] : [{ day: row.day, steps: row.steps }],
  )
  const sleepPoints = checkins.flatMap((row) =>
    row.sleep_hours === null ? [] : [{ day: row.day, hours: row.sleep_hours }],
  )
  const caloriesByDay = new Map(
    rows.filter((row) => row.calorie_entries > 0).map((row) => [row.day, row.calories_logged]),
  )
  const caloriesAfter = (nights: { day: string }[]) =>
    average(present(nights.map((night) => caloriesByDay.get(night.day) ?? null)))
  const short = sleepPoints.filter((night) => night.hours < SHORT_SLEEP_HOURS)

  return {
    stepPoints,
    averageSteps: average(stepPoints.map((point) => point.steps)),
    sleepPoints,
    averageSleepHours: average(sleepPoints.map((point) => point.hours)),
    shortNights: short.length,
    caloriesAfterShortSleep: caloriesAfter(short),
    caloriesAfterLongerSleep: caloriesAfter(
      sleepPoints.filter((night) => night.hours >= SHORT_SLEEP_HOURS),
    ),
  }
}
