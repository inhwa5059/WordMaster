const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// 자주 쓰는 불규칙 변화. 단어 목록에 없는 단어는 규칙 변화만 찾는다.
const IRREGULAR_FORMS: Record<string, string[]> = {
  become: ['became'], begin: ['began', 'begun'], break: ['broke', 'broken'], bring: ['brought'], build: ['built'], buy: ['bought'],
  catch: ['caught'], child: ['children'], choose: ['chose', 'chosen'], come: ['came'], dig: ['dug'], do: ['did', 'done'],
  draw: ['drew', 'drawn'], drink: ['drank', 'drunk'], drive: ['drove', 'driven'], eat: ['ate', 'eaten'], fall: ['fell', 'fallen'],
  feel: ['felt'], fight: ['fought'], find: ['found'], fly: ['flew', 'flown'], foot: ['feet'], forget: ['forgot', 'forgotten'],
  get: ['got', 'gotten'], give: ['gave', 'given'], go: ['went', 'gone'], grow: ['grew', 'grown'], have: ['had'], hear: ['heard'],
  hide: ['hid', 'hidden'], hold: ['held'], keep: ['kept'], know: ['knew', 'known'], lead: ['led'], leave: ['left'], lend: ['lent'],
  lose: ['lost'], make: ['made'], man: ['men'], mean: ['meant'], meet: ['met'], mouse: ['mice'], pay: ['paid'],
  ride: ['rode', 'ridden'], ring: ['rang', 'rung'], rise: ['rose', 'risen'], run: ['ran'], say: ['said'], see: ['saw', 'seen'],
  sell: ['sold'], send: ['sent'], shine: ['shone'], shoot: ['shot'], sing: ['sang', 'sung'], sit: ['sat'], sleep: ['slept'],
  speak: ['spoke', 'spoken'], spend: ['spent'], stand: ['stood'], steal: ['stole', 'stolen'], swim: ['swam', 'swum'],
  take: ['took', 'taken'], teach: ['taught'], tell: ['told'], think: ['thought'], throw: ['threw', 'thrown'], tooth: ['teeth'],
  understand: ['understood'], wake: ['woke', 'woken'], wear: ['wore', 'worn'], win: ['won'], woman: ['women'], write: ['wrote', 'written'],
}

/** 단어 하나의 변화형(정규식 조각) 목록: 규칙 변화 + 자주 쓰는 불규칙 변화 */
function wordForms(word: string): string[] {
  const base = word.toLowerCase()
  const escaped = escapeRegExp(base).replace(/-/g, '[- ]?')
  const forms = [`${escaped}(?:s|es|ed|d|ing)?`]

  if (/[^e]e$/.test(base)) forms.push(`${escapeRegExp(base.slice(0, -1))}ing`) // make → making
  if (/ie$/.test(base)) forms.push(`${escapeRegExp(base.slice(0, -2))}ying`) // die → dying
  if (/[^aeiou]y$/.test(base)) forms.push(`${escapeRegExp(base.slice(0, -1))}(?:ies|ied)`) // bury → buried
  if (/[^aeiou][aeiou][bdglmnprt]$/.test(base)) forms.push(`${escaped}${escapeRegExp(base.slice(-1))}(?:ed|ing)`) // stop → stopped
  for (const irregular of IRREGULAR_FORMS[base] ?? []) forms.push(escapeRegExp(irregular))
  return forms
}

const BE_FORMS = ['be', 'am', 'is', 'are', 'was', 'were', 'been', 'being']
const POSSESSIVE = "(?:my|your|his|her|its|our|their|one's)"
const GAP = "[\\w'’,-]+(?:\\s+[\\w'’,-]+){0,3}" // … : 1~4 단어

/**
 * 숙어(여러 단어) 표기를 정규식으로 바꾼다.
 * - `come[be] from` → come 또는 be, `turn on[off]` → on 또는 off
 * - `all day (long)` → (long) 은 있어도 되고 없어도 됨
 * - `have … in common` → … 자리에 1~4단어
 * - `one's` → my/your/his/…,  `be going to-V` 의 `-V` 는 무시
 * - 첫 단어는 활용형을 허용한다 (look for → looking for, be good at → is good at)
 */
function phraseSource(base: string): string {
  const tokens = base.replace(/\s*-v$/, '').split(/\s+/).filter(Boolean)
  const firstForms = (alt: string) => (alt === 'be' ? BE_FORMS : alt.length >= 3 ? wordForms(alt) : [escapeRegExp(alt)])
  let source = ''
  tokens.forEach((token, index) => {
    let piece: string
    let optional = false
    const group = token.match(/^([^[\]]*)\[([^\]]*)\]$/)
    if (token === '…' || token === '...') piece = GAP
    else if (/^\(.*\)$/.test(token)) { piece = escapeRegExp(token.slice(1, -1)); optional = true }
    else if (token === "one's") piece = POSSESSIVE
    else if (group) piece = `(?:${[group[1], group[2]].filter(Boolean).map((alt) => (index === 0 ? firstForms(alt).join('|') : escapeRegExp(alt))).join('|')})`
    else piece = index === 0 ? `(?:${firstForms(token).join('|')})` : escapeRegExp(token)
    source += index === 0 ? piece : optional ? `(?:\\s+${piece})?` : `\\s+${piece}`
  })
  return source
}

/**
 * 예문에서 단어와 그 변화형을 찾는 정규식을 만든다.
 * - 규칙 변화: -s, -es, -ed, -d, -ing (sniff → sniffed, make → making, bury → buried, stop → stopped)
 * - 자주 쓰는 불규칙 변화 (hide → hid, tooth → teeth)
 * - 하이픈 단어는 공백으로 쓴 경우도 찾는다 (fountain-pen → fountain pen)
 * - 숙어(공백·[ ]·( )·… 가 들어간 표기)는 phraseSource 규칙으로 찾는다
 */
export function buildHighlightPattern(word: string): RegExp {
  const base = word.trim().toLowerCase()
  const source = /[\s[(…]|\.\.\./.test(base) ? phraseSource(base) : wordForms(base).join('|')
  return new RegExp(`\\b(?:${source})\\b`, 'gi')
}
