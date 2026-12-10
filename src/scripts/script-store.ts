// 스크립트 저장소(청해·독해 공용): IndexedDB 저장, 문장 분리, JSON 백업/복원

export type ScriptLevel = '하' | '중' | '상'
export type ScriptStatus = 'new' | 'learning' | 'done'
export type ScriptCategory = 'listening' | 'reading' // 청해 / 독해 (둘 다 가능)
/** 독해 학습 기록. 청해(status/lastStudiedAt/completions)와 따로 쌓는다. */
export type ReadingProgress = {
  status: ScriptStatus
  lastStudiedAt: string | null
  completions: string[] // 독해 완료 이력
  readIndexes: number[] // 이번 회차에 '읽음'으로 표시한 문장 번호(0부터)
}
export type ScriptRecord = {
  id: string
  title: string
  level: ScriptLevel
  topic: string
  categories: ScriptCategory[] // 어느 연습에 나타날지(청해/독해/둘 다)
  sourceUrl: string
  originalText: string
  sentences: string[]
  translations: string[] // 문장별 번역(sentences와 같은 길이, 없으면 '')
  createdAt: string // 등록일(자동)
  status: ScriptStatus // 학습 상태: 미학습 / 학습 중 / 학습 완료
  lastStudiedAt: string | null // 최근 학습일
  completions: string[] // 학습 완료 이력(완료 처리한 시각들)
  reading: ReadingProgress
  rating: number // 독해 별점(0~5, 0은 미평가)
  listeningRating: number // 청해 별점(독해와 따로 관리)
}

export function emptyReading(): ReadingProgress { return { status: 'new', lastStudiedAt: null, completions: [], readIndexes: [] } }

export const SCRIPT_LEVELS: ScriptLevel[] = ['하', '중', '상']
export const SCRIPT_CATEGORIES: ScriptCategory[] = ['listening', 'reading']
export const SCRIPT_MAX_CHARS = 30000
export const SCRIPT_MAX_SENTENCES = 2000

const DB_NAME = 'wordmaster'
const STORE = 'scripts'
let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB를 사용할 수 없는 브라우저예요.')); return }
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => { dbPromise = null; reject(request.error ?? new Error('IndexedDB를 열지 못했어요.')) }
    request.onblocked = () => { dbPromise = null; reject(new Error('다른 탭에서 데이터베이스를 사용 중이에요. 다른 탭을 닫고 다시 시도해 주세요.')) }
  })
  return dbPromise
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('저장하지 못했어요.'))
    tx.onabort = () => reject(tx.error ?? new Error('저장이 취소됐어요. 저장 공간을 확인해 주세요.'))
  })
}

export async function loadAllScripts(): Promise<ScriptRecord[]> {
  const db = await openDb()
  const rows = await new Promise<unknown[]>((resolve, reject) => {
    const request = db.transaction(STORE, 'readonly').objectStore(STORE).getAll()
    request.onsuccess = () => resolve(request.result as unknown[])
    request.onerror = () => reject(request.error)
  })
  return rows.map(sanitizeScript).filter((item): item is ScriptRecord => item !== null)
}

export async function putScripts(records: ScriptRecord[]): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(STORE, 'readwrite')
  for (const record of records) tx.objectStore(STORE).put(record)
  await transactionDone(tx)
}

export async function deleteScript(id: string): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(STORE, 'readwrite')
  tx.objectStore(STORE).delete(id)
  await transactionDone(tx)
}

/** 브라우저가 저장 공간을 임의로 비우지 않도록 요청한다(지원하지 않으면 무시). */
export function requestPersistentStorage() {
  try { void navigator.storage?.persist?.() } catch { /* 지원하지 않는 브라우저 */ }
}

export function newScriptId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** 붙여 넣은 글의 줄바꿈·공백을 정리한다. */
export function normalizeScriptText(raw: string) {
  return raw.replace(/\r\n?/g, '\n').replace(/[ \t　]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

// 문장 끝(. ! ?) 뒤에 닫는 따옴표·괄호가 올 수 있고, 그 뒤에 공백이 있어야 문장이 끝난 것으로 본다. (3.5 같은 소수점은 나누지 않는다)
const SENTENCE_END = /(?<=[.!?]+["'”’)\]]*)\s+/
// 'Mr. Kim' 처럼 마침표로 끝나는 약어 뒤에서는 나누지 않는다
const ABBREVIATION = /(?:^|[\s("'“‘])(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|No|Inc|Ltd|Co|Mt|e\.g|i\.e|U\.S|U\.K|a\.m|p\.m)\.$/i

/** 원문을 문장 단위로 나눈다. 줄바꿈과 . ! ? 를 경계로 하고, Mr. 같은 약어 뒤에서는 나누지 않는다. */
export function splitIntoSentences(text: string): string[] {
  const result: string[] = []
  for (const line of normalizeScriptText(text).split('\n')) {
    let carry = ''
    for (const piece of line.split(SENTENCE_END).map((part) => part.trim()).filter(Boolean)) {
      const joined = carry ? `${carry} ${piece}` : piece
      if (ABBREVIATION.test(joined)) { carry = joined; continue }
      result.push(joined); carry = ''
    }
    if (carry) result.push(carry)
  }
  return result
}

function cleanText(value: unknown, max: number) { return typeof value === 'string' ? value.trim().slice(0, max) : '' }
function isoOrNull(value: unknown) {
  if (typeof value !== 'string') return null
  const time = Date.parse(value)
  return Number.isNaN(time) ? null : new Date(time).toISOString()
}

/** 저장소/백업 파일에서 읽은 값을 검증해 올바른 형태로 만든다. 쓸 수 없는 항목은 null. */
export function sanitizeScript(raw: unknown): ScriptRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  const originalText = typeof item.originalText === 'string' ? normalizeScriptText(item.originalText) : ''
  if (originalText.length > SCRIPT_MAX_CHARS) return null
  const rawTranslations = Array.isArray(item.translations) ? item.translations : []
  let rows: { text: string; translation: string }[] = []
  if (Array.isArray(item.sentences)) {
    item.sentences.forEach((value, index) => {
      if (typeof value !== 'string' || !value.trim()) return
      const text = value.trim()
      rows.push({ text, translation: cleanText(rawTranslations[index], 1500) })
    })
  }
  if (!rows.length) rows = splitIntoSentences(originalText).map((text) => ({ text, translation: '' }))
  rows = rows.slice(0, SCRIPT_MAX_SENTENCES)
  const sentences = rows.map((row) => row.text)
  if (!sentences.length) return null
  const level = SCRIPT_LEVELS.includes(item.level as ScriptLevel) ? (item.level as ScriptLevel) : '중'
  const status: ScriptStatus = item.status === 'learning' || item.status === 'done' ? item.status : 'new'
  const completions = Array.isArray(item.completions) ? item.completions.map(isoOrNull).filter((value): value is string => value !== null).slice(-200) : []
  return {
    id: typeof item.id === 'string' && item.id.trim() && item.id.length <= 64 ? item.id.trim() : newScriptId(),
    title: cleanText(item.title, 80) || '제목 없음',
    level,
    topic: cleanText(item.topic, 40),
    categories: sanitizeCategories(item.categories),
    sourceUrl: cleanText(item.sourceUrl, 500),
    originalText: originalText || sentences.join('\n'),
    sentences,
    translations: rows.map((row) => row.translation),
    createdAt: isoOrNull(item.createdAt) ?? new Date().toISOString(),
    status,
    lastStudiedAt: isoOrNull(item.lastStudiedAt),
    completions,
    reading: sanitizeReading(item.reading, sentences.length),
    rating: cleanRating(item.rating),
    listeningRating: cleanRating(item.listeningRating),
  }
}

function cleanRating(value: unknown): number { return typeof value === 'number' && Number.isFinite(value) ? Math.min(5, Math.max(0, Math.round(value))) : 0 }

/** 분류가 없거나 올바르지 않으면(예전 데이터) 청해·독해 모두에 나타나게 한다. */
function sanitizeCategories(raw: unknown): ScriptCategory[] {
  const list = Array.isArray(raw) ? SCRIPT_CATEGORIES.filter((category) => raw.includes(category)) : []
  return list.length ? list : [...SCRIPT_CATEGORIES]
}

function sanitizeReading(raw: unknown, sentenceCount: number): ReadingProgress {
  if (!raw || typeof raw !== 'object') return emptyReading()
  const item = raw as Record<string, unknown>
  const indexes = Array.isArray(item.readIndexes) ? item.readIndexes.filter((value): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) < sentenceCount) : []
  return {
    status: item.status === 'learning' || item.status === 'done' ? item.status : 'new',
    lastStudiedAt: isoOrNull(item.lastStudiedAt),
    completions: Array.isArray(item.completions) ? item.completions.map(isoOrNull).filter((value): value is string => value !== null).slice(-200) : [],
    readIndexes: [...new Set(indexes)].sort((a, b) => a - b),
  }
}

export function createBackup(scripts: ScriptRecord[]) {
  return JSON.stringify({ app: 'wordmaster', type: 'scripts-backup', version: 2, exportedAt: new Date().toISOString(), scripts }, null, 2)
}

/** JSON 백업 파일을 읽는다. 형식이 맞지 않으면 예외를 던지고, 쓸 수 없는 항목은 skipped로 센다. */
export function parseBackup(json: string): { scripts: ScriptRecord[]; skipped: number } {
  const data = JSON.parse(json) as unknown
  const list = Array.isArray(data) ? data : (data && typeof data === 'object' ? (data as { scripts?: unknown }).scripts : undefined)
  if (!Array.isArray(list)) throw new Error('스크립트 백업 파일이 아니에요.')
  if (data && !Array.isArray(data) && typeof (data as { type?: unknown }).type === 'string' && (data as { type: string }).type !== 'scripts-backup') throw new Error('스크립트 백업 파일이 아니에요.')
  const scripts = list.map(sanitizeScript).filter((item): item is ScriptRecord => item !== null)
  return { scripts, skipped: list.length - scripts.length }
}
