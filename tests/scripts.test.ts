import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBackup, parseBackup, sanitizeScript, splitIntoSentences } from '../src/scripts/script-store.ts'

test('영어 문장 나누기: . ! ? 와 줄바꿈', () => {
  assert.deepEqual(splitIntoSentences('Hello there. How are you? I am fine!\nSee you later.'), ['Hello there.', 'How are you?', 'I am fine!', 'See you later.'])
})

test('Mr. 같은 약어와 소수점에서는 나누지 않는다', () => {
  assert.deepEqual(splitIntoSentences('Mr. Kim paid 3.5 dollars. Dr. Lee agreed, e.g. in May.'), ['Mr. Kim paid 3.5 dollars.', 'Dr. Lee agreed, e.g. in May.'])
})

test('따옴표 안의 문장 끝도 인식한다', () => {
  assert.deepEqual(splitIntoSentences('He said, "I am done." Then he left.'), ['He said, "I am done."', 'Then he left.'])
})

test('저장값 검증: 난이도 기본값 중, 분류 기본값 청해·독해', () => {
  const script = sanitizeScript({ title: 'T', originalText: 'One. Two.' })
  assert.ok(script)
  assert.equal(script.level, '중')
  assert.deepEqual(script.sentences, ['One.', 'Two.'])
  assert.deepEqual(script.categories, ['listening', 'reading'])
  assert.equal(sanitizeScript({ title: 'x' }), null)
})

test('백업 내보내기와 가져오기', () => {
  const script = sanitizeScript({ id: 'a1', title: 'Talk', level: '상', originalText: 'Hi there.', sentences: ['Hi there.'], translations: ['안녕하세요.'] })!
  const restored = parseBackup(createBackup([script]))
  assert.equal(restored.scripts.length, 1)
  assert.equal(restored.scripts[0].level, '상')
  assert.equal(restored.scripts[0].translations[0], '안녕하세요.')
  assert.throws(() => parseBackup('{"type":"other","scripts":[]}'))
})
