// Renders the PNG app icons from the logo. Only needed when the logo changes. Uses the installed Chrome.
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const svg = readFileSync(new URL('../public/favicon.svg', import.meta.url), 'utf8'), square = svg.replace(' rx="15"', '');
const b = await chromium.launch({ channel: 'chrome' });
for (const [name, px, src, pad] of [['icon-192', 192, svg, 0], ['icon-512', 512, svg, 0], ['icon-maskable-512', 512, square, 0.1], ['apple-touch-icon', 180, square, 0.04]]) {
  const p = await b.newPage({ viewport: { width: px, height: px } });
  await p.setContent(`<style>*{margin:0}body{background:${pad ? '#1f8a4c' : 'transparent'};padding:${px * pad}px}svg{display:block;width:${px * (1 - 2 * pad)}px}</style>${src}`);
  await p.screenshot({ path: new URL(`../public/${name}.png`, import.meta.url).pathname, omitBackground: true });
}
await b.close();
