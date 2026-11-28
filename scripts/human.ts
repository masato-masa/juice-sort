// 「貪欲な人間風プレイ」のシミュレータ。ルール化した人の打ち方で遊ばせ、成功率と、空き管・手数の使い方を測る。
//   打ち方（点の高い手を選ぶ。同点はでたらめ。ε の確率で、意味のある手からでたらめに選ぶ＝うっかり）:
//     ・同じ色の上へ注ぐ（空でない管へ）を好む。ランが丸ごと入り、管がそろうなら最優先
//     ・注いだあと元の管の下の色がむきだしになり、その下も同じ色なら（＝さらに同色が続く）うれしい
//     ・空き管へ注ぐのは、ほかに同色の上がないときだけ（空き管を使う回数を数える）
//     ・直前の手の逆戻りと、同じ盤に戻る手は避ける
//   行き止まり（手が尽きた）か、同じ盤へ 3 回戻る（堂々めぐり）か、手数が上限を超えたら失敗。
import { CAP, cloneTubes, isComplete, isSolved, legalMoves, mulberry32, pour, pourAmount, topRun, type Tubes } from '../src/sort.ts';

export interface HumanStat {
  /** 成功した割合 */
  rate: number;
  /** 成功した遊びの、手数 ÷ par の平均（成功ゼロなら NaN） */
  ratio: number;
  /** 成功した遊びの、空き管へ注いだ回数の平均 */
  empties: number;
  /** 難しさの 1 つの数字（大きいほど難しい） */
  score: number;
}

const key = (t: Tubes): string => t.map((x) => x.join('')).sort().join('|');

export const HUMAN_PLAYS = 300;

export function humanPlay(start: Tubes, rng: () => number, eps: number, maxSteps: number): { ok: boolean; moves: number; empties: number } {
  const t = cloneTubes(start);
  const visits = new Map<string, number>();
  visits.set(key(t), 1);
  let last: [number, number] | null = null;
  let empties = 0;
  for (let s = 0; s < maxSteps; s++) {
    if (isSolved(t)) return { ok: true, moves: s, empties };
    const ms = legalMoves(t);
    if (!ms.length) return { ok: false, moves: s, empties };
    let pick: [number, number];
    if (rng() < eps) pick = ms[Math.floor(rng() * ms.length)]!;
    else {
      let best = -1e9;
      const top: [number, number][] = [];
      for (const [a, b] of ms) {
        const A = t[a]!;
        const B = t[b]!;
        const k = pourAmount(t, a, b);
        let sc = 0;
        if (B.length) {
          sc += 20;
          if (B.length + k === CAP) sc += 40; // 管がそろう
          if (k === topRun(A)) sc += 6; // ランが丸ごと入る
          else sc -= 6; // 割れる
        } else sc += 0;
        // 元の管: 空になる／下がむきだし
        if (k === A.length) sc += B.length ? 8 : -2;
        else {
          const under = A[A.length - 1 - k]!;
          // むきだしの色が、ほかの管のてっぺんにある（次に注げる）
          if (t.some((x, i) => i !== a && i !== b && x.length && x[x.length - 1] === under)) sc += 5;
          if (A.length - k >= 2 && A[A.length - 2 - k] === under) sc += 2;
        }
        // 色のかたまりをまぜない（空き管へ注ぐとき、注ぐ元が 1 色ぶんだけなら無意味）
        if (!B.length && topRun(A) === A.length) sc -= 30;
        // 直前の逆戻り
        if (last && last[0] === b && last[1] === a) sc -= 50;
        // 次の盤をすでに見ている
        const u = cloneTubes(t);
        pour(u, a, b);
        const v = visits.get(key(u)) ?? 0;
        sc -= 25 * v;
        sc += rng() * 0.5; // 同点のばらし
        if (sc > best + 1e-9) {
          best = sc;
          top.length = 0;
          top.push([a, b]);
        } else if (Math.abs(sc - best) <= 1e-9) top.push([a, b]);
      }
      pick = top[Math.floor(rng() * top.length)]!;
    }
    if (!t[pick[1]]!.length) empties++;
    pour(t, pick[0], pick[1]);
    last = pick;
    const kk = key(t);
    const n = (visits.get(kk) ?? 0) + 1;
    visits.set(kk, n);
    if (n >= 3) return { ok: false, moves: s + 1, empties };
  }
  return { ok: isSolved(t), moves: maxSteps, empties };
}

/** 難しさ。成功率が 100% → 1% で 0 → 100（対数）、それに遠回り（手数 ÷ par）と空き管の使用回数を足す。 */
export const scoreOf = (rate: number, ratio: number, empties: number): number =>
  50 * Math.min(2, Math.log10(1 / Math.max(rate, 0.01))) + (rate > 0 ? (ratio - 1) * 20 + empties * 1.5 : 30);

export function humanStat(start: Tubes, par: number, plays = HUMAN_PLAYS, seed = 777, eps = 0.1): HumanStat {
  const rng = mulberry32(seed);
  let ok = 0;
  let mv = 0;
  let em = 0;
  for (let p = 0; p < plays; p++) {
    const r = humanPlay(start, rng, eps, par * 4 + 20);
    if (r.ok) {
      ok++;
      mv += r.moves / par;
      em += r.empties;
    }
  }
  const rate = ok / plays;
  const ratio = ok ? mv / ok : NaN;
  const empties = ok ? em / ok : NaN;
  return { rate, ratio, empties, score: scoreOf(rate, ratio, empties) };
}
