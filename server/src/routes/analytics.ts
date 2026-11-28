import { Hono } from 'hono'
import type { AppEnv } from '../auth.js'
import { withUser } from '../db.js'
import { HttpError, optionalDate } from '../http.js'

export const analyticsRoutes = new Hono<AppEnv>()

/**
 * Everything the Analytics tab draws, in one round trip. The three SQL
 * functions are SECURITY INVOKER, so row level security scopes them to the
 * caller exactly as it did on Supabase.
 */
analyticsRoutes.get('/analytics', async (c) => {
  const userId = c.get('user').id
  const start = optionalDate(c.req.query('start'), 'start')
  const end = optionalDate(c.req.query('end'), 'end')
  const timezone = c.req.query('timezone') || 'UTC'
  if (!start || !end) throw new HttpError(400, 'start and end are required')
  if (timezone.length > 64) throw new HttpError(400, 'Invalid timezone')

  const args = [start, end, timezone]
  const data = await withUser(userId, async (db) => {
    const daily = await db.query(
      'select * from public.get_analytics_daily($1::date, $2::date, $3::text)',
      args,
    )
    const exercises = await db.query(
      'select * from public.get_analytics_exercise_progress($1::date, $2::date, $3::text)',
      args,
    )
    const meals = await db.query(
      'select * from public.get_analytics_meal_entries($1::date, $2::date, $3::text)',
      args,
    )
    // The functions above have already checked the dates and timezone.
    const fasts = await db.query(
      `select (ended_at at time zone $3)::date::text as day,
              round(extract(epoch from ended_at - started_at) / 60)::int as minutes,
              target_minutes
         from public.fasts
        where user_id = $4
          and ended_at >= $1::date::timestamp at time zone $3
          and ended_at < ($2::date + 1)::timestamp at time zone $3
        order by ended_at`,
      [...args, userId],
    )
    const measurements = await db.query(
      `select (logged_at at time zone $3)::date::text as day,
              waist_cm, hips_cm, body_fat_percent
         from public.body_measurements
        where user_id = $4
          and logged_at >= $1::date::timestamp at time zone $3
          and logged_at < ($2::date + 1)::timestamp at time zone $3
        order by logged_at`,
      [...args, userId],
    )
    // Doses from the two weeks before the range too, so its first days know
    // how long it has been since the last one.
    const doses = await db.query(
      `select (taken_at at time zone $3)::date::text as day, medication_name, dose_mg
         from public.medication_doses
        where user_id = $4
          and taken_at >= ($1::date - 14)::timestamp at time zone $3
          and taken_at < ($2::date + 1)::timestamp at time zone $3
        order by taken_at`,
      [...args, userId],
    )
    const checkins = await db.query(
      `select day::text as day, steps, sleep_hours, appetite, side_effects
         from public.daily_checkins
        where user_id = $3 and day >= $1::date and day <= $2::date
        order by day`,
      [start, end, userId],
    )
    return {
      daily: daily.rows,
      exercises: exercises.rows,
      meals: meals.rows,
      fasts: fasts.rows,
      measurements: measurements.rows,
      doses: doses.rows,
      checkins: checkins.rows,
    }
  })
  return c.json(data)
})
