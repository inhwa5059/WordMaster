import assert from 'node:assert/strict'
import test from 'node:test'
import { OX_PENALTY_SECONDS, OX_RECORD_LIMIT, OX_SECONDS, addOxRecord, answerOx, isOxOver, isSafeWrongMeaning, makeOxQuestion, meaningTokens, newOxSession, normalizeOxRecords, oxAccuracy, pickWrongMeaning, remainingMs, shuffleWords } from '../src/ox-quiz.ts'
import type { OxWord } from '../src/ox-quiz.ts'

const WORDS: OxWord[] = [
  { id: 1, word: 'tall', pos: '형', meaning: '키가 큰, 높은' },
  { id: 2, word: 'cut', pos: '명동', meaning: '1. 자르다, 베다 2. 상처, 절단' },
  { id: 3, word: 'high', pos: '형', meaning: '높은, 높이' },
  { id: 4, word: 'cheap', pos: '형', meaning: '값싼, 저렴한' },
  { id: 5, word: 'wide', pos: '형', meaning: '넓은' },
  { id: 6, word: 'run', pos: '동', meaning: '달리다' },
]

test('meaning tokens split numbered, comma separated meanings', () => {
  assert.deepEqual([...meaningTokens('1. 자르다, 베다 2. 상처, 절단')].sort(), ['상처', '자르다', '절단', '베다'].sort())
})

test('wrong meanings never overlap with the real meaning', () => {
  const tall = WORDS[0]
  assert.equal(isSafeWrongMeaning(tall, WORDS[2]), false) // 둘 다 "높은"
  assert.equal(isSafeWrongMeaning(tall, tall), false)
  assert.equal(isSafeWrongMeaning(tall, WORDS[3]), true)
  for (let round = 0; round < 200; round += 1) {
    const wrong = pickWrongMeaning(tall, WORDS, Math.random)
    assert.ok(wrong !== null && wrong !== tall.meaning && !wrong.includes('높은'))
  }
})

test('wrong meanings prefer the same part of speech', () => {
  for (let round = 0; round < 100; round += 1) {
    const wrong = pickWrongMeaning(WORDS[0], WORDS, Math.random)
    assert.ok(['값싼, 저렴한', '넓은'].includes(wrong ?? ''))
  }
})

test('falls back to another part of speech when no same-POS meaning is left', () => {
  const pool: OxWord[] = [WORDS[0], WORDS[5]]
  assert.equal(pickWrongMeaning(pool[0], pool, () => 0), '달리다')
})

test('question is a match about half of the time and the shown meaning is consistent', () => {
  let matches = 0
  for (let round = 0; round < 2000; round += 1) {
    const question = makeOxQuestion(WORDS[0], WORDS)
    if (question.isMatch) { matches += 1; assert.equal(question.shown, WORDS[0].meaning) }
    else assert.notEqual(question.shown, WORDS[0].meaning)
  }
  assert.ok(matches > 850 && matches < 1150, `matches=${matches}`)
})

test('question becomes a match when no safe wrong meaning exists', () => {
  const lonely: OxWord[] = [WORDS[0], WORDS[2]]
  for (let round = 0; round < 50; round += 1) assert.equal(makeOxQuestion(lonely[0], lonely, () => 0.9).isMatch, true)
})

test('shuffleWords keeps every item exactly once', () => {
  const shuffled = shuffleWords(WORDS)
  assert.equal(shuffled.length, WORDS.length)
  assert.deepEqual([...shuffled].map((word) => word.id).sort(), WORDS.map((word) => word.id).sort())
})

test('a wrong answer costs 10 seconds and the session ends on time', () => {
  const start = 1_000_000
  const session = newOxSession(start)
  assert.equal(remainingMs(session, start), OX_SECONDS * 1000)
  const match = { word: WORDS[0], shown: WORDS[0].meaning, isMatch: true }
  assert.equal(answerOx(session, match, true, start + 1000), true)
  assert.equal(remainingMs(session, start + 1000), (OX_SECONDS - 1) * 1000)
  assert.equal(answerOx(session, match, false, start + 2000), false)
  assert.equal(session.endAt, start + (OX_SECONDS - OX_PENALTY_SECONDS) * 1000)
  assert.equal(remainingMs(session, start + 2000), (OX_SECONDS - OX_PENALTY_SECONDS - 2) * 1000)
  assert.deepEqual([session.answered, session.correct, session.wrong, oxAccuracy(session)], [2, 1, 1, 50])
  assert.equal(session.misses[0].word, 'tall')
})

test('penalties can end the session early and ignore later answers', () => {
  const start = 0
  const session = newOxSession(start)
  const match = { word: WORDS[0], shown: WORDS[0].meaning, isMatch: true }
  for (let index = 0; index < OX_SECONDS / OX_PENALTY_SECONDS + 5; index += 1) answerOx(session, match, false, start + 1000)
  assert.equal(session.wrong, OX_SECONDS / OX_PENALTY_SECONDS)
  assert.equal(isOxOver(session, start + 1000), true)
  assert.equal(answerOx(session, match, true, start + 1000), null)
  assert.equal(session.answered, OX_SECONDS / OX_PENALTY_SECONDS)
})

test('streak counts consecutive right answers', () => {
  const session = newOxSession(0)
  const q = { word: WORDS[0], shown: '값싼, 저렴한', isMatch: false }
  answerOx(session, q, false, 0); answerOx(session, q, false, 0); answerOx(session, q, true, 0); answerOx(session, q, false, 0)
  assert.deepEqual([session.streak, session.bestStreak], [1, 2])
})

test('records sort by score then fewer misses and keep the top ten', () => {
  let list = [] as ReturnType<typeof normalizeOxRecords>
  for (let score = 1; score <= 12; score += 1) list = addOxRecord(list, { score, answered: score, at: 'a' }).list
  assert.equal(list.length, OX_RECORD_LIMIT)
  assert.equal(list[0].score, 12)
  const tie = { score: 12, answered: 20, at: 'b' }
  const added = addOxRecord(list, tie)
  assert.equal(added.rank, 2) // 같은 12점이어도 오답이 더 많아 아래
  assert.equal(addOxRecord(list, { score: 1, answered: 1, at: 'c' }).rank, null)
})

test('normalizeOxRecords drops malformed saved data', () => {
  assert.deepEqual(normalizeOxRecords('x'), [])
  assert.deepEqual(normalizeOxRecords([{ score: 'a' }, null, { score: 5, answered: 6, at: 'z' }]), [{ score: 5, answered: 6, at: 'z' }])
})
