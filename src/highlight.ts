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

/**
 * 예문에서 단어와 그 변화형을 찾는 정규식을 만든다.
 * - 규칙 변화: -s, -es, -ed, -d, -ing (sniff → sniffed, make → making, bury → buried, stop → stopped)
 * - 자주 쓰는 불규칙 변화 (hide → hid, tooth → teeth)
 * - 하이픈 단어는 공백으로 쓴 경우도 찾는다 (fountain-pen → fountain pen)
 */
export function buildHighlightPattern(word: string): RegExp {
  const base = word.trim().toLowerCase()
  const escaped = escapeRegExp(base).replace(/-/g, '[- ]?')
  const forms = [`${escaped}(?:s|es|ed|d|ing)?`]

  if (/[^e]e$/.test(base)) forms.push(`${escapeRegExp(base.slice(0, -1))}ing`) // make → making
  if (/ie$/.test(base)) forms.push(`${escapeRegExp(base.slice(0, -2))}ying`) // die → dying
  if (/[^aeiou]y$/.test(base)) forms.push(`${escapeRegExp(base.slice(0, -1))}(?:ies|ied)`) // bury → buried
  if (/[^aeiou][aeiou][bdglmnprt]$/.test(base)) forms.push(`${escaped}${escapeRegExp(base.slice(-1))}(?:ed|ing)`) // stop → stopped
  for (const irregular of IRREGULAR_FORMS[base] ?? []) forms.push(escapeRegExp(irregular))

  return new RegExp(`\\b(?:${forms.join('|')})\\b`, 'gi')
}
