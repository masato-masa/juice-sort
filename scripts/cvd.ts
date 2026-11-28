// 色覚多様性の確認（npm run cvd）。10 色の組み合わせごとに、見分けやすさ（CIEDE2000）を 4 つの見え方で測る。
//   見え方: 通常・P型（1型・赤が見えにくい）・D型（2型・緑）・T型（3型・青）。シミュレーションは Machado ら(2009)の行列（重み 1.0）、線形 RGB で適用。
//   「見分けやすさ」は色だけ。柄（図形）は別に支えとして重なっているので、色だけで ΔE が小さい組は柄が支える。
import { COLORS, ORDER } from '../src/ui/palette.ts';

type V3 = [number, number, number];
const M: Record<string, number[][]> = {
  通常: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  P: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  D: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  T: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
const hex = (h: string): V3 => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as V3;
const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const clamp = (x: number): number => Math.min(1, Math.max(0, x));
export function lab(rgbLin: V3): V3 {
  const [r, g, b] = rgbLin.map(clamp) as V3;
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}
export function de2000(a: V3, b: V3): number {
  const rad = Math.PI / 180;
  const [L1, a1, b1] = a;
  const [L2, a2, b2] = b;
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cm = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)));
  const ap1 = (1 + G) * a1;
  const ap2 = (1 + G) * a2;
  const Cp1 = Math.hypot(ap1, b1);
  const Cp2 = Math.hypot(ap2, b2);
  const hp = (y: number, x: number): number => (x === 0 && y === 0 ? 0 : ((Math.atan2(y, x) / rad) + 360) % 360);
  const h1 = hp(b1, ap1);
  const h2 = hp(b2, ap2);
  const dL = L2 - L1;
  const dC = Cp2 - Cp1;
  let dh = h2 - h1;
  if (Cp1 * Cp2 === 0) dh = 0;
  else if (dh > 180) dh -= 360;
  else if (dh < -180) dh += 360;
  const dH = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin((dh * rad) / 2);
  const Lm = (L1 + L2) / 2;
  const Cpm = (Cp1 + Cp2) / 2;
  let hm = h1 + h2;
  if (Cp1 * Cp2 === 0) hm = h1 + h2;
  else if (Math.abs(h1 - h2) <= 180) hm = (h1 + h2) / 2;
  else hm = (h1 + h2 + (h1 + h2 < 360 ? 360 : -360)) / 2;
  const T = 1 - 0.17 * Math.cos((hm - 30) * rad) + 0.24 * Math.cos(2 * hm * rad) + 0.32 * Math.cos((3 * hm + 6) * rad) - 0.2 * Math.cos((4 * hm - 63) * rad);
  const dTheta = 30 * Math.exp(-(((hm - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cpm ** 7 / (Cpm ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lm - 50) ** 2) / Math.sqrt(20 + (Lm - 50) ** 2);
  const Sc = 1 + 0.045 * Cpm;
  const Sh = 1 + 0.015 * Cpm * T;
  const Rt = -Math.sin(2 * dTheta * rad) * Rc;
  return Math.sqrt((dL / Sl) ** 2 + (dC / Sc) ** 2 + (dH / Sh) ** 2 + Rt * (dC / Sc) * (dH / Sh));
}
const sim = (c: V3, m: number[][]): V3 => {
  const l = c.map(lin) as V3;
  return m.map((row) => row[0]! * l[0] + row[1]! * l[1] + row[2]! * l[2]) as V3;
};
/** 色 i と j（色番号。盤で使う番号）の、見え方ごとの ΔE */
export function pairDE(colors: string[], order: number[], i: number, j: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [name, m] of Object.entries(M)) out[name] = de2000(lab(sim(hex(colors[order[i]!]!), m)), lab(sim(hex(colors[order[j]!]!), m)));
  return out;
}
/** n 色の盤で、全ペアの最小 ΔE（見え方ごと）と、しきい値未満の組 */
export function worst(colors: string[], order: number[], n: number, th: number): { min: Record<string, number>; low: { i: number; j: number; type: string; de: number }[] } {
  const min: Record<string, number> = { 通常: 1e9, P: 1e9, D: 1e9, T: 1e9 };
  const low: { i: number; j: number; type: string; de: number }[] = [];
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const d = pairDE(colors, order, i, j);
      for (const [k, v] of Object.entries(d)) {
        min[k] = Math.min(min[k]!, v);
        if (v < th) low.push({ i, j, type: k, de: v });
      }
    }
  return { min, low };
}

const isMain = process.argv[1]?.endsWith('cvd.ts');
if (isMain) {
  const TH = Number(process.argv[2] ?? 10);
  console.log(`しきい値 ΔE2000 < ${TH} を「色だけでは見分けにくい」とする`);
  for (const n of [3, 4, 5, 6, 7, 8, 9, 10]) {
    const w = worst(COLORS, ORDER, n, TH);
    console.log(`${String(n).padStart(2)} 色  最小 ΔE: ` + Object.entries(w.min).map(([k, v]) => `${k} ${v.toFixed(1)}`).join('  ') + `   見分けにくい組 ${w.low.length}`);
  }
  const w = worst(COLORS, ORDER, 10, TH);
  for (const l of w.low.sort((a, b) => a.de - b.de)) console.log(`  ${l.type} 色${l.i}-色${l.j}  ${COLORS[ORDER[l.i]!]} / ${COLORS[ORDER[l.j]!]}  ΔE ${l.de.toFixed(1)}`);
}
