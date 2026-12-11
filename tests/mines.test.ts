import assert from 'node:assert/strict'
import test from 'node:test'
import { MINES_LEVELS, chordCell, flagsPlaced, neighborsOf, newMinesGame, openCell, toggleFlag } from '../src/mines.ts'

test('first click is always safe and opens a blank area', () => {
  for (const level of ['easy', 'normal', 'hard'] as const) {
    for (let round = 0; round < 100; round += 1) {
      const game = newMinesGame(level)
      const first = Math.floor(Math.random() * game.cells.length)
      openCell(game, first)
      assert.notEqual(game.status, 'lost')
      assert.equal(game.cells.filter((cell) => cell.mine).length, MINES_LEVELS[level].mines)
      assert.ok(game.cells[first].open && game.cells[first].near === 0)
      game.cells.forEach((cell, index) => assert.equal(cell.near, neighborsOf(game, index).filter((n) => game.cells[n].mine).length))
    }
  }
})

test('neighbors respect the board edges', () => {
  const game = newMinesGame('easy')
  assert.equal(neighborsOf(game, 0).length, 3)
  assert.equal(neighborsOf(game, 4).length, 5)
  assert.equal(neighborsOf(game, 40).length, 8)
})

test('flags block opening and can be toggled', () => {
  const game = newMinesGame('easy')
  assert.ok(toggleFlag(game, 5))
  assert.equal(openCell(game, 5), false)
  assert.equal(game.status, 'ready')
  assert.ok(toggleFlag(game, 5))
  assert.equal(flagsPlaced(game), 0)
})

test('opening a mine loses and reveals every mine', () => {
  const game = newMinesGame('easy')
  openCell(game, 0)
  const mine = game.cells.findIndex((cell) => cell.mine)
  openCell(game, mine)
  assert.equal(game.status, 'lost')
  assert.equal(game.exploded, mine)
  assert.ok(game.cells.filter((cell) => cell.mine).every((cell) => cell.open))
  assert.equal(openCell(game, 1), false)
})

test('opening every safe cell wins and flags the mines', () => {
  const game = newMinesGame('hard')
  openCell(game, 0)
  for (let index = 0; index < game.cells.length && game.status === 'playing'; index += 1) if (!game.cells[index].mine) openCell(game, index)
  assert.equal(game.status, 'won')
  assert.equal(game.opened, game.cells.length - game.mines)
  assert.ok(game.cells.filter((cell) => cell.mine).every((cell) => cell.flag))
})

test('chord opens neighbours only when the flag count matches', () => {
  const game = newMinesGame('easy')
  openCell(game, 0, () => 0.5)
  const index = game.cells.findIndex((cell) => cell.open && cell.near > 0)
  assert.ok(index >= 0)
  assert.equal(chordCell(game, index), false)
  for (const n of neighborsOf(game, index)) if (game.cells[n].mine) toggleFlag(game, n)
  chordCell(game, index)
  assert.notEqual(game.status, 'lost')
})
