import { describe, it, expect } from "vitest";
import {
  SIZE, EMPTY, CORNERS, PIECES, PIECE_SIZES, TOTAL_SQUARES, ORIENTS, transformCells, rotateT, flipT,
  placementCells, checkPlacement, anchors, legalCovering, hasAnyMove, newGame, applyMove, controllerSeat,
  seatOfColor, colorsOfSeat, colorScore, seatScores, isFirst, idx,
} from "../public/js/rules.js";

const emptyBoard = () => EMPTY.repeat(SIZE * SIZE);
function put(board, color, cells) {
  const b = board.split("");
  for (const [r, c] of cells) b[idx(r, c)] = String(color);
  return b.join("");
}
const key = (cells) => JSON.stringify([...cells].sort((a, b) => a[0] - b[0] || a[1] - b[1]));
const MONO = PIECES.findIndex((p) => p.length === 1);
const DOMINO = PIECES.findIndex((p) => p.length === 2);
const I5 = PIECES.findIndex((p) => p.length === 5 && new Set(p.map(([r]) => r)).size === 1);

function legalMoves(g) {
  const color = g.turn, first = isFirst(g, color), out = [], seen = new Set();
  for (const [ar, ac] of anchors(g.board, color, first)) {
    for (const piece of g.remaining[color]) {
      for (const t of ORIENTS[piece]) {
        for (const { row, col } of legalCovering(g.board, color, piece, t, ar, ac, first)) {
          const k = [piece, t, row, col].join();
          if (!seen.has(k)) { seen.add(k); out.push({ piece, orient: t, row, col }); }
        }
      }
    }
  }
  return out;
}
function rng(seed) { return () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); }

describe("piece generation", () => {
  it("makes exactly 21 pieces: 1, 1, 2, 5, 12 of sizes 1..5", () => {
    expect(PIECES.length).toBe(21);
    const counts = [1, 2, 3, 4, 5].map((n) => PIECE_SIZES.filter((s) => s === n).length);
    expect(counts).toEqual([1, 1, 2, 5, 12]);
    expect(TOTAL_SQUARES).toBe(89);
  });
  it("has no two pieces that are rotations/reflections of each other", () => {
    const forms = PIECES.map((p) => new Set([0, 1, 2, 3, 4, 5, 6, 7].map((t) => key(transformCells(p, t)))));
    for (let i = 0; i < forms.length; i++)
      for (let j = i + 1; j < forms.length; j++)
        for (const f of forms[i]) expect(forms[j].has(f)).toBe(false);
  });
  it("pieces are connected by edges", () => {
    for (const p of PIECES) {
      const has = new Set(p.map((c) => c.join())), seen = new Set([p[0].join()]), stack = [p[0]];
      while (stack.length) {
        const [r, c] = stack.pop();
        for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const k = [r + dr, c + dc].join();
          if (has.has(k) && !seen.has(k)) { seen.add(k); stack.push([r + dr, c + dc]); }
        }
      }
      expect(seen.size).toBe(p.length);
    }
  });
  it("has 91 distinct fixed orientations in total (1+2+6+19+63)", () => {
    expect(ORIENTS.reduce((s, o) => s + o.length, 0)).toBe(91);
  });
});

describe("rotation and flip", () => {
  it("four rotations or two flips return the original", () => {
    for (const p of PIECES) {
      let t = 0;
      for (let i = 0; i < 4; i++) t = rotateT(t);
      expect(t).toBe(0);
      expect(flipT(flipT(5))).toBe(5);
      expect(key(transformCells(p, 0))).toBe(key(p));
    }
  });
  it("rotating the straight 5 turns it vertical; flipping an L mirrors it", () => {
    expect(key(transformCells(PIECES[I5], 1))).toBe(key([[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]]));
    const L = [[0, 0], [1, 0], [2, 0], [2, 1]];
    expect(key(transformCells(L, 4))).toBe(key([[0, 1], [1, 1], [2, 1], [2, 0]]));
  });
  it("rotation keeps the cell count and normalizes to the top-left", () => {
    for (const p of PIECES) for (let t = 0; t < 8; t++) {
      const s = transformCells(p, t);
      expect(s.length).toBe(p.length);
      expect(Math.min(...s.map((c) => c[0]))).toBe(0);
      expect(Math.min(...s.map((c) => c[1]))).toBe(0);
    }
  });
});

describe("first move", () => {
  it("must cover the color's own corner", () => {
    const b = emptyBoard();
    for (let color = 0; color < 4; color++) {
      const [r, c] = CORNERS[color];
      expect(checkPlacement(b, color, [[r, c]], true)).toBeNull();
      expect(checkPlacement(b, color, [[10, 10]], true)).toBe("start");
      // Another color's corner does not count.
      const [or, oc] = CORNERS[(color + 1) % 4];
      expect(checkPlacement(b, color, [[or, oc]], true)).toBe("start");
    }
  });
  it("rejects pieces off the board", () => {
    expect(checkPlacement(emptyBoard(), 0, placementCells(I5, 0, 0, -1), true)).toBe("bounds");
  });
});

describe("corner and edge rule", () => {
  const b = put(emptyBoard(), 0, [[0, 0]]); // color 0 owns the top-left square
  it("accepts a piece touching own color only at a corner", () => {
    expect(checkPlacement(b, 0, [[1, 1], [1, 2]], false)).toBeNull();
  });
  it("rejects a piece sharing an edge with own color", () => {
    expect(checkPlacement(b, 0, [[1, 1], [1, 0]], false)).toBe("edge");
    expect(checkPlacement(b, 0, [[0, 1]], false)).toBe("edge");
  });
  it("rejects a piece with no corner contact with own color", () => {
    expect(checkPlacement(b, 0, [[5, 5]], false)).toBe("corner");
  });
  it("allows touching other colors by edge", () => {
    const b2 = put(b, 1, [[1, 3]]);
    expect(checkPlacement(b2, 0, [[1, 1], [1, 2]], false)).toBeNull();
  });
  it("rejects overlapping squares", () => {
    const b2 = put(b, 1, [[1, 2]]);
    expect(checkPlacement(b2, 0, [[1, 1], [1, 2]], false)).toBe("occupied");
  });
  it("anchors are the empty diagonal cells that are not edge-adjacent", () => {
    expect(anchors(b, 0, false)).toEqual([[1, 1]]);
    expect(anchors(emptyBoard(), 2, true)).toEqual([[19, 19]]);
  });
});

describe("applyMove (server validation)", () => {
  it("applies a legal first move and passes the turn to the next color", () => {
    const g = newGame(4);
    expect(applyMove(g, 0, { piece: MONO, orient: 0, row: 0, col: 0 })).toEqual({ ok: true });
    expect(g.turn).toBe(1);
    expect(g.board[0]).toBe("0");
    expect(g.remaining[0]).not.toContain(MONO);
  });
  it("rejects moves out of turn, reused pieces, and junk input", () => {
    const g = newGame(4);
    expect(applyMove(g, 1, { piece: MONO, orient: 0, row: 0, col: 19 }).error).toBe("not-your-turn");
    expect(applyMove(g, 0, { piece: "x", orient: 0, row: 0, col: 0 }).error).toBe("bad-move");
    expect(applyMove(g, 0, { piece: 99, orient: 0, row: 0, col: 0 }).error).toBe("bad-move");
    expect(applyMove(g, 0, { piece: MONO, orient: 0, row: 5, col: 5 }).error).toBe("start");
    applyMove(g, 0, { piece: MONO, orient: 0, row: 0, col: 0 });
    for (const s of [1, 2, 3]) applyMove(g, s, { piece: MONO, orient: 0, row: CORNERS[s][0], col: CORNERS[s][1] });
    expect(applyMove(g, 0, { piece: MONO, orient: 0, row: 1, col: 1 }).error).toBe("used");
    expect(g.moveNo).toBe(4);
  });
});

describe("seats", () => {
  it("2 players control two colors each; 3 players share the fourth", () => {
    expect(colorsOfSeat(2, 0)).toEqual([0, 2]);
    expect(colorsOfSeat(2, 1)).toEqual([1, 3]);
    expect(seatOfColor(3, 3)).toBe(-1);
    expect(colorsOfSeat(3, 2)).toEqual([2]);
  });
  it("the shared color rotates between the three players", () => {
    const g = newGame(3);
    const who = [];
    for (let i = 0; i < 16 && !g.over; i++) {
      if (g.turn === 3) who.push(controllerSeat(g));
      const mv = legalMoves(g)[0];
      expect(applyMove(g, controllerSeat(g), mv).ok).toBe(true);
    }
    expect(who.slice(0, 4)).toEqual([0, 1, 2, 0]);
  });
});

describe("scoring", () => {
  it("counts minus one per square left", () => {
    const g = newGame(4);
    expect(colorScore(g, 0)).toBe(-89);
    applyMove(g, 0, { piece: I5, orient: 0, row: 0, col: 0 });
    expect(colorScore(g, 0)).toBe(-84);
  });
  it("+15 for placing everything, +5 more if the last piece was the single square", () => {
    const g = newGame(4);
    g.remaining[0] = [];
    g.lastPiece[0] = DOMINO;
    expect(colorScore(g, 0)).toBe(15);
    g.lastPiece[0] = MONO;
    expect(colorScore(g, 0)).toBe(20);
  });
  it("2-player scores add both colors; 3-player shared color is not scored", () => {
    const g2 = newGame(2);
    g2.remaining[0] = [MONO]; g2.remaining[2] = [DOMINO];
    expect(seatScores(g2)[0]).toBe(-3);
    const g3 = newGame(3);
    g3.remaining[3] = [];
    expect(seatScores(g3)).toEqual([-89, -89, -89]);
  });
});

describe("no moves left", () => {
  it("detects a color boxed in with no legal placement", () => {
    // Color 0 owns (0,0); (1,1) is filled by color 1, so color 0 has no anchor.
    let b = put(emptyBoard(), 0, [[0, 0]]);
    b = put(b, 1, [[1, 1]]);
    expect(hasAnyMove(b, 0, [MONO, I5], false)).toBe(false);
    expect(hasAnyMove(b, 0, [MONO, I5], false)).toBe(false);
  });
  it("a color with an empty hand has no move", () => {
    expect(hasAnyMove(put(emptyBoard(), 0, [[0, 0]]), 0, [], false)).toBe(false);
  });
  it("a blocked start corner means no first move", () => {
    expect(hasAnyMove(put(emptyBoard(), 1, [[0, 0]]), 0, [MONO], true)).toBe(false);
  });
  it("skips colors that cannot move and ends the game when nobody can", () => {
    const g = newGame(4);
    // Boxed-in color 1: its corner is taken by color 0's square.
    g.board = put(g.board, 2, [[0, 19]]);
    applyMove(g, 0, { piece: MONO, orient: 0, row: 0, col: 0 });
    expect(g.done[1]).toBe(true);
    expect(g.turn).toBe(2);
  });
  it("random full games always end, with consistent scores", () => {
    for (const players of [2, 3, 4]) {
      for (let seed = 1; seed <= 3; seed++) {
        const g = newGame(players), rand = rng(seed * 7 + players);
        let moves = 0;
        while (!g.over) {
          const ms = legalMoves(g);
          expect(ms.length).toBeGreaterThan(0); // the current color always has a move
          const mv = ms[Math.floor(rand() * ms.length)];
          expect(applyMove(g, controllerSeat(g), mv).ok).toBe(true);
          moves++;
          expect(moves).toBeLessThan(85);
        }
        expect(g.done.every(Boolean)).toBe(true);
        const squares = [...g.board].filter((ch) => ch !== EMPTY).length;
        const left = g.remaining.flat().reduce((s, p) => s + PIECE_SIZES[p], 0);
        expect(squares + left).toBe(4 * 89);
        expect(seatScores(g).length).toBe(players);
      }
    }
  });
});
