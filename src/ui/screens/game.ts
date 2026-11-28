import { getLevel, nextLevelId, tubesOf } from '../../levels.ts';
import { isComplete, isSolved, legalMoves, pourAmount } from '../../sort.ts';
import { iconBack, iconGear, iconHelp, iconHint, iconReset } from '../icons.ts';
import { openHelpSheet, openSettingsSheet } from '../sheets.ts';
import { sfx } from '../sfx.ts';
import { askDead, askHint } from '../solver.ts';
import type { Deps } from '../types.ts';
import { BoardView } from '../tubeview.ts';

const stars = (n: number): string => [0, 1, 2].map((i) => `<span class="star${i < n ? ' on' : ''}">★</span>`).join('');

export function renderGame(root: HTMLElement, levelId: string, deps: Deps): () => void {
  const def = getLevel(levelId);
  if (!def) {
    deps.go({ screen: 'home' });
    return () => {};
  }
  const level = def;
  const next = nextLevelId(level.id);
  let moves = 0;
  let selected = -1;
  let busy = false;
  let cleared = false;
  let usedHint = false;
  let disposed = false;
  let seq = 0;
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number): void => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (!disposed) fn();
    }, ms);
    timers.add(id);
  };

  root.innerHTML = `
    <div class="app app-game game-screen">
      <header class="header">
        <div class="header-row">
          <div class="header-left"><button class="icon-btn back-btn" type="button" aria-label="もどる">${iconBack()}</button></div>
          <h1 class="title">${level.id}</h1>
          <div class="header-actions">
            <button class="icon-btn help-btn" type="button" aria-label="遊びかた">${iconHelp()}</button>
            <button class="icon-btn settings-btn" type="button" aria-label="設定">${iconGear()}</button>
          </div>
        </div>
        <div class="status-bar">
          <span class="stat"><span class="stat-label">てすう</span><span class="stat-num moves">0</span></span>
          <span class="stat"><span class="stat-label">さいたん</span><span class="stat-num">${level.par}</span></span>
        </div>
      </header>
      <div class="board-wrap">
        <div class="board-host"></div>
        <div class="toast" hidden></div>
      </div>
      <footer class="footer">
        <button class="tool retry-btn" type="button" aria-label="やりなおし">${iconReset()}</button>
        <button class="tool hint-btn" type="button" aria-label="ヒント">${iconHint()}</button>
      </footer>
      <div class="overlay game-message" hidden>
        <div class="sheet message-card">
          <p class="message-title">できた!</p>
          <p class="message-stars"></p>
          <p class="message-sub"></p>
          <div class="message-buttons">
            <button class="sheet-btn next-btn" type="button">つぎへ</button>
            <button class="sheet-btn quiet again-btn" type="button">もういちど</button>
            <button class="sheet-btn quiet select-btn" type="button">ステージへ</button>
          </div>
        </div>
      </div>
    </div>`;
  const q = <T extends HTMLElement>(sel: string): T => root.querySelector<T>(sel)!;
  const view = new BoardView(q('.board-host'), tubesOf(level));
  const toastEl = q('.toast');
  const movesEl = q('.moves');
  const msg = q('.game-message');
  const retryBtn = q('.retry-btn');
  if (!next) q('.next-btn').setAttribute('hidden', '');

  view.events.onPour = (sec, from, to) => sfx.pour(sec, from, to);
  view.events.onCork = () => sfx.cork();

  const refresh = (): void => {
    movesEl.textContent = String(moves);
  };
  refresh();

  let toastTimer = 0;
  const toast = (text: string, ms = 2200): void => {
    window.clearTimeout(toastTimer);
    toastEl.textContent = text;
    toastEl.hidden = false;
    if (ms > 0) toastTimer = window.setTimeout(() => (toastEl.hidden = true), ms);
  };
  const hideToast = (): void => {
    window.clearTimeout(toastTimer);
    toastEl.hidden = true;
  };
  const stuck = (): void => {
    toast('もう そろえられません。やりなおそう', 0);
    retryBtn.classList.add('nudge');
  };

  const setSel = (i: number): void => {
    selected = i;
    view.select(i);
  };

  /** 注いでいる間のタップは 2 回（1 手ぶん）まで覚えておき、終わったらすぐ順に処理する。 */
  const pending: number[] = [];
  function tap(i: number): void {
    if (cleared || !msg.hidden) return;
    if (busy) {
      if (pending.length < 2) pending.push(i);
      return;
    }
    void tapNow(i);
  }

  async function tapNow(i: number): Promise<void> {
    await tapCore(i);
    if (!disposed && !busy && !cleared && pending.length) void tapNow(pending.shift()!);
  }

  async function tapCore(i: number): Promise<void> {
    if (busy || cleared || !msg.hidden) return;
    view.mark(null, null);
    const t = view.tubes[i]!;
    if (selected < 0) {
      if (!t.length || isComplete(t)) {
        view.shake(i);
        sfx.wrong();
        return;
      }
      hideToast();
      setSel(i);
      sfx.pick();
      return;
    }
    if (i === selected) {
      setSel(-1);
      sfx.drop();
      return;
    }
    if (pourAmount(view.tubes, selected, i) > 0) {
      const a = selected;
      selected = -1;
      busy = true;
      const mySeq = ++seq;
      await view.pour(a, i);
      if (disposed) return;
      busy = false;
      moves++;
      refresh();
      if (isSolved(view.tubes)) return win();
      if (!legalMoves(view.tubes).length) return stuck();
      void askDead(view.tubes).then((r) => {
        if (!disposed && mySeq === seq && r.dead && !cleared) stuck();
      });
      return;
    }
    // 注げない: 中身のある管なら持ちかえ、そうでなければ ぷるっ
    if (t.length && !isComplete(t)) {
      setSel(i);
      sfx.pick();
    } else {
      view.shake(i);
      sfx.wrong();
    }
  }

  function win(): void {
    cleared = true;
    const s = deps.store.record(level.id, moves, level.par, !usedHint);
    sfx.clear();
    view.tubes.forEach((_, i) => view.hop(i, i * 70));
    later(() => {
      q('.message-stars').innerHTML = stars(s);
      q('.message-sub').textContent = `${moves} 手 ／ さいたん ${level.par} 手${usedHint ? '  ・ ヒントを つかった' : ''}`;
      msg.hidden = false;
    }, view.tubes.length * 70 + 750);
  }

  async function hint(): Promise<void> {
    if (busy || cleared || !msg.hidden) return;
    usedHint = true;
    setSel(-1);
    view.mark(null, null);
    const my = ++seq;
    const slow = window.setTimeout(() => toast('かんがえ中…', 0), 220);
    const r = await askHint(view.tubes);
    window.clearTimeout(slow);
    if (disposed || my !== seq) return;
    if (r.dead || !r.move) {
      if (r.dead) stuck();
      else toast('ヒントを みつけられません');
      return;
    }
    sfx.hint();
    setSel(r.move[0]);
    view.mark(r.move[0], r.move[1]);
    hideToast();
  }

  const onClick = (ev: Event): void => {
    const t = ev.target as HTMLElement;
    if (t.closest('.back-btn')) deps.go({ screen: 'select' });
    else if (t.closest('.help-btn')) openHelpSheet();
    else if (t.closest('.settings-btn')) openSettingsSheet();
    else if (t.closest('.retry-btn')) {
      if (busy) return;
      deps.go({ screen: 'play', levelId: level.id });
    } else if (t.closest('.hint-btn')) void hint();
    else if (t.closest('.next-btn') && next) deps.go({ screen: 'play', levelId: next });
    else if (t.closest('.again-btn')) deps.go({ screen: 'play', levelId: level.id });
    else if (t.closest('.select-btn')) deps.go({ screen: 'select' });
  };
  const onDown = (ev: PointerEvent): void => {
    const g = (ev.target as Element).closest<SVGElement>('.tube');
    if (g) tap(Number(g.dataset.i));
  };
  root.addEventListener('click', onClick);
  const host = q('.board-host');
  host.addEventListener('pointerdown', onDown);

  return () => {
    disposed = true;
    timers.forEach((t) => window.clearTimeout(t));
    window.clearTimeout(toastTimer);
    root.removeEventListener('click', onClick);
    host.removeEventListener('pointerdown', onDown);
    view.destroy();
  };
}
