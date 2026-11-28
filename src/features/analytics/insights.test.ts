import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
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
  restingCalories,
} from './insights'
import { shiftDay } from './transform'
import type { AnalyticsDailyRow } from './types'

function daily(day: string, overrides: Partial<AnalyticsDailyRow> = {}): AnalyticsDailyRow {
  return {
    day,
    weight_kg: null,
    calories_logged: 0,
    calorie_entries: 0,
    water_ml: 0,
    water_entries: 0,
    exercise_minutes: 0,
    exercise_calories: 0,
    exercise_entries: 0,
    workout_count: 0,
    workout_minutes: 0,
    strength_volume_kg: 0,
    cardio_minutes: 0,
    cardio_distance_km: 0,
    heart_rate_avg: null,
    heart_rate_min: null,
    heart_rate_max: null,
    heart_rate_readings: 0,
    planned_workouts: 0,
    completed_plans: 0,
    workout_type_counts: {},
    ...overrides,
  }
}

/** `count` consecutive days from `start`, each built from its index. */
function days(
  start: string,
  count: number,
  build: (index: number) => Partial<AnalyticsDailyRow>,
): AnalyticsDailyRow[] {
  return Array.from({ length: count }, (_, index) => daily(shiftDay(start, index), build(index)))
}

describe('buildPlateau', () => {
  // Three weeks losing 0.1 kg a day, then three weeks flat at 87.9 kg.
  const falling = days('2026-09-01', 21, (index) => ({
    weight_kg: 90 - index * 0.1,
    calories_logged: 1700,
    calorie_entries: 3,
    workout_count: index % 2,
  }))
  const flat = days('2026-09-22', 21, () => ({
    weight_kg: 87.9,
    calories_logged: 1900,
    calorie_entries: 3,
  }))

  it('spots a flat three weeks and says what changed', () => {
    const plateau = buildPlateau([...falling, ...flat], '2026-10-12', 2000)

    assert.equal(plateau.stalled, true)
    assert.equal(plateau.pace, 'flat')
    assert.deepEqual(
      plateau.changes.map((change) => change.kind),
      ['intake', 'workouts'],
    )
    assert.equal(plateau.underGoal, true)
  })

  it('is not a plateau while the trend is falling', () => {
    assert.equal(buildPlateau(falling, '2026-09-21', 2000).stalled, false)
  })

  it('does not guess without enough weigh-ins', () => {
    assert.equal(buildPlateau(falling.slice(0, 5), '2026-09-05', 2000).stalled, null)
  })
})

describe('expected against actual loss', () => {
  const body = { weightKg: 90, heightCm: 180, age: 40, sex: 'male' as const }

  it('estimates resting calories with Mifflin-St Jeor', () => {
    assert.equal(restingCalories(body), 10 * 90 + 6.25 * 180 - 5 * 40 + 5)
    assert.equal(restingCalories({ ...body, sex: 'female' }), 1664)
    assert.equal(restingCalories({ ...body, heightCm: null }), null)
  })

  it('turns the gap between logs and scale into calories a day', () => {
    // Eating 1,700 while the scale holds still.
    const rows = days('2026-09-01', 22, () => ({
      weight_kg: 90,
      calories_logged: 1700,
      calorie_entries: 3,
    }))
    const { result } = buildExpectedLoss(rows, body)

    assert.ok(result)
    assert.equal(result.spanDays, 21)
    assert.equal(result.actualKg, 0)
    const burn = restingCalories(body)! * 1.2
    assert.ok(Math.abs(result.estimatedBurn - burn) < 1e-9)
    assert.ok(result.expectedKg < 0)
    // Nothing was lost, so the whole logged deficit is unexplained.
    assert.ok(Math.abs(result.gapCaloriesPerDay - (burn - 1700)) < 1e-6)
  })

  it('explains what is missing', () => {
    assert.match(buildExpectedLoss([], { ...body, age: null }).reason ?? '', /Profile/)
    assert.match(buildExpectedLoss([], body).reason ?? '', /14 days/)
  })
})

describe('buildConsistency', () => {
  it('marks each day and counts streaks', () => {
    // 2026-09-02 is a Wednesday, so the grid starts with two blank cells.
    const rows = [
      daily('2026-09-02', { calories_logged: 1800, calorie_entries: 2 }),
      daily('2026-09-03', { calories_logged: 2400, calorie_entries: 2 }),
      daily('2026-09-04', { weight_kg: 90 }),
      daily('2026-09-05', { calories_logged: 1900, calorie_entries: 1 }),
      daily('2026-09-06', { calories_logged: 1900, calorie_entries: 1 }),
      daily('2026-09-07'),
    ]
    const summary = buildConsistency(rows, 2000)

    assert.deepEqual(
      summary.cells.map((cell) => cell?.status ?? null),
      [null, null, 'on', 'over', 'other', 'on', 'on', 'none'],
    )
    assert.equal(summary.loggedDays, 4)
    assert.equal(summary.longestStreak, 2)
    // The unlogged last day (today, so far) doesn't break the streak.
    assert.equal(summary.currentStreak, 2)
  })
})

describe('buildWeekdayPattern', () => {
  it('averages each weekday and finds the highest', () => {
    const rows = [
      daily('2026-09-05', { calories_logged: 2600, calorie_entries: 2 }), // Saturday
      daily('2026-09-07', { calories_logged: 1800, calorie_entries: 2 }), // Monday
      daily('2026-09-12', { calories_logged: 2200, calorie_entries: 2 }), // Saturday
    ]
    const { points, highest } = buildWeekdayPattern(rows, 2000)

    assert.equal(points[0].average, 1800)
    assert.equal(points[5].average, 2400)
    assert.equal(points[1].average, null)
    assert.equal(highest?.weekday, 6)
    assert.equal(highest?.overGoal, 2)
  })
})

describe('buildFastingInsights', () => {
  it('summarizes fasts and compares intake on fasting days', () => {
    const fasting = buildFastingInsights(
      [
        { day: '2026-09-01', minutes: 16 * 60, target_minutes: 16 * 60 },
        { day: '2026-09-03', minutes: 12 * 60, target_minutes: 16 * 60 },
      ],
      [
        daily('2026-09-01', { calories_logged: 1600, calorie_entries: 2 }),
        daily('2026-09-02', { calories_logged: 2000, calorie_entries: 2 }),
        daily('2026-09-03', { calories_logged: 1800, calorie_entries: 2 }),
      ],
    )

    assert.equal(fasting.count, 2)
    assert.equal(fasting.averageHours, 14)
    assert.equal(fasting.longestHours, 16)
    assert.equal(fasting.goalPercent, 50)
    assert.equal(fasting.fastingDayCalories, 1700)
    assert.equal(fasting.otherDayCalories, 2000)
  })
})

describe('buildReportCard', () => {
  it('grades each area and picks the weakest as the focus', () => {
    const rows = days('2026-09-07', 7, (index) => ({
      calories_logged: index < 5 ? 1900 : 2500,
      calorie_entries: index < 6 ? 3 : 0,
      water_ml: 2600,
      water_entries: 1,
      workout_count: index < 3 ? 1 : 0,
    }))
    const card = buildReportCard(
      rows,
      [],
      { calories: 2000, proteinG: null, waterMl: 2500 },
      'steady',
    )
    const byArea = Object.fromEntries(card.lines.map((line) => [line.area, line]))

    assert.equal(byArea.logging.grade, 'B') // 6 of 7 days
    assert.equal(byArea.calories.grade, 'B') // 5 of 6 logged days
    assert.equal(byArea.hydration.grade, 'A')
    assert.equal(byArea.training.grade, 'A') // 3 of 3
    assert.equal(byArea.weight.grade, 'A')
    assert.equal(byArea.protein.grade, null) // no goal set
    assert.equal(card.focus, 'calories')
    assert.equal(card.overall, 'A')
  })

  it('grades training against planned workouts when there are any', () => {
    const rows = [daily('2026-09-07', { planned_workouts: 4, completed_plans: 1, workout_count: 1 })]
    const training = buildReportCard(rows, [], { calories: 2000, proteinG: null, waterMl: 2500 }, null)
      .lines.find((line) => line.area === 'training')

    assert.equal(training?.of, 4)
    assert.equal(training?.grade, 'D')
  })
})

describe('buildMeasurementSummary', () => {
  it('tracks change and waist-to-height', () => {
    const summary = buildMeasurementSummary(
      [
        { day: '2026-09-01', waist_cm: 100, hips_cm: null, body_fat_percent: 30 },
        { day: '2026-09-20', waist_cm: 96, hips_cm: 110, body_fat_percent: null },
      ],
      180,
    )

    assert.equal(summary.waist.latest, 96)
    assert.equal(summary.waist.change, -4)
    assert.equal(summary.hips.change, null)
    assert.equal(summary.bodyFat.latest, 30)
    assert.ok(Math.abs(summary.waistToHeight! - 96 / 180) < 1e-9)
    assert.equal(summary.points.length, 2)
  })

  it('keeps one chart point per day', () => {
    const summary = buildMeasurementSummary(
      [
        { day: '2026-09-01', waist_cm: 100, hips_cm: 110, body_fat_percent: null },
        { day: '2026-09-01', waist_cm: 99, hips_cm: null, body_fat_percent: null },
      ],
      null,
    )
    assert.deepEqual(summary.points, [{ day: '2026-09-01', waist: 99, hips: 110, bodyFat: null }])
  })
})

describe('buildMedicationInsights', () => {
  it('marks dose changes and groups ratings by days since the dose', () => {
    const insights = buildMedicationInsights(
      [
        { day: '2026-08-28', medication_name: 'Med', dose_mg: 0.25 },
        { day: '2026-09-04', medication_name: 'Med', dose_mg: 0.25 },
        { day: '2026-09-11', medication_name: 'Med', dose_mg: 0.5 },
      ],
      [
        { day: '2026-09-04', steps: null, sleep_hours: null, appetite: 2, side_effects: 3 },
        { day: '2026-09-06', steps: null, sleep_hours: null, appetite: 3, side_effects: 1 },
        { day: '2026-09-11', steps: null, sleep_hours: null, appetite: 1, side_effects: 4 },
        { day: '2026-09-12', steps: 8000, sleep_hours: 7, appetite: null, side_effects: null },
      ],
      '2026-09-01',
    )

    // The August dose is before the range but still anchors "changed".
    assert.deepEqual(
      insights.markers.map((marker) => [marker.day, marker.changed]),
      [
        ['2026-09-04', false],
        ['2026-09-11', true],
      ],
    )
    assert.deepEqual(insights.bySinceDose, [
      { daysSince: 0, appetite: 1.5, sideEffects: 3.5, checkins: 2 },
      { daysSince: 2, appetite: 3, sideEffects: 1, checkins: 1 },
    ])
    assert.equal(insights.latest?.doseMg, 0.5)
  })
})

describe('buildActivitySleep', () => {
  it('compares intake after short and longer nights', () => {
    const summary = buildActivitySleep(
      [
        { day: '2026-09-01', steps: 6000, sleep_hours: 5.5, appetite: null, side_effects: null },
        { day: '2026-09-02', steps: 10000, sleep_hours: 8, appetite: null, side_effects: null },
        { day: '2026-09-03', steps: null, sleep_hours: 6, appetite: null, side_effects: null },
      ],
      [
        daily('2026-09-01', { calories_logged: 2300, calorie_entries: 2 }),
        daily('2026-09-02', { calories_logged: 1900, calorie_entries: 2 }),
        daily('2026-09-03', { calories_logged: 2100, calorie_entries: 2 }),
      ],
    )

    assert.equal(summary.averageSteps, 8000)
    assert.equal(summary.averageSleepHours, 6.5)
    assert.equal(summary.shortNights, 2)
    assert.equal(summary.caloriesAfterShortSleep, 2200)
    assert.equal(summary.caloriesAfterLongerSleep, 1900)
  })
})
