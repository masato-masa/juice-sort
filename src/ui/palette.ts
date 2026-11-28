// 色と柄。DOM に触らない（scripts/cvd.ts からも使う）。
// ---- （3 型の色覚でも 10 色が ΔE2000 ≥ 11 で離れるよう scripts/cvd.ts で調整）（色だけに頼らない: 各色に別の小さな形を水面近くに薄く重ねる） ----
export const COLORS = ['#f25f77', '#c08d35', '#f5d72a', '#99d179', '#04a37c', '#00d4e9', '#7a95f1', '#8761d5', '#f68abf', '#a66839'];
export const ORDER = [0, 6, 3, 2, 7, 5, 1, 8, 4, 9]; // 少ない色数でも見分けやすい順
const star = (): string => {
  let d = '';
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.4 : 0.95;
    const a = (-90 + i * 36) * (Math.PI / 180);
    d += `${i ? 'L' : 'M'}${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`;
  }
  return d + 'Z';
};
export const SYMBOLS = [
  'M-.8 0a.8 .8 0 1 0 1.6 0a.8 .8 0 1 0 -1.6 0Z', // まる
  'M0 -.9L.85 .65L-.85 .65Z', // さんかく
  'M-.7 -.7H.7V.7H-.7Z', // しかく
  'M0 -.95L.8 0L0 .95L-.8 0Z', // ひしがた
  star(), // ほし
  'M0 .85C-1.1 .1 -.9 -.8 -.35 -.7C-.1 -.65 0 -.45 0 -.3C0 -.45 .1 -.65 .35 -.7C.9 -.8 1.1 .1 0 .85Z', // ハート
  'M-.25 -.85H.25V-.25H.85V.25H.25V.85H-.25V.25H-.85V-.25H-.25Z', // プラス
  'M-.75 -.45L-.45 -.75L0 -.3L.45 -.75L.75 -.45L.3 0L.75 .45L.45 .75L0 .3L-.45 .75L-.75 .45L-.3 0Z', // ばつ
  'M-.8 0a.8 .8 0 1 0 1.6 0a.8 .8 0 1 0 -1.6 0ZM-.4 0a.4 .4 0 1 1 .8 0a.4 .4 0 1 1 -.8 0Z', // わっか
  'M-.85 -.55H.85V-.25H-.85ZM-.85 .25H.85V.55H-.85Z', // 2 ほん線
];
export const colorOf = (c: number): string => COLORS[ORDER[c]!]!;
/** 柄の色。地の色との ΔE2000 が大きいほう（白 or 濃い茶）。明るい色には濃い柄 */
export const symInk = (c: number): string => (c === 4 || c === 9 ? '#fff' : '#4a2f35');
export const symOf = (c: number): string => SYMBOLS[ORDER[c]!]!;

