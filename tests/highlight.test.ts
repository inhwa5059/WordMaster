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

test('숙어: 첫 단어 활용, [ ] 대체, ( ) 생략, … 사이 단어, one\'s', () => {
  assert.deepEqual(found('look for', 'I am looking for my keys.'), ['looking for'])
  assert.deepEqual(found('be good at', 'She is good at singing.'), ['is good at'])
  assert.deepEqual(found('come[be] from', 'Where do you come from? This wine is from France.'), ['come from', 'is from'])
  assert.deepEqual(found('turn on[off]', "Please turn on the TV. Don't forget to turn off the light."), ['turn on', 'turn off'])
  assert.deepEqual(found('all day (long)', 'It rained all day long. He worked all day.'), ['all day long', 'all day'])
  assert.deepEqual(found('have … in common', 'The twins have a lot in common.'), ['have a lot in common'])
  assert.deepEqual(found("on one's own", 'She likes living on her own.'), ['on her own'])
  assert.deepEqual(found('be going to-V', 'I am going to study.'), ['am going to'])
  assert.deepEqual(found('come true', 'My wish finally came true.'), ['came true'])
})

test('숙어는 다른 단어의 일부에 걸리지 않는다', () => {
  assert.deepEqual(found('look for', 'The lookfor sign.'), [])
  assert.deepEqual(found('on one\'s own', 'The moon owns it.'), [])
})

test('word_basic.json 의 거의 모든 단어가 예문 하나 이상에서 강조된다', () => {
  const { words } = JSON.parse(readFileSync(new URL('../public/word_basic.json', import.meta.url), 'utf8')) as { words: Array<{ word: string; examples?: string[] }> }
  const missing = words.filter((item) => !(item.examples ?? []).some((example) => found(item.word, example).length > 0))
  // A, ~, oneself 같은 자리표시자가 든 숙어(예: put A in danger)는 예문과 글자가 달라 강조하지 못한다
  assert.ok(missing.length <= 20, `강조되지 않는 단어: ${missing.map((item) => item.word).join(', ')}`)
})
