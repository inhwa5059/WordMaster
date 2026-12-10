import assert from 'node:assert/strict'
import test from 'node:test'
import { cleanSentence, makeOrderPuzzle, orderPrompt, splitWords } from '../src/quiz-order.ts'

test('문장을 정리하고 단어로 나눈다', () => {
  assert.deepEqual(splitWords(cleanSentence('  I  put   it off.  ')), ['I', 'put', 'it', 'off'])
})

test('연속 4단어 퍼즐과 문제 문장을 만든다', () => {
  const words = splitWords('She decided to put off the meeting until next week')
  const puzzle = makeOrderPuzzle(words, () => 0.3)!
  assert.equal(puzzle.chunks.length, 4)
  assert.equal([puzzle.prefix, ...puzzle.chunks, puzzle.suffix].filter(Boolean).join(' '), words.join(' '))
  assert.equal(orderPrompt(puzzle).split('★').length, 2)
  assert.equal((orderPrompt(puzzle).match(/＿＿/g) ?? []).length, 3)
})

test('중복 단어가 있거나 너무 짧으면 만들지 않는다', () => {
  assert.equal(makeOrderPuzzle(['a', 'b', 'c']), null)
  assert.equal(makeOrderPuzzle(['go', 'go', 'now', 'please'], () => 0), null)
})
