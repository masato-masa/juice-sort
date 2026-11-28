// 全面の再検証（npm test）:
//   ・盤の形（色ごとに 4 つ・管の数・最初からそろった管が無い・最初から解けていない）
//   ・シードから同じ盤が再現できる（レベル番号 → seed → attempt）
//   ・A* の最短手数 = 記録した par、解を注ぎ直すとそろう
//   ・別実装（枝刈りなしの深さ制限探索）で「par − 1 手では解けない」「par 手なら解ける」
//   ・でたらめ遊びの成功率（rate）が再現する
//   ・人間風プレイ（scripts/human.ts）の難しさ S が再現し、40 面を通して前の面以上（単調）、ワールドの平均も増える
//   ・色覚: 10 色が 3 型（P・D・T）のシミュレーションでも ΔE2000 ≥ 10 で離れる
//   ・ヒントだけで最後まで進める（手数 = par、各ヒントで残りの最短が 1 ずつ減る）
//   ・対照実験: 行き止まりの盤を「解けない」と言い切れること
import data from '../src/levels.json' with { type: 'json' };
import {
  CAP,
  cloneTubes,
  encodeTube,
  formatTubes,
  hint,
  isComplete,
  isSolved,
  mulberry32,
  parseTubes,
  pour,
  pourAmount,
  scramble,
  solve,
  type Tubes,
} from '../src/sort.ts';
import { candidate, levelSeed, PER_WORLD, rateOf, WORLDS } from './gen-levels.ts';
import { humanStat } from './human.ts';
import { worst } from './cvd.ts';
import { COLORS, ORDER } from '../src/ui/palette.ts';

const SEG = (t: Tubes): number => t.reduce((n, v) => n + v.reduce((m, c, i) => m + (i === 0 || c !== v[i - 1] ? 1 : 0), 0), 0);

/** 別実装: 枝刈り（そろった管・空き管の重複・同じ管の重複）を一切しない深さ制限探索。 */
function reachable(start: Tubes, limit: number, colors: number): boolean {
  const seen = new Map<string, number>();
  const rec = (t: Tubes, g: number): boolean => {
    if (g + SEG(t) - colors > limit) return false;
    if (isSolved(t)) return true;
    const key = t.map(encodeTube).sort((a, b) => a - b).join(',');
    const have = seen.get(key);
    if (have !== undefined && have <= g) return false;
    seen.set(key, g);
    for (let a = 0; a < t.length; a++) {
      for (let b = 0; b < t.length; b++) {
        if (!pourAmount(t, a, b)) continue;
        const u = cloneTubes(t);
        pour(u, a, b);
        if (rec(u, g + 1)) return true;
      }
    }
    return false;
  };
  return rec(start, 0);
}

// 対照実験 1: 解けない盤（空き管が無い）を「解けない」と言う
{
  const dead = parseTubes(['0101', '1010']);
  const r = solve(dead);
  const bad = r.moves !== null || !r.dead || reachable(dead, 12, 2);
  if (bad) {
    console.log('NG 対照実験（行き止まりの盤を見分けられない）');
    process.exit(1);
  }
}
// 対照実験 2: 空き管が 1 本の盤で、ソルバーと別実装が「解ける／解けない」で一致する（小さい盤を 40 個）
{
  let agree = 0;
  let deadCount = 0;
  for (let s = 0; s < 40; s++) {
    const t = scramble(mulberry32(900 + s), 3, 1, 10, 6 + (s % 10));
    const r = solve(t);
    const alt = reachable(t, 14, 3);
    if (!!r.moves === alt && (!r.moves || (r.moves.length <= 14 && !reachable(t, r.moves.length - 1, 3)))) agree++;
    if (!r.moves) deadCount++;
  }
  if (agree !== 40 || deadCount === 0) {
    console.log(`NG 対照実験（小さい盤で別実装と食い違う ${agree}/40、行き止まり ${deadCount}）`);
    process.exit(1);
  }
}

let ng = 0;
const t0 = Date.now();
const stat = { shape: 0, repro: 0, par: 0, alt: 0, rate: 0, hint: 0, human: 0, mono: 0 };
let prevS = -1;
const worldMeans: number[] = [];
const seen = new Set<string>();
let n = 0;
let tubesMax = 0;
let parMax = 0;
let nodesMax = 0;
data.forEach((w, wi) => {
  const spec = WORLDS[wi]!;
  const sums: number[] = [];
  if (w.levels.length !== PER_WORLD) {
    console.log(`NG W${wi + 1}: 面の数 ${w.levels.length}`);
    ng++;
  }
  w.levels.forEach((l, li) => {
    n++;
    const problems: string[] = [];
    const t = parseTubes(l.tubes);
    // 形
    const count = new Map<number, number>();
    for (const x of t.flat()) count.set(x, (count.get(x) ?? 0) + 1);
    const shapeOk =
      t.length === spec.colors + spec.empties &&
      count.size === spec.colors &&
      [...count.values()].every((v) => v === CAP) &&
      t.every((x) => x.length <= CAP) &&
      t.filter((x) => x.length === 0).length <= spec.empties + 0 &&
      !t.some(isComplete) &&
      !isSolved(t) &&
      l.id === `${wi + 1}-${li + 1}`;
    if (shapeOk) stat.shape++;
    else problems.push('盤の形');
    tubesMax = Math.max(tubesMax, t.length);
    const key = formatTubes(t.map((x) => x.slice())).sort().join('|');
    if (seen.has(key)) problems.push('盤の重複');
    seen.add(key);
    // 再現
    const seed = levelSeed(wi, li);
    const again = candidate(spec, seed, l.attempt);
    if (seed === l.seed && formatTubes(again).join(',') === l.tubes.join(',')) stat.repro++;
    else problems.push('シードから再現できない');
    // 最短手数
    const r = solve(t, { maxNodes: 2_000_000 });
    nodesMax = Math.max(nodesMax, r.nodes);
    let replay = false;
    if (r.moves) {
      const u = cloneTubes(t);
      for (const [a, b] of r.moves) pour(u, a, b);
      replay = isSolved(u);
    }
    if (r.moves && r.moves.length === l.par && replay) stat.par++;
    else problems.push(`A* の最短 ${r.moves?.length ?? '解なし'} ≠ par ${l.par}`);
    parMax = Math.max(parMax, l.par);
    // 人間風プレイの難しさ
    {
      const h = humanStat(t, l.par);
      const g = l.human;
      if (g && Math.abs(h.score - g.score) < 0.002 && Math.abs(h.rate - g.rate) < 0.002) stat.human++;
      else problems.push(`人間風プレイの結果が再現しない（${h.score.toFixed(2)} ≠ ${g?.score}）`);
      if (h.score >= prevS) stat.mono++;
      else problems.push(`難しさが前の面より下がる（${prevS.toFixed(1)} → ${h.score.toFixed(1)}）`);
      prevS = h.score;
      sums.push(h.score);
    }
    // 別実装
    const colors = spec.colors;
    if (reachable(t, l.par, colors) && !reachable(t, l.par - 1, colors)) stat.alt++;
    else problems.push('別実装の探索と par が合わない');
    // rate
    if (Math.abs(rateOf(t) - l.rate) < 0.0006) stat.rate++;
    else problems.push('rate が再現しない');
    // ヒント完走
    {
      const u = cloneTubes(t);
      let steps = 0;
      let ok = true;
      while (!isSolved(u) && steps <= l.par + 2) {
        const left = solve(u).moves?.length ?? -1;
        const h = hint(u);
        if (!h.move || !h.optimal || h.dead) {
          ok = false;
          break;
        }
        if (left !== l.par - steps) ok = false;
        pour(u, h.move[0], h.move[1]);
        steps++;
      }
      if (ok && isSolved(u) && steps === l.par) stat.hint++;
      else problems.push(`ヒントで完走できない（${steps} 手）`);
    }
    if (problems.length) {
      ng++;
      console.log(`NG ${l.id}: ${problems.join(' / ')}`);
    }
  });
  worldMeans.push(sums.reduce((a, b) => a + b, 0) / sums.length);
});
worldMeans.forEach((m, i) => {
  if (i > 0 && m <= worldMeans[i - 1]!) {
    console.log(`NG W${i + 1} の難しさの平均が前のワールド以下（${worldMeans[i - 1]!.toFixed(1)} → ${m.toFixed(1)}）`);
    ng++;
  }
});
// 色覚
const cvd = worst(COLORS, ORDER, 10, 10);
if (cvd.low.length) {
  console.log(`NG 色覚: ΔE2000 < 10 の組 ${cvd.low.length}（${cvd.low.map((x) => `${x.type} 色${x.i}-色${x.j} ${x.de.toFixed(1)}`).join(', ')}）`);
  ng++;
}
console.log(
  `${n} 面  形 ${stat.shape}/${n}  シード再現 ${stat.repro}/${n}  par=A*最短 ${stat.par}/${n}  別実装一致 ${stat.alt}/${n}  rate再現 ${stat.rate}/${n}  ヒント完走 ${stat.hint}/${n}  人間風再現 ${stat.human}/${n}  難しさ単調 ${stat.mono}/${n}  ワールド平均S [${worldMeans.map((m) => m.toFixed(0)).join(' ')}]  色覚最小ΔE P ${cvd.min['P']!.toFixed(1)} D ${cvd.min['D']!.toFixed(1)} T ${cvd.min['T']!.toFixed(1)}` +
    `  最大管 ${tubesMax} 本  最大 par ${parMax}  最大 A* ノード ${nodesMax}  NG ${ng}（${Date.now() - t0}ms）`,
);
process.exit(ng ? 1 : 0);
