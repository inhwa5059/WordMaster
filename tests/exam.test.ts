import assert from 'node:assert/strict'
import test from 'node:test'

const memory = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => { memory.set(key, value) },
  removeItem: (key: string) => { memory.delete(key) },
  clear: () => memory.clear(), key: () => null, length: 0,
} as Storage

const { EXAM_KEY, emptyExamStore, loadExamStore, saveExamStore, formatExamDate } = await import('../src/exam.ts')

test('loadExamStore returns an empty store when nothing is saved or data is broken', () => {
  memory.clear()
  assert.deepEqual(loadExamStore(), emptyExamStore())
  memory.set(EXAM_KEY, '{broken')
  assert.deepEqual(loadExamStore(), emptyExamStore())
})

test('saveExamStore round-trips and loadExamStore drops invalid records', () => {
  const store = emptyExamStore()
  store.attempts['2026-12-09'] = 2
  store.records.push({ id: 'a', at: '2026-12-09T01:00:00.000Z', day: '2026-12-09', score: 80, correct: 24, total: 30 })
  saveExamStore(store)
  assert.deepEqual(loadExamStore(), store)
  memory.set(EXAM_KEY, JSON.stringify({ attempts: { d: 'x', e: 1 }, records: [{ at: 1 }, store.records[0]], inProgress: { day: 1 } }))
  const loaded = loadExamStore()
  assert.deepEqual(loaded.attempts, { e: 1 })
  assert.equal(loaded.records.length, 1)
  assert.equal(loaded.inProgress, null)
})

test('formatExamDate falls back to the raw string for invalid dates', () => {
  assert.equal(formatExamDate('not a date'), 'not a date')
})
