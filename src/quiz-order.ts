// 어순 배열 퀴즈: 예문을 단어로 나누고, 연속된 4단어 중 ★ 자리에 들어갈 단어를 고른다.

export type OrderPuzzle = { prefix: string; chunks: string[]; star: number; suffix: string }

/** 문장 끝의 종결 부호와 여분의 공백을 정리한다. */
export function cleanSentence(text: string) {
  return text.trim().replace(/\s+/g, ' ').replace(/[.!?…]+["”']?$/, '').trim()
}

/** 공백 기준으로 단어를 나눈다. */
export function splitWords(sentence: string): string[] {
  return sentence.split(' ').filter((part) => part !== '')
}

/** 단어 목록에서 연속 4단어를 무작위로 골라 퍼즐로 만든다. 만들 수 없으면 null. */
export function makeOrderPuzzle(words: string[], random: () => number = Math.random): OrderPuzzle | null {
  if (words.length < 4) return null
  const start = Math.floor(random() * (words.length - 3))
  const chunks = words.slice(start, start + 4)
  const keys = chunks.map((chunk) => chunk.toLowerCase().replace(/[^a-z0-9']/g, ''))
  if (keys.some((key) => key === '') || new Set(keys).size !== 4) return null // 같은 단어가 겹치면 정답이 둘이 된다
  return { prefix: words.slice(0, start).join(' '), chunks, star: Math.floor(random() * 4), suffix: words.slice(start + 4).join(' ') }
}

/** 문제 화면에 보여 줄 문장: 4단어 자리를 빈칸으로, 정답 자리는 ★로 표시한다. */
export function orderPrompt(puzzle: OrderPuzzle): string {
  const slots = puzzle.chunks.map((_, index) => (index === puzzle.star ? '★' : '＿＿')).join(' ')
  return [puzzle.prefix, slots, puzzle.suffix].filter(Boolean).join(' ')
}
