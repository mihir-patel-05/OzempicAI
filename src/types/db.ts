// Mirrors server/migrations/00001_init_schema.sql (+ 00002_weight_logs and
// 00004_day_labels). Keep field names matching the Postgres columns
// (snake_case): the API returns rows exactly as stored.

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack'

export type ExerciseCategory =
  | 'cardio'
  | 'strength'
  | 'flexibility'
  | 'sports'
  | 'other'

export type BodyPart =
  | 'chest'
  | 'back'
  | 'shoulders'
  | 'arms'
  | 'legs'
  | 'core'
  | 'full_body'

export type HeartRateSource = 'healthkit' | 'manual'

/** Display preference only — the database always stores metric values. */
export type UnitSystem = 'metric' | 'imperial'

export type GroceryCategory =
  | 'produce'
  | 'dairy'
  | 'protein'
  | 'grains'
  | 'beverages'
  | 'snacks'
  | 'other'

export interface UserProfile {
  id: string
  email: string
  name: string
  height_cm: number | null
  weight_kg: number | null
  /** The weight the user is working towards; drives the Analytics projection. */
  goal_weight_kg: number | null
  age: number | null
  daily_calorie_goal: number
  daily_water_goal_ml: number
  daily_protein_goal_g: number | null
  unit_system: UnitSystem
  /** Only used to estimate energy needs in Analytics. */
  sex: 'female' | 'male' | null
  /** IANA timezone, kept in sync by the app; read by MCP tools. */
  timezone: string | null
  created_at: string
}

export interface CalorieLog {
  id: string
  user_id: string
  food_name: string
  calories: number
  /** Grams of protein, when the user entered it. */
  protein_g: number | null
  meal_type: MealType
  logged_at: string
}

export interface WaterLog {
  id: string
  user_id: string
  amount_ml: number
  logged_at: string
}

export interface ExerciseLog {
  id: string
  user_id: string
  exercise_name: string
  category: ExerciseCategory
  duration_minutes: number
  calories_burned: number
  sets: number | null
  reps_per_set: number | null
  weight_kg: number | null
  body_part: BodyPart | null
  logged_at: string
}

export interface HeartRateLog {
  id: string
  user_id: string
  bpm: number
  source: HeartRateSource
  recorded_at: string
}

export interface MealPlan {
  id: string
  user_id: string
  name: string
  planned_date: string
  meal_type: MealType
  calories: number
  created_at: string
}

export interface GroceryItem {
  id: string
  user_id: string
  name: string
  category: GroceryCategory
  is_purchased: boolean
  meal_plan_id: string | null
  created_at: string
}

export interface WeightLog {
  id: string
  user_id: string
  weight_kg: number
  logged_at: string
}

/** Tape-measure and body-fat readings; at least one is set. Lengths are centimetres. */
export interface BodyMeasurement {
  id: string
  user_id: string
  waist_cm: number | null
  hips_cm: number | null
  body_fat_percent: number | null
  logged_at: string
}

export interface MedicationDose {
  id: string
  user_id: string
  medication_name: string
  dose_mg: number
  taken_at: string
}

/** One per calendar day. Ratings run 1 to 5; anything not entered is null. */
export interface DailyCheckin {
  id: string
  user_id: string
  /** YYYY-MM-DD */
  day: string
  steps: number | null
  sleep_hours: number | null
  /** 1 very low … 5 very high. */
  appetite: number | null
  /** 1 none … 5 severe. */
  side_effects: number | null
}

/** A progress photo's dates; the image itself is fetched separately. */
export interface ProgressPhoto {
  id: string
  /** YYYY-MM-DD */
  taken_on: string
  created_at: string
}

/** An intermittent fast (server/migrations/00021_fasts.sql). Running while ended_at is null. */
export interface Fast {
  id: string
  started_at: string
  /** The goal: 60 to 4,320 minutes (72 h). */
  target_minutes: number
  ended_at: string | null
  notes: string | null
  created_at: string
}

export interface DayLabel {
  id: string
  user_id: string
  label_date: string
  label: string
  created_at: string
}

// ─── Workouts ────────────────────────────────────────────────────────────────
// Mirrors server/migrations/00007_workouts.sql. Loads are always kilograms
// and distances always kilometres here; convert at the edge with lib/units.

export type WorkoutType =
  | 'push'
  | 'pull'
  | 'legs'
  | 'full_body'
  | 'cardio'
  | 'other'

export interface WorkoutPlan {
  id: string
  user_id: string
  name: string
  workout_type: WorkoutType
  planned_date: string
  notes: string | null
  completed_at: string | null
  created_at: string
}

export interface WorkoutPlanExercise {
  id: string
  plan_id: string
  user_id: string
  position: number
  exercise_name: string
  machine: string | null
  target_sets: number | null
  target_reps: number | null
  target_weight_kg: number | null
  target_duration_minutes: number | null
  target_distance_km: number | null
  created_at: string
}

export interface WorkoutSession {
  id: string
  user_id: string
  plan_id: string | null
  name: string
  workout_type: WorkoutType
  performed_at: string
  duration_minutes: number | null
  notes: string | null
  created_at: string
}

export interface WorkoutSessionExercise {
  id: string
  session_id: string
  user_id: string
  position: number
  exercise_name: string
  machine: string | null
  sets: number | null
  reps_per_set: number | null
  weight_kg: number | null
  duration_minutes: number | null
  distance_km: number | null
  created_at: string
}

/**
 * One exercise as the forms collect it, before it is split into the planned
 * (target_*) or performed column names. Metric values, same as the tables.
 */
export interface WorkoutExerciseDraft {
  exercise_name: string
  machine: string | null
  sets: number | null
  reps: number | null
  weight_kg: number | null
  duration_minutes: number | null
  distance_km: number | null
}

/** A plan with its exercises, as the planner screen renders it. */
export interface WorkoutPlanWithExercises extends WorkoutPlan {
  exercises: WorkoutPlanExercise[]
}

/** A logged session with its exercises, as the tracker screen renders it. */
export interface WorkoutSessionWithExercises extends WorkoutSession {
  exercises: WorkoutSessionExercise[]
}
