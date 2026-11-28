import { ALL_LEVELS, starsOf } from '../levels.ts';

const KEY = 'juicesort:v1';
type Rec = { best: number; stars: 1 | 2 | 3 };

/** 保存できない環境（プライベートモードなど）でも落ちないように、メモリへ逃がす。 */
const mem = new Map<string, string>();
const kv = {
  get(k: string): string | null {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return mem.get(k) ?? null;
    }
  },
  set(k: string, v: string): void {
    try {
      window.localStorage.setItem(k, v);
    } catch {
      mem.set(k, v);
    }
  },
  del(k: string): void {
    try {
      window.localStorage.removeItem(k);
    } catch {
      mem.delete(k);
    }
  },
};

export class Progress {
  private data: Record<string, Rec> = {};
  constructor() {
    try {
      const raw = kv.get(KEY);
      const p = raw ? (JSON.parse(raw) as Record<string, Rec>) : {};
      if (p && typeof p === 'object') this.data = p;
    } catch {
      this.data = {};
    }
  }
  private save(): void {
    kv.set(KEY, JSON.stringify(this.data));
  }
  isCleared(id: string): boolean {
    return !!this.data[id];
  }
  stars(id: string): number {
    return this.data[id]?.stars ?? 0;
  }
  best(id: string): number | null {
    return this.data[id]?.best ?? null;
  }
  isUnlocked(id: string): boolean {
    const i = ALL_LEVELS.findIndex((l) => l.id === id);
    if (i < 0) return false;
    return i === 0 || this.isCleared(ALL_LEVELS[i - 1]!.id);
  }
  /** クリアを記録する。★ は多いほうを残す。 */
  record(id: string, moves: number, par: number, hintless: boolean): number {
    const s = Math.min(starsOf(moves, par), hintless ? 3 : 2) as 1 | 2 | 3;
    const p = this.data[id];
    this.data[id] = { best: Math.min(moves, p?.best ?? 1e9), stars: Math.max(s, p?.stars ?? 0) as 1 | 2 | 3 };
    this.save();
    return s;
  }
  total(): number {
    return ALL_LEVELS.reduce((n, l) => n + (this.isCleared(l.id) ? 1 : 0), 0);
  }
  starTotal(): number {
    return ALL_LEVELS.reduce((n, l) => n + this.stars(l.id), 0);
  }
  firstUncleared(): string {
    return (ALL_LEVELS.find((l) => !this.isCleared(l.id)) ?? ALL_LEVELS[ALL_LEVELS.length - 1]!).id;
  }
  unlockAll(): void {
    for (const l of ALL_LEVELS) if (!this.isCleared(l.id)) this.record(l.id, l.par + 99, l.par, true);
  }
  clear(): void {
    this.data = {};
    kv.del(KEY);
  }
}

export const settings = {
  sfx(): boolean {
    return kv.get('juicesort:sfx') !== '0';
  },
  setSfx(v: boolean): void {
    kv.set('juicesort:sfx', v ? '1' : '0');
  },
};
