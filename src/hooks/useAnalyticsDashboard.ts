import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useAuth } from '../auth/AuthProvider'
import type {
  AnalyticsDashboardData,
  AnalyticsDateRange,
} from '../features/analytics/types'
import { api } from '../lib/api'

export function useAnalyticsDashboard(dates: AnalyticsDateRange) {
  const { session } = useAuth()
  const userId = session?.user.id ?? null
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

  return useQuery({
    enabled: !!userId,
    queryKey: ['analytics', userId, dates.start, dates.end, timezone],
    // Stepping between weeks keeps the last charts up until the next ones land.
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<AnalyticsDashboardData> => {
      const data = await api<Partial<AnalyticsDashboardData>>('/analytics', {
        query: { start: dates.start, end: dates.end, timezone },
      })
      return {
        daily: data.daily ?? [],
        exercises: data.exercises ?? [],
        meals: data.meals ?? [],
        fasts: data.fasts ?? [],
        measurements: data.measurements ?? [],
        doses: data.doses ?? [],
        checkins: data.checkins ?? [],
      }
    },
  })
}
