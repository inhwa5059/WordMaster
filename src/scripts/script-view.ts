// 청해·독해 스크립트 화면: 관리 목록 / 등록·수정 / 청해(TTS) / 독해 / 백업·복원
import {
  SCRIPT_LEVELS, SCRIPT_MAX_CHARS, SCRIPT_MAX_SENTENCES, createBackup, deleteScript, emptyReading, loadAllScripts, newScriptId,
  normalizeScriptText, parseBackup, putScripts, requestPersistentStorage, splitIntoSentences,
  type ScriptCategory, type ScriptLevel, type ScriptRecord, type ScriptStatus,
} from './script-store.ts'
import { translateEnToKo } from './translate.ts'

export const READING_XP = 10 // 독해 완료 보상(스크립트당 하루 한 번)

export const scriptViewHtml = `
    <section id="script-view" class="script-view page-view" hidden>
      <button id="script-back" class="back-button" type="button">← 독해/청해</button>

      <div id="script-list-panel">
        <div class="intro"><h1 id="script-list-title">스크립트 학습</h1><p id="script-list-sub" class="subtitle"></p></div>
        <div id="script-toolbar" class="script-toolbar">
          <button id="script-new" class="script-primary-button" type="button">＋ 새 스크립트</button>
          <button id="script-export" class="script-secondary-button" type="button">전체 내보내기 (JSON 저장)</button>
          <button id="script-import" class="script-secondary-button" type="button">백업 가져오기</button>
          <input id="script-import-file" type="file" accept="application/json,.json" hidden />
        </div>
        <p id="script-message" class="script-message" role="status" aria-live="polite"></p>
        <div id="script-list" class="script-list"></div>
        <p id="script-list-note" class="script-note">스크립트는 이 브라우저 안에만 저장돼요. 브라우저 데이터를 지우면 사라질 수 있으니 가끔 백업 파일로 내보내 두세요.</p>
      </div>

      <div id="script-edit-panel" hidden>
        <div class="intro"><h1 id="script-edit-heading">새 스크립트</h1></div>
        <form id="script-form" class="script-form" autocomplete="off" novalidate>
          <label class="script-field"><span>제목</span><input id="script-title" type="text" maxlength="80" placeholder="예: 뉴스 연습 1" /></label>
          <div class="script-field-row">
            <label class="script-field"><span>난이도 (하·중·상)</span><select id="script-level"></select></label>
            <label class="script-field"><span>주제</span><input id="script-topic" type="text" maxlength="40" placeholder="예: Daily life, News, Travel" /></label>
          </div>
          <fieldset class="script-field script-categories"><legend>분류 (연습에 나타날 곳)</legend>
            <label class="script-check"><input id="script-cat-listening" type="checkbox" checked /> 청해</label>
            <label class="script-check"><input id="script-cat-reading" type="checkbox" checked /> 독해</label>
          </fieldset>
          <label class="script-field"><span>출처 URL</span><input id="script-url" type="url" maxlength="500" inputmode="url" placeholder="https://" /></label>
          <label class="script-field"><span>원문 (직접 붙여 넣기)</span><textarea id="script-original" rows="8" placeholder="스크립트 원문을 여기에 붙여 넣어 주세요."></textarea></label>
          <div class="script-split-row">
            <button id="script-split" class="script-secondary-button" type="button">원문을 문장으로 나누기</button>
            <span id="script-original-count" class="script-count"></span>
          </div>
          <div class="script-field">
            <span>문장 목록 <small id="script-sentence-count"></small></span>
            <p class="script-hint">문장을 직접 고칠 수 있어요. 한 칸에 줄바꿈을 넣으면 저장할 때 두 문장으로 나뉘어요.</p>
            <div id="script-sentence-editor" class="script-sentence-editor"></div>
            <button id="script-add-sentence" class="script-secondary-button" type="button">＋ 문장 추가</button>
            <details class="script-bulk">
              <summary>번역문 한꺼번에 붙여 넣기</summary>
              <p class="script-hint">번역문을 한 줄에 한 문장씩 붙여 넣으면 위 문장 순서대로 채워져요.</p>
              <textarea id="script-bulk-translation" rows="5" placeholder="1번 문장의 번역&#10;2번 문장의 번역"></textarea>
              <button id="script-apply-translation" class="script-secondary-button" type="button">줄 단위로 적용</button>
            </details>
          </div>
          <p id="script-form-message" class="script-message is-error" role="alert"></p>
          <div class="script-form-actions">
            <button id="script-cancel" class="script-secondary-button" type="button">취소</button>
            <button id="script-save" class="script-primary-button" type="submit">저장</button>
          </div>
          <div id="script-existing-actions" class="script-existing-actions">
            <button id="script-export-one" class="script-secondary-button" type="button">이 스크립트 내보내기</button>
            <button id="script-delete" class="script-delete" type="button">이 스크립트 삭제</button>
          </div>
        </form>
      </div>

      <div id="script-study-panel" hidden>
        <div class="intro"><h1 id="script-study-title"></h1><p id="script-study-meta" class="subtitle"></p></div>
        <section class="script-player" aria-label="음성 재생">
          <div class="script-player-buttons">
            <button id="script-play" class="script-primary-button" type="button">▶ 처음부터 듣기</button>
            <button id="script-pause" class="script-secondary-button" type="button" disabled>⏸ 일시정지</button>
            <button id="script-stop" class="script-secondary-button" type="button" disabled>■ 정지</button>
          </div>
          <div class="script-player-options">
            <label>속도 <select id="script-rate"><option value="0.7">느리게</option><option value="0.9" selected>보통</option><option value="1.1">빠르게</option></select></label>
            <label class="script-check"><input id="script-hide-text" type="checkbox" /> 문장 가리기 (듣기만)</label>
          </div>
          <p id="script-tts-status" class="script-message" role="status" aria-live="polite"></p>
        </section>
        <ol id="script-sentences" class="script-sentences"></ol>
        <p class="script-hint">문장을 누르면 그 문장부터 읽어 줘요.</p>
        <div class="script-form-actions">
          <button id="script-edit" class="script-secondary-button" type="button">수정</button>
          <button id="script-complete" class="script-primary-button" type="button">학습 완료로 표시</button>
        </div>
        <p id="script-history" class="script-note"></p>
        <details class="script-original"><summary>원문 보기</summary><div id="script-original-view"></div></details>
      </div>

      <div id="script-read-panel" hidden>
        <div class="intro"><h1 id="script-read-title"></h1><p id="script-read-meta" class="subtitle"></p></div>
        <section class="script-player" aria-label="독해 진행">
          <div class="script-progress-row"><strong id="script-read-progress-text"></strong><span id="script-read-percent"></span></div>
          <div id="script-read-progress" class="script-progress" role="progressbar" aria-label="독해 진행률" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span id="script-read-progress-fill"></span></div>
          <div class="script-player-options">
            <button id="script-translation-all" class="script-link-button" type="button">번역 모두 보기</button>
          </div>
          <p id="script-read-status" class="script-message" role="status" aria-live="polite"></p>
        </section>
        <ol id="script-read-sentences" class="script-read-sentences"></ol>
        <p class="script-hint">번역은 처음엔 숨겨져 있어요. 먼저 문장을 읽어 본 뒤 “번역 보기”로 확인해 보세요. 번역 보기·모두 보기를 누르면 문장이 외부 번역 서비스(MyMemory)로 전송되고, 받은 번역은 이 브라우저에 저장돼요.</p>
        <div class="script-form-actions">
          <button id="script-read-edit" class="script-secondary-button" type="button">스크립트 수정</button>
          <button id="script-read-complete" class="script-primary-button" type="button">독해 완료</button>
        </div>
        <p id="script-read-history" class="script-note"></p>
      </div>
    </section>`

export type ScriptMode = 'listening' | 'reading' | 'manage'
export type ScriptCounts = { total: number; listening: number; reading: number }
type Hooks = { onBack: (mode: ScriptMode) => void; onCountChange: (counts: ScriptCounts) => void; awardXp: (amount: number) => void }
type Panel = 'list' | 'edit' | 'study' | 'read'

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!

function pad(value: number) { return String(value).padStart(2, '0') }
function formatDate(iso: string | null) {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}`
}
function statusLabel(script: ScriptRecord, mode: ScriptMode = 'listening') {
  const status: ScriptStatus = mode === 'reading' ? script.reading.status : script.status
  if (mode === 'reading') {
    if (status === 'done') return '독해 완료'
    return status === 'learning' ? `독해 중 ${script.reading.readIndexes.length}/${script.sentences.length}` : '미학습'
  }
  if (status === 'done') return '학습 완료'
  return status === 'learning' ? '학습 중' : '미학습'
}
function localDateKey(iso: string) {
  const date = new Date(iso)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
function safeUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null
  } catch { return null }
}
function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

export function initScriptView(hooks: Hooks) {
  const view = $('#script-view')
  const panels: Record<Panel, HTMLElement> = { list: $('#script-list-panel'), edit: $('#script-edit-panel'), study: $('#script-study-panel'), read: $('#script-read-panel') }
  const backButton = $<HTMLButtonElement>('#script-back')
  const listEl = $('#script-list')
  const messageEl = $('#script-message')
  const levelSelect = $<HTMLSelectElement>('#script-level')
  for (const level of SCRIPT_LEVELS) levelSelect.append(new Option(level, level))
  levelSelect.value = '중'

  let scripts: ScriptRecord[] = []
  let loaded = false
  let loadError = ''
  let panel: Panel = 'list'
  let editingId: string | null = null
  type Draft = { text: string; translation: string }
  let draft: Draft[] = []
  let mode: ScriptMode = 'listening'
  let readRun = 0 // 독해 화면을 벗어나거나 다시 열 때 늦게 도착한 비동기 결과를 무시하기 위한 토큰
  let studyId: string | null = null
  let editReturn: 'list' | 'study' | 'read' = 'list'

  // ---------- 공통 ----------
  function showPanel(next: Panel) {
    if (next !== 'study') stopSpeech()
    if (next !== 'read') readRun += 1
    panel = next
    for (const key of Object.keys(panels) as Panel[]) panels[key].hidden = key !== next
    backButton.textContent = next === 'list' ? '← 독해/청해' : '← 스크립트 목록'
    window.scrollTo({ top: 0 })
  }
  function setMessage(text: string, error = false) {
    messageEl.textContent = text
    messageEl.classList.toggle('is-error', error)
  }
  function notifyCounts() {
    hooks.onCountChange({ total: scripts.length, listening: scripts.filter((item) => item.categories.includes('listening')).length, reading: scripts.filter((item) => item.categories.includes('reading')).length })
  }
  function sortedScripts() { return [...scripts].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) }
  function findScript(id: string | null) { return scripts.find((item) => item.id === id) }
  async function persist(record: ScriptRecord) {
    await putScripts([record])
    const index = scripts.findIndex((item) => item.id === record.id)
    if (index >= 0) scripts[index] = record
    else scripts.push(record)
    notifyCounts()
  }

  async function ensureLoaded() {
    if (loaded) return
    try {
      scripts = await loadAllScripts()
      loaded = true
      loadError = ''
      requestPersistentStorage()
    } catch (error) {
      loadError = error instanceof Error ? error.message : '저장된 스크립트를 불러오지 못했어요.'
    }
    notifyCounts()
  }

  // ---------- 관리 목록 ----------
  function renderList() {
    listEl.replaceChildren()
    $('#script-toolbar').hidden = mode !== 'manage'
    $('#script-list-note').hidden = mode !== 'manage'
    if (loadError) { listEl.append(el('p', 'script-empty', loadError)); return }
    const all = sortedScripts()
    const category: ScriptCategory = mode === 'reading' ? 'reading' : 'listening'
    const items = mode === 'manage' ? all : all.filter((item) => item.categories.includes(category))
    if (!items.length) {
      listEl.append(el('p', 'script-empty', mode === 'manage' ? '저장된 스크립트가 없어요. “새 스크립트”로 첫 스크립트를 추가해 보세요.' : `${mode === 'reading' ? '독해' : '청해'}로 분류된 스크립트가 없어요. “스크립트 관리”에서 등록하거나 분류를 바꿔 주세요.`))
      return
    }
    // 관리·청해·독해 목록 모두 한 줄에 하나씩: 제목 · 난이도 · 주제 · 입력일. 연습 목록은 학습 상태도 함께 보여 주고, 누르면 학습을 시작한다.
    for (const script of items) {
      const row = el('button', 'script-manage-row'); row.type = 'button'
      const top = el('span', 'script-manage-top')
      top.append(el('strong', 'script-card-title', script.title), el('span', `script-level-badge level-${script.level}`, script.level))
      if (mode !== 'manage') {
        const track = mode === 'reading' ? script.reading : script
        top.append(el('span', `script-status status-${track.status}`, statusLabel(script, mode) + (track.completions.length ? ` · ${track.completions.length}회` : '')))
      }
      const sub = el('span', 'script-manage-sub')
      sub.append(el('span', undefined, `주제 ${script.topic || '—'}`), el('span', undefined, `입력일 ${formatDate(script.createdAt)}`))
      row.append(top, sub)
      row.addEventListener('click', () => {
        if (mode === 'manage') { editReturn = 'list'; openEdit(script.id) } else if (mode === 'reading') openRead(script.id)
        else openStudy(script.id)
      })
      listEl.append(row)
    }
  }

  async function removeScript(id: string) {
    const script = findScript(id)
    if (!script) return
    if (!window.confirm(`“${script.title}” 스크립트를 삭제할까요? 되돌릴 수 없어요.`)) return
    try {
      await deleteScript(id)
      scripts = scripts.filter((item) => item.id !== id)
      notifyCounts()
      setMessage('스크립트를 삭제했어요.')
      renderList(); showPanel('list')
    } catch (error) { setMessage(error instanceof Error ? error.message : '삭제하지 못했어요.', true) }
  }

  function exportBackup(only?: ScriptRecord) {
    const list = only ? [only] : sortedScripts()
    if (!list.length) { setMessage('내보낼 스크립트가 없어요.', true); return }
    const blob = new Blob([createBackup(list)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const stamp = new Date()
    const link = document.createElement('a')
    link.href = url
    link.download = `wordmaster-scripts-${stamp.getFullYear()}${pad(stamp.getMonth() + 1)}${pad(stamp.getDate())}${only ? `-${only.id}` : ''}.json`
    document.body.append(link); link.click(); link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
    setMessage(only ? `“${only.title}” 스크립트를 파일로 내보냈어요.` : `스크립트 ${list.length}개를 백업 파일로 내보냈어요.`)
  }

  async function importBackup(file: File) {
    try {
      if (file.size > 30 * 1024 * 1024) throw new Error('파일이 너무 커요.')
      const { scripts: incoming, skipped } = parseBackup(await file.text())
      if (!incoming.length) throw new Error('가져올 수 있는 스크립트가 없어요.')
      const existing = new Set(scripts.map((item) => item.id))
      const overlap = incoming.filter((item) => existing.has(item.id)).length
      if (overlap && !window.confirm(`이미 있는 스크립트 ${overlap}개는 백업 파일의 내용으로 덮어써요. 계속할까요?`)) { setMessage('가져오기를 취소했어요.'); return }
      await putScripts(incoming)
      const map = new Map(scripts.map((item) => [item.id, item]))
      for (const item of incoming) map.set(item.id, item)
      scripts = [...map.values()]
      notifyCounts()
      setMessage(`스크립트 ${incoming.length}개를 가져왔어요.${overlap ? ` (덮어쓴 항목 ${overlap}개)` : ''}${skipped ? ` 읽을 수 없는 항목 ${skipped}개는 건너뛰었어요.` : ''}`)
      renderList()
    } catch (error) {
      setMessage(error instanceof SyntaxError ? '올바른 JSON 파일이 아니에요.' : error instanceof Error ? error.message : '가져오지 못했어요.', true)
    }
  }

  // ---------- 등록 / 수정 ----------
  const titleInput = $<HTMLInputElement>('#script-title')
  const topicInput = $<HTMLInputElement>('#script-topic')
  const urlInput = $<HTMLInputElement>('#script-url')
  const originalInput = $<HTMLTextAreaElement>('#script-original')
  const editorEl = $('#script-sentence-editor')
  const formMessage = $('#script-form-message')
  const catListening = $<HTMLInputElement>('#script-cat-listening')
  const catReading = $<HTMLInputElement>('#script-cat-reading')

  function updateCounts() {
    $('#script-original-count').textContent = `${originalInput.value.length.toLocaleString()} / ${SCRIPT_MAX_CHARS.toLocaleString()}자`
    $('#script-sentence-count').textContent = `(${draft.filter((row) => row.text.trim()).length}문장)`
  }

  function renderSentenceEditor() {
    editorEl.replaceChildren()
    draft.forEach((row, index) => {
      const wrap = el('div', 'script-sentence-row')
      wrap.append(el('span', 'script-sentence-number', String(index + 1)))
      const fields = el('div', 'script-sentence-fields')
      const area = el('textarea', 'script-sentence-input')
      area.rows = Math.max(1, Math.ceil(row.text.length / 22))
      area.value = row.text
      area.setAttribute('aria-label', `${index + 1}번 문장`)
      area.addEventListener('input', () => {
        row.text = area.value
        area.rows = Math.max(1, area.value.split('\n').length, Math.ceil(area.value.length / 22))
        updateCounts()
      })
      const translation = el('textarea', 'script-sentence-input script-translation-input')
      translation.rows = 1
      translation.value = row.translation
      translation.placeholder = '번역 (선택)'
      translation.setAttribute('aria-label', `${index + 1}번 문장 번역`)
      translation.addEventListener('input', () => { row.translation = translation.value })
      fields.append(area, translation)
      wrap.append(fields)
      const tools = el('div', 'script-sentence-tools')
      const make = (label: string, title: string, disabled: boolean, action: () => void) => {
        const button = el('button', undefined, label); button.type = 'button'; button.title = title; button.setAttribute('aria-label', title); button.disabled = disabled
        button.addEventListener('click', action)
        tools.append(button)
      }
      make('↧', '다음 문장과 합치기', index >= draft.length - 1, () => {
        const next = draft[index + 1]
        draft.splice(index, 2, { text: `${row.text} ${next.text}`, translation: [row.translation, next.translation].filter(Boolean).join(' ') })
        renderSentenceEditor()
      })
      make('＋', '아래에 문장 추가', false, () => { draft.splice(index + 1, 0, { text: '', translation: '' }); renderSentenceEditor(); editorEl.querySelectorAll<HTMLTextAreaElement>('.script-sentence-row')[index + 1]?.querySelector('textarea')?.focus() })
      make('🗑', '이 문장 삭제', false, () => { draft.splice(index, 1); renderSentenceEditor() })
      wrap.append(tools)
      editorEl.append(wrap)
    })
    updateCounts()
  }

  function runSplit() {
    const text = normalizeScriptText(originalInput.value)
    if (!text) { formMessage.textContent = '원문을 먼저 붙여 넣어 주세요.'; return false }
    if (text.length > SCRIPT_MAX_CHARS) { formMessage.textContent = `원문이 너무 길어요. ${SCRIPT_MAX_CHARS.toLocaleString()}자 이하로 줄여 주세요.`; return false }
    formMessage.textContent = ''
    draft = splitIntoSentences(text).map((sentence) => ({ text: sentence, translation: '' }))
    renderSentenceEditor()
    return true
  }

  function applyBulkTranslation() {
    const lines = ($<HTMLTextAreaElement>('#script-bulk-translation').value).split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    if (!lines.length) { formMessage.textContent = '붙여 넣은 번역문이 없어요.'; return }
    if (!draft.length) { formMessage.textContent = '먼저 원문을 문장으로 나눠 주세요.'; return }
    draft.forEach((row, index) => { if (lines[index] !== undefined) row.translation = lines[index] })
    renderSentenceEditor()
    formMessage.textContent = lines.length === draft.length ? '' : `문장은 ${draft.length}개인데 번역문은 ${lines.length}줄이에요. 순서대로만 채워졌으니 확인해 주세요.`
  }

  function openEdit(id: string | null) {
    editingId = id
    const script = findScript(id)
    $('#script-edit-heading').textContent = script ? '스크립트 수정' : '새 스크립트'
    titleInput.value = script?.title ?? ''
    levelSelect.value = script?.level ?? '중'
    topicInput.value = script?.topic ?? ''
    catListening.checked = script ? script.categories.includes('listening') : mode !== 'reading'
    catReading.checked = script ? script.categories.includes('reading') : mode !== 'listening'
    $('#script-existing-actions').hidden = !script
    urlInput.value = script?.sourceUrl ?? ''
    originalInput.value = script?.originalText ?? ''
    draft = script ? script.sentences.map((text, index) => ({ text, translation: script.translations[index] ?? '' })) : []
    $<HTMLTextAreaElement>('#script-bulk-translation').value = ''
    formMessage.textContent = ''
    renderSentenceEditor()
    showPanel('edit')
    if (!script) titleInput.focus()
  }

  async function saveForm() {
    formMessage.textContent = ''
    const title = titleInput.value.trim()
    if (!title) { formMessage.textContent = '제목을 입력해 주세요.'; titleInput.focus(); return }
    const categories: ScriptCategory[] = [...(catListening.checked ? ['listening' as const] : []), ...(catReading.checked ? ['reading' as const] : [])]
    if (!categories.length) { formMessage.textContent = '청해·독해 중 하나 이상을 선택해 주세요.'; return }
    const urlText = urlInput.value.trim()
    if (urlText && !safeUrl(urlText)) { formMessage.textContent = '출처 URL은 http:// 또는 https:// 로 시작해야 해요.'; urlInput.focus(); return }
    const original = normalizeScriptText(originalInput.value)
    if (!original) { formMessage.textContent = '원문을 붙여 넣어 주세요.'; originalInput.focus(); return }
    if (original.length > SCRIPT_MAX_CHARS) { formMessage.textContent = `원문이 너무 길어요. ${SCRIPT_MAX_CHARS.toLocaleString()}자 이하로 줄여 주세요.`; return }
    const rows: Draft[] = []
    for (const row of draft) {
      const pieces = row.text.split('\n').map((piece) => piece.trim()).filter(Boolean)
      pieces.forEach((piece, index) => rows.push({ text: piece, translation: index === 0 ? row.translation.trim() : '' }))
    }
    if (!rows.length) for (const piece of splitIntoSentences(original)) rows.push({ text: piece, translation: '' })
    if (!rows.length) { formMessage.textContent = '문장이 하나도 없어요.'; return }
    if (rows.length > SCRIPT_MAX_SENTENCES) { formMessage.textContent = `문장이 너무 많아요. ${SCRIPT_MAX_SENTENCES.toLocaleString()}문장 이하로 줄여 주세요.`; return }
    const sentences = rows.map((row) => row.text)
    const previous = findScript(editingId)
    const record: ScriptRecord = {
      id: previous?.id ?? newScriptId(),
      title,
      level: levelSelect.value as ScriptLevel,
      topic: topicInput.value.trim(),
      categories,
      sourceUrl: urlText,
      originalText: original,
      sentences,
      translations: rows.map((row) => row.translation),
      createdAt: previous?.createdAt ?? new Date().toISOString(),
      status: previous?.status ?? 'new',
      lastStudiedAt: previous?.lastStudiedAt ?? null,
      completions: previous?.completions ?? [],
      reading: previous ? { ...previous.reading, readIndexes: previous.reading.readIndexes.filter((index) => previous.sentences[index] === sentences[index]) } : emptyReading(),
    }
    const saveButton = $<HTMLButtonElement>('#script-save')
    saveButton.disabled = true
    try {
      await persist(record)
      setMessage(previous ? '수정 내용을 저장했어요.' : '스크립트를 저장했어요.')
      renderList()
      if (previous && editReturn === 'study') openStudy(record.id)
      else if (previous && editReturn === 'read') openRead(record.id)
      else showPanel('list')
    } catch (error) {
      formMessage.textContent = error instanceof Error ? error.message : '저장하지 못했어요.'
    } finally { saveButton.disabled = false }
  }

  // ---------- 학습 / TTS ----------
  const playButton = $<HTMLButtonElement>('#script-play')
  const pauseButton = $<HTMLButtonElement>('#script-pause')
  const stopButton = $<HTMLButtonElement>('#script-stop')
  const rateSelect = $<HTMLSelectElement>('#script-rate')
  const hideText = $<HTMLInputElement>('#script-hide-text')
  const ttsStatus = $('#script-tts-status')
  const sentencesEl = $('#script-sentences')
  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'
  let ttsRun = 0 // 취소된 발화의 늦은 콜백을 무시하기 위한 토큰
  let ttsIndex = -1
  let ttsState: 'idle' | 'playing' | 'paused' = 'idle'

  function pickEnglishVoice() {
    const voices = window.speechSynthesis.getVoices()
    return voices.find((voice) => voice.lang.replace('_', '-').toLowerCase() === 'en-us') ?? voices.find((voice) => voice.lang.toLowerCase().startsWith('en')) ?? null
  }

  function renderTtsControls() {
    playButton.textContent = ttsState === 'paused' ? '▶ 이어서 듣기' : '▶ 처음부터 듣기'
    playButton.disabled = !ttsSupported || ttsState === 'playing'
    pauseButton.disabled = ttsState !== 'playing'
    stopButton.disabled = ttsState === 'idle'
    sentencesEl.querySelectorAll('li').forEach((li, index) => li.classList.toggle('is-current', index === ttsIndex && ttsState !== 'idle'))
  }

  function setTtsStatus(text: string, error = false) { ttsStatus.textContent = text; ttsStatus.classList.toggle('is-error', error) }

  function stopSpeech() {
    ttsRun += 1
    if (ttsSupported) { try { window.speechSynthesis.cancel() } catch { /* 무시 */ } }
    ttsState = 'idle'; ttsIndex = -1
    if (panel === 'study') { renderTtsControls(); setTtsStatus('') }
  }

  async function markStudied() {
    const script = findScript(studyId)
    if (!script) return
    const now = new Date().toISOString()
    const next: ScriptRecord = { ...script, lastStudiedAt: now, status: script.status === 'new' ? 'learning' : script.status }
    try { await persist(next); renderStudyMeta() } catch { /* 학습 기록 저장 실패는 재생을 막지 않는다 */ }
  }

  function speakFrom(start: number) {
    const script = findScript(studyId)
    if (!script || !ttsSupported) return
    const run = ++ttsRun
    window.speechSynthesis.cancel()
    ttsState = 'playing'
    if (start === 0 || ttsIndex < 0) void markStudied()
    const speakAt = (index: number) => {
      if (run !== ttsRun) return
      if (index >= script.sentences.length) { ttsState = 'idle'; ttsIndex = -1; renderTtsControls(); setTtsStatus('끝까지 들었어요. 마음에 들면 “학습 완료로 표시”를 눌러 주세요.'); return }
      ttsIndex = index
      const utterance = new SpeechSynthesisUtterance(script.sentences[index])
      utterance.lang = 'en-US'
      utterance.rate = Number(rateSelect.value) || 0.9
      const voice = pickEnglishVoice()
      if (voice) utterance.voice = voice
      utterance.onend = () => { if (run === ttsRun) speakAt(index + 1) }
      utterance.onerror = (event) => {
        if (run !== ttsRun) return
        const code = (event as SpeechSynthesisErrorEvent).error
        if (code === 'canceled' || code === 'interrupted') return
        ttsRun += 1; ttsState = 'idle'; renderTtsControls()
        setTtsStatus(code === 'not-allowed' ? '브라우저가 음성 재생을 막았어요. 버튼을 다시 눌러 주세요.' : '음성을 재생하지 못했어요. 기기의 영어 음성 설정을 확인해 주세요.', true)
      }
      renderTtsControls()
      setTtsStatus(`${index + 1} / ${script.sentences.length} 문장 재생 중`)
      sentencesEl.children[index]?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      window.speechSynthesis.speak(utterance)
    }
    speakAt(start)
  }

  function pauseSpeech() {
    // 일시정지는 현재 문장을 멈추고, 이어 들을 때 그 문장의 처음부터 다시 읽는다(브라우저별 pause 불안정 회피).
    if (ttsState !== 'playing') return
    const resumeAt = ttsIndex
    ttsRun += 1
    window.speechSynthesis.cancel()
    ttsState = 'paused'; ttsIndex = resumeAt
    renderTtsControls(); setTtsStatus(`${resumeAt + 1}번 문장에서 일시정지했어요.`)
  }

  function renderStudyMeta() {
    const script = findScript(studyId)
    if (!script) return
    $('#script-study-title').textContent = script.title
    $('#script-study-meta').textContent = [script.level, script.topic, statusLabel(script), `최근 학습 ${formatDate(script.lastStudiedAt)}`].filter(Boolean).join(' · ')
    const history = script.completions.slice(-5).reverse().map(formatDate)
    $('#script-history').textContent = script.completions.length ? `학습 완료 ${script.completions.length}회 (최근: ${history.join(', ')})` : '아직 학습 완료 이력이 없어요.'
    $('#script-complete').textContent = script.status === 'done' ? '한 번 더 완료로 표시' : '학습 완료로 표시'
  }

  function openStudy(id: string) {
    const script = findScript(id)
    if (!script) return
    studyId = id
    sentencesEl.replaceChildren()
    script.sentences.forEach((text, index) => {
      const li = el('li', 'script-sentence')
      const button = el('button', undefined, text); button.type = 'button'
      button.addEventListener('click', () => { if (ttsSupported) speakFrom(index) })
      li.append(button)
      sentencesEl.append(li)
    })
    $('#script-original-view').textContent = script.originalText
    sentencesEl.classList.toggle('is-hidden-text', hideText.checked)
    renderStudyMeta()
    showPanel('study')
    ttsState = 'idle'; ttsIndex = -1
    renderTtsControls()
    setTtsStatus(ttsSupported ? '' : '이 브라우저는 음성 읽기(TTS)를 지원하지 않아요.', !ttsSupported)
  }

  async function completeStudy() {
    const script = findScript(studyId)
    if (!script) return
    const now = new Date().toISOString()
    try {
      await persist({ ...script, status: 'done', lastStudiedAt: now, completions: [...script.completions, now].slice(-200) })
      renderStudyMeta(); setTtsStatus('학습 완료로 기록했어요.')
    } catch (error) { setTtsStatus(error instanceof Error ? error.message : '저장하지 못했어요.', true) }
  }

  // ---------- 독해 ----------
  const readList = $('#script-read-sentences')
  const readStatus = $('#script-read-status')
  const translationAllButton = $<HTMLButtonElement>('#script-translation-all')
  type ReadItem = { li: HTMLElement; body: HTMLElement; trans: HTMLElement; transButton: HTMLButtonElement; readButton: HTMLButtonElement; editor: HTMLElement }
  let readItems: ReadItem[] = []
  let shown = new Set<number>() // 번역을 펼친 문장. 독해를 열 때마다 비워서 항상 숨긴 채로 시작한다.
  let bulkRunning = false

  function setReadStatus(text: string, error = false) { readStatus.textContent = text; readStatus.classList.toggle('is-error', error) }

  async function updateScript(id: string | null, change: (current: ScriptRecord) => ScriptRecord) {
    const current = findScript(id)
    if (!current) return null
    const next = change(current)
    await persist(next)
    return next
  }

  /** 읽기·듣기·번역 같은 학습 행동을 하면 최근 학습일과 '독해 중' 상태를 갱신한다. */
  function withActivity(script: ScriptRecord, readIndexes = script.reading.readIndexes): ScriptRecord['reading'] {
    const now = new Date().toISOString()
    return { ...script.reading, readIndexes, lastStudiedAt: now, status: script.reading.status === 'new' ? 'learning' : script.reading.status }
  }

  function renderReadMeta() {
    const script = findScript(studyId)
    if (!script) return
    const total = script.sentences.length
    const done = script.reading.readIndexes.length
    const percent = total ? Math.round((done / total) * 100) : 0
    $('#script-read-title').textContent = script.title
    $('#script-read-meta').textContent = [script.level, script.topic, statusLabel(script, 'reading'), `최근 학습 ${formatDate(script.reading.lastStudiedAt)}`].filter(Boolean).join(' · ')
    $('#script-read-progress-text').textContent = `읽음 ${done} / ${total} 문장`
    $('#script-read-percent').textContent = `${percent}%`
    $('#script-read-progress').setAttribute('aria-valuenow', String(percent))
    $('#script-read-progress-fill').style.width = `${percent}%`
    const history = script.reading.completions.slice(-5).reverse().map(formatDate)
    $('#script-read-history').textContent = script.reading.completions.length ? `독해 완료 ${script.reading.completions.length}회 (최근: ${history.join(', ')})` : '아직 독해 완료 이력이 없어요.'
    $('#script-read-complete').textContent = script.reading.status === 'done' ? '한 번 더 독해 완료' : '독해 완료'
    readItems.forEach((item, index) => {
      const read = script.reading.readIndexes.includes(index)
      item.li.classList.toggle('is-read', read)
      item.readButton.textContent = read ? '✓ 읽음' : '읽음 표시'
      item.readButton.setAttribute('aria-pressed', String(read))
    })
  }

  function applyTranslationView(index: number) {
    const item = readItems[index]
    const script = findScript(studyId)
    if (!item || !script) return
    const open = shown.has(index)
    item.trans.hidden = !open
    item.trans.classList.remove('is-error')
    item.trans.textContent = script.translations[index] ?? ''
    item.transButton.textContent = open ? '번역 숨기기' : '번역 보기'
    translationAllButton.textContent = shown.size >= script.sentences.length ? '번역 모두 숨기기' : '번역 모두 보기'
  }

  /** 저장된 번역이 없으면 번역 서비스에서 받아 스크립트에 저장한다. */
  async function ensureTranslation(index: number): Promise<string> {
    const script = findScript(studyId)
    if (!script) return ''
    const saved = script.translations[index]
    if (saved) return saved
    const sentence = script.sentences[index]
    const translated = await translateEnToKo(sentence)
    await updateScript(script.id, (current) => (current.sentences[index] === sentence ? { ...current, translations: current.translations.map((value, i) => (i === index ? translated : value)) } : current))
    return translated
  }

  async function toggleTranslation(index: number) {
    const item = readItems[index]
    if (!item || bulkRunning) return
    if (shown.has(index)) { shown.delete(index); applyTranslationView(index); return }
    const run = readRun
    try {
      if (!findScript(studyId)?.translations[index]) { item.transButton.disabled = true; item.transButton.textContent = '번역 중…' }
      await ensureTranslation(index)
      if (run !== readRun) return
      shown.add(index); applyTranslationView(index)
      const script = findScript(studyId)
      if (script) { await persist({ ...script, reading: withActivity(script) }); renderReadMeta() }
    } catch (error) {
      if (run !== readRun) return
      item.trans.hidden = false; item.trans.classList.add('is-error')
      item.trans.textContent = error instanceof Error ? error.message : '번역하지 못했어요.'
      item.transButton.textContent = '번역 보기'
    } finally { item.transButton.disabled = false }
  }

  async function toggleAllTranslations() {
    const script = findScript(studyId)
    if (!script || bulkRunning) return
    if (shown.size >= script.sentences.length) { shown.clear(); script.sentences.forEach((_, index) => applyTranslationView(index)); return }
    const run = readRun
    bulkRunning = true; translationAllButton.disabled = true
    try {
      for (let index = 0; index < script.sentences.length; index += 1) {
        if (run !== readRun) return
        const had = Boolean(findScript(studyId)?.translations[index])
        if (!had) setReadStatus(`번역하는 중… ${index + 1} / ${script.sentences.length}`)
        await ensureTranslation(index)
        if (run !== readRun) return
        shown.add(index); applyTranslationView(index)
        if (!had) await new Promise((resolve) => setTimeout(resolve, 250)) // 무료 번역 서비스에 부담을 주지 않도록 간격을 둔다
      }
      setReadStatus('')
      const latest = findScript(studyId)
      if (latest) { await persist({ ...latest, reading: withActivity(latest) }); renderReadMeta() }
    } catch (error) {
      if (run === readRun) setReadStatus(error instanceof Error ? error.message : '번역하지 못했어요.', true)
    } finally { bulkRunning = false; translationAllButton.disabled = false; if (run === readRun) { const latest = findScript(studyId); if (latest) latest.sentences.forEach((_, index) => applyTranslationView(index)) } }
  }

  async function toggleRead(index: number) {
    const script = findScript(studyId)
    if (!script) return
    const set = new Set(script.reading.readIndexes)
    if (set.has(index)) set.delete(index); else set.add(index)
    try { await persist({ ...script, reading: withActivity(script, [...set].sort((a, b) => a - b)) }); renderReadMeta() } catch (error) { setReadStatus(error instanceof Error ? error.message : '저장하지 못했어요.', true) }
  }

  function speakSentence(index: number) {
    const script = findScript(studyId)
    if (!script) return
    if (!ttsSupported) { setReadStatus('이 브라우저는 음성 읽기(TTS)를 지원하지 않아요.', true); return }
    ttsRun += 1
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(script.sentences[index])
    utterance.lang = 'en-US'
    utterance.rate = 0.9
    const voice = pickEnglishVoice()
    if (voice) utterance.voice = voice
    const run = ttsRun
    utterance.onerror = (event) => {
      const code = (event as SpeechSynthesisErrorEvent).error
      if (run === ttsRun && code !== 'canceled' && code !== 'interrupted') setReadStatus('음성을 재생하지 못했어요. 기기의 영어 음성 설정을 확인해 주세요.', true)
    }
    setReadStatus('')
    window.speechSynthesis.speak(utterance)
    void persist({ ...script, reading: withActivity(script) }).then(renderReadMeta).catch(() => { /* 기록 실패는 재생을 막지 않는다 */ })
  }

  function toggleSentenceEditor(index: number) {
    const item = readItems[index]
    const script = findScript(studyId)
    if (!item || !script) return
    if (!item.editor.hidden) { item.editor.hidden = true; return }
    item.editor.replaceChildren()
    const makeField = (label: string, value: string, rows: number) => {
      const wrap = el('label', 'script-field')
      wrap.append(el('span', undefined, label))
      const area = el('textarea'); area.rows = rows; area.value = value
      wrap.append(area)
      item.editor.append(wrap)
      return area
    }
    const translationArea = makeField('번역', script.translations[index] ?? '', 2)
    const message = el('p', 'script-message is-error')
    const buttons = el('div', 'script-form-actions')
    const cancel = el('button', 'script-secondary-button', '닫기'); cancel.type = 'button'
    const save = el('button', 'script-primary-button', '저장'); save.type = 'button'
    cancel.addEventListener('click', () => { item.editor.hidden = true })
    save.addEventListener('click', () => {
      void updateScript(script.id, (current) => ({
        ...current,
        translations: current.translations.map((value, i) => (i === index ? translationArea.value.trim() : value)),
      })).then(() => { item.editor.hidden = true; applyTranslationView(index) }).catch((error) => { message.textContent = error instanceof Error ? error.message : '저장하지 못했어요.' })
    })
    buttons.append(cancel, save)
    item.editor.append(message, buttons)
    item.editor.hidden = false
    translationArea.focus()
  }

  function buildReadItems(script: ScriptRecord) {
    readList.replaceChildren()
    readItems = script.sentences.map((text, index) => {
      const li = el('li', 'script-read-item')
      const head = el('div', 'script-read-head')
      head.append(el('span', 'script-sentence-number', String(index + 1)))
      const body = el('p', 'script-read-text')
      body.textContent = text
      head.append(body)
      const actions = el('div', 'script-read-actions')
      const makeButton = (label: string, action: () => void) => {
        const button = el('button', undefined, label); button.type = 'button'
        button.addEventListener('click', action)
        actions.append(button)
        return button
      }
      makeButton('🔊 듣기', () => speakSentence(index))
      const transButton = makeButton('번역 보기', () => void toggleTranslation(index))
      const readButton = makeButton('읽음 표시', () => void toggleRead(index))
      makeButton('수정', () => toggleSentenceEditor(index))
      const trans = el('p', 'script-read-translation'); trans.hidden = true
      const editor = el('div', 'script-read-editor'); editor.hidden = true
      li.append(head, actions, trans, editor)
      readList.append(li)
      return { li, body, trans, transButton, readButton, editor }
    })
  }

  function openRead(id: string) {
    const script = findScript(id)
    if (!script) return
    studyId = id
    showPanel('read') // readRun 토큰을 올려 이전 화면의 비동기 작업을 무시하게 한다
    readRun += 1
    shown = new Set(); bulkRunning = false; translationAllButton.disabled = false
    buildReadItems(script)
    renderReadMeta()
    translationAllButton.textContent = '번역 모두 보기'
    setReadStatus('')
  }

  async function completeReading() {
    const script = findScript(studyId)
    if (!script) return
    const unread = script.sentences.length - script.reading.readIndexes.length
    if (unread > 0 && !window.confirm(`아직 읽음 표시를 하지 않은 문장이 ${unread}개 있어요. 그래도 독해를 완료할까요?`)) return
    const now = new Date().toISOString()
    const alreadyToday = script.reading.completions.some((value) => localDateKey(value) === localDateKey(now))
    try {
      await persist({ ...script, reading: { status: 'done', lastStudiedAt: now, completions: [...script.reading.completions, now].slice(-200), readIndexes: [] } })
      if (!alreadyToday) hooks.awardXp(READING_XP)
      renderReadMeta()
      setReadStatus(alreadyToday ? '독해 완료로 기록했어요. XP는 같은 스크립트당 하루 한 번만 받아요.' : `독해 완료! +${READING_XP} XP를 받았어요.`)
    } catch (error) { setReadStatus(error instanceof Error ? error.message : '저장하지 못했어요.', true) }
  }

  // ---------- 이벤트 ----------
  function returnFromEdit() {
    const id = editingId
    if (id && findScript(id)) {
      if (editReturn === 'study') { openStudy(id); return }
      if (editReturn === 'read') { openRead(id); return }
    }
    renderList(); showPanel('list')
  }
  backButton.addEventListener('click', () => {
    if (panel === 'list') { hooks.onBack(mode); return }
    if (panel === 'edit') { returnFromEdit(); return }
    renderList(); showPanel('list')
  })
  $('#script-new').addEventListener('click', () => { editReturn = 'list'; openEdit(null) })
  $('#script-export').addEventListener('click', () => exportBackup())
  $('#script-export-one').addEventListener('click', () => { const script = findScript(editingId); if (script) exportBackup(script) })
  $('#script-delete').addEventListener('click', () => { if (editingId) void removeScript(editingId) })
  const importFile = $<HTMLInputElement>('#script-import-file')
  $('#script-import').addEventListener('click', () => importFile.click())
  importFile.addEventListener('change', () => {
    const file = importFile.files?.[0]
    importFile.value = ''
    if (file) void importBackup(file)
  })
  $('#script-split').addEventListener('click', () => {
    if (draft.some((row) => row.text.trim()) && !window.confirm('현재 문장 목록을 원문으로 다시 나눌까요? 직접 고친 문장과 번역은 사라져요.')) return
    runSplit()
  })
  originalInput.addEventListener('input', updateCounts)
  $('#script-add-sentence').addEventListener('click', () => { draft.push({ text: '', translation: '' }); renderSentenceEditor(); editorEl.querySelectorAll('.script-sentence-row')[draft.length - 1]?.querySelector('textarea')?.focus() })
  $('#script-apply-translation').addEventListener('click', applyBulkTranslation)
  $('#script-form').addEventListener('submit', (event) => { event.preventDefault(); void saveForm() })
  $('#script-cancel').addEventListener('click', returnFromEdit)
  playButton.addEventListener('click', () => { if (ttsState === 'paused') speakFrom(Math.max(0, ttsIndex)); else speakFrom(0) })
  pauseButton.addEventListener('click', pauseSpeech)
  stopButton.addEventListener('click', stopSpeech)
  rateSelect.addEventListener('change', () => { if (ttsState === 'playing') speakFrom(Math.max(0, ttsIndex)) })
  hideText.addEventListener('change', () => sentencesEl.classList.toggle('is-hidden-text', hideText.checked))
  $('#script-edit').addEventListener('click', () => { editReturn = 'study'; openEdit(studyId) })
  $('#script-complete').addEventListener('click', () => void completeStudy())
  $('#script-read-edit').addEventListener('click', () => { editReturn = 'read'; openEdit(studyId) })
  $('#script-read-complete').addEventListener('click', () => void completeReading())
  translationAllButton.addEventListener('click', () => void toggleAllTranslations())
  if (ttsSupported) window.speechSynthesis.getVoices() // 일부 브라우저는 음성 목록을 미리 불러와야 한다

  return {
    /** 스크립트 화면으로 들어올 때(관리 목록부터 보여 준다). 청해/독해는 같은 보관함을 쓰고 보여 주는 학습 기록만 다르다. */
    async show(next: ScriptMode = 'manage') {
      mode = next
      const texts: Record<ScriptMode, [string, string]> = {
        manage: ['스크립트 관리', '스크립트를 등록·수정하고, 청해/독해 분류를 정해요. 항목을 누르면 내용을 확인하고 고칠 수 있어요.'],
        listening: ['청해 연습', '청해로 분류된 스크립트를 문장마다 음성으로 들으며 연습해요.'],
        reading: ['독해 연습', '독해로 분류된 스크립트를 문장 단위로 읽어요. 번역은 숨겨 두고, 먼저 읽어 본 뒤 음성과 번역으로 확인해요.'],
      }
      $('#script-list-title').textContent = texts[next][0]
      $('#script-list-sub').textContent = texts[next][1]
      showPanel('list')
      setMessage('')
      listEl.replaceChildren(el('p', 'script-empty', '불러오는 중…'))
      await ensureLoaded()
      renderList()
    },
    stop: stopSpeech,
    /** 홈 타일에 보여 줄 저장 개수를 위해 미리 불러온다. */
    preload: ensureLoaded,
    get element() { return view },
  }
}
