// 청해 메뉴의 뉴스 링크. 아래 목록의 url 에 주소(https://...)를 넣으면 청해 메뉴에 바로 나타나요.
// url 이 비어 있으면 "링크 준비 중" 으로 표시돼요. 항목은 자유롭게 추가·삭제할 수 있어요.
export type NewsLink = { title: string; description: string; icon: string; url: string }

export const NEWS_LINKS: NewsLink[] = [
  { title: 'TIME for Kids', description: 'TIME for Kids 사이트 열기', icon: '🗞️', url: 'https://www.timeforkids.com/' },
  { title: 'Breaking News English', description: 'Breaking News English 사이트 열기', icon: '📰', url: 'https://breakingnewsenglish.com/' },
]

/** http(s) 주소만 허용한다. */
export function safeNewsUrl(value: string): string | null {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch { return null }
}
