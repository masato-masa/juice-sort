// ソルバーの呼び出し口。Worker が使えなければ、同じ処理をその場で（少し待ってから）走らせる。
import { hint, solve, type Tubes } from '../sort.ts';

export interface HintResult {
  move: [number, number] | null;
  dead: boolean;
  optimal: boolean;
}

let worker: Worker | null | undefined;
let seq = 0;
const waiting = new Map<number, (v: any) => void>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('../solver.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<{ id: number }>) => {
      waiting.get(ev.data.id)?.(ev.data);
      waiting.delete(ev.data.id);
    };
    worker.onerror = () => {
      worker = null;
      // 返事待ちはその場で解く
      for (const [id, fn] of waiting) fn({ id, fallback: true });
      waiting.clear();
    };
  } catch {
    worker = null;
  }
  return worker;
}

function run<T>(kind: 'hint' | 'dead', tubes: Tubes, sync: () => T): Promise<T> {
  const w = getWorker();
  if (!w) return new Promise((res) => setTimeout(() => res(sync()), 30));
  const id = ++seq;
  return new Promise((res) => {
    waiting.set(id, (v) => (v.fallback ? res(sync()) : res(v as T)));
    w.postMessage({ id, kind, tubes });
  });
}

export const askHint = (t: Tubes): Promise<HintResult> => run('hint', t, () => hint(t));
export const askDead = (t: Tubes): Promise<{ dead: boolean }> => run('dead', t, () => ({ dead: solve(t, { maxNodes: 150_000 }).dead }));
