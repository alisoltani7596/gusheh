import { describe, it, expect } from "vitest";
import { newGame, applyMove, controllerSeat, chooseBotMove, legalMoves, colorScore, seatScores } from "../public/js/rules.js";
import { chooseSmartMove } from "../public/js/ai.js";
const LEVELS = ["easy", "medium", "hard"];

function rng(seed) { return () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); }

describe("bot", () => {
  it("only ever plays legal moves and finishes 2, 3 and 4 player games", () => {
    for (const players of [2, 3, 4]) {
      const g = newGame(players), rand = rng(players);
      let n = 0;
      while (!g.over) {
        const mv = chooseBotMove(g, LEVELS[n % 3], rand);
        expect(mv).not.toBeNull();
        expect(applyMove(g, controllerSeat(g), mv).ok).toBe(true);
        expect(++n).toBeLessThan(85);
      }
      expect(seatScores(g).length).toBe(players);
    }
  });

  it("returns null when there is no legal move", () => {
    const g = newGame(4);
    g.remaining[0] = [];
    expect(legalMoves(g)).toEqual([]);
    expect(chooseBotMove(g)).toBeNull();
  });

  it("beats a random player most of the time", () => {
    let wins = 0;
    const games = 6;
    for (let s = 1; s <= games; s++) {
      const g = newGame(4), rand = rng(s * 31);
      while (!g.over) {
        // Color 0 is the bot; the others pick a random legal move.
        const mv = g.turn === 0 ? chooseBotMove(g, "medium", rand) : (() => { const ms = legalMoves(g); return ms[Math.floor(rand() * ms.length)]; })();
        applyMove(g, controllerSeat(g), mv);
      }
      const scores = [0, 1, 2, 3].map((c) => colorScore(g, c));
      if (scores[0] === Math.max(...scores)) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(4);
  }, 60000);

  it("levels are ordered: hard beats medium, medium beats easy", () => {
    // One color plays the stronger level against three of the weaker one, rotating seats.
    const play = (g, lvl, rand) => (lvl === "hard" ? chooseSmartMove(g, rand) : chooseBotMove(g, lvl, rand));
    function wins(strong, weak, games) {
      let w = 0;
      for (let s = 0; s < games; s++) {
        const g = newGame(4), me = s % 4, rand = rng(s * 131 + 7);
        while (!g.over) {
          const mv = play(g, g.turn === me ? strong : weak, rand);
          expect(applyMove(g, controllerSeat(g), mv).ok).toBe(true);
        }
        const sc = [0, 1, 2, 3].map((c) => colorScore(g, c));
        if (sc[me] > Math.max(...sc.filter((_, c) => c !== me))) w++;
      }
      return w;
    }
    // Winning a 4-way game by chance is 1 in 4; these demand clearly better.
    expect(wins("medium", "easy", 8)).toBeGreaterThanOrEqual(7);
    expect(wins("hard", "medium", 12)).toBeGreaterThanOrEqual(6); // chance would be 3
  }, 300000);

  it("hard bot handles 2- and 3-player games and returns null with no move", () => {
    for (const players of [2, 3]) {
      const g = newGame(players), rand = rng(players);
      while (!g.over) expect(applyMove(g, controllerSeat(g), chooseSmartMove(g, rand)).ok).toBe(true);
    }
    const g = newGame(4);
    g.remaining[0] = [];
    expect(chooseSmartMove(g)).toBeNull();
  }, 60000);
});
