import './style.css'
import { buildHighlightPattern } from './highlight.ts'
import { HANJA_ITEMS, IDIOM_ITEMS } from './quiz-data.ts'
import { EXAM_DAILY_LIMIT, EXAM_KEY, EXAM_MINUTES, EXAM_QUESTIONS, buildExamChart, emptyExamStore, formatExamDate, loadExamStore, saveExamStore } from './exam.ts'
import type { ExamStore } from './exam.ts'
import { LAST_BACKUP_KEY, createFullBackup, parseFullBackup, restoreFullBackup } from './backup.ts'
import { DAY_GROUPS, IMPORTANCE_LABELS, POS_CATEGORIES, SCOPE_GROUPS, dayGroupKey, emptyExclusions, isInScope, normalizeExclusions, posKeys, posLabel, sourceLabel, type ScopeExclusions, type ScopeGroup } from './scope.ts'

type Word = {
  id: number
  word: string
  meaning: string
  importance?: number
  examples?: string[]
  exampleMeanings?: string[] // examples 와 같은 순서의 한국어 해석
  pos?: string // 품사 (word_basic.xlsx 의 Class)
  book?: string
  category?: string
  level?: number
  note?: string
  group?: number
  created?: string
}

type WordData = { version?: string; words: Word[] }
type SavedState = { version?: string; words?: Word[]; category?: string | null; index: number }
type CachedWords = { version?: string; words: Word[] }
type Mark = 'hard' | 'good' | 'easy'
type LearningRecord = { uid: number; mark: Mark; finalStudyDate: string }
type StudyCard = { word: Word; review: boolean }
type QuizMode = 'ko' | 'en' | 'listen' | 'speak' | 'spell' | 'cloze' | 'hanja' | 'idiom'
const QUIZ_MODES: QuizMode[] = ['ko', 'en', 'listen', 'speak', 'spell', 'cloze', 'hanja', 'idiom']
const choosesMeaning = (mode: QuizMode) => mode === 'ko' || mode === 'listen' || mode === 'hanja' || mode === 'idiom'
const showsWordPrompt = (mode: QuizMode) => mode === 'ko' || mode === 'speak' || mode === 'hanja' || mode === 'idiom'
type Cloze = { blank: string; full: string; korean?: string } // 예문(빈칸 / 원문) 과 한글 해석
type QuizQuestion = { answer: Word; options: Word[]; maskedIndices?: number[]; cloze?: Cloze }
type QuizHistoryEntry = { id: string; mode: QuizMode; completedAt: string; score: number; total: number }
type GameState = { totalXp: number; attendanceDays: string[]; wordMissionDays: string[]; quizMissionDays: string[]; quizAnswersByDay: Record<string, number>; achievements: Record<string, string> }

const STORAGE_KEY = 'wordmaster.flashcards.v1'
// word_basic.json 으로 데이터 소스를 바꾸면서 키를 올렸다 (이전 prototype 샘플 단어가 오프라인 대체 데이터로 쓰이지 않도록)
const WORD_CACHE_KEY = 'wordmaster.words.basic.v1'
const MARKS_KEY = 'wordmaster.learning-marks.v1'
const COMPLETED_DAYS_KEY = 'wordmaster.completed-days.v1'
const TRANSLATION_CACHE_KEY = 'wordmaster.example-translations.v1'
const QUIZ_HISTORY_KEY = 'wordmaster.quiz-history.v1'
const SETTINGS_KEY = 'wordmaster.settings.v1'
const GAME_STATE_KEY = 'wordmaster.game-state.v1'
const SCOPE_KEY = 'wordmaster.scope.v1'
const BASE_DINO_IMAGE = `${import.meta.env.BASE_URL}img/studying_dino.jfif`
// 레벨별 공룡 이미지가 준비되면 각 값을 `${import.meta.env.BASE_URL}img/level-novice.png` 등으로 바꾸세요.
const DINO_STAGE_IMAGES = { novice: BASE_DINO_IMAGE, apprentice: BASE_DINO_IMAGE, skilled: BASE_DINO_IMAGE, master: BASE_DINO_IMAGE }
type AppSettings = { autoPlayWord: boolean; autoShowExamples: boolean; darkMode: boolean; exampleFontSize: number; quizCounts: Record<QuizMode, number> }
const EXAMPLE_FONT = { min: 13, max: 26 }
const clampExampleFont = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? Math.min(EXAMPLE_FONT.max, Math.max(EXAMPLE_FONT.min, Math.round(value))) : EXAMPLE_FONT.min
const DEFAULT_SETTINGS: AppSettings = { autoPlayWord: true, autoShowExamples: false, darkMode: false, exampleFontSize: EXAMPLE_FONT.min, quizCounts: { ko: 20, en: 20, listen: 10, speak: 10, spell: 10, cloze: 10, hanja: 10, idiom: 10 } }
type SpeechRecognitionLike = {
  lang: string; interimResults: boolean; maxAlternatives: number
  start(): void; abort(): void
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
}
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike
const MARK_LABELS: Record<Mark, string> = { hard: '어려움', good: '좋음', easy: '쉬움' }
const REVIEW_DELAYS: Record<Mark, number> = {
  hard: 10 * 60 * 1000,
  good: 24 * 60 * 60 * 1000,
  easy: 7 * 24 * 60 * 60 * 1000,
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
      <section class="xp-guide"><h3>경험치 획득 방법</h3><p>출석하기 <b>+5 XP</b></p><p>단어 20개 학습하기 <b>+20 XP</b></p><p>퀴즈 20문제 풀기 <b>+20 XP</b></p><p>일반 퀴즈 정답 <b>+1 XP</b> · 오답 <b>-1 XP</b></p><p>사자성어·한자 퀴즈도 일반 퀴즈와 같아요 <b>+1 / -1 XP</b></p><p>철자 완성 정답 <b>+3 XP</b> · 오답 <b>-1 XP</b></p><p>알맞은 단어 찾기(고난이도) 정답 <b>+2 XP</b> · 오답 <b>-1 XP</b></p><p>퀴즈 S등급(만점) <b>+100% 보너스</b></p><p>퀴즈 A등급(90점 이상) <b>+50% 보너스</b></p><p>네모네모로직 쉬움 완성 <b>+5 XP</b></p><p>네모네모로직 중간 완성 <b>+20 XP</b></p><p>네모네모로직 어려움 완성 <b>+100 XP</b></p></section>
    </dialog>
    <dialog id="dad-note" class="dad-note-dialog" aria-labelledby="dad-note-title">
      <button id="dad-note-close" class="dialog-close" type="button" aria-label="닫기">×</button>
      <img class="dialog-mascot" src="${import.meta.env.BASE_URL}img/studying_dino.jfif" alt="" />
      <h2 id="dad-note-title">사랑하는 석현이에게</h2>
      <p class="dad-note-message">사랑하는 석현이에게, 석현이만을 위해 아빠가 영어 단어장 앱을 만들었어. 언제나 싫은 소리 안하고 묵묵히 열심히 공부하는 석현이가 너무 자랑스러워. 앞으로도 파이팅 하자! 사랑하는 아빠가 2026년 11월 30일</p>
    </dialog>
    <section id="category-view" class="category-view" aria-label="학습 홈" hidden>
      <section class="daily-goal" aria-label="오늘의 학습 목표">
        <div class="goal-heading"><h2>오늘의 학습 목표</h2><span id="goal-count">0 / 20개</span></div>
        <div class="goal-track" role="progressbar" aria-label="오늘 학습한 단어" aria-valuemin="0" aria-valuemax="20" aria-valuenow="0"><span id="goal-fill"></span></div>
        <p id="goal-caption">오늘의 단어를 학습해 목표를 채워 보세요.</p>
        <section id="daily-missions" class="daily-missions" aria-label="오늘의 일일 미션"></section>
      </section>
      <div class="home-tiles" aria-label="학습 메뉴">
        <button class="home-tile tile-today" id="tile-today" type="button"><span class="tile-icon">📖</span><span class="tile-title">오늘의 단어 학습</span><small>오늘 공부할 날짜 확인</small></button>
        <button class="home-tile tile-quiz" id="tile-quiz" type="button"><span class="tile-icon">✦</span><span class="tile-title">퀴즈 도전</span><small>랜덤 단어로 실력 확인</small></button>
        <button class="home-tile tile-review" id="tile-review" type="button"><span class="tile-icon">↻</span><span class="tile-title">복습</span><small>스마트 복습 또는 취약 단어</small></button>
        <button class="home-tile tile-puzzle" id="tile-puzzle" type="button"><span class="tile-icon">◇</span><span class="tile-title">두뇌 퍼즐</span><small>네모네모로직</small></button>
        <button class="home-tile tile-idiom" id="tile-idiom" type="button"><span class="tile-icon">成</span><span class="tile-title">사자성어 퀴즈</span><small id="idiom-tile-count"></small></button>
        <button class="home-tile tile-hanja" id="tile-hanja" type="button"><span class="tile-icon">字</span><span class="tile-title">한자 퀴즈</span><small id="hanja-tile-count"></small></button>
        <button class="home-tile tile-exam" id="tile-exam" type="button"><span class="tile-icon">📝</span><span class="tile-title">종합 테스트</span><small id="exam-tile-copy">30문제 · 30분</small></button>
      </div>
      <section id="puzzle-view" class="puzzle-view" aria-labelledby="puzzle-title" hidden>
        <button id="puzzle-back" class="back-button" type="button">← 메인 메뉴</button>
        <div id="puzzle-menu" class="puzzle-menu">
          <h2 id="puzzle-title">네모네모로직</h2>
          <div class="puzzle-levels">
            <button class="puzzle-level-button" data-puzzle-level="easy" type="button"><strong>쉬움</strong><small>5 × 5 · +5 XP</small></button>
            <button class="puzzle-level-button" data-puzzle-level="medium" type="button"><strong>중간</strong><small>10 × 10 · +20 XP</small></button>
            <button class="puzzle-level-button" data-puzzle-level="hard" type="button"><strong>어려움</strong><small>15 × 15 · +100 XP</small></button>
          </div>
          <button id="puzzle-ranking-open" class="puzzle-ranking-open" type="button">🏆 랭킹 보기</button>
        </div>
        <div id="puzzle-ranking" class="puzzle-ranking" hidden>
          <h2>🏆 네모네모로직 랭킹</h2>
          <div class="puzzle-rank-tabs" role="group" aria-label="난이도 선택">
            <button data-rank-level="easy" type="button">쉬움</button><button data-rank-level="medium" type="button">중간</button><button data-rank-level="hard" type="button">어려움</button>
          </div>
          <ol id="puzzle-rank-list" class="puzzle-rank-list"></ol>
          <p class="settings-description">빨리 푼 순서로 난이도마다 10위까지 기록돼요. 퍼즐 하나는 처음 완성했을 때만 기록돼요.</p>
          <button id="puzzle-ranking-back" class="puzzle-ranking-open" type="button">난이도 선택</button>
        </div>
        <div id="puzzle-game" class="puzzle-game" hidden>
          <div class="puzzle-toolbar">
            <strong id="puzzle-level-label"></strong>
            <span id="puzzle-timer" class="puzzle-timer" aria-label="풀이 시간">⏱ 00:00.0</span>
            <div class="puzzle-modes" role="group" aria-label="입력 방식">
              <button id="puzzle-mode-fill" class="puzzle-mode is-active" type="button" aria-pressed="true">■ 칠하기</button>
              <button id="puzzle-mode-mark" class="puzzle-mode" type="button" aria-pressed="false">✕ 표시</button>
            </div>
          </div>
          <div id="puzzle-board" class="nono-wrap"><div id="nono-grid" class="nono-grid" role="grid" aria-label="네모네모로직 판"></div></div>
          <p id="puzzle-status" class="puzzle-status" aria-live="polite"></p>
          <div class="puzzle-actions">
            <button id="puzzle-reset" type="button">처음부터</button>
            <button id="puzzle-new" type="button">새 퍼즐</button>
            <button id="puzzle-levels-back" type="button">난이도 선택</button>
          </div>
        </div>
      </section>
      <section id="learning-dashboard" class="learning-dashboard" aria-labelledby="dashboard-title">
        <h2 id="dashboard-title">이번 주 학습 기록</h2>
        <div class="dashboard-summary-grid">
          <button id="learned-summary-toggle" class="dashboard-summary" type="button" aria-expanded="false" aria-controls="daily-history">
            <span class="dashboard-summary-label">학습한 단어</span><strong id="learned-total">0 / 0</strong><small>눌러서 날짜별 기록 보기</small>
          </button>
          <button id="quiz-summary-toggle" class="dashboard-summary" type="button" aria-expanded="false" aria-controls="quiz-history">
            <span class="dashboard-summary-label">최근 퀴즈</span><strong id="quiz-summary-value">아직 기록 없음</strong><small>눌러서 전체 기록 보기</small>
          </button>
        </div>
        <div id="dashboard-recent-quizzes" class="dashboard-recent-quizzes" aria-label="최근 퀴즈 3회"></div>
        <div id="weekly-chart" class="weekly-chart" aria-label="이번 주 월요일부터 토요일까지 하루별 학습 단어 수"></div>
        <section id="daily-history" class="history-panel" hidden><h3>날짜별 학습 단어</h3><div id="daily-history-list" class="history-list"></div></section>
        <section id="quiz-history" class="history-panel" hidden><h3>퀴즈 기록</h3><div id="recent-quiz-history" class="history-list"></div></section>
      </section>
      <section id="calendar-panel" class="calendar-panel" hidden aria-labelledby="calendar-title">
        <div class="calendar-heading"><button id="calendar-back" class="back-button" type="button">← 메인 메뉴</button></div>
        <div class="calendar-month-nav"><button id="calendar-prev" type="button" aria-label="이전 달">‹</button><h2 id="calendar-title"></h2><button id="calendar-next" type="button" aria-label="다음 달">›</button></div>
        <div class="calendar-weekdays" aria-hidden="true"><span>일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span></div>
        <div id="calendar-grid" class="calendar-grid" aria-label="학습 달력"></div>
      </section>
      <div id="menu-subview" hidden>
        <button id="subview-back" class="back-button" type="button">← 메인 메뉴</button>
        <div id="review-subtiles" class="review-subtiles" hidden>
          <button class="home-tile tile-review" id="tile-smart-review" type="button"><span class="tile-icon">↻</span><span class="tile-title">스마트 복습</span><small>복습할 단어를 다시 만나요</small></button>
          <button class="home-tile tile-weak" id="tile-weak-review" type="button"><span class="tile-icon">◎</span><span class="tile-title">취약 단어</span><small>어려웠던 단어를 모아 봐요</small></button>
          <button class="home-tile tile-star" id="tile-star-review" type="button"><span class="tile-icon">★</span><span class="tile-title">필수 암기</span><small id="star-review-copy">별점을 준 단어</small></button>
        </div>
      </div>
      <div id="category-picker" hidden>
        <h2 id="picker-title" class="picker-title">오늘의 학습</h2>
        <div id="star-scope" class="star-scope" hidden><p class="star-scope-note">외울 별점을 골라요. 단어 카드의 뒷면 아래 별을 눌러 별점을 줄 수 있어요.</p><div id="star-scope-options" class="star-scope-options"></div></div>
        <div id="category-grid" class="category-grid" aria-label="단어 카테고리"></div>
      </div>
      <div class="quiz-launcher" hidden>
        <p id="quiz-launch-message" class="quiz-launch-message" role="alert" hidden></p>
        <div class="quiz-launch-buttons">
          <button id="start-korean-quiz" class="quiz-launch-button" type="button"><span class="qlb-icon" aria-hidden="true">가</span><span class="qlb-title">뜻 고르기</span><small>20문제</small></button>
          <button id="start-english-quiz" class="quiz-launch-button" type="button"><span class="qlb-icon" aria-hidden="true">A</span><span class="qlb-title">단어 고르기</span><small>20문제</small></button>
          <button id="start-listen-quiz" class="quiz-launch-button" type="button"><span class="qlb-icon" aria-hidden="true">♫</span><span class="qlb-title">듣기 퀴즈</span><small>10문제</small></button>
          <button id="start-speak-quiz" class="quiz-launch-button" type="button"><span class="qlb-icon" aria-hidden="true">🎙</span><span class="qlb-title">말하기 퀴즈</span><small>10문제</small></button>
          <button id="start-spell-quiz" class="quiz-launch-button" type="button"><span class="qlb-icon" aria-hidden="true">⌨</span><span class="qlb-title">철자 완성</span><small>10문제</small></button>
          <button id="start-cloze-quiz" class="quiz-launch-button" type="button"><span class="qlb-icon" aria-hidden="true">＿</span><span class="qlb-title">알맞은 단어 찾기<em class="qlb-badge">고난이도</em></span><small>10문제</small></button>
        </div>
      </div>
    </section>
    <section id="settings-view" class="settings-view" aria-labelledby="settings-title" hidden>
        <h1 id="settings-title">설정</h1>
        <section class="settings-group" aria-labelledby="appearance-settings-title"><h2 id="appearance-settings-title">화면</h2><label class="setting-row"><span><strong>예문·해석 글자 크기</strong><small id="example-font-value"></small></span><input id="setting-example-font" class="range-input" type="range" min="13" max="26" step="1" aria-label="예문·해석 글자 크기"></label><label class="setting-row"><span><strong>다크 모드</strong><small>어두운 배경과 밝은 글씨를 사용해요.</small></span><input id="setting-dark-mode" type="checkbox" role="switch"></label></section>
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
        <label class="setting-row"><span><strong>알맞은 단어 찾기</strong><small>고난이도 · 정답 +2 XP / 오답 -1 XP</small></span><select data-quiz-count="cloze" aria-label="알맞은 단어 찾기 문제 수"></select></label>
        <label class="setting-row"><span><strong>사자성어 퀴즈</strong></span><select data-quiz-count="idiom" aria-label="사자성어 퀴즈 문제 수"></select></label>
        <label class="setting-row"><span><strong>한자 퀴즈</strong></span><select data-quiz-count="hanja" aria-label="한자 퀴즈 문제 수"></select></label>
      </section>
      <section class="settings-group backup-group" aria-labelledby="backup-settings-title"><h2 id="backup-settings-title">백업 · 복원</h2><p class="settings-description">학습 기록, 별점, 설정, 경험치까지 한 파일로 저장해요. 홈 화면 앱을 지우거나 기기를 바꾸기 전에 꼭 백업해 두세요.</p><p id="backup-last" class="backup-last"></p><div class="backup-actions"><button id="backup-export" class="backup-button is-primary" type="button">전체 백업 저장</button><button id="backup-import" class="backup-button" type="button">백업 불러오기</button><input id="backup-file" type="file" accept="application/json,.json" hidden></div><p id="backup-status" class="settings-description" role="status"></p></section>
      <section class="settings-group reset-group" aria-labelledby="reset-settings-title"><h2 id="reset-settings-title">학습 데이터 초기화</h2>
        <p class="settings-description">초기화할 항목을 선택하면 먼저 확인 메시지가 표시돼요.</p>
        <button class="reset-button" data-reset="marks" type="button">단어 학습 데이터 초기화</button>
        <button class="reset-button" data-reset="daily" type="button">오늘의 단어 학습 초기화</button>
        <button class="reset-button" data-reset="quiz" type="button">퀴즈 이력 초기화</button>
        <button class="reset-button reset-all" data-reset="all" type="button">전체 데이터 초기화</button>
      </section>
    </section>
    <section id="scope-view" class="settings-view scope-view" aria-labelledby="scope-title" hidden>
      <h1 id="scope-title">학습 범위</h1>
      <p class="settings-description scope-notice"><b>퀴즈에만 적용돼요.</b> “오늘의 단어 학습”과 “복습”에는 영향을 주지 않아요. 항목마다 따로, 여러 개를 고를 수 있어요.</p>
      <p id="scope-summary" class="scope-summary" aria-live="polite"></p>
      <section class="settings-group scope-group"><div class="scope-heading"><h2>Book</h2><button class="scope-all" data-scope-all="book" type="button">전체 해제</button></div><div id="scope-book" class="scope-chips" role="group" aria-label="Book 선택"></div></section>
      <section class="settings-group scope-group"><div class="scope-heading"><h2>품사</h2><button class="scope-all" data-scope-all="pos" type="button">전체 해제</button></div><div id="scope-pos" class="scope-chips" role="group" aria-label="품사 선택"></div></section>
      <section class="settings-group scope-group"><div class="scope-heading"><h2>Day</h2><button class="scope-all" data-scope-all="day" type="button">전체 해제</button></div><div id="scope-day" class="scope-chips" role="group" aria-label="Day 선택"></div></section>
      <section class="settings-group scope-group"><div class="scope-heading"><h2>중요도</h2><button class="scope-all" data-scope-all="importance" type="button">전체 해제</button></div><div id="scope-importance" class="scope-chips" role="group" aria-label="중요도 선택"></div></section>
      <button id="scope-reset" class="scope-reset" type="button">모두 선택으로 되돌리기</button>
    </section>
    <section id="study" class="study" aria-labelledby="page-title" hidden>
      <div class="intro">
        <button id="back-categories" class="back-button" type="button"><span aria-hidden="true">←</span> 학습 메뉴</button>
        <h1 id="page-title">단어를 하나씩 익혀봐요</h1>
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
              <span id="back-pos" class="back-meta back-pos"></span>
              <span id="back-source" class="back-meta back-source"></span>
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
      <div id="card-stars" class="card-stars" hidden></div>
      <div id="mark-controls" class="mark-controls" aria-label="학습 결과 표시">
        <button class="mark-button mark-hard" data-mark="hard" type="button"><span class="mark-symbol" aria-hidden="true">⚡</span><span>어려움</span><small>10분 후</small></button>
        <button class="mark-button mark-good" data-mark="good" type="button"><span class="mark-symbol" aria-hidden="true">✓</span><span>좋음</span><small>1일 후</small></button>
        <button class="mark-button mark-easy" data-mark="easy" type="button"><span class="mark-symbol" aria-hidden="true">✦</span><span>쉬움</span><small>7일 후</small></button>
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
        <h1 id="quiz-title"></h1>
      <div class="quiz-progress"><span id="quiz-counter"></span><span id="quiz-total"></span></div>
      <div id="quiz-answer-marks" class="quiz-answer-markers" aria-label="문제별 정답 여부"></div>
        <p id="quiz-instruction" class="quiz-instruction"></p>
        <div class="quiz-question-card"><p id="quiz-question" class="quiz-question"></p></div>
        <div id="quiz-options" class="quiz-options" role="group" aria-label="답 보기"></div>
        <p id="quiz-feedback" class="quiz-feedback" aria-live="polite">보기를 선택하세요.</p>
        <button id="quiz-next" class="quiz-next" type="button" disabled>다음 문제</button>
        <div id="quiz-word-card" class="quiz-word-card" aria-label="방금 푼 단어 카드" hidden></div>
      </div>
      <div id="quiz-result" class="quiz-result" hidden>
        <h1>퀴즈 결과</h1>
        <p id="quiz-score" class="quiz-score"></p>
        <p id="quiz-grade" class="quiz-grade"></p>
        <p id="quiz-result-message" class="quiz-result-message"></p>
        <p id="quiz-xp-result" class="quiz-xp-result" aria-live="polite"></p>
        <p id="quiz-xp-detail" class="quiz-xp-detail"></p>
        <div id="quiz-review" class="quiz-review"></div>
        <div class="quiz-result-actions">
          <button id="quiz-retry" class="quiz-next" type="button">같은 유형 다시 풀기</button>
          <button id="quiz-result-home" class="quiz-home-button" type="button">메인 메뉴</button>
        </div>
      </div>
    </section>
    <section id="exam-view" class="quiz-view exam-view" aria-labelledby="exam-title" hidden>
      <button id="exam-home" class="back-button" type="button"><span aria-hidden="true">←</span> 메인 메뉴</button>
      <div id="exam-intro">
        <h1 id="exam-title">종합 테스트</h1><p class="subtitle">6가지 퀴즈 유형에서 총 ${EXAM_QUESTIONS}문제가 나와요. 제한 시간은 ${EXAM_MINUTES}분, 하루 최대 ${EXAM_DAILY_LIMIT}번까지 응시할 수 있어요.</p>
        <ul class="exam-rules"><li>뜻 고르기 · 단어 고르기 · 듣기 · 알맞은 단어 찾기 · 사자성어 · 한자에서 5문제씩 나와요. (학습 범위가 적용돼요)</li><li>시작하면 중간에 나갈 수 없고, 나가면 그 자리에서 시험이 종료돼요.</li><li>정답은 시험이 끝난 뒤에 알려 드려요.</li><li>80점 이상이면 점수 × 3 만큼 경험치를 받아요.</li></ul>
        <p id="exam-attempts" class="exam-attempts"></p>
        <button id="exam-start" class="quiz-next" type="button">시험 시작</button>
        <h3 class="exam-heading">점수 향상 그래프</h3><div id="exam-chart" class="exam-chart"></div>
        <h3 class="exam-heading">점수판</h3><div id="exam-records" class="exam-records"></div>
      </div>
      <div id="exam-play" hidden>
        <p id="exam-timer" class="exam-timer"></p>
        <div class="quiz-progress"><span id="exam-counter"></span><span id="exam-type"></span></div>
        <div id="exam-marks" class="quiz-answer-markers" aria-label="문제별 답 선택 여부"></div>
        <p id="exam-instruction" class="quiz-instruction"></p>
        <div id="exam-card" class="quiz-question-card"><p id="exam-question" class="quiz-question"></p></div>
        <div id="exam-options" class="quiz-options" role="group" aria-label="답 보기"></div>
        <p id="exam-feedback" class="quiz-feedback">정답은 시험이 끝난 뒤에 알려 드려요.</p>
        <div class="exam-nav"><button id="exam-prev" class="quiz-home-button" type="button">이전</button><button id="exam-next" class="quiz-next" type="button">다음 문제</button></div>
      </div>
      <div id="exam-result" class="quiz-result" hidden>
        <h1>종합 테스트 결과</h1>
        <p id="exam-score" class="quiz-score"></p>
        <p id="exam-grade" class="quiz-grade"></p>
        <p id="exam-xp" class="quiz-xp-result" aria-live="polite"></p>
        <p id="exam-xp-detail" class="quiz-xp-detail"></p>
        <div id="exam-review" class="quiz-review"></div>
        <div class="quiz-result-actions"><button id="exam-result-home" class="quiz-home-button" type="button">종합 테스트 메뉴</button></div>
      </div>
    </section>
    <section id="achievements-view" class="quiz-view achievements-view" aria-labelledby="achievements-title" hidden>
      <h1 id="achievements-title">업적</h1><p class="subtitle">달성한 업적과 달성 날짜를 확인해요.</p>
      <p id="achievement-summary" class="achievement-summary"></p>
      <div id="achievement-list"></div>
    </section>
    <footer class="footer"><span class="footer-icon">♡</span> 엄마 아빠는 석현이를 너무나도 사랑해 ♡</footer>
    <nav class="bottom-nav" aria-label="주요 메뉴">
      <button id="nav-home" class="nav-item is-active" type="button" aria-current="page"><span aria-hidden="true">⌂</span>홈</button>
      <button id="nav-scope" class="nav-item" type="button"><span aria-hidden="true">⊞</span>학습 범위</button>
      <button id="nav-achievements" class="nav-item" type="button"><span aria-hidden="true">🏆</span>업적</button>
      <button id="nav-settings" class="nav-item" type="button"><span aria-hidden="true">⚙</span>설정</button>
    </nav>
    <div id="achievement-toast" class="achievement-toast" role="status" aria-live="polite" hidden></div>
    <p id="app-version" class="app-version"></p>
    <div id="update-banner" class="update-banner" role="status" hidden><span id="update-banner-text"></span><button id="update-banner-reload" type="button">새로고침</button></div>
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
const startClozeQuizButton = document.querySelector<HTMLButtonElement>('#start-cloze-quiz')!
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
const puzzleMenu = document.querySelector<HTMLElement>('#puzzle-menu')!
const puzzleGame = document.querySelector<HTMLElement>('#puzzle-game')!
const puzzleLevelLabel = document.querySelector<HTMLElement>('#puzzle-level-label')!
const puzzleModeFill = document.querySelector<HTMLButtonElement>('#puzzle-mode-fill')!
const puzzleModeMark = document.querySelector<HTMLButtonElement>('#puzzle-mode-mark')!
const puzzleStatus = document.querySelector<HTMLParagraphElement>('#puzzle-status')!
const nonoWrap = document.querySelector<HTMLDivElement>('#puzzle-board')!
const nonoGrid = document.querySelector<HTMLDivElement>('#nono-grid')!
const backPosEl = document.querySelector<HTMLSpanElement>('#back-pos')!
const backSourceEl = document.querySelector<HTMLSpanElement>('#back-source')!
const quizWordCard = document.querySelector<HTMLDivElement>('#quiz-word-card')!
const quizLaunchMessage = document.querySelector<HTMLParagraphElement>('#quiz-launch-message')!
const scopeView = document.querySelector<HTMLElement>('#scope-view')!
const wordMeasureCanvas = document.createElement('canvas')

const STARS_KEY = 'wordmaster.stars.v1'
const STAR_SCOPE_KEY = 'wordmaster.star-scope.v1'
const STAR_LEVELS = [1, 2, 3] // 필수 암기 별점 단계
function loadStars(): Record<number, number> {
  try {
    const stored = JSON.parse(localStorage.getItem(STARS_KEY) ?? '{}') as Record<string, unknown>
    return Object.fromEntries(Object.entries(stored).flatMap(([id, level]) => Number.isInteger(Number(id)) && STAR_LEVELS.includes(level as number) ? [[Number(id), level as number]] : []))
  } catch { return {} }
}
function loadStarScope(): number[] {
  try {
    const stored = JSON.parse(localStorage.getItem(STAR_SCOPE_KEY) ?? 'null') as unknown
    return Array.isArray(stored) ? STAR_LEVELS.filter((level) => stored.includes(level)) : [...STAR_LEVELS]
  } catch { return [...STAR_LEVELS] }
}
let stars: Record<number, number> = loadStars() // 필수 암기 별점(1~3). 단어 id별
let starScope: number[] = loadStarScope() // 필수 암기에서 외울 별점 단계
let words: Word[] = []
let scopedWords: Word[] = [] // 학습 범위 안의 단어. 퀴즈만 이 목록을 쓴다
let scope: ScopeExclusions = loadScope()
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
let quizChecked: boolean[] = []
let quizSpellResponses: string[][] = []
let quizSpeechAttempts: number[] = []
let quizSpeechRecognitions: string[] = []
let quizSpeechMessages: string[] = []
let activeSpeechRecognition: SpeechRecognitionLike | null = null
let quizIndex = 0
let quizComplete = false
let quizResultRecorded = false
let quizXpAwarded = false
let chooserMode: 'all' | 'review' | 'weak' | 'star' = 'all'
let selectedStudyDate = new Date()
let calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
let listenAutoPlayedIndex = -1
let exampleTranslations = loadExampleTranslations()
let settings = loadSettings()
let gameState = loadGameState()
document.documentElement.dataset.theme = settings.darkMode ? 'dark' : 'light'

function loadSettings(): AppSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<AppSettings>
    return {
      autoPlayWord: typeof saved.autoPlayWord === 'boolean' ? saved.autoPlayWord : DEFAULT_SETTINGS.autoPlayWord,
      autoShowExamples: typeof saved.autoShowExamples === 'boolean' ? saved.autoShowExamples : DEFAULT_SETTINGS.autoShowExamples,
      darkMode: typeof saved.darkMode === 'boolean' ? saved.darkMode : DEFAULT_SETTINGS.darkMode,
      exampleFontSize: clampExampleFont(saved.exampleFontSize),
      quizCounts: Object.fromEntries(QUIZ_MODES.map((mode) => {
        const value = saved.quizCounts?.[mode]
        return [mode, Number.isInteger(value) && value! >= 10 && value! <= 30 ? value : DEFAULT_SETTINGS.quizCounts[mode]]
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
      achievements: saved.achievements && typeof saved.achievements === 'object' ? Object.fromEntries(Object.entries(saved.achievements).filter(([, value]) => typeof value === 'string' && !Number.isNaN(Date.parse(value)))) : {},
    }
  } catch { return { totalXp: 0, attendanceDays: [], wordMissionDays: [], quizMissionDays: [], quizAnswersByDay: {}, achievements: {} } }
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
  syncAchievements()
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

function applyExampleFont() {
  document.documentElement.style.setProperty('--example-font-size', `${settings.exampleFontSize}px`)
  document.querySelector<HTMLInputElement>('#setting-example-font')!.value = String(settings.exampleFontSize)
  document.querySelector<HTMLElement>('#example-font-value')!.textContent = `${settings.exampleFontSize}px${settings.exampleFontSize === EXAMPLE_FONT.min ? ' (기본)' : ''}`
}

function renderSettings() {
  applyExampleFont()
  document.querySelector<HTMLInputElement>('#setting-dark-mode')!.checked = settings.darkMode
  document.documentElement.dataset.theme = settings.darkMode ? 'dark' : 'light'
  document.querySelector<HTMLInputElement>('#setting-auto-play')!.checked = settings.autoPlayWord
  document.querySelector<HTMLInputElement>('#setting-auto-examples')!.checked = settings.autoShowExamples
  for (const select of document.querySelectorAll<HTMLSelectElement>('[data-quiz-count]')) {
    const mode = select.dataset.quizCount as QuizMode
    select.replaceChildren(...[10, 15, 20, 25, 30].map((count) => {
      const option = document.createElement('option')
      option.value = String(count); option.textContent = `${count}문제`; option.selected = settings.quizCounts[mode] === count
      return option
    }))
  }
}

function setActiveNav(active: 'home' | 'scope' | 'achievements' | 'settings') {
  for (const [name, selector] of [['home', '#nav-home'], ['scope', '#nav-scope'], ['achievements', '#nav-achievements'], ['settings', '#nav-settings']] as const) {
    const button = document.querySelector<HTMLButtonElement>(selector)!
    button.classList.toggle('is-active', name === active)
    if (name === active) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current')
  }
}

function showSettings() {
  document.querySelector<HTMLElement>('#exam-view')!.hidden = true
  document.querySelector<HTMLElement>('#achievements-view')!.hidden = true
  categoryView.hidden = true; studyView.hidden = true; quizView.hidden = true; scopeView.hidden = true
  document.querySelector<HTMLElement>('#settings-view')!.hidden = false
  setActiveNav('settings')
  renderSettings()
}

function showScope() {
  activeSpeechRecognition?.abort(); activeSpeechRecognition = null
  document.querySelector<HTMLElement>('#exam-view')!.hidden = true
  document.querySelector<HTMLElement>('#achievements-view')!.hidden = true
  categoryView.hidden = true; studyView.hidden = true; quizView.hidden = true
  document.querySelector<HTMLElement>('#settings-view')!.hidden = true
  scopeView.hidden = false
  setActiveNav('scope')
  renderScope()
}

function showHome() {
  document.querySelector<HTMLElement>('#settings-view')!.hidden = true
  scopeView.hidden = true
  setActiveNav('home')
  returnToMenu()
}

function resetData(kind: 'marks' | 'daily' | 'quiz' | 'all') {
  const labels = { marks: '단어 학습 데이터(어려움/좋음/쉬움 표시)', daily: '오늘의 단어 학습 기록', quiz: '퀴즈 이력', all: '단어 학습 데이터, 오늘의 학습 기록, 퀴즈 이력, 종합 테스트 점수, 별점과 경험치' }
  if (!window.confirm(`${labels[kind]}을(를) 초기화할까요? 이 작업은 되돌릴 수 없습니다.`)) return
  try {
    if (kind === 'marks' || kind === 'all') { localStorage.removeItem(MARKS_KEY); marks.clear(); scheduledReviewIds.clear() }
    if (kind === 'daily' || kind === 'all') {
      for (const key of Object.keys(localStorage)) if (key.startsWith('wordmaster.daily.')) localStorage.removeItem(key)
      localStorage.removeItem(COMPLETED_DAYS_KEY)
    }
    if (kind === 'quiz' || kind === 'all') localStorage.removeItem(QUIZ_HISTORY_KEY)
    if (kind === 'all') {
      gameState = { totalXp: 0, attendanceDays: [], wordMissionDays: [], quizMissionDays: [], quizAnswersByDay: {}, achievements: {} }
      localStorage.removeItem(GAME_STATE_KEY)
      examStore = emptyExamStore(); localStorage.removeItem(EXAM_KEY)
      stars = {}; localStorage.removeItem(STARS_KEY)
    }
  } catch { statusEl.textContent = '일부 데이터를 초기화하지 못했습니다.' }
  renderDailyGoal(); renderDashboard(); renderCategories(); render()
  renderGameProfile(); renderMissions()
  statusEl.textContent = `${labels[kind]}을(를) 초기화했습니다.`
}

document.querySelector<HTMLButtonElement>('#nav-home')!.addEventListener('click', showHome)
document.querySelector<HTMLButtonElement>('#nav-scope')!.addEventListener('click', showScope)
document.querySelector<HTMLButtonElement>('#nav-settings')!.addEventListener('click', showSettings)
document.querySelector<HTMLInputElement>('#setting-dark-mode')!.addEventListener('change', (event) => { settings.darkMode = (event.currentTarget as HTMLInputElement).checked; document.documentElement.dataset.theme = settings.darkMode ? 'dark' : 'light'; saveSettings() })
document.querySelector<HTMLInputElement>('#setting-example-font')!.addEventListener('input', (event) => { settings.exampleFontSize = clampExampleFont(Number((event.currentTarget as HTMLInputElement).value)); saveSettings(); applyExampleFont() })
document.querySelector<HTMLInputElement>('#setting-auto-play')!.addEventListener('change', (event) => { settings.autoPlayWord = (event.currentTarget as HTMLInputElement).checked; saveSettings() })
document.querySelector<HTMLInputElement>('#setting-auto-examples')!.addEventListener('change', (event) => { settings.autoShowExamples = (event.currentTarget as HTMLInputElement).checked; saveSettings() })
document.querySelectorAll<HTMLSelectElement>('[data-quiz-count]').forEach((select) => select.addEventListener('change', () => { settings.quizCounts[select.dataset.quizCount as QuizMode] = Number(select.value); saveSettings(); updateQuizLaunchLabels() }))
document.querySelectorAll<HTMLButtonElement>('[data-reset]').forEach((button) => button.addEventListener('click', () => resetData(button.dataset.reset as 'marks' | 'daily' | 'quiz' | 'all')))

// ---- 필수 암기 (별점) ----
const cardStarsEl = document.querySelector<HTMLDivElement>('#card-stars')!
function saveStars() { try { localStorage.setItem(STARS_KEY, JSON.stringify(stars)) } catch { statusEl.textContent = '별점을 저장하지 못했습니다.' } }
function saveStarScope() { try { localStorage.setItem(STAR_SCOPE_KEY, JSON.stringify(starScope)) } catch { statusEl.textContent = '필수 암기 설정을 저장하지 못했습니다.' } }

/** 필수 암기 대상: 선택한 별점이 있는 단어(학습 범위와 무관). */
function starredWords() { return words.filter((word) => starScope.includes(stars[word.id] ?? 0)) }

/** 별을 누르면 그 개수로 정하고, 지금 개수와 같은 별을 다시 누르면 별점을 지운다. */
function setStars(word: Word, value: number) {
  if (stars[word.id] === value) delete stars[word.id]
  else stars[word.id] = value
  saveStars(); updateStarCounts(); renderStarScopeOptions()
}

/** 별점(★ 1~3) 버튼을 그린다. 학습 카드·퀴즈 단어 카드 모두 같은 별점을 쓴다. */
function renderStarRating(container: HTMLElement, word: Word) {
  const current = stars[word.id] ?? 0
  container.setAttribute('role', 'group')
  container.setAttribute('aria-label', `${word.word} 필수 암기 별점`)
  container.title = '필수 암기 별점 · 같은 별을 다시 누르면 해제'
  container.replaceChildren(...STAR_LEVELS.map((level) => {
    const button = document.createElement('button'); button.type = 'button'
    button.className = `star-button${level <= current ? ' is-on' : ''}`
    button.textContent = level <= current ? '★' : '☆'
    button.setAttribute('aria-label', `별 ${level}개${level === current ? ' (누르면 해제)' : ''}`)
    button.setAttribute('aria-pressed', String(level === current))
    button.addEventListener('click', () => { setStars(word, level); renderStarRating(container, word) })
    return button
  }))
}

function updateStarCounts() {
  const levels = [...starScope].sort((a, b) => a - b).map((level) => '★'.repeat(level)).join(' · ')
  document.querySelector<HTMLElement>('#star-review-copy')!.textContent = starScope.length ? `${levels} · ${starredWords().length}개` : '외울 별을 선택해 주세요'
}

function renderStarScopeOptions() {
  document.querySelector<HTMLElement>('#star-scope')!.hidden = chooserMode !== 'star'
  const container = document.querySelector<HTMLElement>('#star-scope-options')!
  container.replaceChildren(...STAR_LEVELS.map((level) => {
    const label = document.createElement('label'); label.className = 'star-scope-option'
    const input = document.createElement('input'); input.type = 'checkbox'; input.value = String(level); input.checked = starScope.includes(level)
    input.addEventListener('change', () => {
      starScope = [...container.querySelectorAll<HTMLInputElement>('input:checked')].map((item) => Number(item.value))
      saveStarScope(); updateStarCounts(); renderCategories()
    })
    label.append(input, document.createTextNode(`${'★'.repeat(level)} (${words.filter((word) => stars[word.id] === level).length}개)`)); return label
  }))
}

document.querySelector<HTMLButtonElement>('#tile-star-review')!.addEventListener('click', () => showCategoryPicker('star', '필수 암기 · 별점을 준 단어'))

// ---- 업적 ----
const LEVEL_ACHIEVEMENTS = [5, 10, 15, 20, 25, 30]
const QUIZ_ACHIEVEMENT_SCORES = [90, 95, 100]
const QUIZ_ACHIEVEMENT_COUNT = 30 // 30문제 퀴즈만 인정
const STREAK_ACHIEVEMENTS = [10, 25, 50, 100, 200]
const EXAM_STREAK_ACHIEVEMENTS = [1, 3, 5]
const EXAM_TOTAL_ACHIEVEMENTS = [5, 10, 20]
const EXAM_PASS_SCORE = 90
const WORD_GOAL = 20 // 오늘의 학습 목표(단어 수)
let achievementToastsOn = false // 앱을 열 때 한꺼번에 소급 달성되는 업적은 알림을 띄우지 않는다
let achievementToastTimer = 0

function achievementLabel(id: string): string {
  const [kind, a, b] = id.split(':')
  if (kind === 'level') return `레벨 ${a} 달성`
  if (kind === 'quiz') return `${quizModeLabel(a as QuizMode)} ${b}점 (30문제)`
  if (kind === 'exam') return a === 'perfect' ? '종합 테스트 100점 달성' : a === 'streak' ? `종합 테스트 연속 90점 이상 ${b}회` : `종합 테스트 누적 90점 이상 ${b}회`
  return `목표 ${a}일 연속 달성`
}

function showAchievementToast(id: string) {
  if (!achievementToastsOn) return
  const toast = document.querySelector<HTMLElement>('#achievement-toast')!
  toast.textContent = `🏆 업적 달성: ${achievementLabel(id)}`
  toast.hidden = false
  window.clearTimeout(achievementToastTimer)
  achievementToastTimer = window.setTimeout(() => { toast.hidden = true }, 4200)
}

function unlockAchievement(id: string, when = new Date()) {
  if (gameState.achievements[id]) return
  gameState.achievements[id] = when.toISOString()
  saveGameState()
  showAchievementToast(id)
}

/** 종합 테스트 기록에서 현재 연속 90점 이상 횟수와 누적 90점 이상 횟수를 센다. */
function examStats() {
  const ordered = examStore.records.slice().sort((a, b) => a.at.localeCompare(b.at))
  let streak = 0
  for (let index = ordered.length - 1; index >= 0 && ordered[index].score >= EXAM_PASS_SCORE; index--) streak++
  return { streak, total: ordered.filter((record) => record.score >= EXAM_PASS_SCORE).length }
}

function checkExamAchievements(score: number, when: Date) {
  const { streak, total } = examStats()
  for (const target of EXAM_STREAK_ACHIEVEMENTS) if (streak >= target) unlockAchievement(`exam:streak:${target}`, when)
  for (const target of EXAM_TOTAL_ACHIEVEMENTS) if (total >= target) unlockAchievement(`exam:total:${target}`, when)
  if (score >= 100) unlockAchievement('exam:perfect', when)
}

function dayNumber(dateKey: string) {
  const [year, month, day] = dateKey.split('-').map(Number)
  return Math.round(Date.UTC(year, month - 1, day) / 86_400_000)
}

/** '오늘의 학습 목표'(단어 목표) 달성일을 연속 구간으로 묶는다. */
function goalRuns() {
  const days = [...new Set(gameState.wordMissionDays)].sort()
  const runs: string[][] = []
  for (const day of days) {
    const last = runs[runs.length - 1]
    if (last && dayNumber(day) - dayNumber(last[last.length - 1]) === 1) last.push(day)
    else runs.push([day])
  }
  return runs
}

/** 오늘(또는 어제)까지 이어지고 있는 연속 달성일 수. */
function currentGoalStreak() {
  const run = goalRuns().pop()
  if (!run) return 0
  const gap = dayNumber(localDateKey()) - dayNumber(run[run.length - 1])
  return gap <= 1 ? run.length : 0
}

function syncAchievements() {
  const { level } = levelInfo()
  for (const target of LEVEL_ACHIEVEMENTS) if (level >= target) unlockAchievement(`level:${target}`)
  // 연속 달성은 기록된 날짜로 소급해서, 달성한 그날을 달성일로 남긴다.
  for (const run of goalRuns()) {
    for (const target of STREAK_ACHIEVEMENTS) {
      const id = `streak:${target}`
      if (run.length >= target && !gameState.achievements[id]) {
        const [year, month, day] = run[target - 1].split('-').map(Number)
        unlockAchievement(id, new Date(year, month - 1, day, 12))
      }
    }
  }
}

/** 퀴즈 업적: 30문제를 학습 범위 '전체'로 풀어 90·95·100점 이상을 받으면 그 유형의 업적이 열린다. */
function isFullScope(mode: QuizMode) {
  if (mode === 'hanja' || mode === 'idiom') return true // 이 두 유형은 학습 범위의 영향을 받지 않는다
  return SCOPE_GROUPS.every((group) => scope[group].length === 0)
}

function checkQuizAchievements(mode: QuizMode, questionCount: number, score: number, fullScope: boolean) {
  if (!fullScope || questionCount !== QUIZ_ACHIEVEMENT_COUNT) return
  for (const target of QUIZ_ACHIEVEMENT_SCORES) if (score >= target) unlockAchievement(`quiz:${mode}:${target}`)
}

function formatAchievementDate(iso: string) {
  const date = new Date(iso)
  return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`
}

function renderAchievements() {
  const { level } = levelInfo()
  const streak = currentGoalStreak()
  let total = 0
  let done = 0
  const sections: HTMLElement[] = []
  const makeSection = (title: string, note: string, items: { id: string; name: string; progress: string }[]) => {
    const section = document.createElement('section'); section.className = 'achievement-section'
    const heading = document.createElement('h2'); heading.textContent = title; section.append(heading)
    if (note) { const small = document.createElement('p'); small.className = 'achievement-note'; small.textContent = note; section.append(small) }
    const grid = document.createElement('div'); grid.className = 'achievement-grid'
    for (const item of items) {
      const unlocked = gameState.achievements[item.id]
      total += 1; if (unlocked) done += 1
      const card = document.createElement('div'); card.className = `achievement-item${unlocked ? ' is-unlocked' : ''}`
      const icon = document.createElement('span'); icon.className = 'achievement-icon'; icon.textContent = unlocked ? '🏆' : '🔒'
      const name = document.createElement('strong'); name.textContent = item.name
      const state = document.createElement('small'); state.textContent = unlocked ? `${formatAchievementDate(unlocked)} 달성` : item.progress
      card.append(icon, name, state); grid.append(card)
    }
    section.append(grid); sections.push(section)
  }
  makeSection('레벨', '', LEVEL_ACHIEVEMENTS.map((target) => ({ id: `level:${target}`, name: `레벨 ${target}`, progress: `현재 레벨 ${level}` })))
  for (const mode of QUIZ_MODES) {
    makeSection(`퀴즈 · ${quizModeLabel(mode)}`, '30문제 · 학습 범위 전체에서만 달성돼요', QUIZ_ACHIEVEMENT_SCORES.map((score) => ({ id: `quiz:${mode}:${score}`, name: `${score}점`, progress: '미달성' })))
  }
  const exam = examStats()
  makeSection('종합 테스트', '30문제 종합 테스트에서 90점 이상을 받아야 해요', [
    ...EXAM_STREAK_ACHIEVEMENTS.map((target) => ({ id: `exam:streak:${target}`, name: `연속 90점 이상 ${target}회`, progress: `현재 ${Math.min(exam.streak, target)} / ${target}회 연속` })),
    ...EXAM_TOTAL_ACHIEVEMENTS.map((target) => ({ id: `exam:total:${target}`, name: `누적 90점 이상 ${target}회`, progress: `현재 ${Math.min(exam.total, target)} / ${target}회` })),
    { id: 'exam:perfect', name: '100점 달성', progress: '미달성' },
  ])
  makeSection('매일 학습 목표', `오늘의 학습 목표(단어 ${WORD_GOAL}개)를 연속으로 달성해요 · 현재 ${streak}일 연속`, STREAK_ACHIEVEMENTS.map((target) => ({ id: `streak:${target}`, name: `연속 ${target}일`, progress: `현재 ${Math.min(streak, target)} / ${target}일` })))
  document.querySelector<HTMLElement>('#achievement-summary')!.textContent = `달성 ${done} / ${total}`
  document.querySelector<HTMLElement>('#achievement-list')!.replaceChildren(...sections)
}

function showAchievementsPage() {
  activeSpeechRecognition?.abort(); activeSpeechRecognition = null
  for (const view of [categoryView, studyView, quizView, scopeView, document.querySelector<HTMLElement>('#settings-view')!, document.querySelector<HTMLElement>('#puzzle-view')!, document.querySelector<HTMLElement>('#exam-view')!]) view.hidden = true
  document.querySelector<HTMLElement>('#achievements-view')!.hidden = false
  setActiveNav('achievements')
  renderAchievements()
  window.scrollTo({ top: 0 })
}
document.querySelector<HTMLButtonElement>('#nav-achievements')!.addEventListener('click', showAchievementsPage)

// ---- 종합 테스트 ----
type ExamQuestion = QuizQuestion & { mode: QuizMode }
const EXAM_MODES: QuizMode[] = ['ko', 'en', 'listen', 'cloze', 'idiom', 'hanja']
const EXAM_PER_MODE = EXAM_QUESTIONS / EXAM_MODES.length
const EXAM_XP_MIN_SCORE = 80
const EXAM_XP_PER_POINT = 3
const EXAM_TITLES: Record<QuizMode, string> = { ko: '뜻 고르기', en: '단어 고르기', listen: '듣기 퀴즈', speak: '말하기 퀴즈', spell: '철자 완성', cloze: '알맞은 단어 찾기', hanja: '한자 퀴즈', idiom: '사자성어 퀴즈' }
const EXAM_INSTRUCTIONS: Partial<Record<QuizMode, string>> = { ko: '영어 단어에 맞는 한글 뜻을 고르세요.', en: '한글 뜻에 맞는 영어 단어를 고르세요.', listen: '단어의 발음을 듣고 알맞은 뜻을 고르세요.', cloze: '빈칸에 들어갈 알맞은 단어를 고르세요.', hanja: '한자에 맞는 뜻을 고르세요.', idiom: '사자성어에 맞는 뜻을 고르세요.' }
const ex = (selector: string) => document.querySelector<HTMLElement>(selector)!
let examStore: ExamStore = emptyExamStore()
let examQuestions: ExamQuestion[] = []
let examAnswers: Array<number | null> = []
let examIndex = 0
let examRunning = false
let examStarting = false
let examDeadline = 0
let examTimerId = 0
let examResult: { score: number; correct: number; xp: number; reason?: 'timeout' | 'exit' } | null = null

function examAttemptsLeft() { return Math.max(0, EXAM_DAILY_LIMIT - (examStore.attempts[localDateKey()] ?? 0)) }

function renderExamIntro() {
  const left = examAttemptsLeft()
  ex('#exam-attempts').textContent = examRunning ? '시험이 진행 중이에요.' : `오늘 남은 응시 횟수 ${left} / ${EXAM_DAILY_LIMIT}`
  ;(ex('#exam-start') as HTMLButtonElement).disabled = left <= 0 || examRunning
  const chart = buildExamChart(examStore.records)
  ex('#exam-chart').replaceChildren(...(chart ? [chart] : [Object.assign(document.createElement('p'), { className: 'exam-empty', textContent: '시험을 2번 이상 보면 점수 향상 그래프가 나타나요.' })]))
  const rows = examStore.records.slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30)
  ex('#exam-records').replaceChildren(...(rows.length ? rows.map((record) => {
    const row = document.createElement('div'); row.className = 'exam-record-row'
    const date = document.createElement('span'); date.textContent = formatExamDate(record.at)
    const note = document.createElement('small'); note.textContent = record.reason === 'timeout' ? '시간 종료' : record.reason === 'exit' ? '중도 종료' : record.reason === 'aborted' ? '비정상 종료' : ''
    const detail = document.createElement('small'); detail.textContent = `${record.correct}/${record.total}`
    const score = document.createElement('strong'); score.textContent = `${record.score}점`
    row.append(date, note, detail, score); return row
  }) : [Object.assign(document.createElement('p'), { className: 'exam-empty', textContent: '아직 시험 기록이 없어요.' })]))
}

function renderExamTile() {
  const left = examAttemptsLeft()
  ex('#exam-tile-copy').textContent = left > 0 ? `${EXAM_QUESTIONS}문제 · ${EXAM_MINUTES}분 · 오늘 ${left}회 남음` : '오늘 응시를 모두 마쳤어요'
}

function showExamPage() {
  activeSpeechRecognition?.abort(); activeSpeechRecognition = null
  for (const view of [categoryView, studyView, quizView, scopeView, ex('#settings-view'), ex('#puzzle-view'), ex('#achievements-view')]) view.hidden = true
  ex('#exam-view').hidden = false
  setActiveNav('home')
  ex('#exam-intro').hidden = false; ex('#exam-play').hidden = true; ex('#exam-result').hidden = true
  window.scrollTo({ top: 0 })
  renderExamIntro()
}

/** 유형마다 정해진 수만큼 뽑는다. 만들 수 없는 유형이 있으면 만들 수 있는 유형에서 모자란 만큼 더 뽑는다. */
function makeExamQuestions(): ExamQuestion[] {
  const eligible = EXAM_MODES.filter((mode) => quizPool(mode).length >= 10)
  const made: ExamQuestion[] = []
  const build = (mode: QuizMode, count: number) => {
    const list = makeQuizQuestions(mode, count)
    for (const question of list) made.push({ ...question, mode })
    return list.length
  }
  const working: QuizMode[] = []
  for (const mode of eligible) if (build(mode, EXAM_PER_MODE) > 0) working.push(mode)
  for (let round = 0; round < 6 && made.length < EXAM_QUESTIONS && working.length; round++) {
    const mode = working[round % working.length]
    const have = new Set(made.filter((item) => item.mode === mode).map((item) => item.answer.id))
    const extra = makeQuizQuestions(mode, EXAM_QUESTIONS).filter((item) => !have.has(item.answer.id)).slice(0, EXAM_QUESTIONS - made.length)
    for (const question of extra) made.push({ ...question, mode })
  }
  // 유형 순서대로 묶어서 내고, 같은 유형 안에서만 무작위
  const order = new Map(EXAM_MODES.map((mode, index) => [mode, index]))
  return made.sort((a, b) => (order.get(a.mode) ?? 0) - (order.get(b.mode) ?? 0)).slice(0, EXAM_QUESTIONS)
}

function formatClock(totalSeconds: number) {
  const seconds = Math.max(0, totalSeconds)
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

function updateExamTimer() {
  const remaining = Math.ceil((examDeadline - Date.now()) / 1000)
  const timer = ex('#exam-timer')
  timer.textContent = `남은 시간 ${formatClock(remaining)}`
  timer.classList.toggle('is-urgent', remaining <= 300)
  if (remaining <= 0 && examRunning) finishExam('timeout')
}

function startExam() {
  if (examStarting || examRunning) return
  if (examAttemptsLeft() <= 0) { ex('#exam-attempts').textContent = `오늘은 ${EXAM_DAILY_LIMIT}번 모두 응시했어요. 내일 다시 도전해 주세요.`; return }
  if (!window.confirm(`종합 테스트를 시작할까요?\n\n· ${EXAM_QUESTIONS}문제, 제한 시간 ${EXAM_MINUTES}분\n· 80점 이상이면 점수 × 3 경험치\n· 시작하면 나갈 수 없고, 나가면 바로 종료돼요 (풀지 못한 문제는 오답)`)) return
  examStarting = true
  try {
    const next = makeExamQuestions()
    if (next.length < EXAM_QUESTIONS) { ex('#exam-attempts').textContent = `현재 학습 범위에서 ${EXAM_QUESTIONS}문제를 만들 수 없어요. 학습 범위를 넓혀 주세요.`; return }
    const day = localDateKey()
    examStore.attempts[day] = (examStore.attempts[day] ?? 0) + 1
    examStore.inProgress = { day, startedAt: new Date().toISOString() }
    saveExamStore(examStore)
    examQuestions = next; examAnswers = Array(next.length).fill(null); examIndex = 0; examResult = null; examRunning = true
    examDeadline = Date.now() + EXAM_MINUTES * 60 * 1000
    window.clearInterval(examTimerId); examTimerId = window.setInterval(updateExamTimer, 500)
    ex('#exam-intro').hidden = true; ex('#exam-result').hidden = true; ex('#exam-play').hidden = false
    window.scrollTo({ top: 0 })
    renderExamQuestion(true)
    renderExamTile()
  } catch { ex('#exam-attempts').textContent = '시험을 시작하지 못했어요. 다시 시도해 주세요.' }
  finally { examStarting = false }
}

function examOptionLabel(option: Word, mode: QuizMode) { return choosesMeaning(mode) ? option.meaning : option.word }

function renderExamQuestion(autoPlay = false) {
  const question = examQuestions[examIndex]
  if (!question) return
  const mode = question.mode
  const selected = examAnswers[examIndex]
  updateExamTimer()
  ex('#exam-counter').textContent = `${String(examIndex + 1).padStart(2, '0')} / ${examQuestions.length}`
  ex('#exam-type').textContent = EXAM_TITLES[mode]
  ex('#exam-marks').replaceChildren(...examQuestions.map((_, index) => {
    const mark = document.createElement('span'); mark.className = `quiz-answer-mark${examAnswers[index] !== null ? ' is-selected' : ''}${index === examIndex ? ' is-current' : ''}`
    mark.textContent = examAnswers[index] !== null ? '●' : '○'; mark.setAttribute('aria-label', `${index + 1}번 ${examAnswers[index] !== null ? '답 선택함' : '미선택'}`)
    return mark
  }))
  ex('#exam-instruction').textContent = `[${EXAM_TITLES[mode]}] ${EXAM_INSTRUCTIONS[mode] ?? ''}`
  const questionEl = ex('#exam-question')
  questionEl.textContent = mode === 'cloze' && question.cloze ? question.cloze.blank : showsWordPrompt(mode) ? question.answer.word : mode === 'listen' ? '발음을 듣고 뜻을 골라 보세요' : question.answer.meaning
  questionEl.classList.toggle('is-listen-prompt', mode === 'listen')
  questionEl.classList.toggle('is-hanja-prompt', mode === 'hanja' || mode === 'idiom')
  questionEl.classList.toggle('is-cloze-prompt', mode === 'cloze')
  const card = ex('#exam-card')
  card.querySelectorAll('.quiz-question-sub, .listen-play').forEach((node) => node.remove())
  const sub = mode === 'idiom' ? question.answer.note : mode === 'cloze' ? question.cloze?.korean : ''
  if (sub) { const subEl = document.createElement('p'); subEl.className = 'quiz-question-sub'; subEl.textContent = sub; questionEl.after(subEl) }
  if (mode === 'listen') {
    const play = document.createElement('button'); play.className = 'listen-play'; play.type = 'button'; play.textContent = '▶ 발음 듣기'
    play.addEventListener('click', () => speakQuizWord(question.answer)); card.append(play)
    if (autoPlay) speakQuizWord(question.answer)
  }
  ex('#exam-options').replaceChildren(...question.options.map((option, optionIndex) => {
    const button = document.createElement('button'); button.className = `quiz-option${selected === option.id ? ' is-selected' : ''}`; button.type = 'button'
    button.setAttribute('aria-pressed', String(selected === option.id))
    button.innerHTML = `<span class="quiz-option-number">${String.fromCharCode(65 + optionIndex)}</span>`
    const label = document.createElement('span'); label.className = 'quiz-option-label'; label.textContent = examOptionLabel(option, mode)
    button.append(label)
    button.addEventListener('click', () => { examAnswers[examIndex] = option.id; renderExamQuestion() })
    return button
  }))
  ;(ex('#exam-prev') as HTMLButtonElement).disabled = examIndex === 0
  ex('#exam-next').textContent = examIndex === examQuestions.length - 1 ? '제출' : selected === null ? '건너뛰기' : '다음 문제'
}

/** 시험을 끝내고 점수를 점수판에 기록한다. 풀지 못한 문제는 오답으로 센다. */
function finishExam(reason?: 'timeout' | 'exit') {
  if (!examRunning) return
  examRunning = false
  window.clearInterval(examTimerId)
  const correct = examQuestions.reduce((sum, question, index) => sum + Number(examAnswers[index] === question.answer.id), 0)
  const total = examQuestions.length
  const score = Math.round(correct / total * 100)
  const now = new Date()
  examStore.records.push({ id: `${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`, at: now.toISOString(), day: localDateKey(now), score, correct, total, ...(reason ? { reason } : {}) })
  examStore.records = examStore.records.slice(-200)
  examStore.inProgress = null
  saveExamStore(examStore)
  checkExamAchievements(score, now)
  const xp = score >= EXAM_XP_MIN_SCORE ? score * EXAM_XP_PER_POINT : 0
  if (xp > 0) { awardXp(xp); renderGameProfile(); renderMissions() }
  examResult = { score, correct, xp, reason }
  renderExamTile()
  if (reason !== 'exit') renderExamResult()
}

function renderExamResult() {
  if (!examResult) return
  const { score, correct, xp, reason } = examResult
  ex('#exam-play').hidden = true; ex('#exam-intro').hidden = true; ex('#exam-result').hidden = false
  ex('#exam-score').textContent = `${score}점 (${correct}/${examQuestions.length})`
  ex('#exam-grade').textContent = reason === 'timeout' ? '시간 종료' : '종합 테스트'
  ex('#exam-xp').textContent = xp > 0 ? `경험치 +${xp} XP 획득` : `${EXAM_XP_MIN_SCORE}점 이상이면 경험치를 받아요`
  ex('#exam-xp-detail').textContent = `점수판에 기록했어요 · 남은 응시 횟수 ${examAttemptsLeft()} / ${EXAM_DAILY_LIMIT}`
  const missed = examQuestions.flatMap((question, index) => (examAnswers[index] === question.answer.id ? [] : [{ question, index, picked: question.options.find((option) => option.id === examAnswers[index]) }]))
  ex('#exam-review').replaceChildren(...(missed.length ? missed.map(({ question, index, picked }) => {
    const mode = question.mode
    const item = document.createElement('article'); item.className = 'quiz-review-item'
    const heading = document.createElement('h3')
    heading.textContent = `${index + 1}. [${EXAM_TITLES[mode]}] ${mode === 'cloze' ? (question.cloze?.blank ?? question.answer.word) : showsWordPrompt(mode) || mode === 'listen' ? question.answer.word : question.answer.meaning}`
    const mine = document.createElement('p'); mine.textContent = `내 답: ${picked ? examOptionLabel(picked, mode) : '선택 안 함'}`
    const right = document.createElement('p'); right.className = 'quiz-correct-answer'; right.textContent = `정답: ${examOptionLabel(question.answer, mode)}`
    item.append(heading, mine, right); return item
  }) : [Object.assign(document.createElement('p'), { className: 'quiz-perfect-message', textContent: '틀린 문제가 없습니다.' })]))
  window.scrollTo({ top: 0 })
}

ex('#tile-exam').addEventListener('click', showExamPage)
ex('#exam-start').addEventListener('click', startExam)
ex('#exam-home').addEventListener('click', returnToMenu)
ex('#exam-result-home').addEventListener('click', showExamPage)
ex('#exam-prev').addEventListener('click', () => { if (examIndex > 0) { examIndex--; renderExamQuestion() } })
ex('#exam-next').addEventListener('click', () => {
  if (examIndex === examQuestions.length - 1) {
    const blank = examAnswers.filter((answer) => answer === null).length
    if (blank > 0 && !window.confirm(`아직 답하지 않은 문제가 ${blank}개 있어요. 그대로 제출할까요?`)) return
    finishExam()
  } else { examIndex++; renderExamQuestion(true) }
})
// 시험 중 다른 화면으로 나가려 하면 경고하고, 확인하면 그 자리에서 시험을 종료한다.
document.addEventListener('click', (event) => {
  if (!examRunning) return
  const target = event.target as HTMLElement | null
  if (!target?.closest('.bottom-nav .nav-item, #exam-home, .brand')) return
  if (!window.confirm('정말 나가시겠어요?\n\n시험을 나가면 바로 종료되고, 풀지 못한 문제는 오답으로 처리돼 점수가 기록돼요.')) { event.preventDefault(); event.stopPropagation(); return }
  finishExam('exit')
}, true)
window.addEventListener('beforeunload', (event) => { if (examRunning) { event.preventDefault(); event.returnValue = '' } })

// ---- 백업 · 복원 ----
function formatBackupDate(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('ko-KR', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
}
function renderBackupInfo() {
  let last = ''
  try { last = localStorage.getItem(LAST_BACKUP_KEY) ?? '' } catch { /* ignore */ }
  document.querySelector<HTMLElement>('#backup-last')!.textContent = last ? `마지막 백업: ${formatBackupDate(last)}` : '아직 백업한 적이 없어요.'
}
document.querySelector<HTMLButtonElement>('#backup-export')!.addEventListener('click', () => {
  const status = document.querySelector<HTMLElement>('#backup-status')!
  try {
    const blob = new Blob([createFullBackup()], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const now = new Date(); const pad = (n: number) => String(n).padStart(2, '0')
    const link = document.createElement('a')
    link.href = url; link.download = `wordmaster-backup-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.json`
    document.body.append(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 10000)
    try { localStorage.setItem(LAST_BACKUP_KEY, now.toISOString()) } catch { /* ignore */ }
    status.textContent = '백업 파일을 저장했어요. 파일 앱이나 클라우드에 잘 보관해 주세요.'; renderBackupInfo()
  } catch { status.textContent = '백업 파일을 만들지 못했어요. 다시 시도해 주세요.' }
})
document.querySelector<HTMLButtonElement>('#backup-import')!.addEventListener('click', () => document.querySelector<HTMLInputElement>('#backup-file')!.click())
document.querySelector<HTMLInputElement>('#backup-file')!.addEventListener('change', async (event) => {
  const input = event.currentTarget as HTMLInputElement
  const file = input.files?.[0]; input.value = ''
  if (!file) return
  const status = document.querySelector<HTMLElement>('#backup-status')!
  try {
    const parsed = parseFullBackup(await file.text())
    const when = parsed.exportedAt ? formatBackupDate(parsed.exportedAt) : '날짜 알 수 없음'
    if (!window.confirm(`백업(${when})으로 복원할까요?\n\n지금 기기의 학습 기록이 모두 이 백업 내용으로 바뀌어요.`)) return
    restoreFullBackup(parsed)
    status.textContent = '복원했어요. 앱을 다시 불러옵니다.'
    window.setTimeout(() => window.location.reload(), 600)
  } catch (error) { status.textContent = error instanceof Error && error.message ? error.message : '백업 파일을 읽지 못했어요.' }
})
renderBackupInfo()

// ---- 새 버전 알림 ----
const APP_VERSION = __APP_VERSION__ // 빌드한 커밋 번호('dev'는 로컬 개발)
const APP_BUILT_AT = __APP_BUILT_AT__
const UPDATE_CHECK_MS = 10 * 60_000
let latestVersion = ''
function renderAppVersion() {
  const built = new Date(APP_BUILT_AT)
  const builtText = Number.isNaN(built.getTime()) ? '' : ` · ${built.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })} 빌드`
  document.querySelector<HTMLElement>('#app-version')!.textContent = `v ${APP_VERSION}${builtText}`
}
/** 서버의 version.json(배포 때 함께 올라감)과 지금 화면의 버전을 비교해, 다르면 새로고침 안내를 띄운다. */
async function checkForUpdate() {
  if (APP_VERSION === 'dev') return
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!response.ok) return
    const data = (await response.json()) as { version?: unknown }
    if (typeof data.version !== 'string' || !data.version || data.version === APP_VERSION) return
    latestVersion = data.version
    document.querySelector<HTMLElement>('#update-banner-text')!.textContent = `새 버전이 있어요 (${data.version})`
    document.querySelector<HTMLElement>('#update-banner')!.hidden = false
  } catch { /* 오프라인이거나 version.json이 없으면 조용히 넘어간다 */ }
}
document.querySelector<HTMLButtonElement>('#update-banner-reload')!.addEventListener('click', () => {
  const url = new URL(window.location.href)
  if (latestVersion) url.searchParams.set('v', latestVersion) // 주소를 바꿔 홈 화면 앱의 캐시된 index.html도 새로 받게 한다
  window.location.replace(url.toString())
})
renderAppVersion()
void checkForUpdate()
window.setInterval(() => { void checkForUpdate() }, UPDATE_CHECK_MS)
document.addEventListener('visibilitychange', () => { if (!document.hidden) void checkForUpdate() })

// ---- 학습 범위 (Book / 품사 / Day / 중요도) ----
function loadScope(): ScopeExclusions {
  try { return normalizeExclusions(JSON.parse(localStorage.getItem(SCOPE_KEY) ?? '{}')) } catch { return emptyExclusions() }
}

function saveScope() {
  try { localStorage.setItem(SCOPE_KEY, JSON.stringify(scope)) } catch { statusEl.textContent = '학습 범위를 저장하지 못했습니다.' }
}

/** 학습 범위는 퀴즈에만 적용한다. (오늘의 단어 학습·복습은 전체 단어를 그대로 쓴다) */
function applyScope() {
  scopedWords = words.filter((word) => isInScope(word, scope))
}

function scopeOptions(group: ScopeGroup): Array<{ value: string; label: string; count: number }> {
  if (group === 'pos') return POS_CATEGORIES.map(({ key, label }) => ({ value: key, label, count: words.filter((word) => posKeys(word).includes(key)).length }))
  if (group === 'day') return DAY_GROUPS.map(({ key, label }) => ({ value: key, label: `Day ${label}`, count: words.filter((word) => dayGroupKey(word) === key).length }))
  const counts = new Map<string, number>()
  for (const word of words) {
    const value = group === 'book' ? word.book?.trim() : word.importance === undefined ? '' : String(word.importance)
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return [...counts].sort(([a], [b]) => group === 'book' ? a.localeCompare(b, 'ko') : Number(a) - Number(b))
    .map(([value, count]) => ({ value, label: group === 'book' ? value : IMPORTANCE_LABELS[Number(value)] ?? `중요도 ${value}`, count }))
}

function changeScope(mutate: () => void) {
  mutate()
  saveScope(); applyScope(); renderScope()
}

function renderScope() {
  for (const group of SCOPE_GROUPS) {
    const options = scopeOptions(group)
    document.querySelector<HTMLElement>(`#scope-${group}`)!.replaceChildren(...options.map((option) => {
      const selected = !scope[group].includes(option.value)
      const chip = document.createElement('button')
      chip.type = 'button'; chip.className = `scope-chip${selected ? ' is-selected' : ''}`
      chip.setAttribute('aria-pressed', String(selected))
      chip.append(document.createTextNode(option.label), Object.assign(document.createElement('small'), { textContent: `${option.count}` }))
      chip.addEventListener('click', () => changeScope(() => {
        scope[group] = selected ? [...scope[group], option.value] : scope[group].filter((value) => value !== option.value)
      }))
      return chip
    }))
    const allButton = document.querySelector<HTMLButtonElement>(`[data-scope-all="${group}"]`)!
    const allSelected = options.every((option) => !scope[group].includes(option.value))
    allButton.textContent = allSelected ? '전체 해제' : '전체 선택'
    allButton.onclick = () => changeScope(() => { scope[group] = allSelected ? options.map((option) => option.value) : [] })
  }
  const summary = document.querySelector<HTMLElement>('#scope-summary')!
  summary.textContent = scopedWords.length === 0
    ? `퀴즈에 나올 단어가 없어요. (전체 ${words.length}개)`
    : `퀴즈에 나올 단어: ${scopedWords.length}개 (전체 ${words.length}개)`
  summary.classList.toggle('is-empty', scopedWords.length === 0)
}

document.querySelector<HTMLButtonElement>('#scope-reset')!.addEventListener('click', () => changeScope(() => { scope = emptyExclusions() }))

function loadExampleTranslations(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(TRANSLATION_CACHE_KEY) ?? '{}') as Record<string, string> } catch { return {} }
}

function localDateKey(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function dailyStudyCount(): number {
  return dailyCountForDate(localDateKey())
}

function dailyCountForDate(dateKey: string): number {
  try { return Number(localStorage.getItem(`wordmaster.daily.${dateKey}`) ?? 0) || 0 } catch { return 0 }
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
      item && QUIZ_MODES.includes(item.mode) && Number.isFinite(item.score) && Number.isFinite(item.total) && typeof item.completedAt === 'string'
    ) : []
  } catch { return [] }
}

function quizModeLabel(mode: QuizMode): string {
  return ({ ko: '뜻 고르기', en: '단어 고르기', listen: '듣기 퀴즈', speak: '말하기 퀴즈', spell: '철자 완성', cloze: '알맞은 단어 찾기', hanja: '한자 퀴즈', idiom: '사자성어 퀴즈' })[mode]
}

function updateQuizLaunchLabels() {
  const modes: QuizMode[] = ['ko', 'en', 'listen', 'speak', 'spell', 'cloze']
  modes.forEach((mode, index) => {
    const button = [startKoreanQuizButton, startEnglishQuizButton, startListenQuizButton, startSpeakQuizButton, startSpellQuizButton, startClozeQuizButton][index]
    let small = button.querySelector('small')
    if (!small) { small = document.createElement('small'); button.append(small) }
    small.textContent = `${settings.quizCounts[mode]}문제`
  })
  document.querySelector<HTMLElement>('#idiom-tile-count')!.textContent = `초등 사자성어 · ${settings.quizCounts.idiom}문제`
  document.querySelector<HTMLElement>('#hanja-tile-count')!.textContent = `기초 한자 훈음 · ${settings.quizCounts.hanja}문제`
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

/** 글자를 한 줄에 맞춘다: 폭을 넘으면 글꼴을 줄이고, 최소 크기에서도 넘치는지 알려 준다. */
function fitSingleLine(el: HTMLElement, maxWidth: number, minSize: number): boolean {
  el.style.fontSize = ''
  el.style.whiteSpace = 'nowrap'
  let size = Number.parseFloat(getComputedStyle(el).fontSize) || 16
  while (el.scrollWidth > maxWidth + 0.5 && size > minSize) { size = Math.max(minSize, size - 1); el.style.fontSize = `${size}px` }
  return el.scrollWidth <= maxWidth + 0.5
}

function innerWidth(el: HTMLElement): number {
  const style = getComputedStyle(el)
  return el.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight)
}

function fitMeaningToCard() {
  if (meaningEl.hidden) return
  const face = meaningEl.closest<HTMLElement>('.flashcard-back')
  if (face) fitSingleLine(meaningEl, innerWidth(face), 12)
}

function fitQuestionToCard() {
  const card = quizQuestionEl.parentElement
  if (!card || innerWidth(card) <= 0) return
  // 한 줄로 16px까지 줄여도 넘치면, 너무 작아지지 않게 20px로 두 줄(줄바꿈)로 보여 준다.
  if (!fitSingleLine(quizQuestionEl, innerWidth(card), 16)) { quizQuestionEl.style.whiteSpace = ''; quizQuestionEl.style.fontSize = '20px' }
}

function appendHighlighted(target: HTMLElement, word: string, text: string) {
  let previousIndex = 0
  for (const match of text.matchAll(buildHighlightPattern(word))) {
    const index = match.index ?? 0
    target.append(document.createTextNode(text.slice(previousIndex, index)))
    const highlighted = document.createElement('strong')
    highlighted.className = 'example-word-highlight'
    highlighted.textContent = match[0]
    target.append(highlighted)
    previousIndex = index + match[0].length
  }
  target.append(document.createTextNode(text.slice(previousIndex)))
}

/** 퀴즈에서 정답을 확인한 뒤 아래에 보여 주는 플래시 카드 스타일의 단어 카드. */
function renderQuizWordCard(word: Word | null) {
  quizWordCard.replaceChildren()
  quizWordCard.hidden = !word
  if (!word) return
  const head = document.createElement('div'); head.className = 'qwc-head'
  const title = document.createElement('strong'); title.className = 'qwc-word'; title.textContent = word.word
  const speak = document.createElement('button'); speak.className = 'qwc-speak'; speak.type = 'button'; speak.textContent = '🔊'; speak.setAttribute('aria-label', `${word.word} 발음 듣기`)
  speak.addEventListener('click', () => speakQuizWord(word))
  head.append(title, speak)
  const meaning = document.createElement('p'); meaning.className = 'qwc-meaning'; meaning.textContent = word.meaning
  const examples = document.createElement('ol'); examples.className = 'qwc-examples'
  ;(word.examples ?? []).forEach((example, index) => {
    if (!example.trim()) return
    const item = document.createElement('li')
    const sentence = document.createElement('div'); sentence.className = 'example-sentence'
    appendHighlighted(sentence, word.word, example)
    item.append(sentence)
    const korean = word.exampleMeanings?.[index]
    if (korean) item.append(Object.assign(document.createElement('p'), { className: 'qwc-ko', textContent: korean }))
    examples.append(item)
  })
  const foot = document.createElement('div'); foot.className = 'qwc-foot'
  foot.append(Object.assign(document.createElement('span'), { textContent: posLabel(word) }), Object.assign(document.createElement('span'), { textContent: sourceLabel(word) }))
  const rating = document.createElement('div'); rating.className = 'card-stars qwc-stars'; renderStarRating(rating, word)
  quizWordCard.append(head, meaning, examples, foot, rating)
}

function revealQuizWordCard() {
  if (!quizWordCard.hidden) quizNextButton.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) // 카드가 생겨도 '다음 문제' 버튼이 보이게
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
  const today = new Date()
  const year = calendarMonth.getFullYear(); const month = calendarMonth.getMonth()
  calendarTitle.textContent = calendarMonth.toLocaleDateString('ko-KR', { year: 'numeric', month: 'long' })
  const nextMonth = document.querySelector<HTMLButtonElement>('#calendar-next')!
  nextMonth.disabled = year === today.getFullYear() && month >= today.getMonth()
  const firstWeekday = new Date(year, month, 1).getDay()
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const cells: HTMLElement[] = Array.from({ length: firstWeekday }, () => {
    const blank = document.createElement('span'); blank.className = 'calendar-blank'; blank.setAttribute('aria-hidden', 'true'); return blank
  })
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(year, month, day)
    const section = sectionForDate(date)
    const dateKey = localDateKey(date)
    const isToday = dateKey === localDateKey(today)
    const isFuture = date > new Date(today.getFullYear(), today.getMonth(), today.getDate())
    const isComplete = completedDays().has(dateKey)
    const count = dailyCountForDate(dateKey)
    const button = document.createElement('button')
    button.type = 'button'; button.disabled = isFuture; button.className = `calendar-day${isComplete ? ' is-complete' : count > 0 ? ' is-partial' : ''}${isToday ? ' is-today' : ''}`
    button.classList.add(date.getDay() === 0 ? 'is-sunday' : date.getDay() === 6 ? 'is-saturday' : 'weekday')
    button.setAttribute('aria-label', `${month + 1}월 ${day}일${isToday ? ', 오늘' : ''}${count ? `, ${count}개 학습` : ''}${isComplete ? ', 학습 완료' : ''}`)
    button.innerHTML = `<span class="calendar-date">${day}</span>${count ? `<small>${isComplete ? '✓' : '•'}</small>` : ''}`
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
  const reviewKind = chooserMode
  if (reviewKind !== 'all') studyDeck = source.filter((word) => isReviewWord(word, reviewKind)).map((word) => ({ word, review: true }))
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
    // The app can still use the published word_basic.json if the browser cache is full.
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
  if (label === '쉬움' || label === '완벽') return 'easy' // 예전에 저장된 '완벽'은 '쉬움'으로 읽는다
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

const REVIEW_WINDOW = 7 * 24 * 60 * 60 * 1000
/** 스마트 복습 = 지난 7일 안에 '좋음'으로 표시한 단어, 취약 단어 = 지난 7일 안에 '어려움'으로 표시한 단어 */
function isReviewWord(word: Word, kind: 'review' | 'weak' | 'star', now = Date.now()): boolean {
  if (kind === 'star') return starScope.includes(stars[word.id] ?? 0)
  const record = marks.get(word.id)
  if (!record || record.mark !== (kind === 'weak' ? 'hard' : 'good')) return false
  const markedAt = Date.parse(record.finalStudyDate)
  return now - markedAt <= REVIEW_WINDOW
}

function getAvailableCount(category: string): number {
  const now = Date.now()
  return (wordsByCategory.get(category) ?? []).filter((word) => {
    const record = marks.get(word.id)
    return !record || isDue(record, now)
  }).length
}

function buildStudyDeck(category: string): StudyCard[] {
  const base = wordsByCategory.get(category) ?? []
  const fresh = base.filter((word) => !marks.has(word.id)).map((word) => ({ word, review: false }))
  const due = base
    .filter((word) => {
      const record = marks.get(word.id)
      return Boolean(record && isDue(record))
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
  if (chooserMode !== 'all') return // 스마트 복습·취약 단어는 시작할 때 정한 단어만 보여 준다
  const categoryWords = getCurrentWords()
  const due = categoryWords.filter((word) => {
    const record = marks.get(word.id)
    return Boolean(record && isDue(record) && !scheduledReviewIds.has(word.id))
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
    .filter((record): record is LearningRecord => Boolean(record))
    .map((record) => Date.parse(record.finalStudyDate) + REVIEW_DELAYS[record.mark])
    .filter((time) => time > Date.now())
    .sort((a, b) => a - b)[0]
  return next ? new Date(next).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''
}

function renderCategories() {
  const reviewKind = chooserMode
  const visibleCategories = categories.filter((category) => {
    const categoryWords = wordsByCategory.get(category) ?? []
    if (reviewKind !== 'all') return categoryWords.some((word) => isReviewWord(word, reviewKind))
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
    const available = reviewKind === 'all' ? getAvailableCount(category) : categoryWords.filter((word) => isReviewWord(word, reviewKind)).length
    caption.textContent = available > 0 ? `${available}/${categoryWords.length}` : complete ? '완료' : '대기'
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

/** 단어의 예문 중 핵심 단어(변화형 포함)를 빈칸으로 바꿀 수 있는 것들 */
function clozeOptions(word: Word): Cloze[] {
  const options: Cloze[] = []
  ;(word.examples ?? []).forEach((example, index) => {
    const pattern = buildHighlightPattern(word.word)
    if (![...example.matchAll(pattern)].length) return
    options.push({ blank: example.replace(pattern, '_____'), full: example, korean: word.exampleMeanings?.[index] || undefined })
  })
  return options
}

function quizPool(mode: QuizMode): Word[] {
  if (mode === 'hanja') return HANJA_ITEMS
  if (mode === 'idiom') return IDIOM_ITEMS
  if (mode === 'cloze') return scopedWords.filter((word) => clozeOptions(word).length > 0)
  return scopedWords
}

function makeClozeQuestion(answer: Word): QuizQuestion {
  const cloze = shuffled(clozeOptions(answer))[0]
  const answerKeys = posKeys(answer)
  // 보기: 문장에 이미 나온 단어는 빼고, 같은 품사의 단어를 먼저 고른다.
  const candidates = shuffled(scopedWords).filter((word) => word.id !== answer.id && word.word.toLowerCase() !== answer.word.toLowerCase() && ![...cloze.full.matchAll(buildHighlightPattern(word.word))].length)
  const samePos = candidates.filter((word) => posKeys(word).some((key) => answerKeys.includes(key)))
  const distractors = [...samePos, ...candidates.filter((word) => !samePos.includes(word))].slice(0, 4)
  return { answer, options: shuffled([answer, ...distractors]), cloze }
}

function makeQuizQuestions(mode: QuizMode, count = settings.quizCounts[mode]): QuizQuestion[] {
  const pool = quizPool(mode)
  const answers = shuffled(pool).slice(0, count)
  if (mode === 'cloze') return answers.map(makeClozeQuestion)
  return answers.map((answer) => {
    const getChoiceText = (word: Word) => choosesMeaning(mode) ? word.meaning : word.word
    const seen = new Set([getChoiceText(answer)])
    const distractors = shuffled(pool).filter((word) => {
      if (word.id === answer.id) return false
      if (answer.group !== undefined && word.group === answer.group) return false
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
  const poolSize = quizPool(mode).length
  if (poolSize < 10) {
    const message = `학습 범위에 맞는 단어가 ${poolSize}개뿐이에요. 퀴즈는 단어가 10개 이상 필요하니 '학습 범위'에서 범위를 넓혀 주세요.`
    quizLaunchMessage.textContent = message
    quizLaunchMessage.hidden = false
    statusEl.textContent = message
    return
  }
  quizLaunchMessage.hidden = true
  const questionCount = Math.min(settings.quizCounts[mode], poolSize)
  quizMode = mode
  quizQuestions = makeQuizQuestions(mode).slice(0, questionCount)
  quizAnswers = Array(quizQuestions.length).fill(null)
  quizChecked = Array(quizQuestions.length).fill(false)
  quizSpellResponses = quizQuestions.map((question) => (question.maskedIndices ?? []).map(() => ''))
  quizSpeechAttempts = quizQuestions.map(() => 0)
  quizSpeechRecognitions = quizQuestions.map(() => '')
  quizSpeechMessages = quizQuestions.map(() => '')
  quizIndex = 0
  quizComplete = false
  quizResultRecorded = false
  quizXpAwarded = false
  listenAutoPlayedIndex = -1
  quizXpResult.textContent = ''
  document.querySelector<HTMLElement>('#quiz-grade')!.textContent = ''
  document.querySelector<HTMLElement>('#quiz-xp-detail')!.textContent = ''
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
  quizTitle.textContent = ({ ko: '뜻 고르기', en: '단어 고르기', listen: '듣기 퀴즈', speak: '말하기 퀴즈', spell: '철자 완성', cloze: '알맞은 단어 찾기', hanja: '한자 퀴즈', idiom: '사자성어 퀴즈' })[mode]

  if (quizComplete) {
    const correctCount = quizQuestions.reduce((count, question, index) => count + Number(mode === 'spell'
      ? quizSpellResponses[index]?.join('').toLowerCase() === question.maskedIndices?.map((letterIndex) => question.answer.word[letterIndex]).join('').toLowerCase()
      : quizAnswers[index] === question.answer.id), 0)
    const score = Math.round(correctCount / quizQuestions.length * 100)
    const grade = score === 100 ? 'S' : score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : 'Fail'
    quizScore.textContent = `${correctCount} / ${quizQuestions.length}`
    document.querySelector<HTMLElement>('#quiz-grade')!.textContent = `${grade} 등급`
    if (!quizXpAwarded) {
      const baseXp = quizQuestions.reduce((total, question, index) => {
        const correct = mode === 'spell'
          ? quizSpellResponses[index]?.join('').toLowerCase() === question.maskedIndices?.map((letterIndex) => question.answer.word[letterIndex]).join('').toLowerCase()
          : quizAnswers[index] === question.answer.id
        return total + (correct ? (mode === 'spell' ? 3 : mode === 'cloze' ? 2 : 1) : -1)
      }, 0)
      const bonusRate = grade === 'S' ? 1 : grade === 'A' ? 0.5 : 0
      const gradeBonus = Math.floor(Math.max(0, baseXp) * bonusRate)
      const xpBefore = gameState.totalXp
      awardXp(baseXp + gradeBonus)
      const appliedXp = gameState.totalXp - xpBefore
      quizXpResult.textContent = appliedXp > 0 ? `경험치 +${appliedXp} XP 획득` : appliedXp < 0 ? `경험치 ${appliedXp} XP` : '경험치 변동 없음 · 0 XP'
      document.querySelector<HTMLElement>('#quiz-xp-detail')!.textContent = `기본 XP ${baseXp > 0 ? `+${baseXp}` : baseXp} · ${grade} 등급 보너스 ${gradeBonus > 0 ? `+${gradeBonus}` : gradeBonus} XP`
      quizXpAwarded = true
      const today = localDateKey()
      gameState.quizAnswersByDay[today] = (gameState.quizAnswersByDay[today] ?? 0) + quizQuestions.length
      saveGameState()
      if (gameState.quizAnswersByDay[today] >= 20) claimDailyMission('quizMissionDays', 20)
    }
    if (!quizResultRecorded) {
      recordQuizResult(mode, correctCount, quizQuestions.length)
      checkQuizAchievements(mode, quizQuestions.length, score, isFullScope(mode))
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
      const prompt = mode === 'cloze' ? (question.cloze?.blank ?? question.answer.word) : mode === 'idiom' ? `${question.answer.word} (${question.answer.note})` : mode === 'ko' || mode === 'listen' || mode === 'speak' || mode === 'hanja' ? question.answer.word : question.answer.meaning
      const expected = choosesMeaning(mode) ? question.answer.meaning : question.answer.word
      const spelling = [...question.answer.word]
      question.maskedIndices?.forEach((letterIndex, hiddenIndex) => { spelling[letterIndex] = quizSpellResponses[index]?.[hiddenIndex] || '＿' })
      const selectedText = mode === 'spell' ? spelling.join('') : mode === 'speak' ? (quizSpeechRecognitions[index] || '인식 안 됨') : selected ? (choosesMeaning(mode) ? selected.meaning : selected.word) : '선택 안 함'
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
  document.querySelector<HTMLElement>('#quiz-answer-marks')!.replaceChildren(...quizQuestions.map((item, index) => {
    const checked = quizChecked[index]
    const correct = mode === 'spell' ? quizSpellResponses[index]?.join('').toLowerCase() === item.maskedIndices?.map((letterIndex) => item.answer.word[letterIndex]).join('').toLowerCase() : quizAnswers[index] === item.answer.id
    const mark = document.createElement('span'); mark.className = `quiz-answer-mark${checked ? correct ? ' is-correct' : ' is-wrong' : ''}`; mark.textContent = checked ? correct ? '○' : '×' : '·'; mark.setAttribute('aria-label', `${index + 1}번 ${checked ? correct ? '정답' : '오답' : '미채점'}`); return mark
  }))
  quizInstruction.textContent = mode === 'ko' ? '영어 단어에 맞는 한글 뜻을 고르세요.' : mode === 'en' ? '한글 뜻에 맞는 영어 단어를 고르세요.' : mode === 'listen' ? '단어의 발음을 듣고 알맞은 뜻을 고르세요.' : mode === 'speak' ? '화면에 나온 영어 단어를 마이크에 대고 말하세요. 최대 세 번 시도할 수 있어요.' : mode === 'hanja' ? '한자를 보고 알맞은 훈(뜻)과 음(소리)을 고르세요.' : mode === 'idiom' ? '사자성어를 보고 알맞은 뜻을 고르세요.' : mode === 'cloze' ? '예문의 빈칸에 들어갈 알맞은 단어를 고르세요. (고난이도)' : '뜻을 보고 가려진 철자를 채우세요.'
  quizQuestionEl.textContent = mode === 'cloze' && question.cloze ? (quizChecked[quizIndex] ? question.cloze.full : question.cloze.blank) : showsWordPrompt(mode) ? question.answer.word : mode === 'listen' ? '발음을 듣고 뜻을 골라 보세요' : question.answer.meaning
  quizQuestionEl.classList.toggle('is-listen-prompt', mode === 'listen' || mode === 'speak')
  quizQuestionEl.classList.toggle('is-hanja-prompt', mode === 'hanja' || mode === 'idiom')
  quizQuestionEl.classList.toggle('is-cloze-prompt', mode === 'cloze')
  quizQuestionEl.style.fontSize = ''; quizQuestionEl.style.whiteSpace = ''
  if (mode === 'en' || mode === 'spell') fitQuestionToCard() // 긴 한글 뜻은 폭에 맞게 글꼴을 줄인다
  quizQuestionEl.parentElement?.querySelector('.quiz-question-sub')?.remove()
  if (mode === 'idiom' && question.answer.note) {
    const sub = document.createElement('p')
    sub.className = 'quiz-question-sub'; sub.textContent = question.answer.note
    quizQuestionEl.after(sub)
  }
  if (mode === 'cloze' && question.cloze?.korean) {
    const sub = document.createElement('p')
    sub.className = 'quiz-question-sub'; sub.textContent = question.cloze.korean
    quizQuestionEl.after(sub)
  }
  const selectedId = quizAnswers[quizIndex]
  quizQuestionEl.parentElement?.querySelector('.listen-play')?.remove()
  quizQuestionEl.parentElement?.querySelector('.quiz-speak-button')?.remove()
  quizQuestionEl.parentElement?.classList.toggle('has-speak', mode === 'ko')
  renderQuizWordCard(null)
  if (mode === 'ko') {
    // 뜻 고르기: 제시된 영어 단어의 발음을 우측 버튼으로 들을 수 있다.
    const speakButton = document.createElement('button')
    speakButton.className = 'quiz-speak-button'; speakButton.type = 'button'; speakButton.textContent = '🔊'
    speakButton.setAttribute('aria-label', `${question.answer.word} 발음 듣기`)
    speakButton.addEventListener('click', () => speakQuizWord(question.answer))
    quizQuestionEl.parentElement?.append(speakButton)
  }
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
    // 말하기를 마치면(정답 또는 세 번의 기회 소진) 다음 문제로 넘어가기 전에 단어 카드를 보여 준다.
    if (quizAnswers[quizIndex] !== null || attempts >= 3) renderQuizWordCard(question.answer)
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
      const input = document.createElement('input'); input.className = 'spelling-input'; input.type = 'text'; input.maxLength = 1; input.autocomplete = 'off'; input.autocapitalize = 'off'; input.setAttribute('aria-label', `숨겨진 철자 ${hiddenIndex + 1}`); input.value = quizSpellResponses[quizIndex]?.[hiddenIndex] ?? ''; input.disabled = quizChecked[quizIndex]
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
    const spellChecked = quizChecked[quizIndex]
    const spellCorrect = quizSpellResponses[quizIndex]?.join('').toLowerCase() === (question.maskedIndices ?? []).map((letterIndex) => question.answer.word[letterIndex]).join('').toLowerCase()
    quizFeedback.textContent = spellChecked
      ? spellCorrect ? '⭕ 정답이에요!' : `❌ 오답이에요. 정답은 ${question.answer.word} 입니다.`
      : quizSpellResponses[quizIndex]?.some((letter) => !letter) ? '빈칸의 철자를 입력하세요.' : '모두 입력했어요. 답을 확인해 보세요.'
    quizNextButton.disabled = quizSpellResponses[quizIndex]?.some((letter) => !letter) ?? true
    quizNextButton.textContent = !spellChecked ? '정답 확인' : quizIndex === total - 1 ? '결과 보기' : '다음 문제'
    return
  }
  quizOptionsEl.replaceChildren(...question.options.map((option, optionIndex) => {
    const button = document.createElement('button')
    button.className = `quiz-option${selectedId === option.id ? ' is-selected' : ''}`
    button.type = 'button'
    button.setAttribute('aria-pressed', String(selectedId === option.id))
    button.disabled = quizChecked[quizIndex]
    button.innerHTML = `<span class="quiz-option-number">${String.fromCharCode(65 + optionIndex)}</span>`
    const label = document.createElement('span')
    label.className = 'quiz-option-label'
    label.textContent = choosesMeaning(mode) ? option.meaning : option.word
    button.append(label)
    button.addEventListener('click', () => {
      if (quizChecked[quizIndex]) return
      quizAnswers[quizIndex] = option.id
      renderQuiz()
    })
    return button
  }))
  const checked = quizChecked[quizIndex]
  // 단어 퀴즈(뜻 고르기·단어 고르기·듣기·알맞은 단어 찾기): 정답을 확인하면 정답/오답과 관계없이 해당 단어를 카드로 보여 준다.
  if (checked && mode !== 'hanja' && mode !== 'idiom') renderQuizWordCard(question.answer)
  quizFeedback.textContent = !checked ? selectedId === null ? '보기를 선택하세요.' : '답을 골랐어요. 정답 확인을 눌러 채점하세요.' : selectedId === question.answer.id ? '⭕ 정답이에요!' : `❌ 오답이에요. 정답은 ${choosesMeaning(mode) ? question.answer.meaning : question.answer.word} 입니다.`
  quizNextButton.disabled = selectedId === null
  quizNextButton.textContent = !checked ? '정답 확인' : quizIndex === quizQuestions.length - 1 ? '결과 보기' : '다음 문제'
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
    if (quizMode === 'speak' && quizIndex === questionIndex && !quizComplete) { renderQuiz(); revealQuizWordCard() }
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
  document.querySelector<HTMLElement>('#puzzle-view')!.hidden = true
  document.querySelector<HTMLElement>('#exam-view')!.hidden = true
  document.querySelector<HTMLElement>('#achievements-view')!.hidden = true
  stopPuzzleTimer()
  reviewSubtiles.hidden = true
  document.querySelector<HTMLElement>('#settings-view')!.hidden = true
  scopeView.hidden = true
  quizView.hidden = true
  studyView.hidden = true
  categoryView.hidden = false
  calendarPanel.hidden = true
  categoryPicker.hidden = true
  quizLauncher.hidden = true
  menuSubview.hidden = true
  document.querySelector<HTMLElement>('.home-tiles')!.hidden = false
  document.querySelector<HTMLElement>('.daily-goal')!.hidden = false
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
  const studyCard = studyDeck[currentIndex]
  const current = studyCard?.word
  const hasCard = Boolean(current)
  progressRow.hidden = !hasCard
  flashcardShell.hidden = !hasCard
  document.querySelector<HTMLElement>('.study-tools')!.hidden = !hasCard
  speechFeedback.hidden = !hasCard
  markControls.hidden = !hasCard
  cardStarsEl.hidden = true
  emptyState.hidden = hasCard
  if (!current) {
    if (studyDeck.length === 0) {
      if (chooserMode === 'all') {
        const nextReview = formatNextReview(currentCategory)
        emptyTitle.textContent = '아직 복습할 시간이 아니에요'
        emptyMessage.textContent = nextReview ? `다음 복습 예정: ${nextReview}` : '다른 카테고리를 공부해 보세요.'
      } else if (chooserMode === 'star') {
        emptyTitle.textContent = '필수 암기할 단어가 없어요'
        emptyMessage.textContent = '카드 아래의 별을 눌러 필수 암기로 표시하거나, 외울 별 개수가 선택돼 있는지 확인해 주세요.'
      } else {
        emptyTitle.textContent = '복습할 단어가 없어요'
        emptyMessage.textContent = `최근 7일 안에 “${chooserMode === 'weak' ? '어려움' : '좋음'}”으로 표시한 단어가 없어요.`
      }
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
  fitMeaningToCard()
  backPosEl.textContent = posLabel(current)
  backSourceEl.textContent = sourceLabel(current)
  flashcard.classList.toggle('is-revealed', revealed)
  flashcard.setAttribute('aria-expanded', String(revealed))
  flashcard.setAttribute('aria-label', `${current.word}. ${revealed ? `뜻: ${current.meaning}. 눌러서 숨기기` : '눌러서 뜻 보기'}`)
  flashcard.querySelector<HTMLElement>('.flashcard-front')!.setAttribute('aria-hidden', String(revealed))
  flashcard.querySelector<HTMLElement>('.flashcard-back')!.setAttribute('aria-hidden', String(!revealed))
  hintEl.textContent = revealed ? '터치해서 단어만 보기' : '터치해서 뜻 보기'
  counterEl.textContent = `${String(currentIndex + 1).padStart(2, '0')} / ${String(studyDeck.length).padStart(2, '0')}`
  categoryEl.textContent = `${selectedStudyDate.toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' })}${chooserMode === 'star' ? ' · 필수 암기' : studyCard.review ? ' · 복습' : ''}`
  renderStarRating(cardStarsEl, current)
  cardStarsEl.hidden = !revealed // 뜻 면(뒷면)에서만 별점을 보여 준다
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
    appendHighlighted(sentence, current.word, example)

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
startClozeQuizButton.addEventListener('click', () => startQuiz('cloze'))
document.querySelector<HTMLButtonElement>('#tile-today')!.addEventListener('click', () => {
  chooserMode = 'all'; renderCalendar(); calendarPanel.hidden = false; categoryPicker.hidden = true
  quizLauncher.hidden = true; reviewSubtiles.hidden = true; learningDashboard.hidden = true; document.querySelector<HTMLElement>('.home-tiles')!.hidden = true; document.querySelector<HTMLElement>('.daily-goal')!.hidden = true
})
document.querySelector<HTMLButtonElement>('#tile-quiz')!.addEventListener('click', () => {
  quizLaunchMessage.hidden = true
  quizLauncher.hidden = false; categoryPicker.hidden = true; calendarPanel.hidden = true
  reviewSubtiles.hidden = true
  learningDashboard.hidden = true
  menuSubview.hidden = false
  document.querySelector<HTMLElement>('.home-tiles')!.hidden = true; document.querySelector<HTMLElement>('.daily-goal')!.hidden = true
})
document.querySelector<HTMLButtonElement>('#tile-review')!.addEventListener('click', showReviewSubtiles)
document.querySelector<HTMLButtonElement>('#tile-puzzle')!.addEventListener('click', openPuzzle)
document.querySelector<HTMLButtonElement>('#tile-idiom')!.addEventListener('click', () => startQuiz('idiom'))
document.querySelector<HTMLButtonElement>('#tile-hanja')!.addEventListener('click', () => startQuiz('hanja'))
document.querySelector<HTMLButtonElement>('#puzzle-back')!.addEventListener('click', returnToMenu)
document.querySelector<HTMLButtonElement>('#tile-smart-review')!.addEventListener('click', () => showCategoryPicker('review', '스마트 복습 · 최근 7일 “좋음” 단어'))
document.querySelector<HTMLButtonElement>('#tile-weak-review')!.addEventListener('click', () => showCategoryPicker('weak', '취약 단어 · 최근 7일 “어려움” 단어'))
document.querySelector<HTMLButtonElement>('#calendar-back')!.addEventListener('click', returnToMenu)
document.querySelector<HTMLButtonElement>('#calendar-prev')!.addEventListener('click', () => { calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1); renderCalendar() })
document.querySelector<HTMLButtonElement>('#calendar-next')!.addEventListener('click', () => { calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1); renderCalendar() })
document.querySelector<HTMLButtonElement>('#subview-back')!.addEventListener('click', returnToMenu)
function showReviewSubtiles() {
  updateStarCounts()
  calendarPanel.hidden = true; categoryPicker.hidden = true; quizLauncher.hidden = true
  learningDashboard.hidden = true; menuSubview.hidden = false; reviewSubtiles.hidden = false
  document.querySelector<HTMLElement>('.home-tiles')!.hidden = true
  document.querySelector<HTMLElement>('.daily-goal')!.hidden = true
}
function showCategoryPicker(mode: 'review' | 'weak' | 'star', title: string) {
  chooserMode = mode; pickerTitle.textContent = title; renderStarScopeOptions(); renderCategories()
  calendarPanel.hidden = true; categoryPicker.hidden = false; quizLauncher.hidden = true
  menuSubview.hidden = false; reviewSubtiles.hidden = true
  learningDashboard.hidden = true
  document.querySelector<HTMLElement>('.home-tiles')!.hidden = true; document.querySelector<HTMLElement>('.daily-goal')!.hidden = true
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
  if (!quizChecked[quizIndex]) {
    quizChecked[quizIndex] = true
    // 말하기 퀴즈는 이미 결과가 화면에 나와 있으므로 따로 확인 단계 없이 바로 넘어간다.
    if (quizMode !== 'speak') { renderQuiz(); revealQuizWordCard(); return }
  }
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
// ---- 네모네모로직 (두뇌 퍼즐) ----
type PuzzleLevel = 'easy' | 'medium' | 'hard'
type PuzzleCell = 0 | 1 | 2 // 0: 빈칸, 1: 칠함, 2: X 표시
const PUZZLE_LEVELS: Record<PuzzleLevel, { label: string; size: number }> = {
  easy: { label: '쉬움', size: 5 },
  medium: { label: '중간', size: 10 },
  hard: { label: '어려움', size: 15 },
}
const PUZZLE_FILL_RATIO = 0.6
const PUZZLE_XP: Record<PuzzleLevel, number> = { easy: 5, medium: 20, hard: 100 } // 퍼즐 하나를 완성할 때 한 번만 지급
let puzzleXpAwarded = false
let puzzleXpJustAwarded = 0
// 풀이 시간: 첫 칸을 누른 순간부터 완성할 때까지
const PUZZLE_RANK_KEY = 'wordmaster.puzzle-ranks.v1'
const PUZZLE_RANK_LIMIT = 10
type PuzzleRank = { ms: number; at: string }
let puzzleStartedAt: number | null = null
let puzzleElapsed = 0
let puzzleTimerId = 0
let puzzleRankMessage = ''
let puzzleRankLevel: PuzzleLevel = 'easy'

function formatPuzzleTime(ms: number): string {
  const tenths = Math.floor(ms / 100) % 10
  const totalSeconds = Math.floor(ms / 1000)
  return `${String(Math.floor(totalSeconds / 60)).padStart(2, '0')}:${String(totalSeconds % 60).padStart(2, '0')}.${tenths}`
}

function updatePuzzleTimer() {
  if (puzzleStartedAt !== null && !puzzleSolved) puzzleElapsed = Date.now() - puzzleStartedAt
  document.querySelector<HTMLElement>('#puzzle-timer')!.textContent = `⏱ ${formatPuzzleTime(puzzleElapsed)}`
}

function stopPuzzleTimer() {
  window.clearInterval(puzzleTimerId)
  puzzleTimerId = 0
}

function startPuzzleTimer() {
  if (puzzleStartedAt !== null) return
  puzzleStartedAt = Date.now()
  puzzleTimerId = window.setInterval(updatePuzzleTimer, 100)
}

function loadPuzzleRanks(): Record<PuzzleLevel, PuzzleRank[]> {
  const empty = { easy: [], medium: [], hard: [] } as Record<PuzzleLevel, PuzzleRank[]>
  try {
    const saved = JSON.parse(localStorage.getItem(PUZZLE_RANK_KEY) ?? '{}') as Partial<Record<PuzzleLevel, PuzzleRank[]>>
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const list = saved[level]
      if (Array.isArray(list)) empty[level] = list.filter((item) => Number.isFinite(item?.ms) && typeof item?.at === 'string').slice(0, PUZZLE_RANK_LIMIT)
    }
  } catch { /* 저장된 랭킹이 없거나 읽을 수 없으면 빈 랭킹으로 시작한다. */ }
  return empty
}

/** 기록을 랭킹에 넣고 순위(1~10)를 돌려준다. 10위 안에 못 들면 null. */
function recordPuzzleTime(level: PuzzleLevel, ms: number): number | null {
  const ranks = loadPuzzleRanks()
  const entry: PuzzleRank = { ms, at: new Date().toISOString() }
  const list = [...ranks[level], entry].sort((a, b) => a.ms - b.ms || a.at.localeCompare(b.at))
  const position = list.indexOf(entry)
  ranks[level] = list.slice(0, PUZZLE_RANK_LIMIT)
  try { localStorage.setItem(PUZZLE_RANK_KEY, JSON.stringify(ranks)) } catch { /* 이번 기록만 저장하지 못한다. */ }
  return position < PUZZLE_RANK_LIMIT ? position + 1 : null
}

function renderPuzzleRanking() {
  document.querySelectorAll<HTMLButtonElement>('[data-rank-level]').forEach((button) => button.classList.toggle('is-active', button.dataset.rankLevel === puzzleRankLevel))
  const list = loadPuzzleRanks()[puzzleRankLevel]
  document.querySelector<HTMLOListElement>('#puzzle-rank-list')!.replaceChildren(...(list.length ? list.map((item, index) => {
    const row = document.createElement('li')
    const date = new Date(item.at)
    const when = `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
    row.append(
      Object.assign(document.createElement('span'), { className: 'rank-n', textContent: String(index + 1) }),
      Object.assign(document.createElement('strong'), { className: 'rank-time', textContent: formatPuzzleTime(item.ms) }),
      Object.assign(document.createElement('span'), { className: 'rank-date', textContent: when }),
    )
    return row
  }) : [Object.assign(document.createElement('li'), { className: 'rank-empty', textContent: '아직 기록이 없어요. 퍼즐을 완성해 보세요!' })]))
}
let puzzleLevel: PuzzleLevel = 'easy'
let puzzleRowClues: number[][] = []
let puzzleColClues: number[][] = []
let puzzleCells: PuzzleCell[][] = []
let puzzleCellEls: HTMLElement[][] = []
let puzzleRowClueEls: HTMLElement[] = []
let puzzleColClueEls: HTMLElement[] = []
let puzzleTarget = 0
let puzzleSolved = false
let puzzleMode: 1 | 2 = 1
let puzzlePaint: PuzzleCell | null = null

function makePuzzleGrid(size: number): boolean[][] {
  const total = size * size
  const filledCount = Math.round(total * PUZZLE_FILL_RATIO)
  const grid = Array.from({ length: size }, () => Array<boolean>(size).fill(false))
  for (const index of shuffled(Array.from({ length: total }, (_, position) => position)).slice(0, filledCount)) {
    grid[Math.floor(index / size)][index % size] = true
  }
  return grid
}

function lineClue(line: boolean[]): number[] {
  const clue: number[] = []
  let run = 0
  for (const filled of line) {
    if (filled) run += 1
    else if (run > 0) { clue.push(run); run = 0 }
  }
  if (run > 0) clue.push(run)
  return clue.length > 0 ? clue : [0]
}

function sameClue(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

function playerRowClue(r: number): number[] {
  return lineClue(puzzleCells[r].map((cell) => cell === 1))
}

function playerColClue(c: number): number[] {
  return lineClue(puzzleCells.map((row) => row[c] === 1))
}

function refreshPuzzleLines(r: number, c: number) {
  puzzleRowClueEls[r].classList.toggle('is-done', sameClue(playerRowClue(r), puzzleRowClues[r]))
  puzzleColClueEls[c].classList.toggle('is-done', sameClue(playerColClue(c), puzzleColClues[c]))
}

function updatePuzzleStatus() {
  const filled = puzzleCells.flat().filter((cell) => cell === 1).length
  puzzleStatus.textContent = puzzleSolved
    ? `🎉 퍼즐 완성! ⏱ ${formatPuzzleTime(puzzleElapsed)}${puzzleXpJustAwarded ? ` · 경험치 +${puzzleXpJustAwarded} XP 획득!${puzzleRankMessage}` : puzzleXpAwarded ? ' (이 퍼즐의 경험치와 랭킹은 이미 기록됐어요)' : ''}`
    : `칠한 칸 ${filled} / ${puzzleTarget}`
  puzzleStatus.classList.toggle('is-solved', puzzleSolved)
}

function setPuzzleMode(mode: 1 | 2) {
  puzzleMode = mode
  puzzleModeFill.classList.toggle('is-active', mode === 1)
  puzzleModeMark.classList.toggle('is-active', mode === 2)
  puzzleModeFill.setAttribute('aria-pressed', String(mode === 1))
  puzzleModeMark.setAttribute('aria-pressed', String(mode === 2))
}

function buildClueElement(className: string, clue: number[]): HTMLElement {
  const element = document.createElement('div')
  element.className = className
  element.append(...clue.map((value) => Object.assign(document.createElement('span'), { textContent: String(value) })))
  return element
}

function renderPuzzle() {
  const size = puzzleRowClues.length
  const items: HTMLElement[] = [Object.assign(document.createElement('div'), { className: 'nono-corner' })]
  puzzleColClueEls = puzzleColClues.map((clue) => buildClueElement('nono-col-clue', clue))
  items.push(...puzzleColClueEls)
  puzzleRowClueEls = []
  puzzleCellEls = []
  for (let r = 0; r < size; r += 1) {
    const rowClue = buildClueElement('nono-row-clue', puzzleRowClues[r])
    puzzleRowClueEls.push(rowClue)
    items.push(rowClue)
    const rowCells: HTMLElement[] = []
    for (let c = 0; c < size; c += 1) {
      const cell = document.createElement('div')
      cell.className = 'nono-cell'
      cell.setAttribute('role', 'gridcell')
      cell.dataset.r = String(r); cell.dataset.c = String(c)
      if (r === 0) cell.classList.add('edge-t')
      if (c === 0) cell.classList.add('edge-l')
      if (r % 5 === 4 && r < size - 1) cell.classList.add('sep-r')
      if (c % 5 === 4 && c < size - 1) cell.classList.add('sep-c')
      rowCells.push(cell)
      items.push(cell)
    }
    puzzleCellEls.push(rowCells)
  }
  nonoGrid.classList.remove('is-solved')
  nonoGrid.replaceChildren(...items)
  for (let r = 0; r < size; r += 1) refreshPuzzleLines(r, r)
}

function layoutPuzzle() {
  const size = puzzleRowClues.length
  if (puzzleGame.hidden || size === 0) return
  const available = Math.max(240, nonoWrap.clientWidth)
  const clueWidth = (font: number) => Math.max(...puzzleRowClues.map((clue) => clue.reduce((sum, value) => sum + String(value).length * font * 0.62, 0) + (clue.length - 1) * 4)) + 10
  let cell = 16
  for (let candidate = 36; candidate >= 16; candidate -= 1) {
    const font = Math.max(9, Math.round(candidate * 0.52))
    if (clueWidth(font) + candidate * size + 2 <= available) { cell = candidate; break }
  }
  const font = Math.max(9, Math.round(cell * 0.52))
  const clueHeight = Math.max(...puzzleColClues.map((clue) => clue.length)) * font * 1.15 + 10
  nonoGrid.style.setProperty('--n', String(size))
  nonoGrid.style.setProperty('--cell', `${cell}px`)
  nonoGrid.style.setProperty('--clue-font', `${font}px`)
  nonoGrid.style.setProperty('--clue-w', `${Math.ceil(clueWidth(font))}px`)
  nonoGrid.style.setProperty('--clue-h', `${Math.ceil(clueHeight)}px`)
}

function resetPuzzleBoard() {
  puzzleCells = puzzleRowClues.map(() => puzzleColClues.map((): PuzzleCell => 0))
  puzzleSolved = false
  puzzleXpJustAwarded = 0
  puzzleRankMessage = ''
  stopPuzzleTimer(); puzzleStartedAt = null; puzzleElapsed = 0; updatePuzzleTimer()
  puzzlePaint = null
  renderPuzzle()
  layoutPuzzle()
  updatePuzzleStatus()
}

function startPuzzle(level: PuzzleLevel) {
  const { label, size } = PUZZLE_LEVELS[level]
  const grid = makePuzzleGrid(size)
  puzzleLevel = level
  puzzleXpAwarded = false
  puzzleRowClues = grid.map(lineClue)
  puzzleColClues = Array.from({ length: size }, (_, c) => lineClue(grid.map((row) => row[c])))
  puzzleTarget = grid.flat().filter(Boolean).length
  puzzleLevelLabel.textContent = `${label} · ${size} × ${size}`
  setPuzzleMode(1)
  puzzleMenu.hidden = true
  puzzleGame.hidden = false
  resetPuzzleBoard()
}

function showPuzzleMenu() {
  puzzlePaint = null
  stopPuzzleTimer()
  puzzleGame.hidden = true
  document.querySelector<HTMLElement>('#puzzle-ranking')!.hidden = true
  puzzleMenu.hidden = false
}

function openPuzzle() {
  document.querySelector<HTMLElement>('.home-tiles')!.hidden = true
  document.querySelector<HTMLElement>('.daily-goal')!.hidden = true
  learningDashboard.hidden = true
  showPuzzleMenu()
  document.querySelector<HTMLElement>('#puzzle-view')!.hidden = false
}

function puzzleCellFromPoint(x: number, y: number): { r: number; c: number } | null {
  const cell = document.elementFromPoint(x, y)?.closest<HTMLElement>('.nono-cell')
  return cell ? { r: Number(cell.dataset.r), c: Number(cell.dataset.c) } : null
}

function paintPuzzleCell(r: number, c: number) {
  if (puzzlePaint === null || puzzleSolved) return
  startPuzzleTimer()
  const current = puzzleCells[r][c]
  // 지우는 중에는 지금 선택한 입력 방식으로 칠해진 칸만 지운다.
  if (puzzlePaint === 0 ? current !== puzzleMode : current === puzzlePaint) return
  puzzleCells[r][c] = puzzlePaint
  const element = puzzleCellEls[r][c]
  element.classList.toggle('is-filled', puzzlePaint === 1)
  element.classList.toggle('is-marked', puzzlePaint === 2)
  refreshPuzzleLines(r, c)
  // 정답과 똑같은 그림이 아니어도 모든 가로·세로 숫자를 만족하면 완성으로 인정한다.
  puzzleSolved = puzzleRowClues.every((clue, row) => sameClue(playerRowClue(row), clue)) && puzzleColClues.every((clue, col) => sameClue(playerColClue(col), clue))
  nonoGrid.classList.toggle('is-solved', puzzleSolved)
  if (puzzleSolved && puzzleStartedAt !== null) { puzzleElapsed = Date.now() - puzzleStartedAt; stopPuzzleTimer(); updatePuzzleTimer() }
  if (puzzleSolved && !puzzleXpAwarded) {
    // '처음부터'로 다시 풀어도 같은 퍼즐로는 경험치를 또 받을 수 없다.
    puzzleXpAwarded = true
    puzzleXpJustAwarded = awardXp(PUZZLE_XP[puzzleLevel])
    const rank = recordPuzzleTime(puzzleLevel, puzzleElapsed)
    puzzleRankMessage = rank ? ` · 🏆 ${rank}위!` : ` · 랭킹 ${PUZZLE_RANK_LIMIT}위 안에는 들지 못했어요.`
  }
  updatePuzzleStatus()
}

nonoGrid.addEventListener('pointerdown', (event) => {
  const target = puzzleCellFromPoint(event.clientX, event.clientY)
  if (!target || puzzleSolved) return
  event.preventDefault()
  puzzlePaint = puzzleCells[target.r][target.c] === puzzleMode ? 0 : puzzleMode
  try { nonoGrid.setPointerCapture(event.pointerId) } catch { /* 포인터 캡처를 못 해도 칠하기는 동작한다. */ }
  paintPuzzleCell(target.r, target.c)
})
nonoGrid.addEventListener('pointermove', (event) => {
  if (puzzlePaint === null) return
  const target = puzzleCellFromPoint(event.clientX, event.clientY)
  if (target) paintPuzzleCell(target.r, target.c)
})
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) nonoGrid.addEventListener(type, () => { puzzlePaint = null })
nonoGrid.addEventListener('contextmenu', (event) => event.preventDefault())
puzzleModeFill.addEventListener('click', () => setPuzzleMode(1))
puzzleModeMark.addEventListener('click', () => setPuzzleMode(2))
document.querySelectorAll<HTMLButtonElement>('[data-puzzle-level]').forEach((button) => button.addEventListener('click', () => startPuzzle(button.dataset.puzzleLevel as PuzzleLevel)))
document.querySelector<HTMLButtonElement>('#puzzle-reset')!.addEventListener('click', resetPuzzleBoard)
document.querySelector<HTMLButtonElement>('#puzzle-new')!.addEventListener('click', () => startPuzzle(puzzleLevel))
document.querySelector<HTMLButtonElement>('#puzzle-levels-back')!.addEventListener('click', showPuzzleMenu)
document.querySelector<HTMLButtonElement>('#puzzle-ranking-open')!.addEventListener('click', () => {
  puzzleMenu.hidden = true
  document.querySelector<HTMLElement>('#puzzle-ranking')!.hidden = false
  renderPuzzleRanking()
})
document.querySelector<HTMLButtonElement>('#puzzle-ranking-back')!.addEventListener('click', showPuzzleMenu)
document.querySelectorAll<HTMLButtonElement>('[data-rank-level]').forEach((button) => button.addEventListener('click', () => { puzzleRankLevel = button.dataset.rankLevel as PuzzleLevel; renderPuzzleRanking() }))
window.addEventListener('resize', layoutPuzzle)

async function initialize() {
  window.addEventListener('resize', fitWordToCard)
  window.addEventListener('resize', fitMeaningToCard)
  window.addEventListener('resize', () => { if (quizMode === 'en' || quizMode === 'spell') fitQuestionToCard() })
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
  } catch {
    // Use the published word data if saved browser data is unavailable or invalid.
  }

  try {
    const response = await fetch(`${import.meta.env.BASE_URL}word_basic.json`, { cache: 'no-cache' })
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
  examStore = loadExamStore()
  if (examStore.inProgress) { // 시험 도중 앱이 닫힌 경우: 종료된 것으로 보고 0점으로 기록한다
    const startedAt = examStore.inProgress.startedAt
    examStore.records.push({ id: `${startedAt}-aborted`, at: startedAt, day: examStore.inProgress.day, score: 0, correct: 0, total: EXAM_QUESTIONS, reason: 'aborted' })
    examStore.inProgress = null; saveExamStore(examStore)
  }
  renderExamTile()
  const today = localDateKey()
  if (!gameState.attendanceDays.includes(today)) claimDailyMission('attendanceDays', 5)
  loadMarks()
  categories = [...new Set(words.map((item) => item.category?.trim()).filter((category): category is string => Boolean(category)))].sort((a, b) => Number(a) - Number(b))
  wordsByCategory = new Map(categories.map((category) => [category, words.filter((item) => item.category?.trim() === category)]))
  applyScope()
  // Always start at the category chooser; a selected category is a temporary study view.
  currentCategory = null
  currentIndex = 0
  saveState()
  const splash = document.querySelector<HTMLElement>('#opening')
  if (splash) window.setTimeout(() => splash.classList.add('opening-done'), 1300)
  renderDailyGoal()
  renderMissions()
  renderGameProfile()
  renderDashboard()
  updateQuizLaunchLabels()
  render()
  syncAchievements(); achievementToastsOn = true
}

initialize().catch((error: unknown) => {
  categoryView.hidden = false
  studyView.hidden = true
  categoryGrid.textContent = '단어 데이터를 불러오지 못했어요. 페이지를 새로고침해 주세요.'
  statusEl.textContent = error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다.'
})
