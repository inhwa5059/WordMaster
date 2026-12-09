import assert from 'node:assert/strict'
import test from 'node:test'
import { parseFullBackup } from '../src/backup.ts'

test('parseFullBackup keeps only wordmaster keys and string values', () => {
  const json = JSON.stringify({ type: 'full-backup', exportedAt: '2026-12-09T00:00:00.000Z', storage: { 'wordmaster.settings.v1': '{}', 'other.key': 'x', 'wordmaster.words.basic.v1': 'cache', 'wordmaster.bad': 1 } })
  const parsed = parseFullBackup(json)
  assert.deepEqual(parsed.storage, { 'wordmaster.settings.v1': '{}' })
  assert.equal(parsed.exportedAt, '2026-12-09T00:00:00.000Z')
})

test('parseFullBackup rejects files that are not full backups', () => {
  assert.throws(() => parseFullBackup('{"type":"other"}'))
  assert.throws(() => parseFullBackup('null'))
})
