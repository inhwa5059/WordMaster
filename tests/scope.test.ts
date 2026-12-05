import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { DAY_GROUPS, POS_CATEGORIES, dayGroupKey, emptyExclusions, isInScope, normalizeExclusions, posKeys, posLabel, sourceLabel } from '../src/scope.ts'

const word = (extra: Record<string, unknown> = {}) => ({ pos: '명', book: 'A', category: '1', importance: 1, ...extra }) as { pos: string; book: string; category: string; importance: number }
const excluding = (patch: Partial<ReturnType<typeof emptyExclusions>>) => ({ ...emptyExclusions(), ...patch })

test('품사 8종이 명사/동사/형용사/부사/대명사/전치사/접속사/숙어 순서', () => {
  assert.deepEqual(POS_CATEGORIES.map((item) => item.label), ['명사', '동사', '형용사', '부사', '대명사', '전치사', '접속사', '숙어'])
})

test('Day 는 1~10, 11~20, 21~30, 31~40, 41~50 다섯 묶음', () => {
  assert.deepEqual(DAY_GROUPS.map((group) => group.label), ['1~10', '11~20', '21~30', '31~40', '41~50'])
  assert.equal(dayGroupKey(word({ category: '10' })), '1')
  assert.equal(dayGroupKey(word({ category: '11' })), '2')
  assert.equal(dayGroupKey(word({ category: '50' })), '5')
  assert.equal(dayGroupKey(word({ category: '51' })), null)
  assert.equal(dayGroupKey(word({ category: '' })), null)
})

test('여러 품사가 붙은 Class 는 품사를 모두 인식한다', () => {
  assert.deepEqual(posKeys(word({ pos: '명동형부' })), ['명', '동', '형', '부'])
  assert.deepEqual(posKeys(word({ pos: '숙' })), ['숙'])
  assert.equal(posLabel(word({ pos: '명동' })), '명사 · 동사')
})

test('기본값(제외 없음)이면 모든 단어가 포함된다', () => {
  assert.equal(isInScope(word(), emptyExclusions()), true)
})

test('네 기준은 서로 독립적이다', () => {
  assert.equal(isInScope(word(), excluding({ book: ['A'] })), false)
  assert.equal(isInScope(word(), excluding({ book: ['B'] })), true)
  assert.equal(isInScope(word(), excluding({ pos: ['명'] })), false)
  assert.equal(isInScope(word(), excluding({ day: ['1'] })), false)
  assert.equal(isInScope(word(), excluding({ day: ['2'] })), true)
  assert.equal(isInScope(word(), excluding({ importance: ['1'] })), false)
  assert.equal(isInScope(word(), excluding({ importance: ['2', '3'] })), true)
  // 한 기준을 제외해도 다른 기준의 단어는 영향 없음
  assert.equal(isInScope(word({ pos: '동' }), excluding({ pos: ['명'] })), true)
})

test('품사가 여러 개인 단어는 하나라도 선택돼 있으면 포함된다', () => {
  assert.equal(isInScope(word({ pos: '명동' }), excluding({ pos: ['명'] })), true)
  assert.equal(isInScope(word({ pos: '명동' }), excluding({ pos: ['명', '동'] })), false)
})

test('값이 비어 있는 단어는 그 기준에서 걸러내지 않는다', () => {
  assert.equal(isInScope({}, excluding({ book: ['A'], pos: ['명'], day: ['1'], importance: ['1'] })), true)
})

test('저장값 정규화', () => {
  assert.deepEqual(normalizeExclusions(null), emptyExclusions())
  assert.deepEqual(normalizeExclusions({ book: ['A', 'A', 3], pos: 'x', day: ['1'] }), { book: ['A'], pos: [], day: ['1'], importance: [] })
})

test('카드 출처 표기', () => {
  assert.equal(sourceLabel(word({ book: '능률 보카 - 기본', category: '03' })), '능률 보카 - 기본 · Day 3')
  assert.equal(sourceLabel(word({ book: '' })), 'Day 1')
})

test('word_basic.json: 모든 단어가 품사·Day 묶음을 가진다', () => {
  const { words } = JSON.parse(readFileSync(new URL('../public/word_basic.json', import.meta.url), 'utf8')) as { words: Array<{ pos: string; category: string; book: string; importance: number }> }
  const noPos = words.filter((item) => posKeys(item).length === 0)
  const noDay = words.filter((item) => dayGroupKey(item) === null)
  assert.equal(noPos.length, 0, `인식되지 않는 품사: ${[...new Set(noPos.map((item) => item.pos))].join(', ')}`)
  assert.equal(noDay.length, 0)
  // 기본 범위에서는 전부 포함되고, 품사 8종 중 하나씩만 골라도 단어가 나온다
  assert.ok(words.every((item) => isInScope(item, emptyExclusions())))
  for (const { key } of POS_CATEGORIES) {
    const others = POS_CATEGORIES.filter((item) => item.key !== key).map((item) => item.key)
    assert.ok(words.some((item) => isInScope(item, excluding({ pos: others }))), `${key} 단어가 없음`)
  }
})
