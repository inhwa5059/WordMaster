// "학습 범위" 필터: Book / 품사 / Day / 중요도를 서로 독립적으로 고른다.
// 저장 방식은 "제외한 항목" 목록이라서, 나중에 Book이 늘어나도 새 Book은 기본으로 선택된 상태가 된다.

export type ScopeWord = { pos?: string; book?: string; category?: string; importance?: number }
export type ScopeGroup = 'book' | 'pos' | 'day' | 'importance'
export type ScopeExclusions = Record<ScopeGroup, string[]>

export const SCOPE_GROUPS: ScopeGroup[] = ['book', 'pos', 'day', 'importance']

// 엑셀 Class 열의 약어 → 품사. 선택 화면에는 이 순서대로 표시한다.
export const POS_CATEGORIES = [
  { key: '명', label: '명사' },
  { key: '동', label: '동사' },
  { key: '형', label: '형용사' },
  { key: '부', label: '부사' },
  { key: '대', label: '대명사' },
  { key: '전', label: '전치사' },
  { key: '접', label: '접속사' },
  { key: '숙', label: '숙어' },
] as const

export const DAY_GROUP_SIZE = 10
export const DAY_GROUP_COUNT = 5
export const DAY_GROUPS = Array.from({ length: DAY_GROUP_COUNT }, (_, index) => ({
  key: String(index + 1),
  label: `${index * DAY_GROUP_SIZE + 1}~${(index + 1) * DAY_GROUP_SIZE}`,
}))

export const IMPORTANCE_LABELS: Record<number, string> = { 1: 'A · 중요', 2: 'B · 보통', 3: 'C · 낮음' }

export const emptyExclusions = (): ScopeExclusions => ({ book: [], pos: [], day: [], importance: [] })

/** 저장된 값(localStorage 등)을 안전하게 ScopeExclusions 로 바꾼다. */
export function normalizeExclusions(raw: unknown): ScopeExclusions {
  const result = emptyExclusions()
  if (!raw || typeof raw !== 'object') return result
  for (const group of SCOPE_GROUPS) {
    const value = (raw as Record<string, unknown>)[group]
    if (Array.isArray(value)) result[group] = [...new Set(value.filter((item): item is string => typeof item === 'string'))]
  }
  return result
}

/** "명동형" 처럼 여러 품사가 붙은 Class 에서 품사 키 목록을 뽑는다. ("숙" 도 하나의 품사) */
export function posKeys(word: ScopeWord): string[] {
  const known = new Set<string>(POS_CATEGORIES.map((item) => item.key))
  return [...new Set([...(word.pos ?? '')].filter((char) => known.has(char)))]
}

/** Day(1~50) → 1~5 묶음 키. Day 가 없거나 범위 밖이면 null. */
export function dayGroupKey(word: ScopeWord): string | null {
  const day = Number(word.category)
  if (!Number.isInteger(day) || day < 1 || day > DAY_GROUP_SIZE * DAY_GROUP_COUNT) return null
  return String(Math.ceil(day / DAY_GROUP_SIZE))
}

/**
 * 네 기준을 모두 만족하면 true. 기준끼리는 서로 영향을 주지 않는다.
 * - 품사는 여러 개가 붙은 단어(명동)면 그중 하나라도 선택돼 있으면 포함한다.
 * - 값이 비어 있거나 인식할 수 없는 단어는 그 기준에서 걸러내지 않는다.
 */
export function isInScope(word: ScopeWord, excluded: ScopeExclusions): boolean {
  const book = word.book?.trim()
  if (book && excluded.book.includes(book)) return false
  const keys = posKeys(word)
  if (keys.length > 0 && keys.every((key) => excluded.pos.includes(key))) return false
  const dayGroup = dayGroupKey(word)
  if (dayGroup && excluded.day.includes(dayGroup)) return false
  if (word.importance !== undefined && excluded.importance.includes(String(word.importance))) return false
  return true
}

/** 카드에 보여 줄 품사: "명사 · 동사" */
export function posLabel(word: ScopeWord): string {
  const keys = posKeys(word)
  return keys.length > 0 ? keys.map((key) => POS_CATEGORIES.find((item) => item.key === key)!.label).join(' · ') : word.pos?.trim() ?? ''
}

/** 카드에 보여 줄 출처: "능률 보카 - 기본 · Day 3" */
export function sourceLabel(word: ScopeWord): string {
  const parts = [word.book?.trim(), word.category?.trim() ? `Day ${Number(word.category) || word.category.trim()}` : ''].filter(Boolean)
  return parts.join(' · ')
}
