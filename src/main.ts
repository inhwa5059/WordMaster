import './style.css'
import { StoryGenerationService, storyApiConfigured } from './stories/story-generation-service'
import type { StoryDifficulty, StoryGenerationRequest, StoryGenre, StoryLength, StoryWordInput, StoryUsedWord } from './stories/story-generation-service'
import { loadStories, persistStories, toStoredStory } from './stories/story-storage'
import type { StoredStory } from './stories/story-storage'

type Word = {
  id: number
  word: string
  meaning: string
  importance?: number
  examples?: string[]
  category?: string
  level?: number
  note?: string
  created?: string
}

type WordData = { version?: string; words: Word[] }
type SavedState = { version?: string; words?: Word[]; category?: string | null; index: number }
type CachedWords = { version?: string; words: Word[] }
type Mark = 'hard' | 'good' | 'perfect'
type LearningRecord = { uid: number; mark: Mark; finalStudyDate: string }
type StudyCard = { word: Word; review: boolean }
type QuizMode = 'ko' | 'en' | 'listen' | 'speak' | 'spell'
type QuizQuestion = { answer: Word; options: Word[]; maskedIndices?: number[] }
type QuizHistoryEntry = { id: string; mode: QuizMode; completedAt: string; score: number; total: number }
type GameState = { totalXp: number; attendanceDays: string[]; wordMissionDays: string[]; quizMissionDays: string[]; quizAnswersByDay: Record<string, number> }

const STORAGE_KEY = 'wordmaster.flashcards.v1'
const WORD_CACHE_KEY = 'wordmaster.words.v1'
const MARKS_KEY = 'wordmaster.learning-marks.v1'
const COMPLETED_DAYS_KEY = 'wordmaster.completed-days.v1'
const TRANSLATION_CACHE_KEY = 'wordmaster.example-translations.v1'
const QUIZ_HISTORY_KEY = 'wordmaster.quiz-history.v1'
const SETTINGS_KEY = 'wordmaster.settings.v1'
const GAME_STATE_KEY = 'wordmaster.game-state.v1'
const BASE_DINO_IMAGE = `${import.meta.env.BASE_URL}img/studying_dino.jfif`
const DINO_STAGE_IMAGES = { novice: `${import.meta.env.BASE_URL}img/level-novice.png`, apprentice: `${import.meta.env.BASE_URL}img/level-apprentice.png`, skilled: `${import.meta.env.BASE_URL}img/level-skilled.png`, master: `${import.meta.env.BASE_URL}img/level-master.png` }
type AppSettings = { autoPlayWord: boolean; autoShowExamples: boolean; quizCounts: Record<QuizMode, number> }
const DEFAULT_SETTINGS: AppSettings = { autoPlayWord: true, autoShowExamples: false, quizCounts: { ko: 20, en: 20, listen: 10, speak: 10, spell: 10 } }
type SpeechRecognitionLike = {
  lang: string; interimResults: boolean; maxAlternatives: number
  start(): void; abort(): void
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
}
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike
const MARK_LABELS: Record<Mark, string> = { hard: '어려움', good: '좋음', perfect: '완벽' }
const REVIEW_DELAYS: Record<Mark, number> = {
  hard: 10 * 60 * 1000,
  good: 24 * 60 * 60 * 1000,
  perfect: Number.POSITIVE_INFINITY,
}
const app = document.querySelector<HTMLDivElement>('#app')!

app.innerHTML = `
  <section id="opening" class="opening" aria-label="석현이의 영어 단어장">
    <div class="opening-content"><h1>석현이의 영어 단어장</h1><img src="${import.meta.env.BASE_URL}img/studying_dino.jfif" alt="영어를 공부하는 공룡" /></div>
  </section>
  <main class="shell">
    <header class="topbar">
      <a class="brand" href="./" aria-label="석현이의 단어 공부장 홈"><span class="brand-mark">S</span><span class="brand-name">석현이의 단어 공부장</span></a>
      <div class="topbar-actions">
        <button id="level-trigger" class="level-trigger" type="button" aria-label="레벨과 경험치 확인" aria-haspopup="dialog">
          <span id="level-trigger-title">Lv. 1 초보</span><span class="mini-xp-track"><i id="level-trigger-fill"></i></span><small id="level-trigger-xp">0 / 50 XP</small>
        </button>
        <button id="dad-note-trigger" class="mascot-trigger" type="button" aria-label="아빠의 응원 편지 보기" aria-haspopup="dialog">
          <img id="header-dino" src="${BASE_DINO_IMAGE}" alt="영어 단어를 공부하는 귀여운 공룡" />
        </button>
      </div>
    </header>
    <dialog id="level-dialog" class="level-dialog" aria-labelledby="level-dialog-title">
      <button id="level-dialog-close" class="dialog-close" type="button" aria-label="닫기">×</button>
      <img id="level-dialog-dino" class="level-dialog-dino" src="${BASE_DINO_IMAGE}" alt="레벨에 따라 성장하는 공룡" />
      <p class="eyebrow">나의 모험</p>
      <h2 id="level-dialog-title">레벨 1 · 초보</h2>
      <p id="level-dialog-total" class="level-total-xp">총 0 XP</p>
      <div class="level-xp-track" role="progressbar" aria-label="다음 레벨까지 경험치"><span id="level-dialog-fill"></span></div>
      <p id="level-dialog-progress" class="level-progress-copy">다음 레벨까지 50 XP</p>
      <section class="xp-guide"><h3>경험치 획득 방법</h3><p>출석하기 <b>+5 XP</b></p><p>단어 20개 학습하기 <b>+20 XP</b></p><p>퀴즈 20문제 풀기 <b>+20 XP</b></p><p>일반 퀴즈 정답 <b>+1 XP</b> · 오답 <b>-1 XP</b></p><p>철자 완성 정답 <b>+3 XP</b> · 오답 <b>-1 XP</b></p></section>
    </dialog>
    <dialog id="dad-note" class="dad-note-dialog" aria-labelledby="dad-note-title">
      <button id="dad-note-close" class="dialog-close" type="button" aria-label="닫기">×</button>
      <img class="dialog-mascot" src="${import.meta.env.BASE_URL}img/studying_dino.jfif" alt="" />
      <h2 id="dad-note-title">사랑하는 석현이에게</h2>
      <p class="dad-note-message">사랑하는 석현이에게, 석현이만을 위해 아빠가 영어 단어장 앱을 만들었어. 언제나 싫은 소리 안하고 묵묵히 열심히 공부하는 석현이가 너무 자랑스러워. 앞으로도 파이팅 하자! 사랑하는 아빠가 2026년 11월 30일</p>
    </dialog>
    <section id="category-view" class="category-view" aria-labelledby="category-page-title" hidden>
      <div class="category-intro">
        <h1 id="category-page-title">오늘도 한 걸음씩!</h1>
        <p class="subtitle">매일 단어 20개를 익혀 보아요.</p>
      </div>
      <section class="daily-goal" aria-label="오늘의 학습 목표">
        <div class="goal-heading"><h2>오늘의 학습 목표</h2><span id="goal-count">0 / 20개</span></div>
        <div class="goal-track" role="progressbar" aria-label="오늘 학습한 단어" aria-valuemin="0" aria-valuemax="20" aria-valuenow="0"><span id="goal-fill"></span></div>
        <p id="goal-caption">오늘의 단어를 학습해 목표를 채워 보세요.</p>
        <section id="daily-missions" class="daily-missions" aria-label="오늘의 일일 미션"></section>
      </section>
      <div class="home-tiles" aria-label="학습 메뉴">
        <button class="home-tile tile-today" id="tile-today" type="button"><span class="tile-icon">📖</span><span class="tile-title">오늘의 단어 학습</span><small>달력에서 오늘 공부할 날짜 확인</small></button>
        <button class="home-tile tile-quiz" id="tile-quiz" type="button"><span class="tile-icon">✦</span><span class="tile-title">퀴즈 도전</span><small>랜덤 단어로 실력 확인</small></button>
        <button class="home-tile tile-review" id="tile-review" type="button"><span class="tile-icon">↻</span><span class="tile-title">복습</span><small>스마트 복습 또는 취약 단어</small></button>
        <button class="home-tile tile-story" id="tile-story" type="button"><span class="tile-icon">✧</span><span class="tile-title">AI 이야기</span><small>선택한 단어로 이야기를 만들어요</small></button>
      </div>
      <section id="learning-dashboard" class="learning-dashboard" aria-labelledby="dashboard-title">
        <h2 id="dashboard-title">이번 주 학습 기록</h2>
        <div class="dashboard-summary-grid">
          <button id="learned-summary-toggle" class="dashboard-summary" type="button" aria-expanded="false" aria-controls="daily-history">
            <span class="dashboard-summary-label">학습한 단어</span><strong id="learned-total">0 / 0</strong><small>눌러서 날짜별 기록 보기</small>
          </button>
          <button id="quiz-summary-toggle" class="dashboard-summary" type="button" aria-expanded="false" aria-controls="quiz-history">
            <span class="dashboard-summary-label">최근 퀴즈</span><strong id="quiz-summary-value">아직 기록이 없어요</strong><small>눌러서 전체 기록 보기</small>
          </button>
        </div>
        <div id="dashboard-recent-quizzes" class="dashboard-recent-quizzes" aria-label="최근 퀴즈 3회"></div>
        <div id="weekly-chart" class="weekly-chart" aria-label="이번 주 월요일부터 토요일까지 하루별 학습 단어 수"></div>
        <section id="daily-history" class="history-panel" hidden><h3>날짜별 학습 단어</h3><div id="daily-history-list" class="history-list"></div></section>
        <section id="quiz-history" class="history-panel" hidden><h3>퀴즈 기록</h3><div id="recent-quiz-history" class="history-list"></div></section>
      </section>
      <section id="calendar-panel" class="calendar-panel" hidden aria-labelledby="calendar-title">
        <div class="calendar-heading"><button id="calendar-back" class="back-button" type="button">← 메인 메뉴</button><h2 id="calendar-title"></h2></div>
        <p class="calendar-caption">공부할 날짜를 선택하세요. 오늘은 분홍색, 학습을 마친 날은 파란색으로 표시돼요.</p>
        <div class="calendar-weekdays" aria-hidden="true"><span>일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span></div>
        <div id="calendar-grid" class="calendar-grid" aria-label="학습 달력"></div>
      </section>
      <div id="menu-subview" hidden>
        <button id="subview-back" class="back-button" type="button">← 메인 메뉴</button>
        <div id="review-subtiles" class="review-subtiles" hidden>
          <button class="home-tile tile-review" id="tile-smart-review" type="button"><span class="tile-icon">↻</span><span class="tile-title">스마트 복습</span><small>복습할 단어를 다시 만나요</small></button>
          <button class="home-tile tile-weak" id="tile-weak-review" type="button"><span class="tile-icon">◎</span><span class="tile-title">취약 단어</span><small>어려웠던 단어를 모아 봐요</small></button>
        </div>
      </div>
      <div id="category-picker" hidden>
        <h2 id="picker-title" class="picker-title">오늘의 학습</h2>
        <div id="category-grid" class="category-grid" aria-label="단어 카테고리"></div>
      </div>
      <div class="quiz-launcher" hidden>
        <p class="eyebrow">랜덤으로 실력 확인하기</p>
        <div class="quiz-launch-buttons">
          <button id="start-korean-quiz" class="quiz-launch-button" type="button"><span aria-hidden="true">가</span> 뜻 고르기</button>
          <button id="start-english-quiz" class="quiz-launch-button" type="button"><span aria-hidden="true">A</span> 단어 고르기</button>
          <button id="start-listen-quiz" class="quiz-launch-button" type="button"><span aria-hidden="true">♫</span> 듣기 퀴즈 <small>10문제</small></button>
          <button id="start-speak-quiz" class="quiz-launch-button" type="button"><span aria-hidden="true">🎙</span> 말하기 퀴즈 <small>10문제</small></button>
          <button id="start-spell-quiz" class="quiz-launch-button" type="button"><span aria-hidden="true">⌨</span> 철자 완성 <small>10문제</small></button>
        </div>
      </div>
    </section>
    <section id="story-view" class="story-view" aria-labelledby="story-page-title" hidden>
      <div class="story-page-heading"><button id="story-home" class="back-button" type="button">← 메인 메뉴</button><h1 id="story-page-title">AI 이야기</h1></div>
      <nav id="story-tabs" class="story-tabs" aria-label="AI 이야기 메뉴">
        <button id="story-tab-create" class="story-tab is-active" type="button" aria-selected="true">이야기 만들기</button>
        <button id="story-tab-list" class="story-tab" type="button" aria-selected="false">내 이야기 목록</button>
      </nav>
      <p id="story-provider-status" class="story-provider-status"></p>
      <section id="story-create-panel" class="story-panel" aria-labelledby="story-create-title">
        <h2 id="story-create-title">이야기 만들기</h2>
        <p class="story-help">단어를 3~15개 골라 주세요. 5~10개를 선택하면 이야기에 자연스럽게 담기 좋아요.</p>
        <div class="story-word-picker">
          <div class="story-word-browser">
            <div class="story-filter-row">
              <label class="story-search-label" for="story-word-search">단어 검색</label>
              <input id="story-word-search" type="search" placeholder="영어 단어 또는 뜻 검색" autocomplete="off">
              <label class="story-search-label" for="story-category-filter">분류</label>
              <select id="story-category-filter" aria-label="단어 분류"><option value="all">전체 분류</option></select>
            </div>
            <div id="story-word-list" class="story-word-list" role="listbox" aria-label="이야기에 사용할 단어" aria-multiselectable="true"></div>
            <button id="story-load-more" class="story-load-more" type="button" hidden>더 보기</button>
          </div>
          <aside class="story-selected-panel" aria-labelledby="story-selected-title">
            <h3 id="story-selected-title">선택한 단어 <span id="story-selected-count">0 / 15</span></h3>
            <div id="story-selected-words" class="story-selected-words"></div>
            <p id="story-selection-hint" class="story-selection-hint">최소 3개, 최대 15개까지 선택할 수 있어요.</p>
          </aside>
        </div>
        <div class="story-settings">
          <label><span>장르</span><select id="story-genre"><option value="fantasy">판타지</option><option value="adventure" selected>모험</option><option value="mystery">미스터리</option><option value="daily">일상</option><option value="scifi">SF</option></select></label>
          <label><span>난이도</span><select id="story-difficulty"><option value="easy" selected>쉬움</option><option value="normal">보통</option><option value="hard">어려움</option></select></label>
          <label><span>이야기 길이</span><select id="story-length"><option value="short">짧게 · 80~120단어</option><option value="normal" selected>보통 · 150~250단어</option><option value="long">길게 · 300~450단어</option></select></label>
          <label><span>이야기 언어</span><select id="story-language"><option value="en" selected>영어</option></select></label>
        </div>
        <button id="story-generate" class="story-primary-button" type="button">이야기 생성하기</button>
        <p id="story-generation-status" class="story-generation-status" role="status" aria-live="polite"></p>
        <button id="story-retry" class="story-retry-button" type="button" hidden>다시 시도</button>
      </section>
      <section id="story-list-panel" class="story-panel" aria-labelledby="story-list-title" hidden>
        <div class="story-list-heading"><h2 id="story-list-title">내 이야기 목록</h2><input id="story-list-search" type="search" placeholder="제목 또는 사용 단어 검색" aria-label="이야기 검색"></div>
        <p id="story-list-status" class="story-generation-status" role="status"></p>
        <div id="story-list" class="story-list"></div>
      </section>
      <section id="story-reading-panel" class="story-panel story-reading-panel" aria-labelledby="story-reading-title" hidden>
        <button id="story-reading-back" class="back-button" type="button">← 돌아가기</button>
        <p id="story-reading-meta" class="story-reading-meta"></p>
        <h2 id="story-reading-title" class="story-reading-title"></h2>
        <article id="story-content" class="story-content"></article>
        <section class="story-used-words" aria-labelledby="story-used-title"><h3 id="story-used-title">사용 단어</h3><div id="story-used-list"></div></section>
        <div class="story-reading-actions"><button id="story-save" class="story-primary-button" type="button">이야기 저장</button><button id="story-regenerate" class="story-secondary-button" type="button">다시 생성</button></div>
        <p id="story-save-status" class="story-generation-status" role="status" aria-live="polite"></p>
      </section>
    </section>
    <dialog id="story-word-detail" class="story-word-detail" aria-labelledby="story-word-detail-title">
      <button id="story-word-detail-close" class="dialog-close" type="button" aria-label="닫기">×</button>
      <h2 id="story-word-detail-title"></h2>
      <p id="story-word-detail-meaning" class="story-word-detail-meaning"></p>
      <p id="story-word-detail-category" class="story-word-detail-category"></p>
      <p id="story-word-detail-extra" class="story-word-detail-category"></p>
      <div id="story-word-detail-examples" class="story-word-detail-examples"></div>
      <button id="story-word-detail-speak" class="story-secondary-button" type="button">🔊 발음 듣기</button>
    </dialog>
    <section id="settings-view" class="settings-view" aria-labelledby="settings-title" hidden>
      <h1 id="settings-title">설정</h1>
      <section class="settings-group" aria-labelledby="study-settings-title"><h2 id="study-settings-title">단어 학습</h2>
        <label class="setting-row"><span><strong>단어 자동 재생</strong><small>학습을 시작하거나 다음 단어로 넘어갈 때 발음을 재생해요.</small></span><input id="setting-auto-play" type="checkbox" role="switch"></label>
        <label class="setting-row"><span><strong>예시 자동 보기</strong><small>단어 카드에서 예문을 자동으로 펼쳐요.</small></span><input id="setting-auto-examples" type="checkbox" role="switch"></label>
      </section>
      <section class="settings-group" aria-labelledby="quiz-settings-title"><h2 id="quiz-settings-title">퀴즈 문제 수</h2>
        <label class="setting-row"><span><strong>뜻 고르기</strong></span><select data-quiz-count="ko" aria-label="뜻 고르기 문제 수"></select></label>
        <label class="setting-row"><span><strong>단어 고르기</strong></span><select data-quiz-count="en" aria-label="단어 고르기 문제 수"></select></label>
        <label class="setting-row"><span><strong>듣기 퀴즈</strong></span><select data-quiz-count="listen" aria-label="듣기 퀴즈 문제 수"></select></label>
        <label class="setting-row"><span><strong>말하기 퀴즈</strong></span><select data-quiz-count="speak" aria-label="말하기 퀴즈 문제 수"></select></label>
        <label class="setting-row"><span><strong>철자 완성</strong></span><select data-quiz-count="spell" aria-label="철자 완성 문제 수"></select></label>
      </section>
      <section class="settings-group reset-group" aria-labelledby="reset-settings-title"><h2 id="reset-settings-title">학습 데이터 초기화</h2>
        <p class="settings-description">초기화할 항목을 선택하면 먼저 확인 메시지가 표시돼요.</p>
        <button class="reset-button" data-reset="marks" type="button">단어 학습 데이터 초기화</button>
        <button class="reset-button" data-reset="daily" type="button">오늘의 단어 학습 초기화</button>
        <button class="reset-button" data-reset="quiz" type="button">퀴즈 이력 초기화</button>
        <button class="reset-button reset-all" data-reset="all" type="button">전체 데이터 초기화</button>
      </section>
    </section>
    <section id="study" class="study" aria-labelledby="page-title" hidden>
      <div class="intro">
        <button id="back-categories" class="back-button" type="button"><span aria-hidden="true">←</span> 학습 메뉴</button>
        <h1 id="page-title">단어를 하나씩 익혀봐요</h1>
        <p class="subtitle">석현아, 오늘의 단어 학습 파이팅~~</p>
      </div>
      <div class="progress-row">
        <span id="counter" class="counter">불러오는 중</span>
        <span id="category" class="category"></span>
      </div>
      <div id="flashcard-shell" class="flashcard-shell">
        <button id="flashcard" class="flashcard" type="button" aria-expanded="false" aria-label="단어 카드. 눌러서 뜻 보기">
          <span class="flashcard-inner">
            <span class="flashcard-face flashcard-front">
              <span class="card-top"><span class="card-dot"></span><span id="card-hint">터치해서 뜻 보기</span><span id="importance-badge" class="importance-badge" hidden></span></span>
              <span class="card-content"><span id="word" class="word">잠시만요</span></span>
            </span>
            <span class="flashcard-face flashcard-back" aria-hidden="true">
              <span id="back-word" class="back-word"></span>
              <span id="meaning" class="meaning" hidden></span>
              <span class="back-hint">터치해서 단어 보기</span>
            </span>
          </span>
        </button>
        <section id="examples-panel" class="examples-panel" aria-label="단어 예시" hidden>
          <div class="examples-heading"><span>예문</span><span id="examples-count"></span></div>
          <ol id="examples-list" class="examples-list"></ol>
        </section>
      </div>
      <div class="study-tools">
        <button id="speak" class="tool-button" type="button" aria-label="단어 발음 듣기"><span aria-hidden="true">◖)))</span> 발음 듣기</button>
        <button id="examples-toggle" class="tool-button" type="button" aria-expanded="false" aria-controls="examples-panel"><span aria-hidden="true">☰</span> 예시 보기</button>
      </div>
      <p id="speech-feedback" class="speech-feedback" aria-live="polite"></p>
      <div id="mark-controls" class="mark-controls" aria-label="학습 결과 표시">
        <button class="mark-button mark-hard" data-mark="hard" type="button"><span class="mark-symbol" aria-hidden="true">⚡</span><span>어려움</span><small>10분 후</small></button>
        <button class="mark-button mark-good" data-mark="good" type="button"><span class="mark-symbol" aria-hidden="true">✓</span><span>좋음</span><small>1일 후</small></button>
        <button class="mark-button mark-perfect" data-mark="perfect" type="button"><span class="mark-symbol" aria-hidden="true">✦</span><span>완벽</span><small>다시 안 나옴</small></button>
      </div>
      <section id="empty-state" class="empty-state" hidden>
        <span class="empty-symbol" aria-hidden="true">✦</span>
        <h2 id="empty-title"></h2>
        <p id="empty-message"></p>
      </section>
    </section>
    <section id="quiz-view" class="quiz-view" aria-labelledby="quiz-title" hidden>
      <button id="quiz-home" class="back-button" type="button"><span aria-hidden="true">←</span> 메인 메뉴</button>
      <div id="quiz-play">
        <p class="eyebrow">랜덤 객관식 퀴즈</p>
        <h1 id="quiz-title"></h1>
      <div class="quiz-progress"><span id="quiz-counter"></span><span id="quiz-total"></span></div>
        <p id="quiz-instruction" class="quiz-instruction"></p>
        <div class="quiz-question-card"><p id="quiz-question" class="quiz-question"></p></div>
        <div id="quiz-options" class="quiz-options" role="group" aria-label="답 보기"></div>
        <p id="quiz-feedback" class="quiz-feedback" aria-live="polite">보기를 선택하세요.</p>
        <button id="quiz-next" class="quiz-next" type="button" disabled>다음 문제</button>
      </div>
      <div id="quiz-result" class="quiz-result" hidden>
        <h1>퀴즈 결과</h1>
        <p id="quiz-score" class="quiz-score"></p>
        <p id="quiz-result-message" class="quiz-result-message"></p>
        <p id="quiz-xp-result" class="quiz-xp-result" aria-live="polite"></p>
        <div id="quiz-review" class="quiz-review"></div>
        <div class="quiz-result-actions">
          <button id="quiz-retry" class="quiz-next" type="button">같은 유형 다시 풀기</button>
          <button id="quiz-result-home" class="quiz-home-button" type="button">메인 메뉴</button>
        </div>
      </div>
    </section>
    <footer class="footer"><span class="footer-icon">♡</span> 엄마 아빠는 석현이를 너무나도 사랑해 ♡</footer>
    <nav class="bottom-nav" aria-label="주요 메뉴">
      <button id="nav-home" class="nav-item is-active" type="button" aria-current="page"><span aria-hidden="true">⌂</span>홈</button>
      <button id="nav-settings" class="nav-item" type="button"><span aria-hidden="true">⚙</span>설정</button>
    </nav>
    <p id="status" class="sr-only" aria-live="polite"></p>
  </main>
`

const flashcard = document.querySelector<HTMLButtonElement>('#flashcard')!
const wordEl = document.querySelector<HTMLSpanElement>('#word')!
const backWordEl = document.querySelector<HTMLSpanElement>('#back-word')!
const meaningEl = document.querySelector<HTMLSpanElement>('#meaning')!
const counterEl = document.querySelector<HTMLSpanElement>('#counter')!
const categoryEl = document.querySelector<HTMLSpanElement>('#category')!
const hintEl = document.querySelector<HTMLSpanElement>('#card-hint')!
const statusEl = document.querySelector<HTMLParagraphElement>('#status')!
const speakButton = document.querySelector<HTMLButtonElement>('#speak')!
const speechFeedback = document.querySelector<HTMLParagraphElement>('#speech-feedback')!
const examplesToggle = document.querySelector<HTMLButtonElement>('#examples-toggle')!
const examplesPanel = document.querySelector<HTMLElement>('#examples-panel')!
const examplesList = document.querySelector<HTMLOListElement>('#examples-list')!
const examplesCount = document.querySelector<HTMLSpanElement>('#examples-count')!
const importanceBadge = document.querySelector<HTMLSpanElement>('#importance-badge')!
const markControls = document.querySelector<HTMLDivElement>('#mark-controls')!
const markButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-mark]')]
const emptyState = document.querySelector<HTMLElement>('#empty-state')!
const emptyTitle = document.querySelector<HTMLHeadingElement>('#empty-title')!
const emptyMessage = document.querySelector<HTMLParagraphElement>('#empty-message')!
const progressRow = document.querySelector<HTMLElement>('.progress-row')!
const dadNote = document.querySelector<HTMLDialogElement>('#dad-note')!
const dadNoteTrigger = document.querySelector<HTMLButtonElement>('#dad-note-trigger')!
const dadNoteClose = document.querySelector<HTMLButtonElement>('#dad-note-close')!
const categoryView = document.querySelector<HTMLElement>('#category-view')!
const categoryGrid = document.querySelector<HTMLDivElement>('#category-grid')!
const calendarPanel = document.querySelector<HTMLElement>('#calendar-panel')!
const calendarGrid = document.querySelector<HTMLDivElement>('#calendar-grid')!
const calendarTitle = document.querySelector<HTMLHeadingElement>('#calendar-title')!
const categoryPicker = document.querySelector<HTMLElement>('#category-picker')!
const pickerTitle = document.querySelector<HTMLHeadingElement>('#picker-title')!
const quizLauncher = document.querySelector<HTMLElement>('.quiz-launcher')!
const menuSubview = document.querySelector<HTMLElement>('#menu-subview')!
const goalCount = document.querySelector<HTMLSpanElement>('#goal-count')!
const goalFill = document.querySelector<HTMLSpanElement>('#goal-fill')!
const goalTrack = document.querySelector<HTMLElement>('.goal-track')!
const goalCaption = document.querySelector<HTMLParagraphElement>('#goal-caption')!
const dailyMissions = document.querySelector<HTMLElement>('#daily-missions')!
const levelTrigger = document.querySelector<HTMLButtonElement>('#level-trigger')!
const levelDialog = document.querySelector<HTMLDialogElement>('#level-dialog')!
const levelTriggerTitle = document.querySelector<HTMLElement>('#level-trigger-title')!
const levelTriggerXp = document.querySelector<HTMLElement>('#level-trigger-xp')!
const levelTriggerFill = document.querySelector<HTMLElement>('#level-trigger-fill')!
const levelDialogTitle = document.querySelector<HTMLHeadingElement>('#level-dialog-title')!
const levelDialogTotal = document.querySelector<HTMLElement>('#level-dialog-total')!
const levelDialogFill = document.querySelector<HTMLElement>('#level-dialog-fill')!
const levelDialogProgress = document.querySelector<HTMLElement>('#level-dialog-progress')!
const headerDino = document.querySelector<HTMLImageElement>('#header-dino')!
const levelDialogDino = document.querySelector<HTMLImageElement>('#level-dialog-dino')!
const studyView = document.querySelector<HTMLElement>('#study')!
const quizView = document.querySelector<HTMLElement>('#quiz-view')!
const startKoreanQuizButton = document.querySelector<HTMLButtonElement>('#start-korean-quiz')!
const startEnglishQuizButton = document.querySelector<HTMLButtonElement>('#start-english-quiz')!
const startListenQuizButton = document.querySelector<HTMLButtonElement>('#start-listen-quiz')!
const startSpeakQuizButton = document.querySelector<HTMLButtonElement>('#start-speak-quiz')!
const startSpellQuizButton = document.querySelector<HTMLButtonElement>('#start-spell-quiz')!
const quizHomeButton = document.querySelector<HTMLButtonElement>('#quiz-home')!
const quizResultHomeButton = document.querySelector<HTMLButtonElement>('#quiz-result-home')!
const quizRetryButton = document.querySelector<HTMLButtonElement>('#quiz-retry')!
const quizPlay = document.querySelector<HTMLDivElement>('#quiz-play')!
const quizResult = document.querySelector<HTMLDivElement>('#quiz-result')!
const quizTitle = document.querySelector<HTMLHeadingElement>('#quiz-title')!
const quizCounter = document.querySelector<HTMLSpanElement>('#quiz-counter')!
const quizTotal = document.querySelector<HTMLSpanElement>('#quiz-total')!
const quizInstruction = document.querySelector<HTMLParagraphElement>('#quiz-instruction')!
const quizQuestionEl = document.querySelector<HTMLParagraphElement>('#quiz-question')!
const quizOptionsEl = document.querySelector<HTMLDivElement>('#quiz-options')!
const quizFeedback = document.querySelector<HTMLParagraphElement>('#quiz-feedback')!
const quizNextButton = document.querySelector<HTMLButtonElement>('#quiz-next')!
const quizScore = document.querySelector<HTMLParagraphElement>('#quiz-score')!
const quizResultMessage = document.querySelector<HTMLParagraphElement>('#quiz-result-message')!
const quizXpResult = document.querySelector<HTMLParagraphElement>('#quiz-xp-result')!
const quizReview = document.querySelector<HTMLDivElement>('#quiz-review')!
const learningDashboard = document.querySelector<HTMLElement>('#learning-dashboard')!
const learnedTotal = document.querySelector<HTMLElement>('#learned-total')!
const quizSummaryValue = document.querySelector<HTMLElement>('#quiz-summary-value')!
const weeklyChart = document.querySelector<HTMLDivElement>('#weekly-chart')!
const dailyHistory = document.querySelector<HTMLElement>('#daily-history')!
const dailyHistoryList = document.querySelector<HTMLDivElement>('#daily-history-list')!
const quizHistoryPanel = document.querySelector<HTMLElement>('#quiz-history')!
const quizHistoryList = document.querySelector<HTMLDivElement>('#recent-quiz-history')!
const dashboardRecentQuizzes = document.querySelector<HTMLDivElement>('#dashboard-recent-quizzes')!
dashboardRecentQuizzes.setAttribute('role', 'button')
dashboardRecentQuizzes.tabIndex = 0
const learnedSummaryToggle = document.querySelector<HTMLButtonElement>('#learned-summary-toggle')!
const quizSummaryToggle = document.querySelector<HTMLButtonElement>('#quiz-summary-toggle')!
const flashcardShell = document.querySelector<HTMLDivElement>('#flashcard-shell')!
const pageTitle = document.querySelector<HTMLHeadingElement>('#page-title')!
const backCategoriesButton = document.querySelector<HTMLButtonElement>('#back-categories')!
const cardContent = document.querySelector<HTMLElement>('.card-content')!
const reviewSubtiles = document.querySelector<HTMLElement>('#review-subtiles')!
const storyView = document.querySelector<HTMLElement>('#story-view')!
const storyTabs = document.querySelector<HTMLElement>('#story-tabs')!
const storyTabCreate = document.querySelector<HTMLButtonElement>('#story-tab-create')!
const storyTabList = document.querySelector<HTMLButtonElement>('#story-tab-list')!
const storyProviderStatus = document.querySelector<HTMLParagraphElement>('#story-provider-status')!
const storyCreatePanel = document.querySelector<HTMLElement>('#story-create-panel')!
const storyListPanel = document.querySelector<HTMLElement>('#story-list-panel')!
const storyReadingPanel = document.querySelector<HTMLElement>('#story-reading-panel')!
const storyWordSearch = document.querySelector<HTMLInputElement>('#story-word-search')!
const storyCategoryFilter = document.querySelector<HTMLSelectElement>('#story-category-filter')!
const storyWordList = document.querySelector<HTMLDivElement>('#story-word-list')!
const storyLoadMore = document.querySelector<HTMLButtonElement>('#story-load-more')!
const storySelectedCount = document.querySelector<HTMLElement>('#story-selected-count')!
const storySelectedWords = document.querySelector<HTMLDivElement>('#story-selected-words')!
const storySelectionHint = document.querySelector<HTMLParagraphElement>('#story-selection-hint')!
const storyGenre = document.querySelector<HTMLSelectElement>('#story-genre')!
const storyDifficulty = document.querySelector<HTMLSelectElement>('#story-difficulty')!
const storyLength = document.querySelector<HTMLSelectElement>('#story-length')!
const storyLanguage = document.querySelector<HTMLSelectElement>('#story-language')!
const storyGenerateButton = document.querySelector<HTMLButtonElement>('#story-generate')!
const storyGenerationStatus = document.querySelector<HTMLParagraphElement>('#story-generation-status')!
const storyRetryButton = document.querySelector<HTMLButtonElement>('#story-retry')!
const storyListSearch = document.querySelector<HTMLInputElement>('#story-list-search')!
const storyList = document.querySelector<HTMLDivElement>('#story-list')!
const storyListStatus = document.querySelector<HTMLParagraphElement>('#story-list-status')!
const storyReadingMeta = document.querySelector<HTMLParagraphElement>('#story-reading-meta')!
const storyReadingTitle = document.querySelector<HTMLHeadingElement>('#story-reading-title')!
const storyContent = document.querySelector<HTMLElement>('#story-content')!
const storyUsedList = document.querySelector<HTMLDivElement>('#story-used-list')!
const storySaveButton = document.querySelector<HTMLButtonElement>('#story-save')!
const storySaveStatus = document.querySelector<HTMLParagraphElement>('#story-save-status')!
const storyWordDetail = document.querySelector<HTMLDialogElement>('#story-word-detail')!
const storyWordDetailTitle = document.querySelector<HTMLHeadingElement>('#story-word-detail-title')!
const storyWordDetailMeaning = document.querySelector<HTMLParagraphElement>('#story-word-detail-meaning')!
const storyWordDetailCategory = document.querySelector<HTMLParagraphElement>('#story-word-detail-category')!
const storyWordDetailExtra = document.querySelector<HTMLParagraphElement>('#story-word-detail-extra')!
const storyWordDetailExamples = document.querySelector<HTMLDivElement>('#story-word-detail-examples')!
const storyWordDetailSpeak = document.querySelector<HTMLButtonElement>('#story-word-detail-speak')!
const wordMeasureCanvas = document.createElement('canvas')

let words: Word[] = []
let wordsById = new Map<number, Word>()
let savedStories = loadStories()
let selectedStoryWordIds = new Set<number>()
let storyWordLimit = 80
let storyGenerating = false
let storyAbortController: AbortController | null = null
let currentStory: StoredStory | null = null
let currentStoryReturn: 'create' | 'list' = 'create'
let currentDetailWord: Word | null = null
const storyGenerationService = new StoryGenerationService()
let categories: string[] = []
let wordsByCategory = new Map<string, Word[]>()
let dataVersion = ''
let currentCategory: string | null = null
let currentIndex = 0
let revealed = false
let examplesVisible = false
let marks = new Map<number, LearningRecord>()
let studyDeck: StudyCard[] = []
let scheduledReviewIds = new Set<number>()
let quizMode: QuizMode | null = null
let quizQuestions: QuizQuestion[] = []
let quizAnswers: Array<number | null> = []
let quizSpellResponses: string[][] = []
let quizSpeechAttempts: number[] = []
let quizSpeechRecognitions: string[] = []
let quizSpeechMessages: string[] = []
let activeSpeechRecognition: SpeechRecognitionLike | null = null
let quizIndex = 0
let quizComplete = false
let quizResultRecorded = false
let quizXpAwarded = false
let chooserMode: 'all' | 'review' | 'weak' = 'all'
let selectedStudyDate = new Date()
let listenAutoPlayedIndex = -1
let exampleTranslations = loadExampleTranslations()
let settings = loadSettings()
let gameState = loadGameState()

function loadSettings(): AppSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<AppSettings>
    return {
      autoPlayWord: typeof saved.autoPlayWord === 'boolean' ? saved.autoPlayWord : DEFAULT_SETTINGS.autoPlayWord,
      autoShowExamples: typeof saved.autoShowExamples === 'boolean' ? saved.autoShowExamples : DEFAULT_SETTINGS.autoShowExamples,
      quizCounts: Object.fromEntries((['ko', 'en', 'listen', 'speak', 'spell'] as QuizMode[]).map((mode) => {
        const value = saved.quizCounts?.[mode]
        return [mode, Number.isInteger(value) && value! >= 5 && value! <= 30 ? value : DEFAULT_SETTINGS.quizCounts[mode]]
      })) as Record<QuizMode, number>,
    }
  } catch { return { ...DEFAULT_SETTINGS, quizCounts: { ...DEFAULT_SETTINGS.quizCounts } } }
}

function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)) } catch { statusEl.textContent = '설정을 저장하지 못했습니다.' }
}

function loadGameState(): GameState {
  try {
    const saved = JSON.parse(localStorage.getItem(GAME_STATE_KEY) ?? '{}') as Partial<GameState>
    return {
      totalXp: Number.isFinite(saved.totalXp) ? Math.max(0, Math.floor(saved.totalXp!)) : 0,
      attendanceDays: Array.isArray(saved.attendanceDays) ? saved.attendanceDays.filter((day): day is string => typeof day === 'string') : [],
      wordMissionDays: Array.isArray(saved.wordMissionDays) ? saved.wordMissionDays.filter((day): day is string => typeof day === 'string') : [],
      quizMissionDays: Array.isArray(saved.quizMissionDays) ? saved.quizMissionDays.filter((day): day is string => typeof day === 'string') : [],
      quizAnswersByDay: saved.quizAnswersByDay && typeof saved.quizAnswersByDay === 'object' ? saved.quizAnswersByDay : {},
    }
  } catch { return { totalXp: 0, attendanceDays: [], wordMissionDays: [], quizMissionDays: [], quizAnswersByDay: {} } }
}

function saveGameState() {
  try { localStorage.setItem(GAME_STATE_KEY, JSON.stringify(gameState)) } catch { statusEl.textContent = '경험치 정보를 저장하지 못했습니다.' }
}

function levelInfo() {
  let level = 1
  let progressXp = gameState.totalXp
  let nextLevelXp = level * 50
  while (progressXp >= nextLevelXp) { progressXp -= nextLevelXp; level += 1; nextLevelXp = level * 50 }
  return { level, progressXp, nextLevelXp }
}

function levelTitle(level: number) {
  if (level >= 20) return '마스터'
  if (level >= 11) return '숙련'
  if (level >= 6) return '견습'
  return '초보'
}

function levelImage(level: number) {
  if (level >= 20) return DINO_STAGE_IMAGES.master
  if (level >= 11) return DINO_STAGE_IMAGES.skilled
  if (level >= 6) return DINO_STAGE_IMAGES.apprentice
  return DINO_STAGE_IMAGES.novice
}

function renderGameProfile() {
  const { level, progressXp, nextLevelXp } = levelInfo()
  const title = levelTitle(level)
  const image = levelImage(level)
  levelTriggerTitle.textContent = `Lv. ${level} ${title}`
  levelTriggerXp.textContent = `${progressXp} / ${nextLevelXp} XP`
  levelTriggerFill.style.width = `${Math.min(100, progressXp / nextLevelXp * 100)}%`
  levelDialogTitle.textContent = `레벨 ${level} · ${title}`
  levelDialogTotal.textContent = `누적 경험치 ${gameState.totalXp} XP`
  levelDialogFill.style.width = `${Math.min(100, progressXp / nextLevelXp * 100)}%`
  levelDialogProgress.textContent = `다음 레벨까지 ${nextLevelXp - progressXp} XP (${progressXp} / ${nextLevelXp})`
  const progressBar = levelDialogFill.parentElement!
  progressBar.setAttribute('aria-valuemin', '0'); progressBar.setAttribute('aria-valuemax', String(nextLevelXp)); progressBar.setAttribute('aria-valuenow', String(progressXp))
  headerDino.src = image; headerDino.onerror = () => { headerDino.src = BASE_DINO_IMAGE }
  levelDialogDino.src = image; levelDialogDino.onerror = () => { levelDialogDino.src = BASE_DINO_IMAGE }
}

function awardXp(amount: number): number {
  const previousXp = gameState.totalXp
  gameState.totalXp = Math.max(0, gameState.totalXp + amount)
  saveGameState()
  renderGameProfile()
  return gameState.totalXp - previousXp
}

function claimDailyMission(mission: 'attendanceDays' | 'wordMissionDays' | 'quizMissionDays', xp: number) {
  const today = localDateKey()
  if (gameState[mission].includes(today)) return false
  gameState[mission].push(today)
  awardXp(xp)
  saveGameState()
  renderMissions()
  return true
}

function renderMissions() {
  const today = localDateKey()
  const missions = [
    { key: 'attendanceDays', title: '출석하기', xp: 5, done: gameState.attendanceDays.includes(today) },
    { key: 'wordMissionDays', title: '단어 20개 학습하기', xp: 20, done: gameState.wordMissionDays.includes(today) },
    { key: 'quizMissionDays', title: '퀴즈 20문제 풀기', xp: 20, done: gameState.quizMissionDays.includes(today) },
  ]
  dailyMissions.replaceChildren(...missions.map((mission) => {
    const row = document.createElement('div')
    row.className = `mission-row${mission.done ? ' is-complete' : ''}`
    const icon = document.createElement('span'); icon.className = 'mission-check'; icon.textContent = mission.done ? '✓' : '○'
    const title = document.createElement('span'); title.className = 'mission-title'; title.textContent = mission.title
    const reward = document.createElement('strong'); reward.className = 'mission-reward'; reward.textContent = `+${mission.xp} XP`
    row.append(icon, title, reward)
    return row
  }))
}

function renderSettings() {
  document.querySelector<HTMLInputElement>('#setting-auto-play')!.checked = settings.autoPlayWord
  document.querySelector<HTMLInputElement>('#setting-auto-examples')!.checked = settings.autoShowExamples
  for (const select of document.querySelectorAll<HTMLSelectElement>('[data-quiz-count]')) {
    const mode = select.dataset.quizCount as QuizMode
    select.replaceChildren(...[5, 10, 15, 20, 25, 30].map((count) => {
      const option = document.createElement('option')
      option.value = String(count); option.textContent = `${count}문제`; option.selected = settings.quizCounts[mode] === count
      return option
    }))
  }
}

const storyGenreLabels: Record<StoryGenre, string> = { fantasy: '판타지', adventure: '모험', mystery: '미스터리', daily: '일상', scifi: 'SF' }
const storyDifficultyLabels: Record<StoryDifficulty, string> = { easy: '쉬움', normal: '보통', hard: '어려움' }
const storyLengthLabels: Record<StoryLength, string> = { short: '짧게', normal: '보통', long: '길게' }

function setStoryProviderNotice() {
  storyProviderStatus.textContent = storyApiConfigured
    ? 'AI 생성 서버 주소가 설정되어 있어요. 비밀 키는 서버에서 관리해야 합니다.'
    : '현재 앱에는 안전한 AI 생성 서버가 연결되어 있지 않습니다. 서버 연결 전까지 실제 이야기는 생성되지 않아요.'
}

function populateStoryCategories() {
  storyCategoryFilter.replaceChildren(new Option('전체 분류', 'all'))
  categories.forEach((category) => storyCategoryFilter.add(new Option(`${category}번 분류`, category)))
}

function renderStoryWordList(resetLimit = true) {
  if (resetLimit) storyWordLimit = 80
  const query = storyWordSearch.value.trim().toLocaleLowerCase()
  const category = storyCategoryFilter.value
  const filtered = words.filter((word) => {
    if (category !== 'all' && word.category?.trim() !== category) return false
    return !query || word.word.toLocaleLowerCase().includes(query) || word.meaning.toLocaleLowerCase().includes(query)
  })
  const shown = filtered.slice(0, storyWordLimit)
  if (!shown.length) {
    const empty = document.createElement('p'); empty.className = 'story-empty'; empty.textContent = '검색 결과가 없어요.'
    storyWordList.replaceChildren(empty)
  } else {
    storyWordList.replaceChildren(...shown.map((word) => {
      const selected = selectedStoryWordIds.has(word.id)
      const button = document.createElement('button')
      button.className = `story-word-option${selected ? ' is-selected' : ''}`
      button.type = 'button'; button.setAttribute('role', 'option'); button.setAttribute('aria-selected', String(selected))
      button.disabled = !selected && selectedStoryWordIds.size >= 15
      const name = document.createElement('strong'); name.textContent = word.word
      const meaning = document.createElement('span'); meaning.textContent = word.meaning
      const categoryLabel = document.createElement('small'); categoryLabel.textContent = word.category ? `${word.category}번` : ''
      button.append(name, meaning, categoryLabel)
      button.addEventListener('click', () => {
        if (selectedStoryWordIds.has(word.id)) selectedStoryWordIds.delete(word.id)
        else if (selectedStoryWordIds.size < 15) selectedStoryWordIds.add(word.id)
        renderSelectedStoryWords(); renderStoryWordList(false)
      })
      return button
    }))
  }
  storyLoadMore.hidden = filtered.length <= storyWordLimit
  renderSelectedStoryWords()
}

function renderSelectedStoryWords() {
  const selected = [...selectedStoryWordIds].map((id) => wordsById.get(id)).filter((word): word is Word => Boolean(word))
  storySelectedCount.textContent = `${selected.length} / 15`
  storySelectedWords.replaceChildren(...selected.map((word) => {
    const row = document.createElement('div'); row.className = 'story-selected-word'
    const label = document.createElement('span'); label.textContent = `${word.word} · ${word.meaning}`
    const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = '×'; remove.setAttribute('aria-label', `${word.word} 선택 해제`)
    remove.addEventListener('click', () => { selectedStoryWordIds.delete(word.id); renderSelectedStoryWords(); renderStoryWordList(false) })
    row.append(label, remove)
    return row
  }))
  storySelectionHint.textContent = selected.length < 3
    ? `최소 ${3 - selected.length}개를 더 선택해 주세요. 5~10개가 권장돼요.`
    : selected.length < 5 ? '이야기를 만들 수 있어요. 5~10개 선택을 권장해요.' : '선택한 단어를 이야기에서 사용해요.'
  storyGenerateButton.disabled = storyGenerating || selected.length < 3
}

function showStoryTab(tab: 'create' | 'list') {
  storyTabs.hidden = false
  storyProviderStatus.hidden = tab !== 'create'
  storyCreatePanel.hidden = tab !== 'create'
  storyListPanel.hidden = tab !== 'list'
  storyReadingPanel.hidden = true
  storyTabCreate.classList.toggle('is-active', tab === 'create')
  storyTabList.classList.toggle('is-active', tab === 'list')
  storyTabCreate.setAttribute('aria-selected', String(tab === 'create'))
  storyTabList.setAttribute('aria-selected', String(tab === 'list'))
  if (tab === 'create') { setStoryProviderNotice(); renderStoryWordList() }
  else renderStoryList()
}

function showStoryPage() {
  activeSpeechRecognition?.abort()
  activeSpeechRecognition = null
  categoryView.hidden = true; studyView.hidden = true; quizView.hidden = true
  document.querySelector<HTMLElement>('#settings-view')!.hidden = true
  storyView.hidden = false
  document.querySelector<HTMLButtonElement>('#nav-home')!.classList.add('is-active')
  document.querySelector<HTMLButtonElement>('#nav-home')!.setAttribute('aria-current', 'page')
  document.querySelector<HTMLButtonElement>('#nav-settings')!.classList.remove('is-active')
  document.querySelector<HTMLButtonElement>('#nav-settings')!.removeAttribute('aria-current')
  populateStoryCategories()
  showStoryTab('create')
}

function storyRequestFromForm(): StoryGenerationRequest {
  const selected = [...selectedStoryWordIds].map((id) => wordsById.get(id)).filter((word): word is Word => Boolean(word))
  if (selected.length < 3) throw new Error('이야기를 만들려면 단어를 최소 3개 선택해 주세요.')
  if (selected.length > 15) throw new Error('단어는 최대 15개까지 선택할 수 있어요.')
  const storyWords: StoryWordInput[] = selected.map((word) => ({ wordId: word.id, word: word.word, ...(word.meaning.trim() ? { meaning: word.meaning } : {}) }))
  return {
    words: storyWords,
    language: storyLanguage.value,
    genre: storyGenre.value as StoryGenre,
    difficulty: storyDifficulty.value as StoryDifficulty,
    length: storyLength.value as StoryLength,
  }
}

async function generateStory() {
  if (storyGenerating) return
  let request: StoryGenerationRequest
  try { request = storyRequestFromForm() } catch (error) {
    storyGenerationStatus.textContent = error instanceof Error ? error.message : '단어 선택을 확인해 주세요.'
    storyRetryButton.hidden = false
    return
  }
  storyGenerating = true
  storyGenerateButton.disabled = true
  storyRetryButton.hidden = true
  storyGenerationStatus.className = 'story-generation-status is-loading'
  storyGenerationStatus.textContent = '이야기를 만들고 있어요…'
  storyAbortController = new AbortController()
  try {
    const generated = await storyGenerationService.generate(request, storyAbortController.signal)
    storyGenerationStatus.className = 'story-generation-status'
    storyGenerationStatus.textContent = '이야기를 완성했어요. 저장하거나 다시 만들 수 있습니다.'
    storyRetryButton.hidden = true
    currentStory = toStoredStory(generated, {
      genre: request.genre, difficulty: request.difficulty, length: request.length, language: request.language,
      selectedWordIds: request.words.map((word) => word.wordId),
    })
    currentStoryReturn = 'create'
    openStoryReader(currentStory, 'create')
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return
    storyGenerationStatus.className = 'story-generation-status is-error'
    storyGenerationStatus.textContent = error instanceof Error ? error.message : '이야기를 생성하지 못했어요. 다시 시도해 주세요.'
    storyRetryButton.hidden = false
  } finally {
    storyGenerating = false
    storyAbortController = null
    renderSelectedStoryWords()
  }
}

function addHighlightedStoryContent(content: string, usedWords: StoryUsedWord[]) {
  const wordIdsByForm = new Map<string, number>()
  usedWords.forEach((item) => {
    if (!item.included) return
    wordIdsByForm.set(normalizeStoryToken(item.originalWord), item.wordId)
    wordIdsByForm.set(normalizeStoryToken(item.usedForm), item.wordId)
  })
  const matcher = /[A-Za-z]+(?:['’\-][A-Za-z]+)*/g
  let previous = 0
  for (const match of content.matchAll(matcher)) {
    const index = match.index ?? 0
    storyContent.append(document.createTextNode(content.slice(previous, index)))
    const token = match[0]
    const wordId = wordIdsByForm.get(normalizeStoryToken(token))
    if (wordId === undefined) storyContent.append(document.createTextNode(token))
    else {
      const button = document.createElement('button'); button.className = 'story-word-highlight'; button.type = 'button'; button.textContent = token
      button.setAttribute('aria-label', `${token} 단어 정보 보기`)
      button.addEventListener('click', () => showStoryWordDetail(wordId))
      storyContent.append(button)
    }
    previous = index + token.length
  }
  storyContent.append(document.createTextNode(content.slice(previous)))
}

function normalizeStoryToken(value: string) {
  return value.toLocaleLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]/g, '')
}

function openStoryReader(story: StoredStory, returnTo: 'create' | 'list') {
  currentStory = story
  currentStoryReturn = returnTo
  storyTabs.hidden = true; storyProviderStatus.hidden = true
  storyCreatePanel.hidden = true; storyListPanel.hidden = true; storyReadingPanel.hidden = false
  storyReadingTitle.textContent = story.title
  storyReadingMeta.textContent = `${storyGenreLabels[story.genre]} · ${storyDifficultyLabels[story.difficulty]} · ${storyLengthLabels[story.length]} · ${story.selectedWordIds.length}개 단어 · ${new Date(story.createdAt).toLocaleDateString('ko-KR')}`
  storyContent.replaceChildren()
  addHighlightedStoryContent(story.content, story.usedWords)
  storyUsedList.replaceChildren(...story.usedWords.map((item) => {
    const word = wordsById.get(item.wordId)
    const button = document.createElement('button'); button.className = 'story-used-word'; button.type = 'button'
    button.textContent = word ? `${item.originalWord} · ${word.meaning}` : item.originalWord
    button.addEventListener('click', () => showStoryWordDetail(item.wordId))
    return button
  }))
  storySaveStatus.textContent = ''
  const isSaved = savedStories.some((item) => item.id === story.id)
  storySaveButton.disabled = isSaved
  storySaveButton.textContent = isSaved ? '저장됨' : '이야기 저장'
}

function showStoryWordDetail(wordId: number) {
  const word = wordsById.get(wordId)
  currentDetailWord = word ?? null
  if (!word) {
    storyWordDetailTitle.textContent = '단어 정보를 찾을 수 없어요.'
    storyWordDetailMeaning.textContent = '현재 단어장에 등록되지 않은 단어입니다.'
    storyWordDetailCategory.textContent = ''
    storyWordDetailExtra.textContent = ''
    storyWordDetailExamples.replaceChildren()
    storyWordDetailSpeak.disabled = true
    storyWordDetail.showModal()
    return
  }
  storyWordDetailTitle.textContent = word.word
  storyWordDetailMeaning.textContent = word.meaning
  storyWordDetailCategory.textContent = word.category ? `${word.category}번 분류` : ''
  const importanceText = word.importance === 1 ? '중요도 A · 중요' : word.importance === 2 ? '중요도 B · 보통' : word.importance === 3 ? '중요도 C · 낮음' : ''
  storyWordDetailExtra.textContent = [importanceText, word.note?.trim()].filter(Boolean).join(' · ')
  storyWordDetailExamples.replaceChildren(...(word.examples ?? []).map((example) => { const item = document.createElement('p'); item.textContent = example; return item }))
  storyWordDetailSpeak.disabled = false
  storyWordDetail.showModal()
}

function saveCurrentStory() {
  if (!currentStory || savedStories.some((item) => item.id === currentStory?.id)) return
  try {
    savedStories = [currentStory, ...savedStories]
    persistStories(savedStories)
    storySaveButton.disabled = true; storySaveButton.textContent = '저장됨'
    storySaveStatus.textContent = '내 이야기 목록에 저장했어요.'
  } catch {
    savedStories = savedStories.filter((item) => item.id !== currentStory?.id)
    storySaveStatus.textContent = '브라우저 저장 공간에 이야기를 저장하지 못했어요.'
  }
}

function renderStoryList() {
  storyListStatus.textContent = ''
  const query = storyListSearch.value.trim().toLocaleLowerCase()
  const results = [...savedStories].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).filter((story) => {
    if (!query) return true
    const wordsText = story.usedWords.flatMap((item) => [item.originalWord, item.usedForm, wordsById.get(item.wordId)?.meaning ?? '']).join(' ').toLocaleLowerCase()
    return story.title.toLocaleLowerCase().includes(query) || wordsText.includes(query)
  })
  if (!results.length) {
    const empty = document.createElement('p'); empty.className = 'story-empty'; empty.textContent = savedStories.length ? '검색 결과가 없어요.' : '아직 저장한 이야기가 없어요.'
    storyList.replaceChildren(empty)
    return
  }
  storyList.replaceChildren(...results.map((story) => {
    const card = document.createElement('article'); card.className = 'story-list-item'
    const open = document.createElement('button'); open.className = 'story-list-open'; open.type = 'button'
    const title = document.createElement('strong'); title.textContent = story.title
    const meta = document.createElement('span'); meta.textContent = `${storyGenreLabels[story.genre]} · ${storyDifficultyLabels[story.difficulty]} · ${new Date(story.createdAt).toLocaleDateString('ko-KR')} · ${story.selectedWordIds.length}개 단어`
    open.append(title, meta); open.addEventListener('click', () => openStoryReader(story, 'list'))
    const remove = document.createElement('button'); remove.className = 'story-delete'; remove.type = 'button'; remove.textContent = '삭제'; remove.setAttribute('aria-label', `${story.title} 삭제`)
    remove.addEventListener('click', () => {
      if (!window.confirm(`“${story.title}” 이야기를 삭제할까요?`)) return
      const next = savedStories.filter((item) => item.id !== story.id)
      try { persistStories(next); savedStories = next; renderStoryList() } catch { storyListStatus.textContent = '이야기를 삭제하지 못했어요.' }
    })
    card.append(open, remove)
    return card
  }))
}

function regenerateCurrentStory() {
  if (!currentStory) return
  selectedStoryWordIds = new Set(currentStory.selectedWordIds)
  storyGenre.value = currentStory.genre; storyDifficulty.value = currentStory.difficulty
  storyLanguage.value = currentStory.language
  storyLength.value = currentStory.length
  storyGenerationStatus.textContent = ''
  showStoryTab('create')
  generateStory()
}

function showSettings() {
  storyAbortController?.abort()
  storyAbortController = null
  storyView.hidden = true
  categoryView.hidden = true; studyView.hidden = true; quizView.hidden = true
  document.querySelector<HTMLElement>('#settings-view')!.hidden = false
  document.querySelector<HTMLButtonElement>('#nav-home')!.classList.remove('is-active')
  document.querySelector<HTMLButtonElement>('#nav-home')!.removeAttribute('aria-current')
  document.querySelector<HTMLButtonElement>('#nav-settings')!.classList.add('is-active')
  document.querySelector<HTMLButtonElement>('#nav-settings')!.setAttribute('aria-current', 'page')
  renderSettings()
}

function showHome() {
  document.querySelector<HTMLElement>('#settings-view')!.hidden = true
  document.querySelector<HTMLButtonElement>('#nav-settings')!.classList.remove('is-active')
  document.querySelector<HTMLButtonElement>('#nav-settings')!.removeAttribute('aria-current')
  document.querySelector<HTMLButtonElement>('#nav-home')!.classList.add('is-active')
  document.querySelector<HTMLButtonElement>('#nav-home')!.setAttribute('aria-current', 'page')
  returnToMenu()
}

function resetData(kind: 'marks' | 'daily' | 'quiz' | 'all') {
  const labels = { marks: '단어 학습 데이터(어려움/좋음/완벽 표시)', daily: '오늘의 단어 학습 기록', quiz: '퀴즈 이력', all: '단어 학습 데이터, 오늘의 학습 기록, 퀴즈 이력, 경험치와 저장된 이야기' }
  if (!window.confirm(`${labels[kind]}을(를) 초기화할까요? 이 작업은 되돌릴 수 없습니다.`)) return
  try {
    if (kind === 'marks' || kind === 'all') { localStorage.removeItem(MARKS_KEY); marks.clear(); scheduledReviewIds.clear() }
    if (kind === 'daily' || kind === 'all') {
      for (const key of Object.keys(localStorage)) if (key.startsWith('wordmaster.daily.')) localStorage.removeItem(key)
      localStorage.removeItem(COMPLETED_DAYS_KEY)
    }
    if (kind === 'quiz' || kind === 'all') localStorage.removeItem(QUIZ_HISTORY_KEY)
    if (kind === 'all') {
      gameState = { totalXp: 0, attendanceDays: [], wordMissionDays: [], quizMissionDays: [], quizAnswersByDay: {} }
      localStorage.removeItem(GAME_STATE_KEY)
      savedStories = []
      persistStories(savedStories)
    }
  } catch { statusEl.textContent = '일부 데이터를 초기화하지 못했습니다.' }
  renderDailyGoal(); renderDashboard(); renderCategories(); render()
  renderGameProfile(); renderMissions()
  statusEl.textContent = `${labels[kind]}을(를) 초기화했습니다.`
}

document.querySelector<HTMLButtonElement>('#nav-home')!.addEventListener('click', showHome)
document.querySelector<HTMLButtonElement>('#nav-settings')!.addEventListener('click', showSettings)
document.querySelector<HTMLInputElement>('#setting-auto-play')!.addEventListener('change', (event) => { settings.autoPlayWord = (event.currentTarget as HTMLInputElement).checked; saveSettings() })
document.querySelector<HTMLInputElement>('#setting-auto-examples')!.addEventListener('change', (event) => { settings.autoShowExamples = (event.currentTarget as HTMLInputElement).checked; saveSettings() })
document.querySelectorAll<HTMLSelectElement>('[data-quiz-count]').forEach((select) => select.addEventListener('change', () => { settings.quizCounts[select.dataset.quizCount as QuizMode] = Number(select.value); saveSettings(); updateQuizLaunchLabels() }))
document.querySelectorAll<HTMLButtonElement>('[data-reset]').forEach((button) => button.addEventListener('click', () => resetData(button.dataset.reset as 'marks' | 'daily' | 'quiz' | 'all')))
storyTabCreate.addEventListener('click', () => showStoryTab('create'))
storyTabList.addEventListener('click', () => showStoryTab('list'))
storyWordSearch.addEventListener('input', () => renderStoryWordList())
storyCategoryFilter.addEventListener('change', () => renderStoryWordList())
storyLoadMore.addEventListener('click', () => { storyWordLimit += 80; renderStoryWordList(false) })
storyGenerateButton.addEventListener('click', () => { void generateStory() })
storyRetryButton.addEventListener('click', () => { void generateStory() })
storyListSearch.addEventListener('input', renderStoryList)
storySaveButton.addEventListener('click', saveCurrentStory)
document.querySelector<HTMLButtonElement>('#story-regenerate')!.addEventListener('click', regenerateCurrentStory)
document.querySelector<HTMLButtonElement>('#story-reading-back')!.addEventListener('click', () => showStoryTab(currentStoryReturn))
document.querySelector<HTMLButtonElement>('#story-home')!.addEventListener('click', returnToMenu)
document.querySelector<HTMLButtonElement>('#story-word-detail-close')!.addEventListener('click', () => storyWordDetail.close())
storyWordDetail.addEventListener('click', (event) => { if (event.target === storyWordDetail) storyWordDetail.close() })
storyWordDetailSpeak.addEventListener('click', () => {
  if (currentDetailWord) speakWord(currentDetailWord)
})

function loadExampleTranslations(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(TRANSLATION_CACHE_KEY) ?? '{}') as Record<string, string> } catch { return {} }
}

function localDateKey(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function dailyStudyCount(): number {
  try { return Number(localStorage.getItem(`wordmaster.daily.${localDateKey()}`) ?? 0) || 0 } catch { return 0 }
}

function readDailyCounts(): Array<{ date: string; count: number }> {
  const items: Array<{ date: string; count: number }> = []
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index)
      if (!key?.startsWith('wordmaster.daily.')) continue
      const count = Number(localStorage.getItem(key))
      if (Number.isFinite(count) && count > 0) items.push({ date: key.slice('wordmaster.daily.'.length), count })
    }
  } catch { /* Show the records available in this browser session. */ }
  return items.sort((a, b) => b.date.localeCompare(a.date))
}

function loadQuizHistory(): QuizHistoryEntry[] {
  try {
    const saved = JSON.parse(localStorage.getItem(QUIZ_HISTORY_KEY) ?? '[]')
    return Array.isArray(saved) ? saved.filter((item): item is QuizHistoryEntry =>
      item && ['ko', 'en', 'listen', 'speak', 'spell'].includes(item.mode) && Number.isFinite(item.score) && Number.isFinite(item.total) && typeof item.completedAt === 'string'
    ) : []
  } catch { return [] }
}

function quizModeLabel(mode: QuizMode): string {
  return ({ ko: '뜻 고르기', en: '단어 고르기', listen: '듣기 퀴즈', speak: '말하기 퀴즈', spell: '철자 완성' })[mode]
}

function updateQuizLaunchLabels() {
  const modes: QuizMode[] = ['ko', 'en', 'listen', 'speak', 'spell']
  modes.forEach((mode, index) => {
    const button = [startKoreanQuizButton, startEnglishQuizButton, startListenQuizButton, startSpeakQuizButton, startSpellQuizButton][index]
    let small = button.querySelector('small')
    if (!small) { small = document.createElement('small'); button.append(small) }
    small.textContent = `${settings.quizCounts[mode]}문제`
  })
}

function historyDateLabel(dateKey: string): string {
  const date = new Date(`${dateKey}T12:00:00`)
  return date.toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' })
}

function makeQuizHistoryRow(entry: QuizHistoryEntry): HTMLElement {
  const row = document.createElement('div')
  row.className = 'quiz-history-row'
  const name = document.createElement('strong')
  name.textContent = quizModeLabel(entry.mode)
  const date = document.createElement('span')
  date.textContent = new Date(entry.completedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  const score = document.createElement('b')
  score.textContent = `${entry.score} / ${entry.total}점`
  row.append(name, date, score)
  return row
}

function renderDashboard() {
  learnedTotal.textContent = `${marks.size} / ${words.length}`
  const history = loadQuizHistory()
  const recent = history.slice(0, 3)
  quizSummaryValue.textContent = recent[0] ? `${quizModeLabel(recent[0].mode)} · ${recent[0].score}/${recent[0].total}점` : '아직 기록이 없어요'
  dashboardRecentQuizzes.replaceChildren(...(recent.length ? recent.map(makeQuizHistoryRow) : [Object.assign(document.createElement('p'), { className: 'history-empty', textContent: '아직 푼 퀴즈가 없어요.' })]))
  quizHistoryList.replaceChildren(...(history.length ? history.map(makeQuizHistoryRow) : [Object.assign(document.createElement('p'), { className: 'history-empty', textContent: '아직 푼 퀴즈가 없어요.' })]))

  const daily = readDailyCounts()
  dailyHistoryList.replaceChildren(...(daily.length ? daily.map(({ date, count }) => {
    const row = document.createElement('div'); row.className = 'daily-history-row'
    const dateLabel = document.createElement('span'); dateLabel.textContent = historyDateLabel(date)
    const countLabel = document.createElement('strong'); countLabel.textContent = `${count}개`
    row.append(dateLabel, countLabel); return row
  }) : [Object.assign(document.createElement('p'), { className: 'history-empty', textContent: '아직 학습 기록이 없어요.' })]))

  const today = new Date()
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  const countsByDate = new Map(daily.map((item) => [item.date, item.count]))
  const days = ['월', '화', '수', '목', '금', '토']
  const weekItems = days.map((day, index) => {
    const date = new Date(monday); date.setDate(monday.getDate() + index)
    const key = localDateKey(date)
    return { day, date, key, count: countsByDate.get(key) ?? 0 }
  })
  const maxCount = Math.max(1, ...weekItems.map((item) => item.count))
  weeklyChart.replaceChildren(...weekItems.map((item) => {
    const column = document.createElement('div'); column.className = 'week-column'
    const count = document.createElement('span'); count.className = 'week-count'; count.textContent = String(item.count)
    const track = document.createElement('div'); track.className = 'week-bar-track'
    const bar = document.createElement('span'); bar.className = 'week-bar'; bar.style.height = `${item.count ? Math.max(8, item.count / maxCount * 100) : 3}%`; track.append(bar)
    const label = document.createElement('span'); label.className = 'week-label'; label.textContent = item.day
    const date = document.createElement('small'); date.textContent = String(item.date.getDate())
    column.setAttribute('aria-label', `${item.date.toLocaleDateString('ko-KR')}: ${item.count}개 학습`)
    column.append(count, track, label, date); return column
  }))
}

function recordQuizResult(mode: QuizMode, score: number, total: number) {
  const history = loadQuizHistory()
  history.unshift({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, mode, completedAt: new Date().toISOString(), score, total })
  try { localStorage.setItem(QUIZ_HISTORY_KEY, JSON.stringify(history)) } catch { /* Keep the completed score visible in this session. */ }
}

function renderDailyGoal() {
  const count = Math.min(20, dailyStudyCount())
  goalCount.textContent = `${count} / 20개`
  goalFill.style.width = `${count * 5}%`
  goalTrack.setAttribute('aria-valuenow', String(count))
  goalCaption.textContent = count >= 20 ? '오늘의 학습 목표를 달성했어요! 멋져요.' : `오늘 ${20 - count}개를 더 학습하면 목표를 달성해요.`
  if (count >= 20) claimDailyMission('wordMissionDays', 20)
  renderMissions()
}

function fitWordToCard() {
  if (!wordEl.textContent) return
  wordEl.style.fontSize = ''
  const style = getComputedStyle(wordEl)
  const baseSize = Number.parseFloat(style.fontSize) || 96
  const maxWidth = Math.max(80, cardContent.clientWidth - 8)
  const context = wordMeasureCanvas.getContext('2d')
  if (!context) return
  context.font = `${style.fontWeight} ${baseSize}px ${style.fontFamily}`
  const measured = context.measureText(wordEl.textContent).width
  if (measured <= maxWidth) return
  let fittedSize = baseSize * maxWidth / measured * 0.94
  while (fittedSize > 12) {
    context.font = `${style.fontWeight} ${fittedSize}px ${style.fontFamily}`
    if (context.measureText(wordEl.textContent).width <= maxWidth) break
    fittedSize *= 0.94
  }
  wordEl.style.fontSize = `${Math.max(12, fittedSize)}px`
}

function sectionForDate(date: Date): string {
  const start = new Date(2026, 0, 1)
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const days = Math.floor((target.getTime() - start.getTime()) / 86400000)
  return String(((days % 50) + 50) % 50 + 1)
}

function completedDays(): Set<string> {
  try {
    const saved = JSON.parse(localStorage.getItem(COMPLETED_DAYS_KEY) ?? '[]')
    return new Set(Array.isArray(saved) ? saved.filter((value): value is string => typeof value === 'string') : [])
  } catch { return new Set() }
}

function updateCompletedDay(category: string) {
  const day = localDateKey()
  const sectionWords = wordsByCategory.get(category) ?? []
  if (!sectionWords.length || !sectionWords.every((word) => {
    const date = marks.get(word.id)?.finalStudyDate
    return date && localDateKey(new Date(date)) === day
  })) return
  try {
    const done = completedDays(); done.add(day)
    localStorage.setItem(COMPLETED_DAYS_KEY, JSON.stringify([...done].sort()))
  } catch { /* Calendar completion can be retried on the next mark. */ }
}

function renderCalendar() {
  const now = new Date()
  calendarTitle.textContent = `${now.getFullYear()}년 ${now.getMonth() + 1}월`
  const firstWeekday = new Date(now.getFullYear(), now.getMonth(), 1).getDay()
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
  const cells: HTMLElement[] = Array.from({ length: firstWeekday }, () => {
    const blank = document.createElement('span'); blank.className = 'calendar-blank'; blank.setAttribute('aria-hidden', 'true'); return blank
  })
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(now.getFullYear(), now.getMonth(), day)
    const section = sectionForDate(date)
    const dateKey = localDateKey(date)
    const isToday = day === now.getDate()
    const isComplete = completedDays().has(dateKey)
    const button = document.createElement('button')
    button.type = 'button'; button.className = `calendar-day${isComplete ? ' is-complete' : ''}${isToday ? ' is-today' : ''}`
    button.classList.add(date.getDay() === 0 ? 'is-sunday' : date.getDay() === 6 ? 'is-saturday' : 'weekday')
    button.setAttribute('aria-label', `${now.getMonth() + 1}월 ${day}일${isToday ? ', 오늘' : ''}${isComplete ? ', 학습 완료' : ''}`)
    button.innerHTML = `<span class="calendar-date">${day}</span>${isComplete ? '<span class="calendar-check" aria-hidden="true">✓</span>' : ''}`
    button.addEventListener('click', () => startCategory(section, date))
    cells.push(button)
  }
  calendarGrid.replaceChildren(...cells)
}

function startCategory(category: string, studyDate = new Date()) {
  currentCategory = category
  selectedStudyDate = studyDate
  currentIndex = 0
  const source = wordsByCategory.get(category) ?? []
  if (chooserMode === 'weak') studyDeck = source.filter((word) => marks.get(word.id)?.mark === 'hard').map((word) => ({ word, review: true }))
  else if (chooserMode === 'review') studyDeck = source.filter((word) => { const mark = marks.get(word.id); return Boolean(mark && mark.mark !== 'perfect' && isDue(mark)) }).map((word) => ({ word, review: true }))
  else studyDeck = buildStudyDeck(category)
  scheduledReviewIds = new Set(studyDeck.map((item) => item.word.id))
  revealed = false; examplesVisible = false; categoryView.hidden = true; studyView.hidden = false
  render(); saveState()
  const firstCard = studyDeck[0]
  if (firstCard && settings.autoShowExamples) { examplesVisible = true; render() }
  if (firstCard && settings.autoPlayWord) speakWord(firstCard.word)
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: dataVersion, category: currentCategory, index: currentIndex } satisfies SavedState))
  } catch {
    statusEl.textContent = '브라우저 저장 공간을 사용할 수 없습니다.'
  }
}

function saveWordCache() {
  try {
    localStorage.setItem(WORD_CACHE_KEY, JSON.stringify({ version: dataVersion, words } satisfies CachedWords))
  } catch {
    // The app can still use the published words.json if the browser cache is full.
  }
}

function saveMarks() {
  try {
    const records = [...marks.values()]
      .sort((a, b) => a.uid - b.uid)
      .map((record) => ({ UID: record.uid, 마크: MARK_LABELS[record.mark], '최종 학습 일자': record.finalStudyDate }))
    localStorage.setItem(MARKS_KEY, JSON.stringify(records))
  } catch {
    statusEl.textContent = '학습 기록을 브라우저에 저장하지 못했습니다.'
  }
}

function parseMark(label: unknown): Mark | null {
  if (label === '다시') return 'hard'
  if (label === '어려움') return 'hard'
  if (label === '좋음') return 'good'
  if (label === '완벽') return 'perfect'
  return null
}

function loadMarks() {
  try {
    const parsed = JSON.parse(localStorage.getItem(MARKS_KEY) ?? '[]') as Array<{ UID: number; 마크: string; '최종 학습 일자': string }>
    marks = new Map(parsed.flatMap((item) => {
      const mark = parseMark(item.마크)
      if (!Number.isInteger(item.UID) || !mark || Number.isNaN(Date.parse(item['최종 학습 일자']))) return []
      return [[item.UID, { uid: item.UID, mark, finalStudyDate: item['최종 학습 일자'] }]]
    }))
  } catch {
    marks = new Map()
  }
}

function getCurrentWords(): Word[] {
  return currentCategory ? wordsByCategory.get(currentCategory) ?? [] : []
}

function isDue(record: LearningRecord, now = Date.now()): boolean {
  const delay = REVIEW_DELAYS[record.mark]
  return Number.isFinite(delay) && Date.parse(record.finalStudyDate) + delay <= now
}

function getAvailableCount(category: string): number {
  const now = Date.now()
  return (wordsByCategory.get(category) ?? []).filter((word) => {
    const record = marks.get(word.id)
    return !record || (record.mark !== 'perfect' && isDue(record, now))
  }).length
}

function buildStudyDeck(category: string): StudyCard[] {
  const base = wordsByCategory.get(category) ?? []
  const fresh = base.filter((word) => !marks.has(word.id)).map((word) => ({ word, review: false }))
  const due = base
    .filter((word) => {
      const record = marks.get(word.id)
      return Boolean(record && record.mark !== 'perfect' && isDue(record))
    })
    .map((word) => ({ word, review: true }))

  for (const reviewCard of due.sort(() => Math.random() - 0.5)) {
    const slots = fresh.map((_, index) => index + 1).filter((index) => !fresh[index - 1]?.review && !fresh[index]?.review)
    const insertAt = slots.length > 0 ? slots[Math.floor(Math.random() * slots.length)] : fresh.length
    fresh.splice(insertAt, 0, reviewCard)
  }
  scheduledReviewIds = new Set(due.map((item) => item.word.id))
  return fresh
}

function insertNewlyDueReviews() {
  const categoryWords = getCurrentWords()
  const due = categoryWords.filter((word) => {
    const record = marks.get(word.id)
    return Boolean(record && record.mark !== 'perfect' && isDue(record) && !scheduledReviewIds.has(word.id))
  })
  for (const word of due.sort(() => Math.random() - 0.5)) {
    const minOffset = Math.min(2, studyDeck.length - currentIndex)
    const maxOffset = Math.min(5, studyDeck.length - currentIndex)
    const offset = minOffset + Math.floor(Math.random() * Math.max(1, maxOffset - minOffset + 1))
    const insertAt = Math.min(currentIndex + offset, studyDeck.length)
    studyDeck.splice(insertAt, 0, { word, review: true })
    scheduledReviewIds.add(word.id)
  }
}

function formatNextReview(category: string): string {
  const next = (wordsByCategory.get(category) ?? [])
    .map((word) => marks.get(word.id))
    .filter((record): record is LearningRecord => Boolean(record && record.mark !== 'perfect'))
    .map((record) => Date.parse(record.finalStudyDate) + REVIEW_DELAYS[record.mark])
    .filter((time) => time > Date.now())
    .sort((a, b) => a - b)[0]
  return next ? new Date(next).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''
}

function renderCategories() {
  const visibleCategories = categories.filter((category) => {
    const categoryWords = wordsByCategory.get(category) ?? []
    if (chooserMode === 'weak') return categoryWords.some((word) => marks.get(word.id)?.mark === 'hard')
    if (chooserMode === 'review') return categoryWords.some((word) => { const mark = marks.get(word.id); return Boolean(mark && mark.mark !== 'perfect' && isDue(mark)) })
    return true
  })
  categoryGrid.replaceChildren(...visibleCategories.map((category) => {
    const button = document.createElement('button')
    button.className = 'category-button'
    button.type = 'button'
    const categoryWords = wordsByCategory.get(category) ?? []
    const latestDate = categoryWords
      .map((word) => marks.get(word.id)?.finalStudyDate)
      .filter((date): date is string => Boolean(date))
      .sort((a, b) => Date.parse(b) - Date.parse(a))[0]
    const complete = categoryWords.length > 0 && categoryWords.every((word) => marks.has(word.id))
    const latestDisplay = latestDate ? new Date(latestDate).toLocaleDateString('ko-KR', { month: '2-digit', day: '2-digit' }) : '학습 전'
    const latestFull = latestDate ? new Date(latestDate).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' }) : '기록 없음'
    button.title = `최종 학습: ${latestFull}${complete ? ' · 학습 완료' : ''}`
    button.setAttribute('aria-label', `카테고리 ${category}, ${categoryWords.length}개 단어, 최종 학습 ${latestFull}${complete ? ', 모두 학습 완료' : ''}`)

    const number = document.createElement('span')
    number.className = 'category-number'
    number.textContent = category.padStart(2, '0')
    const caption = document.createElement('span')
    caption.className = 'category-caption'
    const available = chooserMode === 'weak'
      ? categoryWords.filter((word) => marks.get(word.id)?.mark === 'hard').length
      : chooserMode === 'review'
        ? categoryWords.filter((word) => { const mark = marks.get(word.id); return Boolean(mark && mark.mark !== 'perfect' && isDue(mark)) }).length
        : getAvailableCount(category)
    const allPerfect = categoryWords.length > 0 && categoryWords.every((word) => marks.get(word.id)?.mark === 'perfect')
    caption.textContent = available > 0 ? `${available}/${categoryWords.length}` : allPerfect ? '완료' : '대기'
    const footer = document.createElement('span')
    footer.className = 'category-tile-footer'
    const date = document.createElement('span')
    date.className = 'category-last-date'
    date.textContent = latestDisplay
    const check = document.createElement('span')
    check.className = 'category-check'
    check.textContent = '✓'
    check.hidden = !complete
    check.setAttribute('aria-hidden', 'true')
    footer.append(date, check)
    button.append(number, caption, footer)
    button.addEventListener('click', () => startCategory(category))
    return button
  }))
}

function shuffled<T>(items: T[]): T[] {
  const result = [...items]
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1))
    ;[result[index], result[other]] = [result[other], result[index]]
  }
  return result
}

function makeQuizQuestions(mode: QuizMode): QuizQuestion[] {
  const answers = shuffled(words).slice(0, settings.quizCounts[mode])
  return answers.map((answer) => {
    const getChoiceText = (word: Word) => mode === 'ko' || mode === 'listen' ? word.meaning : word.word
    const seen = new Set([getChoiceText(answer)])
    const distractors = shuffled(words).filter((word) => {
      if (word.id === answer.id) return false
      const choice = getChoiceText(word)
      if (seen.has(choice)) return false
      seen.add(choice)
      return true
    }).slice(0, mode === 'listen' ? 3 : 4)
    const question: QuizQuestion = { answer, options: shuffled([answer, ...distractors]) }
    if (mode === 'spell') {
      const letters = [...answer.word].map((char, index) => /[a-z]/i.test(char) ? index : -1).filter((index) => index >= 0)
      const hiddenCount = Math.max(1, Math.round(letters.length / 2))
      question.maskedIndices = shuffled(letters).slice(0, hiddenCount).sort((a, b) => a - b)
    }
    return question
  })
}

function startQuiz(mode: QuizMode) {
  activeSpeechRecognition?.abort()
  activeSpeechRecognition = null
  const questionCount = settings.quizCounts[mode]
  if (words.length < questionCount) {
    statusEl.textContent = `퀴즈를 만들 단어가 ${questionCount}개보다 적습니다.`
    return
  }
  quizMode = mode
  quizQuestions = makeQuizQuestions(mode)
  quizAnswers = Array(quizQuestions.length).fill(null)
  quizSpellResponses = quizQuestions.map((question) => (question.maskedIndices ?? []).map(() => ''))
  quizSpeechAttempts = quizQuestions.map(() => 0)
  quizSpeechRecognitions = quizQuestions.map(() => '')
  quizSpeechMessages = quizQuestions.map(() => '')
  quizIndex = 0
  quizComplete = false
  quizResultRecorded = false
  quizXpAwarded = false
  quizXpResult.textContent = ''
  categoryView.hidden = true
  studyView.hidden = true
  quizView.hidden = false
  renderQuiz()
}

function renderQuiz() {
  const mode = quizMode
  if (!mode) return
  quizPlay.hidden = quizComplete
  quizResult.hidden = !quizComplete
  quizTitle.textContent = ({ ko: '뜻 고르기', en: '단어 고르기', listen: '듣기 퀴즈', speak: '말하기 퀴즈', spell: '철자 완성' })[mode]

  if (quizComplete) {
    const correctCount = quizQuestions.reduce((count, question, index) => count + Number(mode === 'spell'
      ? quizSpellResponses[index]?.join('').toLowerCase() === question.maskedIndices?.map((letterIndex) => question.answer.word[letterIndex]).join('').toLowerCase()
      : quizAnswers[index] === question.answer.id), 0)
    quizScore.textContent = `${correctCount} / ${quizQuestions.length}`
    if (!quizXpAwarded) {
      const earnedXp = quizQuestions.reduce((total, question, index) => {
        const correct = mode === 'spell'
          ? quizSpellResponses[index]?.join('').toLowerCase() === question.maskedIndices?.map((letterIndex) => question.answer.word[letterIndex]).join('').toLowerCase()
          : quizAnswers[index] === question.answer.id
        return total + (correct ? (mode === 'spell' ? 3 : 1) : -1)
      }, 0)
      const appliedXp = awardXp(earnedXp)
      quizXpResult.textContent = `이번 퀴즈 경험치: ${appliedXp > 0 ? '+' : ''}${appliedXp} XP`
      quizXpAwarded = true
      const today = localDateKey()
      gameState.quizAnswersByDay[today] = (gameState.quizAnswersByDay[today] ?? 0) + quizQuestions.length
      saveGameState()
      if (gameState.quizAnswersByDay[today] >= 20) claimDailyMission('quizMissionDays', 20)
    }
    if (!quizResultRecorded) {
      recordQuizResult(mode, correctCount, quizQuestions.length)
      quizResultRecorded = true
      renderDashboard()
    }
    quizResultMessage.textContent = correctCount === quizQuestions.length
      ? '모두 맞혔어요! 정말 잘했어요.'
      : `${quizQuestions.length - correctCount}개를 다시 확인해 봐요.`
    const mistakes = quizQuestions.flatMap((question, index) => {
      const selectedId = quizAnswers[index]
      const isCorrect = mode === 'spell'
        ? quizSpellResponses[index]?.join('').toLowerCase() === question.maskedIndices?.map((letterIndex) => question.answer.word[letterIndex]).join('').toLowerCase()
        : selectedId === question.answer.id
      if (isCorrect) return []
      const selected = question.options.find((option) => option.id === selectedId)
      const prompt = mode === 'ko' || mode === 'listen' || mode === 'speak' ? question.answer.word : question.answer.meaning
      const expected = mode === 'ko' || mode === 'listen' ? question.answer.meaning : question.answer.word
      const spelling = [...question.answer.word]
      question.maskedIndices?.forEach((letterIndex, hiddenIndex) => { spelling[letterIndex] = quizSpellResponses[index]?.[hiddenIndex] || '＿' })
      const selectedText = mode === 'spell' ? spelling.join('') : mode === 'speak' ? (quizSpeechRecognitions[index] || '인식 안 됨') : selected ? (mode === 'ko' || mode === 'listen' ? selected.meaning : selected.word) : '선택 안 함'
      return [{ index, prompt, expected, selectedText }]
    })
    if (mistakes.length === 0) {
      const done = document.createElement('p')
      done.className = 'quiz-perfect-message'
      done.textContent = '틀린 문제가 없습니다.'
      quizReview.replaceChildren(done)
    } else {
      quizReview.replaceChildren(...mistakes.map((mistake) => {
        const item = document.createElement('article')
        item.className = 'quiz-review-item'
        const heading = document.createElement('h3')
        heading.textContent = `${mistake.index + 1}. ${mistake.prompt}`
        const selected = document.createElement('p')
        selected.textContent = `내 답: ${mistake.selectedText}`
        const expected = document.createElement('p')
        expected.className = 'quiz-correct-answer'
        expected.textContent = `정답: ${mistake.expected}`
        item.append(heading, selected, expected)
        return item
      }))
    }
    return
  }

  const question = quizQuestions[quizIndex]
  if (!question) return
  const total = quizQuestions.length
  quizCounter.textContent = `${String(quizIndex + 1).padStart(2, '0')} / ${total}`
  quizTotal.textContent = `총 ${total}문제`
  quizInstruction.textContent = mode === 'ko' ? '영어 단어에 맞는 한글 뜻을 고르세요.' : mode === 'en' ? '한글 뜻에 맞는 영어 단어를 고르세요.' : mode === 'listen' ? '단어의 발음을 듣고 알맞은 뜻을 고르세요.' : mode === 'speak' ? '화면에 나온 영어 단어를 마이크에 대고 말하세요. 최대 세 번 시도할 수 있어요.' : '뜻을 보고 가려진 철자를 채우세요.'
  quizQuestionEl.textContent = mode === 'ko' || mode === 'speak' ? question.answer.word : mode === 'listen' ? '발음을 듣고 뜻을 골라 보세요' : question.answer.meaning
  quizQuestionEl.classList.toggle('is-listen-prompt', mode === 'listen' || mode === 'speak')
  const selectedId = quizAnswers[quizIndex]
  quizQuestionEl.parentElement?.querySelector('.listen-play')?.remove()
  if (mode === 'listen') {
    const playButton = document.createElement('button')
    playButton.className = 'listen-play'; playButton.type = 'button'; playButton.textContent = '▶ 발음 다시 듣기'
    playButton.addEventListener('click', () => speakQuizWord(question.answer))
    quizQuestionEl.parentElement?.append(playButton)
    if (listenAutoPlayedIndex !== quizIndex) {
      listenAutoPlayedIndex = quizIndex
      speakQuizWord(question.answer)
    }
  }
  if (mode === 'speak') {
    const attempts = quizSpeechAttempts[quizIndex] ?? 0
    const micButton = document.createElement('button')
    micButton.className = 'listen-play speech-start'; micButton.type = 'button'
    micButton.textContent = activeSpeechRecognition ? '● 듣고 있어요…' : quizAnswers[quizIndex] !== null ? '✓ 정답을 확인했어요' : `🎙 말하기 (${attempts}/3)`
    micButton.disabled = Boolean(activeSpeechRecognition) || quizAnswers[quizIndex] !== null || attempts >= 3
    micButton.addEventListener('click', () => startSpeechAttempt(quizIndex))
    const status = document.createElement('p')
    status.className = `speech-recognition-status${quizAnswers[quizIndex] !== null ? ' is-success' : ''}`
    status.textContent = quizSpeechMessages[quizIndex] || `남은 기회 ${Math.max(0, 3 - attempts)}회`
    quizOptionsEl.replaceChildren(micButton, status)
    quizFeedback.textContent = quizAnswers[quizIndex] !== null ? '정답이에요! 다음 문제로 넘어가세요.' : attempts >= 3 ? '세 번의 기회를 모두 사용했어요.' : '마이크 버튼을 눌러 단어를 말해 보세요.'
    quizNextButton.disabled = quizAnswers[quizIndex] === null && attempts < 3
    quizNextButton.textContent = quizIndex === total - 1 ? '결과 보기' : '다음 문제'
    return
  }
  if (mode === 'spell') {
    const spelling = document.createElement('div'); spelling.className = 'spelling-word'
    const hiddenPositions = new Map((question.maskedIndices ?? []).map((position, hiddenIndex) => [position, hiddenIndex]))
    ;[...question.answer.word].forEach((char, position) => {
      const hiddenIndex = hiddenPositions.get(position)
      if (hiddenIndex === undefined) { const visible = document.createElement('span'); visible.textContent = char; spelling.append(visible); return }
      const input = document.createElement('input'); input.className = 'spelling-input'; input.type = 'text'; input.maxLength = 1; input.autocomplete = 'off'; input.autocapitalize = 'off'; input.setAttribute('aria-label', `숨겨진 철자 ${hiddenIndex + 1}`); input.value = quizSpellResponses[quizIndex]?.[hiddenIndex] ?? ''
      input.addEventListener('input', () => {
        input.value = input.value.slice(-1).toLowerCase()
        quizSpellResponses[quizIndex][hiddenIndex] = input.value
        const nextInput = spelling.querySelectorAll<HTMLInputElement>('.spelling-input')[hiddenIndex + 1]
        if (input.value && nextInput) nextInput.focus()
        const incomplete = quizSpellResponses[quizIndex].some((letter) => !letter)
        quizFeedback.textContent = incomplete ? '빈칸의 철자를 입력하세요.' : '모두 입력했어요. 답을 확인해 보세요.'
        quizNextButton.disabled = incomplete
      })
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Backspace') return
        const previousInput = spelling.querySelectorAll<HTMLInputElement>('.spelling-input')[hiddenIndex - 1]
        if (input.value) {
          event.preventDefault(); input.value = ''; quizSpellResponses[quizIndex][hiddenIndex] = ''
          quizNextButton.disabled = true; quizFeedback.textContent = '빈칸의 철자를 입력하세요.'
        } else previousInput?.focus()
      })
      spelling.append(input)
    })
    quizOptionsEl.replaceChildren(spelling)
    quizFeedback.textContent = quizSpellResponses[quizIndex]?.some((letter) => !letter) ? '빈칸의 철자를 입력하세요.' : '모두 입력했어요. 답을 확인해 보세요.'
    quizNextButton.disabled = quizSpellResponses[quizIndex]?.some((letter) => !letter) ?? true
    quizNextButton.textContent = quizIndex === total - 1 ? '채점하기' : '다음 문제'
    return
  }
  quizOptionsEl.replaceChildren(...question.options.map((option, optionIndex) => {
    const button = document.createElement('button')
    button.className = `quiz-option${selectedId === option.id ? ' is-selected' : ''}`
    button.type = 'button'
    button.setAttribute('aria-pressed', String(selectedId === option.id))
    button.innerHTML = `<span class="quiz-option-number">${String.fromCharCode(65 + optionIndex)}</span>`
    const label = document.createElement('span')
    label.className = 'quiz-option-label'
    label.textContent = mode === 'ko' || mode === 'listen' ? option.meaning : option.word
    button.append(label)
    button.addEventListener('click', () => {
      quizAnswers[quizIndex] = option.id
      renderQuiz()
    })
    return button
  }))
  quizFeedback.textContent = selectedId === null ? '보기를 선택하세요.' : '답을 골랐어요. 다음 문제로 넘어가세요.'
  quizNextButton.disabled = selectedId === null
  quizNextButton.textContent = quizIndex === quizQuestions.length - 1 ? '채점하기' : '다음 문제'
}

function normalizeSpokenWord(value: string) {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

function startSpeechAttempt(questionIndex: number) {
  if (activeSpeechRecognition || quizAnswers[questionIndex] !== null || (quizSpeechAttempts[questionIndex] ?? 0) >= 3) return
  const speechWindow = window as Window & { SpeechRecognition?: SpeechRecognitionConstructor; webkitSpeechRecognition?: SpeechRecognitionConstructor }
  const Recognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition
  if (!Recognition) {
    quizSpeechMessages[questionIndex] = '이 브라우저는 음성 인식을 지원하지 않아요. Chrome 또는 Edge에서 이용해 주세요.'
    renderQuiz()
    return
  }
  const recognition = new Recognition()
  let attemptResolved = false
  activeSpeechRecognition = recognition
  recognition.lang = 'en-US'
  recognition.interimResults = false
  recognition.maxAlternatives = 1
  quizSpeechMessages[questionIndex] = '단어를 듣고 있어요. 지금 말해 보세요.'
  renderQuiz()
  recognition.onresult = (event) => {
    if (attemptResolved) return
    attemptResolved = true
    const transcript = event.results[0]?.[0]?.transcript?.trim() ?? ''
    quizSpeechAttempts[questionIndex] = (quizSpeechAttempts[questionIndex] ?? 0) + 1
    quizSpeechRecognitions[questionIndex] = transcript
    const expected = quizQuestions[questionIndex]?.answer.word ?? ''
    const correct = Boolean(transcript) && normalizeSpokenWord(transcript) === normalizeSpokenWord(expected)
    if (correct) quizAnswers[questionIndex] = quizQuestions[questionIndex].answer.id
    quizSpeechMessages[questionIndex] = correct
      ? `“${transcript}”로 인식했어요. 정답입니다!`
      : transcript ? `“${transcript}”로 인식했어요. 남은 기회 ${3 - quizSpeechAttempts[questionIndex]}회` : `음성을 인식하지 못했어요. 남은 기회 ${3 - quizSpeechAttempts[questionIndex]}회`
  }
  recognition.onerror = (event) => {
    if (event.error === 'no-speech') {
      if (attemptResolved) return
      attemptResolved = true
      quizSpeechAttempts[questionIndex] = (quizSpeechAttempts[questionIndex] ?? 0) + 1
      quizSpeechMessages[questionIndex] = `음성을 듣지 못했어요. 남은 기회 ${3 - quizSpeechAttempts[questionIndex]}회`
    } else if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      quizSpeechMessages[questionIndex] = '마이크 권한을 허용한 뒤 다시 시도해 주세요.'
    } else if (event.error === 'audio-capture') {
      quizSpeechMessages[questionIndex] = '사용할 수 있는 마이크를 찾지 못했어요.'
    } else if (event.error !== 'aborted') {
      quizSpeechMessages[questionIndex] = '음성 인식에 문제가 생겼어요. 다시 시도해 주세요.'
    }
  }
  recognition.onend = () => {
    if (activeSpeechRecognition !== recognition) return
    activeSpeechRecognition = null
    if (quizMode === 'speak' && quizIndex === questionIndex && !quizComplete) renderQuiz()
  }
  try {
    recognition.start()
  } catch {
    activeSpeechRecognition = null
    quizSpeechMessages[questionIndex] = '음성 인식을 시작하지 못했어요. 다시 눌러 주세요.'
    renderQuiz()
  }
}

function returnToMenu() {
  activeSpeechRecognition?.abort()
  activeSpeechRecognition = null
  storyAbortController?.abort()
  storyAbortController = null
  storyView.hidden = true
  reviewSubtiles.hidden = true
  document.querySelector<HTMLElement>('#settings-view')!.hidden = true
  quizView.hidden = true
  studyView.hidden = true
  categoryView.hidden = false
  calendarPanel.hidden = true
  categoryPicker.hidden = true
  quizLauncher.hidden = true
  menuSubview.hidden = true
  document.querySelector<HTMLElement>('.home-tiles')!.hidden = false
  document.querySelector<HTMLElement>('.daily-goal')!.hidden = false
  document.querySelector<HTMLElement>('.category-intro')!.hidden = false
  learningDashboard.hidden = false
  chooserMode = 'all'
  renderDailyGoal()
  renderDashboard()
  renderCategories()
}

function setSpeechFeedback(message: string) {
  speechFeedback.textContent = message
  statusEl.textContent = message
}

function render() {
  if (!currentCategory) {
    categoryView.hidden = false
    studyView.hidden = true
    renderCategories()
    return
  }
  categoryView.hidden = true
  studyView.hidden = false
  const currentWords = getCurrentWords()
  const studyCard = studyDeck[currentIndex]
  const current = studyCard?.word
  const hasCard = Boolean(current)
  progressRow.hidden = !hasCard
  flashcardShell.hidden = !hasCard
  document.querySelector<HTMLElement>('.study-tools')!.hidden = !hasCard
  speechFeedback.hidden = !hasCard
  markControls.hidden = !hasCard
  emptyState.hidden = hasCard
  if (!current) {
    const allPerfect = currentWords.length > 0 && currentWords.every((word) => marks.get(word.id)?.mark === 'perfect')
    if (allPerfect) {
      emptyTitle.textContent = '모두 완벽해요!'
      emptyMessage.textContent = '완벽으로 표시한 단어는 다시 나오지 않습니다.'
    } else if (studyDeck.length === 0) {
      const nextReview = formatNextReview(currentCategory)
      emptyTitle.textContent = '아직 복습할 시간이 아니에요'
      emptyMessage.textContent = nextReview ? `다음 복습 예정: ${nextReview}` : '다른 카테고리를 공부해 보세요.'
    } else {
      emptyTitle.textContent = '이번 학습을 마쳤어요'
      emptyMessage.textContent = '다른 카테고리를 선택하거나, 복습 시간이 지난 뒤 다시 와 주세요.'
    }
    return
  }
  pageTitle.textContent = '오늘의 단어 학습'
  wordEl.textContent = current.word
  fitWordToCard()
  meaningEl.textContent = current.meaning
  backWordEl.textContent = current.word
  meaningEl.hidden = !revealed
  flashcard.classList.toggle('is-revealed', revealed)
  flashcard.setAttribute('aria-expanded', String(revealed))
  flashcard.setAttribute('aria-label', `${current.word}. ${revealed ? `뜻: ${current.meaning}. 눌러서 숨기기` : '눌러서 뜻 보기'}`)
  flashcard.querySelector<HTMLElement>('.flashcard-front')!.setAttribute('aria-hidden', String(revealed))
  flashcard.querySelector<HTMLElement>('.flashcard-back')!.setAttribute('aria-hidden', String(!revealed))
  hintEl.textContent = revealed ? '터치해서 단어만 보기' : '터치해서 뜻 보기'
  counterEl.textContent = `${String(currentIndex + 1).padStart(2, '0')} / ${String(studyDeck.length).padStart(2, '0')}`
  categoryEl.textContent = `${selectedStudyDate.toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' })}${studyCard.review ? ' · 복습' : ''}`
  const importance = current.importance
  const importanceLevel = importance === 1 ? 'a' : importance === 2 ? 'b' : importance === 3 ? 'c' : ''
  importanceBadge.textContent = importanceLevel ? `${importanceLevel.toUpperCase()} · ${importance === 1 ? '중요' : importance === 2 ? '보통' : '낮음'}` : ''
  importanceBadge.hidden = !importanceLevel
  importanceBadge.className = `importance-badge${importanceLevel ? ` importance-${importanceLevel}` : ''}`
  const examples = current.examples?.filter((example) => example.trim()) ?? []
  examplesList.replaceChildren(...examples.map((example) => {
    const item = document.createElement('li')
    item.className = 'example-item'
    const sentence = document.createElement('div')
    sentence.className = 'example-sentence'
    const escapedWord = current.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const expression = new RegExp(`\\b(${escapedWord})\\b`, 'gi')
    let previousIndex = 0
    for (const match of example.matchAll(expression)) {
      const index = match.index ?? 0
      sentence.append(document.createTextNode(example.slice(previousIndex, index)))
      const highlighted = document.createElement('strong')
      highlighted.className = 'example-word-highlight'
      highlighted.textContent = match[0]
      sentence.append(highlighted)
      previousIndex = index + match[0].length
    }
    sentence.append(document.createTextNode(example.slice(previousIndex)))

    const actions = document.createElement('div')
    actions.className = 'example-actions'
    const readButton = document.createElement('button')
    readButton.className = 'example-action'
    readButton.type = 'button'
    readButton.textContent = '🔊 읽기'
    readButton.setAttribute('aria-label', '예문 읽기')
    readButton.addEventListener('click', () => speakExample(example))
    const translateButton = document.createElement('button')
    translateButton.className = 'example-action'
    translateButton.type = 'button'
    translateButton.textContent = '번역 보기'
    translateButton.setAttribute('aria-expanded', 'false')
    const translation = document.createElement('p')
    translation.className = 'example-translation'
    translation.hidden = true
    translateButton.addEventListener('click', async () => {
      const willShow = translation.hidden
      translation.hidden = !willShow
      translateButton.textContent = willShow ? '번역 숨기기' : '번역 보기'
      translateButton.setAttribute('aria-expanded', String(willShow))
      if (willShow) await loadExampleTranslation(example, translation, translateButton)
    })
    actions.append(readButton, translateButton)
    item.append(sentence, actions, translation)
    return item
  }))
  examplesCount.textContent = `${examples.length}개`
  examplesToggle.disabled = examples.length === 0
  examplesToggle.setAttribute('aria-expanded', String(examplesVisible))
  examplesToggle.innerHTML = `<span aria-hidden="true">☰</span> ${examplesVisible ? '예시 숨기기' : '예시 보기'}`
  examplesPanel.hidden = !examplesVisible || examples.length === 0
}

function moveTo(index: number) {
  if (index > currentIndex) insertNewlyDueReviews()
  if (index < 0) return
  if (index >= studyDeck.length) {
    currentIndex = studyDeck.length
    saveState()
    render()
    return
  }
  currentIndex = index
  revealed = false
  examplesVisible = false
  window.speechSynthesis?.cancel()
  saveState()
  render()
  statusEl.textContent = `${currentIndex + 1}번째 단어, ${studyDeck[currentIndex].word.word}`
  if (settings.autoShowExamples) { examplesVisible = true; render() }
  if (settings.autoPlayWord) speakWord(studyDeck[currentIndex].word)
}

function markCurrent(mark: Mark) {
  const item = studyDeck[currentIndex]
  if (!item) return
  marks.set(item.word.id, { uid: item.word.id, mark, finalStudyDate: new Date().toISOString() })
  updateCompletedDay(currentCategory ?? '')
  if (item.review) scheduledReviewIds.delete(item.word.id)
  saveMarks()
  try {
    const key = `wordmaster.daily.${localDateKey()}`
    localStorage.setItem(key, String(dailyStudyCount() + 1))
    renderDailyGoal()
    renderDashboard()
  } catch { /* Progress remains available for the current session. */ }
  setSpeechFeedback(`${MARK_LABELS[mark]}로 학습 기록을 저장했습니다.`)
  moveTo(currentIndex + 1)
}

backCategoriesButton.addEventListener('click', () => {
  currentCategory = null
  currentIndex = 0
  revealed = false
  examplesVisible = false
  window.speechSynthesis?.cancel()
  saveState()
  returnToMenu()
})
dadNoteTrigger.addEventListener('click', () => dadNote.showModal())
levelTrigger.addEventListener('click', () => levelDialog.showModal())
document.querySelector<HTMLButtonElement>('#level-dialog-close')!.addEventListener('click', () => levelDialog.close())
levelDialog.addEventListener('click', (event) => { if (event.target === levelDialog) levelDialog.close() })
dadNoteClose.addEventListener('click', () => dadNote.close())
dadNote.addEventListener('click', (event) => {
  if (event.target === dadNote) dadNote.close()
})
startKoreanQuizButton.addEventListener('click', () => startQuiz('ko'))
startEnglishQuizButton.addEventListener('click', () => startQuiz('en'))
startListenQuizButton.addEventListener('click', () => startQuiz('listen'))
startSpeakQuizButton.addEventListener('click', () => startQuiz('speak'))
startSpellQuizButton.addEventListener('click', () => startQuiz('spell'))
document.querySelector<HTMLButtonElement>('#tile-today')!.addEventListener('click', () => {
  chooserMode = 'all'; renderCalendar(); calendarPanel.hidden = false; categoryPicker.hidden = true
  quizLauncher.hidden = true; reviewSubtiles.hidden = true; learningDashboard.hidden = true; document.querySelector<HTMLElement>('.home-tiles')!.hidden = true; document.querySelector<HTMLElement>('.daily-goal')!.hidden = true; document.querySelector<HTMLElement>('.category-intro')!.hidden = true
})
document.querySelector<HTMLButtonElement>('#tile-quiz')!.addEventListener('click', () => {
  quizLauncher.hidden = false; categoryPicker.hidden = true; calendarPanel.hidden = true
  reviewSubtiles.hidden = true
  learningDashboard.hidden = true
  menuSubview.hidden = false
  document.querySelector<HTMLElement>('.home-tiles')!.hidden = true; document.querySelector<HTMLElement>('.daily-goal')!.hidden = true; document.querySelector<HTMLElement>('.category-intro')!.hidden = true
})
document.querySelector<HTMLButtonElement>('#tile-review')!.addEventListener('click', showReviewSubtiles)
document.querySelector<HTMLButtonElement>('#tile-smart-review')!.addEventListener('click', () => showCategoryPicker('review', '스마트 복습할 섹션'))
document.querySelector<HTMLButtonElement>('#tile-weak-review')!.addEventListener('click', () => showCategoryPicker('weak', '취약 단어가 있는 섹션'))
document.querySelector<HTMLButtonElement>('#tile-story')!.addEventListener('click', showStoryPage)
document.querySelector<HTMLButtonElement>('#calendar-back')!.addEventListener('click', returnToMenu)
document.querySelector<HTMLButtonElement>('#subview-back')!.addEventListener('click', returnToMenu)
function showReviewSubtiles() {
  calendarPanel.hidden = true; categoryPicker.hidden = true; quizLauncher.hidden = true
  learningDashboard.hidden = true; menuSubview.hidden = false; reviewSubtiles.hidden = false
  document.querySelector<HTMLElement>('.home-tiles')!.hidden = true
  document.querySelector<HTMLElement>('.daily-goal')!.hidden = true
  document.querySelector<HTMLElement>('.category-intro')!.hidden = true
}
function showCategoryPicker(mode: 'review' | 'weak', title: string) {
  chooserMode = mode; pickerTitle.textContent = title; renderCategories()
  calendarPanel.hidden = true; categoryPicker.hidden = false; quizLauncher.hidden = true
  menuSubview.hidden = false; reviewSubtiles.hidden = true
  learningDashboard.hidden = true
  document.querySelector<HTMLElement>('.home-tiles')!.hidden = true; document.querySelector<HTMLElement>('.daily-goal')!.hidden = true; document.querySelector<HTMLElement>('.category-intro')!.hidden = true
}
learnedSummaryToggle.addEventListener('click', () => {
  dailyHistory.hidden = !dailyHistory.hidden
  learnedSummaryToggle.setAttribute('aria-expanded', String(!dailyHistory.hidden))
})
function toggleQuizHistory() {
  quizHistoryPanel.hidden = !quizHistoryPanel.hidden
  quizSummaryToggle.setAttribute('aria-expanded', String(!quizHistoryPanel.hidden))
}
quizSummaryToggle.addEventListener('click', toggleQuizHistory)
dashboardRecentQuizzes.addEventListener('click', toggleQuizHistory)
dashboardRecentQuizzes.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggleQuizHistory() }
})
quizHomeButton.addEventListener('click', returnToMenu)
quizResultHomeButton.addEventListener('click', returnToMenu)
quizRetryButton.addEventListener('click', () => {
  if (quizMode) startQuiz(quizMode)
})
quizNextButton.addEventListener('click', () => {
  if (quizMode === 'spell') {
    if (quizSpellResponses[quizIndex]?.some((letter) => !letter)) return
  } else if (quizMode === 'speak') {
    if (quizAnswers[quizIndex] === null && (quizSpeechAttempts[quizIndex] ?? 0) < 3) return
  } else if (quizAnswers[quizIndex] === null) return
  if (quizIndex === quizQuestions.length - 1) {
    quizComplete = true
  } else {
    quizIndex += 1
  }
  renderQuiz()
})
for (const button of markButtons) {
  button.addEventListener('click', () => markCurrent(button.dataset.mark as Mark))
}

flashcard.addEventListener('click', () => {
  const current = studyDeck[currentIndex]?.word
  if (!current) return
  revealed = !revealed
  render()
  statusEl.textContent = revealed ? `뜻: ${current.meaning}` : '뜻을 숨겼습니다.'
})
examplesToggle.addEventListener('click', () => {
  examplesVisible = !examplesVisible
  render()
  statusEl.textContent = examplesVisible ? '단어 예시를 표시했습니다.' : '단어 예시를 숨겼습니다.'
})
function speakWord(current: Word) {
  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
    setSpeechFeedback('이 브라우저는 음성 읽기를 지원하지 않습니다.')
    return
  }
  const speech = window.speechSynthesis
  speech.cancel()
  const utterance = new SpeechSynthesisUtterance(current.word)
  const voices = speech.getVoices()
  const englishVoice = voices.find((voice) => voice.lang.toLowerCase().replace('_', '-') === 'en-us')
    ?? voices.find((voice) => voice.lang.toLowerCase().startsWith('en'))
  utterance.lang = englishVoice?.lang ?? 'en-US'
  if (englishVoice) utterance.voice = englishVoice
  utterance.rate = 0.88
  utterance.volume = 1
  utterance.onstart = () => setSpeechFeedback(`“${current.word}” 발음을 재생하고 있어요.`)
  utterance.onend = () => setSpeechFeedback('발음 재생이 끝났어요.')
  utterance.onerror = (event) => {
    if (event.error === 'canceled' || event.error === 'interrupted') return
    setSpeechFeedback('발음 재생에 실패했어요. Android의 영어 음성 데이터를 확인해 주세요.')
  }
  try {
    speech.speak(utterance)
    setSpeechFeedback(englishVoice ? `영어 음성으로 “${current.word}”을(를) 재생합니다.` : '기본 음성으로 재생을 요청했습니다. 소리가 안 나면 Android 영어 음성 설정을 확인해 주세요.')
  } catch {
    setSpeechFeedback('발음 재생을 시작하지 못했어요. Android의 음성 합성 엔진을 확인해 주세요.')
  }
}
function speakQuizWord(current: Word) {
  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return
  const speech = window.speechSynthesis
  speech.cancel()
  const utterance = new SpeechSynthesisUtterance(current.word)
  const englishVoices = speech.getVoices().filter((item) => item.lang.toLowerCase().startsWith('en'))
  const femaleNames = /female|zira|aria|jenny|ava|samantha|karen|victoria|susan|hazel|sonia|libby|natasha|olivia|emma|allison|joanna|kendra|kimberly|salli|ivy|tessa|moira|fiona/i
  const voice = englishVoices.find((item) => femaleNames.test(item.name) && item.lang.toLowerCase().replace('_', '-').startsWith('en-us'))
    ?? englishVoices.find((item) => femaleNames.test(item.name))
    ?? englishVoices.find((item) => item.lang.toLowerCase().replace('_', '-').startsWith('en-us'))
    ?? englishVoices[0]
  utterance.lang = voice?.lang ?? 'en-US'
  if (voice) utterance.voice = voice
  utterance.rate = 0.88
  if (!voice || !femaleNames.test(voice.name)) utterance.pitch = 1.16
  speech.speak(utterance)
}

function speakExample(example: string) {
  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return
  const speech = window.speechSynthesis
  speech.cancel()
  const utterance = new SpeechSynthesisUtterance(example)
  const voice = speech.getVoices().find((item) => item.lang.toLowerCase().replace('_', '-').startsWith('en-us'))
    ?? speech.getVoices().find((item) => item.lang.toLowerCase().startsWith('en'))
  utterance.lang = voice?.lang ?? 'en-US'
  if (voice) utterance.voice = voice
  utterance.rate = 0.9
  speech.speak(utterance)
}

async function loadExampleTranslation(example: string, output: HTMLParagraphElement, button: HTMLButtonElement) {
  const cached = exampleTranslations[example]
  if (cached) { output.textContent = cached; return }
  output.textContent = '번역을 불러오는 중…'
  button.disabled = true
  try {
    const query = new URLSearchParams({ q: example, langpair: 'en|ko' })
    const response = await fetch(`https://api.mymemory.translated.net/get?${query}`)
    if (!response.ok) throw new Error('translation request failed')
    const data = await response.json() as { responseStatus?: number; responseData?: { translatedText?: string } }
    const rawTranslation = data.responseData?.translatedText
    if (data.responseStatus !== 200 || !rawTranslation) throw new Error('translation unavailable')
    const decoded = document.createElement('textarea')
    decoded.innerHTML = rawTranslation
    const translation = decoded.value.trim()
    if (!translation) throw new Error('empty translation')
    exampleTranslations[example] = translation
    localStorage.setItem(TRANSLATION_CACHE_KEY, JSON.stringify(exampleTranslations))
    output.textContent = translation
  } catch {
    output.textContent = '번역을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.'
  } finally {
    button.disabled = false
  }
}
speakButton.addEventListener('click', () => {
  const current = studyDeck[currentIndex]?.word
  if (current) speakWord(current)
})
async function initialize() {
  window.addEventListener('resize', fitWordToCard)
  let cachedWords: Word[] = []
  let cachedVersion = 'cached'
  try {
    const savedWords = localStorage.getItem(WORD_CACHE_KEY)
    if (savedWords) {
      const parsed = JSON.parse(savedWords) as CachedWords
      if (Array.isArray(parsed.words) && parsed.words.length > 0) {
        cachedWords = parsed.words
        cachedVersion = parsed.version ?? cachedVersion
      }
    }
    if (cachedWords.length === 0) {
      const legacy = localStorage.getItem(STORAGE_KEY)
      if (legacy) {
        const parsed = JSON.parse(legacy) as SavedState
        if (Array.isArray(parsed.words) && parsed.words.length > 0) {
          cachedWords = parsed.words
          cachedVersion = parsed.version ?? cachedVersion
        }
      }
    }
  } catch {
    // Use the published word data if saved browser data is unavailable or invalid.
  }

  try {
    const response = await fetch(`${import.meta.env.BASE_URL}words.json`, { cache: 'no-cache' })
    if (!response.ok) throw new Error('단어 데이터를 불러오지 못했습니다.')
    const data = (await response.json()) as WordData
    if (!Array.isArray(data.words) || data.words.length === 0) throw new Error('단어 데이터가 비어 있습니다.')
    words = data.words
    dataVersion = data.version ?? 'published'
    saveWordCache()
  } catch (error) {
    if (cachedWords.length === 0) throw error
    words = cachedWords
    dataVersion = cachedVersion
  }

  if (words.length === 0) throw new Error('단어 데이터가 비어 있습니다.')
  wordsById = new Map(words.map((word) => [word.id, word]))
  const today = localDateKey()
  if (!gameState.attendanceDays.includes(today)) claimDailyMission('attendanceDays', 5)
  loadMarks()
  categories = [...new Set(words.map((item) => item.category?.trim()).filter((category): category is string => Boolean(category)))].sort((a, b) => Number(a) - Number(b))
  wordsByCategory = new Map(categories.map((category) => [category, words.filter((item) => item.category?.trim() === category)]))
  populateStoryCategories()
  setStoryProviderNotice()
  // Always start at the category chooser; a selected category is a temporary study view.
  currentCategory = null
  currentIndex = 0
  saveState()
  const splash = document.querySelector<HTMLElement>('#opening')
  if (splash) window.setTimeout(() => splash.classList.add('opening-done'), 1300)
  renderDailyGoal()
  renderStoryList()
  renderMissions()
  renderGameProfile()
  renderDashboard()
  updateQuizLaunchLabels()
  render()
}

initialize().catch((error: unknown) => {
  categoryView.hidden = false
  studyView.hidden = true
  categoryGrid.textContent = '단어 데이터를 불러오지 못했어요. 페이지를 새로고침해 주세요.'
  statusEl.textContent = error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다.'
})
