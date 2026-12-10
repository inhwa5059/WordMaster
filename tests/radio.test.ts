import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RADIO_CHANNELS, RADIO_URL, radioChannelById, RADIO_XP, RADIO_XP_SECONDS, addRadioSeconds, emptyRadioStats, formatDuration, normalizeRadioStats, radioWeekSeconds } from '../src/radio.ts'

const key = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

test('라디오 주소', () => assert.equal(RADIO_URL, 'https://slowenglish.fm/live.mp3'))

test('누적 10분마다 경험치를 주고, 남은 시간은 이어서 쌓인다', () => {
  const stats = emptyRadioStats()
  assert.equal(addRadioSeconds(stats, '2026-12-10', 590), 0)
  assert.equal(addRadioSeconds(stats, '2026-12-11', 20), RADIO_XP) // 날짜가 바뀌어도 이어진다
  assert.equal(stats.xpBlocks, 1)
  assert.equal(addRadioSeconds(stats, '2026-12-11', RADIO_XP_SECONDS * 2), RADIO_XP * 2)
  assert.equal(stats.byDay['2026-12-11'], 20 + RADIO_XP_SECONDS * 2)
})

test('저장값 정규화: 잘못된 값은 버린다', () => {
  assert.deepEqual(normalizeRadioStats(null), emptyRadioStats())
  const stats = normalizeRadioStats({ byDay: { '2026-12-10': 30, 'bad': 5, '2026-12-09': -1 }, totalSeconds: 700, xpBlocks: 9 })
  assert.deepEqual(stats.byDay, { '2026-12-10': 30 })
  assert.equal(stats.xpBlocks, 1) // 누적 시간(700초)보다 많이 받은 것으로 기록할 수 없다
})

test('이번 주(월~일) 합계와 시간 표기', () => {
  const stats = { byDay: { '2026-12-07': 10, '2026-12-13': 5, '2026-12-14': 99 }, totalSeconds: 114, xpBlocks: 0 }
  assert.equal(radioWeekSeconds(stats, new Date(2026, 11, 10), key), 15) // 12/7(월)~12/13(일)
  assert.equal(formatDuration(45), '45초')
  assert.equal(formatDuration(125), '2분 5초')
  assert.equal(formatDuration(3700), '1시간 1분')
})

test('채널 목록: Slow English FM(mp3)과 EBS 반디야(HLS)', () => {
  assert.deepEqual(RADIO_CHANNELS.map((channel) => channel.name), ['Slow English FM', 'EBS 반디야'])
  assert.equal(radioChannelById('ebs-bandiya').url, 'https://ebsonair.ebs.co.kr/cloud1/iradio/chunklist.m3u8')
  assert.equal(radioChannelById('ebs-bandiya').hls, true)
  assert.equal(radioChannelById('없는 채널').id, 'slow-english') // 알 수 없는 값은 첫 채널
})
