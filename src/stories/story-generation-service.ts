export type StoryGenre = 'fantasy' | 'adventure' | 'mystery' | 'daily' | 'scifi'
export type StoryDifficulty = 'easy' | 'normal' | 'hard'
export type StoryLength = 'short' | 'normal' | 'long'

export type StoryWordInput = { wordId: number; word: string; meaning?: string; partOfSpeech?: string }
export type StoryGenerationRequest = {
  words: StoryWordInput[]
  language: string
  genre: StoryGenre
  difficulty: StoryDifficulty
  length: StoryLength
  missingWordIds?: number[]
}
export type StoryUsedWord = { wordId: number; originalWord: string; usedForm: string; included: boolean }
export type GeneratedStory = { title: string; content: string; usedWords: StoryUsedWord[] }

export interface StoryProvider {
  generate(request: StoryGenerationRequest, prompt: string, signal?: AbortSignal): Promise<unknown>
}

export const storyApiConfigured = Boolean(import.meta.env?.VITE_STORY_API_URL?.trim())

export class FetchStoryProvider implements StoryProvider {
  private readonly endpoint: string

  constructor(endpoint = import.meta.env?.VITE_STORY_API_URL?.trim() ?? '') {
    this.endpoint = endpoint
  }

  async generate(request: StoryGenerationRequest, prompt: string, signal?: AbortSignal): Promise<unknown> {
    if (!this.endpoint) {
      throw new Error('실제 AI 생성 서버가 아직 연결되지 않았습니다. 안전한 서버 API 주소가 설정되면 사용할 수 있어요.')
    }
    const response = await fetch(this.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ request, prompt }),
      signal,
    })
    if (!response.ok) throw new Error(`이야기 생성 서버 오류 (${response.status}). 잠시 후 다시 시도해 주세요.`)
    try { return await response.json() as unknown } catch { throw new Error('이야기 생성 서버가 JSON 응답을 보내지 않았어요.') }
  }
}

const genreLabels: Record<StoryGenre, string> = { fantasy: '판타지', adventure: '모험', mystery: '미스터리', daily: '일상', scifi: 'SF' }
const difficultyLabels: Record<StoryDifficulty, string> = { easy: '쉬움', normal: '보통', hard: '어려움' }
const lengthLabels: Record<StoryLength, string> = { short: '약 80~120단어', normal: '약 150~250단어', long: '약 300~450단어' }

export function buildStoryPrompt(request: StoryGenerationRequest): string {
  const words = request.words.map((item) => `- id=${item.wordId}; word=${item.word}${item.meaning ? `; meaning=${item.meaning}` : ''}${item.partOfSpeech ? `; part of speech=${item.partOfSpeech}` : ''}`).join('\n')
  const missing = request.missingWordIds?.length
    ? `\nThe previous draft omitted these required word IDs: ${request.missingWordIds.join(', ')}. Ensure every one is included naturally this time.`
    : ''
  return [
    'Write one original vocabulary-learning story. Use every selected word naturally in context; do not omit selected words or list them in place of a story.',
    `Story language: ${request.language === 'en' ? 'English' : request.language}. Genre: ${genreLabels[request.genre]}. Difficulty: ${difficultyLabels[request.difficulty]}. Length: ${lengthLabels[request.length]}.`,
    'Match sentence length and grammar complexity to the requested difficulty. Give the story a title and preserve the intended meaning of every selected word.',
    'Return JSON only with this shape: {"title":"...","content":"...","usedWords":[{"wordId":123,"originalWord":"...","usedForm":"...","included":true}]}. Include exactly one usedWords entry per selected word ID. usedForm must be the spelling that appears in content.',
    `Selected words:\n${words}${missing}`,
  ].join('\n\n')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function escapedRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function containsWordForm(content: string, form: string): boolean {
  const trimmed = form.trim()
  if (!trimmed) return false
  const matcher = new RegExp(`(^|[^A-Za-z0-9])${escapedRegex(trimmed)}(?=$|[^A-Za-z0-9])`, 'i')
  return matcher.test(content)
}

export function validateGeneratedStory(value: unknown, request: StoryGenerationRequest): GeneratedStory {
  const candidate = isRecord(value) && isRecord(value.story) ? value.story : value
  if (!isRecord(candidate) || typeof candidate.title !== 'string' || !candidate.title.trim() || typeof candidate.content !== 'string' || !candidate.content.trim() || !Array.isArray(candidate.usedWords)) {
    throw new Error('AI 응답 형식이 올바르지 않아요. 제목, 본문, 사용 단어 목록이 필요합니다.')
  }
  const chosen = new Map(request.words.map((item) => [item.wordId, item]))
  const usedWords: StoryUsedWord[] = []
  for (const item of candidate.usedWords) {
    if (!isRecord(item) || !Number.isInteger(item.wordId) || typeof item.originalWord !== 'string' || typeof item.usedForm !== 'string' || typeof item.included !== 'boolean') {
      throw new Error('AI 응답의 사용 단어 목록 형식이 올바르지 않아요.')
    }
    const selected = chosen.get(item.wordId as number)
    if (!selected) throw new Error('AI 응답에 선택하지 않은 단어가 포함되어 있어요. 다시 생성해 주세요.')
    if (selected.word.toLocaleLowerCase() !== item.originalWord.trim().toLocaleLowerCase()) {
      throw new Error(`선택 단어 정보가 응답과 일치하지 않아요: ${selected.word}`)
    }
    usedWords.push({ wordId: selected.wordId, originalWord: selected.word, usedForm: item.usedForm.trim(), included: item.included })
  }
  const usedIds = new Set(usedWords.map((item) => item.wordId))
  const missingEntries = request.words.filter((word) => !usedIds.has(word.wordId))
  if (missingEntries.length) throw new MissingStoryWordsError(missingEntries.map((item) => item.wordId), missingEntries.map((item) => item.word))
  if (usedWords.length !== request.words.length) throw new Error('AI 응답의 사용 단어 목록에 중복 항목이 있어요.')
  const content = candidate.content.trim()
  const missing = request.words.filter((word) => {
    const usage = usedWords.find((item) => item.wordId === word.wordId)
    return !usage?.included || !containsWordForm(content, usage.usedForm)
  })
  if (missing.length) throw new MissingStoryWordsError(missing.map((item) => item.wordId), missing.map((item) => item.word))
  return { title: candidate.title.trim(), content, usedWords }
}

export class MissingStoryWordsError extends Error {
  readonly missingWordIds: number[]
  readonly missingWords: string[]

  constructor(missingWordIds: number[], missingWords: string[]) {
    super(`이야기에 다음 단어가 포함되지 않았어요: ${missingWords.join(', ')}`)
    this.missingWordIds = missingWordIds
    this.missingWords = missingWords
    this.name = 'MissingStoryWordsError'
  }
}

export class StoryGenerationService {
  private readonly provider: StoryProvider

  constructor(provider: StoryProvider = new FetchStoryProvider()) {
    this.provider = provider
  }

  async generate(request: StoryGenerationRequest, signal?: AbortSignal): Promise<GeneratedStory> {
    let missingWordIds: number[] = []
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const raw = await this.provider.generate({ ...request, missingWordIds }, buildStoryPrompt({ ...request, missingWordIds }), signal)
      try { return validateGeneratedStory(raw, request) } catch (error) {
        if (!(error instanceof MissingStoryWordsError) || attempt === 1) throw error
        missingWordIds = error.missingWordIds
      }
    }
    throw new Error('이야기를 생성하지 못했어요. 다시 시도해 주세요.')
  }
}
