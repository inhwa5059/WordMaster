import assert from 'node:assert/strict'
import test from 'node:test'
import { generateLocalStory } from '../src/stories/story-generation-service.ts'
import { loadStories, persistStories, toStoredStory } from '../src/stories/story-storage.ts'

const request = {
  words: [
    { wordId: 11, word: 'forest', meaning: '숲', examples: ['The forest was quiet after the rain.'] },
    { wordId: 12, word: 'lantern', meaning: '랜턴', examples: ['She carried a lantern through the dark.'] },
    { wordId: 13, word: 'brave', meaning: '용감한', examples: ['The brave child helped the lost dog.'] },
  ],
  language: 'en', genre: 'adventure', difficulty: 'easy', length: 'normal',
}

function seededRandom(seed) {
  let value = seed
  return () => { value = (value * 1664525 + 1013904223) % 4294967296; return value / 4294967296 }
}

test('builds an adventure with an opening, complication, and resolution', () => {
  const story = generateLocalStory(request, seededRandom(4))
  assert.match(story.content, /map|island|hills|harbor/i)
  assert.match(story.content, /storm|river|cave/i)
  assert.match(story.content, /home|shelter|treasure|map/i)
  assert.equal(story.usedWords.length, 3)
})

test('uses each selected word through its existing dictionary example', () => {
  const story = generateLocalStory(request, seededRandom(3))
  for (const word of request.words) {
    assert.ok(story.content.toLowerCase().includes(word.word))
    assert.ok(story.usedWords.some((used) => used.wordId === word.wordId && used.included))
  }
})

test('recognizes irregular forms already used in vocabulary examples', () => {
  const story = generateLocalStory({ ...request, words: [
    { wordId: 21, word: 'bury', meaning: '묻다', examples: ['They buried the old box in the garden.'] },
    { wordId: 22, word: 'hide', meaning: '숨기다', examples: ['The boy hid behind the door.'] },
    { wordId: 23, word: 'tooth', meaning: '이', examples: ['One of my teeth hurts.'] },
  ] }, seededRandom(5))
  assert.ok(story.usedWords.some((word) => word.wordId === 21 && word.usedForm === 'buried'))
  assert.ok(story.usedWords.some((word) => word.wordId === 22 && word.usedForm === 'hid'))
  assert.ok(story.usedWords.some((word) => word.wordId === 23 && word.usedForm === 'teeth'))
})

test('changes story framing with genre, difficulty, and length', () => {
  const fantasy = generateLocalStory({ ...request, genre: 'fantasy', difficulty: 'hard', length: 'long' }, seededRandom(9))
  assert.match(fantasy.title, /spell|wizard|library/i)
  assert.match(fantasy.content, /interpret|evidence|convincing/i)
  assert.match(fantasy.content, /ladder|moon|magic|wizard/i)
  const daily = generateLocalStory({ ...request, genre: 'daily', difficulty: 'easy', length: 'short' }, seededRandom(9))
  assert.match(daily.content, /family|kitchen|grandma|table/i)
  assert.notEqual(fantasy.content, daily.content)
  const countWords = (text) => text.match(/\b[\w'-]+\b/g)?.length ?? 0
  const short = generateLocalStory({ ...request, length: 'short' }, seededRandom(15))
  const normal = generateLocalStory({ ...request, length: 'normal' }, seededRandom(15))
  const long = generateLocalStory({ ...request, length: 'long' }, seededRandom(15))
  assert.ok(countWords(short.content) < countWords(normal.content))
  assert.ok(countWords(normal.content) < countWords(long.content))
})

test('varies the result for the same words and safely falls back when no example fits', () => {
  const words = [...request.words, { wordId: 14, word: 'curious', meaning: '호기심 많은', examples: ['The curious student asked a question.'] }]
  const first = generateLocalStory({ ...request, words }, seededRandom(1))
  const second = generateLocalStory({ ...request, words }, seededRandom(2))
  assert.notEqual(first.title + first.content, second.title + second.content)

  const fallback = generateLocalStory({ ...request, words: [
    request.words[0], request.words[1], { wordId: 15, word: 'mysterious', meaning: '신비한', examples: ['A mystery remained.'] },
  ] }, seededRandom(5))
  assert.match(fallback.content, /mysterious/)
  assert.ok(fallback.usedWords.some((word) => word.wordId === 15 && word.included))
})

test('requires at least three selected words', () => {
  assert.throws(() => generateLocalStory({ ...request, words: request.words.slice(0, 2) }), /최소 3개/)
})

test('persists generated stories separately while retaining word IDs and settings', () => {
  const data = new Map()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) },
  })
  const story = generateLocalStory(request, seededRandom(12))
  const stored = toStoredStory(story, {
    genre: 'adventure', difficulty: 'easy', length: 'normal', language: 'en', selectedWordIds: [11, 12, 13],
  }, '2026-12-02T00:00:00.000Z')
  persistStories([stored])
  const [loaded] = loadStories()
  assert.equal(loaded.title, story.title)
  assert.deepEqual(loaded.selectedWordIds, [11, 12, 13])
  assert.equal(loaded.usedWords[0].wordId, story.usedWords[0].wordId)
  assert.equal(loaded.length, 'normal')
})
