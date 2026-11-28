// ジュースならべの規則・ソルバー・面の生成。画面からも scripts からも使う（DOM に触らない）。
//
// 管は「下から上へ」色番号（0〜9）の配列。容量は 4。
// 注ぐ: 上の同じ色の連なり（ラン）を、空の管か、てっぺんが同じ色の管へ。入る分だけ（最大でランの長さ）移る。
// そろった: 空でない管がすべて「4 つとも同じ色」。

export const CAP = 4;
export type Tubes = number[][];

// ---- 管の符号化（ソルバー用）: 下から 11 進数（色 + 1、空きは 0） ----
const POW = [1, 11, 121, 1331, 14641];
const SIZE = 14641;
const LEN = new Uint8Array(SIZE);
const TOP = new Uint8Array(SIZE); // 色番号 + 1（空は 0）
const RUN = new Uint8Array(SIZE);
const SEG = new Uint8Array(SIZE);
const UNI = new Uint8Array(SIZE); // 1 色だけ（空でない）
const FULLU = new Uint8Array(SIZE); // 4 つとも同じ色
for (let code = 0; code < SIZE; code++) {
  const d: number[] = [];
  let c = code;
  for (let i = 0; i < CAP; i++) {
    d.push(c % 11);
    c = Math.floor(c / 11);
  }
  let len = 0;
  while (len < CAP && d[len] !== 0) len++;
  LEN[code] = len;
  if (len === 0) continue;
  TOP[code] = d[len - 1]!;
  let run = 1;
  while (run < len && d[len - 1 - run] === d[len - 1]) run++;
  RUN[code] = run;
  let seg = 1;
  for (let i = 1; i < len; i++) if (d[i] !== d[i - 1]) seg++;
  SEG[code] = seg;
  UNI[code] = seg === 1 ? 1 : 0;
  FULLU[code] = seg === 1 && len === CAP ? 1 : 0;
}

export const encodeTube = (t: number[]): number => {
  let c = 0;
  for (let i = 0; i < t.length; i++) c += (t[i]! + 1) * POW[i]!;
  return c;
};
export const decodeTube = (code: number): number[] => {
  const t: number[] = [];
  for (let i = 0; i < LEN[code]!; i++) t.push((Math.floor(code / POW[i]!) % 11) - 1);
  return t;
};

export const parseTubes = (rows: string[]): Tubes => rows.map((s) => [...s].map(Number));
export const formatTubes = (t: Tubes): string[] => t.map((x) => x.join(''));
export const cloneTubes = (t: Tubes): Tubes => t.map((x) => x.slice());

export const topRun = (t: number[]): number => {
  if (!t.length) return 0;
  const c = t[t.length - 1]!;
  let n = 1;
  while (n < t.length && t[t.length - 1 - n] === c) n++;
  return n;
};

/** a から b へ注げるか。注げるなら移る数を返す（注げなければ 0）。 */
export function pourAmount(t: Tubes, a: number, b: number): number {
  if (a === b) return 0;
  const A = t[a]!;
  const B = t[b]!;
  if (!A.length || B.length >= CAP) return 0;
  if (B.length && B[B.length - 1] !== A[A.length - 1]) return 0;
  return Math.min(topRun(A), CAP - B.length);
}

/** 注ぐ（t を書き換える）。移った数を返す。 */
export function pour(t: Tubes, a: number, b: number): number {
  const k = pourAmount(t, a, b);
  const A = t[a]!;
  const c = A[A.length - 1]!;
  for (let i = 0; i < k; i++) {
    A.pop();
    t[b]!.push(c);
  }
  return k;
}

export const isSolved = (t: Tubes): boolean => t.every((x) => x.length === 0 || (x.length === CAP && topRun(x) === CAP));
export const isComplete = (x: number[]): boolean => x.length === CAP && topRun(x) === CAP;

/** 意味のある手（そろった管からは注がない。1 色だけの管を空の管へ移すだけの手は除く）。 */
export function legalMoves(t: Tubes): [number, number][] {
  const out: [number, number][] = [];
  for (let a = 0; a < t.length; a++) {
    const A = t[a]!;
    if (!A.length || isComplete(A)) continue;
    const uniform = topRun(A) === A.length;
    for (let b = 0; b < t.length; b++) {
      if (!pourAmount(t, a, b)) continue;
      if (uniform && !t[b]!.length) continue;
      out.push([a, b]);
    }
  }
  return out;
}

// ---- ソルバー（A*） ----
// h = 色のかたまり（セグメント）の数 − 色数。1 手で減るのは高々 1 なので許容的かつ無矛盾。
// 色ごとに 4 つで 1 本ぶんなので、h = 0 ⇔ そろった。

export interface SolveResult {
  /** 最短（weight = 1 のとき）の手。[注ぎ元の符号, 注ぎ先の符号] の並び。見つからなければ null */
  moves: [number, number][] | null;
  nodes: number;
  /** true なら、探索を尽くして解が無いと確かめた（行き止まり）。打ち切りは false */
  dead: boolean;
}

export function solveCodes(start: number[], colors: number, opts: { maxNodes?: number; weight?: number } = {}): SolveResult {
  const maxNodes = opts.maxNodes ?? 2_000_000;
  const weight = opts.weight ?? 1;
  const n = start.length;
  const sortCodes = (a: Uint16Array): void => {
    for (let i = 1; i < n; i++) {
      const v = a[i]!;
      let j = i - 1;
      while (j >= 0 && a[j]! > v) {
        a[j + 1] = a[j]!;
        j--;
      }
      a[j + 1] = v;
    }
  };
  const keyOf = (a: Uint16Array): string => String.fromCharCode(...a);
  const hOf = (a: Uint16Array): number => {
    let s = 0;
    for (let i = 0; i < n; i++) s += SEG[a[i]!]!;
    return s - colors;
  };

  // ノードの置き場（符号は n 個ずつ平らに並べる）
  let cap = 1 << 16;
  let store = new Uint16Array(cap * n);
  const gArr: number[] = [];
  const parent: number[] = [];
  const mvA: number[] = [];
  const mvB: number[] = [];
  const done: boolean[] = [];
  const index = new Map<string, number>();
  const buckets: number[][] = [];

  const first = Uint16Array.from(start);
  sortCodes(first);
  const push = (codes: Uint16Array, g: number, par: number, a: number, b: number): number => {
    const key = keyOf(codes);
    const have = index.get(key);
    if (have !== undefined) {
      if (g >= gArr[have]!) return -1;
      gArr[have] = g;
      parent[have] = par;
      mvA[have] = a;
      mvB[have] = b;
      done[have] = false;
      const f = g + weight * hOf(codes);
      (buckets[f] ??= []).push(have);
      return have;
    }
    const id = gArr.length;
    if (id >= cap) {
      cap *= 2;
      const ns = new Uint16Array(cap * n);
      ns.set(store);
      store = ns;
    }
    store.set(codes, id * n);
    gArr.push(g);
    parent.push(par);
    mvA.push(a);
    mvB.push(b);
    done.push(false);
    index.set(key, id);
    const f = g + weight * hOf(codes);
    (buckets[f] ??= []).push(id);
    return id;
  };
  push(first, 0, -1, 0, 0);

  const cur = new Uint16Array(n);
  const nxt = new Uint16Array(n);
  let fMin = 0;
  while (true) {
    while (fMin < buckets.length && !(buckets[fMin]?.length)) fMin++;
    if (fMin >= buckets.length) return { moves: null, nodes: gArr.length, dead: weight === 1 && gArr.length < maxNodes };
    const id = buckets[fMin]!.pop()!;
    if (done[id]) continue;
    const g = gArr[id]!;
    if (g + weight * hOf(store.subarray(id * n, id * n + n)) !== fMin) continue; // 古い登録
    done[id] = true;
    cur.set(store.subarray(id * n, id * n + n));
    if (hOf(cur) === 0) {
      const moves: [number, number][] = [];
      for (let k = id; parent[k]! >= 0; k = parent[k]!) moves.push([mvA[k]!, mvB[k]!]);
      moves.reverse();
      return { moves, nodes: gArr.length, dead: false };
    }
    if (gArr.length >= maxNodes) return { moves: null, nodes: gArr.length, dead: false };
    for (let i = 0; i < n; i++) {
      const A = cur[i]!;
      if (!LEN[A] || FULLU[A]) continue;
      if (i > 0 && cur[i - 1] === A) continue;
      const run = RUN[A]!;
      const topc = TOP[A]!;
      const uni = UNI[A]!;
      let lastB = -1;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const Bc = cur[j]!;
        if (Bc === lastB) continue;
        const lb = LEN[Bc]!;
        if (lb >= CAP) continue;
        if (lb === 0) {
          if (uni) continue;
        } else if (TOP[Bc] !== topc) continue;
        lastB = Bc;
        const k = Math.min(run, CAP - lb);
        nxt.set(cur);
        nxt[i] = A % POW[LEN[A]! - k]!;
        nxt[j] = Bc + ((topc * POW[lb]! * (POW[k]! - 1)) / 10);
        sortCodes(nxt);
        push(nxt, g + 1, id, A, Bc);
      }
    }
  }
}

/** 符号の手を、実際の管の番号へ直す（同じ符号の管はどれでも同じ）。 */
export function resolveMove(t: Tubes, codeA: number, codeB: number): [number, number] | null {
  const codes = t.map(encodeTube);
  const a = codes.indexOf(codeA);
  if (a < 0) return null;
  for (let b = 0; b < codes.length; b++) if (b !== a && codes[b] === codeB) return [a, b];
  return null;
}

export const colorCount = (t: Tubes): number => new Set(t.flat()).size;

/** いまの盤から最短で解く。手は管の番号で返す。 */
export function solve(t: Tubes, opts: { maxNodes?: number; weight?: number } = {}): { moves: [number, number][] | null; nodes: number; dead: boolean } {
  const res = solveCodes(t.map(encodeTube), colorCount(t), opts);
  if (!res.moves) return { moves: null, nodes: res.nodes, dead: res.dead };
  const cur = cloneTubes(t);
  const out: [number, number][] = [];
  for (const [ca, cb] of res.moves) {
    const m = resolveMove(cur, ca, cb);
    if (!m) throw new Error('解の手を盤へ戻せない');
    out.push(m);
    pour(cur, m[0], m[1]);
  }
  return { moves: out, nodes: res.nodes, dead: false };
}

/** ヒント: 次の 1 手。最短で探し、打ち切られたら重みつきで探す（最短とは限らない）。 */
export function hint(t: Tubes): { move: [number, number] | null; dead: boolean; optimal: boolean } {
  if (isSolved(t)) return { move: null, dead: false, optimal: true };
  const a = solve(t, { maxNodes: 400_000 });
  if (a.moves) return { move: a.moves[0]!, dead: false, optimal: true };
  if (a.dead) return { move: null, dead: true, optimal: true };
  const b = solve(t, { maxNodes: 600_000, weight: 3 });
  if (b.moves) return { move: b.moves[0]!, dead: false, optimal: false };
  return { move: null, dead: false, optimal: false };
}

// ---- 乱数 ----
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const solvedTubes = (colors: number, empties: number): Tubes => {
  const t: Tubes = [];
  for (let c = 0; c < colors; c++) t.push([c, c, c, c]);
  for (let i = 0; i < empties; i++) t.push([]);
  return t;
};

/** 解から逆に戻して盤を作る。1 手ずつ「その手で今の盤になる」前の盤だけを選ぶ。 */
export function scramble(rng: () => number, colors: number, empties: number, steps: number, loose = 0): Tubes {
  let t = solvedTubes(colors, empties);
  for (let s = 0; s < steps; s++) {
    // 逆手: b の上から k 個を a へ（順手 a→b でちょうど元に戻るものだけ）
    const cand: { t: Tubes; w: number }[] = [];
    for (let b = 0; b < t.length; b++) {
      const B = t[b]!;
      if (!B.length) continue;
      const run = topRun(B);
      for (let k = 1; k <= run; k++) {
        if (k === run && run !== B.length) continue; // ランを丸ごと外すと下の色が見える。b が 1 色だけのときだけ許す
        for (let a = 0; a < t.length; a++) {
          if (a === b || t[a]!.length + k > CAP) continue;
          const u = cloneTubes(t);
          const c = B[B.length - 1]!;
          for (let i = 0; i < k; i++) {
            u[b]!.pop();
            u[a]!.push(c);
          }
          // 順手で元に戻るか
          const f = cloneTubes(u);
          if (pour(f, a, b) !== k) continue;
          if (f[a]!.join() !== t[a]!.join() || f[b]!.join() !== t[b]!.join()) continue;
          // まぜる向きの手（色のかたまりが増える）を好む
          const seg = (x: Tubes): number => x.reduce((n, v) => n + v.reduce((m, c2, i) => m + (i === 0 || c2 !== v[i - 1] ? 1 : 0), 0), 0);
          const w = seg(u) > seg(t) ? 6 : seg(u) === seg(t) ? 2 : 0.4;
          cand.push({ t: u, w });
        }
      }
    }
    if (!cand.length) break;
    const total = cand.reduce((n, c) => n + c.w, 0);
    let r = rng() * total;
    let pick = cand[cand.length - 1]!;
    for (const c of cand) {
      r -= c.w;
      if (r <= 0) {
        pick = c;
        break;
      }
    }
    t = pick.t;
  }
  // さらに「1 つ ぬいて 別の管へ入れる」を でたらめに重ねて、もっとまぜる（解けるかは最後に A* で確かめる）
  for (let s = 0; s < loose; s++) {
    const from: number[] = [];
    for (let i = 0; i < t.length; i++) if (t[i]!.length) from.push(i);
    const a = from[Math.floor(rng() * from.length)]!;
    const to: number[] = [];
    for (let i = 0; i < t.length; i++) if (i !== a && t[i]!.length < CAP) to.push(i);
    if (!to.length) break;
    const b = to[Math.floor(rng() * to.length)]!;
    t[b]!.push(t[a]!.pop()!);
  }
  return t;
}

/** でたらめに遊んだとき、そろえられる割合（行き止まりに入りやすいほど低い）。
 *  意味のある手だけを一様に選び、手が尽きるか maxSteps で打ち切る。 */
export function randomSuccess(start: Tubes, rng: () => number, plays: number, maxSteps: number): number {
  let ok = 0;
  for (let p = 0; p < plays; p++) {
    const t = cloneTubes(start);
    for (let s = 0; s < maxSteps && !isSolved(t); s++) {
      const ms = legalMoves(t);
      if (!ms.length) break;
      const [a, b] = ms[Math.floor(rng() * ms.length)]!;
      pour(t, a, b);
    }
    if (isSolved(t)) ok++;
  }
  return ok / plays;
}
