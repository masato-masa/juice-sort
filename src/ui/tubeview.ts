// 管の絵と動き。SVG 1 枚の上に管を並べ、バネ（Spring）で持ち上げ・傾き・水面のゆれを動かす。
// 水は「ワールド座標で水平な面」を、傾いた管の中でも面積が保たれるように切り出して描く。
import { CAP, cloneTubes, isComplete, pour, topRun, type Tubes } from '../sort.ts';

const NS = 'http://www.w3.org/2000/svg';

// ---- 色と柄（色だけに頼らない: 各色に別の小さな形を水面近くに薄く重ねる） ----
const COLORS = ['#ef5b5b', '#f6a03c', '#f4d24b', '#8bd04f', '#2fa77a', '#46c3d6', '#4a7de8', '#8e6ad8', '#f08ac0', '#a0724f'];
const ORDER = [0, 6, 3, 2, 7, 5, 1, 8, 4, 9]; // 少ない色数でも見分けやすい順
const star = (): string => {
  let d = '';
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.4 : 0.95;
    const a = (-90 + i * 36) * (Math.PI / 180);
    d += `${i ? 'L' : 'M'}${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`;
  }
  return d + 'Z';
};
const SYMBOLS = [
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
const symOf = (c: number): string => SYMBOLS[ORDER[c]!]!;

// ---- バネ ----
class Spring {
  x: number;
  v = 0;
  t: number;
  constructor(
    x = 0,
    public k = 320,
    public c = 24,
  ) {
    this.x = x;
    this.t = x;
  }
  step(dt: number): void {
    let left = dt;
    while (left > 0) {
      const h = Math.min(left, 1 / 120);
      this.v += (this.k * (this.t - this.x) - this.c * this.v) * h;
      this.x += this.v * h;
      left -= h;
    }
  }
  get rest(): boolean {
    return Math.abs(this.t - this.x) < 0.02 && Math.abs(this.v) < 0.1;
  }
}

// ---- 幾何: 管の局所座標は左上が原点、幅 tw、高さ th。水面は「ワールドで水平」 ----
interface P {
  x: number;
  y: number;
  on?: boolean;
}
function clipHalf(poly: P[], nx: number, ny: number, d: number): P[] {
  const out: P[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const sa = a.x * nx + a.y * ny - d;
    const sb = b.x * nx + b.y * ny - d;
    if (sa >= 0) out.push({ x: a.x, y: a.y });
    if (sa * sb < 0) {
      const t = sa / (sa - sb);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, on: true });
    }
  }
  return out;
}
const area = (p: P[]): number => {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
};
const rectOf = (tw: number, th: number): P[] => [
  { x: 0, y: 0 },
  { x: tw, y: 0 },
  { x: tw, y: th },
  { x: 0, y: th },
];

/** 面積 A の水を溜めたときの水面の位置 d（n·p = d。n は「ワールドの下」を局所座標で表した向き） */
function levelFor(A: number, nx: number, ny: number, tw: number, th: number): number {
  if (Math.abs(nx) < 1e-6) return th * ny - A / tw; // 傾きなし（ny = 1）
  const r = rectOf(tw, th);
  let lo = Math.min(0, tw * nx, th * ny, tw * nx + th * ny);
  let hi = Math.max(0, tw * nx, th * ny, tw * nx + th * ny);
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (area(clipHalf(r, nx, ny, mid)) > A) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** 水位 V（単位数）の水がちょうど注ぎ口（右上の角）に届く傾き（rad、正）。 */
export function tiltFor(V: number, tw: number, th: number, u: number): number {
  const A = V * u * tw;
  const r = rectOf(tw, th);
  let lo = 0;
  let hi = 1.45;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    const nx = Math.sin(mid);
    const ny = Math.cos(mid);
    const a = area(clipHalf(r, nx, ny, tw * nx));
    if (a > A) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

const f1 = (n: number): string => n.toFixed(1);
const pathOf = (p: P[]): string => 'M' + p.map((q) => `${f1(q.x)} ${f1(q.y)}`).join('L') + 'Z';

// ---- 管 1 本 ----
interface Layer {
  c: number;
  a: number;
}
const layersOf = (t: number[]): Layer[] => {
  const out: Layer[] = [];
  for (const c of t) {
    const last = out[out.length - 1];
    if (last && last.c === c) last.a++;
    else out.push({ c, a: 1 });
  }
  return out;
};

interface TV {
  i: number;
  g: SVGGElement;
  body: SVGGElement;
  layerEls: SVGPathElement[];
  symEls: SVGPathElement[];
  corkEl: SVGGElement;
  x: number;
  y: number;
  vis: Layer[];
  lift: Spring;
  e: Spring; // 0 = 元の位置、1 = 注ぐ位置
  rot: Spring; // 度
  sx: Spring; // ふるえ
  corkY: Spring;
  corkR: Spring;
  amp: number;
  corked: boolean;
}

export interface PourEvents {
  /** 注ぎはじめ。sec 秒で、注ぎ先の水位が from → to（0〜1） */
  onPour?(sec: number, from: number, to: number): void;
  /** 栓がついた */
  onCork?(): void;
}

interface Job {
  a: number;
  b: number;
  k: number;
  c: number;
  s: 1 | -1;
  phase: 'go' | 'pour' | 'back';
  t: number;
  p: number;
  dur: number;
  a0: number;
  b0: number;
  res: () => void;
}

export class BoardView {
  private svg: SVGSVGElement;
  private tubesG: SVGGElement;
  private streamEl: SVGPathElement;
  private tvs: TV[] = [];
  tubes: Tubes;
  private tw = 40;
  private th = 128;
  private u = 27;
  private W = 0;
  private H = 0;
  private job: Job | null = null;
  private raf = 0;
  private last = 0;
  private selected = -1;
  private ro: ResizeObserver | null = null;
  private timers = new Set<number>();
  private disposed = false;
  private phase = 0;
  events: PourEvents = {};

  constructor(
    private host: HTMLElement,
    tubes: Tubes,
  ) {
    this.tubes = cloneTubes(tubes);
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.setAttribute('class', 'board-svg');
    this.tubesG = document.createElementNS(NS, 'g');
    this.streamEl = document.createElementNS(NS, 'path');
    this.streamEl.setAttribute('class', 'stream');
    this.streamEl.setAttribute('fill', 'none');
    this.streamEl.setAttribute('stroke-linecap', 'round');
    this.svg.append(this.tubesG, this.streamEl);
    host.appendChild(this.svg);
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(host);
    this.layout();
  }

  // ---- 配置 ----
  private layout(): void {
    const W = this.host.clientWidth;
    const H = this.host.clientHeight;
    if (W < 10 || H < 10) return;
    if (W === this.W && H === this.H && this.tvs.length) return;
    if (this.job) return; // 注ぎ中は動かさない（終わってからの変化に任せる）
    this.W = W;
    this.H = H;
    const n = this.tubes.length;
    const cols = n <= 6 ? n : Math.ceil(n / 2);
    const rows = n <= 6 ? 1 : 2;
    const gapK = 0.34;
    let tw = Math.min(58, W / (cols + gapK * (cols - 1)) - 0.5);
    let th = tw * 3.3;
    const need = (): number => rows * th + (rows - 1) * (0.26 * tw) + 0.55 * (th / 4.6) + 0.16 * th;
    if (need() > H) {
      th *= H / need();
      tw = Math.min(tw, th / 2.6);
    }
    this.tw = tw;
    this.th = th;
    this.u = th / 4.6;
    const gx = tw * gapK;
    const rowW = cols * tw + (cols - 1) * gx;
    const x0 = (W - rowW) / 2;
    const total = rows * th + (rows - 1) * (0.26 * tw + this.u * 0.55);
    const y0 = Math.max(this.u * 0.6, (H - total) / 2 + this.u * 0.25);
    this.tubesG.textContent = '';
    this.tvs = [];
    for (let i = 0; i < n; i++) {
      const r = rows === 1 ? 0 : i < cols ? 0 : 1;
      const cIdx = rows === 1 ? i : i < cols ? i : i - cols;
      // 2 段のとき、下の段が少ないなら中央に寄せる
      const inRow = rows === 1 ? n : r === 0 ? cols : n - cols;
      const off = ((cols - inRow) * (tw + gx)) / 2;
      const x = x0 + off + cIdx * (tw + gx);
      const y = y0 + r * (th + 0.26 * tw + this.u * 0.55);
      this.tvs.push(this.makeTube(i, x, y));
    }
    this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    this.svg.setAttribute('width', String(W));
    this.svg.setAttribute('height', String(H));
    this.streamEl.setAttribute('stroke-width', f1(tw * 0.16));
    this.paintAll();
  }

  private makeTube(i: number, x: number, y: number): TV {
    const { tw, th, u } = this;
    const r = tw / 2 - 1;
    const shape = `M0 0V${f1(th - r)}A${f1(r)} ${f1(r)} 0 0 0 ${f1(tw)} ${f1(th - r)}V0Z`;
    const open = `M0 0V${f1(th - r)}A${f1(r)} ${f1(r)} 0 0 0 ${f1(tw)} ${f1(th - r)}V0`;
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('class', 'tube');
    g.dataset.i = String(i);
    g.innerHTML =
      `<ellipse class="shadow" cx="${f1(x + tw / 2)}" cy="${f1(y + th + 2)}" rx="${f1(tw * 0.5)}" ry="${f1(tw * 0.1)}"/>` +
      `<g class="body">` +
      `<clipPath id="jc${i}"><path d="${shape}"/></clipPath>` +
      `<path class="back" d="${shape}"/>` +
      `<g clip-path="url(#jc${i})"><g class="liq">${[3, 2, 1, 0].map(() => '<path class="layer"/>').join('')}</g>` +
      `<g class="syms">${[0, 1, 2, 3].map(() => '<path class="sym"/>').join('')}</g>` +
      `<rect class="shine" x="${f1(tw * 0.17)}" y="${f1(th * 0.07)}" width="${f1(tw * 0.1)}" height="${f1(th * 0.62)}" rx="${f1(tw * 0.05)}"/>` +
      `<rect class="shine2" x="${f1(tw * 0.78)}" y="${f1(th * 0.12)}" width="${f1(tw * 0.045)}" height="${f1(th * 0.3)}" rx="${f1(tw * 0.02)}"/></g>` +
      `<path class="glass" d="${open}"/>` +
      `<rect class="rim" x="-2.5" y="-3.5" width="${f1(tw + 5)}" height="6" rx="3"/>` +
      `<g class="cork" display="none"><rect x="${f1(-tw * 0.37)}" y="${f1(-u * 0.55)}" width="${f1(tw * 0.74)}" height="${f1(u * 0.8)}" rx="${f1(tw * 0.14)}"/>` +
      `<rect class="cork-hi" x="${f1(-tw * 0.3)}" y="${f1(-u * 0.45)}" width="${f1(tw * 0.18)}" height="${f1(u * 0.14)}" rx="${f1(u * 0.07)}"/></g>` +
      `</g>` +
      `<rect class="hit" x="${f1(x - tw * 0.15)}" y="${f1(y - u * 0.7)}" width="${f1(tw * 1.3)}" height="${f1(th + u * 0.9)}"/>`;
    this.tubesG.appendChild(g);
    const body = g.querySelector<SVGGElement>('.body')!;
    const tv: TV = {
      i,
      g,
      body,
      layerEls: Array.from(g.querySelectorAll<SVGPathElement>('.layer')).reverse(),
      symEls: Array.from(g.querySelectorAll<SVGPathElement>('.sym')),
      corkEl: g.querySelector<SVGGElement>('.cork')!,
      x,
      y,
      vis: layersOf(this.tubes[i]!),
      lift: new Spring(0, 380, 22),
      e: new Spring(0, 260, 30),
      rot: new Spring(0, 200, 20),
      sx: new Spring(0, 520, 15),
      corkY: new Spring(0, 300, 14),
      corkR: new Spring(0, 260, 9),
      amp: 0,
      corked: false,
    };
    if (isComplete(this.tubes[i]!)) {
      tv.corked = true;
      tv.corkEl.removeAttribute('display');
    }
    return tv;
  }

  // ---- 描く ----
  private paintAll(): void {
    for (const tv of this.tvs) this.paint(tv);
  }

  private paint(tv: TV): void {
    const { tw, th, u } = this;
    const job = this.job;
    let px = tv.x + tw / 2 + tv.sx.x;
    let py = tv.y + tv.lift.x * (1 - tv.e.x);
    const rot = tv.rot.x;
    if (job && (tv.i === job.a || tv.e.x > 0.001)) {
      const full = this.poseFull(job, rot);
      px += (full.x - (tv.x + tw / 2)) * tv.e.x;
      py += (full.y - tv.y) * tv.e.x;
      if (tv.i === job.a) this.lipWorld = { x: full.lx, y: full.ly, px: px, py: py };
    }
    tv.body.setAttribute('transform', `translate(${f1(px)} ${f1(py)}) rotate(${rot.toFixed(2)}) translate(${f1(-tw / 2)} 0)`);
    // コルク
    if (tv.corked) {
      tv.corkEl.setAttribute('transform', `translate(${f1(tw / 2)} ${f1(tv.corkY.x)}) rotate(${tv.corkR.x.toFixed(1)})`);
    }
    // 水
    const th_ = (rot * Math.PI) / 180;
    const nx = Math.sin(th_);
    const ny = Math.cos(th_);
    const r = rectOf(tw, th);
    let cum = 0;
    const m = tv.vis.length;
    const waveAmp = tv.amp;
    for (let j = 0; j < 4; j++) {
      const el = tv.layerEls[j]!;
      const sym = tv.symEls[j]!;
      const L = tv.vis[j];
      if (!L || L.a < 0.004) {
        el.setAttribute('display', 'none');
        sym.setAttribute('display', 'none');
        if (L) cum += L.a;
        continue;
      }
      const prev = cum;
      cum += L.a;
      const d = levelFor(cum * u * tw, nx, ny, tw, th);
      let poly = clipHalf(r, nx, ny, d);
      if (j === m - 1 && waveAmp > 0.02) poly = this.wavy(poly, nx, ny, waveAmp);
      el.setAttribute('d', pathOf(poly));
      el.setAttribute('fill', colorOf(L.c));
      el.removeAttribute('display');
      // 柄: 層の中ほど（面の少し下）に薄く。傾くと消える
      const a = 1 - Math.min(1, Math.abs(rot) / 22);
      const mid = prev + L.a * 0.5;
      if (a > 0.02 && L.a >= 0.55) {
        const cy = th - Math.max(mid, prev + Math.min(L.a * 0.5, 0.5)) * u;
        sym.setAttribute('d', symOf(L.c));
        sym.setAttribute('transform', `translate(${f1(tw / 2)} ${f1(cy)}) scale(${f1(Math.min(tw * 0.2, u * 0.34))})`);
        sym.setAttribute('opacity', String(0.5 * a));
        sym.removeAttribute('display');
      } else sym.setAttribute('display', 'none');
    }
  }

  private lipWorld: { x: number; y: number; px: number; py: number } | null = null;

  private wavy(poly: P[], nx: number, ny: number, amp: number): P[] {
    const m = poly.length;
    for (let i = 0; i < m; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % m]!;
      if (a.on && b.on) {
        const N = 9;
        const ins: P[] = [];
        for (let k = 1; k < N; k++) {
          const t = k / N;
          const off = amp * this.u * (Math.sin(t * Math.PI * 3 + this.phase) * 0.7 + Math.sin(t * Math.PI * 5 - this.phase * 1.3) * 0.3) * Math.sin(Math.PI * t);
          ins.push({ x: a.x + (b.x - a.x) * t - nx * off, y: a.y + (b.y - a.y) * t - ny * off });
        }
        return [...poly.slice(0, i + 1), ...ins, ...poly.slice(i + 1)];
      }
    }
    return poly;
  }

  /** 注ぐ姿勢（注ぎ口の位置が注ぎ先の口の上に来るときの回転軸の位置） */
  private poseFull(job: Job, rotDeg: number): { x: number; y: number; lx: number; ly: number } {
    const { tw, u } = this;
    const B = this.tvs[job.b]!;
    const rel = (job.s * tw) / 2;
    const ang = (rotDeg * Math.PI) / 180;
    const lx = B.x + tw / 2 - job.s * tw * 0.2;
    const ly = B.y - u * 0.32;
    return { x: lx - rel * Math.cos(ang), y: ly - rel * Math.sin(ang), lx, ly };
  }

  // ---- 操作 ----
  select(i: number): void {
    if (this.selected >= 0 && this.selected !== i) {
      const o = this.tvs[this.selected];
      if (o) o.lift.t = 0;
    }
    this.selected = i;
    if (i >= 0) {
      const tv = this.tvs[i]!;
      tv.lift.t = -this.u * 0.55;
      tv.amp = Math.min(0.14, tv.amp + 0.07);
    }
    this.kick();
  }

  shake(i: number): void {
    const tv = this.tvs[i];
    if (!tv) return;
    tv.sx.v = (i % 2 ? 1 : -1) * 380;
    tv.amp = Math.min(0.14, tv.amp + 0.05);
    this.kick();
  }

  hop(i: number, delayMs: number): void {
    const t = window.setTimeout(() => {
      this.timers.delete(t);
      const tv = this.tvs[i];
      if (!tv || this.disposed) return;
      tv.lift.v = -380;
      tv.amp = 0.12;
      this.kick();
    }, delayMs);
    this.timers.add(t);
  }

  mark(src: number | null, dst: number | null): void {
    this.tvs.forEach((tv, i) => {
      tv.g.classList.toggle('hint-src', i === src);
      tv.g.classList.toggle('hint-dst', i === dst);
    });
  }

  /** a → b へ注ぐ（見た目と、この盤の内部の状態を進める）。終わったら解決する。 */
  pour(a: number, b: number): Promise<void> {
    const A = this.tubes[a]!;
    const B = this.tubes[b]!;
    const k = Math.min(topRun(A), CAP - B.length);
    return new Promise((res) => {
      const ta = this.tvs[a]!;
      const tb = this.tvs[b]!;
      this.select(-1);
      this.tubesG.appendChild(ta.g);
      const sxc = ta.x;
      const txc = tb.x;
      const s: 1 | -1 = Math.abs(txc - sxc) < 1 ? (sxc < this.W / 2 ? 1 : -1) : txc > sxc ? 1 : -1;
      const c = A[A.length - 1]!;
      const topA = ta.vis[ta.vis.length - 1]!;
      const a0 = topA.a;
      const topB = tb.vis[tb.vis.length - 1];
      const b0 = topB && topB.c === c ? topB.a : 0;
      if (!(topB && topB.c === c)) tb.vis.push({ c, a: 0 });
      const dur = 0.2 + 0.17 * k;
      this.job = { a, b, k, c, s, phase: 'go', t: 0, p: 0, dur, a0, b0, res };
      ta.e.t = 1;
      this.setTilt(ta, this.volume(ta));
      this.kick();
    });
  }

  private volume(tv: TV): number {
    return tv.vis.reduce((n, l) => n + l.a, 0);
  }

  private setTilt(tv: TV, vol: number): void {
    const job = this.job!;
    const deg = Math.min(97, (tiltFor(vol, this.tw, this.th, this.u) * 180) / Math.PI + 7);
    tv.rot.t = job.s * deg;
  }

  private update(dt: number): boolean {
    let moving = false;
    this.phase += dt * 11;
    for (const tv of this.tvs) {
      tv.lift.step(dt);
      tv.e.step(dt);
      tv.rot.step(dt);
      tv.sx.step(dt);
      if (tv.corked) {
        tv.corkY.step(dt);
        tv.corkR.step(dt);
      }
      tv.amp *= Math.exp(-2.4 * dt);
      if (tv.amp < 0.012) tv.amp = 0;
      if (!(tv.lift.rest && tv.e.rest && tv.rot.rest && tv.sx.rest && (!tv.corked || (tv.corkY.rest && tv.corkR.rest)) && tv.amp === 0)) moving = true;
    }
    const job = this.job;
    if (job) {
      moving = true;
      const ta = this.tvs[job.a]!;
      const tb = this.tvs[job.b]!;
      job.t += dt;
      if (job.phase === 'go') {
        if (job.t > 0.16 && Math.abs(ta.e.x - 1) < 0.07 && Math.abs(ta.rot.x - ta.rot.t) < 8) {
          job.phase = 'pour';
          job.t = 0;
          const bv = this.volume(tb);
          this.events.onPour?.(job.dur, bv / CAP, (bv + job.k) / CAP);
          tb.amp = 0.1;
        }
      } else if (job.phase === 'pour') {
        job.p = Math.min(1, job.t / job.dur);
        const top = ta.vis[ta.vis.length - 1]!;
        top.a = job.a0 - job.k * job.p;
        const dst = tb.vis[tb.vis.length - 1]!;
        dst.a = job.b0 + job.k * job.p;
        this.setTilt(ta, this.volume(ta));
        tb.amp = Math.max(tb.amp, 0.07);
        ta.amp = Math.max(ta.amp, 0.05);
        // 流れ
        const lw = this.lipWorld;
        if (lw) {
          const land = tb.y + this.th - this.volume(tb) * this.u;
          const w = Math.sin(Math.min(1, job.p * 8, (1 - job.p) * 8 + 0.15) * Math.PI * 0.5);
          this.streamEl.setAttribute('stroke', colorOf(job.c));
          this.streamEl.setAttribute('stroke-width', f1(Math.max(0.5, this.tw * 0.16 * w)));
          this.streamEl.setAttribute('d', `M${f1(lw.x)} ${f1(lw.y)}Q${f1(lw.x + job.s * this.tw * 0.04)} ${f1(lw.y + (land - lw.y) * 0.35)} ${f1(lw.x)} ${f1(land)}`);
          this.streamEl.style.display = 'inline';
        }
        if (job.p >= 1) {
          this.streamEl.style.display = 'none';
          pour(this.tubes, job.a, job.b);
          ta.vis = layersOf(this.tubes[job.a]!);
          tb.vis = layersOf(this.tubes[job.b]!);
          job.phase = 'back';
          job.t = 0;
          ta.e.t = 0;
          ta.rot.t = 0;
          ta.amp = 0.12;
          tb.amp = 0.12;
          if (isComplete(this.tubes[job.b]!) && !tb.corked) this.cork(tb);
        }
      } else {
        if (job.t > 0.12 && ta.e.x < 0.03 && Math.abs(ta.rot.x) < 1.2) {
          ta.e.x = 0;
          ta.rot.x = 0;
          ta.e.v = 0;
          ta.rot.v = 0;
          this.job = null;
          this.lipWorld = null;
          job.res();
        }
      }
    }
    return moving;
  }

  private cork(tv: TV): void {
    tv.corked = true;
    tv.corkEl.removeAttribute('display');
    tv.corkY.x = -this.u * 2.4;
    tv.corkY.v = 0;
    tv.corkY.t = 0;
    tv.corkR.x = tv.i % 2 ? 14 : -14;
    tv.corkR.v = 0;
    tv.corkR.t = 0;
    this.events.onCork?.();
  }

  private wd = 0;
  /** 1 コマ進める。rAF が止まる（背景のタブなど）ときは、タイマーが代わりに進める。 */
  private tickFn = (now: number): void => {
    cancelAnimationFrame(this.raf);
    window.clearTimeout(this.wd);
    this.raf = 0;
    this.wd = 0;
    if (this.disposed) return;
    const dt = Math.min(0.033, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    const moving = this.update(dt);
    this.paintAll();
    if (moving) this.arm();
  };

  private arm(): void {
    this.raf = requestAnimationFrame(this.tickFn);
    this.wd = window.setTimeout(() => this.tickFn(performance.now()), 70);
  }

  private kick(): void {
    if (this.raf || this.wd || this.disposed) return;
    this.last = performance.now();
    this.arm();
  }

  isBusy(): boolean {
    return !!this.job;
  }

  destroy(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.clearTimeout(this.wd);
    this.ro?.disconnect();
    this.timers.forEach((t) => window.clearTimeout(t));
    this.svg.remove();
  }
}

/** 静止した 1 本の管（ホームの絵・ステージ選択の飾り）。tube は下から上への色番号。 */
export function tubeSvg(tube: number[], uid: string, opts: { corked?: boolean } = {}): string {
  const tw = 40;
  const th = 132;
  const u = th / 4.6;
  const r = tw / 2 - 1;
  const shape = `M0 0V${f1(th - r)}A${f1(r)} ${f1(r)} 0 0 0 ${tw} ${f1(th - r)}V0Z`;
  const open = `M0 0V${f1(th - r)}A${f1(r)} ${f1(r)} 0 0 0 ${tw} ${f1(th - r)}V0`;
  let cum = 0;
  let liq = '';
  let sym = '';
  for (const L of layersOf(tube)) {
    cum += L.a;
    const y = th - cum * u;
    liq = `<rect x="0" y="${f1(y)}" width="${tw}" height="${f1(th - y)}" fill="${colorOf(L.c)}"/>` + liq;
    sym += `<path d="${symOf(L.c)}" transform="translate(${tw / 2} ${f1(th - (cum - L.a / 2) * u)}) scale(${f1(u * 0.34)})" fill="#fff" opacity=".5"/>`;
  }
  return (
    `<svg class="tube-svg" viewBox="-6 -${f1(u * 0.9)} ${tw + 12} ${f1(th + u * 0.9 + 8)}" aria-hidden="true">` +
    `<clipPath id="ts${uid}"><path d="${shape}"/></clipPath><path d="${shape}" fill="rgba(255,255,255,.55)"/>` +
    `<g clip-path="url(#ts${uid})">${liq}${sym}<rect x="${tw * 0.17}" y="${th * 0.07}" width="${tw * 0.1}" height="${th * 0.62}" rx="${tw * 0.05}" fill="#fff" opacity=".55"/></g>` +
    `<path d="${open}" fill="none" stroke="rgba(115,80,86,.4)" stroke-width="2.4" stroke-linecap="round"/>` +
    `<rect x="-2.5" y="-3.5" width="${tw + 5}" height="6" rx="3" fill="rgba(255,255,255,.8)" stroke="rgba(115,80,86,.4)" stroke-width="1.6"/>` +
    (opts.corked
      ? `<rect x="${f1(tw * 0.13)}" y="${f1(-u * 0.55)}" width="${f1(tw * 0.74)}" height="${f1(u * 0.8)}" rx="${f1(tw * 0.14)}" fill="#d8b38a" stroke="#b58f66" stroke-width="1.4"/>`
      : '') +
    `</svg>`
  );
}
