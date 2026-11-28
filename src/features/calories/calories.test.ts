import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { MAX_CALORIES, parseCalories, parseProtein } from './calories'

describe('parseCalories', () => {
  it('reads whole and fractional amounts', () => {
    assert.equal(parseCalories('250'), 250)
    assert.equal(parseCalories(' 250 '), 250)
    assert.equal(parseCalories('99.6'), 100)
    assert.equal(parseCalories('0.2'), 1)
  })

  it('refuses empty, zero, negative and non-numbers', () => {
    for (const value of ['', '  ', '0', '-5', 'abc', 'Infinity']) {
      assert.equal(parseCalories(value), null, value)
    }
  })

  it('refuses more than the API allows', () => {
    assert.equal(parseCalories(String(MAX_CALORIES)), MAX_CALORIES)
    assert.equal(parseCalories(String(MAX_CALORIES + 1)), null)
  })
})

describe('parseProtein', () => {
  it('treats blank as not entered', () => {
    assert.equal(parseProtein(''), null)
    assert.equal(parseProtein('  '), null)
  })

  it('reads grams to one decimal, including zero', () => {
    assert.equal(parseProtein('32'), 32)
    assert.equal(parseProtein('12.34'), 12.3)
    assert.equal(parseProtein('0'), 0)
  })

  it('refuses amounts the API would reject', () => {
    assert.equal(parseProtein('-1'), undefined)
    assert.equal(parseProtein('1001'), undefined)
    assert.equal(parseProtein('abc'), undefined)
  })
})
