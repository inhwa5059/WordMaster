// 지뢰찾기: 화면과 무관한 규칙만 둔다. 함수들은 전달받은 게임 객체를 직접 바꾼다.

export type MinesLevel = 'easy' | 'normal' | 'hard'
export const MINES_LEVELS: Record<MinesLevel, { label: string; cols: number; rows: number; mines: number }> = {
  easy: { label: '쉬움', cols: 9, rows: 9, mines: 10 },
  normal: { label: '보통', cols: 12, rows: 12, mines: 24 },
  hard: { label: '어려움', cols: 16, rows: 16, mines: 40 },
}

export type MinesCell = { mine: boolean; open: boolean; flag: boolean; near: number }
export type MinesStatus = 'ready' | 'playing' | 'won' | 'lost'
export type MinesGame = {
  level: MinesLevel
  cols: number
  rows: number
  mines: number
  cells: MinesCell[]
  status: MinesStatus
  opened: number
  exploded: number | null
}
export type Rng = () => number

export function newMinesGame(level: MinesLevel): MinesGame {
  const { cols, rows, mines } = MINES_LEVELS[level]
  return { level, cols, rows, mines, cells: Array.from({ length: cols * rows }, () => ({ mine: false, open: false, flag: false, near: 0 })), status: 'ready', opened: 0, exploded: null }
}

export function neighborsOf(game: MinesGame, index: number): number[] {
  const row = Math.floor(index / game.cols)
  const col = index % game.cols
  const result: number[] = []
  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      if (dr === 0 && dc === 0) continue
      const r = row + dr
      const c = col + dc
      if (r >= 0 && r < game.rows && c >= 0 && c < game.cols) result.push(r * game.cols + c)
    }
  }
  return result
}

/** 첫 칸과 그 주변 칸에는 지뢰를 두지 않는다(첫 클릭이 항상 빈 칸이 되도록). */
function placeMines(game: MinesGame, safeIndex: number, rng: Rng) {
  const blocked = new Set([safeIndex, ...neighborsOf(game, safeIndex)])
  const candidates = game.cells.map((_, index) => index).filter((index) => !blocked.has(index))
  // 후보가 모자라면(아주 작은 판) 첫 칸만 피한다.
  const pool = candidates.length >= game.mines ? candidates : game.cells.map((_, index) => index).filter((index) => index !== safeIndex)
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]]
  }
  for (const index of pool.slice(0, game.mines)) game.cells[index].mine = true
  game.cells.forEach((cell, index) => { cell.near = neighborsOf(game, index).filter((neighbor) => game.cells[neighbor].mine).length })
}

export function flagsPlaced(game: MinesGame): number {
  return game.cells.filter((cell) => cell.flag).length
}

export function toggleFlag(game: MinesGame, index: number): boolean {
  const cell = game.cells[index]
  if (!cell || cell.open || game.status === 'won' || game.status === 'lost') return false
  cell.flag = !cell.flag
  return true
}

function finishIfWon(game: MinesGame) {
  if (game.status === 'playing' && game.opened === game.cells.length - game.mines) {
    game.status = 'won'
    game.cells.forEach((cell) => { if (cell.mine) cell.flag = true })
  }
}

function lose(game: MinesGame, index: number) {
  game.status = 'lost'
  game.exploded = index
  game.cells.forEach((cell) => { if (cell.mine && !cell.flag) cell.open = true })
}

/** 칸을 연다. 숫자 0이면 주변을 연쇄로 연다. 게임 상태가 바뀌었으면 true. */
export function openCell(game: MinesGame, index: number, rng: Rng = Math.random): boolean {
  const first = game.cells[index]
  if (!first || first.open || first.flag || game.status === 'won' || game.status === 'lost') return false
  if (game.status === 'ready') {
    placeMines(game, index, rng)
    game.status = 'playing'
  }
  if (first.mine) { lose(game, index); return true }
  const stack = [index]
  while (stack.length) {
    const current = stack.pop() as number
    const cell = game.cells[current]
    if (cell.open || cell.flag) continue
    cell.open = true
    game.opened += 1
    if (cell.near === 0) stack.push(...neighborsOf(game, current).filter((neighbor) => !game.cells[neighbor].open && !game.cells[neighbor].flag))
  }
  finishIfWon(game)
  return true
}

/** 열린 숫자 칸 주변의 깃발 수가 숫자와 같으면 나머지 주변 칸을 한꺼번에 연다. */
export function chordCell(game: MinesGame, index: number, rng: Rng = Math.random): boolean {
  const cell = game.cells[index]
  if (!cell || !cell.open || cell.near === 0 || game.status !== 'playing') return false
  const around = neighborsOf(game, index)
  if (around.filter((neighbor) => game.cells[neighbor].flag).length !== cell.near) return false
  let changed = false
  for (const neighbor of around) {
    if (game.status !== 'playing') break
    if (!game.cells[neighbor].flag && !game.cells[neighbor].open) changed = openCell(game, neighbor, rng) || changed
  }
  return changed
}
