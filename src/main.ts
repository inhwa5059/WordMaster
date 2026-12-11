import { cleanSentence, makeOrderPuzzle, orderPrompt, splitWords } from './quiz-order'
import type { OrderPuzzle } from './quiz-order'
import './style.css'
import { buildHighlightPattern } from './highlight.ts'
import { HANJA_ITEMS, IDIOM_ITEMS } from './quiz-data.ts'
import { EXAM_DAILY_LIMIT, EXAM_KEY, EXAM_MINUTES, EXAM_QUESTIONS, buildExamChart, emptyExamStore, formatExamDate, loadExamStore, saveExamStore } from './exam.ts'
import type { ExamStore } from './exam.ts'
import { LAST_BACKUP_KEY, createFullBackup, parseFullBackup, restoreFullBackup } from './backup.ts'
import { YACHT_CATEGORIES, YACHT_ROLLS, YACHT_UPPER_BONUS_AT, YACHT_UPPER_BONUS, isYachtFinished, newYachtState, normalizeYachtState, recordYacht, rollYacht, scoreYacht, toggleHold, totalScore, upperBonus, upperTotal } from './yacht.ts'
import type { YachtCategory, YachtState } from './yacht.ts'
import { MINES_LEVELS, chordCell, flagsPlaced, newMinesGame, openCell as openMinesCell, toggleFlag as toggleMinesFlag } from './mines.ts'
import type { MinesGame, MinesLevel } from './mines.ts'
import { OX_MIN_WORDS, OX_PENALTY_SECONDS, OX_RECORD_KEY, OX_SECONDS, addOxRecord, answerOx, isOxOver, makeOxQuestion, newOxSession, normalizeOxRecords, oxAccuracy, remainingMs, shuffleWords } from './ox-quiz.ts'
import type { OxQuestion, OxRecord, OxSession, OxWord } from './ox-quiz.ts'
import { initScriptView, scriptViewHtml, READING_XP } from './scripts/script-view.ts'
import { NEWS_LINKS, safeNewsUrl } from './news-links.ts'
import { RADIO_CHANNEL_KEY, RADIO_CHANNELS, RADIO_STATS_KEY, radioChannelById, RADIO_XP_SECONDS, RADIO_XP, addRadioSeconds, emptyRadioStats, formatDuration, normalizeRadioStats, radioWeekSeconds, type RadioStats } from './radio.ts'
import { IMPORTANCE_LABELS, POS_CATEGORIES, SCOPE_GROUPS, emptyExclusions, isInScope, normalizeExclusions, posKeys, posLabel, sourceLabel, type ScopeExclusions, type ScopeGroup } from './scope.ts'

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
type CachedWords = { version?: string; words: Word[] }
type Mark = 'hard' | 'good' | 'easy'
type LearningRecord = { uid: number; mark: Mark; finalStudyDate: string }
type StudyCard = { word: Word; review: boolean }
type QuizMode = 'ko' | 'en' | 'listen' | 'speak' | 'spell' | 'cloze' | 'order' | 'hanja' | 'idiom'
const QUIZ_MODES: QuizMode[] = ['ko', 'en', 'listen', 'speak', 'spell', 'cloze', 'order', 'hanja', 'idiom']
const choosesMeaning = (mode: QuizMode) => mode === 'ko' || mode === 'listen' || mode === 'hanja' || mode === 'idiom'
const showsWordPrompt = (mode: QuizMode) => mode === 'ko' || mode === 'speak' || mode === 'hanja' || mode === 'idiom'
type Cloze = { blank: string; full: string; korean?: string } // 예문(빈칸 / 원문) 과 한글 해석
type OrderInfo = { puzzle: OrderPuzzle; sentence: string; korean?: string }
type QuizQuestion = { answer: Word; options: Word[]; maskedIndices?: number[]; cloze?: Cloze; order?: OrderInfo }
type QuizHistoryEntry = { id: string; mode: QuizMode; completedAt: string; score: number; total: number }
type GameState = { totalXp: number; attendanceDays: string[]; wordMissionDays: string[]; quizMissionDays: string[]; quizAnswersByDay: Record<string, number>; achievements: Record<string, string> }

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
/** 3레벨마다 칭호와 공룡 그림이 바뀐다 (public/img/level/1~10.svg) */
const LEVEL_TITLES = ['길 잃은 루키', '알파벳 견습 마법사', '스펠링 수습 기사', '보카 모험가', '그래머 레인저', '센텐스 소서러', '어휘의 팔라딘', '워드 아크메이지', '잉글리시 드래곤 슬레이어', '전설의 워드 마스터']
type AppSettings = { autoPlayWord: boolean; autoShowExamples: boolean; darkMode: boolean; exampleFontSize: number; readingFontSize: number; listeningFontSize: number; quizCounts: Record<QuizMode, number> }
const EXAMPLE_FONT = { min: 13, max: 26 }
// 기본(가장 작은) 크기에서 최대 2배까지 키울 수 있다
const SCRIPT_FONTS = {
  reading: { min: 17, max: 34, label: '독해 스크립트', cssVar: '--reading-font-size', key: 'readingFontSize' },
  listening: { min: 15, max: 30, label: '청해 스크립트', cssVar: '--listening-font-size', key: 'listeningFontSize' },
} as const
type ScriptFontKind = keyof typeof SCRIPT_FONTS
const clampScriptFont = (kind: ScriptFontKind, value: unknown) => { const { min, max } = SCRIPT_FONTS[kind]; return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : min }
const clampExampleFont = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? Math.min(EXAMPLE_FONT.max, Math.max(EXAMPLE_FONT.min, Math.round(value))) : EXAMPLE_FONT.min
const DEFAULT_SETTINGS: AppSettings = { autoPlayWord: true, autoShowExamples: false, darkMode: false, exampleFontSize: EXAMPLE_FONT.min, readingFontSize: SCRIPT_FONTS.reading.min, listeningFontSize: SCRIPT_FONTS.listening.min, quizCounts: { ko: 20, en: 20, listen: 10, speak: 10, spell: 10, cloze: 10, order: 10, hanja: 10, idiom: 10 } }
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
      <div class="topbar-brand">
        <button id="dad-note-trigger" class="mascot-trigger" type="button" aria-label="아빠의 응원 편지 보기" aria-haspopup="dialog"><img src="${BASE_DINO_IMAGE}" alt="영어 단어를 공부하는 귀여운 공룡" /></button>
        <a class="brand" href="./" aria-label="석현이의 English 홈"><span class="brand-name">석현이의 English</span></a>
      </div>
      <div class="topbar-actions">
        <button id="level-trigger" class="level-trigger" type="button" aria-label="레벨과 경험치 확인" aria-haspopup="dialog">
          <span id="level-trigger-title">Lv. 1</span><span class="mini-xp-track"><i id="level-trigger-fill"></i></span><small id="level-trigger-xp">0 / 30 XP</small>
        </button>
        <img id="header-dino" class="header-avatar" src="${import.meta.env.BASE_URL}img/level/1.svg" alt="" />
      </div>
    </header>
    <dialog id="level-dialog" class="level-dialog" aria-labelledby="level-dialog-title">
      <button id="level-dialog-close" class="dialog-close" type="button" aria-label="닫기">×</button>
      <img id="level-dialog-dino" class="level-dialog-dino" src="${import.meta.env.BASE_URL}img/level/1.svg" alt="레벨에 따라 성장하는 공룡" />
      <p class="eyebrow">나의 모험</p>
      <h2 id="level-dialog-title">레벨 1 · 초보</h2>
      <p id="level-dialog-total" class="level-total-xp">총 0 XP</p>
      <div class="level-xp-track" role="progressbar" aria-label="다음 레벨까지 경험치"><span id="level-dialog-fill"></span></div>
      <p id="level-dialog-progress" class="level-progress-copy">다음 레벨까지 30 XP</p>
      <section class="xp-guide"><h3>경험치 획득 방법</h3><p>출석하기 <b>+5 XP</b></p><p>인터넷 라디오 10분 청취 <b>+5 XP</b></p><p>독해 연습 완료 <b>+${READING_XP} XP</b> (스크립트당 하루 한 번)</p><p>단어 20개 학습하기 <b>+20 XP</b></p><p>퀴즈 20문제 풀기 <b>+20 XP</b></p><p>일반 퀴즈 정답 <b>+1 XP</b> · 오답 <b>-1 XP</b></p><p>사자성어·한자 퀴즈도 일반 퀴즈와 같아요 <b>+1 / -1 XP</b></p><p>철자 완성 정답 <b>+3 XP</b> · 오답 <b>-1 XP</b></p><p>알맞은 단어 찾기·어순 배열(고난이도) 정답 <b>+2 XP</b> · 오답 <b>-1 XP</b></p><p>퀴즈 S등급(만점) <b>+100% 보너스</b></p><p>퀴즈 A등급(90점 이상) <b>+50% 보너스</b></p></section>
    </dialog>
    <dialog id="dad-note" class="dad-note-dialog" aria-labelledby="dad-note-title">
      <button id="dad-note-close" class="dialog-close" type="button" aria-label="닫기">×</button>
      <img class="dialog-mascot" src="${import.meta.env.BASE_URL}img/studying_dino.jfif" alt="" />
      <h2 id="dad-note-title">사랑하는 석현이에게</h2>
      <p class="dad-note-message">사랑하는 석현이에게, 석현이만을 위해 아빠가 영어 단어장 앱을 만들었어. 언제나 싫은 소리 안하고 묵묵히 열심히 공부하는 석현이가 너무 자랑스러워. 앞으로도 파이팅 하자! 사랑하는 아빠가 2026년 11월 30일</p>
    </dialog>
    <section id="category-view" class="category-view" aria-label="학습 홈" hidden>
      <div id="today-top" class="dday-top" aria-label="오늘 날짜"></div>
      <section class="daily-goal" aria-label="오늘의 학습 목표">
        <div class="goal-heading"><h2>오늘의 학습 목표</h2></div>
        <div id="daily-missions" class="daily-missions" aria-label="오늘의 미션"></div>
      </section>
      <div class="home-tiles" aria-label="학습 메뉴">
        <button class="home-tile tile-today" id="tile-today" type="button"><span class="tile-icon">📖</span><span class="tile-title">단어 학습</span><small id="today-tile-copy"></small></button>
        <button class="home-tile tile-quiz" id="tile-quiz" type="button"><span class="tile-icon">✦</span><span class="tile-title">퀴즈 도전</span><small>100점에 도전</small></button>
        <button class="home-tile tile-review" id="tile-review" type="button"><span class="tile-icon">↻</span><span class="tile-title">복습</span><small id="review-tile-copy"></small></button>
        <button class="home-tile tile-exam" id="tile-exam" type="button"><span class="tile-icon">📝</span><span class="tile-title">종합 테스트</span><small id="exam-tile-copy">30문제 · 30분</small></button>
        <button class="home-tile tile-listening" id="tile-listening" type="button"><span class="tile-icon">🎧</span><span class="tile-title">독해/청해</span><small id="listening-tile-copy"></small></button>
        <button class="home-tile tile-fun" id="tile-fun" type="button"><span class="tile-icon">🎮</span><span class="tile-title">기타 즐길 거리</span><small>퍼즐 · 게임 · 사자성어 · 한자</small></button>
        <button class="home-tile tile-sing" id="tile-sing" type="button"><span class="tile-icon">🎤</span><span class="tile-title">Sing a song</span><small>준비 중 · 추후 기능 추가 예정</small></button>
        <button class="home-tile tile-stats" id="tile-stats" type="button"><span class="tile-icon">📊</span><span class="tile-title">학습 통계</span><small id="stats-tile-copy"></small></button>
      </div>
      <section id="puzzle-view" class="puzzle-view" aria-labelledby="puzzle-title" hidden>
        <button id="puzzle-back" class="back-button" type="button">← 메인 메뉴</button>
        <div id="puzzle-menu" class="puzzle-menu">
          <h2 id="puzzle-title">네모네모로직</h2>
          <div class="puzzle-levels">
            <button class="puzzle-level-button" data-puzzle-level="easy" type="button"><strong>쉬움</strong><small>5 × 5</small></button>
            <button class="puzzle-level-button" data-puzzle-level="medium" type="button"><strong>중간</strong><small>10 × 10</small></button>
            <button class="puzzle-level-button" data-puzzle-level="hard" type="button"><strong>어려움</strong><small>15 × 15</small></button>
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
<section id="yacht-view" class="puzzle-view yacht-view" aria-labelledby="yacht-title" hidden>
          <button id="yacht-back" class="back-button" type="button">← 메인 메뉴</button>
          <h2 id="yacht-title">🎲 요트 다이스</h2>
          <p class="game-note">주사위 5개를 최대 3번 굴려 12개 칸을 한 번씩 채워요. 상단(1~6) 합계가 63점 이상이면 +35점!</p>
          <p id="yacht-status" class="yacht-status" aria-live="polite"></p>
          <div id="yacht-dice" class="yacht-dice" role="group" aria-label="주사위"></div>
          <button id="yacht-roll" class="yacht-roll" type="button"></button>
          <p class="yacht-tip">굴린 뒤 주사위를 눌러 고정하면 다음에 다시 굴리지 않아요.</p>
          <div id="yacht-board" class="yacht-board"></div>
          <button id="yacht-record" class="yacht-record" type="button" disabled>기록할 칸을 골라 주세요</button>
          <div id="yacht-result" class="yacht-result" hidden></div>
          <button id="yacht-new" class="puzzle-ranking-open" type="button">새 게임</button>
          <h3 class="yacht-records-title">🏆 내 최고 기록</h3>
          <ol id="yacht-record-list" class="puzzle-rank-list"></ol>
        </section>
<section id="ox-view" class="puzzle-view ox-view" aria-labelledby="ox-title" hidden>
          <button id="ox-back" class="back-button" type="button">← 퀴즈 도전</button>
          <h2 id="ox-title">⭕❌ 스피드 O/X 퀴즈</h2>
          <div id="ox-intro">
            <p class="ox-rule">영어 단어와 뜻이 <b>맞는 짝이면 O</b>, <b>아니면 X</b>를 눌러요.<br>제한 시간 <b>${OX_SECONDS / 60}분</b> 안에 최대한 많이 맞히세요. 틀리면 남은 시간이 <b>${OX_PENALTY_SECONDS}초</b> 줄어요.</p>
            <button id="ox-start" class="quiz-next" type="button">시작</button>
            <h3 class="yacht-records-title">🏆 내 최고 기록</h3>
            <ol id="ox-record-list" class="puzzle-rank-list"></ol>
          </div>
          <div id="ox-play" hidden>
            <div class="ox-hud"><strong id="ox-timer" class="puzzle-timer">⏱ 2:00.0</strong><span id="ox-count" class="ox-count"></span></div>
            <div class="ox-bar" aria-hidden="true"><i id="ox-bar-fill"></i></div>
            <div id="ox-card" class="ox-card"><span id="ox-penalty" class="ox-penalty" aria-hidden="true">-${OX_PENALTY_SECONDS}초</span><p id="ox-word" class="ox-word"></p><p id="ox-meaning" class="ox-meaning"></p></div>
            <div class="ox-buttons"><button id="ox-no" class="ox-btn is-no" type="button" aria-label="X 틀린 짝">✕</button><button id="ox-yes" class="ox-btn is-yes" type="button" aria-label="O 맞는 짝">◯</button></div>
            <p class="ox-hint">키보드: ← X · → O</p>
          </div>
          <div id="ox-result" class="ox-result" hidden></div>
        </section>
<section id="mines-view" class="puzzle-view mines-view" aria-labelledby="mines-title" hidden>
          <button id="mines-back" class="back-button" type="button">← 메인 메뉴</button>
          <h2 id="mines-title">💣 지뢰찾기</h2>
          <p class="game-note">지뢰가 없는 칸을 모두 열면 성공! 숫자는 주변 8칸의 지뢰 수예요. 첫 번째 칸은 항상 안전해요.</p>
          <div class="puzzle-rank-tabs" id="mines-levels" role="group" aria-label="난이도">
            <button type="button" data-mines-level="easy">쉬움</button>
            <button type="button" data-mines-level="normal">보통</button>
            <button type="button" data-mines-level="hard">어려움</button>
          </div>
          <div class="puzzle-toolbar">
            <strong id="mines-flags" class="puzzle-timer">🚩 0</strong>
            <button id="mines-new" class="puzzle-mode" type="button">🙂 새 게임</button>
            <span id="mines-timer" class="puzzle-timer">⏱ 00:00.0</span>
          </div>
          <div class="puzzle-modes mines-modes" role="group" aria-label="입력 방식">
            <button type="button" class="puzzle-mode is-active" data-mines-mode="open">⛏ 열기</button>
            <button type="button" class="puzzle-mode" data-mines-mode="flag">🚩 깃발</button>
          </div>
          <div id="mines-board" class="mines-board" role="grid" aria-label="지뢰찾기 판"></div>
          <p id="mines-message" class="mines-message" aria-live="polite"></p>
          <p class="yacht-tip">길게 누르거나 마우스 오른쪽 버튼으로 깃발을 꽂아요. 깃발 수가 맞는 숫자 칸을 누르면 주변을 한꺼번에 열어요.</p>
          <h3 class="yacht-records-title">🏆 <span id="mines-rank-title">쉬움</span> 랭킹</h3>
          <ol id="mines-rank-list" class="puzzle-rank-list"></ol>
        </section>
      <section id="radio-view" class="radio-view" aria-labelledby="radio-title" hidden>
        <button id="radio-back" class="back-button" type="button">← 청해</button>
        <div class="intro"><h1 id="radio-title">인터넷 라디오</h1><p class="subtitle">영어 방송을 들으며 귀를 열어요. 듣고 싶은 채널을 골라 주세요.</p></div>
        <div id="radio-channels" class="radio-channels" role="group" aria-label="라디오 채널"></div>
        <section class="radio-player" aria-label="라디오 플레이어">
          <div class="radio-status-row"><span id="radio-dot" class="radio-dot" aria-hidden="true"></span><strong id="radio-status" aria-live="polite">정지됨</strong></div>
          <button id="radio-toggle" class="radio-toggle" type="button">▶ 재생</button>
          <p id="radio-error" class="radio-error" role="alert" hidden></p>
          <div class="radio-next"><div id="radio-progress" class="radio-progress" role="progressbar" aria-label="다음 경험치까지 청취 시간" aria-valuemin="0" aria-valuemax="${RADIO_XP_SECONDS}" aria-valuenow="0"><span id="radio-progress-fill"></span></div><small id="radio-progress-text"></small></div>
          <p id="radio-xp-note" class="radio-xp-note" aria-live="polite"></p>
        </section>
        <section class="radio-stats" aria-label="청취 시간 통계"><h2>청취 시간</h2>
          <div class="radio-stat-grid"><div><small>오늘</small><strong id="radio-stat-today">0초</strong></div><div><small>이번 주</small><strong id="radio-stat-week">0초</strong></div><div><small>누적</small><strong id="radio-stat-total">0초</strong></div></div>
          <p class="radio-note">실제로 소리가 재생된 시간만 집계해요. 일시정지·버퍼링·오류로 멈춘 시간은 빠지고, 10분이 안 된 시간은 다음 청취에 이어서 쌓여요. 일시정지 후 다시 재생하면 현재 방송에 바로 연결돼요.</p>
          <p class="radio-note">방송 제공: EBS 반디야 · Slow English FM</p>
        </section>
      </section>
      ${scriptViewHtml}
      <div id="menu-subview" hidden>
        <button id="subview-back" class="back-button" type="button">← 메인 메뉴</button>
      <section id="learning-dashboard" class="learning-dashboard" aria-labelledby="dashboard-title">
        <h2 id="dashboard-title">이번 주 학습 기록</h2>
        <div id="weekly-chart" class="weekly-chart" aria-label="이번 주 월요일부터 토요일까지 하루별 학습 단어 수"></div>
        <section class="calendar-panel" aria-labelledby="calendar-title">
          <h3 class="calendar-section-title">이번 달 학습 달력</h3>
          <div class="calendar-month-nav"><button id="calendar-prev" type="button" aria-label="이전 달">‹</button><h2 id="calendar-title"></h2><button id="calendar-next" type="button" aria-label="다음 달">›</button></div>
          <div class="calendar-weekdays" aria-hidden="true"><span>일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span></div>
          <div id="calendar-grid" class="calendar-grid" aria-label="학습 달력"></div>
        </section>
        <div class="dashboard-heading recent-heading"><h3 class="calendar-section-title">최근 퀴즈</h3><button id="quiz-summary-toggle" class="quiz-history-toggle" type="button" aria-expanded="false" aria-controls="quiz-history">전체 기록 ⌄</button></div>
        <div id="dashboard-recent-quizzes" class="dashboard-recent-quizzes" aria-label="최근 퀴즈 3회"></div>
        <section id="quiz-history" class="history-panel" hidden><h3>퀴즈 기록</h3><div id="recent-quiz-history" class="history-list"></div></section>
      </section>
        <div id="review-subtiles" class="review-subtiles menu-list" hidden>
          <button class="home-tile tile-review" id="tile-smart-review" type="button"><span class="tile-icon">↻</span><span class="tile-title">스마트 복습</span><small>복습할 단어를 다시 만나요</small></button>
          <button class="home-tile tile-weak" id="tile-weak-review" type="button"><span class="tile-icon">◎</span><span class="tile-title">취약 단어</span><small>어려웠던 단어를 모아 봐요</small></button>
          <button class="home-tile tile-star" id="tile-star-review" type="button"><span class="tile-icon">★</span><span class="tile-title">필수 암기</span><small id="star-review-copy">별점을 준 단어</small></button>
        </div>
        <div id="listen-subtiles" class="review-subtiles menu-list" hidden>
          <button class="home-tile tile-listening" id="listening-radio" type="button"><span class="tile-icon">📻</span><span class="tile-title">인터넷 라디오</span><small id="radio-tile-copy">EBS 반디야 · Slow English FM</small></button>
          <button class="home-tile tile-news" id="listening-news" type="button"><span class="tile-icon">🗞️</span><span class="tile-title">인터넷 뉴스 읽기</span><small>영어 뉴스 사이트 열기</small></button>
          <button class="home-tile tile-script" id="script-manage" type="button"><span class="tile-icon">🗂️</span><span class="tile-title">스크립트 관리</span><small id="script-manage-copy">등록 · 수정 · 내보내기</small></button>
          <button class="home-tile tile-listening" id="listening-script" type="button"><span class="tile-icon">🎧</span><span class="tile-title">청해 연습</span><small id="listening-script-copy">스크립트를 듣고 연습</small></button>
          <button class="home-tile tile-reading" id="reading-script" type="button"><span class="tile-icon">📖</span><span class="tile-title">독해 연습</span><small id="reading-script-copy">스크립트를 문장별로 읽기</small></button>
        </div>
        <div id="news-subtiles" class="review-subtiles menu-list" hidden><div id="news-links" class="news-links"></div></div>
        <div id="fun-subtiles" class="review-subtiles menu-list" hidden>
          <button class="home-tile tile-puzzle" id="tile-puzzle" type="button"><span class="tile-icon">◇</span><span class="tile-title">두뇌 퍼즐</span><small>네모네모로직</small></button>
          <button class="home-tile tile-yacht" id="tile-yacht" type="button"><span class="tile-icon">🎲</span><span class="tile-title">요트 다이스</span><small>솔로 · 12라운드 최고점 도전</small></button>
          <button class="home-tile tile-mines" id="tile-mines" type="button"><span class="tile-icon">💣</span><span class="tile-title">지뢰찾기</span><small>빨리 찾을수록 랭킹 상승</small></button>
          <button class="home-tile tile-idiom" id="tile-idiom" type="button"><span class="tile-icon">成</span><span class="tile-title">사자성어 퀴즈</span><small id="idiom-tile-count"></small></button>
          <button class="home-tile tile-hanja" id="tile-hanja" type="button"><span class="tile-icon">字</span><span class="tile-title">한자 퀴즈</span><small id="hanja-tile-count"></small></button>
        </div>
        <div id="star-scope" class="star-scope" hidden><p class="star-scope-note">필수 암기에서 외울 별점을 골라요. 단어 카드의 뒷면 아래 별을 눌러 별점을 줄 수 있어요.</p><div id="star-scope-options" class="star-scope-options"></div></div>
      </div>
      <div class="quiz-launcher" hidden>
        <p id="quiz-launch-message" class="quiz-launch-message" role="alert" hidden></p>
        <div class="quiz-launch-buttons">
          <button id="start-korean-quiz" class="quiz-launch-button" type="button"><span class="qlb-icon" aria-hidden="true">가</span><span class="qlb-title">뜻 고르기</span><small>20문제</small></button>
          <button id="start-english-quiz" class="quiz-launch-button" type="button"><span class="qlb-icon" aria-hidden="true">A</span><span class="qlb-title">단어 고르기</span><small>20문제</small></button>
          <button id="start-listen-quiz" class="quiz-launch-button" type="button"><span class="qlb-icon" aria-hidden="true">♫</span><span class="qlb-title">듣기 퀴즈</span><small>10문제</small></button>
          <button id="start-spell-quiz" class="quiz-launch-button" type="button"><span class="qlb-icon" aria-hidden="true">⌨</span><span class="qlb-title">철자 완성<em class="qlb-badge is-xp3">✦ 경험치 3배</em></span><small>10문제</small></button>
          <button id="start-cloze-quiz" class="quiz-launch-button" type="button"><span class="qlb-icon" aria-hidden="true">＿</span><span class="qlb-title">알맞은 단어 찾기<em class="qlb-badge is-xp2">✦ 경험치 2배</em></span><small>10문제</small></button>
          <button id="start-order-quiz" class="quiz-launch-button" type="button"><span class="qlb-icon" aria-hidden="true">★</span><span class="qlb-title">어순 배열<em class="qlb-badge is-xp2">✦ 경험치 2배</em></span><small>10문제</small></button>
          <button id="start-speak-quiz" class="quiz-launch-button" type="button"><span class="qlb-icon" aria-hidden="true">🎙</span><span class="qlb-title">말하기 퀴즈</span><small>10문제</small></button>
          <button id="start-ox-quiz" class="quiz-launch-button" type="button"><span class="qlb-icon" aria-hidden="true">⭕</span><span class="qlb-title">스피드 O/X</span><small>2분 · 오답 -10초</small></button>
        </div>
      </div>
    </section>
    <section id="settings-view" class="settings-view" aria-labelledby="settings-title" hidden>
        <h1 id="settings-title">설정</h1>
        <section class="settings-group" aria-labelledby="appearance-settings-title"><h2 id="appearance-settings-title">화면</h2><label class="setting-row"><span><strong>예문·해석 글자 크기</strong><small id="example-font-value"></small></span><input id="setting-example-font" class="range-input" type="range" min="13" max="26" step="1" aria-label="예문·해석 글자 크기"></label>${(Object.keys(SCRIPT_FONTS) as ScriptFontKind[]).map((kind) => `<label class="setting-row"><span><strong>${SCRIPT_FONTS[kind].label} 글자 크기</strong><small id="script-font-${kind}-value"></small></span><input id="setting-script-font-${kind}" class="range-input" type="range" min="${SCRIPT_FONTS[kind].min}" max="${SCRIPT_FONTS[kind].max}" step="1" aria-label="${SCRIPT_FONTS[kind].label} 글자 크기"></label>`).join('')}<label class="setting-row"><span><strong>다크 모드</strong><small>어두운 배경과 밝은 글씨를 사용해요.</small></span><input id="setting-dark-mode" type="checkbox" role="switch"></label></section>
      <section class="settings-group" aria-labelledby="study-settings-title"><h2 id="study-settings-title">단어 학습</h2>
        <label class="setting-row"><span><strong>단어 자동 재생</strong><small>학습을 시작하거나 다음 단어로 넘어갈 때 발음을 재생해요.</small></span><input id="setting-auto-play" type="checkbox" role="switch"></label>
        <label class="setting-row"><span><strong>예시 자동 보기</strong><small>단어 카드에서 예문을 자동으로 펼쳐요.</small></span><input id="setting-auto-examples" type="checkbox" role="switch"></label>
      </section>
      <section class="settings-group" aria-labelledby="quiz-settings-title"><h2 id="quiz-settings-title">퀴즈 문제 수</h2>
        <label class="setting-row"><span><strong>뜻 고르기</strong></span><select data-quiz-count="ko" aria-label="뜻 고르기 문제 수"></select></label>
        <label class="setting-row"><span><strong>단어 고르기</strong></span><select data-quiz-count="en" aria-label="단어 고르기 문제 수"></select></label>
        <label class="setting-row"><span><strong>듣기 퀴즈</strong></span><select data-quiz-count="listen" aria-label="듣기 퀴즈 문제 수"></select></label>
        <label class="setting-row"><span><strong>철자 완성</strong></span><select data-quiz-count="spell" aria-label="철자 완성 문제 수"></select></label>
        <label class="setting-row"><span><strong>알맞은 단어 찾기</strong><small>고난이도 · 정답 +2 XP / 오답 -1 XP</small></span><select data-quiz-count="cloze" aria-label="알맞은 단어 찾기 문제 수"></select></label>
        <label class="setting-row"><span><strong>어순 배열</strong><small>고난이도 · 정답 +2 XP / 오답 -1 XP</small></span><select data-quiz-count="order" aria-label="어순 배열 문제 수"></select></label>
        <label class="setting-row"><span><strong>말하기 퀴즈</strong></span><select data-quiz-count="speak" aria-label="말하기 퀴즈 문제 수"></select></label>
        <label class="setting-row"><span><strong>사자성어 퀴즈</strong></span><select data-quiz-count="idiom" aria-label="사자성어 퀴즈 문제 수"></select></label>
        <label class="setting-row"><span><strong>한자 퀴즈</strong></span><select data-quiz-count="hanja" aria-label="한자 퀴즈 문제 수"></select></label>
      </section>
      <section class="settings-group backup-group" aria-labelledby="backup-settings-title"><h2 id="backup-settings-title">백업 · 복원</h2><p class="settings-description">학습 기록, 별점, 설정, 경험치까지 한 파일로 저장해요. 홈 화면 앱을 지우거나 기기를 바꾸기 전에 꼭 백업해 두세요.</p><p id="backup-last" class="backup-last"></p><div class="backup-actions"><button id="backup-export" class="backup-button is-primary" type="button">전체 백업 저장</button><button id="backup-import" class="backup-button" type="button">백업 불러오기</button><input id="backup-file" type="file" accept="application/json,.json" hidden></div><p id="backup-status" class="settings-description" role="status"></p></section>
      <section class="settings-group reset-group" aria-labelledby="reset-settings-title"><h2 id="reset-settings-title">학습 데이터 초기화</h2>
        <p class="settings-description">초기화할 항목을 선택하면 먼저 확인 메시지가 표시돼요.</p>
        <button class="reset-button" data-reset="marks" type="button">단어 학습 데이터 초기화</button>
        <button class="reset-button" data-reset="daily" type="button">오늘의 단어 학습 초기화</button>
        <button class="reset-button" data-reset="quiz" type="button">퀴즈 이력 초기화</button>
        <button class="reset-button" data-reset="xp" type="button">경험치만 초기화</button>
        <button class="reset-button reset-all" data-reset="all" type="button">전체 데이터 초기화</button>
      </section>
    </section>
    <section id="scope-view" class="settings-view scope-view" aria-labelledby="scope-title" hidden>
      <h1 id="scope-title">학습 범위</h1>
      <p class="settings-description scope-notice"><b>퀴즈·단어 학습·복습에 적용돼요.</b> (필수 암기는 별점을 준 단어가 모두 나와요.) 항목마다 따로, 여러 개를 고를 수 있어요.</p>
      <p id="scope-summary" class="scope-summary" aria-live="polite"></p>
      <section class="settings-group scope-group"><div class="scope-heading"><h2>Book</h2><button class="scope-all" data-scope-all="book" type="button">전체 해제</button></div><div id="scope-book" class="scope-chips" role="group" aria-label="Book 선택"></div></section>
      <section class="settings-group scope-group"><div class="scope-heading"><h2>품사</h2><button class="scope-all" data-scope-all="pos" type="button">전체 해제</button></div><div id="scope-pos" class="scope-chips" role="group" aria-label="품사 선택"></div></section>
      <section class="settings-group scope-group"><div class="scope-heading"><h2>중요도</h2><button class="scope-all" data-scope-all="importance" type="button">전체 해제</button></div><div id="scope-importance" class="scope-chips" role="group" aria-label="중요도 선택"></div></section>
      <button id="scope-reset" class="scope-reset" type="button">모두 선택으로 되돌리기</button>
    </section>
    <section id="study" class="study" aria-labelledby="page-title" hidden>
      <div class="intro">
        <button id="back-categories" class="back-button" type="button"><span aria-hidden="true">←</span> 메인 메뉴</button>
        <h1 id="page-title">단어를 하나씩 익혀봐요</h1>
      </div>
      <div class="progress-row">
        <span id="counter" class="counter">불러오는 중</span>
        <span id="category" class="category"></span>
      </div>
      <div id="flashcard-shell" class="flashcard-shell">
        <div class="card-stage">
        <button id="flashcard" class="flashcard" type="button" aria-expanded="false" aria-label="단어 카드. 눌러서 뜻 보기">
          <span class="flashcard-inner">
            <span class="flashcard-face flashcard-front">
              <span class="card-top"><span id="importance-badge" class="importance-badge" hidden></span></span>
              <span class="card-content"><span id="word" class="word">잠시만요</span></span>
              <span id="front-pos" class="back-meta back-pos"></span>
              <span id="front-source" class="back-meta back-source"></span>
            </span>
            <span class="flashcard-face flashcard-back" aria-hidden="true">
              <span id="back-word" class="back-word"></span>
              <span id="meaning" class="meaning" hidden></span>
              <span id="back-pos" class="back-meta back-pos"></span>
              <span id="back-source" class="back-meta back-source"></span>
            </span>
          </span>
        </button>
        <div id="card-stars" class="card-stars" hidden></div>
        </div>
        <section id="examples-panel" class="examples-panel" aria-label="단어 예시" hidden>
          <div class="examples-heading"><span>예문</span><span id="examples-count"></span></div>
          <ol id="examples-list" class="examples-list"></ol>
        </section>
      </div>
      <div class="study-tools">
        <button id="speak" class="tool-button" type="button" aria-label="단어 발음 듣기"><span aria-hidden="true">◖)))</span> 발음 듣기</button>
        <button id="examples-toggle" class="tool-button" type="button" aria-expanded="false" aria-controls="examples-panel"><span aria-hidden="true">☰</span> 예문 보기</button>
      </div>
      <p id="speech-feedback" class="speech-feedback" aria-live="polite"></p>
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
        <ul class="exam-rules"><li>뜻 고르기 · 단어 고르기 · 듣기 · 철자 완성 · 알맞은 단어 찾기 · 어순 배열에서 5문제씩 나와요. (학습 범위가 적용돼요)</li><li>시작하면 중간에 나갈 수 없고, 나가면 그 자리에서 시험이 종료돼요.</li><li>정답은 시험이 끝난 뒤에 알려 드려요.</li><li>80점 이상이면 점수 × 3 만큼 경험치를 받아요.</li></ul>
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
const frontPosEl = document.querySelector<HTMLSpanElement>('#front-pos')!
const frontSourceEl = document.querySelector<HTMLSpanElement>('#front-source')!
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
const calendarGrid = document.querySelector<HTMLDivElement>('#calendar-grid')!
const calendarTitle = document.querySelector<HTMLHeadingElement>('#calendar-title')!
const quizLauncher = document.querySelector<HTMLElement>('.quiz-launcher')!
const menuSubview = document.querySelector<HTMLElement>('#menu-subview')!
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
const startOrderQuizButton = document.querySelector<HTMLButtonElement>('#start-order-quiz')!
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
const scripts = initScriptView({
  onBack: () => returnToParentMenu(),
  awardXp: (amount) => { awardXp(amount); renderMissions() },
  onCountChange: (counts) => {
    const set = (id: string, text: string) => { const el = document.querySelector<HTMLElement>(id); if (el) el.textContent = text }
    set('#script-manage-copy', counts.total ? `저장된 스크립트 ${counts.total}개` : '등록 · 수정 · 내보내기')
    set('#listening-script-copy', counts.listening ? `청해 스크립트 ${counts.listening}개` : '스크립트를 듣고 연습')
    set('#reading-script-copy', counts.reading ? `독해 스크립트 ${counts.reading}개` : '스크립트를 문장별로 읽기')
  },
})
const weeklyChart = document.querySelector<HTMLDivElement>('#weekly-chart')!
const quizHistoryPanel = document.querySelector<HTMLElement>('#quiz-history')!
const quizHistoryList = document.querySelector<HTMLDivElement>('#recent-quiz-history')!
const dashboardRecentQuizzes = document.querySelector<HTMLDivElement>('#dashboard-recent-quizzes')!
dashboardRecentQuizzes.setAttribute('role', 'button')
dashboardRecentQuizzes.tabIndex = 0
const quizSummaryToggle = document.querySelector<HTMLButtonElement>('#quiz-summary-toggle')!
const flashcardShell = document.querySelector<HTMLDivElement>('#flashcard-shell')!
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
let scopedWords: Word[] = [] // 학습 범위 안의 단어. 퀴즈·단어 학습·복습이 이 목록을 쓴다 (필수 암기는 범위와 무관)
const quizPoolCache = new Map<string, Word[]>()
let scope: ScopeExclusions = loadScope()
let dataVersion = ''
let studying = false // 학습 화면이 열려 있는지
let currentIndex = 0
let revealed = false
let examplesVisible = false
let lastSubview: 'quiz' | 'review' | 'fun' | 'listen' | null = null
let currentSubview: Subview | null = null // 학습·퀴즈·퍼즐을 연 상위 메뉴 (뒤로 가면 여기로 돌아간다)
const SUBVIEW_NAMES = { quiz: '퀴즈 도전', review: '복습', fun: '기타 즐길 거리', listen: '독해/청해', news: '독해/청해' } as const
let meaningSeen = false // 현재 카드를 한 번이라도 뒤집어 뜻을 봤는지 (뜻을 본 뒤에야 해석·별점·학습 버튼이 나온다)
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
      readingFontSize: clampScriptFont('reading', saved.readingFontSize),
      listeningFontSize: clampScriptFont('listening', saved.listeningFontSize),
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
  let nextLevelXp = level * 30
  while (progressXp >= nextLevelXp) { progressXp -= nextLevelXp; level += 1; nextLevelXp = level * 30 }
  return { level, progressXp, nextLevelXp }
}

function levelTier(level: number) { return Math.min(LEVEL_TITLES.length, Math.floor((level - 1) / 3) + 1) }
function levelTitle(level: number) { return LEVEL_TITLES[levelTier(level) - 1] }
function levelImage(level: number) { return `${import.meta.env.BASE_URL}img/level/${levelTier(level)}.svg` }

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
  headerDino.src = image; headerDino.alt = `${title} (레벨 ${level})`
  levelDialogDino.src = image; levelDialogDino.alt = `${title} (레벨 ${level})`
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
  const attended = gameState.attendanceDays.includes(today)
  const missions = [
    { title: '단어 학습', done: gameState.wordMissionDays.includes(today), value: Math.min(WORD_GOAL, dailyStudyCount()), goal: WORD_GOAL, unit: '개' },
    { title: '퀴즈', done: gameState.quizMissionDays.includes(today), value: Math.min(QUIZ_GOAL, gameState.quizAnswersByDay[today] ?? 0), goal: QUIZ_GOAL, unit: '문제' },
  ]
  const attendance = document.createElement('div'); attendance.className = `daily-mission${attended ? ' is-complete' : ''}`
  const mark = document.createElement('span'); mark.className = 'mission-indicator'; mark.textContent = attended ? '✓' : '○'
  const title = document.createElement('strong'); title.textContent = '출석하기'
  const state = document.createElement('small'); state.textContent = attended ? '완료' : '방문하면 완료'
  attendance.append(mark, title, state)
  dailyMissions.replaceChildren(attendance, ...missions.map((mission) => {
    const row = document.createElement('div'); row.className = `daily-mission goal-mission${mission.done ? ' is-complete' : ''}`
    const indicator = document.createElement('span'); indicator.className = 'mission-indicator'; indicator.textContent = mission.done ? '✓' : '○'
    const name = document.createElement('strong'); name.textContent = mission.title
    const progress = document.createElement('small'); progress.textContent = `${mission.value} / ${mission.goal}${mission.unit}`
    const track = document.createElement('div'); track.className = 'mission-track'; track.setAttribute('role', 'progressbar'); track.setAttribute('aria-label', `${mission.title} 진행`)
    track.setAttribute('aria-valuemin', '0'); track.setAttribute('aria-valuemax', String(mission.goal)); track.setAttribute('aria-valuenow', String(mission.value))
    const fill = document.createElement('span'); fill.style.width = `${mission.value / mission.goal * 100}%`; track.append(fill)
    row.append(indicator, name, progress, track)
    return row
  }))
}

/** 홈 상단: 오늘 날짜와 요일 */
function renderTodayTop() {
  document.querySelector<HTMLElement>('#today-top')!.textContent = new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })
}

/** 홈 타일에는 설명 대신 짧은 현황만 보여 준다. */
function renderTileStatus() {
  const set = (id: string, text: string) => { const el = document.querySelector<HTMLElement>(id); if (el) el.textContent = text }
  set('#today-tile-copy', `오늘 ${dailyStudyCount()}개 학습`)
  set('#review-tile-copy', `복습 ${scopedWords.filter((word) => isReviewWord(word, 'review')).length}개 · 취약 ${scopedWords.filter((word) => isReviewWord(word, 'weak')).length}개`)
  set('#listening-tile-copy', radioState === 'playing' || radioState === 'buffering' ? '● 라디오 재생 중' : `오늘 ${formatDuration(radioStats.byDay[localDateKey()] ?? 0)} 청취`)
  set('#stats-tile-copy', `학습한 단어 ${marks.size}개`)
}

function applyExampleFont() {
  for (const kind of Object.keys(SCRIPT_FONTS) as ScriptFontKind[]) {
    const info = SCRIPT_FONTS[kind]; const value = settings[info.key]
    document.documentElement.style.setProperty(info.cssVar, `${value}px`)
    document.querySelector<HTMLInputElement>(`#setting-script-font-${kind}`)!.value = String(value)
    document.querySelector<HTMLElement>(`#script-font-${kind}-value`)!.textContent = `${value}px${value === info.min ? ' (기본)' : ''}`
  }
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

function resetData(kind: 'marks' | 'daily' | 'quiz' | 'xp' | 'all') {
  const labels = { xp: '경험치(레벨)', marks: '단어 학습 데이터(어려움/좋음/쉬움 표시)', daily: '오늘의 단어 학습 기록', quiz: '퀴즈 이력', all: '단어 학습 데이터, 오늘의 학습 기록, 퀴즈 이력, 종합 테스트 점수, 별점과 경험치' }
  if (!window.confirm(`${labels[kind]}을(를) 초기화할까요? 이 작업은 되돌릴 수 없습니다.`)) return
  try {
    if (kind === 'marks' || kind === 'all') { localStorage.removeItem(MARKS_KEY); marks.clear(); scheduledReviewIds.clear() }
    if (kind === 'daily' || kind === 'all') {
      for (const key of Object.keys(localStorage)) if (key.startsWith('wordmaster.daily.')) localStorage.removeItem(key)
      localStorage.removeItem(COMPLETED_DAYS_KEY)
    }
    if (kind === 'quiz' || kind === 'all') localStorage.removeItem(QUIZ_HISTORY_KEY)
    if (kind === 'xp') { gameState.totalXp = 0; saveGameState() } // 경험치만 0으로, 출석·업적 기록은 그대로
    if (kind === 'all') {
      gameState = { totalXp: 0, attendanceDays: [], wordMissionDays: [], quizMissionDays: [], quizAnswersByDay: {}, achievements: {} }
      localStorage.removeItem(GAME_STATE_KEY)
      examStore = emptyExamStore(); localStorage.removeItem(EXAM_KEY)
      radioStats = emptyRadioStats(); localStorage.removeItem(RADIO_STATS_KEY)
    stars = {}; localStorage.removeItem(STARS_KEY)
    }
  } catch { statusEl.textContent = '일부 데이터를 초기화하지 못했습니다.' }
  renderDailyGoal(); renderDashboard(); renderCalendar(); render()
  renderGameProfile(); renderMissions()
  statusEl.textContent = `${labels[kind]}을(를) 초기화했습니다.`
}

document.querySelector<HTMLButtonElement>('#nav-home')!.addEventListener('click', showHome)
document.querySelector<HTMLButtonElement>('#nav-scope')!.addEventListener('click', showScope)
document.querySelector<HTMLButtonElement>('#nav-settings')!.addEventListener('click', showSettings)
document.querySelector<HTMLInputElement>('#setting-dark-mode')!.addEventListener('change', (event) => { settings.darkMode = (event.currentTarget as HTMLInputElement).checked; document.documentElement.dataset.theme = settings.darkMode ? 'dark' : 'light'; saveSettings() })
for (const kind of Object.keys(SCRIPT_FONTS) as ScriptFontKind[]) {
  document.querySelector<HTMLInputElement>(`#setting-script-font-${kind}`)!.addEventListener('input', (event) => { settings[SCRIPT_FONTS[kind].key] = clampScriptFont(kind, Number((event.currentTarget as HTMLInputElement).value)); saveSettings(); applyExampleFont() })
}
document.querySelector<HTMLInputElement>('#setting-example-font')!.addEventListener('input', (event) => { settings.exampleFontSize = clampExampleFont(Number((event.currentTarget as HTMLInputElement).value)); saveSettings(); applyExampleFont() })
document.querySelector<HTMLInputElement>('#setting-auto-play')!.addEventListener('change', (event) => { settings.autoPlayWord = (event.currentTarget as HTMLInputElement).checked; saveSettings() })
document.querySelector<HTMLInputElement>('#setting-auto-examples')!.addEventListener('change', (event) => { settings.autoShowExamples = (event.currentTarget as HTMLInputElement).checked; saveSettings() })
document.querySelectorAll<HTMLSelectElement>('[data-quiz-count]').forEach((select) => select.addEventListener('change', () => { settings.quizCounts[select.dataset.quizCount as QuizMode] = Number(select.value); saveSettings(); updateQuizLaunchLabels() }))
document.querySelectorAll<HTMLButtonElement>('[data-reset]').forEach((button) => button.addEventListener('click', () => resetData(button.dataset.reset as Parameters<typeof resetData>[0])))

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
  const container = document.querySelector<HTMLElement>('#star-scope-options')!
  container.replaceChildren(...STAR_LEVELS.map((level) => {
    const label = document.createElement('label'); label.className = 'star-scope-option'
    const input = document.createElement('input'); input.type = 'checkbox'; input.value = String(level); input.checked = starScope.includes(level)
    input.addEventListener('change', () => {
      starScope = [...container.querySelectorAll<HTMLInputElement>('input:checked')].map((item) => Number(item.value))
      saveStarScope(); updateStarCounts()
    })
    label.append(input, document.createTextNode(`${'★'.repeat(level)} (${words.filter((word) => stars[word.id] === level).length}개)`)); return label
  }))
}

document.querySelector<HTMLButtonElement>('#tile-star-review')!.addEventListener('click', () => startStudy('star'))

// ---- 업적 ----
const LEVEL_ACHIEVEMENTS = [5, 10, 15, 20, 25, 30]
const QUIZ_ACHIEVEMENT_SCORES = [90, 95, 100]
const QUIZ_ACHIEVEMENT_COUNT = 30 // 30문제 퀴즈만 인정
const STREAK_ACHIEVEMENTS = [10, 25, 50, 100, 200]
const EXAM_STREAK_ACHIEVEMENTS = [1, 3, 5]
const EXAM_TOTAL_ACHIEVEMENTS = [5, 10, 20]
const EXAM_PASS_SCORE = 90
const WORD_GOAL = 20 // 오늘의 학습 목표(단어 수)
const QUIZ_GOAL = 20 // 오늘의 학습 목표(퀴즈 문제 수)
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
const EXAM_MODES: QuizMode[] = ['ko', 'en', 'listen', 'spell', 'cloze', 'order'] // 유형별 5문제, 총 30문제
const EXAM_PER_MODE = EXAM_QUESTIONS / EXAM_MODES.length
const EXAM_XP_MIN_SCORE = 80
const EXAM_XP_PER_POINT = 3
const EXAM_TITLES: Record<QuizMode, string> = { ko: '뜻 고르기', en: '단어 고르기', listen: '듣기 퀴즈', speak: '말하기 퀴즈', spell: '철자 완성', cloze: '알맞은 단어 찾기', order: '어순 배열', hanja: '한자 퀴즈', idiom: '사자성어 퀴즈' }
const EXAM_INSTRUCTIONS: Partial<Record<QuizMode, string>> = { ko: '영어 단어에 맞는 한글 뜻을 고르세요.', en: '한글 뜻에 맞는 영어 단어를 고르세요.', listen: '단어의 발음을 듣고 알맞은 뜻을 고르세요.', spell: '뜻을 보고 가려진 철자를 채우세요.', cloze: '빈칸에 들어갈 알맞은 단어를 고르세요.', order: '연속된 네 단어가 가려져 있어요. ★ 자리에 들어갈 단어를 고르세요.', hanja: '한자에 맞는 뜻을 고르세요.', idiom: '사자성어에 맞는 뜻을 고르세요.' }
const ex = (selector: string) => document.querySelector<HTMLElement>(selector)!
let examStore: ExamStore = emptyExamStore()
let examQuestions: ExamQuestion[] = []
let examAnswers: Array<number | null> = []
let examSpell: string[][] = [] // 철자 완성 답안(문제별 입력 글자)
const spellText = (question: QuizQuestion, letters: string[]) => { const chars = [...question.answer.word]; question.maskedIndices?.forEach((position, hidden) => { chars[position] = letters[hidden] || '＿' }); return chars.join('') }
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
    examQuestions = next; examAnswers = Array(next.length).fill(null); examSpell = next.map((question) => (question.maskedIndices ?? []).map(() => '')); examIndex = 0; examResult = null; examRunning = true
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
  questionEl.textContent = mode === 'order' && question.order ? orderPrompt(question.order.puzzle) : mode === 'cloze' && question.cloze ? question.cloze.blank : showsWordPrompt(mode) ? question.answer.word : mode === 'listen' ? '발음을 듣고 뜻을 골라 보세요' : question.answer.meaning
  questionEl.classList.toggle('is-listen-prompt', mode === 'listen')
  questionEl.classList.toggle('is-hanja-prompt', mode === 'hanja' || mode === 'idiom')
  questionEl.classList.toggle('is-cloze-prompt', mode === 'cloze' || mode === 'order')
  const card = ex('#exam-card')
  card.querySelectorAll('.quiz-question-sub, .listen-play').forEach((node) => node.remove())
  const sub = mode === 'idiom' ? question.answer.note : mode === 'cloze' ? question.cloze?.korean : mode === 'order' ? question.order?.korean : ''
  if (sub) { const subEl = document.createElement('p'); subEl.className = 'quiz-question-sub'; subEl.textContent = sub; questionEl.after(subEl) }
  if (mode === 'listen') {
    const play = document.createElement('button'); play.className = 'listen-play'; play.type = 'button'; play.textContent = '▶ 발음 듣기'
    play.addEventListener('click', () => speakQuizWord(question.answer)); card.append(play)
    if (autoPlay) speakQuizWord(question.answer)
  }
  if (mode === 'spell') {
    const spelling = document.createElement('div'); spelling.className = 'spelling-word'
    const letters = examSpell[examIndex]
    const hiddenPositions = new Map((question.maskedIndices ?? []).map((position, hiddenIndex) => [position, hiddenIndex]))
    const sync = () => {
      const filled = letters.every((letter) => letter)
      const correct = letters.join('').toLowerCase() === (question.maskedIndices ?? []).map((position) => question.answer.word[position]).join('').toLowerCase()
      examAnswers[examIndex] = filled ? (correct ? question.answer.id : -1) : null // -1: 입력은 했지만 오답
      ex('#exam-marks').children[examIndex]?.classList.toggle('is-selected', filled)
      const mark = ex('#exam-marks').children[examIndex]; if (mark) mark.textContent = filled ? '●' : '○'
      ex('#exam-next').textContent = examIndex === examQuestions.length - 1 ? '제출' : filled ? '다음 문제' : '건너뛰기'
    }
    ;[...question.answer.word].forEach((char, position) => {
      const hiddenIndex = hiddenPositions.get(position)
      if (hiddenIndex === undefined) { const visible = document.createElement('span'); if (char === ' ') { visible.className = 'spelling-space'; visible.setAttribute('aria-hidden', 'true') } else visible.textContent = char; spelling.append(visible); return }
      const input = document.createElement('input'); input.className = 'spelling-input'; input.type = 'text'; input.maxLength = 1; input.autocomplete = 'off'; input.autocapitalize = 'off'; input.setAttribute('aria-label', `숨겨진 철자 ${hiddenIndex + 1}`); input.value = letters[hiddenIndex] ?? ''
      input.addEventListener('input', () => {
        input.value = input.value.slice(-1).toLowerCase(); letters[hiddenIndex] = input.value; sync()
        if (input.value) spelling.querySelectorAll<HTMLInputElement>('.spelling-input')[hiddenIndex + 1]?.focus()
      })
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Backspace') return
        if (input.value) { event.preventDefault(); input.value = ''; letters[hiddenIndex] = ''; sync() } else spelling.querySelectorAll<HTMLInputElement>('.spelling-input')[hiddenIndex - 1]?.focus()
      })
      spelling.append(input)
    })
    ex('#exam-options').replaceChildren(spelling)
    ;(ex('#exam-prev') as HTMLButtonElement).disabled = examIndex === 0
    ex('#exam-next').textContent = examIndex === examQuestions.length - 1 ? '제출' : letters.every((letter) => letter) ? '다음 문제' : '건너뛰기'
    return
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
    heading.textContent = `${index + 1}. [${EXAM_TITLES[mode]}] ${mode === 'order' && question.order ? orderPrompt(question.order.puzzle) : mode === 'cloze' ? (question.cloze?.blank ?? question.answer.word) : showsWordPrompt(mode) || mode === 'listen' ? question.answer.word : question.answer.meaning}`
    const mine = document.createElement('p'); mine.textContent = `내 답: ${mode === 'spell' ? (examSpell[index]?.some((letter) => letter) ? spellText(question, examSpell[index]) : '입력 안 함') : picked ? examOptionLabel(picked, mode) : '선택 안 함'}`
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
window.setInterval(radioTick, 1000)
document.addEventListener('visibilitychange', () => { if (!document.hidden) void checkForUpdate() })

// ---- 학습 범위 (Book / 품사 / Day / 중요도) ----
function loadScope(): ScopeExclusions {
  try { return normalizeExclusions(JSON.parse(localStorage.getItem(SCOPE_KEY) ?? '{}')) } catch { return emptyExclusions() }
}

function saveScope() {
  try { localStorage.setItem(SCOPE_KEY, JSON.stringify(scope)) } catch { statusEl.textContent = '학습 범위를 저장하지 못했습니다.' }
}

/** 학습 범위는 퀴즈·단어 학습·복습(스마트 복습/취약 단어)에 적용한다. */
function applyScope() {
  scopedWords = words.filter((word) => isInScope(word, scope))
  quizPoolCache.clear()
}

function scopeOptions(group: ScopeGroup): Array<{ value: string; label: string; count: number }> {
  if (group === 'pos') return POS_CATEGORIES.map(({ key, label }) => ({ value: key, label, count: words.filter((word) => posKeys(word).includes(key)).length }))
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
    ? `학습할 단어가 없어요. (전체 ${words.length}개)`
    : `학습·퀴즈에 나올 단어: ${scopedWords.length}개 (전체 ${words.length}개)`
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
  return ({ ko: '뜻 고르기', en: '단어 고르기', listen: '듣기 퀴즈', speak: '말하기 퀴즈', spell: '철자 완성', cloze: '알맞은 단어 찾기', order: '어순 배열', hanja: '한자 퀴즈', idiom: '사자성어 퀴즈' })[mode]
}

function updateQuizLaunchLabels() {
  const modes: QuizMode[] = ['ko', 'en', 'listen', 'spell', 'cloze', 'order', 'speak']
  modes.forEach((mode, index) => {
    const button = [startKoreanQuizButton, startEnglishQuizButton, startListenQuizButton, startSpellQuizButton, startClozeQuizButton, startOrderQuizButton, startSpeakQuizButton][index]
    let small = button.querySelector('small')
    if (!small) { small = document.createElement('small'); button.append(small) }
    small.textContent = `${settings.quizCounts[mode]}문제`
  })
  document.querySelector<HTMLElement>('#idiom-tile-count')!.textContent = `초등 사자성어 · ${settings.quizCounts.idiom}문제`
  document.querySelector<HTMLElement>('#hanja-tile-count')!.textContent = `기초 한자 훈음 · ${settings.quizCounts.hanja}문제`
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
  const history = loadQuizHistory()
  const recent = history.slice(0, 3)
  dashboardRecentQuizzes.replaceChildren(...(recent.length ? recent.map(makeQuizHistoryRow) : [Object.assign(document.createElement('p'), { className: 'history-empty', textContent: '아직 푼 퀴즈가 없어요.' })]))
  quizHistoryList.replaceChildren(...(history.length ? history.map(makeQuizHistoryRow) : [Object.assign(document.createElement('p'), { className: 'history-empty', textContent: '아직 푼 퀴즈가 없어요.' })]))

  const daily = readDailyCounts()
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
  if (dailyStudyCount() >= WORD_GOAL) claimDailyMission('wordMissionDays', 20)
  renderTodayTop()
  renderTileStatus()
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

function completedDays(): Set<string> {
  try {
    const saved = JSON.parse(localStorage.getItem(COMPLETED_DAYS_KEY) ?? '[]')
    return new Set(Array.isArray(saved) ? saved.filter((value): value is string => typeof value === 'string') : [])
  } catch { return new Set() }
}

/** 하루 학습 목표(단어 20개)를 채운 날을 달력에 '완료'로 남긴다. */
function updateCompletedDay() {
  if (dailyStudyCount() < 20) return
  try {
    const done = completedDays(); done.add(localDateKey())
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
    const dateKey = localDateKey(date)
    const isToday = dateKey === localDateKey(today)
    const isFuture = date > new Date(today.getFullYear(), today.getMonth(), today.getDate())
    const isComplete = completedDays().has(dateKey)
    const count = dailyCountForDate(dateKey)
    const button = document.createElement('div') // 학습 기록을 보여 주기만 하는 칸
    button.className = `calendar-day is-record${isFuture ? ' is-future' : ''}${isComplete ? ' is-complete' : count > 0 ? ' is-partial' : ''}${isToday ? ' is-today' : ''}`
    button.classList.add(date.getDay() === 0 ? 'is-sunday' : date.getDay() === 6 ? 'is-saturday' : 'weekday')
    button.setAttribute('aria-label', `${month + 1}월 ${day}일${isToday ? ', 오늘' : ''}${count ? `, ${count}개 학습` : ''}${isComplete ? ', 학습 완료' : ''}`)
    button.innerHTML = `<span class="calendar-date">${day}</span><small>${count || ''}</small>`
    cells.push(button)
  }
  calendarGrid.replaceChildren(...cells)
}

/** 전체 단어에서 랜덤으로 학습 카드를 만든다. mode: all=오늘의 학습, review/weak/star=복습 세션 */
function startStudy(mode: 'all' | 'review' | 'weak' | 'star' = 'all') {
  chooserMode = mode
  studying = true
  currentIndex = 0
  if (mode === 'all') studyDeck = buildStudyDeck()
  else {
    const pool = shuffled((mode === 'star' ? words : scopedWords).filter((word) => isReviewWord(word, mode)))
    studyDeck = (mode === 'star' ? pool : pool.slice(0, 20)).map((word) => ({ word, review: true }))
  }
  scheduledReviewIds = new Set(studyDeck.map((item) => item.word.id))
  revealed = false; meaningSeen = false; examplesVisible = false; categoryView.hidden = true; studyView.hidden = false
  render()
  const firstCard = studyDeck[0]
  if (firstCard && settings.autoShowExamples) { examplesVisible = true; render() }
  if (firstCard && settings.autoPlayWord) speakWord(firstCard.word)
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

function buildStudyDeck(): StudyCard[] {
  // 아직 학습하지 않은 단어를 랜덤으로 보여 주고, 복습 시간이 된 단어는 사이사이에 끼워 넣는다.
  const fresh = shuffled(scopedWords.filter((word) => !marks.has(word.id))).map((word) => ({ word, review: false }))
  const due = scopedWords
    .filter((word) => {
      const record = marks.get(word.id)
      return Boolean(record && isDue(record))
    })
    .map((word) => ({ word, review: true }))

  for (const reviewCard of shuffled(due)) {
    const slots = fresh.map((_, index) => index + 1).filter((index) => !fresh[index - 1]?.review && !fresh[index]?.review)
    const insertAt = slots.length > 0 ? slots[Math.floor(Math.random() * slots.length)] : fresh.length
    fresh.splice(insertAt, 0, reviewCard)
  }
  scheduledReviewIds = new Set(due.map((item) => item.word.id))
  return fresh
}

function insertNewlyDueReviews() {
  if (chooserMode !== 'all') return // 스마트 복습·취약 단어는 시작할 때 정한 단어만 보여 준다
  const due = scopedWords.filter((word) => {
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

function formatNextReview(): string {
  const next = [...marks.values()]
    .map((record) => Date.parse(record.finalStudyDate) + REVIEW_DELAYS[record.mark])
    .filter((time) => time > Date.now())
    .sort((a, b) => a - b)[0]
  return next ? new Date(next).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''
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

/** 뜻 고르기·단어 고르기·듣기·알맞은 단어 찾기는 보기를 모두 정답과 같은 품사에서 고른다. */
const SAME_POS_MODES: QuizMode[] = ['ko', 'en', 'listen', 'cloze']
const optionCount = (mode: QuizMode) => (mode === 'listen' ? 3 : 4) // 정답 외 보기 수

function sharesPos(a: Word, b: Word): boolean {
  const keys = posKeys(a)
  return keys.length === 0 || posKeys(b).some((key) => keys.includes(key))
}

/** 정답과 같은 품사이고 보기 글자가 겹치지 않는 오답 후보 (이미 섞인 순서). */
function samePosDistractors(answer: Word, pool: Word[], mode: QuizMode): Word[] {
  const getChoiceText = (word: Word) => choosesMeaning(mode) ? word.meaning : word.word
  const seen = new Set([getChoiceText(answer)])
  return shuffled(pool).filter((word) => {
    if (word.id === answer.id || !sharesPos(answer, word)) return false
    const choice = getChoiceText(word)
    if (seen.has(choice)) return false
    seen.add(choice)
    return true
  })
}

function quizPool(mode: QuizMode): Word[] {
  if (mode === 'hanja') return HANJA_ITEMS
  if (mode === 'idiom') return IDIOM_ITEMS
  const cached = quizPoolCache.get(mode)
  if (cached) return cached
  if (mode === 'order') { const orderPool = scopedWords.filter((word) => orderSentences(word).length > 0); quizPoolCache.set(mode, orderPool); return orderPool }
  let pool = scopedWords
  if (mode === 'cloze') pool = pool.filter((word) => clozeOptions(word).length > 0)
  if (SAME_POS_MODES.includes(mode)) {
    // 같은 품사의 오답이 충분한 단어만 문제로 낸다 (문장에서 빠지는 후보를 감안해 cloze는 여유를 둔다)
    const need = optionCount(mode) + (mode === 'cloze' ? 4 : 0)
    const byPos = new Map<string, Word[]>()
    for (const word of scopedWords) for (const key of posKeys(word)) byPos.set(key, [...(byPos.get(key) ?? []), word])
    pool = pool.filter((word) => {
      const keys = posKeys(word)
      if (keys.length === 0) return scopedWords.length > need
      const mates = new Set<Word>()
      for (const key of keys) for (const mate of byPos.get(key) ?? []) if (mate.id !== word.id) mates.add(mate)
      return mates.size >= need
    })
  }
  quizPoolCache.set(mode, pool)
  return pool
}

/** 어순 배열에 쓸 예문: 5~20단어. */
function orderSentences(word: Word): Array<{ sentence: string; korean?: string }> {
  const result: Array<{ sentence: string; korean?: string }> = []
  ;(word.examples ?? []).forEach((example, index) => {
    const sentence = cleanSentence(example)
    const count = splitWords(sentence).length
    if (count >= 5 && count <= 20) result.push({ sentence, korean: word.exampleMeanings?.[index] || undefined })
  })
  return result
}

let orderIdSeed = -1
function makeOrderQuestion(owner: Word): QuizQuestion | null {
  for (const { sentence, korean } of shuffled(orderSentences(owner))) {
    const puzzle = makeOrderPuzzle(splitWords(sentence))
    if (!puzzle) continue
    const options = puzzle.chunks.map((text): Word => ({ ...owner, id: orderIdSeed--, word: text, meaning: '', examples: undefined, exampleMeanings: undefined }))
    return { answer: options[puzzle.star], options: shuffled(options), order: { puzzle, sentence, korean } }
  }
  return null
}

/** 맞혔을 때 받는 경험치 배수: 철자 완성 3배, 고난이도(알맞은 단어 찾기·어순 배열) 2배. */
function quizXpMultiplier(mode: QuizMode) { return mode === 'spell' ? 3 : mode === 'cloze' || mode === 'order' ? 2 : 1 }

function makeClozeQuestion(answer: Word): QuizQuestion {
  // 보기: 문장에 이미 나온 단어는 빼고, 같은 품사의 단어만 고른다. 후보가 가장 많은 문장을 쓴다.
  const attempts = shuffled(clozeOptions(answer)).map((cloze) => {
    const candidates = samePosDistractors(answer, scopedWords, 'cloze').filter((word) => word.word.toLowerCase() !== answer.word.toLowerCase() && ![...cloze.full.matchAll(buildHighlightPattern(word.word))].length)
    return { cloze, candidates }
  })
  const best = attempts.find((item) => item.candidates.length >= optionCount('cloze')) ?? attempts.sort((a, b) => b.candidates.length - a.candidates.length)[0]
  return { answer, options: shuffled([answer, ...best.candidates.slice(0, optionCount('cloze'))]), cloze: best.cloze }
}

function makeQuizQuestions(mode: QuizMode, count = settings.quizCounts[mode]): QuizQuestion[] {
  const pool = quizPool(mode)
  const answers = shuffled(pool).slice(0, count)
  if (mode === 'order') return answers.flatMap((owner) => makeOrderQuestion(owner) ?? [])
  if (mode === 'cloze') return answers.map(makeClozeQuestion)
  return answers.map((answer) => {
    const getChoiceText = (word: Word) => choosesMeaning(mode) ? word.meaning : word.word
    const sameKind = SAME_POS_MODES.includes(mode)
    const seen = new Set([getChoiceText(answer)])
    const distractors = (sameKind ? samePosDistractors(answer, scopedWords, mode) : shuffled(pool).filter((word) => {
      if (word.id === answer.id) return false
      if (answer.group !== undefined && word.group === answer.group) return false
      const choice = getChoiceText(word)
      if (seen.has(choice)) return false
      seen.add(choice)
      return true
    })).slice(0, mode === 'listen' ? 3 : 4)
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
  quizTitle.textContent = ({ ko: '뜻 고르기', en: '단어 고르기', listen: '듣기 퀴즈', speak: '말하기 퀴즈', spell: '철자 완성', cloze: '알맞은 단어 찾기', order: '어순 배열', hanja: '한자 퀴즈', idiom: '사자성어 퀴즈' })[mode]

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
        return total + (correct ? quizXpMultiplier(mode) : -1)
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
      const prompt = mode === 'order' && question.order ? orderPrompt(question.order.puzzle) : mode === 'cloze' ? (question.cloze?.blank ?? question.answer.word) : mode === 'idiom' ? `${question.answer.word} (${question.answer.note})` : mode === 'ko' || mode === 'listen' || mode === 'speak' || mode === 'hanja' ? question.answer.word : question.answer.meaning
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
  quizInstruction.textContent = mode === 'ko' ? '영어 단어에 맞는 한글 뜻을 고르세요.' : mode === 'en' ? '한글 뜻에 맞는 영어 단어를 고르세요.' : mode === 'listen' ? '단어의 발음을 듣고 알맞은 뜻을 고르세요.' : mode === 'speak' ? '화면에 나온 영어 단어를 마이크에 대고 말하세요. 최대 세 번 시도할 수 있어요.' : mode === 'hanja' ? '한자를 보고 알맞은 훈(뜻)과 음(소리)을 고르세요.' : mode === 'idiom' ? '사자성어를 보고 알맞은 뜻을 고르세요.' : mode === 'cloze' ? '예문의 빈칸에 들어갈 알맞은 단어를 고르세요. (고난이도)' : mode === 'order' ? '연속된 네 단어가 가려져 있어요. ★ 자리에 들어갈 단어를 고르세요.' : '뜻을 보고 가려진 철자를 채우세요.'
  quizQuestionEl.textContent = mode === 'order' && question.order ? (quizChecked[quizIndex] ? question.order.sentence : orderPrompt(question.order.puzzle)) : mode === 'cloze' && question.cloze ? (quizChecked[quizIndex] ? question.cloze.full : question.cloze.blank) : showsWordPrompt(mode) ? question.answer.word : mode === 'listen' ? '발음을 듣고 뜻을 골라 보세요' : question.answer.meaning
  quizQuestionEl.classList.toggle('is-listen-prompt', mode === 'listen' || mode === 'speak')
  quizQuestionEl.classList.toggle('is-hanja-prompt', mode === 'hanja' || mode === 'idiom')
  quizQuestionEl.classList.toggle('is-cloze-prompt', mode === 'cloze' || mode === 'order')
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
  if (mode === 'order' && question.order?.korean) {
    const sub = document.createElement('p')
    sub.className = 'quiz-question-sub'; sub.textContent = question.order.korean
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
      if (hiddenIndex === undefined) { const visible = document.createElement('span'); if (char === ' ') { visible.className = 'spelling-space'; visible.setAttribute('aria-hidden', 'true') } else visible.textContent = char; spelling.append(visible); return }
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
  if (checked && mode !== 'hanja' && mode !== 'idiom' && mode !== 'order') renderQuizWordCard(question.answer)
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
  lastSubview = null
  currentSubview = null
  updateBackLabels()
  activeSpeechRecognition?.abort()
  activeSpeechRecognition = null
  document.querySelector<HTMLElement>('#puzzle-view')!.hidden = true
  document.querySelector<HTMLElement>('#yacht-view')!.hidden = true
  document.querySelector<HTMLElement>('#mines-view')!.hidden = true
  stopMinesTimer()
  document.querySelector<HTMLElement>('#ox-view')!.hidden = true
  stopOxTimer()
  document.querySelector<HTMLElement>('#radio-view')!.hidden = true
  document.querySelector<HTMLElement>('#script-view')!.hidden = true
  scripts.stop()
  document.querySelector<HTMLElement>('#exam-view')!.hidden = true
  document.querySelector<HTMLElement>('#achievements-view')!.hidden = true
  stopPuzzleTimer()
  reviewSubtiles.hidden = true
  document.querySelector<HTMLElement>('#settings-view')!.hidden = true
  scopeView.hidden = true
  quizView.hidden = true
  studyView.hidden = true
  categoryView.hidden = false
  quizLauncher.hidden = true
  menuSubview.hidden = true
  document.querySelector<HTMLElement>('.home-tiles')!.hidden = false
  document.querySelector<HTMLElement>('.daily-goal')!.hidden = false
  learningDashboard.hidden = true
  chooserMode = 'all'
  renderDailyGoal()
  renderDashboard()
  renderCalendar()
}

function setSpeechFeedback(message: string) {
  speechFeedback.textContent = message
  statusEl.textContent = message
}

function render() {
  if (!studying) {
    categoryView.hidden = false
    studyView.hidden = true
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
  speechFeedback.hidden = true // dls처럼 발음 재생 안내 문구는 보여 주지 않는다
  markControls.hidden = !hasCard || !meaningSeen
  cardStarsEl.hidden = true
  emptyState.hidden = hasCard
  if (!current) {
    if (studyDeck.length === 0) {
      if (chooserMode === 'all') {
        const nextReview = formatNextReview()
        emptyTitle.textContent = scopedWords.length === 0 ? '학습 범위에 맞는 단어가 없어요' : '아직 복습할 시간이 아니에요'
        emptyMessage.textContent = scopedWords.length === 0 ? '학습 범위 탭에서 범위를 넓혀 주세요.' : nextReview ? `다음 복습 예정: ${nextReview}` : '모든 단어를 학습했어요. 퀴즈로 실력을 확인해 보세요.'
      } else if (chooserMode === 'star') {
        emptyTitle.textContent = '필수 암기할 단어가 없어요'
        emptyMessage.textContent = '카드 아래의 별을 눌러 필수 암기로 표시하거나, 외울 별 개수가 선택돼 있는지 확인해 주세요.'
      } else {
        emptyTitle.textContent = '복습할 단어가 없어요'
        emptyMessage.textContent = `최근 7일 안에 “${chooserMode === 'weak' ? '어려움' : '좋음'}”으로 표시한 단어가 없어요.`
      }
    } else {
      emptyTitle.textContent = '이번 학습을 마쳤어요'
      emptyMessage.textContent = '복습 시간이 지난 뒤 다시 와 주세요.'
    }
    return
  }
  wordEl.textContent = current.word
  fitWordToCard()
  meaningEl.textContent = current.meaning
  backWordEl.textContent = current.word
  meaningEl.hidden = !revealed
  fitMeaningToCard()
  backPosEl.textContent = posLabel(current)
  backSourceEl.textContent = sourceLabel(current)
  frontPosEl.textContent = posLabel(current)
  frontSourceEl.textContent = sourceLabel(current)
  flashcard.classList.toggle('is-revealed', revealed)
  flashcard.setAttribute('aria-expanded', String(revealed))
  flashcard.setAttribute('aria-label', `${current.word}. ${revealed ? `뜻: ${current.meaning}. 눌러서 숨기기` : '눌러서 뜻 보기'}`)
  flashcard.querySelector<HTMLElement>('.flashcard-front')!.setAttribute('aria-hidden', String(revealed))
  flashcard.querySelector<HTMLElement>('.flashcard-back')!.setAttribute('aria-hidden', String(!revealed))
  // 좌측 상단: 오늘 학습한 단어 수 / 우측 상단: 남은 단어 수 (복습 세션은 진행 순서와 세션 이름)
  const left = studyDeck.length - currentIndex
  counterEl.textContent = chooserMode === 'all' ? `오늘 ${dailyStudyCount()}개 학습` : `${String(currentIndex + 1).padStart(2, '0')} / ${String(studyDeck.length).padStart(2, '0')}`
  categoryEl.textContent = chooserMode === 'all' ? `남은 단어 ${left}개` : chooserMode === 'review' ? '스마트 복습' : chooserMode === 'weak' ? '취약 단어' : `필수 암기 · 남은 ${left}개`
  renderStarRating(cardStarsEl, current)
  cardStarsEl.hidden = !meaningSeen || !revealed // 뜻 면(뒷면)에서만 별점을 보여 준다
  const importance = current.importance
  const importanceLevel = importance === 1 ? 'a' : importance === 2 ? 'b' : importance === 3 ? 'c' : ''
  importanceBadge.textContent = importanceLevel ? `${importanceLevel.toUpperCase()} · ${importance === 1 ? '중요' : importance === 2 ? '보통' : '낮음'}` : ''
  importanceBadge.hidden = !importanceLevel
  importanceBadge.className = `importance-badge${importanceLevel ? ` importance-${importanceLevel}` : ''}`
  const examples = (current.examples ?? []).map((example, index) => ({ example, korean: current.exampleMeanings?.[index]?.trim() ?? '' })).filter((item) => item.example.trim())
  examplesList.replaceChildren(...examples.map(({ example, korean }) => {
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
    translateButton.textContent = meaningSeen ? '번역 숨기기' : '번역 보기'
    translateButton.setAttribute('aria-expanded', String(meaningSeen))
    translateButton.hidden = !meaningSeen // 카드를 뒤집어 뜻을 보기 전에는 해석(번역)을 볼 수 없다
    const translation = document.createElement('p')
    translation.className = 'example-translation'
    translation.hidden = !meaningSeen
    if (meaningSeen) {
      if (korean) translation.textContent = korean
      else void loadExampleTranslation(example, translation, translateButton)
    }
    translateButton.addEventListener('click', async () => {
      const willShow = translation.hidden
      translation.hidden = !willShow
      translateButton.textContent = willShow ? '번역 숨기기' : '번역 보기'
      translateButton.setAttribute('aria-expanded', String(willShow))
      if (willShow && !translation.textContent) {
        if (korean) translation.textContent = korean
        else await loadExampleTranslation(example, translation, translateButton)
      }
    })
    actions.append(readButton, translateButton)
    item.append(sentence, actions, translation)
    return item
  }))
  examplesCount.textContent = `${examples.length}개`
  examplesToggle.disabled = examples.length === 0
  examplesToggle.setAttribute('aria-expanded', String(examplesVisible))
  examplesToggle.innerHTML = `<span aria-hidden="true">☰</span> ${examplesVisible ? '예문 숨기기' : meaningSeen ? '예문과 해석' : '예문 보기'}`
  examplesPanel.hidden = !examplesVisible || examples.length === 0
}

function moveTo(index: number) {
  if (index > currentIndex) insertNewlyDueReviews()
  if (index < 0) return
  if (index >= studyDeck.length) {
    currentIndex = studyDeck.length
    render()
    return
  }
  currentIndex = index
  revealed = false
  meaningSeen = false
  examplesVisible = false
  window.speechSynthesis?.cancel()
  render()
  statusEl.textContent = `${currentIndex + 1}번째 단어, ${studyDeck[currentIndex].word.word}`
  if (settings.autoShowExamples) { examplesVisible = true; render() }
  if (settings.autoPlayWord) speakWord(studyDeck[currentIndex].word)
}

function markCurrent(mark: Mark) {
  const item = studyDeck[currentIndex]
  if (!item) return
  marks.set(item.word.id, { uid: item.word.id, mark, finalStudyDate: new Date().toISOString() })
  if (item.review) scheduledReviewIds.delete(item.word.id)
  saveMarks()
  try {
    const key = `wordmaster.daily.${localDateKey()}`
    localStorage.setItem(key, String(dailyStudyCount() + 1))
    updateCompletedDay()
    renderDailyGoal()
    renderDashboard()
  } catch { /* Progress remains available for the current session. */ }
  setSpeechFeedback(`${MARK_LABELS[mark]}로 학습 기록을 저장했습니다.`)
  moveTo(currentIndex + 1)
}

backCategoriesButton.addEventListener('click', () => {
  studying = false
  currentIndex = 0
  revealed = false
  meaningSeen = false
  examplesVisible = false
  window.speechSynthesis?.cancel()
  returnToParentMenu()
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
startOrderQuizButton.addEventListener('click', () => startQuiz('order'))
document.querySelector<HTMLButtonElement>('#tile-sing')!.addEventListener('click', () => { statusEl.textContent = 'Sing a song은 추후 기능을 추가할 예정이에요.' })
document.querySelector<HTMLButtonElement>('#tile-today')!.addEventListener('click', () => startStudy('all'))
type Subview = 'quiz' | 'review' | 'fun' | 'listen' | 'news' | 'stats'

/** 학습·퀴즈·퍼즐 화면의 뒤로 가기 버튼 이름을 상위 메뉴 이름으로 맞춘다. */
function updateBackLabels() {
  const name = lastSubview ? SUBVIEW_NAMES[lastSubview] : '메인 메뉴'
  for (const button of [backCategoriesButton, quizHomeButton, document.querySelector<HTMLButtonElement>('#puzzle-back')!, document.querySelector<HTMLButtonElement>('#yacht-back')!, document.querySelector<HTMLButtonElement>('#mines-back')!, document.querySelector<HTMLButtonElement>('#ox-back')!, document.querySelector<HTMLButtonElement>('#radio-back')!]) button.innerHTML = `<span aria-hidden="true">←</span> ${name}`
  quizResultHomeButton.textContent = name
}

/** 활동(학습·퀴즈·퍼즐)에서 뒤로: 상위 메뉴가 있으면 그곳으로, 없으면 메인 메뉴로. */
function returnToParentMenu() {
  const parent = lastSubview
  returnToMenu()
  if (parent) showSubview(parent)
}
/** 홈 타일을 숨기고 선택한 하위 화면만 보여 준다 (← 메인 메뉴는 returnToMenu). */
function showSubview(kind: Subview) {
  currentSubview = kind
  lastSubview = kind === 'stats' ? null : kind === 'news' ? 'listen' : kind
  document.querySelector<HTMLButtonElement>('#subview-back')!.innerHTML = kind === 'news' ? '← 독해/청해' : '← 메인 메뉴'
  updateBackLabels()
  quizLaunchMessage.hidden = true
  quizLauncher.hidden = kind !== 'quiz'
  reviewSubtiles.hidden = kind !== 'review'
  document.querySelector<HTMLElement>('#star-scope')!.hidden = kind !== 'review'
  document.querySelector<HTMLElement>('#fun-subtiles')!.hidden = kind !== 'fun'
  document.querySelector<HTMLElement>('#listen-subtiles')!.hidden = kind !== 'listen'
  document.querySelector<HTMLElement>('#news-subtiles')!.hidden = kind !== 'news'
  learningDashboard.hidden = kind !== 'stats'
  menuSubview.hidden = false
  document.querySelector<HTMLElement>('.home-tiles')!.hidden = true
  document.querySelector<HTMLElement>('.daily-goal')!.hidden = true
  if (kind === 'review') { updateStarCounts(); renderStarScopeOptions() }
  if (kind === 'stats') {
    const now = new Date(); calendarMonth = new Date(now.getFullYear(), now.getMonth(), 1)
    renderDashboard(); renderCalendar()
  }
}
document.querySelector<HTMLButtonElement>('#tile-quiz')!.addEventListener('click', () => showSubview('quiz'))
document.querySelector<HTMLButtonElement>('#tile-review')!.addEventListener('click', () => showSubview('review'))
document.querySelector<HTMLButtonElement>('#tile-fun')!.addEventListener('click', () => showSubview('fun'))
document.querySelector<HTMLButtonElement>('#tile-listening')!.addEventListener('click', () => showSubview('listen'))
document.querySelector<HTMLButtonElement>('#listening-radio')!.addEventListener('click', openRadio)
document.querySelector<HTMLButtonElement>('#listening-news')!.addEventListener('click', () => showSubview('news'))
document.querySelector<HTMLButtonElement>('#listening-script')!.addEventListener('click', () => openScripts('listening'))
document.querySelector<HTMLButtonElement>('#reading-script')!.addEventListener('click', () => openScripts('reading'))
document.querySelector<HTMLButtonElement>('#script-manage')!.addEventListener('click', () => openScripts('manage'))
document.querySelector<HTMLButtonElement>('#radio-back')!.addEventListener('click', returnToParentMenu)
document.querySelector<HTMLButtonElement>('#radio-toggle')!.addEventListener('click', () => { if (radioState === 'playing' || radioState === 'buffering' || radioState === 'loading') pauseRadio(); else void startRadio() })
document.querySelector<HTMLButtonElement>('#tile-stats')!.addEventListener('click', () => showSubview('stats'))
/** 게임 화면을 연다. 상위 메뉴(기타 즐길 거리)와 홈 타일은 게임 아래에 또 보이지 않게 숨긴다. */
function showGameView(selector: string) {
  menuSubview.hidden = true
  document.querySelector<HTMLElement>('.home-tiles')!.hidden = true
  document.querySelector<HTMLElement>('.daily-goal')!.hidden = true
  learningDashboard.hidden = true
  quizLauncher.hidden = true
  ex(selector).hidden = false
  window.scrollTo({ top: 0 })
}

// ---- 요트 다이스 (기타 즐길 거리) ----
const YACHT_GAME_KEY = 'wordmaster.yacht-game.v1' // 진행 중인 게임: 나갔다 와도 이어서 한다
const YACHT_RECORD_KEY = 'wordmaster.yacht-scores.v1'
const YACHT_RECORD_LIMIT = 10
type YachtRecordItem = { score: number; at: string }
const PIP_CELLS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] }
let yachtState: YachtState = newYachtState()
let yachtSelected: YachtCategory | null = null
let yachtRolling = false
let yachtResult = ''

function loadYachtRecords(): YachtRecordItem[] {
  try {
    const saved = JSON.parse(localStorage.getItem(YACHT_RECORD_KEY) ?? '[]') as unknown
    return Array.isArray(saved) ? saved.filter((item): item is YachtRecordItem => Number.isFinite(item?.score) && typeof item?.at === 'string').slice(0, YACHT_RECORD_LIMIT) : []
  } catch { return [] }
}

/** 점수를 최고 기록에 넣고 순위(1~10)를 돌려준다. 10위 안에 못 들면 null. */
function recordYachtScore(score: number): number | null {
  const entry: YachtRecordItem = { score, at: new Date().toISOString() }
  const list = [...loadYachtRecords(), entry].sort((a, b) => b.score - a.score || a.at.localeCompare(b.at))
  const position = list.indexOf(entry)
  try { localStorage.setItem(YACHT_RECORD_KEY, JSON.stringify(list.slice(0, YACHT_RECORD_LIMIT))) } catch { /* 이번 기록만 저장하지 못한다. */ }
  return position < YACHT_RECORD_LIMIT ? position + 1 : null
}

function saveYachtGame() {
  try {
    if (isYachtFinished(yachtState)) localStorage.removeItem(YACHT_GAME_KEY)
    else localStorage.setItem(YACHT_GAME_KEY, JSON.stringify(yachtState))
  } catch { /* 진행 상황만 저장하지 못한다. */ }
}

function loadYachtGame(): YachtState {
  try { return normalizeYachtState(JSON.parse(localStorage.getItem(YACHT_GAME_KEY) ?? 'null')) ?? newYachtState() } catch { return newYachtState() }
}

function renderYachtRecords() {
  const list = loadYachtRecords()
  ex('#yacht-record-list').replaceChildren(...(list.length ? list.map((item, index) => {
    const row = document.createElement('li')
    const date = new Date(item.at)
    const when = `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
    row.append(
      Object.assign(document.createElement('span'), { className: 'rank-n', textContent: String(index + 1) }),
      Object.assign(document.createElement('strong'), { className: 'rank-time', textContent: `${item.score}점` }),
      Object.assign(document.createElement('span'), { className: 'rank-date', textContent: when }),
    )
    return row
  }) : [Object.assign(document.createElement('li'), { className: 'rank-empty', textContent: '아직 기록이 없어요. 한 판 해 보세요!' })]))
}

function renderYacht() {
  const finished = isYachtFinished(yachtState)
  const { dice, held, rolled, rollsLeft, scores } = yachtState
  ex('#yacht-status').textContent = finished ? `게임 종료 · 최종 ${totalScore(scores)}점` : `라운드 ${yachtState.round} / ${YACHT_CATEGORIES.length} · ${rolled ? `굴리기 ${rollsLeft}번 남음` : '주사위를 굴려 주세요'}`
  const canHold = rolled && rollsLeft > 0 && !finished
  ex('#yacht-dice').replaceChildren(...dice.map((value, index) => {
    const die = document.createElement('button')
    die.type = 'button'
    die.className = `yacht-die${rolled ? '' : ' is-blank'}${held[index] && rolled ? ' is-held' : ''}${yachtRolling && !(held[index] && rolled) ? ' is-rolling' : ''}`
    die.disabled = !canHold
    die.dataset.index = String(index)
    die.setAttribute('aria-pressed', String(Boolean(held[index] && rolled)))
    die.setAttribute('aria-label', rolled ? `주사위 ${index + 1}: ${value}${held[index] ? ' (고정됨)' : ''}` : `주사위 ${index + 1}: 굴리기 전`)
    if (rolled) {
      const pips = PIP_CELLS[value]
      for (let cell = 0; cell < 9; cell += 1) die.append(Object.assign(document.createElement('i'), { className: pips.includes(cell) ? 'pip' : '' }))
    }
    return die
  }))
  const roll = ex('#yacht-roll') as HTMLButtonElement
  roll.disabled = finished || rollsLeft <= 0 || yachtRolling
  roll.textContent = finished ? '게임이 끝났어요' : rollsLeft <= 0 ? '칸을 골라 기록해 주세요' : rolled ? `🎲 다시 굴리기 (${rollsLeft}번 남음)` : `🎲 굴리기 (${YACHT_ROLLS}번)`

  const row = (category: (typeof YACHT_CATEGORIES)[number]) => {
    const done = scores[category.id] !== undefined
    const button = document.createElement('button')
    button.type = 'button'
    button.className = `yacht-row${done ? ' is-done' : ''}${yachtSelected === category.id ? ' is-selected' : ''}`
    button.dataset.category = category.id
    button.disabled = done || !rolled || finished
    const value = done ? String(scores[category.id]) : rolled && !finished ? String(scoreYacht(category.id, dice)) : '–'
    button.append(
      Object.assign(document.createElement('span'), { className: 'yacht-name', textContent: category.label }),
      Object.assign(document.createElement('small'), { textContent: category.hint }),
      Object.assign(document.createElement('strong'), { className: `yacht-val${done ? '' : ' is-potential'}`, textContent: value }),
    )
    return button
  }
  const summary = (label: string, value: string, className = '') => {
    const item = document.createElement('div')
    item.className = `yacht-summary ${className}`.trim()
    item.append(Object.assign(document.createElement('span'), { textContent: label }), Object.assign(document.createElement('strong'), { textContent: value }))
    return item
  }
  const upper = upperTotal(scores)
  ex('#yacht-board').replaceChildren(
    ...YACHT_CATEGORIES.filter((category) => category.upper).map(row),
    summary(`상단 합계 (${YACHT_UPPER_BONUS_AT}점 이상이면 보너스 +${YACHT_UPPER_BONUS})`, `${upper} / ${YACHT_UPPER_BONUS_AT}${upperBonus(scores) ? ` · 보너스 +${YACHT_UPPER_BONUS}` : ''}`),
    ...YACHT_CATEGORIES.filter((category) => !category.upper).map(row),
    summary('총점', `${totalScore(scores)}점`, 'is-total'),
  )

  const record = ex('#yacht-record') as HTMLButtonElement
  const selected = YACHT_CATEGORIES.find((category) => category.id === yachtSelected)
  record.disabled = !selected || !rolled || finished
  record.textContent = selected && rolled && !finished ? `「${selected.label}」에 ${scoreYacht(selected.id, dice)}점 기록` : rolled && !finished ? '기록할 칸을 골라 주세요' : finished ? '게임 종료' : '먼저 주사위를 굴려 주세요'
  const result = ex('#yacht-result')
  result.hidden = !finished
  result.textContent = finished ? `🎉 최종 ${totalScore(scores)}점${yachtResult}` : ''
}

function startYachtGame(fresh: boolean) {
  yachtState = fresh ? newYachtState() : loadYachtGame()
  yachtSelected = null; yachtRolling = false; yachtResult = ''
  saveYachtGame(); renderYacht(); renderYachtRecords()
}

function openYacht() { startYachtGame(false); showGameView('#yacht-view') }

function rollYachtDice() {
  const next = rollYacht(yachtState)
  if (!next || yachtRolling) return
  yachtState = next; yachtSelected = null; yachtRolling = true
  saveYachtGame(); renderYacht()
  window.setTimeout(() => { yachtRolling = false; renderYacht() }, 450)
}

function recordYachtScoreNow() {
  if (!yachtSelected) return
  const next = recordYacht(yachtState, yachtSelected)
  if (!next) return
  yachtState = next; yachtSelected = null
  if (isYachtFinished(yachtState)) {
    const score = totalScore(yachtState.scores)
    const rank = recordYachtScore(score)
    yachtResult = rank ? ` · 🏆 ${rank}위!` : ` · 최고 기록 ${YACHT_RECORD_LIMIT}위 안에는 들지 못했어요.`
    renderYachtRecords()
  }
  saveYachtGame(); renderYacht()
}

ex('#tile-yacht').addEventListener('click', openYacht)
ex('#yacht-back').addEventListener('click', returnToParentMenu)
ex('#yacht-roll').addEventListener('click', rollYachtDice)
ex('#yacht-record').addEventListener('click', recordYachtScoreNow)
ex('#yacht-new').addEventListener('click', () => {
  if (!isYachtFinished(yachtState) && yachtState.round > 1 && !window.confirm('진행 중인 게임을 버리고 새로 시작할까요?')) return
  startYachtGame(true)
})
ex('#yacht-dice').addEventListener('click', (event) => {
  const die = (event.target as HTMLElement).closest<HTMLButtonElement>('.yacht-die')
  if (!die || yachtRolling) return
  yachtState = toggleHold(yachtState, Number(die.dataset.index))
  saveYachtGame(); renderYacht()
})
ex('#yacht-board').addEventListener('click', (event) => {
  const row = (event.target as HTMLElement).closest<HTMLButtonElement>('.yacht-row')
  if (!row || row.disabled) return
  yachtSelected = row.dataset.category as YachtCategory
  renderYacht()
})

// ---- 지뢰찾기 (기타 즐길 거리) ----
const MINES_RANK_KEY = 'wordmaster.mines-ranks.v1'
const MINES_RANK_LIMIT = 10
type MinesRank = { ms: number; at: string }
const MINES_LEVEL_ORDER: MinesLevel[] = ['easy', 'normal', 'hard']
let minesLevel: MinesLevel = 'easy'
let minesGame: MinesGame = newMinesGame('easy')
let minesMode: 'open' | 'flag' = 'open'
let minesStartedAt: number | null = null
let minesElapsed = 0
let minesTimerId: number | null = null
let minesMessage = ''
let minesLastFlagAt = 0
let minesPress: { timer: number; index: number } | null = null

function loadMinesRanks(): Record<MinesLevel, MinesRank[]> {
  const ranks = { easy: [], normal: [], hard: [] } as Record<MinesLevel, MinesRank[]>
  try {
    const saved = JSON.parse(localStorage.getItem(MINES_RANK_KEY) ?? '{}') as Partial<Record<MinesLevel, MinesRank[]>>
    for (const level of MINES_LEVEL_ORDER) {
      const list = saved[level]
      if (Array.isArray(list)) ranks[level] = list.filter((item) => Number.isFinite(item?.ms) && typeof item?.at === 'string').slice(0, MINES_RANK_LIMIT)
    }
  } catch { /* 저장된 랭킹이 없거나 읽을 수 없으면 빈 랭킹으로 시작한다. */ }
  return ranks
}

/** 기록을 랭킹에 넣고 순위(1~10)를 돌려준다. 10위 안에 못 들면 null. */
function recordMinesTime(level: MinesLevel, ms: number): number | null {
  const ranks = loadMinesRanks()
  const entry: MinesRank = { ms, at: new Date().toISOString() }
  const list = [...ranks[level], entry].sort((a, b) => a.ms - b.ms || a.at.localeCompare(b.at))
  const position = list.indexOf(entry)
  ranks[level] = list.slice(0, MINES_RANK_LIMIT)
  try { localStorage.setItem(MINES_RANK_KEY, JSON.stringify(ranks)) } catch { /* 이번 기록만 저장하지 못한다. */ }
  return position < MINES_RANK_LIMIT ? position + 1 : null
}

function renderMinesRanking() {
  ex('#mines-rank-title').textContent = MINES_LEVELS[minesLevel].label
  const list = loadMinesRanks()[minesLevel]
  ex('#mines-rank-list').replaceChildren(...(list.length ? list.map((item, index) => {
    const row = document.createElement('li')
    const date = new Date(item.at)
    const when = `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
    row.append(
      Object.assign(document.createElement('span'), { className: 'rank-n', textContent: String(index + 1) }),
      Object.assign(document.createElement('strong'), { className: 'rank-time', textContent: formatPuzzleTime(item.ms) }),
      Object.assign(document.createElement('span'), { className: 'rank-date', textContent: when }),
    )
    return row
  }) : [Object.assign(document.createElement('li'), { className: 'rank-empty', textContent: '아직 기록이 없어요. 지뢰를 모두 피해 보세요!' })]))
}

function updateMinesTimer() {
  if (minesStartedAt !== null && minesGame.status === 'playing') minesElapsed = Date.now() - minesStartedAt
  ex('#mines-timer').textContent = `⏱ ${formatPuzzleTime(minesElapsed)}`
}
function stopMinesTimer() {
  if (minesTimerId !== null) window.clearInterval(minesTimerId)
  minesTimerId = null
  if (minesPress) { window.clearTimeout(minesPress.timer); minesPress = null }
}

function renderMines() {
  document.querySelectorAll<HTMLButtonElement>('[data-mines-level]').forEach((button) => button.classList.toggle('is-active', button.dataset.minesLevel === minesLevel))
  document.querySelectorAll<HTMLButtonElement>('[data-mines-mode]').forEach((button) => button.classList.toggle('is-active', button.dataset.minesMode === minesMode))
  ex('#mines-flags').textContent = `🚩 ${minesGame.mines - flagsPlaced(minesGame)}`
  ex('#mines-new').textContent = minesGame.status === 'won' ? '😎 새 게임' : minesGame.status === 'lost' ? '😵 새 게임' : '🙂 새 게임'
  updateMinesTimer()
  const board = ex('#mines-board')
  board.style.setProperty('--mines-cols', String(minesGame.cols))
  board.replaceChildren(...minesGame.cells.map((cell, index) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.index = String(index)
    const classes = ['mines-cell']
    let text = ''
    let label = '닫힌 칸'
    if (cell.open && cell.mine) { classes.push('is-mine'); text = '💣'; label = '지뢰'; if (minesGame.exploded === index) classes.push('is-exploded') }
    else if (cell.open) { classes.push('is-open'); if (cell.near > 0) { text = String(cell.near); classes.push(`n${cell.near}`) } label = cell.near > 0 ? `숫자 ${cell.near}` : '빈 칸' }
    else if (cell.flag) {
      text = '🚩'; label = '깃발'
      if (minesGame.status === 'lost' && !cell.mine) { classes.push('is-wrong'); text = '❌'; label = '잘못 꽂은 깃발' }
    }
    button.className = classes.join(' ')
    button.textContent = text
    button.setAttribute('aria-label', label)
    return button
  }))
  ex('#mines-message').textContent = minesMessage
}

function startMinesGame(level: MinesLevel = minesLevel) {
  stopMinesTimer()
  minesLevel = level
  minesGame = newMinesGame(level)
  minesStartedAt = null; minesElapsed = 0; minesMessage = ''
  renderMines(); renderMinesRanking()
}

function afterMinesAction() {
  if (minesGame.status === 'playing' && minesStartedAt === null) {
    minesStartedAt = Date.now()
    minesTimerId = window.setInterval(() => { updateMinesTimer() }, 100)
  }
  if (minesGame.status === 'won' || minesGame.status === 'lost') {
    updateMinesTimer()
    stopMinesTimer()
    if (minesGame.status === 'won') {
      const rank = recordMinesTime(minesLevel, minesElapsed)
      minesMessage = `🎉 성공! ⏱ ${formatPuzzleTime(minesElapsed)}${rank ? ` · 🏆 ${rank}위!` : ''}`
      renderMinesRanking()
    } else minesMessage = '💥 지뢰를 밟았어요. 새 게임으로 다시 도전해 보세요!'
  }
  renderMines()
}

function minesTapCell(index: number) {
  const cell = minesGame.cells[index]
  if (!cell) return
  if (minesMode === 'flag' && !cell.open) { toggleMinesFlag(minesGame, index) }
  else if (cell.open) chordCell(minesGame, index)
  else openMinesCell(minesGame, index)
  afterMinesAction()
}

/** 깃발 토글. 터치 길게 누르기 직후 브라우저가 contextmenu를 한 번 더 보내므로, 길게 누르기로 꽂은 뒤 잠깐은 contextmenu를 무시한다. 마우스 오른쪽 클릭은 연속으로 눌러도 매번 반영한다. */
function minesFlagCell(index: number, fromLongPress = false) {
  if (!fromLongPress && Date.now() - minesLastFlagAt < 700) return
  if (fromLongPress) minesLastFlagAt = Date.now()
  if (toggleMinesFlag(minesGame, index)) afterMinesAction()
}

// ---- 스피드 O/X 퀴즈 (퀴즈 도전) ----
let oxSession: OxSession | null = null
let oxQuestion: OxQuestion | null = null
let oxQueue: OxWord[] = []
let oxTimerId: number | null = null
let oxFlashId: number | null = null

function loadOxRecords(): OxRecord[] {
  try { return normalizeOxRecords(JSON.parse(localStorage.getItem(OX_RECORD_KEY) ?? '[]')) } catch { return [] }
}
function saveOxRecords(list: OxRecord[]) {
  try { localStorage.setItem(OX_RECORD_KEY, JSON.stringify(list)) } catch { /* 저장 공간이 없으면 기록만 건너뛴다 */ }
}
function renderOxRecords() {
  const list = loadOxRecords()
  ex('#ox-record-list').replaceChildren(...(list.length ? list.map((item, index) => {
    const li = document.createElement('li')
    const date = new Date(item.at)
    const when = Number.isNaN(date.getTime()) ? '' : `${date.getMonth() + 1}/${date.getDate()}`
    li.innerHTML = `<span class="rank-n">${index + 1}</span><span class="rank-time">${item.score}점 <small>(${item.answered}문제 중)</small></span><span class="rank-date">${when}</span>`
    return li
  }) : [Object.assign(document.createElement('li'), { className: 'rank-empty', textContent: '아직 기록이 없어요.' })]))
}
function stopOxTimer() {
  if (oxTimerId !== null) window.clearInterval(oxTimerId)
  oxTimerId = null
  if (oxFlashId !== null) window.clearTimeout(oxFlashId)
  oxFlashId = null
  oxSession = null
}
function formatOxTime(ms: number): string {
  const total = Math.max(0, ms)
  const seconds = Math.floor(total / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}.${Math.floor((total % 1000) / 100)}`
}
function renderOxHud() {
  if (!oxSession) return
  const left = remainingMs(oxSession, Date.now())
  ex('#ox-timer').textContent = `⏱ ${formatOxTime(left)}`
  ex('#ox-timer').classList.toggle('is-low', left <= 30000)
  ex('#ox-bar-fill').style.width = `${Math.min(100, (left / (OX_SECONDS * 1000)) * 100)}%`
  ex('#ox-count').textContent = `정답 ${oxSession.correct} · 오답 ${oxSession.wrong}`
}
function nextOxQuestion() {
  if (oxQueue.length === 0) oxQueue = shuffleWords(scopedWords.filter((word) => word.meaning.trim() !== ''))
  const word = oxQueue.pop()!
  oxQuestion = makeOxQuestion(word, scopedWords)
  ex('#ox-word').textContent = oxQuestion.word.word
  ex('#ox-meaning').textContent = oxQuestion.shown
}
function openOx() {
  stopOxTimer()
  ex('#ox-intro').hidden = false
  ex('#ox-play').hidden = true
  ex('#ox-result').hidden = true
  renderOxRecords()
  showGameView('#ox-view')
}
function startOx() {
  const poolSize = scopedWords.filter((word) => word.meaning.trim() !== '').length
  if (poolSize < OX_MIN_WORDS) {
    const message = `학습 범위에 맞는 단어가 ${poolSize}개뿐이에요. 단어가 ${OX_MIN_WORDS}개 이상 필요하니 '학습 범위'에서 범위를 넓혀 주세요.`
    statusEl.textContent = message
    ex('#ox-intro').querySelector('.ox-rule')!.textContent = message
    return
  }
  stopOxTimer()
  oxQueue = []
  oxSession = newOxSession(Date.now())
  ex('#ox-intro').hidden = true
  ex('#ox-result').hidden = true
  ex('#ox-play').hidden = false
  ex('#ox-card').className = 'ox-card'
  nextOxQuestion()
  renderOxHud()
  oxTimerId = window.setInterval(() => {
    if (!oxSession) return
    if (isOxOver(oxSession, Date.now())) finishOx()
    else renderOxHud()
  }, 80)
}
function answerOxChoice(saidMatch: boolean) {
  if (!oxSession || !oxQuestion) return
  const result = answerOx(oxSession, oxQuestion, saidMatch, Date.now())
  if (result === null) { finishOx(); return }
  const card = ex('#ox-card')
  card.className = `ox-card ${result ? 'is-right' : 'is-wrong'}`
  if (!result) { const pen = ex('#ox-penalty'); pen.classList.remove('is-show'); void pen.offsetWidth; pen.classList.add('is-show') }
  if (oxFlashId !== null) window.clearTimeout(oxFlashId)
  oxFlashId = window.setTimeout(() => { card.className = 'ox-card' }, 160)
  renderOxHud()
  if (isOxOver(oxSession, Date.now())) { finishOx(); return }
  nextOxQuestion()
}
function finishOx() {
  const session = oxSession
  if (!session) return
  if (oxTimerId !== null) window.clearInterval(oxTimerId)
  oxTimerId = null
  oxSession = null
  let rankText = ''
  if (session.correct > 0) {
    const added = addOxRecord(loadOxRecords(), { score: session.correct, answered: session.answered, at: new Date().toISOString() })
    saveOxRecords(added.list)
    if (added.rank !== null) rankText = `🏆 내 기록 ${added.rank}위!`
  }
  const result = ex('#ox-result')
  result.replaceChildren()
  const add = (tag: string, className: string, text: string) => { const el = document.createElement(tag); el.className = className; el.textContent = text; result.append(el); return el }
  add('p', 'ox-result-label', '결과')
  add('p', 'ox-result-score', `${session.correct}점`)
  if (rankText) add('p', 'ox-result-rank', rankText)
  add('p', 'ox-result-detail', `${session.answered}문제 · 정확도 ${oxAccuracy(session)}% · 오답 ${session.wrong}개(-${session.wrong * OX_PENALTY_SECONDS}초) · 최고 연속 ${session.bestStreak}개`)
  if (session.misses.length) {
    add('h3', 'yacht-records-title', '틀린 문제 복습')
    const list = document.createElement('ul')
    list.className = 'ox-miss-list'
    for (const miss of session.misses) {
      const li = document.createElement('li')
      const word = document.createElement('b'); word.textContent = miss.word
      const right = document.createElement('span'); right.className = 'is-right'; right.textContent = miss.meaning
      li.append(word, ' ', right)
      if (!miss.isMatch) { const wrong = document.createElement('s'); wrong.textContent = miss.shown; li.append(' ', wrong) }
      list.append(li)
    }
    result.append(list)
  }
  const again = add('button', 'quiz-next', '다시 도전') as HTMLButtonElement
  again.type = 'button'
  again.addEventListener('click', startOx)
  ex('#ox-play').hidden = true
  result.hidden = false
  renderOxRecords()
}

ex('#start-ox-quiz').addEventListener('click', openOx)
ex('#ox-back').addEventListener('click', returnToParentMenu)
ex('#ox-start').addEventListener('click', startOx)
ex('#ox-yes').addEventListener('click', () => answerOxChoice(true))
ex('#ox-no').addEventListener('click', () => answerOxChoice(false))
document.addEventListener('keydown', (event) => {
  if (!oxSession || ex('#ox-view').hidden) return
  if (event.key === 'ArrowRight') { event.preventDefault(); answerOxChoice(true) }
  else if (event.key === 'ArrowLeft') { event.preventDefault(); answerOxChoice(false) }
})

function openMines() { startMinesGame(minesLevel); showGameView('#mines-view') }

ex('#tile-mines').addEventListener('click', openMines)
ex('#mines-back').addEventListener('click', returnToParentMenu)
ex('#mines-new').addEventListener('click', () => startMinesGame())
ex('#mines-levels').addEventListener('click', (event) => {
  const level = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-mines-level]')?.dataset.minesLevel as MinesLevel | undefined
  if (!level || level === minesLevel) return
  if (minesGame.status === 'playing' && !window.confirm('진행 중인 게임을 버리고 난이도를 바꿀까요?')) return
  startMinesGame(level)
})
document.querySelectorAll<HTMLButtonElement>('[data-mines-mode]').forEach((button) => button.addEventListener('click', () => { minesMode = button.dataset.minesMode as 'open' | 'flag'; renderMines() }))
const minesBoard = ex('#mines-board')
const minesIndexOf = (event: Event) => {
  const cell = (event.target as HTMLElement).closest<HTMLButtonElement>('.mines-cell')
  return cell ? Number(cell.dataset.index) : null
}
let minesSuppressClick = false
minesBoard.addEventListener('pointerdown', (event) => {
  const index = minesIndexOf(event)
  if (index === null || event.pointerType === 'mouse') return // 마우스는 오른쪽 버튼(contextmenu)으로 깃발을 꽂는다
  minesSuppressClick = false
  if (minesPress) window.clearTimeout(minesPress.timer)
  minesPress = { index, timer: window.setTimeout(() => { minesSuppressClick = true; minesPress = null; minesFlagCell(index, true) }, 380) }
})
const cancelMinesPress = () => { if (minesPress) { window.clearTimeout(minesPress.timer); minesPress = null } }
minesBoard.addEventListener('pointerup', cancelMinesPress)
minesBoard.addEventListener('pointerleave', cancelMinesPress)
minesBoard.addEventListener('pointercancel', cancelMinesPress)
minesBoard.addEventListener('click', (event) => {
  const index = minesIndexOf(event)
  if (index === null) return
  if (minesSuppressClick) { minesSuppressClick = false; return }
  minesTapCell(index)
})
minesBoard.addEventListener('contextmenu', (event) => {
  event.preventDefault()
  const index = minesIndexOf(event)
  if (index !== null) minesFlagCell(index)
})

document.querySelector<HTMLButtonElement>('#tile-puzzle')!.addEventListener('click', openPuzzle)
document.querySelector<HTMLButtonElement>('#tile-idiom')!.addEventListener('click', () => startQuiz('idiom'))
document.querySelector<HTMLButtonElement>('#tile-hanja')!.addEventListener('click', () => startQuiz('hanja'))
document.querySelector<HTMLButtonElement>('#puzzle-back')!.addEventListener('click', returnToParentMenu)
document.querySelector<HTMLButtonElement>('#tile-smart-review')!.addEventListener('click', () => startStudy('review'))
document.querySelector<HTMLButtonElement>('#tile-weak-review')!.addEventListener('click', () => startStudy('weak'))
document.querySelector<HTMLButtonElement>('#calendar-prev')!.addEventListener('click', () => { calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1); renderCalendar() })
document.querySelector<HTMLButtonElement>('#calendar-next')!.addEventListener('click', () => { calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1); renderCalendar() })
document.querySelector<HTMLButtonElement>('#subview-back')!.addEventListener('click', () => { if (currentSubview === 'news') showSubview('listen'); else returnToMenu() })
function toggleQuizHistory() {
  quizHistoryPanel.hidden = !quizHistoryPanel.hidden
  quizSummaryToggle.setAttribute('aria-expanded', String(!quizHistoryPanel.hidden))
}
quizSummaryToggle.addEventListener('click', toggleQuizHistory)
dashboardRecentQuizzes.addEventListener('click', toggleQuizHistory)
dashboardRecentQuizzes.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggleQuizHistory() }
})
quizHomeButton.addEventListener('click', returnToParentMenu)
quizResultHomeButton.addEventListener('click', returnToParentMenu)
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
  if (revealed) meaningSeen = true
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
    ? `🎉 퍼즐 완성! ⏱ ${formatPuzzleTime(puzzleElapsed)}${puzzleXpJustAwarded ? puzzleRankMessage : puzzleXpAwarded ? ' (이 퍼즐의 랭킹은 이미 기록됐어요)' : ''}`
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

// ---------- 청해: 인터넷 라디오 (Slow English FM · EBS 반디야) ----------
const HLS_JS_URL = 'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js' // HLS를 직접 재생하지 못하는 브라우저(Chrome 데스크톱 등)에서만 불러온다
type HlsErrorData = { fatal?: boolean; type?: string; details?: string }
type HlsInstance = { loadSource(url: string): void; attachMedia(media: HTMLMediaElement): void; on(event: string, handler: (event: string, data: HlsErrorData) => void): void; startLoad(): void; recoverMediaError(): void; destroy(): void }
type HlsConstructor = { new (config?: Record<string, unknown>): HlsInstance; isSupported(): boolean; Events: { ERROR: string }; ErrorTypes: { NETWORK_ERROR: string; MEDIA_ERROR: string } }
let radioChannel = radioChannelById((() => { try { return localStorage.getItem(RADIO_CHANNEL_KEY) } catch { return null } })())
let radioHls: HlsInstance | null = null
let radioMode: 'native' | 'hls' | null = null
let radioForceHls = false // 직접 재생(네이티브 HLS)이 실패하면 hls.js로 다시 시도한다
let radioRetries = 0
let hlsLoader: Promise<HlsConstructor> | null = null

type RadioState = 'idle' | 'loading' | 'playing' | 'buffering' | 'paused' | 'error'
let radioStats: RadioStats = emptyRadioStats()
let radioState: RadioState = 'idle'
let radioAudio: HTMLAudioElement | null = null
let radioAttempt = 0 // 재생 시도 번호: 이전 시도에서 늦게 도착한 오류는 무시한다
let radioLastWall = 0
let radioLastTime = 0
let radioLastSave = 0
let radioXpNoteTimer = 0

function saveRadioStats() {
  radioLastSave = Date.now()
  try { localStorage.setItem(RADIO_STATS_KEY, JSON.stringify(radioStats)) } catch { statusEl.textContent = '청취 기록을 저장하지 못했습니다.' }
}

function loadRadioStats() {
  try { radioStats = normalizeRadioStats(JSON.parse(localStorage.getItem(RADIO_STATS_KEY) ?? 'null')) } catch { radioStats = emptyRadioStats() }
}

function renderRadioStats() {
  const today = radioStats.byDay[localDateKey()] ?? 0
  renderTileStatus()
  const radioView = document.querySelector<HTMLElement>('#radio-view')!
  if (radioView.hidden) return
  document.querySelector<HTMLElement>('#radio-stat-today')!.textContent = formatDuration(today)
  document.querySelector<HTMLElement>('#radio-stat-week')!.textContent = formatDuration(radioWeekSeconds(radioStats, new Date(), localDateKey))
  document.querySelector<HTMLElement>('#radio-stat-total')!.textContent = formatDuration(radioStats.totalSeconds)
  const remainder = radioStats.totalSeconds % RADIO_XP_SECONDS
  document.querySelector<HTMLElement>('#radio-progress-fill')!.style.width = `${remainder / RADIO_XP_SECONDS * 100}%`
  document.querySelector<HTMLElement>('#radio-progress')!.setAttribute('aria-valuenow', String(Math.floor(remainder)))
  document.querySelector<HTMLElement>('#radio-progress-text')!.textContent = `다음 +${RADIO_XP} XP까지 ${formatDuration(RADIO_XP_SECONDS - remainder)} (${formatDuration(remainder)} / 10분)`
}

/** 실제로 재생된 시간(초)을 기록하고, 누적 10분마다 경험치를 준다. */
function addRadioListening(seconds: number) {
  const xp = addRadioSeconds(radioStats, localDateKey(), seconds)
  if (xp > 0) {
    saveRadioStats(); awardXp(xp); renderMissions()
    const note = document.querySelector<HTMLElement>('#radio-xp-note')!
    note.textContent = `🎧 10분 청취 완료! +${xp} XP`
    window.clearTimeout(radioXpNoteTimer); radioXpNoteTimer = window.setTimeout(() => { note.textContent = '' }, 6000)
  } else if (Date.now() - radioLastSave > 5000) saveRadioStats()
}

/** 1초마다: 오디오 재생 위치가 실제로 흐른 만큼만 청취 시간으로 센다 (일시정지·버퍼링·오류 제외). */
function radioTick() {
  const audio = radioAudio
  const now = performance.now()
  const flowing = Boolean(audio) && (radioState === 'playing' || radioState === 'buffering') && !audio!.paused && !audio!.ended && audio!.readyState >= 3
  if (flowing && radioLastWall > 0) {
    const wall = (now - radioLastWall) / 1000
    const played = audio!.currentTime - radioLastTime
    if (played > 0 && played <= wall + 0.75) addRadioListening(Math.min(played, wall))
  }
  if (radioState === 'buffering' && flowing && audio!.currentTime > radioLastTime) setRadioState('playing')
  else if ((radioState === 'playing' || radioState === 'buffering') && audio?.paused) setRadioState('paused')
  radioLastWall = now
  radioLastTime = audio?.currentTime ?? 0
  renderRadioStats()
}

function setRadioState(state: RadioState, message = '') {
  radioState = state
  const labels: Record<RadioState, string> = { idle: '정지됨', loading: '연결 중…', playing: '재생 중 · LIVE', buffering: '버퍼링 중…', paused: '일시정지', error: '오류' }
  document.querySelector<HTMLElement>('#radio-status')!.textContent = labels[state]
  document.querySelector<HTMLElement>('#radio-dot')!.className = `radio-dot is-${state}`
  const active = state === 'playing' || state === 'buffering' || state === 'loading'
  const toggle = document.querySelector<HTMLButtonElement>('#radio-toggle')!
  toggle.textContent = active ? '⏸ 일시정지' : state === 'error' ? '↻ 다시 시도' : '▶ 재생'
  toggle.setAttribute('aria-pressed', String(active))
  const error = document.querySelector<HTMLElement>('#radio-error')!; error.textContent = state === 'error' ? message : ''; error.hidden = state !== 'error'
  renderTileStatus()
  if (state !== 'playing' && state !== 'buffering') radioLastWall = 0
  if (state === 'paused' || state === 'error' || state === 'idle') saveRadioStats()
}

function teardownRadioStream() {
  radioHls?.destroy(); radioHls = null
  if (radioAudio) { radioAudio.removeAttribute('src'); radioAudio.load() }
  radioMode = null
}

function loadHlsJs(): Promise<HlsConstructor> {
  const existing = (window as unknown as { Hls?: HlsConstructor }).Hls
  if (existing) return Promise.resolve(existing)
  hlsLoader ??= new Promise<HlsConstructor>((resolve, reject) => {
    const script = document.createElement('script'); script.src = HLS_JS_URL; script.async = true
    script.onload = () => { const loaded = (window as unknown as { Hls?: HlsConstructor }).Hls; if (loaded) resolve(loaded); else reject(new Error('HLS_LOAD')) }
    script.onerror = () => { hlsLoader = null; script.remove(); reject(new Error('HLS_LOAD')) }
    document.head.append(script)
  })
  return hlsLoader
}

/** 브라우저의 직접 HLS 재생이 연결 단계에서 실패하면 hls.js 대체 재생으로 한 번 다시 시도한다. */
function retryRadioWithHls() {
  if (radioMode !== 'native' || radioForceHls || radioState !== 'loading') return false
  radioForceHls = true; void startRadio()
  return true
}

/** 현재 채널의 소스를 오디오에 연결한다. mp3 는 그대로, HLS(.m3u8)는 직접 재생하거나 hls.js 로 재생한다. */
async function attachRadioSource(audio: HTMLAudioElement) {
  const channel = radioChannel
  if (!channel.hls) { radioMode = null; audio.src = channel.url; return }
  if (!radioForceHls && audio.canPlayType('application/vnd.apple.mpegurl') !== '') { // Safari·iOS·일부 Android: HLS 직접 재생
    radioMode = 'native'; audio.src = channel.url; return
  }
  const Hls = await loadHlsJs()
  if (!Hls.isSupported()) throw new Error('HLS_UNSUPPORTED')
  radioMode = 'hls'
  const hls = new Hls({ lowLatencyMode: false }); radioHls = hls
  hls.on(Hls.Events.ERROR, (_event, data) => {
    if (!data.fatal || hls !== radioHls) return
    if (radioRetries < 3 && data.type === Hls.ErrorTypes.NETWORK_ERROR) { radioRetries += 1; setRadioState('buffering'); hls.startLoad(); return }
    if (radioRetries < 3 && data.type === Hls.ErrorTypes.MEDIA_ERROR) { radioRetries += 1; hls.recoverMediaError(); return }
    failRadio(new Error(`HLS_FATAL:${data.details ?? data.type ?? ''}`))
  })
  hls.loadSource(channel.url); hls.attachMedia(audio)
}

function renderRadioChannels() {
  const box = document.querySelector<HTMLElement>('#radio-channels')!
  box.replaceChildren(...RADIO_CHANNELS.map((channel) => {
    const button = document.createElement('button')
    button.type = 'button'; button.className = 'radio-channel'
    button.setAttribute('aria-pressed', String(channel.id === radioChannel.id))
    button.innerHTML = '<strong></strong><small></small>'
    button.querySelector('strong')!.textContent = channel.name
    button.querySelector('small')!.textContent = channel.description
    button.addEventListener('click', () => selectRadioChannel(channel.id))
    return button
  }))
}

function selectRadioChannel(id: string) {
  if (id === radioChannel.id) return
  const wasActive = radioState === 'playing' || radioState === 'buffering' || radioState === 'loading'
  radioChannel = radioChannelById(id)
  try { localStorage.setItem(RADIO_CHANNEL_KEY, radioChannel.id) } catch { /* 선택은 다음 방문에 기억하지 못해도 된다 */ }
  radioForceHls = false
  renderRadioChannels()
  if (wasActive) void startRadio() // 듣던 중에 채널을 바꾸면 바로 새 채널로 이어서 재생한다
  else if (radioState === 'error') setRadioState('idle')
}

function failRadio(reason: unknown) {
  const name = reason instanceof Error || reason instanceof DOMException ? reason.name : ''
  const text = reason instanceof Error ? reason.message : String(reason ?? '')
  if (name === 'AbortError') return // 재생을 시작하던 중 일시정지/재시작해서 생긴 정상적인 중단
  if (name !== 'NotAllowedError' && retryRadioWithHls()) return
  const mediaCode = radioAudio?.error?.code
  const message = name === 'NotAllowedError' ? '브라우저가 재생을 막았어요. 재생 버튼을 한 번 더 눌러 주세요.'
    : text === 'HLS_LOAD' ? '이 브라우저는 HLS를 직접 재생하지 못하고, 대체 재생 모듈도 불러오지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.'
    : text === 'HLS_UNSUPPORTED' ? '이 브라우저에서는 이 채널을 재생할 수 없어요. 최신 Chrome·Edge·Safari·Firefox에서 열어 주세요.'
    : text.startsWith('HLS_FATAL') ? `방송에 연결하지 못했어요. 네트워크 상태를 확인하고 잠시 뒤 다시 시도해 주세요. (${text.replace('HLS_FATAL:', '').trim()})`
    : mediaCode === 2 ? '네트워크 오류로 방송이 끊겼어요. 연결을 확인하고 다시 시도해 주세요.'
    : mediaCode === 3 ? '방송 오디오를 해석하지 못했어요. 다시 시도해 주세요.'
    : mediaCode === 4 ? '방송에 연결하지 못했어요. 인터넷 연결을 확인하고 잠시 뒤 다시 시도해 주세요.'
    : '라디오를 재생하지 못했어요. 잠시 뒤 다시 시도해 주세요.'
  teardownRadioStream()
  setRadioState('error', message)
}

function getRadioAudio() {
  if (radioAudio) return radioAudio
  const audio = new Audio(); audio.preload = 'none'
  audio.addEventListener('playing', () => { radioRetries = 0; radioLastWall = performance.now(); radioLastTime = audio.currentTime; setRadioState('playing') })
  audio.addEventListener('waiting', () => { if (radioState === 'playing') setRadioState('buffering') })
  audio.addEventListener('pause', () => { if (radioState === 'playing' || radioState === 'buffering' || radioState === 'loading') setRadioState('paused') })
  audio.addEventListener('ended', () => failRadio(new Error('방송이 끝났어요')))
  audio.addEventListener('error', () => {
    if (!audio.getAttribute('src')) return // 일시정지하며 소스를 비울 때 나는 이벤트
    failRadio(audio.error)
  })
  radioAudio = audio
  return audio
}

async function startRadio() {
  const audio = getRadioAudio()
  radioRetries = 0
  const attempt = ++radioAttempt
  teardownRadioStream() // 일시정지 후 재생하면 멈춘 지점이 아니라 현재 방송(라이브)에 다시 연결한다
  setRadioState('loading')
  try {
    await attachRadioSource(audio)
    if (attempt !== radioAttempt || radioState !== 'loading') return // 연결 중에 일시정지했거나 다른 시도로 넘어간 경우
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({ title: radioChannel.name, artist: '인터넷 라디오', album: '석현이의 English' })
        navigator.mediaSession.setActionHandler('play', () => { void startRadio() })
        navigator.mediaSession.setActionHandler('pause', pauseRadio)
      } catch { /* 일부 브라우저는 미디어 세션 일부 기능을 지원하지 않는다 */ }
    }
    await audio.play()
  } catch (error) { if (attempt === radioAttempt) failRadio(error) }
}

function pauseRadio() {
  radioAttempt += 1
  radioAudio?.pause()
  teardownRadioStream()
  setRadioState('paused')
}

function openScripts(mode: 'listening' | 'reading' | 'manage') {
  menuSubview.hidden = true
  document.querySelector<HTMLElement>('.home-tiles')!.hidden = true
  document.querySelector<HTMLElement>('.daily-goal')!.hidden = true
  learningDashboard.hidden = true
  document.querySelector<HTMLElement>('#script-view')!.hidden = false
  void scripts.show(mode)
}

/** 청해 메뉴의 뉴스 링크 칸. 주소가 없으면 '링크 준비 중'으로 비활성 표시한다. (주소는 src/news-links.ts 에서 설정) */
function renderNewsLinks() {
  const box = document.querySelector<HTMLElement>('#news-links')!
  box.replaceChildren(...NEWS_LINKS.map((item) => {
    const url = safeNewsUrl(item.url)
    const tile = document.createElement(url ? 'a' : 'button')
    tile.className = 'home-tile tile-news'
    tile.innerHTML = '<span class="tile-icon"></span><span class="tile-title"></span><small></small>'
    tile.querySelector('.tile-icon')!.textContent = item.icon
    tile.querySelector('.tile-title')!.textContent = item.title
    tile.querySelector('small')!.textContent = url ? `${item.description} ↗` : '링크 준비 중'
    if (url) { const link = tile as HTMLAnchorElement; link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer' }
    else { const button = tile as HTMLButtonElement; button.type = 'button'; button.disabled = true }
    return tile
  }))
}

function openRadio() {
  renderRadioChannels()
  menuSubview.hidden = true
  document.querySelector<HTMLElement>('.home-tiles')!.hidden = true
  document.querySelector<HTMLElement>('.daily-goal')!.hidden = true
  learningDashboard.hidden = true
  document.querySelector<HTMLElement>('#radio-view')!.hidden = false
  renderRadioStats()
  window.scrollTo({ top: 0 })
}

function openPuzzle() {
  menuSubview.hidden = true // 상위 메뉴(기타 즐길 거리)가 퍼즐 아래에 또 보이지 않게 한다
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
    // '처음부터'로 다시 풀어도 같은 퍼즐의 랭킹은 한 번만 기록한다. (퍼즐은 경험치를 주지 않는다)
    puzzleXpAwarded = true
    puzzleXpJustAwarded = 1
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
  loadRadioStats()
  renderNewsLinks()
  void scripts.preload()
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
  applyScope()
  studying = false
  currentIndex = 0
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
  document.querySelector<HTMLElement>('#today-tile-copy')!.textContent = '단어를 불러오지 못했어요'
  statusEl.textContent = '단어 데이터를 불러오지 못했어요. 페이지를 새로고침해 주세요.'
  statusEl.textContent = error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다.'
})
