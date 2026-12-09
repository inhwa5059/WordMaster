// 전체 백업/복원: localStorage의 모든 학습 기록(wordmaster.*)을 한 JSON 파일로 묶는다.
const PREFIX = 'wordmaster.'
export const LAST_BACKUP_KEY = 'wordmaster.last-backup-at'
// 다시 내려받을 수 있는 단어 캐시는 백업에서 뺀다(용량이 크고, 복원 뒤 새로 받아 오면 된다).
const EXCLUDED_KEYS = new Set([LAST_BACKUP_KEY, 'wordmaster.words.basic.v1'])

export type FullBackup = { app: 'wordmaster'; type: 'full-backup'; version: 1; exportedAt: string; storage: Record<string, string> }

export function createFullBackup(): string {
  const storage: Record<string, string> = {}
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index)
    if (!key || !key.startsWith(PREFIX) || EXCLUDED_KEYS.has(key)) continue
    const value = localStorage.getItem(key)
    if (value !== null) storage[key] = value
  }
  const backup: FullBackup = { app: 'wordmaster', type: 'full-backup', version: 1, exportedAt: new Date().toISOString(), storage }
  return JSON.stringify(backup)
}

export function parseFullBackup(json: string): { storage: Record<string, string>; exportedAt: string } {
  const data = JSON.parse(json) as Partial<FullBackup> | null
  if (!data || typeof data !== 'object' || data.type !== 'full-backup' || !data.storage || typeof data.storage !== 'object') throw new Error('전체 백업 파일이 아니에요.')
  const storage: Record<string, string> = {}
  for (const [key, value] of Object.entries(data.storage)) if (key.startsWith(PREFIX) && !EXCLUDED_KEYS.has(key) && typeof value === 'string') storage[key] = value
  return { storage, exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : '' }
}

/** 현재 기록을 모두 지우고 백업 내용으로 바꾼다. */
export function restoreFullBackup(backup: { storage: Record<string, string> }) {
  const stale: string[] = []
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index)
    if (key?.startsWith(PREFIX) && !EXCLUDED_KEYS.has(key)) stale.push(key)
  }
  for (const key of stale) localStorage.removeItem(key)
  for (const [key, value] of Object.entries(backup.storage)) localStorage.setItem(key, value)
}
