// 종합 테스트: 점수판 저장과 점수 향상 그래프.
export const EXAM_KEY = 'wordmaster.exam.v1'
export const EXAM_QUESTIONS = 30
export const EXAM_MINUTES = 30
export const EXAM_DAILY_LIMIT = 3

export type ExamRecord = { id: string; at: string; day: string; score: number; correct: number; total: number; reason?: 'timeout' | 'exit' | 'aborted' }
export type ExamStore = { attempts: Record<string, number>; records: ExamRecord[]; inProgress: { day: string; startedAt: string } | null }

export function emptyExamStore(): ExamStore { return { attempts: {}, records: [], inProgress: null } }

export function loadExamStore(): ExamStore {
  try {
    const saved = JSON.parse(localStorage.getItem(EXAM_KEY) ?? 'null') as Partial<ExamStore> | null
    if (!saved || typeof saved !== 'object') return emptyExamStore()
    const attempts: Record<string, number> = {}
    for (const [day, count] of Object.entries(saved.attempts ?? {})) if (typeof count === 'number' && Number.isFinite(count)) attempts[day] = count
    const records = (Array.isArray(saved.records) ? saved.records : []).filter((item): item is ExamRecord => Boolean(item) && typeof item.at === 'string' && typeof item.day === 'string' && Number.isFinite(item.score) && Number.isFinite(item.correct) && Number.isFinite(item.total))
    const inProgress = saved.inProgress && typeof saved.inProgress.day === 'string' && typeof saved.inProgress.startedAt === 'string' ? saved.inProgress : null
    return { attempts, records, inProgress }
  } catch { return emptyExamStore() }
}

export function saveExamStore(store: ExamStore) {
  try { localStorage.setItem(EXAM_KEY, JSON.stringify(store)) } catch { /* ignore */ }
}

const pad = (value: number) => String(value).padStart(2, '0')
export function formatExamDate(iso: string) {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
export function formatShortDate(iso: string) {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : `${date.getMonth() + 1}/${date.getDate()}`
}

/** 점수 향상 그래프(최근 20회). 기록이 2개 미만이면 null. */
export function buildExamChart(records: ExamRecord[]): SVGSVGElement | null {
  const data = records.slice().sort((a, b) => a.at.localeCompare(b.at)).slice(-20)
  if (data.length < 2) return null
  const NS = 'http://www.w3.org/2000/svg'
  const width = 320, height = 170, left = 30, right = 12, top = 12, bottom = 28
  const plotW = width - left - right, plotH = height - top - bottom
  const x = (index: number) => left + (plotW * index) / (data.length - 1)
  const y = (score: number) => top + plotH * (1 - score / 100)
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`); svg.setAttribute('class', 'exam-chart-svg'); svg.setAttribute('role', 'img')
  svg.setAttribute('aria-label', `종합 테스트 점수 변화: ${data.map((item) => item.score).join(', ')}점`)
  const el = (tag: string, attrs: Record<string, string>, text?: string) => {
    const node = document.createElementNS(NS, tag)
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value)
    if (text !== undefined) node.textContent = text
    svg.append(node); return node
  }
  for (const tick of [0, 50, 100]) {
    el('line', { x1: String(left), x2: String(width - right), y1: String(y(tick)), y2: String(y(tick)), class: 'exam-grid' })
    el('text', { x: String(left - 6), y: String(y(tick) + 4), class: 'exam-axis', 'text-anchor': 'end' }, String(tick))
  }
  el('polyline', { points: data.map((item, index) => `${x(index)},${y(item.score)}`).join(' '), class: 'exam-line', fill: 'none' })
  data.forEach((item, index) => {
    el('circle', { cx: String(x(index)), cy: String(y(item.score)), r: '3.5', class: 'exam-dot' })
    if (data.length <= 10 || index === data.length - 1) el('text', { x: String(x(index)), y: String(y(item.score) - 8), class: 'exam-value', 'text-anchor': 'middle' }, String(item.score))
  })
  const labelIndexes = data.length <= 6 ? data.map((_, index) => index) : [0, Math.floor((data.length - 1) / 2), data.length - 1]
  for (const index of labelIndexes) el('text', { x: String(x(index)), y: String(height - 8), class: 'exam-axis', 'text-anchor': 'middle' }, formatShortDate(data[index].at))
  return svg
}
