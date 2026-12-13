import { z } from 'zod'
import { lockProfile } from './snapshots.js'
import { ToolInputError, defineTool } from './types.js'

const KG_PER_LB = 0.45359237
const CM_PER_IN = 2.54

export const getProfile = defineTool({
  title: 'Get profile and goals',
  scope: 'read',
  definition: {
    name: 'get_profile',
    description:
      "Get the user's goals and settings: daily calorie goal, daily water goal, weight, height, age and unit system, plus today's date and the user's timezone. Weight and height are also given in the user's units when they use imperial.",
    strict: true,
    input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  },
  schema: z.object({}),
  async run(_input, { db, userId, tz, today }) {
    const { rows } = await db.query<{
      daily_calorie_goal: number
      daily_water_goal_ml: number
      weight_kg: number | null
      height_cm: number | null
      age: number | null
      unit_system: 'metric' | 'imperial'
    }>(
      `select daily_calorie_goal, daily_water_goal_ml, weight_kg, height_cm, age, unit_system
         from public.users where id = $1`,
      [userId],
    )
    const p = rows[0]
    if (!p) return { result: { profile: null, note: 'No profile found', today, timezone: tz } }

    const imperial = p.unit_system === 'imperial'
    return {
      result: {
        daily_calorie_goal: p.daily_calorie_goal,
        daily_water_goal_ml: p.daily_water_goal_ml,
        unit_system: p.unit_system,
        weight_kg: round(p.weight_kg, 1),
        ...(imperial && p.weight_kg != null ? { weight_lb: round(p.weight_kg / KG_PER_LB, 1) } : {}),
        height_cm: round(p.height_cm, 0),
        ...(imperial && p.height_cm != null ? { height_in: round(p.height_cm / CM_PER_IN, 0) } : {}),
        age: p.age,
        today,
        timezone: tz,
      },
    }
  },
})

/** Bounds for a calorie goal set by an AI app; the app's own Profile screen allows any positive value. */
export const MIN_CALORIE_GOAL = 800
export const MAX_CALORIE_GOAL = 10_000
/** Below this, suggest the user check the target with their clinician. */
const LOW_CALORIE_GOAL = 1200

export const updateCalorieGoal = defineTool({
  title: 'Update daily calorie goal',
  scope: 'write',
  destructive: true,
  idempotent: true,
  // AI apps only: the coach re-sends every tool on each request.
  surfaces: { coach: false },
  definition: {
    name: 'update_calorie_goal',
    description: `Set the user's daily calorie goal in kcal: a whole number from ${MIN_CALORIE_GOAL} to ${MAX_CALORIE_GOAL.toLocaleString('en-US')}. Call get_profile first to see the current goal, and only change it when the user asks for a specific new goal or agrees to one you proposed. Returns the previous and the new goal. If the goal is below ${LOW_CALORIE_GOAL}, suggest the user confirm it with their clinician.`,
    strict: true,
    input_schema: {
      type: 'object',
      properties: { daily_calorie_goal: { type: 'integer', description: 'The new daily calorie goal, in kcal.' } },
      required: ['daily_calorie_goal'],
      additionalProperties: false,
    },
  },
  schema: z.object({
    daily_calorie_goal: z
      .number()
      .int('must be a whole number of kcal')
      .min(MIN_CALORIE_GOAL)
      .max(MAX_CALORIE_GOAL),
  }),
  async run({ daily_calorie_goal: goal }, { db, userId }) {
    const before = await lockProfile(db, userId)
    if (!before) throw new ToolInputError('No profile found. Ask the user to open OzempicAI once to set it up.')
    const previous = Number(before.daily_calorie_goal)

    if (previous === goal) {
      return {
        result: { daily_calorie_goal: goal, previous_goal: previous, changed: false },
        summary: `Daily calorie goal is already ${kcal(goal)}`,
        resource: 'user-profile',
        changes: { before: [], after: [] },
      }
    }

    await db.query('update public.users set daily_calorie_goal = $2 where id = $1', [userId, goal])
    const after = await lockProfile(db, userId)
    return {
      result: {
        daily_calorie_goal: goal,
        previous_goal: previous,
        changed: true,
        ...(goal < LOW_CALORIE_GOAL ? { note: `Below ${LOW_CALORIE_GOAL} kcal: suggest confirming this target with their clinician.` } : {}),
      },
      summary: `Changed daily calorie goal from ${kcal(previous)} to ${kcal(goal)}`,
      resource: 'user-profile',
      changes: { before: [before], after: after ? [after] : [] },
    }
  },
})

function kcal(n: number): string {
  return `${n.toLocaleString('en-US')} kcal`
}

export function round(value: number | null | undefined, digits: number): number | null {
  if (value == null || !Number.isFinite(value)) return null
  const f = 10 ** digits
  return Math.round(value * f) / f
}

export { KG_PER_LB }
