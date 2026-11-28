import { ALL_LEVELS } from '../../levels.ts';
import { iconGear } from '../icons.ts';
import { openDevSheet, openSettingsSheet } from '../sheets.ts';
import { tubeSvg } from '../tubeview.ts';
import type { Deps } from '../types.ts';

/** ホームの絵。コード製のガラス管が 5 本、ゆらゆら。最後の 1 本は ふたつき。 */
const HERO: number[][] = [
  [0, 0, 1, 1],
  [1, 2, 2, 2],
  [3, 3, 3],
  [2, 4, 4],
  [0, 0, 0, 0],
];
const art = (): string =>
  HERO.map((t, i) => `<div class="hero-tube hero-${i}">${tubeSvg(t, `h${i}`, { corked: i === 4 })}</div>`).join('');

export function renderHome(root: HTMLElement, deps: Deps): () => void {
  const { store } = deps;
  const draw = (): void => {
    const total = store.total();
    root.innerHTML = `
      <div class="app app-home home-screen">
        <div class="home-top">
          <button class="icon-btn settings-btn" type="button" aria-label="設定">${iconGear()}</button>
        </div>
        <div class="home">
          <div class="home-hero" aria-hidden="true">${art()}</div>
          <h1 class="home-title">ジュースならべ</h1>
          <p class="home-sub">いろを ひとつに そろえよう</p>
          <div class="home-buttons">
            <button class="home-btn primary resume-btn" type="button">${total > 0 ? 'つづきから' : 'はじめる'}</button>
            <button class="home-btn select-btn" type="button">ステージをえらぶ</button>
          </div>
          <p class="home-progress">クリア ${total} / ${ALL_LEVELS.length} ・ ★ ${store.starTotal()}</p>
        </div>
        <button class="dev-pill" type="button">テスト用</button>
      </div>`;
  };
  draw();
  const onClick = (ev: Event): void => {
    const t = ev.target as HTMLElement;
    if (t.closest('.resume-btn')) deps.go({ screen: 'play', levelId: store.firstUncleared() });
    else if (t.closest('.select-btn')) deps.go({ screen: 'select' });
    else if (t.closest('.settings-btn')) openSettingsSheet();
    else if (t.closest('.dev-pill')) openDevSheet(store, draw);
  };
  root.addEventListener('click', onClick);
  return () => root.removeEventListener('click', onClick);
}
