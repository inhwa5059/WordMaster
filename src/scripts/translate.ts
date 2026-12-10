// 문장 번역(영어 → 한국어): 무료 MyMemory 번역 API를 문장 단위로 호출한다. 번역은 한 번 받으면 스크립트에 저장한다.

const ENDPOINT = 'https://api.mymemory.translated.net/get'
const MAX_QUERY = 450 // API의 요청 길이 제한(500바이트)보다 여유를 둔다

function decodeEntities(text: string) {
  const area = document.createElement('textarea')
  area.innerHTML = text
  return area.value
}

function chunkSentence(text: string) {
  if (text.length <= MAX_QUERY) return [text]
  const chunks: string[] = []
  let rest = text
  while (rest.length > MAX_QUERY) {
    const cut = Math.max(rest.lastIndexOf(', ', MAX_QUERY), rest.lastIndexOf('. ', MAX_QUERY), MAX_QUERY / 2)
    chunks.push(rest.slice(0, cut + 1)); rest = rest.slice(cut + 1)
  }
  if (rest) chunks.push(rest)
  return chunks
}

async function translateChunk(text: string): Promise<string> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12000)
  try {
    const response = await fetch(`${ENDPOINT}?q=${encodeURIComponent(text)}&langpair=en|ko`, { signal: controller.signal })
    if (response.status === 429) throw new Error('오늘 쓸 수 있는 무료 번역 횟수를 모두 썼어요. 내일 다시 시도하거나 번역을 직접 입력해 주세요.')
    if (!response.ok) throw new Error('번역 서비스에 연결하지 못했어요.')
    const data = (await response.json()) as { responseStatus?: number | string; responseData?: { translatedText?: string } }
    const translated = data.responseData?.translatedText?.trim() ?? ''
    if (Number(data.responseStatus) === 429 || /MYMEMORY WARNING/i.test(translated)) throw new Error('오늘 쓸 수 있는 무료 번역 횟수를 모두 썼어요. 내일 다시 시도하거나 번역을 직접 입력해 주세요.')
    if (Number(data.responseStatus) !== 200 || !translated) throw new Error('번역 결과를 받지 못했어요.')
    return decodeEntities(translated)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw new Error('번역 서비스 응답이 너무 늦어요. 잠시 뒤 다시 시도해 주세요.')
    if (error instanceof TypeError) throw new Error('번역 서비스에 연결하지 못했어요. 네트워크를 확인해 주세요.')
    throw error
  } finally { clearTimeout(timer) }
}

export async function translateEnToKo(sentence: string): Promise<string> {
  const parts: string[] = []
  for (const chunk of chunkSentence(sentence)) parts.push(await translateChunk(chunk))
  return parts.join(' ')
}
