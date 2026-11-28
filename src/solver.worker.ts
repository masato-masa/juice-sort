// 重い探索（ヒント・行き止まり判定）を画面と別のスレッドで走らせる。
import { hint, solve, type Tubes } from './sort.ts';

self.onmessage = (ev: MessageEvent<{ id: number; kind: 'hint' | 'dead'; tubes: Tubes }>) => {
  const { id, kind, tubes } = ev.data;
  if (kind === 'hint') self.postMessage({ id, kind, ...hint(tubes) });
  else self.postMessage({ id, kind, dead: solve(tubes, { maxNodes: 150_000 }).dead });
};
