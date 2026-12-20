// Strong bot for "hard" level. Runs in the browser (a Web Worker), not on the server,
// because it does far more work than the server's per-request CPU budget allows.
//
// Idea: score each candidate move by size, by how much space and how many usable corners it
// leaves for us, and by how much it takes away from the others. The best candidates are then
// checked one round deeper: each other color answers with its own greedy move, and we look at
// the position that leaves us in.
import { PIECES, ORIENTS, PIECE_SIZES, SIZE, CORNERS, transformCells } from "./rules.js";

const N = SIZE, NN = N * N;
const EMPTY = -1;

// Orientation cell lists as [dr, dc] pairs, flattened per piece.
const SHAPES = PIECES.map((p, i) => ORIENTS[i].map((t) => ({ t, cells: transformCells(p, t) })));
// Pieces with few orientations are harder to fit later: worth playing early.
const STIFF = PIECES.map((_, i) => 8 - ORIENTS[i].length);

function boardFrom(str) {
  const b = new Int8Array(NN);
  for (let i = 0; i < NN; i++) b[i] = str[i] === "." ? EMPTY : str.charCodeAt(i) - 48;
  return b;
}

// forbidden[i] = 1 if color can never use cell i (occupied, or side-touching its own color).
function forbiddenFor(b, color, out) {
  for (let i = 0; i < NN; i++) {
    if (b[i] !== EMPTY) { out[i] = 1; continue; }
    const r = (i / N) | 0, c = i - r * N;
    out[i] = (r > 0 && b[i - N] === color) || (r < N - 1 && b[i + N] === color) ||
             (c > 0 && b[i - 1] === color) || (c < N - 1 && b[i + 1] === color) ? 1 : 0;
  }
  return out;
}

function anchorsFor(b, color, first, forb) {
  if (first) {
    const [r, c] = CORNERS[color];
    return b[r * N + c] === EMPTY ? [r * N + c] : [];
  }
  const out = [];
  for (let i = 0; i < NN; i++) {
    if (forb[i]) continue;
    const r = (i / N) | 0, c = i - r * N;
    if ((r > 0 && c > 0 && b[i - N - 1] === color) || (r > 0 && c < N - 1 && b[i - N + 1] === color) ||
        (r < N - 1 && c > 0 && b[i + N - 1] === color) || (r < N - 1 && c < N - 1 && b[i + N + 1] === color)) out.push(i);
  }
  return out;
}

// All legal moves. Covering an anchor with no forbidden cell is exactly the legality rule.
function genMoves(b, color, remaining, first, forb) {
  const anc = anchorsFor(b, color, first, forb);
  const seen = new Set(), out = [];
  for (const a of anc) {
    const ar = (a / N) | 0, ac = a - ar * N;
    for (const p of remaining) {
      const shapes = SHAPES[p];
      for (let si = 0; si < shapes.length; si++) {
        const cells = shapes[si].cells;
        for (const [pr, pc] of cells) {
          const row = ar - pr, col = ac - pc;
          let ok = true;
          const idxs = new Array(cells.length);
          for (let k = 0; k < cells.length; k++) {
            const r = row + cells[k][0], c = col + cells[k][1];
            if (r < 0 || c < 0 || r >= N || c >= N || forb[r * N + c]) { ok = false; break; }
            idxs[k] = r * N + c;
          }
          if (!ok) continue;
          const key = (p * 8 + si) * 1024 + (row + 5) * 32 + (col + 5);
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({ piece: p, orient: shapes[si].t, row, col, idxs });
        }
      }
    }
  }
  return out;
}

// Space a color can still grow into: free cells reachable from its corners within a few steps.
const qBuf = new Int16Array(NN), dist = new Int8Array(NN);
function territory(b, color, first, forb) {
  const anc = anchorsFor(b, color, first, forb);
  if (!anc.length) return { anchors: 0, space: 0 };
  dist.fill(-1);
  let head = 0, tail = 0;
  for (const a of anc) { dist[a] = 0; qBuf[tail++] = a; }
  let space = 0;
  while (head < tail) {
    const i = qBuf[head++], d = dist[i];
    space++;
    if (d >= 3) continue;
    const r = (i / N) | 0, c = i - r * N;
    const nb = [r > 0 ? i - N : -1, r < N - 1 ? i + N : -1, c > 0 ? i - 1 : -1, c < N - 1 ? i + 1 : -1];
    for (const j of nb) if (j >= 0 && !forb[j] && dist[j] < 0) { dist[j] = d + 1; qBuf[tail++] = j; }
  }
  return { anchors: anc.length, space };
}

const forbBufs = [0, 1, 2, 3].map(() => new Uint8Array(NN));
// Weights tuned by self-play against the medium bot.
export const W = { size: 6, stiff: 0.6, block: 2, center: 1.2, space: 0.5, anchors: 1.2, mine: 1.6, rival: 0.55, fit: 2, cand: 60, deep: 24 };

function evaluate(b, me, st) {
  let score = 0;
  for (let c = 0; c < 4; c++) {
    if (st.done[c]) continue;
    const forb = forbiddenFor(b, c, forbBufs[c]);
    const first = st.remaining[c].length === PIECES.length && !st.placedNow[c];
    const t = territory(b, c, first, forb);
    const v = t.space * W.space + t.anchors * W.anchors;
    if (c === me) score += v * W.mine;
    else score -= v * (st.mates && st.mates.includes(c) ? -0.3 : W.rival);
  }
  return score;
}

// Cheap greedy reply for another color: biggest piece, prefer cutting into our corners.
function greedyReply(b, color, st, myAnchorSet) {
  const forb = forbiddenFor(b, color, forbBufs[color]);
  const first = st.remaining[color].length === PIECES.length && !st.placedNow[color];
  const moves = genMoves(b, color, st.remaining[color], first, forb);
  let best = null, bs = -1e9;
  for (const m of moves) {
    let s = PIECE_SIZES[m.piece] * 4;
    for (const i of m.idxs) if (myAnchorSet.has(i)) s += 2;
    if (s > bs) { bs = s; best = m; }
  }
  return best;
}

export function chooseSmartMove(g, rand = Math.random) {
  const me = g.turn;
  const b = boardFrom(g.board);
  const st = {
    done: g.done.slice(),
    remaining: g.remaining.map((r) => r.slice()),
    placedNow: [false, false, false, false],
    // In 2-player games the other color of the same seat is a teammate, not a rival.
    mates: g.playerCount === 2 ? [(me + 2) % 4] : [],
  };
  const forbMe = forbiddenFor(b, me, new Uint8Array(NN));
  const firstMe = st.remaining[me].length === PIECES.length;
  const moves = genMoves(b, me, st.remaining[me], firstMe, forbMe);
  if (!moves.length) return null;
  if (moves.length === 1) return strip(moves[0]);

  const placed = PIECES.length - st.remaining[me].length;
  const mid = (N - 1) / 2;
  // Corners the rivals currently have.
  const rivalAnchors = new Set();
  for (let c = 0; c < 4; c++) {
    if (c === me || st.done[c] || st.mates.includes(c)) continue;
    const f = forbiddenFor(b, c, forbBufs[c]);
    for (const a of anchorsFor(b, c, st.remaining[c].length === PIECES.length, f)) rivalAnchors.add(a);
  }

  // Stage 1: quick score for every move.
  for (const m of moves) {
    const size = PIECE_SIZES[m.piece];
    let s = size * W.size + STIFF[m.piece] * (placed < 12 ? W.stiff : 0.1);
    for (const i of m.idxs) if (rivalAnchors.has(i)) s += W.block;
    if (placed < 6) {
      let cr = 0, cc = 0;
      for (const i of m.idxs) { cr += (i / N) | 0; cc += i % N; }
      cr /= m.idxs.length; cc /= m.idxs.length;
      s -= (Math.abs(cr - mid) + Math.abs(cc - mid)) * W.center;
    }
    m.quick = s + rand() * 0.2;
  }
  moves.sort((x, y) => y.quick - x.quick);

  // Stage 2: full evaluation of the best candidates, then one round of replies.
  const top = moves.slice(0, W.cand);
  for (const m of top) {
    for (const i of m.idxs) b[i] = me;
    st.remaining[me] = st.remaining[me].filter((p) => p !== m.piece);
    st.placedNow[me] = true;
    m.full = m.quick + evaluate(b, me, st);
    // Undo
    for (const i of m.idxs) b[i] = EMPTY;
    st.remaining[me].push(m.piece);
    st.placedNow[me] = false;
  }
  top.sort((x, y) => y.full - x.full);

  const deep = top.slice(0, W.deep);
  let best = deep[0], bestScore = -1e9;
  for (const m of deep) {
    const changed = [];
    for (const i of m.idxs) { b[i] = me; changed.push(i); }
    const remBackup = st.remaining.map((r) => r.slice());
    st.remaining[me] = st.remaining[me].filter((p) => p !== m.piece);
    st.placedNow[me] = true;
    const myForb = forbiddenFor(b, me, forbBufs[me]);
    const myAnchors = new Set(anchorsFor(b, me, false, myForb));
    for (let k = 1; k <= 3; k++) {
      const c = (me + k) % 4;
      if (st.done[c] || st.mates.includes(c)) continue;
      const r = greedyReply(b, c, st, myAnchors);
      if (!r) continue;
      for (const i of r.idxs) { b[i] = c; changed.push(i); }
      st.remaining[c] = st.remaining[c].filter((p) => p !== r.piece);
      st.placedNow[c] = true;
    }
    let s = m.quick + evaluate(b, me, st);
    if (W.fit) s += fitScore(b, me, st) * W.fit;
    for (const i of changed) b[i] = EMPTY;
    st.remaining = remBackup;
    st.placedNow = [false, false, false, false];
    if (s > bestScore) { bestScore = s; best = m; }
  }
  return strip(best);
}

// How many squares of our remaining pieces still have somewhere to go.
function fitScore(b, me, st) {
  const forb = forbiddenFor(b, me, forbBufs[me]);
  const anc = anchorsFor(b, me, false, forb);
  let total = 0;
  for (const p of st.remaining[me]) {
    let fits = false;
    outer: for (const a of anc) {
      const ar = (a / N) | 0, ac = a - ar * N;
      for (const sh of SHAPES[p]) for (const [pr, pc] of sh.cells) {
        const row = ar - pr, col = ac - pc;
        let ok = true;
        for (const [dr, dc] of sh.cells) {
          const r = row + dr, c = col + dc;
          if (r < 0 || c < 0 || r >= N || c >= N || forb[r * N + c]) { ok = false; break; }
        }
        if (ok) { fits = true; break outer; }
      }
    }
    if (fits) total += PIECE_SIZES[p];
  }
  return total;
}

function strip(m) { return { piece: m.piece, orient: m.orient, row: m.row, col: m.col }; }
