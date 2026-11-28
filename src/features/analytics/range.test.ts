import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  getAnalyticsDateRange,
  getWeekDateRange,
  previousDateRange,
  resolveWeekStart,
  weekLabel,
  weekStartKey,
} from './range'

describe('getAnalyticsDateRange', () => {
  it('includes today in a 30-day local range', () => {
    const result = getAnalyticsDateRange('30d', new Date(2026, 8, 20, 2, 30))

    assert.deepEqual(result, {
      start: '2026-08-22',
      end: '2026-09-20',
      days: 30,
    })
  })

  it('keeps the one-year request within the database 366-day limit', () => {
    const result = getAnalyticsDateRange('1y', new Date(2026, 8, 20, 12))
    const difference =
      (Date.parse(`${result.end}T00:00:00Z`) -
        Date.parse(`${result.start}T00:00:00Z`)) /
      86_400_000

    assert.equal(result.days, 366)
    assert.equal(difference, 365)
  })
})


describe('week ranges', () => {
  it('starts every week on its Monday', () => {
    assert.equal(weekStartKey('2026-11-28'), '2026-11-23') // Saturday
    assert.equal(weekStartKey('2026-11-29'), '2026-11-23') // Sunday
    assert.equal(weekStartKey('2026-11-30'), '2026-11-30') // Monday
    assert.equal(weekStartKey('2027-01-01'), '2026-12-28') // across a year
  })

  it('covers Monday to Sunday for a past week', () => {
    assert.deepEqual(getWeekDateRange('2026-11-09', '2026-11-28'), {
      start: '2026-11-09',
      end: '2026-11-15',
      days: 7,
    })
  })

  it('stops the current week at today', () => {
    assert.deepEqual(getWeekDateRange('2026-11-23', '2026-11-25'), {
      start: '2026-11-23',
      end: '2026-11-25',
      days: 3,
    })
  })

  it('snaps a picked day to its week and rejects bad or future days', () => {
    assert.equal(resolveWeekStart('2026-11-12', '2026-11-28'), '2026-11-09')
    assert.equal(resolveWeekStart('2026-12-25', '2026-11-28'), '2026-11-23')
    assert.equal(resolveWeekStart('nonsense', '2026-11-28'), '2026-11-23')
    assert.equal(resolveWeekStart(null, '2026-11-28'), '2026-11-23')
  })

  it('names this week and last week', () => {
    assert.equal(weekLabel('2026-11-23', '2026-11-28'), 'This week')
    assert.equal(weekLabel('2026-11-16', '2026-11-28'), 'Last week')
    assert.match(weekLabel('2026-11-02', '2026-11-28'), /2.*8/)
  })
})

describe('previousDateRange', () => {
  it('compares a part-way week with the full week before', () => {
    const week = getWeekDateRange('2026-11-23', '2026-11-25')
    assert.deepEqual(previousDateRange(week, true), {
      start: '2026-11-16',
      end: '2026-11-22',
      days: 7,
    })
  })

  it('steps a rolling range back by its own length', () => {
    const range = getAnalyticsDateRange('30d', new Date(2026, 8, 20, 12))
    assert.deepEqual(previousDateRange(range, false), {
      start: '2026-07-23',
      end: '2026-08-21',
      days: 30,
    })
  })
})
