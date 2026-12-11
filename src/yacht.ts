// 요트 다이스(솔로): 주사위 5개를 라운드마다 최대 3번 굴려 12개 칸을 한 번씩 채우는 게임. 화면과 무관한 규칙·점수 계산만 둔다.

export const YACHT_DICE = 5
export const YACHT_ROLLS = 3
export const YACHT_UPPER_BONUS_AT = 63
export const YACHT_UPPER_BONUS = 35

export const YACHT_CATEGORIES = [
  { id: 'aces', label: '1 · Aces', hint: '1의 눈 합', upper: true },
  { id: 'deuces', label: '2 · Deuces', hint: '2의 눈 합', upper: true },
  { id: 'threes', label: '3 · Threes', hint: '3의 눈 합', upper: true },
  { id: 'fours', label: '4 · Fours', hint: '4의 눈 합', upper: true },
  { id: 'fives', label: '5 · Fives', hint: '5의 눈 합', upper: true },
  { id: 'sixes', label: '6 · Sixes', hint: '6의 눈 합', upper: true },
  { id: 'choice', label: 'Choice', hint: '5개 눈의 합', upper: false },
  { id: 'fourKind', label: '4 of a Kind', hint: '4개 이상 같으면 5개 합', upper: false },
  { id: 'fullHouse', label: 'Full House', hint: '3개+2개 같으면 5개 합', upper: false },
  { id: 'smallStraight', label: 'S. Straight', hint: '4개 연속이면 15점', upper: false },
  { id: 'largeStraight', label: 'L. Straight', hint: '5개 연속이면 30점', upper: false },
  { id: 'yacht', label: 'Yacht', hint: '5개 모두 같으면 50점', upper: false },
] as const

export type YachtCategory = (typeof YACHT_CATEGORIES)[number]['id']
export type YachtScores = Partial<Record<YachtCategory, number>>
export type YachtState = {
  dice: number[] // 눈 1~6
  held: boolean[] // 고정한 주사위
  rolled: boolean // 이번 라운드에 한 번이라도 굴렸는지
  rollsLeft: number
  round: number // 1~12 (12칸을 모두 채우면 13)
  scores: YachtScores
}
export type Rng = () => number

const UPPER_FACE: Partial<Record<YachtCategory, number>> = { aces: 1, deuces: 2, threes: 3, fours: 4, fives: 5, sixes: 6 }

export function scoreYacht(category: YachtCategory, dice: number[]): number {
  const counts = [0, 0, 0, 0, 0, 0, 0]
  for (const value of dice) counts[value] += 1
  const sum = dice.reduce((total, value) => total + value, 0)
  const face = UPPER_FACE[category]
  if (face) return counts[face] * face
  const has = (value: number) => counts[value] > 0
  switch (category) {
    case 'choice': return sum
    case 'fourKind': return counts.some((count) => count >= 4) ? sum : 0
    case 'fullHouse': return counts.includes(3) && counts.includes(2) ? sum : 0 // 5개가 모두 같은 경우(Yacht)는 Full House가 아니다
    case 'smallStraight': return [1, 2, 3].some((start) => [0, 1, 2, 3].every((offset) => has(start + offset))) ? 15 : 0
    case 'largeStraight': return [1, 2].some((start) => [0, 1, 2, 3, 4].every((offset) => has(start + offset))) ? 30 : 0
    case 'yacht': return counts.some((count) => count === YACHT_DICE) ? 50 : 0
    default: return 0
  }
}

export function upperTotal(scores: YachtScores): number {
  return YACHT_CATEGORIES.filter((category) => category.upper).reduce((total, category) => total + (scores[category.id] ?? 0), 0)
}

export function upperBonus(scores: YachtScores): number {
  return upperTotal(scores) >= YACHT_UPPER_BONUS_AT ? YACHT_UPPER_BONUS : 0
}

export function totalScore(scores: YachtScores): number {
  return YACHT_CATEGORIES.reduce((total, category) => total + (scores[category.id] ?? 0), 0) + upperBonus(scores)
}

export function newYachtState(): YachtState {
  return { dice: Array(YACHT_DICE).fill(1), held: Array(YACHT_DICE).fill(false), rolled: false, rollsLeft: YACHT_ROLLS, round: 1, scores: {} }
}

export function isYachtFinished(state: YachtState): boolean {
  return YACHT_CATEGORIES.every((category) => state.scores[category.id] !== undefined)
}

/** 고정하지 않은 주사위를 굴린다. 굴릴 수 없으면 null. */
export function rollYacht(state: YachtState, rng: Rng = Math.random): YachtState | null {
  if (isYachtFinished(state) || state.rollsLeft <= 0) return null
  const dice = state.dice.map((value, index) => (state.rolled && state.held[index] ? value : Math.floor(rng() * 6) + 1))
  return { ...state, dice, rolled: true, rollsLeft: state.rollsLeft - 1 }
}

/** 굴린 뒤, 굴릴 기회가 남아 있을 때만 주사위를 고정·해제할 수 있다. */
export function toggleHold(state: YachtState, index: number): YachtState {
  if (!state.rolled || state.rollsLeft <= 0 || index < 0 || index >= YACHT_DICE || isYachtFinished(state)) return state
  return { ...state, held: state.held.map((held, position) => (position === index ? !held : held)) }
}

/** 지금 주사위로 칸에 점수를 기록하고 다음 라운드로 넘어간다. 기록할 수 없으면 null. */
export function recordYacht(state: YachtState, category: YachtCategory): YachtState | null {
  if (!state.rolled || state.scores[category] !== undefined) return null
  const next: YachtState = { ...newYachtState(), round: state.round + 1, scores: { ...state.scores, [category]: scoreYacht(category, state.dice) } }
  return next
}

/** 저장된 게임 상태를 검증한다. 형식이 맞지 않으면 null. */
export function normalizeYachtState(value: unknown): YachtState | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Partial<YachtState>
  const validDice = Array.isArray(raw.dice) && raw.dice.length === YACHT_DICE && raw.dice.every((die) => Number.isInteger(die) && die >= 1 && die <= 6)
  const validHeld = Array.isArray(raw.held) && raw.held.length === YACHT_DICE && raw.held.every((held) => typeof held === 'boolean')
  if (!validDice || !validHeld || typeof raw.rolled !== 'boolean' || !Number.isInteger(raw.rollsLeft) || (raw.rollsLeft as number) < 0 || (raw.rollsLeft as number) > YACHT_ROLLS) return null
  const scores: YachtScores = {}
  if (raw.scores && typeof raw.scores === 'object') {
    for (const category of YACHT_CATEGORIES) {
      const score = (raw.scores as Record<string, unknown>)[category.id]
      if (typeof score === 'number' && Number.isFinite(score) && score >= 0) scores[category.id] = score
    }
  }
  const filled = Object.keys(scores).length
  if (filled >= YACHT_CATEGORIES.length) return null // 끝난 게임은 이어하지 않는다
  return { dice: raw.dice as number[], held: raw.held as boolean[], rolled: raw.rolled, rollsLeft: raw.rollsLeft as number, round: filled + 1, scores }
}
