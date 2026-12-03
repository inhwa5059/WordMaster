import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { buildHighlightPattern } from '../src/highlight.ts'

const found = (word: string, sentence: string) => [...sentence.matchAll(buildHighlightPattern(word))].map((match) => match[0])

test('원형과 대소문자 무시', () => {
  assert.deepEqual(found('count', 'Can you count? Count again.'), ['count', 'Count'])
})

test('-s, -es, -ed, -d, -ing 변화형', () => {
  assert.deepEqual(found('sniff', 'The dog sniffed it and sniffs and keeps sniffing.'), ['sniffed', 'sniffs', 'sniffing'])
  assert.deepEqual(found('watch', 'She watches him.'), ['watches'])
  assert.deepEqual(found('like', 'He liked it.'), ['liked'])
})

test('e 탈락, y→ied, 자음 반복', () => {
  assert.deepEqual(found('make', 'He is making tea.'), ['making'])
  assert.deepEqual(found('bury', 'They buried it and bury more.'), ['buried', 'bury'])
  assert.deepEqual(found('stop', 'It stopped, stopping now.'), ['stopped', 'stopping'])
  assert.deepEqual(found('die', 'The plant is dying.'), ['dying'])
})

test('불규칙 변화와 하이픈 단어', () => {
  assert.deepEqual(found('hide', 'He hid it; it was hidden.'), ['hid', 'hidden'])
  assert.deepEqual(found('tooth', 'Brush your teeth.'), ['teeth'])
  assert.deepEqual(found('fountain-pen', 'My fountain pen is old.'), ['fountain pen'])
})

test('다른 단어의 일부는 강조하지 않는다', () => {
  assert.deepEqual(found('art', 'The party starts at noon.'), [])
  assert.deepEqual(found('rid', 'It was a bridge.'), [])
  assert.deepEqual(found('count', 'The country has a counter.'), [])
})

test('words.json 의 거의 모든 단어가 예문 하나 이상에서 강조된다', () => {
  const { words } = JSON.parse(readFileSync(new URL('../public/words.json', import.meta.url), 'utf8')) as { words: Array<{ word: string; examples?: string[] }> }
  const missing = words.filter((item) => !(item.examples ?? []).some((example) => found(item.word, example).length > 0))
  assert.ok(missing.length <= 3, `강조되지 않는 단어: ${missing.map((item) => item.word).join(', ')}`)
})
