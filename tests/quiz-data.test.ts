import test from 'node:test'
import assert from 'node:assert/strict'
import { HANJA_ITEMS, IDIOM_ITEMS } from '../src/quiz-data.ts'

test('한자 100자, 사자성어 100개', () => {
  assert.equal(HANJA_ITEMS.length, 100)
  assert.equal(IDIOM_ITEMS.length, 100)
})

test('중복 없음', () => {
  for (const items of [HANJA_ITEMS, IDIOM_ITEMS]) {
    assert.equal(new Set(items.map((item) => item.word)).size, items.length)
    assert.equal(new Set(items.map((item) => item.meaning)).size, items.length)
    assert.equal(new Set(items.map((item) => item.id)).size, items.length)
  }
})

test('형식 확인', () => {
  for (const item of HANJA_ITEMS) assert.match(item.word, /^\p{Script=Han}$/u)
  for (const item of IDIOM_ITEMS) {
    assert.match(item.word, /^\p{Script=Han}{4,6}$/u)
    assert.match(item.note ?? '', /^[가-힣]{4,6}$/)
  }
})
