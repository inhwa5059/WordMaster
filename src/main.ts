import './style.css'

type Word = {
  id: number
  word: string
  meaning: string
  examples?: string[]
  category?: string
}

type WordData = { words: Word[] }
type SavedState = { words: Word[]; index: number }

const STORAGE_KEY = 'wordmaster.flashcards.v1'
const app = document.querySelector<HTMLDivElement>('#app')!

app.innerHTML = `
  <main class="shell">
    <header class="topbar">
      <a class="brand" href="./" aria-label="석현이의 단어 공부장 홈"><span class="brand-mark">S</span> 석현이의 단어 공부장</a>
      <span class="top-note">이석현의 단어장</span>
    </header>
    <section class="study" aria-labelledby="page-title">
      <div class="intro">
        <p class="eyebrow">SEOKHYUN'S VOCABULARY</p>
        <h1 id="page-title">석현이의 단어 공부장</h1>
        <p class="subtitle">단어를 듣고, 뜻과 예문을 익혀봐요.</p>
      </div>
      <div class="progress-row">
        <span id="counter" class="counter">불러오는 중</span>
        <span id="category" class="category"></span>
      </div>
      <button id="flashcard" class="flashcard" type="button" aria-expanded="false" aria-label="단어 카드. 눌러서 뜻 보기">
        <span class="card-top"><span class="card-dot"></span><span id="card-hint">터치해서 뜻 보기</span></span>
        <span class="card-content">
          <span id="word" class="word">잠시만요</span>
          <span id="meaning" class="meaning" hidden></span>
        </span>
        <span class="card-bottom"><span>WORD</span><span id="card-index">01</span></span>
      </button>
      <div class="study-tools">
        <button id="speak" class="tool-button" type="button" aria-label="단어 발음 듣기"><span aria-hidden="true">◖)))</span> 발음 듣기</button>
        <button id="examples-toggle" class="tool-button" type="button" aria-expanded="false" aria-controls="examples-panel"><span aria-hidden="true">☰</span> 예시 보기</button>
      </div>
      <p id="speech-feedback" class="speech-feedback" aria-live="polite"></p>
      <section id="examples-panel" class="examples-panel" aria-label="단어 예시" hidden>
        <div class="examples-heading"><span>EXAMPLES</span><span id="examples-count"></span></div>
        <ol id="examples-list" class="examples-list"></ol>
      </section>
      <div class="controls" aria-label="카드 이동">
        <button id="previous" class="nav-button secondary" type="button" aria-label="이전 단어">
          <span aria-hidden="true">←</span><span>이전</span>
        </button>
        <button id="next" class="nav-button primary" type="button" aria-label="다음 단어">
          <span>다음</span><span aria-hidden="true">→</span>
        </button>
      </div>
      <p class="keyboard-hint">키보드에서도 ← → 방향키로 이동할 수 있어요</p>
    </section>
    <footer class="footer"><span class="footer-icon">✦</span> 조금씩, 꾸준히 쌓아가는 나의 어휘</footer>
    <p id="status" class="sr-only" aria-live="polite"></p>
  </main>
`

const flashcard = document.querySelector<HTMLButtonElement>('#flashcard')!
const wordEl = document.querySelector<HTMLSpanElement>('#word')!
const meaningEl = document.querySelector<HTMLSpanElement>('#meaning')!
const counterEl = document.querySelector<HTMLSpanElement>('#counter')!
const categoryEl = document.querySelector<HTMLSpanElement>('#category')!
const hintEl = document.querySelector<HTMLSpanElement>('#card-hint')!
const indexEl = document.querySelector<HTMLSpanElement>('#card-index')!
const statusEl = document.querySelector<HTMLParagraphElement>('#status')!
const previousButton = document.querySelector<HTMLButtonElement>('#previous')!
const nextButton = document.querySelector<HTMLButtonElement>('#next')!
const speakButton = document.querySelector<HTMLButtonElement>('#speak')!
const speechFeedback = document.querySelector<HTMLParagraphElement>('#speech-feedback')!
const examplesToggle = document.querySelector<HTMLButtonElement>('#examples-toggle')!
const examplesPanel = document.querySelector<HTMLElement>('#examples-panel')!
const examplesList = document.querySelector<HTMLOListElement>('#examples-list')!
const examplesCount = document.querySelector<HTMLSpanElement>('#examples-count')!

let words: Word[] = []
let currentIndex = 0
let revealed = false
let examplesVisible = false

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ words, index: currentIndex } satisfies SavedState))
  } catch {
    statusEl.textContent = '브라우저 저장 공간을 사용할 수 없습니다.'
  }
}

function setSpeechFeedback(message: string) {
  speechFeedback.textContent = message
  statusEl.textContent = message
}

function render() {
  const current = words[currentIndex]
  if (!current) return
  wordEl.textContent = current.word
  meaningEl.textContent = current.meaning
  meaningEl.hidden = !revealed
  flashcard.classList.toggle('is-revealed', revealed)
  flashcard.setAttribute('aria-expanded', String(revealed))
  flashcard.setAttribute('aria-label', `${current.word}. ${revealed ? `뜻: ${current.meaning}. 눌러서 숨기기` : '눌러서 뜻 보기'}`)
  hintEl.textContent = revealed ? '터치해서 단어만 보기' : '터치해서 뜻 보기'
  counterEl.textContent = `${String(currentIndex + 1).padStart(2, '0')} / ${String(words.length).padStart(2, '0')}`
  indexEl.textContent = String(currentIndex + 1).padStart(2, '0')
  categoryEl.textContent = current.category || '내 단어장'
  const examples = current.examples?.filter((example) => example.trim()) ?? []
  examplesList.replaceChildren(...examples.map((example) => {
    const item = document.createElement('li')
    item.textContent = example
    return item
  }))
  examplesCount.textContent = `${examples.length}개`
  examplesToggle.disabled = examples.length === 0
  examplesToggle.setAttribute('aria-expanded', String(examplesVisible))
  examplesToggle.innerHTML = `<span aria-hidden="true">☰</span> ${examplesVisible ? '예시 숨기기' : '예시 보기'}`
  examplesPanel.hidden = !examplesVisible || examples.length === 0
  previousButton.disabled = currentIndex === 0
  nextButton.disabled = currentIndex === words.length - 1
}

function moveTo(index: number) {
  if (index < 0 || index >= words.length) return
  currentIndex = index
  revealed = false
  examplesVisible = false
  window.speechSynthesis?.cancel()
  saveState()
  render()
  statusEl.textContent = `${currentIndex + 1}번째 단어, ${words[currentIndex].word}`
}

flashcard.addEventListener('click', () => {
  revealed = !revealed
  render()
  statusEl.textContent = revealed ? `뜻: ${words[currentIndex].meaning}` : '뜻을 숨겼습니다.'
})
previousButton.addEventListener('click', () => moveTo(currentIndex - 1))
nextButton.addEventListener('click', () => moveTo(currentIndex + 1))
examplesToggle.addEventListener('click', () => {
  examplesVisible = !examplesVisible
  render()
  statusEl.textContent = examplesVisible ? '단어 예시를 표시했습니다.' : '단어 예시를 숨겼습니다.'
})
speakButton.addEventListener('click', () => {
  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
    setSpeechFeedback('이 브라우저는 음성 읽기를 지원하지 않습니다.')
    return
  }
  const speech = window.speechSynthesis
  speech.cancel()
  const utterance = new SpeechSynthesisUtterance(words[currentIndex].word)
  const voices = speech.getVoices()
  const englishVoice = voices.find((voice) => voice.lang.toLowerCase().replace('_', '-') === 'en-us')
    ?? voices.find((voice) => voice.lang.toLowerCase().startsWith('en'))
  utterance.lang = englishVoice?.lang ?? 'en-US'
  if (englishVoice) utterance.voice = englishVoice
  utterance.rate = 0.88
  utterance.volume = 1
  utterance.onstart = () => setSpeechFeedback(`“${words[currentIndex].word}” 발음을 재생하고 있어요.`)
  utterance.onend = () => setSpeechFeedback('발음 재생이 끝났어요.')
  utterance.onerror = (event) => {
    if (event.error === 'canceled' || event.error === 'interrupted') return
    setSpeechFeedback('발음 재생에 실패했어요. Android의 영어 음성 데이터를 확인해 주세요.')
  }
  try {
    speech.speak(utterance)
    setSpeechFeedback(englishVoice ? `영어 음성으로 “${words[currentIndex].word}”을(를) 재생합니다.` : '기본 음성으로 재생을 요청했습니다. 소리가 안 나면 Android 영어 음성 설정을 확인해 주세요.')
  } catch {
    setSpeechFeedback('발음 재생을 시작하지 못했어요. Android의 음성 합성 엔진을 확인해 주세요.')
  }
})
document.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowLeft') moveTo(currentIndex - 1)
  if (event.key === 'ArrowRight') moveTo(currentIndex + 1)
})

async function initialize() {
  let savedIndex = 0
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved) {
      const parsed = JSON.parse(saved) as SavedState
      if (Array.isArray(parsed.words) && parsed.words.length > 0 && parsed.words.every((item) => typeof item.word === 'string' && typeof item.meaning === 'string')) {
        words = parsed.words
        savedIndex = Number.isInteger(parsed.index) ? parsed.index : 0
      }
    }
  } catch {
    // Fall back to the bundled sample data if saved data is unavailable or invalid.
  }

  if (words.length < 100) {
    const response = await fetch(`${import.meta.env.BASE_URL}words.json`)
    if (!response.ok) throw new Error('단어 데이터를 불러오지 못했습니다.')
    const data = (await response.json()) as WordData
    if (data.words.length > words.length) words = data.words
  }

  if (words.length === 0) throw new Error('단어 데이터가 비어 있습니다.')
  currentIndex = Math.min(Math.max(savedIndex, 0), words.length - 1)
  saveState()
  render()
}

initialize().catch((error: unknown) => {
  counterEl.textContent = '불러오기 실패'
  wordEl.textContent = '단어 데이터를 불러오지 못했어요'
  hintEl.textContent = '페이지를 새로고침해 주세요'
  previousButton.disabled = true
  nextButton.disabled = true
  statusEl.textContent = error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다.'
})
