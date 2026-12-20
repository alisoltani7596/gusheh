// Gusheh rules engine. Shared by the server (authoritative) and the browser (previews).
// Pure functions over plain data so it can be tested and serialized easily.

export const SIZE = 20;
export const COLORS = 4;
export const EMPTY = ".";
// Start corner of each color, in turn order (clockwise from top-left).
export const CORNERS = [[0, 0], [0, SIZE - 1], [SIZE - 1, SIZE - 1], [SIZE - 1, 0]];

const EDGES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAGS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

function norm(cells) {
  let mr = Infinity, mc = Infinity;
  for (const [r, c] of cells) { if (r < mr) mr = r; if (c < mc) mc = c; }
  return cells.map(([r, c]) => [r - mr, c - mc]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}
const keyOf = (cells) => cells.map((p) => p.join(",")).join(" ");
const parseKey = (k) => k.split(" ").map((p) => p.split(",").map(Number));

// t in 0..7: low 2 bits = number of 90° clockwise turns, t >= 4 = mirrored first.
export function transformCells(cells, t) {
  const flip = t >= 4, rot = t & 3;
  let out = cells.map(([r, c]) => [r, flip ? -c : c]);
  for (let i = 0; i < rot; i++) out = out.map(([r, c]) => [c, -r]);
  return norm(out);
}
export const rotateT = (t) => (t & 4) | ((t + 1) & 3);
export const flipT = (t) => t ^ 4;

function canonicalKey(cells) {
  let best = null;
  for (let t = 0; t < 8; t++) {
    const k = keyOf(transformCells(cells, t));
    if (best === null || k < best) best = k;
  }
  return best;
}

// All free polyominoes of size 1..5, grown cell by cell and deduplicated under rotation/reflection.
export function generatePieces(maxSize = 5) {
  const out = [];
  let level = [[[0, 0]]];
  out.push(...level);
  for (let n = 2; n <= maxSize; n++) {
    const seen = new Set();
    for (const shape of level) {
      const has = new Set(shape.map((p) => p.join(",")));
      for (const [r, c] of shape) {
        for (const [dr, dc] of EDGES) {
          const nr = r + dr, nc = c + dc;
          if (has.has(nr + "," + nc)) continue;
          seen.add(canonicalKey([...shape, [nr, nc]]));
        }
      }
    }
    level = [...seen].sort().map(parseKey);
    out.push(...level);
  }
  return out;
}

export const PIECES = generatePieces();
export const PIECE_SIZES = PIECES.map((p) => p.length);
export const TOTAL_SQUARES = PIECE_SIZES.reduce((a, b) => a + b, 0);
// Distinct orientations of each piece (as t values), so move search skips duplicates.
export const ORIENTS = PIECES.map((p) => {
  const seen = new Set(), ts = [];
  for (let t = 0; t < 8; t++) {
    const k = keyOf(transformCells(p, t));
    if (!seen.has(k)) { seen.add(k); ts.push(t); }
  }
  return ts;
});

export const idx = (r, c) => r * SIZE + c;
export const inBounds = (r, c) => r >= 0 && c >= 0 && r < SIZE && c < SIZE;

export function placementCells(piece, t, row, col) {
  return transformCells(PIECES[piece], t).map(([r, c]) => [r + row, c + col]);
}

// Returns null when legal, otherwise an error code:
// bounds | occupied | edge (touches own color side-by-side) | start (first piece misses the corner) | corner (no corner touch)
export function checkPlacement(board, color, cells, first) {
  const own = String(color);
  for (const [r, c] of cells) {
    if (!inBounds(r, c)) return "bounds";
    if (board[idx(r, c)] !== EMPTY) return "occupied";
  }
  let touchesCorner = false, coversStart = false;
  const [sr, sc] = CORNERS[color];
  for (const [r, c] of cells) {
    for (const [dr, dc] of EDGES) {
      const nr = r + dr, nc = c + dc;
      if (inBounds(nr, nc) && board[idx(nr, nc)] === own) return "edge";
    }
    for (const [dr, dc] of DIAGS) {
      const nr = r + dr, nc = c + dc;
      if (inBounds(nr, nc) && board[idx(nr, nc)] === own) touchesCorner = true;
    }
    if (r === sr && c === sc) coversStart = true;
  }
  if (first) return coversStart ? null : "start";
  return touchesCorner ? null : "corner";
}

// Empty cells where a new piece of this color could start: every legal move covers one of them.
export function anchors(board, color, first) {
  if (first) {
    const [r, c] = CORNERS[color];
    return board[idx(r, c)] === EMPTY ? [[r, c]] : [];
  }
  const own = String(color), out = [];
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (board[idx(r, c)] !== EMPTY) continue;
      let edge = false, diag = false;
      for (const [dr, dc] of EDGES) {
        const nr = r + dr, nc = c + dc;
        if (inBounds(nr, nc) && board[idx(nr, nc)] === own) { edge = true; break; }
      }
      if (edge) continue;
      for (const [dr, dc] of DIAGS) {
        const nr = r + dr, nc = c + dc;
        if (inBounds(nr, nc) && board[idx(nr, nc)] === own) { diag = true; break; }
      }
      if (diag) out.push([r, c]);
    }
  }
  return out;
}

// All legal {row, col} offsets for piece/orientation t that cover cell (ar, ac).
export function legalCovering(board, color, piece, t, ar, ac, first) {
  const shape = transformCells(PIECES[piece], t), out = [];
  for (const [dr, dc] of shape) {
    const row = ar - dr, col = ac - dc;
    const cells = shape.map(([r, c]) => [r + row, c + col]);
    if (checkPlacement(board, color, cells, first) === null) out.push({ row, col });
  }
  return out;
}

export function hasAnyMove(board, color, remaining, first) {
  const anc = anchors(board, color, first);
  if (!anc.length) return false;
  for (const piece of remaining) {
    for (const t of ORIENTS[piece]) {
      for (const [ar, ac] of anc) {
        if (legalCovering(board, color, piece, t, ar, ac, first).length) return true;
      }
    }
  }
  return false;
}

// ---- Seats and colors ----
// 4 players: one color each. 2 players: seat 0 has colors 0+2, seat 1 has 1+3.
// 3 players: colors 0..2 are owned; color 3 is shared (-1), moved by players in rotation, never scored.
export function seatOfColor(playerCount, color) {
  if (playerCount === 4) return color;
  if (playerCount === 2) return color % 2;
  return color < 3 ? color : -1;
}
export function colorsOfSeat(playerCount, seat) {
  const out = [];
  for (let c = 0; c < COLORS; c++) if (seatOfColor(playerCount, c) === seat) out.push(c);
  return out;
}

// ---- Game state ----
export function newGame(playerCount) {
  if (![2, 3, 4].includes(playerCount)) throw new Error("bad player count");
  return {
    playerCount,
    board: EMPTY.repeat(SIZE * SIZE),
    remaining: [0, 1, 2, 3].map(() => PIECES.map((_, i) => i)),
    done: [false, false, false, false],
    lastPiece: [null, null, null, null],
    turn: 0,
    moveNo: 0,
    sharedCount: 0,
    lastMove: null,
    over: false,
    log: [],
  };
}

export const isFirst = (g, color) => g.remaining[color].length === PIECES.length;

export function controllerSeat(g) {
  const s = seatOfColor(g.playerCount, g.turn);
  return s >= 0 ? s : g.sharedCount % 3;
}

// Validates and applies a move. Returns {ok:true} or {error:code}. Mutates g on success only.
export function applyMove(g, seat, mv) {
  if (g.over) return { error: "over" };
  if (controllerSeat(g) !== seat) return { error: "not-your-turn" };
  const { piece, orient, row, col } = mv || {};
  if (![piece, orient, row, col].every(Number.isInteger)) return { error: "bad-move" };
  if (orient < 0 || orient > 7 || piece < 0 || piece >= PIECES.length) return { error: "bad-move" };
  const color = g.turn;
  if (!g.remaining[color].includes(piece)) return { error: "used" };
  const cells = placementCells(piece, orient, row, col);
  const err = checkPlacement(g.board, color, cells, isFirst(g, color));
  if (err) return { error: err };

  const b = g.board.split("");
  for (const [r, c] of cells) b[idx(r, c)] = String(color);
  g.board = b.join("");
  g.remaining[color] = g.remaining[color].filter((p) => p !== piece);
  g.lastPiece[color] = piece;
  g.lastMove = { color, piece, cells, seat, moveNo: g.moveNo };
  if (seatOfColor(g.playerCount, color) === -1) g.sharedCount++;
  g.moveNo++;
  advance(g);
  return { ok: true };
}

// Moves the turn to the next color that still has a legal move; colors with none are out for good
// (the board only fills up, so a color that cannot move never can again).
export function advance(g) {
  for (let i = 1; i <= COLORS; i++) {
    const c = (g.turn + i) % COLORS;
    if (g.done[c]) continue;
    if (hasAnyMove(g.board, c, g.remaining[c], isFirst(g, c))) { g.turn = c; return; }
    g.done[c] = true;
    g.log.push({ type: "out", color: c, moveNo: g.moveNo });
  }
  g.over = true;
}

export function colorScore(g, color) {
  const rem = g.remaining[color];
  if (rem.length === 0) return 15 + (PIECE_SIZES[g.lastPiece[color]] === 1 ? 5 : 0);
  return -rem.reduce((s, p) => s + PIECE_SIZES[p], 0);
}

export function seatScores(g) {
  const out = [];
  for (let s = 0; s < g.playerCount; s++) {
    out.push(colorsOfSeat(g.playerCount, s).reduce((sum, c) => sum + colorScore(g, c), 0));
  }
  return out;
}

// ---- Bot ----
// Every distinct legal move for the color whose turn it is.
export function legalMoves(g) {
  const color = g.turn, first = isFirst(g, color), out = [], seen = new Set();
  const anc = anchors(g.board, color, first);
  for (const piece of g.remaining[color]) {
    for (const t of ORIENTS[piece]) {
      for (const [ar, ac] of anc) {
        for (const { row, col } of legalCovering(g.board, color, piece, t, ar, ac, first)) {
          const k = piece + ":" + t + ":" + row + ":" + col;
          if (!seen.has(k)) { seen.add(k); out.push({ piece, orient: t, row, col }); }
        }
      }
    }
  }
  return out;
}

export const BOT_LEVELS = ["easy", "medium", "hard"];

// Bot strength levels:
//  easy   – mostly random legal moves, with a mild taste for bigger pieces
//  medium – greedy: big pieces, keep its own corners open, a fair amount of randomness
//  hard   – also counts how many corners it takes away from the others, plays awkward
//           pieces early, and barely randomizes
export function chooseBotMove(g, level = "medium", rand = Math.random) {
  if (typeof level === "function") { rand = level; level = "medium"; } // old call style
  const color = g.turn;
  const moves = legalMoves(g);
  if (!moves.length) return null;

  if (level === "easy") {
    if (rand() < 0.35) {
      const big = Math.max(...moves.map((m) => PIECE_SIZES[m.piece]));
      const pool = moves.filter((m) => PIECE_SIZES[m.piece] === big);
      return pool[Math.floor(rand() * pool.length)];
    }
    return moves[Math.floor(rand() * moves.length)];
  }

  const hard = level === "hard";
  const others = [0, 1, 2, 3].filter((c) => c !== color && !g.done[c]);
  const otherAnchors = new Set();
  const otherCount = {};
  for (const c of others) {
    const a = anchors(g.board, c, isFirst(g, c));
    otherCount[c] = a.length;
    for (const [r, cc] of a) otherAnchors.add(idx(r, cc));
  }
  const placed = PIECES.length - g.remaining[color].length;
  const mid = (SIZE - 1) / 2;
  let best = null, bestScore = -Infinity;
  for (const mv of moves) {
    const cells = placementCells(mv.piece, mv.orient, mv.row, mv.col);
    const b = g.board.split("");
    for (const [r, c] of cells) b[idx(r, c)] = String(color);
    const after = b.join("");
    const size = PIECE_SIZES[mv.piece];
    let score = size * (hard ? 5 : 4);
    score += anchors(after, color, false).length * (hard ? 1.5 : 1);
    let blocked = 0;
    for (const [r, c] of cells) if (otherAnchors.has(idx(r, c))) blocked++;
    score += blocked * (hard ? 2.5 : 1.5);
    if (hard) {
      // Corners the other colors lose because of this move (covered or now unusable).
      for (const c of others) score += (otherCount[c] - anchors(after, c, isFirst(g, c)).length) * 0.8;
      // Pieces with many orientations are flexible: play the stiff ones while there is room.
      score += (8 - ORIENTS[mv.piece].length) * 0.15 * (placed < 10 ? 1 : 0);
    }
    if (placed < 5) {
      const cr = cells.reduce((s, x) => s + x[0], 0) / cells.length, cc = cells.reduce((s, x) => s + x[1], 0) / cells.length;
      score -= (Math.abs(cr - mid) + Math.abs(cc - mid)) * 0.6;
    }
    score += rand() * (hard ? 0.3 : 3);
    if (score > bestScore) { bestScore = score; best = mv; }
  }
  return best;
}
