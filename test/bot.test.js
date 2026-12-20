import { describe, it, expect } from "vitest";
import { newGame, applyMove, controllerSeat, chooseBotMove, legalMoves, colorScore, seatScores, BOT_LEVELS } from "../public/js/rules.js";

function rng(seed) { return () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); }

describe("bot", () => {
  it("only ever plays legal moves and finishes 2, 3 and 4 player games", () => {
    for (const players of [2, 3, 4]) {
      const g = newGame(players), rand = rng(players);
      let n = 0;
      while (!g.over) {
        const mv = chooseBotMove(g, BOT_LEVELS[n % 3], rand);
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

  it("levels are ordered: hard beats medium beats easy over several games", () => {
    // Colors 0+2 play one level, 1+3 another; count which side scores more.
    function match(a, b, games) {
      let wa = 0;
      for (let s = 1; s <= games; s++) {
        const g = newGame(4), rand = rng(s * 97 + a.length);
        while (!g.over) applyMove(g, controllerSeat(g), chooseBotMove(g, g.turn % 2 ? b : a, rand));
        const sa = colorScore(g, 0) + colorScore(g, 2), sb = colorScore(g, 1) + colorScore(g, 3);
        if (sa > sb) wa++;
      }
      return wa;
    }
    expect(match("medium", "easy", 6)).toBeGreaterThanOrEqual(5);
    expect(match("hard", "medium", 6)).toBeGreaterThanOrEqual(4);
  }, 120000);
});
