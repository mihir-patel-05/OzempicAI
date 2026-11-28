import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { fitWithin } from './resize'

describe('fitWithin', () => {
  it('scales the long side down and keeps the shape', () => {
    assert.deepEqual(fitWithin(4000, 3000, 1080), { width: 1080, height: 810 })
    assert.deepEqual(fitWithin(3000, 4000, 1080), { width: 810, height: 1080 })
  })

  it('never enlarges a small photo', () => {
    assert.deepEqual(fitWithin(640, 480, 1080), { width: 640, height: 480 })
  })
})
