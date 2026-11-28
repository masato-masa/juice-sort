import { defineConfig } from 'vite';

// GitHub Pages のプロジェクトページは /juice-sort/ 配下。本番ビルドだけベースパスを付ける。
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/juice-sort/' : '/',
}));
