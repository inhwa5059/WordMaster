// 청해: 인터넷 라디오(Slow English FM) 청취 시간 기록. 실제로 재생된 시간만 더하고, 누적 10분마다 경험치를 준다.
export const RADIO_URL = 'https://slowenglish.fm/live.mp3'
export const RADIO_CHANNEL_KEY = 'wordmaster.radio-channel.v1'
export type RadioChannel = { id: string; name: string; description: string; url: string; hls: boolean }
/** 들을 수 있는 채널. hls 는 .m3u8 스트림(재생 방식이 다르다). 채널을 늘리려면 여기에 추가하면 돼요. */
export const RADIO_CHANNELS: RadioChannel[] = [
  { id: 'ebs-bandiya', name: 'EBS 반디야', description: 'EBS 인터넷 라디오', url: 'https://ebsonair.ebs.co.kr/cloud1/iradio/chunklist.m3u8', hls: true },
  { id: 'slow-english', name: 'Slow English FM', description: '천천히 또박또박 읽어 주는 영어', url: RADIO_URL, hls: false },
]
export function radioChannelById(id: string | null | undefined): RadioChannel { return RADIO_CHANNELS.find((channel) => channel.id === id) ?? RADIO_CHANNELS[0] }
export const RADIO_STATS_KEY = 'wordmaster.radio-stats.v1'
export const RADIO_XP_SECONDS = 600 // 청취 10분마다
export const RADIO_XP = 5 // 경험치 +5

export type RadioStats = { byDay: Record<string, number>; totalSeconds: number; xpBlocks: number }

export function emptyRadioStats(): RadioStats { return { byDay: {}, totalSeconds: 0, xpBlocks: 0 } }

/** 저장된 값을 안전하게 읽는다. (잘못된 날짜·음수·숫자가 아닌 값은 버린다) */
export function normalizeRadioStats(saved: unknown): RadioStats {
  if (!saved || typeof saved !== 'object') return emptyRadioStats()
  const raw = saved as Partial<RadioStats>
  const byDay = Object.fromEntries(Object.entries(raw.byDay ?? {}).filter(([key, value]) => /^\d{4}-\d{2}-\d{2}$/.test(key) && typeof value === 'number' && Number.isFinite(value) && value > 0)) as Record<string, number>
  const total = typeof raw.totalSeconds === 'number' && Number.isFinite(raw.totalSeconds) ? Math.max(0, raw.totalSeconds) : 0
  const blocks = typeof raw.xpBlocks === 'number' && Number.isFinite(raw.xpBlocks) ? Math.max(0, Math.floor(raw.xpBlocks)) : Math.floor(total / RADIO_XP_SECONDS)
  return { byDay, totalSeconds: total, xpBlocks: Math.min(blocks, Math.floor(total / RADIO_XP_SECONDS)) }
}

/** 재생된 시간(초)을 더하고, 새로 채운 10분 단위만큼의 경험치를 돌려준다. */
export function addRadioSeconds(stats: RadioStats, dayKey: string, seconds: number): number {
  stats.byDay[dayKey] = (stats.byDay[dayKey] ?? 0) + seconds
  stats.totalSeconds += seconds
  const earned = Math.floor(stats.totalSeconds / RADIO_XP_SECONDS)
  if (earned <= stats.xpBlocks) return 0
  const xp = (earned - stats.xpBlocks) * RADIO_XP
  stats.xpBlocks = earned
  return xp
}

/** 이번 주(월~일) 청취 시간. dayKey는 날짜를 'YYYY-MM-DD'로 바꾸는 함수. */
export function radioWeekSeconds(stats: RadioStats, today: Date, dayKey: (date: Date) => string): number {
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  let sum = 0
  for (let index = 0; index < 7; index += 1) { const day = new Date(monday); day.setDate(monday.getDate() + index); sum += stats.byDay[dayKey(day)] ?? 0 }
  return sum
}

export function formatDuration(totalSeconds: number): string {
  const seconds = Math.floor(totalSeconds)
  const hours = Math.floor(seconds / 3600); const minutes = Math.floor(seconds % 3600 / 60); const rest = seconds % 60
  return hours > 0 ? `${hours}시간 ${minutes}분` : minutes > 0 ? `${minutes}분 ${rest}초` : `${rest}초`
}
