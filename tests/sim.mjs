import assert from 'node:assert/strict';
import { createGame, wallsPlacedBy } from '../js/engine.js';
import { botStep } from '../js/bot.js';

function runBatch(mode, games, maxTurns = 350) {
  const wins = Array(mode).fill(0);
  let totalTurns = 0;
  let maxObserved = 0;
  let totalWalls = 0;

  for (let g = 0; g < games; g++) {
    let s = createGame(mode);
    let turns = 0;
    while (s.winner < 0 && turns < maxTurns) {
      s = botStep(s);
      turns++;
    }
    assert.ok(s.winner >= 0, `Mode ${mode} game ${g + 1} did not finish within ${maxTurns} turns`);
    wins[s.winner]++;
    totalTurns += turns;
    maxObserved = Math.max(maxObserved, turns);
    for (let p = 0; p < mode; p++) totalWalls += wallsPlacedBy(s, p);
  }

  console.log(
    `Mode ${mode}P (${games} games): all finished | wins=${JSON.stringify(wins)} | avgTurns=${(totalTurns / games).toFixed(1)} | maxTurns=${maxObserved} | avgWalls=${(totalWalls / games).toFixed(1)}`,
  );
}

runBatch(2, 20);
runBatch(4, 10);
runBatch(5, 10);
