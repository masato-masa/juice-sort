// 効果音は WebAudio で合成する（音声ファイルを持たない）。URL に ?mute を付けると鳴らさない。
import { settings } from './storage.ts';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const forceMute = typeof location !== 'undefined' && new URLSearchParams(location.search).has('mute');
let on = !forceMute && settings.sfx();

export const isOn = (): boolean => on;
export function setOn(v: boolean): void {
  on = v && !forceMute;
  settings.setSfx(v);
}

function audio(): AudioContext | null {
  if (!on) return null;
  try {
    if (!ctx) {
      ctx = new AudioContext();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 20;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.15;
      master = ctx.createGain();
      master.gain.value = 0.85;
      master.connect(comp).connect(ctx.destination);
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

const last: Record<string, number> = {};
const gate = (k: string, ms: number): boolean => {
  const n = performance.now();
  if (n - (last[k] ?? -1e9) < ms) return false;
  last[k] = n;
  return true;
};

function tone(freq: number, dur: number, type: OscillatorType, vol: number, at = 0, slideTo?: number, lp = 0): void {
  const c = audio();
  if (!c || !master) return;
  const t0 = c.currentTime + at;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  if (lp) {
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = lp;
    o.connect(f).connect(g);
  } else o.connect(g);
  g.connect(master);
  o.start(t0);
  o.stop(t0 + dur + 0.03);
}

const buzz = (ms: number | number[]): void => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* 無視 */
  }
};

let noiseBuf: AudioBuffer | null = null;

/** 水の音: 細い流れ（帯域をしぼったノイズ）に、コポコポ（周波数が上がるまるい音）を重ねる。
 *  注ぎ先がいっぱいになるほど音が高くなる。from/to は 0〜1 の水位。 */
function gurgle(sec: number, from: number, to: number): void {
  const c = audio();
  if (!c || !master) return;
  const t0 = c.currentTime;
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 1.4;
  bp.frequency.setValueAtTime(900 + from * 900, t0);
  bp.frequency.linearRampToValueAtTime(900 + to * 900, t0 + sec);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(0.05, t0 + 0.05);
  g.gain.setValueAtTime(0.05, t0 + Math.max(0.06, sec - 0.06));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + sec);
  src.connect(bp).connect(g).connect(master);
  src.start(t0);
  src.stop(t0 + sec + 0.03);
  let t = 0;
  let i = 0;
  while (t < sec - 0.03) {
    const k = from + (to - from) * (t / sec);
    const f = 260 + k * 520 + (i % 3) * 38;
    tone(f, 0.07, 'sine', 0.06, t, f * 1.55);
    t += 0.058 + ((i * 37) % 5) * 0.006;
    i++;
  }
}

export const sfx = {
  /** 管を持ち上げた */
  pick(): void {
    if (!gate('pick', 40)) return;
    tone(430, 0.09, 'sine', 0.08, 0, 640, 3000);
    buzz(6);
  },
  /** 持ち上げた管を戻した */
  drop(): void {
    if (!gate('drop', 40)) return;
    tone(520, 0.08, 'sine', 0.06, 0, 360, 3000);
  },
  /** 注ぐ。sec 秒間、水位 from → to */
  pour(sec: number, from: number, to: number): void {
    gurgle(sec, from, to);
    buzz([8, 40, 6, 50, 5]);
  },
  /** 注げなかった */
  wrong(): void {
    if (!gate('wrong', 80)) return;
    tone(210, 0.14, 'triangle', 0.08, 0, 150, 900);
    buzz(22);
  },
  /** 管がそろって栓がついた */
  cork(): void {
    tone(760, 0.11, 'sine', 0.1, 0, 170, 2600);
    tone(1500, 0.04, 'square', 0.03, 0, 800, 3000);
    tone(1046.5, 0.22, 'sine', 0.05, 0.07, 0, 4000);
    buzz(20);
  },
  hint(): void {
    tone(880, 0.12, 'sine', 0.08, 0, 0, 3000);
    tone(1318.5, 0.2, 'sine', 0.07, 0.1, 0, 3000);
    buzz(10);
  },
  clear(): void {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
      tone(f, 0.34, 'triangle', 0.1, i * 0.09, 0, 3400);
      tone(f * 2, 0.2, 'sine', 0.03, i * 0.09 + 0.02);
    });
    tone(1568, 0.7, 'sine', 0.05, 0.5);
    buzz(60);
  },
};
