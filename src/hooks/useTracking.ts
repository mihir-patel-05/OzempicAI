import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, apiBlob } from '../lib/api'
import { useAuth } from '../auth/AuthProvider'
import type {
  BodyMeasurement,
  DailyCheckin,
  MedicationDose,
  ProgressPhoto,
} from '../types/db'

/**
 * Body measurements, medication doses, daily check-ins and progress photos:
 * the logs that exist mainly to feed Analytics.
 */

function useUserId(): string | null {
  return useAuth().session?.user.id ?? null
}

/** List, add and delete for one of the simple per-user log tables. */
function logHooks<Row, Input>(path: string, key: string) {
  function useList() {
    const userId = useUserId()
    return useQuery({
      enabled: !!userId,
      queryKey: [key, userId],
      queryFn: () => api<Row[]>(path),
    })
  }

  function useInvalidate() {
    const queryClient = useQueryClient()
    return () => {
      queryClient.invalidateQueries({ queryKey: [key] })
      queryClient.invalidateQueries({ queryKey: ['analytics'] })
    }
  }

  function useAdd() {
    const invalidate = useInvalidate()
    return useMutation({
      mutationFn: (input: Input) => api<Row>(path, { method: 'POST', body: input }),
      onSuccess: invalidate,
    })
  }

  function useDelete() {
    const invalidate = useInvalidate()
    return useMutation({
      mutationFn: (id: string) => api(`${path}/${id}`, { method: 'DELETE' }),
      onSuccess: invalidate,
    })
  }

  return { useList, useAdd, useDelete, useInvalidate }
}

export type MeasurementInput = Pick<
  BodyMeasurement,
  'waist_cm' | 'hips_cm' | 'body_fat_percent'
>
const measurements = logHooks<BodyMeasurement, MeasurementInput>(
  '/body-measurements',
  'body-measurements',
)
export const useMeasurements = measurements.useList
export const useAddMeasurement = measurements.useAdd
export const useDeleteMeasurement = measurements.useDelete

export type DoseInput = Pick<MedicationDose, 'medication_name' | 'dose_mg' | 'taken_at'>
const doses = logHooks<MedicationDose, DoseInput>('/medication-doses', 'medication-doses')
export const useDoses = doses.useList
export const useAddDose = doses.useAdd
export const useDeleteDose = doses.useDelete

export type CheckinInput = Pick<
  DailyCheckin,
  'steps' | 'sleep_hours' | 'appetite' | 'side_effects'
>
const checkins = logHooks<DailyCheckin, CheckinInput & { day: string }>(
  '/daily-checkins',
  'daily-checkins',
)
export const useCheckins = checkins.useList
export const useDeleteCheckin = checkins.useDelete

/** Save a day's check-in: a new row, or a change to the one already there. */
export function useSaveCheckin() {
  const invalidate = checkins.useInvalidate()
  return useMutation({
    mutationFn: ({
      day,
      existingId,
      values,
    }: {
      day: string
      existingId: string | null
      values: CheckinInput
    }) =>
      existingId
        ? api<DailyCheckin>(`/daily-checkins/${existingId}`, { method: 'PATCH', body: values })
        : api<DailyCheckin>('/daily-checkins', { method: 'POST', body: { day, ...values } }),
    onSuccess: invalidate,
  })
}

const photos = logHooks<ProgressPhoto, { taken_on: string; image_base64: string }>(
  '/progress-photos',
  'progress-photos',
)
export const usePhotos = photos.useList
export const useAddPhoto = photos.useAdd
export const useDeletePhoto = photos.useDelete

/** A photo's image. It never changes once saved, so it is kept for the session. */
export function usePhotoImage(id: string | null) {
  const userId = useUserId()
  return useQuery({
    enabled: !!userId && !!id,
    queryKey: ['progress-photo-image', userId, id],
    queryFn: () => apiBlob(`/progress-photos/${id}/image`),
    staleTime: Infinity,
  })
}
