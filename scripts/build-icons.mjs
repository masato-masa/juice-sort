// アプリアイコン: 地の上にガラス管 3 本。  node scripts/build-icons.mjs
import { createRequire } from 'node:module';
const sharp = createRequire(import.meta.url)('sharp');
const tube = (x, cols) => {
  let liq = '';
  cols.forEach((c, i) => (liq += `<rect x="${x}" y="${66 - (i + 1) * 11}" width="16" height="11.5" fill="${c}"/>`));
  return `<clipPath id="c${x}"><path d="M${x} 20V${66}a8 8 0 0 0 16 0V20Z"/></clipPath><g clip-path="url(#c${x})">${liq}<rect x="${x + 3}" y="22" width="3" height="34" rx="1.5" fill="#fff" opacity=".55"/></g>` +
    `<path d="M${x} 20V66a8 8 0 0 0 16 0V20" fill="none" stroke="#735056" stroke-opacity=".45" stroke-width="2" stroke-linecap="round"/>` +
    `<rect x="${x - 2}" y="18" width="20" height="4" rx="2" fill="#fff" stroke="#735056" stroke-opacity=".45"/>`;
};
const svg = (size) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">` +
  `<rect width="100" height="100" fill="#f6f5ef"/><rect x="8" y="8" width="84" height="84" rx="18" fill="#fff"/>` +
  tube(22, ['#ef5b5b', '#ef5b5b', '#4a7de8', '#4a7de8']) + tube(42, ['#8bd04f', '#8bd04f', '#8bd04f', '#8bd04f']) + tube(62, ['#4a7de8', '#f4d24b', '#f4d24b', '#ef5b5b']) +
  `</svg>`;
for (const [size, name] of [[192, 'icon-192.png'], [512, 'icon-512.png'], [180, 'apple-touch-icon.png'], [64, 'favicon.png']]) {
  await sharp(Buffer.from(svg(size))).png({ compressionLevel: 9 }).toFile(`public/${name}`);
}
console.log('icons done');
