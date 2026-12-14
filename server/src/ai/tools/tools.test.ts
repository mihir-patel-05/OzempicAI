import assert from 'node:assert/strict'
import { test } from 'node:test'
import type Anthropic from '@anthropic-ai/sdk'
import type { Db } from '../../db.js'
import { summarizeCalories } from './calories.js'
import { fastingStreaks } from './fasting.js'
import { filterNewGroceries } from './groceries.js'
import { TOOLS, TOOL_DEFINITIONS, executeTool, offeredOn, runTool, toolsOn } from './index.js'
import { formatSpan, mealPlanProblems } from './mealPlans.js'
import { sameJson } from './snapshots.js'
import type { ToolContext } from './types.js'
import { exerciseToRow, rowToExercise, workoutPlanProblems } from './workoutPlans.js'

test('summarizeCalories treats unlogged days as no data, not zero', () => {
  const summary = summarizeCalories(
    [
      { day: '2026-11-09', meal_type: 'breakfast', calories: 400 },
      { day: '2026-11-09', meal_type: 'dinner', calories: 900 },
      { day: '2026-11-14', meal_type: 'lunch', calories: 2100 },
      { day: '2026-11-20', meal_type: 'lunch', calories: 999 }, // outside the range
    ],
    { start: '2026-11-09', end: '2026-11-15' },
    1800,
  )
  assert.equal(summary.days_in_range, 7)
  assert.equal(summary.days_logged, 2)
  assert.equal(summary.total_calories, 3400)
  assert.equal(summary.avg_per_logged_day, 1700)
  assert.equal(summary.avg_logged_weekday, 1300)
  assert.equal(summary.avg_logged_weekend, 2100)
  assert.equal(summary.days_over_goal, 1)
  assert.equal(summary.days_at_or_under_goal, 1)
  assert.equal(summary.days[1]!.total, null)
  assert.deepEqual(summary.days[0]!.by_meal, { breakfast: 400, dinner: 900 })
  assert.equal(summary.days[0]!.weekday, 'Mon')
})

test('summarizeCalories with no logs has no averages', () => {
  const summary = summarizeCalories([], { start: '2026-11-09', end: '2026-11-15' }, 2000)
  assert.equal(summary.days_logged, 0)
  assert.equal(summary.avg_per_logged_day, null)
  assert.ok(summary.days.every((d) => d.total === null))
})

test('filterNewGroceries skips unpurchased matches and repeats, ignoring case and spacing', () => {
  const { toAdd, skipped } = filterNewGroceries(
    [
      { name: 'Eggs', category: 'protein' },
      { name: '  greek   yogurt ', category: 'dairy' },
      { name: 'Spinach', category: 'produce' },
      { name: 'spinach', category: 'produce' },
    ],
    ['eggs'],
  )
  assert.deepEqual(toAdd, [
    { name: 'greek yogurt', category: 'dairy' },
    { name: 'Spinach', category: 'produce' },
  ])
  assert.deepEqual(skipped, ['Eggs', 'spinach'])
})

test('mealPlanProblems enforces real dates within today..today+21', () => {
  const meal = (planned_date: string) => ({ planned_date, meal_type: 'dinner' as const, name: 'Tacos', calories: 600 })
  assert.deepEqual(mealPlanProblems([meal('2026-11-14'), meal('2026-12-05')], '2026-11-14'), [])
  const problems = mealPlanProblems(
    [meal('2026-11-13'), meal('2026-12-06'), meal('2026-02-30'), meal('next monday')],
    '2026-11-14',
  )
  assert.equal(problems.length, 4)
  assert.match(problems[0]!, /between 2026-11-14 and 2026-12-05/)
  assert.match(problems[2]!, /real date/)
})

test('formatSpan', () => {
  assert.equal(formatSpan('2026-11-16', '2026-11-22'), 'Nov 16–22')
  assert.equal(formatSpan('2026-11-30', '2026-12-06'), 'Nov 30–Dec 6')
  assert.equal(formatSpan('2026-11-16', '2026-11-16'), 'Nov 16')
})

// ─── executeTool with a fake database ───────────────────────────────────────

function fakeDb(handler: (sql: string, params: unknown[]) => unknown[] = () => []) {
  const calls: string[] = []
  const db = {
    async query(sql: string, params: unknown[] = []) {
      calls.push(sql)
      return { rows: handler(sql, params), rowCount: 0 }
    },
  } as unknown as Db
  return { db, calls }
}

function ctx(db: Db): ToolContext {
  return { db, userId: '00000000-0000-0000-0000-000000000001', tz: 'UTC', today: '2026-11-14' }
}

function toolUse(name: string, input: unknown): Anthropic.Beta.BetaToolUseBlock {
  return { type: 'tool_use', id: 'toolu_test', name, input } as Anthropic.Beta.BetaToolUseBlock
}

test('executeTool rejects unknown tools and invalid input without touching the database', async () => {
  const { db, calls } = fakeDb()
  const unknown = await executeTool(toolUse('delete_everything', {}), ctx(db))
  assert.equal(unknown.result.is_error, true)
  assert.equal(unknown.event.status, 'error')

  const badCategory = await executeTool(
    toolUse('add_grocery_items', { items: [{ name: 'Milk', category: 'frozen' }] }),
    ctx(db),
  )
  assert.equal(badCategory.result.is_error, true)

  const tooMany = await executeTool(
    toolUse('add_grocery_items', {
      items: Array.from({ length: 41 }, (_, i) => ({ name: `Item ${i}`, category: 'other' })),
    }),
    ctx(db),
  )
  assert.equal(tooMany.result.is_error, true)

  const zeroCalories = await executeTool(
    toolUse('create_meal_plan', {
      meals: [{ planned_date: '2026-11-16', meal_type: 'dinner', name: 'Soup', calories: 0 }],
    }),
    ctx(db),
  )
  assert.equal(zeroCalories.result.is_error, true)
  assert.equal(calls.length, 0)
})

test('runTool reports problems as messages and successes as outcomes', async () => {
  const { db, calls } = fakeDb((sql) => (sql.includes('from public.users') ? [{ daily_calorie_goal: 1800 }] : []))
  const unknown = await runTool('delete_everything', {}, ctx(db), 'coach')
  assert.deepEqual(unknown, { ok: false, message: 'Unknown tool: delete_everything' })

  const invalid = await runTool('get_grocery_list', {}, ctx(db), 'coach')
  assert.equal(invalid.ok, false)
  assert.equal(calls.length, 0)

  const ok = await runTool('get_profile', {}, ctx(db), 'coach')
  assert.ok(ok.ok)
  const profile = ok.outcome.result as { daily_calorie_goal: number; today: string; timezone: string }
  assert.equal(profile.daily_calorie_goal, 1800)
  assert.equal(profile.today, '2026-11-14')
  assert.equal(profile.timezone, 'UTC')
})

test('create_meal_plan saves nothing when any date is out of range', async () => {
  const { db, calls } = fakeDb()
  const out = await executeTool(
    toolUse('create_meal_plan', {
      meals: [
        { planned_date: '2026-11-16', meal_type: 'dinner', name: 'Soup', calories: 500 },
        { planned_date: '2027-01-01', meal_type: 'dinner', name: 'Stew', calories: 600 },
      ],
    }),
    ctx(db),
  )
  assert.equal(out.result.is_error, true)
  assert.match(String(out.result.content), /Nothing was saved/)
  assert.equal(calls.length, 0)
})

test('add_grocery_items reports created ids and skipped duplicates', async () => {
  const { db, calls } = fakeDb((sql) => {
    if (sql.includes('to_jsonb')) return [{ row: { id: 'g1', name: 'Milk', category: 'dairy', is_purchased: false } }]
    if (sql.includes('not is_purchased')) return [{ name: 'Eggs' }]
    if (sql.includes('insert into public.grocery_items')) return [{ id: 'g1', name: 'Milk' }]
    return []
  })
  const out = await executeTool(
    toolUse('add_grocery_items', {
      items: [
        { name: 'eggs', category: 'protein' },
        { name: 'Milk', category: 'dairy' },
      ],
    }),
    ctx(db),
  )
  assert.equal(out.result.is_error, undefined)
  assert.deepEqual(JSON.parse(String(out.result.content)), { added: ['Milk'], skipped_duplicates: ['eggs'] })
  assert.deepEqual(out.event.created_ids, ['g1'])
  assert.equal(out.event.resource, 'grocery-items')
  assert.equal(out.event.summary, 'Added 1 item to Groceries')
  // Duplicate check, insert, then the snapshot Undo uses.
  assert.equal(calls.length, 3)
})

// ─── Tool definitions ───────────────────────────────────────────────────────

const UNSUPPORTED_STRICT_KEYWORDS = ['minimum', 'maximum', 'multipleOf', 'minLength', 'maxLength', 'maxItems']

function walk(node: unknown, visit: (obj: Record<string, unknown>) => void) {
  if (!node || typeof node !== 'object') return
  visit(node as Record<string, unknown>)
  for (const value of Object.values(node)) walk(value, visit)
}

// The API's limits across all strict schemas in one request.
const MAX_STRICT_TOOLS = 20
const MAX_OPTIONAL_PARAMS = 24
const MAX_UNION_PARAMS = 16

// Tools left non-strict on purpose: their nested schemas compile to a grammar
// over the API's internal size cap, which the counted limits below can't see
// ("The compiled grammar is too large"). Zod still validates their input.
// Making either strict again needs a check against the real API first
// (npm run smoke:ai).
const NON_STRICT_TOOLS = new Set(['create_workout_plans', 'update_workout_plan'])

test('strict tool schemas avoid keywords structured outputs rejects and stay within limits', () => {
  let optional = 0
  let unions = 0
  for (const tool of TOOL_DEFINITIONS) {
    if (NON_STRICT_TOOLS.has(tool.name)) {
      assert.ok(!tool.strict, `${tool.name} must stay non-strict (grammar size limit)`)
      continue
    }
    assert.equal(tool.strict, true, `${tool.name} should be strict`)
    walk(tool.input_schema, (obj) => {
      for (const keyword of UNSUPPORTED_STRICT_KEYWORDS) {
        assert.ok(!(keyword in obj), `${tool.name} uses unsupported keyword ${keyword}`)
      }
      if (obj.type === 'object') {
        assert.equal(obj.additionalProperties, false, `${tool.name}: objects need additionalProperties false`)
        const props = Object.entries((obj.properties as Record<string, Record<string, unknown>>) ?? {})
        const required = (obj.required as string[]) ?? []
        for (const name of required) {
          assert.ok(props.some(([key]) => key === name), `${tool.name}: required ${name} is not a property`)
        }
        for (const [name, schema] of props) {
          if (!required.includes(name)) optional += 1
          if (Array.isArray(schema.type) || 'anyOf' in schema) unions += 1
        }
      }
    })
  }
  assert.ok(TOOL_DEFINITIONS.length <= MAX_STRICT_TOOLS, `${TOOL_DEFINITIONS.length} strict tools`)
  assert.ok(optional <= MAX_OPTIONAL_PARAMS, `${optional} optional parameters`)
  assert.ok(unions <= MAX_UNION_PARAMS, `${unions} union-typed parameters`)
})

test('tool definitions are sorted and unique', () => {
  const names = TOOL_DEFINITIONS.map((t) => t.name)
  assert.deepEqual(names, [...names].sort())
  assert.equal(new Set(names).size, names.length)
  // No tool can delete data or mark items purchased.
  assert.ok(names.every((n) => !/delete|remove|purchase/.test(n)))
})

// ─── Workout plans ──────────────────────────────────────────────────────────

const PLAN_ID = '11111111-2222-4333-8444-555555555555'

test('exerciseToRow converts imperial input to kg and km, and rowToExercise converts back', () => {
  const row = exerciseToRow({ exercise_name: ' Bench press ', machine: '  ', sets: 3, reps: 8, weight: 135 }, 'imperial')
  assert.equal(row.exercise_name, 'Bench press')
  assert.equal(row.machine, null)
  assert.ok(Math.abs(row.target_weight_kg! - 61.235) < 0.001)
  assert.equal(row.target_distance_km, null)
  assert.deepEqual(rowToExercise(row, 'imperial'), { exercise_name: 'Bench press', sets: 3, reps: 8, weight: 135 })

  const run = exerciseToRow({ exercise_name: 'Run', distance: 3.1, duration_minutes: 30 }, 'imperial')
  assert.ok(Math.abs(run.target_distance_km! - 4.989) < 0.001)
  assert.deepEqual(rowToExercise(run, 'metric'), { exercise_name: 'Run', duration_minutes: 30, distance: 4.99 })
})

test('workoutPlanProblems enforces real dates within today..today+21', () => {
  const workout = (planned_date: string) => ({
    name: 'Push day',
    workout_type: 'push' as const,
    planned_date,
    notes: '',
    exercises: [],
  })
  assert.deepEqual(workoutPlanProblems([workout('2026-11-14'), workout('2026-12-05')], '2026-11-14'), [])
  const problems = workoutPlanProblems([workout('2026-11-13'), workout('2026-02-30')], '2026-11-14')
  assert.equal(problems.length, 2)
  assert.match(problems[0]!, /between 2026-11-14 and 2026-12-05/)
  assert.match(problems[1]!, /real date/)
})

test('create_workout_plans rejects bad input without touching the database', async () => {
  const { db, calls } = fakeDb()
  const badType = await executeTool(
    toolUse('create_workout_plans', {
      unit_system: 'metric',
      workouts: [{ name: 'Yoga', workout_type: 'stretching', planned_date: '2026-11-16', notes: '', exercises: [] }],
    }),
    ctx(db),
  )
  assert.equal(badType.result.is_error, true)

  const pastDate = await executeTool(
    toolUse('create_workout_plans', {
      unit_system: 'metric',
      workouts: [{ name: 'Legs', workout_type: 'legs', planned_date: '2026-11-01', notes: '', exercises: [] }],
    }),
    ctx(db),
  )
  assert.equal(pastDate.result.is_error, true)
  assert.match(String(pastDate.result.content), /Nothing was saved/)
  assert.equal(calls.length, 0)
})

test('create_workout_plans saves plans with exercises, skips duplicates and reports ids for Undo', async () => {
  const inserted: unknown[][] = []
  const { db } = fakeDb((sql, params) => {
    if (sql.includes('select planned_date, name from public.workout_plans')) {
      return [{ planned_date: '2026-11-16', name: 'push day' }]
    }
    if (sql.includes('insert into public.workout_plans')) return [{ id: 'w1' }]
    if (sql.includes('insert into public.workout_plan_exercises')) inserted.push(params)
    return []
  })
  const out = await executeTool(
    toolUse('create_workout_plans', {
      unit_system: 'imperial',
      workouts: [
        { name: 'Push day', workout_type: 'push', planned_date: '2026-11-16', notes: '', exercises: [] },
        {
          name: 'Leg day',
          workout_type: 'legs',
          planned_date: '2026-11-19',
          notes: 'Rest 2 min',
          exercises: [
            { exercise_name: 'Back squat', sets: 4, reps: 6, weight: 185 },
            { exercise_name: 'Leg curl', machine: 'Seated leg curl', sets: 3, reps: 12 },
          ],
        },
      ],
    }),
    ctx(db),
  )
  assert.equal(out.result.is_error, undefined)
  const result = JSON.parse(String(out.result.content))
  assert.equal(result.saved, 1)
  assert.deepEqual(result.skipped_already_planned, ['2026-11-16: Push day'])
  assert.deepEqual(out.event.created_ids, ['w1'])
  assert.equal(out.event.resource, 'workout-plans')
  assert.equal(out.event.summary, 'Planned Leg day for Thu, Nov 19')
  assert.equal(inserted.length, 1)
  assert.deepEqual(inserted[0]![2], ['Back squat', 'Leg curl'])
  assert.deepEqual(inserted[0]![3], [null, 'Seated leg curl'])
})

test('update_workout_plan replaces the workout and returns the previous version', async () => {
  let snapshots = 0
  const { db, calls } = fakeDb((sql) => {
    if (sql.includes('to_jsonb')) return [{ row: { id: PLAN_ID, notes: snapshots++ === 0 ? null : 'Go light' } }]
    if (sql.includes('for update')) {
      return [{ id: PLAN_ID, name: 'Push day', workout_type: 'push', planned_date: '2026-11-10', notes: null, completed_at: null }]
    }
    if (sql.includes('from public.workout_plan_exercises')) {
      return [
        {
          plan_id: PLAN_ID,
          exercise_name: 'Bench press',
          machine: null,
          target_sets: 3,
          target_reps: 8,
          target_weight_kg: 60,
          target_duration_minutes: null,
          target_distance_km: null,
        },
      ]
    }
    if (sql.includes('select unit_system')) return [{ unit_system: 'metric' }]
    if (sql.includes('update public.workout_plans')) {
      return [{ id: PLAN_ID, name: 'Push day', workout_type: 'push', planned_date: '2026-11-10', notes: 'Go light', completed_at: null }]
    }
    return []
  })
  const out = await executeTool(
    toolUse('update_workout_plan', {
      plan_id: PLAN_ID,
      unit_system: 'metric',
      workout: {
        name: 'Push day',
        workout_type: 'push',
        // Unchanged, so a past date is fine.
        planned_date: '2026-11-10',
        notes: 'Go light',
        exercises: [{ exercise_name: 'Incline dumbbell press', sets: 3, reps: 10, weight: 20 }],
      },
    }),
    ctx(db),
  )
  assert.equal(out.result.is_error, undefined)
  const result = JSON.parse(String(out.result.content))
  assert.deepEqual(result.previous.exercises, [{ exercise_name: 'Bench press', sets: 3, reps: 8, weight: 60 }])
  assert.deepEqual(result.updated.exercises, [{ exercise_name: 'Incline dumbbell press', sets: 3, reps: 10, weight: 20 }])
  assert.equal(result.updated.notes, 'Go light')
  assert.deepEqual(out.event.created_ids, [])
  assert.equal(out.event.resource, 'workout-plans')
  assert.equal(out.event.summary, 'Updated Push day for Tue, Nov 10')
  assert.ok(calls.some((sql) => sql.includes('delete from public.workout_plan_exercises')))
  assert.equal(snapshots, 2, 'one snapshot before the edit and one after')
})

test('update_workout_plan refuses unknown plans and moves into the past', async () => {
  const missing = fakeDb()
  const notFound = await executeTool(
    toolUse('update_workout_plan', {
      plan_id: PLAN_ID,
      unit_system: 'metric',
      workout: { name: 'Legs', workout_type: 'legs', planned_date: '2026-11-16', notes: '', exercises: [] },
    }),
    ctx(missing.db),
  )
  assert.equal(notFound.result.is_error, true)
  assert.match(String(notFound.result.content), /get_workout_plans/)

  const existing = fakeDb((sql) =>
    sql.includes('for update')
      ? [{ id: PLAN_ID, name: 'Legs', workout_type: 'legs', planned_date: '2026-11-16', notes: null, completed_at: null }]
      : [],
  )
  const intoPast = await executeTool(
    toolUse('update_workout_plan', {
      plan_id: PLAN_ID,
      unit_system: 'metric',
      workout: { name: 'Legs', workout_type: 'legs', planned_date: '2026-11-12', notes: '', exercises: [] },
    }),
    ctx(existing.db),
  )
  assert.equal(intoPast.result.is_error, true)
  assert.ok(!existing.calls.some((sql) => sql.startsWith('update')))

  const badId = await executeTool(
    toolUse('update_workout_plan', {
      plan_id: 'Push day',
      unit_system: 'metric',
      workout: { name: 'Legs', workout_type: 'legs', planned_date: '2026-11-16', notes: '', exercises: [] },
    }),
    ctx(missing.db),
  )
  assert.equal(badId.result.is_error, true)
})

test('every tool declares a scope that matches what it does', () => {
  for (const tool of TOOLS) {
    const name = tool.definition.name
    assert.ok(tool.title.trim(), `${name} needs a title`)
    if (name.startsWith('get_')) {
      assert.equal(tool.scope, 'read', `${name} reads, so its scope is read`)
      assert.equal(tool.destructive, undefined, `${name} is read-only`)
    } else {
      assert.equal(tool.scope, 'write', `${name} changes data, so its scope is write`)
    }
  }
})

test('get_grocery_list and get_meal_plans return row ids so agents can target edits', async () => {
  const { db } = fakeDb((sql) => {
    if (sql.includes('from public.grocery_items')) {
      return [
        { id: 'g1', name: 'Milk', category: 'dairy', is_purchased: false },
        { id: 'g2', name: 'Eggs', category: 'protein', is_purchased: true },
      ]
    }
    if (sql.includes('from public.meal_plans')) {
      return [{ id: 'm1', planned_date: '2026-11-16', meal_type: 'dinner', name: 'Tacos', calories: 600 }]
    }
    return []
  })
  const groceries = await runTool('get_grocery_list', { include_purchased: true }, ctx(db), 'mcp')
  assert.ok(groceries.ok)
  assert.deepEqual((groceries.outcome.result as { items: unknown[] }).items, [
    { id: 'g1', name: 'Milk', category: 'dairy' },
    { id: 'g2', name: 'Eggs', category: 'protein', purchased: true },
  ])

  const meals = await runTool(
    'get_meal_plans',
    { range: 'custom', start_date: '2026-11-16', end_date: '2026-11-22' },
    ctx(db),
    'mcp',
  )
  assert.ok(meals.ok)
  const days = (meals.outcome.result as { days_with_plans: { meals: { id: string }[] }[] }).days_with_plans
  assert.equal(days[0]!.meals[0]!.id, 'm1')
})

test('a tool can stay out of the coach and still be offered to AI apps', () => {
  const [base] = TOOLS
  assert.ok(base)
  assert.equal(offeredOn(base, 'coach'), true)
  assert.equal(offeredOn(base, 'mcp'), true)
  const mcpOnly = { ...base, surfaces: { coach: false } }
  assert.equal(offeredOn(mcpOnly, 'coach'), false)
  assert.equal(offeredOn(mcpOnly, 'mcp'), true)

  const coachNames = new Set(TOOL_DEFINITIONS.map((tool) => tool.name))
  assert.deepEqual(
    [...coachNames].sort(),
    toolsOn('coach')
      .map((tool) => tool.definition.name)
      .sort(),
  )
  for (const tool of TOOLS) {
    assert.equal(coachNames.has(tool.definition.name), offeredOn(tool, 'coach'), tool.definition.name)
  }
})

test('sameJson compares snapshots regardless of key order', () => {
  assert.ok(sameJson({ a: 1, b: [1, { c: null }] }, { b: [1, { c: null }], a: 1 }))
  assert.ok(!sameJson({ a: 1 }, { a: 1, b: 2 }))
  assert.ok(!sameJson({ a: [1, 2] }, { a: [2, 1] }))
  assert.ok(!sameJson({ a: null }, { a: 0 }))
  assert.ok(!sameJson([], {}))
})

// ─── Grocery edits (AI apps only) ───────────────────────────────────────────

const G1 = 'aaaaaaaa-0000-4000-8000-000000000001'
const G2 = 'aaaaaaaa-0000-4000-8000-000000000002'

test('grocery edit tools are offered to AI apps, not the coach', async () => {
  const { db, calls } = fakeDb()
  for (const name of ['update_grocery_items', 'remove_grocery_items', 'clear_purchased_groceries']) {
    assert.ok(!TOOL_DEFINITIONS.some((tool) => tool.name === name), name)
    const out = await executeTool(toolUse(name, { ids: [G1] }), ctx(db))
    assert.equal(out.result.content, `Unknown tool: ${name}`)
  }
  assert.equal(calls.length, 0)
})

test('update_grocery_items changes nothing when an id is unknown, repeated or the edit is empty', async () => {
  const { db, calls } = fakeDb((sql) => (sql.includes('for update') ? [{ id: G1 }] : []))
  const unknown = await runTool('update_grocery_items', { items: [{ id: G1, purchased: true }, { id: G2, name: 'Oats' }] }, ctx(db), 'mcp')
  assert.equal(unknown.ok, false)
  assert.match(!unknown.ok ? unknown.message : '', new RegExp(`no grocery item with id ${G2}`))

  const repeated = await runTool('update_grocery_items', { items: [{ id: G1, purchased: true }, { id: G1, name: 'Oats' }] }, ctx(db), 'mcp')
  assert.equal(repeated.ok, false)

  const empty = await runTool('update_grocery_items', { items: [{ id: G1 }] }, ctx(db), 'mcp')
  assert.equal(empty.ok, false)
  assert.match(!empty.ok ? empty.message : '', /at least one of name, category or purchased/)

  const notAnId = await runTool('update_grocery_items', { items: [{ id: 'Milk', purchased: true }] }, ctx(db), 'mcp')
  assert.equal(notAnId.ok, false)
  assert.ok(!calls.some((sql) => sql.includes('update public.grocery_items')))
})

test('update_grocery_items edits the named fields and snapshots before and after', async () => {
  let snapshots = 0
  const params: unknown[][] = []
  const { db } = fakeDb((sql, p) => {
    if (sql.includes('for update')) return [{ id: G1 }, { id: G2 }]
    if (sql.includes('to_jsonb')) {
      snapshots++
      return [
        { row: { id: G1, name: 'Milk', is_purchased: snapshots > 1 } },
        { row: { id: G2, name: snapshots > 1 ? 'Rolled oats' : 'Oats', is_purchased: false } },
      ]
    }
    if (sql.includes('update public.grocery_items')) {
      params.push(p)
      return [
        { id: G1, name: 'Milk', category: 'dairy', is_purchased: true },
        { id: G2, name: 'Rolled oats', category: 'grains', is_purchased: false },
      ]
    }
    return []
  })
  const run = await runTool(
    'update_grocery_items',
    { items: [{ id: G1, purchased: true }, { id: G2, name: '  Rolled   oats ', category: 'grains' }] },
    ctx(db),
    'mcp',
  )
  assert.ok(run.ok)
  assert.equal(run.outcome.summary, 'Updated 2 grocery items')
  assert.deepEqual(params[0]!.slice(2), [[null, 'Rolled oats'], [null, 'grains'], [true, null]])
  assert.equal(run.outcome.changes?.before[1]!.name, 'Oats')
  assert.equal(run.outcome.changes?.after[1]!.name, 'Rolled oats')
})

test('remove_grocery_items deletes the rows and keeps them for Undo', async () => {
  const { db, calls } = fakeDb((sql) => {
    if (sql.includes('for update')) return [{ id: G1 }]
    if (sql.includes('to_jsonb')) return [{ row: { id: G1, name: 'Milk' } }]
    return []
  })
  const run = await runTool('remove_grocery_items', { ids: [G1] }, ctx(db), 'mcp')
  assert.ok(run.ok)
  assert.deepEqual(run.outcome.result, { removed: ['Milk'] })
  assert.equal(run.outcome.summary, 'Removed 1 item from Groceries')
  assert.deepEqual(run.outcome.changes, { before: [{ id: G1, name: 'Milk' }], after: [] })
  assert.ok(calls.some((sql) => sql.startsWith('delete from public.grocery_items')))

  // Postgres matches uuids in any case; the snapshot must too, or the
  // removal would go unlogged and couldn't be undone.
  const upper = await runTool('remove_grocery_items', { ids: [G1.toUpperCase()] }, ctx(db), 'mcp')
  assert.ok(upper.ok)
  assert.equal(upper.outcome.changes?.before.length, 1)
})

test('clear_purchased_groceries removes only purchased items, in bounded batches', async () => {
  const none = fakeDb()
  const empty = await runTool('clear_purchased_groceries', {}, ctx(none.db), 'mcp')
  assert.ok(empty.ok)
  assert.equal(empty.outcome.summary, 'No purchased items to clear')
  assert.ok(!none.calls.some((sql) => sql.startsWith('delete')))

  const ids = Array.from({ length: 501 }, (_, i) => `aaaaaaaa-0000-4000-8000-${String(i).padStart(12, '0')}`)
  const many = fakeDb((sql, p) => {
    if (sql.includes('is_purchased') && sql.includes('for update')) return ids.map((id) => ({ id }))
    if (sql.includes('to_jsonb')) return (p[0] as string[]).map((id) => ({ row: { id } }))
    return []
  })
  const run = await runTool('clear_purchased_groceries', {}, ctx(many.db), 'mcp')
  assert.ok(run.ok)
  assert.deepEqual(run.outcome.result, { removed: 500, more_remain: true })
  assert.equal(run.outcome.changes?.before.length, 500)
})

// ─── Meal plan edits (AI apps only) ─────────────────────────────────────────

const M1 = 'bbbbbbbb-0000-4000-8000-000000000001'
const M2 = 'bbbbbbbb-0000-4000-8000-000000000002'

test('update_planned_meals only checks dates that move, and changes nothing on any problem', async () => {
  const { db, calls } = fakeDb((sql) =>
    sql.includes('for update')
      ? [
          { id: M1, planned_date: '2026-11-10' },
          { id: M2, planned_date: '2026-11-15' },
        ]
      : [],
  )
  const bad = await runTool(
    'update_planned_meals',
    {
      meals: [
        { id: M1, planned_date: '2026-11-10', calories: 650 }, // past but unchanged: fine
        { id: M2, planned_date: '2026-11-13' }, // moved into the past
      ],
    },
    ctx(db),
    'mcp',
  )
  assert.equal(bad.ok, false)
  assert.match(!bad.ok ? bad.message : '', /meals\[1\].*between 2026-11-14 and 2026-12-05/)
  assert.doesNotMatch(!bad.ok ? bad.message : '', /meals\[0\]/)
  assert.ok(!calls.some((sql) => sql.includes('update public.meal_plans')))

  const empty = await runTool('update_planned_meals', { meals: [{ id: M1 }] }, ctx(db), 'mcp')
  assert.equal(empty.ok, false)
})

test('update_planned_meals sends only the changed fields', async () => {
  const params: unknown[][] = []
  const { db } = fakeDb((sql, p) => {
    if (sql.includes('for update')) return [{ id: M1, planned_date: '2026-11-16' }]
    if (sql.includes('to_jsonb')) return [{ row: { id: M1 } }]
    if (sql.includes('update public.meal_plans')) {
      params.push(p)
      return [{ id: M1, planned_date: '2026-11-17', meal_type: 'dinner', name: 'Salmon bowl', calories: 640 }]
    }
    return []
  })
  const run = await runTool(
    'update_planned_meals',
    { meals: [{ id: M1, planned_date: '2026-11-17', name: 'Salmon bowl' }] },
    ctx(db),
    'mcp',
  )
  assert.ok(run.ok)
  assert.deepEqual(params[0]!.slice(2), [['2026-11-17'], [null], ['Salmon bowl'], [null]])
  assert.equal(run.outcome.summary, 'Updated 1 planned meal')
  assert.equal(run.outcome.resource, 'meal-plans')
})

test('delete_planned_meals refuses unknown ids and removes the rest only when all exist', async () => {
  const missing = fakeDb((sql) => (sql.includes('for update') ? [{ id: M1 }] : []))
  const refused = await runTool('delete_planned_meals', { ids: [M1, M2] }, ctx(missing.db), 'mcp')
  assert.equal(refused.ok, false)
  assert.match(!refused.ok ? refused.message : '', /no planned meal with id .*get_meal_plans/)
  assert.ok(!missing.calls.some((sql) => sql.startsWith('delete')))

  const { db, calls } = fakeDb((sql) => {
    if (sql.includes('for update')) return [{ id: M1 }]
    if (sql.includes('to_jsonb')) {
      return [{ row: { id: M1, planned_date: '2026-11-16', meal_type: 'dinner', name: 'Tacos', calories: 600 } }]
    }
    return []
  })
  const run = await runTool('delete_planned_meals', { ids: [M1] }, ctx(db), 'mcp')
  assert.ok(run.ok)
  assert.deepEqual(run.outcome.result, { removed: [{ planned_date: '2026-11-16', meal_type: 'dinner', name: 'Tacos' }] })
  assert.equal(run.outcome.changes?.after.length, 0)
  assert.ok(calls.some((sql) => sql.startsWith('delete from public.meal_plans')))
})

// ─── Workout removal and completion (AI apps only) ──────────────────────────

test('delete_workout_plans removes plans and keeps their exercises for Undo', async () => {
  const snapshot = { id: PLAN_ID, name: 'Push day', planned_date: '2026-11-19', exercises: [{ exercise_name: 'Bench press' }] }
  const { db, calls } = fakeDb((sql) => {
    if (sql.includes('for update')) return [{ id: PLAN_ID }]
    if (sql.includes('to_jsonb')) return [{ row: snapshot }]
    return []
  })
  const run = await runTool('delete_workout_plans', { plan_ids: [PLAN_ID] }, ctx(db), 'mcp')
  assert.ok(run.ok)
  assert.equal(run.outcome.summary, 'Removed Push day on Thu, Nov 19')
  assert.deepEqual(run.outcome.changes, { before: [{ ...snapshot, links_checked: true }], after: [] })
  assert.ok(calls.some((sql) => sql.startsWith('delete from public.workout_plans')))
})

test('complete_workout_plan ticks a plan off once and leaves a done plan alone', async () => {
  const plan = (completed_at: string | null) =>
    fakeDb((sql) => {
      if (sql.includes('for update')) return [{ id: PLAN_ID, name: 'Push day', planned_date: '2026-11-14', completed_at }]
      if (sql.includes('to_jsonb')) return [{ row: { id: PLAN_ID } }]
      return []
    })

  const open = plan(null)
  const done = await runTool('complete_workout_plan', { plan_id: PLAN_ID, completed: true }, ctx(open.db), 'mcp')
  assert.ok(done.ok)
  assert.equal(done.outcome.summary, 'Marked Push day on Sat, Nov 14 done')
  assert.ok(open.calls.some((sql) => sql.includes('set completed_at')))

  const already = plan('2026-11-14T18:00:00Z')
  const again = await runTool('complete_workout_plan', { plan_id: PLAN_ID, completed: true }, ctx(already.db), 'mcp')
  assert.ok(again.ok)
  assert.deepEqual(again.outcome.changes, { before: [], after: [] })
  assert.ok(!already.calls.some((sql) => sql.includes('set completed_at')))
})

// ─── Fasting ────────────────────────────────────────────────────────────────

test('fastingStreaks counts days in a row up to today, and the best run', () => {
  const days = ['2026-11-14', '2026-11-13', '2026-11-12', '2026-11-08', '2026-11-07', '2026-11-06', '2026-11-05']
  assert.deepEqual(fastingStreaks(days, '2026-11-14'), { current: 3, best: 4 })
  // Today without a fast yet doesn't break the streak; a missed yesterday does.
  assert.deepEqual(fastingStreaks(days, '2026-11-15'), { current: 3, best: 4 })
  assert.deepEqual(fastingStreaks(days, '2026-11-16'), { current: 0, best: 4 })
  // Across a month end.
  assert.deepEqual(fastingStreaks(['2026-11-30', '2026-12-01'], '2026-12-01'), { current: 2, best: 2 })
  assert.deepEqual(fastingStreaks([], '2026-11-14'), { current: 0, best: 0 })
})

test('get_fasting_history is read-only and offered to the coach and AI apps', () => {
  const coach = toolsOn('coach').map((t) => t.definition.name)
  const mcp = toolsOn('mcp').map((t) => t.definition.name)
  assert.ok(coach.includes('get_fasting_history'))
  assert.ok(mcp.includes('get_fasting_history'))
  assert.equal(TOOLS.find((t) => t.definition.name === 'get_fasting_history')?.scope, 'read')
})

test('get_fasting_history shapes the running fast, totals, streak and list', async () => {
  const { db, calls } = fakeDb((sql, params) => {
    if (sql.includes('count(*)')) {
      return [{ fasts: 3, goals_met: 2, avg_hours: 16.2333, longest_hours: 18.04, total_hours: 48.7 }]
    }
    if (sql.includes('ended_at is null')) {
      return [{ started: '2026-11-14 20:00', goal_at: '2026-11-15 12:00', hours: 4.25, target_minutes: 960 }]
    }
    if (sql.includes('distinct')) return [{ day: '2026-11-14' }, { day: '2026-11-13' }, { day: '2026-11-11' }]
    if (sql.includes('order by ended_at desc')) {
      assert.deepEqual(params.slice(1), ['UTC', '2026-11-08', '2026-11-14'])
      return [
        { day: '2026-11-14', started: '2026-11-13 19:30', ended: '2026-11-14 11:32', hours: 16.04, target_minutes: 960, met: true, notes: 'x'.repeat(500) },
        { day: '2026-11-12', started: '2026-11-11 20:00', ended: '2026-11-12 10:00', hours: 14, target_minutes: 23 * 60, met: false, notes: null },
      ]
    }
    return []
  })
  const run = await runTool(
    'get_fasting_history',
    { range: 'custom', start_date: '2026-11-08', end_date: '2026-11-14' },
    ctx(db),
    'coach',
  )
  assert.ok(run.ok)
  const result = run.outcome.result as Record<string, any>
  assert.deepEqual(result.running, {
    started: '2026-11-14 20:00',
    goal: '16:8',
    goal_hours: 16,
    hours_so_far: 4.3,
    goal_at: '2026-11-15 12:00',
    reached: false,
  })
  assert.equal(result.ended_fasts, 3)
  assert.equal(result.goals_met, 2)
  assert.equal(result.goal_met_pct, 67)
  assert.equal(result.avg_hours, 16.2)
  assert.equal(result.longest_hours, 18)
  assert.deepEqual(result.streak_days, { current: 2, best: 2 })
  assert.equal(result.fasts.length, 2)
  assert.equal(result.fasts[0].notes.length, 200)
  assert.equal(result.fasts[1].goal, 'OMAD')
  assert.equal('notes' in result.fasts[1], false)
  // The range had 3 fasts and the list shows 2: say so rather than look complete.
  assert.equal(result.fasts_not_listed, 1)
  assert.equal(run.outcome.summary, undefined)
  assert.equal(calls.length, 4)
})

test('get_fasting_history with no fasts reports zeros, not made-up averages', async () => {
  const { db } = fakeDb((sql) => (sql.includes('count(*)') ? [{ fasts: 0, goals_met: 0, avg_hours: null, longest_hours: null, total_hours: null }] : []))
  const run = await runTool('get_fasting_history', { range: 'last_7_days', start_date: null, end_date: null }, ctx(db), 'mcp')
  assert.ok(run.ok)
  const result = run.outcome.result as Record<string, unknown>
  assert.equal(result.running, null)
  assert.equal(result.ended_fasts, 0)
  assert.equal(result.goal_met_pct, null)
  assert.equal(result.avg_hours, null)
  assert.equal(result.total_hours, 0)
  assert.deepEqual(result.fasts, [])
  assert.equal('fasts_not_listed' in result, false)
})

// ─── Calorie goal ───────────────────────────────────────────────────────────

const USER_ID = '00000000-0000-0000-0000-000000000001'

test('update_calorie_goal is offered to AI apps only, and rejects bad goals before touching the database', async () => {
  assert.ok(!offeredOn(TOOLS.find((t) => t.definition.name === 'update_calorie_goal')!, 'coach'))
  const { db, calls } = fakeDb()
  assert.equal((await runTool('update_calorie_goal', { daily_calorie_goal: 1800 }, ctx(db), 'coach')).ok, false)
  for (const daily_calorie_goal of [0, 799, 10_001, 1800.5, '1800']) {
    const run = await runTool('update_calorie_goal', { daily_calorie_goal }, ctx(db), 'mcp')
    assert.equal(run.ok, false, `accepted ${daily_calorie_goal}`)
  }
  assert.equal(calls.length, 0)
})

test('update_calorie_goal saves the goal and snapshots it for Undo', async () => {
  let goal = 2000
  const { db, calls } = fakeDb((sql, params) => {
    if (sql.includes('jsonb_build_object')) return [{ row: { id: USER_ID, daily_calorie_goal: goal } }]
    if (sql.includes('update public.users')) goal = params[1] as number
    return []
  })
  const run = await runTool('update_calorie_goal', { daily_calorie_goal: 1800 }, ctx(db), 'mcp')
  assert.ok(run.ok)
  assert.deepEqual(run.outcome.result, { daily_calorie_goal: 1800, previous_goal: 2000, changed: true })
  assert.equal(run.outcome.summary, 'Changed daily calorie goal from 2,000 kcal to 1,800 kcal')
  assert.equal(run.outcome.resource, 'user-profile')
  assert.deepEqual(run.outcome.changes, {
    before: [{ id: USER_ID, daily_calorie_goal: 2000 }],
    after: [{ id: USER_ID, daily_calorie_goal: 1800 }],
  })
  // The lock is taken before the update, so a concurrent edit can't slip between them.
  assert.match(calls[0]!, /for update/)
  assert.equal(calls.length, 3)
})

test('update_calorie_goal changes nothing when the goal is already set, and flags very low goals', async () => {
  const { db, calls } = fakeDb((sql) => (sql.includes('jsonb_build_object') ? [{ row: { id: USER_ID, daily_calorie_goal: 1100 } }] : []))
  const same = await runTool('update_calorie_goal', { daily_calorie_goal: 1100 }, ctx(db), 'mcp')
  assert.ok(same.ok)
  assert.deepEqual(same.outcome.changes, { before: [], after: [] })
  assert.equal((same.outcome.result as { changed: boolean }).changed, false)
  assert.ok(calls.every((sql) => !sql.includes('update public.users')))

  const low = await runTool('update_calorie_goal', { daily_calorie_goal: 1000 }, ctx(db), 'mcp')
  assert.ok(low.ok)
  assert.match(String((low.outcome.result as { note?: string }).note), /clinician/)
})

test('update_calorie_goal reports a missing profile as input the model can relay', async () => {
  const { db } = fakeDb()
  const run = await runTool('update_calorie_goal', { daily_calorie_goal: 1800 }, ctx(db), 'mcp')
  assert.equal(run.ok, false)
})
