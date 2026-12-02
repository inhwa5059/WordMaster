import assert from 'node:assert/strict'
import test from 'node:test'
import { StoryGenerationService, buildStoryPrompt, validateGeneratedStory } from '../src/stories/story-generation-service.ts'
import { loadStories, persistStories, toStoredStory } from '../src/stories/story-storage.ts'

const request = {
  words: [
    { wordId: 11, word: 'forest', meaning: '숲' },
    { wordId: 12, word: 'lantern', meaning: '랜턴' },
    { wordId: 13, word: 'brave', meaning: '용감한' },
  ],
  language: 'en', genre: 'adventure', difficulty: 'easy', length: 'normal',
}

function response(ids = [11, 12, 13]) {
  const words = new Map(request.words.map((item) => [item.wordId, item.word]))
  return {
    title: 'The Forest Lantern',
    content: 'A brave child carried a lantern into the forest.',
    usedWords: ids.map((wordId) => ({ wordId, originalWord: words.get(wordId), usedForm: words.get(wordId), included: true })),
  }
}

test('builds a prompt with the selected words and story settings', () => {
  const prompt = buildStoryPrompt(request)
  assert.match(prompt, /forest/)
  assert.match(prompt, /lantern/)
  assert.match(prompt, /모험/)
  assert.match(prompt, /약 150~250단어/)
})

test('validates the story response and preserves selected word IDs', () => {
  const story = validateGeneratedStory(response(), request)
  assert.equal(story.title, 'The Forest Lantern')
  assert.deepEqual(story.usedWords.map((item) => item.wordId), [11, 12, 13])
})

test('reports selected words missing from the story body', () => {
  const invalid = response()
  invalid.content = 'A child walked into the forest.'
  assert.throws(() => validateGeneratedStory(invalid, request), /lantern, brave/)
})

test('retries once when the provider omits selected words', async () => {
  const prompts = []
  const provider = {
    async generate(_request, prompt) {
      prompts.push(prompt)
      return prompts.length === 1 ? response([11, 12]) : response()
    },
  }
  const story = await new StoryGenerationService(provider).generate(request)
  assert.equal(story.title, 'The Forest Lantern')
  assert.equal(prompts.length, 2)
  assert.match(prompts[1], /omitted these required word IDs: 13/)
})

test('rejects malformed AI response fields', () => {
  assert.throws(() => validateGeneratedStory({ title: '', content: '', usedWords: [] }, request), /형식이 올바르지 않아요/)
})

test('persists stories separately while retaining selected word IDs and metadata', () => {
  const data = new Map()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) },
  })
  const stored = toStoredStory(validateGeneratedStory(response(), request), {
    genre: 'adventure', difficulty: 'easy', length: 'normal', language: 'en', selectedWordIds: [11, 12, 13],
  }, '2026-12-02T00:00:00.000Z')
  persistStories([stored])
  const [loaded] = loadStories()
  assert.equal(loaded.title, 'The Forest Lantern')
  assert.deepEqual(loaded.selectedWordIds, [11, 12, 13])
  assert.equal(loaded.usedWords[0].wordId, 11)
  assert.equal(loaded.length, 'normal')
})
