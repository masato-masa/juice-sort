// 面を作る（npm run levels）。レベル番号 → シード → 解から逆にまぜた盤、を A* で確かめて採用する。
//   ・ランダム量産ではなく、「そろった状態から逆に注いで作る → 足りないぶんは 1 つずつ入れかえてまぜる → 最短手数 par を A* で測る」。
//   ・難しさは「貪欲な人間風プレイ」（scripts/human.ts）の難しさ S で測る。面ごとの目標 S（40 面で 6 → 90 の直線）に近く、
//     かつ前の面の S 以上の盤を採る＝面順どおりに単調に難しくなる。par は窓に入っていればよい。
//   ・採った盤の (seed, attempt) を残すので、同じ入力から必ず同じ盤が作れる（scripts/audit.ts が再現を確かめる）。
import { writeFileSync } from 'node:fs';
import { CAP, formatTubes, isComplete, mulberry32, randomSuccess, scramble, solve, type Tubes } from '../src/sort.ts';
import { humanStat, type HumanStat } from './human.ts';

export interface WorldSpec {
  name: string;
  colors: number;
  empties: number;
  /** 面ごとの par の下限（先頭の面 → 最後の面。窓は下限〜下限+1。第 2 要素は使わない） */
  parFrom: [number, number];
  parTo: [number, number];
  /** 面ごとのでたらめ成功率の天井（先頭 → 最後） */
  rateFrom: number;
  rateTo: number;
  /** まぜ足す回数の範囲 */
  loose: [number, number];
}

export const WORLDS: WorldSpec[] = [
  { name: 'はじめの いっぽ', colors: 3, empties: 2, parFrom: [5, 0], parTo: [8, 0], rateFrom: 1, rateTo: 1, loose: [0, 8] },
  { name: 'ならべて みよう', colors: 4, empties: 2, parFrom: [7, 0], parTo: [11, 0], rateFrom: 1, rateTo: 1, loose: [0, 14] },
  { name: 'いろが ふえた', colors: 5, empties: 2, parFrom: [10, 0], parTo: [15, 0], rateFrom: 1, rateTo: 0.9, loose: [4, 24] },
  { name: 'まぜまぜ', colors: 6, empties: 2, parFrom: [13, 0], parTo: [19, 0], rateFrom: 0.95, rateTo: 0.6, loose: [10, 40] },
  { name: 'あきが すくない', colors: 7, empties: 1, parFrom: [11, 0], parTo: [16, 0], rateFrom: 0.7, rateTo: 0.3, loose: [0, 20] },
  { name: 'おおぜい', colors: 8, empties: 2, parFrom: [19, 0], parTo: [25, 0], rateFrom: 0.6, rateTo: 0.2, loose: [30, 100] },
  { name: 'つめ いっぽん', colors: 9, empties: 1, parFrom: [17, 0], parTo: [22, 0], rateFrom: 0.4, rateTo: 0.1, loose: [0, 60] },
  { name: 'ぜんぶ あつめて', colors: 10, empties: 2, parFrom: [26, 0], parTo: [34, 0], rateFrom: 0.3, rateTo: 0.03, loose: [60, 220] },
];

export const PER_WORLD = 5;
export const levelSeed = (w: number, l: number): number => 1_000_003 * (w + 1) + 7919 * (l + 1) + 17;
export const RATE_PLAYS = 300;
export const RATE_STEPS = 150;
export const RATE_SEED = 12345;

/** (seed, attempt) から候補の盤を作る。生成も audit の再現確認もこの関数。 */
export function candidate(spec: WorldSpec, seed: number, attempt: number): Tubes {
  const rng = mulberry32(seed * 131 + attempt);
  const strict = 20 + Math.floor(rng() * 60);
  const loose = spec.loose[0] + Math.floor(rng() * (spec.loose[1] - spec.loose[0] + 1));
  return scramble(rng, spec.colors, spec.empties, strict, loose);
}

export const rateOf = (t: Tubes): number => randomSuccess(t, mulberry32(RATE_SEED), RATE_PLAYS, RATE_STEPS);

const r3 = (n: number): number => (Number.isFinite(n) ? Math.round(n * 1000) / 1000 : 0);
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;

export function windowOf(spec: WorldSpec, l: number): { lo: number; hi: number; rateMax: number } {
  const k = l / (PER_WORLD - 1);
  const lo = Math.round(lerp(spec.parFrom[0], spec.parTo[0], k));
  return {
    lo,
    hi: lo + 1,
    rateMax: lerp(spec.rateFrom, spec.rateTo, k),
  };
}

/** 面（0〜39 の通し番号）ごとの目標の難しさ */
export const targetOf = (g: number, total: number): number => 6 + (84 * g) / (total - 1);

const isMain = process.argv[1]?.endsWith('gen-levels.ts');
if (isMain) {
  const out: unknown[] = [];
  const seenKeys = new Set<string>();
  const t0 = Date.now();
  const total = WORLDS.length * PER_WORLD;
  let prevS = 0;
  WORLDS.forEach((spec, w) => {
    const levels: unknown[] = [];
    for (let l = 0; l < PER_WORLD; l++) {
      const { lo, hi } = windowOf(spec, l);
      const target = targetOf(w * PER_WORLD + l, total);
      const seed = levelSeed(w, l);
      type Cand = { t: Tubes; attempt: number; par: number; h: HumanStat; nodes: number };
      let found: Cand | null = null;
      let best: Cand | null = null;
      for (let attempt = 0; attempt < 12000 && !found; attempt++) {
        const t = candidate(spec, seed, attempt);
        if (t.some(isComplete)) continue;
        const key = formatTubes(t.map((x) => x.slice())).sort().join('|');
        if (seenKeys.has(key)) continue;
        // 目標からかけ離れたものは、先に少ない回数の人間風プレイで落とす
        const quick = humanStat(t, lo + 2, 60);
        if (Math.abs(quick.score - target) > 18) continue;
        const r = solve(t, { maxNodes: 400_000 });
        if (!r.moves || r.moves.length < lo - 1 || r.moves.length > hi + 4) continue;
        const h = humanStat(t, r.moves.length);
        if (h.score < prevS) continue;
        const c = { t, attempt, par: r.moves.length, h, nodes: r.nodes };
        if (!best || Math.abs(h.score - target) < Math.abs(best.h.score - target)) best = c;
        if (Math.abs(h.score - target) <= 1.5) found = c;
      }
      found ??= best; // 梯子の最終段: 見つかった中で目標に最も近いもの
      if (!found) {
        console.error(`x ${w + 1}-${l + 1} 見つからない（par ${lo - 1}〜${hi + 4}, 目標 S ${target.toFixed(1)}, S >= ${prevS.toFixed(1)}）`);
        process.exit(1);
      }
      seenKeys.add(formatTubes(found.t.map((x) => x.slice())).sort().join('|'));
      prevS = found.h.score;
      const rate = rateOf(found.t);
      console.log(
        `${w + 1}-${l + 1} 色${spec.colors} 管${spec.colors + spec.empties}  par ${found.par}  S ${found.h.score.toFixed(1)} (目標 ${target.toFixed(1)})  人間 rate ${found.h.rate.toFixed(2)} 手数比 ${found.h.ratio.toFixed(2)} 空き ${found.h.empties.toFixed(1)}  でたらめ ${rate.toFixed(2)}  試行 ${found.attempt + 1}  nodes ${found.nodes}`,
      );
      levels.push({
        id: `${w + 1}-${l + 1}`,
        tubes: formatTubes(found.t),
        par: found.par,
        seed,
        attempt: found.attempt,
        rate: Math.round(rate * 1000) / 1000,
        human: { rate: r3(found.h.rate), ratio: r3(found.h.ratio), empties: r3(found.h.empties), score: r3(found.h.score) },
      });
    }
    out.push({ name: spec.name, colors: spec.colors, empties: spec.empties, cap: CAP, levels });
  });
  writeFileSync('src/levels.json', JSON.stringify(out, null, 1) + '\n');
  console.log(`書き出しました（${Date.now() - t0}ms）`);
}
