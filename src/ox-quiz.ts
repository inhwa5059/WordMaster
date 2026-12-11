// 스피드 O/X 퀴즈: 화면과 무관한 규칙만 둔다. 단어와 뜻이 맞는 짝인지 O/X로 빠르게 판단한다.
import { posKeys } from './scope.ts'

export const OX_SECONDS = 180 // 제한 시간 3분
export const OX_PENALTY_SECONDS = 10 // 오답 하나당 남은 시간에서 깎는 시간
export const OX_RECORD_LIMIT = 10
export const OX_RECORD_KEY = 'wordmaster.ox-scores.v1'
export const OX_MIN_WORDS = 10

export type OxWord = { id: number; word: string; meaning: string; pos?: string }
export type Rng = () => number

export type OxQuestion = {
  word: OxWord
  shown: string // 화면에 단어와 함께 보여 주는 뜻 (맞는 짝이면 정답 뜻, 아니면 다른 단어의 뜻)
  isMatch: boolean
}

export type OxMiss = { word: string; shown: string; meaning: string; isMatch: boolean }

export type OxSession = {
  endAt: number // 끝나는 시각(ms). 오답마다 앞당겨진다.
  answered: number
  correct: number
  wrong: number
  streak: number
  bestStreak: number
  misses: OxMiss[]
}

export type OxRecord = { score: number; answered: number; at: string }

// 뜻이 겹치는지 볼 때 무시할 흔한 말 (모든 동사·형용사에 붙는 말)
const IGNORED_TOKENS = new Set(['하다', '되다', '있다', '없다', '것', '수', '등'])

/** "1. 자르다, 베다 2. 상처" 같은 뜻을 비교용 낱말 집합으로 나눈다. */
export function meaningTokens(meaning: string): Set<string> {
  return new Set(
    meaning
      .split(/[^가-힣A-Za-z]+/)
      .map((token) => token.trim())
      .filter((token) => token.length > 0 && !IGNORED_TOKENS.has(token)),
  )
}

function sharesPos(a: OxWord, b: OxWord): boolean {
  const keys = posKeys(a)
  return keys.length === 0 || posKeys(b).some((key) => keys.includes(key))
}

/** 틀린 짝으로 쓸 뜻이 정답 뜻과 겹치면(사실상 맞는 말이 되면) 쓰지 않는다. */
export function isSafeWrongMeaning(answer: OxWord, other: OxWord): boolean {
  if (other.id === answer.id || !other.meaning.trim() || other.meaning.trim() === answer.meaning.trim()) return false
  const mine = meaningTokens(answer.meaning)
  for (const token of meaningTokens(other.meaning)) if (mine.has(token)) return false
  return true
}

/** 같은 품사의 뜻을 먼저 고르고(그래야 "~다" 같은 꼴로 뻔히 티 나지 않는다), 없으면 아무 품사에서나 고른다. */
export function pickWrongMeaning(answer: OxWord, pool: OxWord[], rng: Rng): string | null {
  const safe = pool.filter((other) => isSafeWrongMeaning(answer, other))
  const samePos = safe.filter((other) => sharesPos(answer, other))
  const source = samePos.length > 0 ? samePos : safe
  if (source.length === 0) return null
  return source[Math.floor(rng() * source.length)].meaning
}

/** 절반은 맞는 뜻, 절반은 틀린 뜻을 붙여 문제를 만든다. */
export function makeOxQuestion(word: OxWord, pool: OxWord[], rng: Rng = Math.random): OxQuestion {
  if (rng() < 0.5) return { word, shown: word.meaning, isMatch: true }
  const wrong = pickWrongMeaning(word, pool, rng)
  return wrong === null ? { word, shown: word.meaning, isMatch: true } : { word, shown: wrong, isMatch: false }
}

/** 단어를 한 바퀴 다 돌 때까지 겹치지 않게 내는 출제 순서. */
export function shuffleWords<T>(items: T[], rng: Rng = Math.random): T[] {
  const result = [...items]
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rng() * (index + 1))
    ;[result[index], result[swap]] = [result[swap], result[index]]
  }
  return result
}

export function newOxSession(now: number): OxSession {
  return { endAt: now + OX_SECONDS * 1000, answered: 0, correct: 0, wrong: 0, streak: 0, bestStreak: 0, misses: [] }
}

export function remainingMs(session: OxSession, now: number): number {
  return Math.max(0, session.endAt - now)
}

export function isOxOver(session: OxSession, now: number): boolean {
  return remainingMs(session, now) <= 0
}

/** 답을 채점해 세션에 반영한다. 오답이면 끝나는 시각을 10초 앞당긴다. 이미 끝났으면 null. */
export function answerOx(session: OxSession, question: OxQuestion, saidMatch: boolean, now: number): boolean | null {
  if (isOxOver(session, now)) return null
  const right = saidMatch === question.isMatch
  session.answered += 1
  if (right) {
    session.correct += 1
    session.streak += 1
    session.bestStreak = Math.max(session.bestStreak, session.streak)
  } else {
    session.wrong += 1
    session.streak = 0
    session.endAt -= OX_PENALTY_SECONDS * 1000
    session.misses.push({ word: question.word.word, shown: question.shown, meaning: question.word.meaning, isMatch: question.isMatch })
  }
  return right
}

export function oxAccuracy(session: OxSession): number {
  return session.answered === 0 ? 0 : Math.round((session.correct / session.answered) * 100)
}

/** 정답 수가 많은 순, 같으면 오답이 적은 순. 새 기록의 순위(1부터)를 함께 돌려준다 (TOP 밖이면 null). */
export function addOxRecord(list: OxRecord[], record: OxRecord): { list: OxRecord[]; rank: number | null } {
  const order = (a: OxRecord, b: OxRecord) => b.score - a.score || (a.answered - a.score) - (b.answered - b.score)
  const next = [...list, record].sort(order)
  const kept = next.slice(0, OX_RECORD_LIMIT)
  const index = kept.indexOf(record)
  return { list: kept, rank: index >= 0 ? index + 1 : null }
}

export function normalizeOxRecords(value: unknown): OxRecord[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is OxRecord => !!item && Number.isFinite(item.score) && Number.isFinite(item.answered) && typeof item.at === 'string')
    .sort((a, b) => b.score - a.score || (a.answered - a.score) - (b.answered - b.score))
    .slice(0, OX_RECORD_LIMIT)
}
