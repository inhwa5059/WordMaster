import assert from 'node:assert/strict'
import test from 'node:test'
import { YACHT_CATEGORIES, isYachtFinished, newYachtState, normalizeYachtState, recordYacht, rollYacht, scoreYacht, toggleHold, totalScore, upperBonus } from '../src/yacht.ts'

test('scoreYacht scores every category', () => {
  assert.equal(scoreYacht('aces', [1, 1, 2, 3, 1]), 3)
  assert.equal(scoreYacht('sixes', [6, 6, 6, 6, 6]), 30)
  assert.equal(scoreYacht('choice', [1, 2, 3, 4, 6]), 16)
  assert.equal(scoreYacht('fourKind', [3, 3, 3, 3, 5]), 17)
  assert.equal(scoreYacht('fourKind', [3, 3, 3, 5, 5]), 0)
  assert.equal(scoreYacht('fullHouse', [2, 2, 3, 3, 3]), 13)
  assert.equal(scoreYacht('fullHouse', [4, 4, 4, 4, 4]), 0)
  assert.equal(scoreYacht('smallStraight', [2, 3, 4, 5, 5]), 15)
  assert.equal(scoreYacht('smallStraight', [1, 2, 3, 5, 6]), 0)
  assert.equal(scoreYacht('largeStraight', [2, 3, 4, 5, 6]), 30)
  assert.equal(scoreYacht('largeStraight', [1, 2, 3, 4, 6]), 0)
  assert.equal(scoreYacht('yacht', [5, 5, 5, 5, 5]), 50)
  assert.equal(scoreYacht('yacht', [5, 5, 5, 5, 4]), 0)
})

test('upper bonus is 35 at 63 or more', () => {
  assert.equal(upperBonus({ aces: 3, deuces: 6, threes: 9, fours: 12, fives: 15, sixes: 18 }), 35)
  assert.equal(upperBonus({ aces: 3, deuces: 6, threes: 9, fours: 12, fives: 15, sixes: 12 }), 0)
  assert.equal(totalScore({ aces: 3, deuces: 6, threes: 9, fours: 12, fives: 15, sixes: 18, yacht: 50 }), 63 + 35 + 50)
})

test('a turn: roll up to three times, hold dice, then record once per category', () => {
  let state = newYachtState()
  assert.equal(recordYacht(state, 'choice'), null)
  let step = 0
  const rng = () => ((step++ * 7) % 6 + 0.01) / 6
  state = rollYacht(state, rng)!
  assert.equal(state.rollsLeft, 2)
  state = toggleHold(toggleHold(state, 0), 1)
  const kept = [state.dice[0], state.dice[1]]
  state = rollYacht(state, rng)!
  assert.deepEqual([state.dice[0], state.dice[1]], kept)
  state = rollYacht(state, rng)!
  assert.equal(rollYacht(state, rng), null)
  assert.equal(toggleHold(state, 2), state)
  const next = recordYacht(state, 'choice')!
  assert.equal(next.round, 2)
  assert.equal(next.rolled, false)
  const again = rollYacht(next, rng)!
  assert.equal(recordYacht(again, 'choice'), null)
})

test('twelve records finish the game', () => {
  let state = newYachtState()
  for (const category of YACHT_CATEGORIES) state = recordYacht(rollYacht(state)!, category.id)!
  assert.ok(isYachtFinished(state))
  assert.equal(state.round, 13)
})

test('normalizeYachtState rejects broken or finished saves', () => {
  assert.equal(normalizeYachtState(null), null)
  assert.equal(normalizeYachtState({ dice: [7, 1, 1, 1, 1] }), null)
  const saved = recordYacht(rollYacht(newYachtState())!, 'choice')!
  assert.equal(normalizeYachtState(JSON.parse(JSON.stringify(saved)))?.round, 2)
})
