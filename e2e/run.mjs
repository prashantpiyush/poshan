/**
 * End-to-end checks against the production build (run `npm run build` first).
 *   npm run test:e2e              Google Chrome, Open Food Facts answered from fixtures
 *   LIVE=<barcode> PART=camera ... scan that barcode against the real Open Food Facts
 *   BROWSER=webkit ...            Safari's engine (needs `npx playwright-core install webkit`)
 *   SHOTS=/some/dir ...           also save screenshots
 *   PART=scan ...                 one part only; otherwise all parts run side by side (JOBS, default 4)
 */
import { chromium, webkit, devices } from 'playwright-core';
import { writeBarcode } from 'zxing-wasm/writer';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';

const PARTS = ['diary', 'recipes', 'camera', 'products', 'history', 'install', 'session', 'iphone'], PART = process.env.PART;
if (!PART) {
  const queue = [...PARTS]; let bad = 0;
  const next = async () => { for (let p; (p = queue.shift());) await new Promise((done) => { let out = ''; const c = spawn(process.execPath, [new URL(import.meta.url).pathname], { env: { ...process.env, PART: p } }); c.stdout.on('data', (d) => (out += d)); c.stderr.on('data', (d) => (out += d)); const limit = setTimeout(() => { out += `  FAIL  ${p} did not finish within 60 s\n`; c.kill(); setTimeout(() => c.kill('SIGKILL'), 5000).unref(); }, 60000); c.on('close', (code) => { clearTimeout(limit); if (code !== 0) bad++; process.stdout.write(out); done(); }); }); };
  await Promise.all(Array.from({ length: Number(process.env.JOBS ?? 4) }, next));
  console.log(bad ? `\n${bad} part(s) failed` : '\nAll passed'); process.exit(bad ? 1 : 0);
}
const WK = process.env.BROWSER === 'webkit', LIVE = !!process.env.LIVE, SHOTS = process.env.SHOTS;
const tmp = mkdtempSync(join(tmpdir(), 'diary-e2e-')), site = join(tmp, 'site'), DIST = process.env.DIST ?? new URL('../dist', import.meta.url).pathname;
cpSync(DIST, site, { recursive: true });
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json' };
const server = createServer((q, r) => {
  const path = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  if (!path.startsWith('/poshan/')) { r.writeHead(404); return r.end(); } // a project site on GitHub Pages lives in a subfolder
  const p = normalize(path.slice(7)), f = join(site, p === '/' ? 'index.html' : p);
  if (!f.startsWith(site) || !existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }); r.end(readFileSync(f));
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const URL_ = `http://localhost:${server.address().port}/poshan/`;

// Stands in for the camera: a small, slightly soft, low-contrast, noisy barcode in a 1080p picture, like a hand-held pack.
async function fakeCamera(code) {
  const { symbol } = await writeBarcode(code, { format: 'EAN13' });
  const W = 1920, H = 1080, k = 2, img = new Float32Array(W * H).fill(120), x0 = Math.floor((W - symbol.width * k) / 2);
  for (let y = 470; y < 610; y++) for (let x = -24; x < symbol.width * k + 24; x++) img[y * W + x0 + x] = x >= 0 && x < symbol.width * k && symbol.data[Math.floor(x / k)] < 128 ? 85 : 153;
  const Y = Buffer.alloc(W * H); let seed = 7;
  for (let i = 1; i < W * H - 1; i++) { seed = (seed * 16807) % 2147483647; Y[i] = 0.25 * img[i - 1] + 0.5 * img[i] + 0.25 * img[i + 1] + (seed / 2147483647 - 0.5) * 16; }
  const f = join(tmp, 'cam.y4m');
  const frame = Buffer.concat([Buffer.from('FRAME\n'), Y, Buffer.alloc((W * H) / 2, 128)]);
  writeFileSync(f, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420mpeg2\n`), ...Array(3).fill(frame)]));
  return f;
}
// Fictional products; codes starting with 2 are reserved for in-store use, so they belong to no real product.
const NOODLES = process.env.LIVE || '2000000001012', COLA = '2000000001029', UNKNOWN = '2000000009995';
const camera = WK ? '' : await fakeCamera(NOODLES);
const launch = async () => WK ? await webkit.launch({ timeout: 15000 }) : await chromium.launch({ timeout: 15000, channel: 'chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${camera}`] });
let browser;

const errors = [], outside = new Set();
async function context(opts = {}) {
  const c = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true, locale: 'en-IN', serviceWorkers: PART === 'install' ? 'allow' : 'block', /* a service worker can bypass the fixtures */ ...(!WK && { permissions: ['camera'] }), ...opts });
  if (!LIVE) await c.route('https://world.openfoodfacts.org/**', (r) => {
    const f = new URL(`../tests/fixtures/off-${r.request().url().match(/product\/(\d+)/)[1]}.json`, import.meta.url);
    return existsSync(f) ? r.fulfill({ json: { status: 'success', product: JSON.parse(readFileSync(f, 'utf8')) }, headers: { 'access-control-allow-origin': '*' } }) : r.fulfill({ status: 404, json: { status: 'failure' }, headers: { 'access-control-allow-origin': '*' } });
  });
  if (!LIVE) await c.route('https://images.openfoodfacts.org/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
  c.on('page', (p) => { p.setDefaultTimeout(12000); p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && !/404|ERR_INTERNET|Failed to load resource/.test(m.text()) && errors.push(m.text())); });
  c.on('request', (r) => { const h = new URL(r.url()).host; if (/^https?:/.test(r.url()) && !h.startsWith('localhost')) outside.add(h); });
  return c;
}
let failed = 0;
async function step(name, fn) { try { await fn(); console.log(`  ok    ${name}`); } catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${String(e.message).split('\n').slice(0, 6).join('\n        ')}`); if (SHOTS) await page.screenshot({ path: join(SHOTS, `fail-${failed}.png`) }).catch(() => {}); for (let i = 0; i < 6 && (await page.locator('dialog[open]').count().catch(() => 0)); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(150); } } }
const shot = async (n) => { if (SHOTS) { await page.waitForTimeout(250); await page.screenshot({ path: join(SHOTS, `${n}.png`) }); } };

// Chrome sometimes stalls while starting when several copies launch together, before any page is open. Try once more.
let ctx, page;
for (let attempt = 1; !page; attempt++) {
  let timer;
  const start = (async () => { browser = await launch(); ctx = await context(); return ctx.newPage(); })();
  start.catch(() => {});
  try { page = await Promise.race([start, new Promise((_, no) => { timer = setTimeout(() => no(new Error('the browser did not start')), 15000); })]); }
  catch (e) { if (attempt === 2) throw e; console.log(`  note  ${e.message.split('\n')[0]}; trying again`); void browser?.close().catch(() => {}); }
  finally { clearTimeout(timer); }
}
const dlg = () => page.locator('dialog[open]').last();
const btn = (n, root = page) => root.getByRole('button', { name: n, exact: true });
const fill = (l, v, root = dlg()) => root.getByLabel(l, { exact: true }).or(root.getByLabel(new RegExp(`^${l}( \\*)?$`))).first().fill(v);
const pick = (l, v) => dlg().getByLabel(l, { exact: true }).selectOption(v);
const meal = (m) => page.locator(`[data-meal=${m}]`);
const nav = async (n) => { await page.getByRole('navigation', { name: 'Main' }).locator('visible=true').getByRole('link', { name: n, exact: true }).click(); await page.locator('h1').filter({ hasText: n === 'Diary' ? /./ : n }).first().waitFor(); if (n === 'Diary') await page.locator('[data-meal]').first().waitFor(); };
const closed = () => page.waitForFunction(() => !document.querySelector('dialog[open]') && !history.state?.sheet) /* the sheet's history entry is removed just after it closes */;
const see = (loc, text) => loc.filter({ hasText: text }).first().waitFor({ timeout: 8000 });
const preview = async (re) => { const p = dlg().getByTestId('preview'); await p.filter({ hasText: re }).waitFor({ timeout: 4000 }); };
const day = (n) => page.evaluate((k) => { const d = new Date(); d.setDate(d.getDate() + k); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }, n);
const newFood = async (o) => { await nav('Foods'); await btn('New food').click(); await btn('Enter by hand', dlg()).click(); await fill('Food name', o.name); if (o.type) await pick('Food type', o.type); if (o.size) await fill('1 serving is', o.size); if (o.sizeUnit) await pick('Serving unit', o.sizeUnit); for (const [b, vals] of Object.entries(o.n)) { await btn(new RegExp(`^${b}`), dlg()).click(); for (const [k, v] of Object.entries(vals)) await fill(k, v); } if (o.pref) await pick('Preferred entry unit', o.pref); await btn('Save food', dlg()).click(); await closed(); };
const addFood = async (m, food, qty, unit) => { await nav('Diary'); await btn('Add Food', meal(m)).click(); await dlg().getByRole('searchbox').fill(food); await dlg().locator('li button').filter({ hasText: food }).first().click(); if (unit) await pick('Unit', unit); await fill('Quantity', qty); };
const toDiary = async () => { await btn('Add to Diary', dlg()).click(); await closed(); };

const biscuit = () => newFood({ name: 'Marie biscuit', size: '20', sizeUnit: 'g', pref: 'serving', n: { 'Per 100 g': { Calories: '480', Protein: '7' }, 'Per serving': { Calories: '96' } } });
const seed = async () => { await btn('Quick Add', meal('lunch')).click(); await fill('Food name', 'Veg pulao – lunch'); await fill('Calories', '300'); await toDiary(); await biscuit(); await nav('Diary'); };
const oldDal = async () => { await page.goto(`${URL_}#/diary?date=${await day(-3)}`); await btn('Quick Add', meal('dinner')).click(); await fill('Food name', 'Old dal'); await fill('Calories', '1800'); await toDiary(); await see(meal('dinner'), 'Old dal'); };

let backup;
const parts = {
async diary() {
  await step('opens on today’s diary with four meals', async () => { await see(page.locator('h1'), 'Today'); assert.equal(await page.locator('[data-meal]').count(), 4); });
  await step('Quick Add logs homemade food without creating a food', async () => {
    await btn('Quick Add', meal('lunch')).click();
    assert.equal(await page.evaluate(() => document.activeElement.closest('div').parentElement.textContent.includes('Food name')), true, 'name is focused');
    await shot('quick-add');
    await fill('Food name', 'Homemade vegetable pulao'); await fill('Quantity', '1.5'); await fill('Calories', '96'); await fill('Protein', '4'); await preview(/144 kcal/);
    assert.equal(await dlg().getByLabel('Also save this food to my food database.').isChecked(), false);
    await toDiary(); await see(meal('lunch'), 'Homemade vegetable pulao'); await nav('Foods'); await see(page.locator('main'), 'Your food database is empty'); await nav('Diary');
  });
  await step('rename and edit an entry; quantity rescales corrections', async () => {
    const row = () => meal('lunch').getByTestId('entry').first();
    await row().click(); await fill('Food name', 'Veg pulao – lunch'); await fill('Calories', '150'); await btn('Save changes', dlg()).click(); await closed(); await see(row(), 'Veg pulao – lunch'); await see(row(), '150');
    await row().click(); await fill('Quantity', '3'); assert.equal(await dlg().getByLabel('Calories', { exact: true }).first().inputValue(), '300'); await btn('Save changes', dlg()).click(); await closed(); await see(row(), '300');
  });
  await step('Quick Add: unit follows the basis tab, both ways, with no serving size section', async () => {
    const unit = () => dlg().getByLabel('Unit', { exact: true }).inputValue(), qty = () => dlg().getByLabel(/^Quantity/).inputValue();
    await btn('Quick Add', meal('snacks')).click(); await fill('Food name', 'Mystery'); assert.equal(await dlg().getByText('Serving size').count(), 0);
    await btn(/^Per 100 g/, dlg()).click(); assert.deepEqual([await unit(), await qty()], ['g', '100']); await fill('Calories', '200'); await fill('Quantity', '50'); await preview(/100 kcal/);
    await btn(/^Per 100 ml/, dlg()).click(); assert.equal(await unit(), 'ml'); await see(dlg(), 'Your values are under “Per 100 g”'); await btn('Add to Diary', dlg()).click(); await see(dlg().getByRole('alert'), 'switch back');
    await btn(/^Per serving/, dlg()).click(); assert.equal(await unit(), 'serving'); await pick('Unit', 'g'); assert.equal(await btn(/^Per 100 g/, dlg()).getAttribute('aria-pressed'), 'true'); await preview(/100 kcal/);
    await pick('Unit', 'piece'); await fill('Quantity', '2'); await fill('Calories', '70'); await preview(/140 kcal/);
    await page.keyboard.press('Escape'); await closed();
  });
  await step('foods: independent profiles, 10 g = 48 kcal, 1.5 servings = 144 kcal', async () => {
    await biscuit();
    await addFood('breakfast', 'Marie', '1.5'); assert.equal(await dlg().getByLabel('Unit', { exact: true }).inputValue(), 'serving'); await preview(/144 kcal/); await toDiary();
    await addFood('snacks', 'Marie', '10', 'g'); await preview(/48 kcal/); await toDiary(); await see(meal('breakfast'), 'Marie biscuit'); await see(meal('snacks'), 'Marie biscuit');
  });
  await step('liquid: 150 ml of milk = 90 kcal', async () => { await newFood({ name: 'Milk', type: 'liquid', n: { 'Per 100 ml': { Calories: '60' } } }); await addFood('breakfast', 'Milk', '150'); assert.equal(await dlg().getByLabel('Unit', { exact: true }).inputValue(), 'ml'); await preview(/90 kcal/); await toDiary(); });
  await step('unconvertible unit explains what is missing', async () => { await addFood('snacks', 'Milk', '10', 'g'); await see(dlg(), 'Enter both the weight and the volume of a serving'); await page.keyboard.press('Escape'); await closed(); });
  await step('new food form has no ingredients or allergens', async () => { await nav('Foods'); await btn('New food').click(); await btn('Enter by hand', dlg()).click(); assert.equal(await dlg().getByText('Ingredients and allergens').count(), 0); await page.keyboard.press('Escape'); await closed(); await nav('Diary'); });
  await step('clicking outside or pressing Escape discards a form without asking', async () => {
    const start = async () => { await btn('Quick Add', meal('dinner')).click(); await fill('Food name', 'Unsaved'); };
    await start(); await page.mouse.click(5, 5); await closed(); await start(); await page.keyboard.press('Escape'); await closed();
    await start(); const b = await dlg().getByLabel(/^Food name/).boundingBox(); await page.mouse.move(b.x + 60, b.y + 10); await page.mouse.down(); await page.mouse.move(5, 5); await page.mouse.up(); await page.waitForTimeout(200); assert.equal(await page.locator('dialog[open]').count(), 1, 'dragging a text selection out must not close it');
    await btn('Close', dlg()).click(); await closed(); assert.equal(await meal('dinner').getByTestId('entry').count(), 0);
  });
  await step('daily totals and remaining calories', async () => { const v = page.getByTestId('day-calories').locator('visible=true'); await see(v, '582'); await see(page.getByTestId('remaining').locator('visible=true'), '1,418'); await shot('diary-desktop'); });
  await step('editing a food does not change history; editing an entry does not change the food', async () => {
    await nav('Foods'); await page.locator('li button').filter({ hasText: 'Milk' }).first().click(); await btn('Edit', dlg()).click(); await fill('Calories', '999'); await btn('Save food', dlg()).click(); await closed();
    await nav('Diary'); await see(meal('breakfast').getByTestId('entry').filter({ hasText: 'Milk' }), '90');
    await meal('breakfast').getByTestId('entry').filter({ hasText: 'Milk' }).click(); await fill('Calories', '5'); await btn('Save changes', dlg()).click(); await closed(); await nav('Foods'); await see(page.locator('main li'), '999 kcal per 100 ml');
  });
  await step('data survives a reload', async () => { await page.goto(URL_); await page.reload(); await see(meal('lunch'), 'Veg pulao – lunch'); });
},
async recipes() {
  await biscuit();
  await step('manual recipe: 1200 kcal in 800 g = 150 per 100 g, 300 per 200 g serving', async () => {
    await nav('Recipes'); await btn('New recipe').click(); await fill('Recipe name', 'Vegetable pulao'); await btn('Enter totals', dlg()).click(); await fill('Calories', '1200'); await fill('Total cooked weight', '800'); await fill('Serving size', '200'); await pick('Usually logged in', 'serving');
    await see(page.getByTestId('per100-calories'), '150'); await see(page.getByTestId('serving-calories'), '300'); await btn('Save recipe', dlg()).click(); await closed(); await see(page.locator('main'), 'Manual nutrition');
    await addFood('dinner', 'Vegetable pulao', '2'); await preview(/600 kcal/); await toDiary();
  });
  await step('ingredient recipe', async () => {
    await nav('Recipes'); await btn('New recipe').click(); await fill('Recipe name', 'Biscuit pudding'); await btn('Add ingredient', dlg()).click(); await dlg().locator('li button').filter({ hasText: 'Marie' }).click(); await dlg().getByLabel('Marie biscuit unit').selectOption('g'); await dlg().getByLabel('Marie biscuit quantity').fill('200'); await fill('Total cooked weight', '480');
    await see(page.getByTestId('per100-calories'), '200'); await shot('recipe-desktop'); await btn('Save recipe', dlg()).click(); await closed(); await see(page.locator('main'), '1 ingredient');
  });
  await step('a built-in dish can be an ingredient, and picking one never logs it', async () => {
    await nav('Recipes'); await btn('New recipe').click(); await fill('Recipe name', 'Thali'); await btn('Add ingredient', dlg()).click(); await dlg().getByRole('searchbox').fill('dal tadka'); assert.equal(await btn('Add Dal tadka now', dlg()).count(), 0); await shot('pick-ingredient');
    await dlg().locator('li button').filter({ hasText: 'Dal tadka' }).click(); await dlg().getByLabel('Dal tadka unit').selectOption('g'); await dlg().getByLabel('Dal tadka quantity').fill('400'); await fill('Total cooked weight', '400'); await see(page.getByTestId('per100-calories'), '96'); await btn('Save recipe', dlg()).click(); await closed();
  });
  await step('+ logs the usual amount of a recipe or saved food, and opens the form when it cannot be calculated', async () => {
    const plus = async (q, name) => { await btn('Add Food', meal('breakfast')).click(); await dlg().getByRole('searchbox').fill(q); await btn(`Add ${name} now`, dlg()).click(); }, row = (name) => meal('breakfast').getByTestId('entry').filter({ hasText: name });
    await newFood({ name: 'Mystery laddu', n: {} }); await nav('Diary');
    await plus('pulao', 'Vegetable pulao'); await closed(); await see(row('Vegetable pulao'), '300'); await plus('marie', 'Marie biscuit'); await closed(); await see(row('Marie biscuit'), '96');
    await plus('mystery', 'Mystery laddu'); await see(dlg(), 'no nutrition values'); await btn('Close', dlg()).click(); await closed(); assert.equal(await row('Mystery laddu').count(), 0);
  });
  await step('cancelling Edit usual values returns to the form as it was; saving changes only later entries', async () => {
    await btn('Add Food', meal('breakfast')).click(); await dlg().getByRole('searchbox').fill('marie'); await dlg().locator('li button').filter({ hasText: 'Marie biscuit' }).first().click(); await fill('Quantity', '3'); await shot('log-desktop');
    const back = () => page.waitForFunction(() => document.querySelectorAll('dialog[open]').length === 1);
    await btn('Edit usual values', dlg()).click(); await fill('Food name', 'Oops'); await btn('Close', dlg()).click(); await back(); assert.equal(await dlg().getByLabel(/^Quantity/).inputValue(), '3'); await see(dlg().locator('h2'), 'Marie biscuit'); await preview(/288 kcal/);
    await btn('Edit usual values', dlg()).click(); await btn(/^Per serving/, dlg()).first().click(); await fill('Calories', '100'); await btn('Save food', dlg()).click(); await back(); await preview(/100 kcal/); await toDiary();
    await see(meal('breakfast').getByTestId('entry').filter({ hasText: 'Marie biscuit' }), '96'); await see(meal('breakfast').getByTestId('entry').filter({ hasText: 'Marie biscuit' }), '100');
  });
},
async camera() {
  if (!WK) await step('camera reads a poor barcode, moves on by itself and calls the API once', async () => {
    let calls = 0; page.on('request', (r) => { if (r.url().includes('/api/v3/product/')) calls++; });
    const scan = async () => { await nav('Diary'); await meal('snacks').getByRole('button', { name: /Scan barcode/ }).click(); const t = Date.now(); await see(page.locator('article'), NOODLES); console.log(`        read after ${Date.now() - t} ms`); };
    await scan(); await see(page.locator('article'), 'Saved in your foods'); assert.equal(calls, 1); await shot('scan-result');
    assert.equal(await page.getByRole('button', { name: /Save to Food Database/i }).count(), 0);
    const name = await page.locator('article h2').innerText();
    await btn('Add to Diary').click(); await preview(/\d+ kcal/); await toDiary(); await see(meal('snacks'), name); await nav('Foods'); await see(page.locator('main li'), name); assert.equal(await page.locator('main ul').first().locator('li').count(), 1, 'saved once');
    await scan(); await page.waitForTimeout(500); assert.equal(calls, 1, 'a second scan must not call the API');
    await btn('Edit Nutrition').click(); await fill('Barcode', ''); await btn('Save food', dlg()).click(); await closed(); await page.waitForTimeout(300); assert.equal(calls, 1); await nav('Foods'); assert.equal(await page.locator('main ul').first().locator('li').count(), 1, 'editing the barcode must not create a duplicate');
  });
},
async products() {
  await ctx.addInitScript(() => { if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('blocked', 'NotAllowedError')); }); page = await ctx.newPage(); await page.goto(URL_);
  await step('reads a barcode from a photo', async () => {
    const { symbol } = await writeBarcode(COLA, { format: 'EAN13' }), p2 = await ctx.newPage(), bars = [...symbol.data.slice(0, symbol.width)].map((v, x) => (v < 128 ? `<rect x="${x}" width="1.02" height="50"/>` : '')).join('');
    await p2.setContent(`<body style="padding:60px;background:#fff"><svg width="${symbol.width * 3}" viewBox="0 0 ${symbol.width} 50">${bars}</svg>`); const img = join(tmp, 'code.png'); await p2.screenshot({ path: img }); await p2.close();
    await page.goto(URL_ + '#/scan'); await page.getByLabel('Read from a photo').setInputFiles(img); await see(page.locator('article'), COLA); await nav('Diary');
  });
  await step('blocked camera is explained and manual entry still works', async () => { await page.goto(URL_ + '#/scan'); await see(page.locator('main'), 'Camera access is blocked'); });
  await step('manual barcode, save, then found locally', async () => {
    const find = async () => { await page.goto(URL_ + '#/scan'); await page.getByLabel('Barcode number').fill(COLA); await btn('Look up').click(); };
    await page.goto(URL_ + '#/diary'); await find(); await see(page.locator('main'), 'Per 100 ml'); await see(page.locator('article'), 'Saved in your foods'); await nav('Diary'); await find(); await see(page.locator('article'), 'Saved in your foods');
    await btn('Scan another').click(); await page.getByLabel('Barcode number').fill('123'); await btn('Look up').click(); await see(page.getByRole('alert'), 'Enter 8, 12 or 13 digits'); await page.getByLabel('Barcode number').fill(UNKNOWN); await btn('Look up').click(); await see(page.locator('main'), 'Product not found');
  });
  await step('label OCR: real recognition, confirmation, new food with both profiles', async () => {
    const p2 = await ctx.newPage(); await p2.setViewportSize({ width: 900, height: 760 });
    const rows = [['Energy (kcal)', '480', '144'], ['Protein (g)', '7.2', '2.2'], ['Carbohydrate (g)', '65.5', '19.7'], ['Total Sugars (g)', '22.0', '6.6'], ['Added Sugars (g)', '20.0', '6.0'], ['Total Fat (g)', '21.0', '6.3'], ['Saturated Fat (g)', '10.0', '3.0'], ['Trans Fat (g)', '0.1', '0.03'], ['Dietary Fibre (g)', '2.5', '0.8'], ['Sodium (mg)', '310', '93']];
    await p2.setContent(`<body style="font:26px Arial;margin:30px;background:#f4efe2"><b>NUTRITIONAL INFORMATION</b><p>Serving size: 30 g</p><table cellpadding=8 style="width:100%"><tr><td>Nutrients<td>Per 100 g<td>Per Serve</tr>${rows.map((r) => `<tr><td>${r.join('<td>')}</tr>`).join('')}</table>`);
    const img = join(tmp, 'label.png'); await p2.screenshot({ path: img }); await p2.close();
    await nav('Foods'); await btn('Scan').click(); await btn('Nutrition label', dlg()).click(); await dlg().getByLabel('Choose a photo').setInputFiles(img); await dlg().getByText(/Reading confidence/).waitFor({ timeout: 60000 }); await shot('label-desktop');
    const val = (l) => dlg().getByLabel(l, { exact: true }).inputValue();
    await btn(/^Per 100 g/, dlg()).click(); assert.deepEqual([await val('Calories'), await val('Protein'), await val('Total sugar'), await val('Sodium')], ['480', '7.2', '22', '310']); await btn(/^Per serving/, dlg()).click(); assert.equal(await val('Calories'), '144'); assert.equal(await val('1 serving is'), '30');
    await btn('Use these values', dlg()).click(); await see(dlg(), 'Please confirm'); await dlg().getByText('I have compared these values').click(); await btn('Use these values', dlg()).click(); await btn('Create a new food', dlg()).click(); await fill('Food name', 'Label namkeen'); await btn('Save food', dlg()).click(); await closed(); await see(page.locator('main li'), 'Label namkeen');
  });  await step('reads a real photo: soft, tilted, red on black, with lines and a % column', async () => {
    await nav('Foods'); await btn('Scan').click(); await btn('Nutrition label', dlg()).click(); await dlg().getByLabel('Choose a photo').setInputFiles(decodeURIComponent(new URL('../tests/fixtures/label-dark-pack.jpg', import.meta.url).pathname)); await dlg().getByText(/Reading confidence/).waitFor({ timeout: 40000 }); await shot('label-photo');
    const got = {}; for (const l of ['Calories', 'Protein', 'Carbohydrates', 'Total sugar', 'Added sugar', 'Total fat', 'Saturated fat', 'Trans fat', 'Sodium', '1 serving is']) got[l] = await dlg().getByLabel(l, { exact: true }).inputValue();
    const want = { Calories: '521', Protein: '6.4', Carbohydrates: '51.4', 'Total sugar': '43', 'Added sugar': '42.5', 'Total fat': '33.1', 'Saturated fat': '18.6', 'Trans fat': '0', Sodium: '38', '1 serving is': '10' }, keys = Object.keys(want);
    assert.deepEqual(keys.filter((k) => got[k] && got[k] !== want[k]), [], `wrong values: ${JSON.stringify(got)}`); assert.ok(keys.filter((k) => got[k] === want[k]).length >= 8, `too few values: ${JSON.stringify(got)}`);
    await see(dlg(), /highlighted/); await btn('Close', dlg()).click(); await closed();
  });
  await step('values can be moved to another basis without retyping, after a scan and in a form', async () => {
    await page.goto(URL_ + '#/foods'); await btn('New food').click(); await btn('Enter by hand', dlg()).click(); await fill('Food name', 'Test lassi'); await fill('Barcode', UNKNOWN); await btn('Per 100 ml', dlg()).click(); await fill('Calories', '75'); await btn('Save food', dlg()).click(); await closed();
    await page.goto(URL_ + '#/scan'); const code = page.getByLabel('Barcode number'); assert.equal(await code.getAttribute('inputmode'), 'numeric'); assert.equal(await code.getAttribute('pattern'), '[0-9]*'); await code.fill(UNKNOWN); await btn('Look up').click();
    const g = page.getByRole('group', { name: 'These values are' }), on = () => g.locator('[aria-pressed=true]').innerText(); await g.waitFor(); assert.equal(await on(), 'Per 100 ml'); await g.getByRole('button', { name: 'Per serving' }).click(); await see(page.locator('body'), 'Values are now per serving'); assert.equal(await on(), 'Per serving'); await shot('change-basis');
    await btn('Add to Diary').click(); await preview(/75 kcal/); await btn('Close', dlg()).click(); await closed();
    await btn('Edit Nutrition').click(); await btn('Move values to Per 100 g', dlg()).click(); assert.equal(await dlg().getByLabel('Calories', { exact: true }).inputValue(), '75'); await shot('move-values'); await btn('Save food', dlg()).click(); await closed(); assert.equal(await on(), 'Per 100 g'); await nav('Foods');
  });
  await step('the app is named Poshan when installed', async () => {
    const m = await page.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json()); assert.deepEqual([m.name, m.short_name, m.description, await page.title()], ['Poshan', 'Poshan', 'Indian Food Diary', 'Poshan']);
  });
  await step('the scan button on Foods offers barcode and label', async () => {
    await btn('Scan').click(); await btn('Barcode', dlg()).click(); await closed(); await page.getByLabel('Barcode number').waitFor(); assert.match(page.url(), /#\/scan/);
  });
},
async history() {
  await seed();
  await step('week view, missing days, any past date', async () => {
    await oldDal();
    assert.ok(await page.getByRole('navigation', { name: 'Week overview' }).getByRole('button', { name: /no entries/ }).count() > 0); await btn('Previous week').click(); await see(page.locator('main'), 'Nothing logged'); await btn('Next week').click(); await see(meal('dinner'), 'Old dal'); await btn('Today').click(); await see(page.locator('h1'), 'Today');
  });
  await step('trends: gaps, average of logged days, click opens the day', async () => {
    await nav('Trends'); await btn('Calories').click(); await page.locator('.recharts-line-dot').first().waitFor(); assert.equal(await page.locator('.recharts-line-dot').count(), 2); await see(page.getByTestId('stat-Maximum'), '1,800'); await shot('trends-desktop');
    await btn('Last 30 days').click(); await see(page.locator('main'), '2 of 30 days logged'); await btn('Last 7 days').click(); await see(page.locator('main'), '2 of 7 days logged'); let b; for (let same = 0, i = 0; same < 3 && i < 50; i++) { const n = await page.locator('.recharts-line-dot').first().boundingBox({ timeout: 1000 }).catch(() => null); same = n && b && n.x === b.x ? same + 1 : 0; b = n; await page.waitForTimeout(60); } await page.mouse.move(b.x + 2, b.y + 2); await page.mouse.click(b.x + 4, b.y + 4); await see(meal('dinner'), 'Old dal');
  });
  await step('trends: deficit against the goal, today left out of the total', async () => {
    await page.goto(`${URL_}#/diary?date=${await day(-2)}`); await btn('Quick Add', meal('dinner')).click(); await fill('Food name', 'Big feast'); await fill('Calories', '2600'); await toDiary(); await see(meal('dinner'), 'Big feast');
    await nav('Trends'); assert.equal(await page.getByRole('group', { name: 'Trend' }).locator('[aria-pressed=true]').innerText(), 'Deficit'); await page.getByTestId('chart-total').locator('.recharts-line').waitFor(); await see(page.getByTestId('stat-Total'), '−400'); await see(page.getByTestId('stat-Average'), '−200'); await see(page.getByTestId('stat-Under goal'), '1'); await shot('trends-deficit'); await page.getByTestId('chart-total').scrollIntoViewIfNeeded(); await shot('trends-deficit-total');
    await see(page.locator('main h2'), 'Cumulative Deficit per day'); assert.equal(await page.locator('main .recharts-surface').count(), 1); await page.getByTestId('chart-total').locator('circle').nth(1).hover(); await see(page.getByTestId('chart-total').locator('.recharts-tooltip-wrapper'), '−400 kcal'); await shot('total-hover');
    await btn('Last 30 days').click(); await see(page.locator('main'), '2 finished days counted'); await shot('trends-deficit-30'); await page.setViewportSize({ width: 390, height: 844 }); await btn('Last 7 days').click(); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await shot('trends-deficit-phone'); await page.setViewportSize({ width: 1360, height: 900 });
    await btn('Show table').click(); await see(page.locator('main table'), '+200'); await see(page.locator('main table'), '−600'); await see(page.locator('main table'), 'In progress');
  });
  await step('trends: maintenance calories give the real deficit next to the plan', async () => {
    await nav('Settings'); await page.getByLabel('Maintenance calories (optional)').fill('0'); await btn('Save goals').click(); await see(page.locator('main'), 'must be a number above zero'); await page.getByLabel('Maintenance calories (optional)').fill('2500'); await shot('settings-maintenance'); await btn('Save goals').click(); await see(page.locator('body'), 'Goals saved');
    await nav('Trends'); await see(page.getByTestId('stat-Total'), '+600'); await see(page.getByTestId('stat-Average'), '+300'); await see(page.getByTestId('stat-Versus plan'), '−400'); await shot('maintenance'); await page.getByTestId('chart-total').scrollIntoViewIfNeeded(); await shot('maintenance-total');
    await page.setViewportSize({ width: 390, height: 844 }); await shot('maintenance-phone'); await btn('Show table').click(); await see(page.locator('main table'), '−600'); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await shot('maintenance-table-phone'); await page.setViewportSize({ width: 1360, height: 900 });
    await btn('Show chart').click(); const c = page.getByTestId('chart-total'); await c.locator('circle').nth(1).hover(); await see(c.locator('.recharts-tooltip-wrapper'), '+600 kcal'); await page.mouse.down(); await page.mouse.up(); await see(meal('dinner'), 'Big feast');
  });
  await step('delete oldest days: exact range, only the diary', async () => {
    await page.goto(URL_ + '#/settings'); await page.getByLabel('Number of oldest days').fill('1'); await see(page.locator('main'), /1 diary entry will be deleted/); await btn('Delete…').click(); await btn('Delete entries', dlg()).click(); await closed(); await nav('Diary'); await see(meal('lunch'), 'Veg pulao'); await nav('Foods'); await see(page.locator('main li'), 'Marie biscuit');
  });
},
async install() {
  await ctx.addInitScript(() => { if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('blocked', 'NotAllowedError')); }); page = await ctx.newPage(); await page.goto(URL_);
  await seed(); await oldDal(); await nav('Recipes'); await btn('New recipe').click(); await fill('Recipe name', 'Pulao'); await btn('Enter totals', dlg()).click(); await fill('Calories', '1200'); await fill('Total cooked weight', '800'); await btn('Save recipe', dlg()).click(); await closed();
  await step('export everything as JSON', async () => {
    await nav('Settings'); await shot('settings-desktop'); await btn('Backup & Restore').click(); const [d] = await Promise.all([page.waitForEvent('download'), btn('Export everything').click()]); backup = join(tmp, 'backup.json'); await d.saveAs(backup);
    const j = JSON.parse(readFileSync(backup)); assert.equal(j.app, 'Poshan'); assert.equal(j.description, 'Indian Food Diary'); assert.equal(j.backupVersion, 1); assert.equal(j.recipes.length, 1); assert.ok(j.foods.find((f) => f.name === 'Marie biscuit').nutrition.perServing); await see(page.locator('main'), 'Full export');
  });
  await step('import into another installation', async () => {
    const c2 = await context(); const keep = page; page = await c2.newPage(); await page.goto(URL_ + '#/backup'); await page.getByLabel('Choose a backup file').setInputFiles(backup); await page.getByTestId('import-preview').waitFor(); await shot('import'); await btn('Full restore').click(); await btn('Restore backup').click(); await btn('Replace', dlg()).click(); await page.getByTestId('import-summary').waitFor(); await see(page.locator('main'), 'Safety copy before restore');
    await nav('Diary'); await see(meal('lunch'), 'Veg pulao – lunch'); await page.goto(URL_ + '#/backup'); await page.getByLabel('Choose a backup file').setInputFiles(backup); await btn('Merge backup').click(); await see(page.getByTestId('import-summary'), 'Added 0 foods, 0 diary entries, 0 recipes'); await c2.close(); page = keep;
  });
  await step('app update keeps data', async () => {
    await page.evaluate(() => navigator.serviceWorker.ready); await page.goto(URL_); await page.reload(); await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const html = join(site, 'index.html'); writeFileSync(html, readFileSync(html, 'utf8').replace('<title>', '<meta name="e2e" content="v2"><title>')); const sw = join(site, 'sw.js'); writeFileSync(sw, readFileSync(sw, 'utf8').replace(/(url:\s*"index\.html",\s*revision:\s*")[^"]+|("?url"?:"index\.html","?revision"?:")[^"]+|("?revision"?:")[^"]+(","?url"?:"index\.html")/, (m, a, b, c, d2) => `${a ?? b ?? c}changed${d2 ?? ''}`));
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update()); await btn('Update').click(); await page.waitForFunction(() => document.querySelector('meta[name=e2e]')?.content === 'v2', null, { timeout: 15000 }); await see(meal('lunch'), 'Veg pulao – lunch');
  });
  if (!WK) await step('works offline, including OCR and trends', async () => {
    await btn('Quick Add', meal('lunch')).waitFor(); await nav('Settings'); await btn('Download label reader').click(); await see(page.locator('body'), 'ready for offline use');
    await see(page.locator('main'), 'Stored on this device.'); await ctx.setOffline(true); await page.reload(); await nav('Diary'); await see(meal('lunch'), 'Veg pulao – lunch'); await btn('Quick Add', meal('lunch')).click(); await fill('Food name', 'Offline roti'); await fill('Calories', '100'); await toDiary(); await nav('Trends'); await btn('Calories').click(); await page.locator('.recharts-line-dot').first().waitFor();
    await nav('Settings'); await see(page.locator('main'), 'Stored on this device.'); await btn('Test label reader').click(); await see(page.locator('body'), 'ready for offline use'); await page.goto(URL_ + '#/scan'); await page.getByLabel('Barcode number').waitFor(); await page.getByLabel('Barcode number').fill(UNKNOWN); await btn('Look up').click().catch(() => {}); await see(page.locator('main'), /offline|noodles/i); await ctx.setOffline(false);
  });
  if (WK) await step('works offline with the server gone, including the label reader', async () => {
    await nav('Settings'); await btn('Download label reader').click(); await see(page.locator('main'), 'Stored on this device.');
    server.close(); server.closeAllConnections(); await page.reload(); await nav('Diary'); await see(meal('lunch'), 'Veg pulao – lunch'); await nav('Trends'); await btn('Calories').click(); await page.locator('.recharts-line-dot').first().waitFor();
    await nav('Settings'); await see(page.locator('main'), 'Stored on this device.'); await btn('Test label reader').click(); await see(page.locator('body'), 'ready for offline use');
  });
},
async session() {
  await ctx.close(); ctx = await context(); await ctx.addInitScript(() => { IDBFactory.prototype.open = () => { throw new DOMException('denied', 'SecurityError'); }; }); page = await ctx.newPage(); await page.goto(URL_);
  await step('warns, stays usable, exports', async () => {
    await see(page.locator('main'), 'Session-only mode: your changes may be lost when you close or refresh this page.'); await btn('Quick Add', meal('lunch')).click(); await fill('Food name', 'Session idli'); await fill('Calories', '120'); await toDiary(); await see(meal('lunch'), 'Session idli'); await shot('session'); await newFood({ name: 'Rice', n: { 'Per 100 g': { Calories: '130' } } }); await nav('Recipes'); await nav('Trends'); await btn('Calories').click(); await page.locator('.recharts-line-dot').first().waitFor();
    const [d] = await Promise.all([page.waitForEvent('download'), btn('Export now').click()]); const f = join(tmp, 's.json'); await d.saveAs(f); assert.equal(JSON.parse(readFileSync(f)).diaryEntries[0].name, 'Session idli');
    await nav('Settings'); await see(page.getByTestId('storage-status'), 'Session only');
  });
  await ctx.close(); ctx = await context(); page = await ctx.newPage(); await page.goto(URL_);
  await step('storage failing mid-session keeps the entry and warns', async () => {
    await btn('Quick Add', meal('lunch')).click(); await fill('Food name', 'First'); await toDiary(); await see(meal('lunch'), 'First');
    await page.evaluate(() => { const add = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function () { throw new DOMException('disk full', 'QuotaExceededError'); }; window.__put = add; });
    await btn('Quick Add', meal('lunch')).click(); await fill('Food name', 'Second'); await toDiary(); await see(page.locator('main'), 'Session-only mode'); await see(meal('lunch'), 'Second'); await see(meal('lunch'), 'First');
  });
},
async iphone() {
  const { defaultBrowserType: _, ...iphone } = devices['iPhone 14'];
  await ctx.close(); ctx = await context(WK ? iphone : { ...iphone, userAgent: undefined }); page = await ctx.newPage(); await page.goto(URL_);
  await step('nutrition rows are nested like a pack label and fit the phone', async () => {
    await btn('Quick Add', meal('lunch')).click(); await dlg().getByRole('button', { name: /Sugar, fibre/ }).click();
    const x = (l) => dlg().locator('label', { hasText: new RegExp(`^${l}$`) }).evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().x; });
    const [fat, trans, sat, carbs, sugar, added] = await Promise.all(['Total fat', 'Trans fat', 'Saturated fat', 'Carbohydrates', 'Total sugar', 'Added sugar'].map(x)); assert.ok(trans > fat && sat === trans && sugar > carbs && added > sugar);
    assert.ok(await dlg().evaluate((d) => d.scrollWidth <= innerWidth)); await dlg().getByLabel('Sodium', { exact: true }).scrollIntoViewIfNeeded(); await shot('nutrients-iphone'); await page.keyboard.press('Escape'); await closed();
  });
  await step('sheets close like native ones: tap above, pull down, back gesture', async () => {
    const start = async () => { await btn('Quick Add', meal('lunch')).click(); await dlg().getByLabel(/^Food name/).fill('Unsaved'); await page.waitForTimeout(300); };
    await start(); await page.touchscreen.tap(190, 8); await closed();
    await start(); const b = await dlg().locator('h2').boundingBox(); await page.mouse.move(b.x + 40, b.y + 10); await page.mouse.down(); await page.mouse.move(b.x + 40, b.y + 90, { steps: 4 }); await page.mouse.move(b.x + 40, b.y + 160); await page.mouse.up(); await closed();
    await page.goto(`${URL_}#/foods`); await page.getByRole('button', { name: 'New food' }).waitFor(); await btn('New food').click(); await btn('Enter by hand', dlg()).click(); await btn('Scan label', dlg()).click(); await page.waitForTimeout(300);
    await page.goBack(); await page.waitForFunction(() => document.querySelectorAll('dialog[open]').length === 1); await page.goBack(); await closed(); assert.match(page.url(), /foods$/); await page.goBack(); await page.locator('[data-meal]').first().waitFor();
  });
  await step('with the keyboard open the form scrolls as a whole and the button is at its end', async () => {
    await page.evaluate(() => { const v = new EventTarget(); Object.assign(v, { height: innerHeight, offsetTop: 0, scale: 1 }); Object.defineProperty(window, 'visualViewport', { value: v, configurable: true }); });
    await btn('Quick Add', meal('lunch')).click();
    // As on recent iPhones, the window shrinks together with the visual viewport.
    const limit = await page.evaluate(() => { const h = innerHeight - 336; Object.defineProperty(window, 'innerHeight', { value: h, configurable: true }); visualViewport.height = h; visualViewport.dispatchEvent(new Event('resize')); return h; }); await page.waitForTimeout(350); await shot('keyboard');
    const bottom = async (l) => { const b = await l.boundingBox(); return b.y + b.height; }, add = btn('Add to Diary', dlg());
    assert.ok(await bottom(dlg().getByLabel(/^Food name/)) <= limit, 'the field in use is visible'); assert.ok(await bottom(add) > limit, 'the button does not take up space');
    await dlg().locator('form').evaluate((f) => f.scrollTo(0, f.scrollHeight)); assert.ok(await bottom(add) <= limit, 'the button can be reached by scrolling'); await shot('keyboard-end');
    await page.evaluate(() => { visualViewport.height += 336; visualViewport.dispatchEvent(new Event('resize')); }); assert.equal(await page.locator('dialog[data-keyboard]').count(), 0); await btn('Close', dlg()).click(); await closed(); await page.reload();
  });
  await step('common fruits and dry fruits are there without adding them', async () => {
    const pickFirst = async (q, name) => { await btn('Add Food', meal('snacks')).click(); await dlg().getByRole('searchbox').fill(q); await dlg().locator('li button').filter({ hasText: name }).first().click(); };
    await page.goto(`${URL_}#/diary`); await pickFirst('kela', 'Banana (Kela)'); await see(dlg(), '105 kcal'); await shot('log-banana'); await btn('Add to Diary', dlg()).click(); await closed(); await see(meal('snacks'), 'Banana (Kela)');
    await pickFirst('badam', 'Almonds (Badam)'); await see(dlg(), '69 kcal'); await shot('log-almonds'); await page.keyboard.press('Escape'); await closed();
    const open = async () => { await page.goto(`${URL_}#/foods`); await page.getByRole('searchbox').fill('amrood'); await page.locator('main li button').filter({ hasText: 'Guava' }).first().click(); };
    await open(); assert.equal(await btn('Delete', dlg()).count(), 0); await shot('guava'); await btn('Edit', dlg()).click(); await fill('Calories', '70'); await btn('Save food', dlg()).click(); await closed();
    assert.equal(await page.locator('main li').count(), 1, 'the edited food replaces the built-in one'); await see(page.locator('main li'), '70 kcal');
    await open(); await btn('Delete', dlg()).click(); await btn('Delete food', dlg()).click(); await closed(); await see(page.locator('main li'), '68 kcal'); await page.getByRole('searchbox').fill(''); await shot('foods-common'); await page.goto(`${URL_}#/diary`);
  });
  await step('a common dish is logged with one tap, and that meal alone can be changed', async () => {
    const add = async (q) => { await btn('Add Food', meal('snacks')).click(); await dlg().getByRole('searchbox').fill(q); }, chai = meal('snacks').getByTestId('entry').filter({ hasText: 'cutting' });
    await page.goto(`${URL_}#/diary`); await add('chai'); await see(dlg(), '1 glass · about 60 kcal · Estimate'); await shot('search-chai');
    await btn('Add Chai, cutting (roadside) now', dlg()).click(); await closed(); await see(chai, '61'); await shot('chai-added');
    await btn('Change').click(); await fill('Calories', '90'); await btn('Save changes', dlg()).click(); await closed(); await see(chai, '90');
    await add('cutting'); await see(dlg(), 'about 60 kcal'); await btn('Close', dlg()).click(); await closed();
  });
  await step('usual values can be changed while logging, and deleting them brings the originals back', async () => {
    await btn('Add Food', meal('snacks')).click(); await dlg().getByRole('searchbox').fill('irani'); await dlg().locator('li button').filter({ hasText: 'Irani chai' }).first().click(); await shot('log-irani');
    await btn('Edit usual values', dlg()).click(); await fill('Calories', '150'); await shot('edit-usual'); await btn('Save food', dlg()).click(); await page.waitForFunction(() => document.querySelectorAll('dialog[open]').length === 1); await see(dlg().getByTestId('preview'), '150 kcal'); await btn('Add to Diary', dlg()).click(); await closed(); await see(meal('snacks').getByTestId('entry').filter({ hasText: 'Irani chai' }), '150');
    await page.goto(`${URL_}#/foods`); await page.getByRole('searchbox').fill('irani'); const row = page.locator('main li').filter({ hasText: 'Irani chai' }); assert.equal(await row.count(), 1); await see(row, '150 kcal');
    await row.getByRole('button').first().click(); await btn('Delete', dlg()).click(); await btn('Delete food', dlg()).click(); await closed(); await see(row, 'about 120 kcal'); await page.goto(`${URL_}#/diary`); await see(meal('snacks').getByTestId('entry').filter({ hasText: 'Irani chai' }), '150');
  });
  await step('a dish that is not in the list can use a similar one, and is remembered unless unticked', async () => {
    const type = async (q) => { await btn('Add Food', meal('dinner')).click(); await dlg().getByRole('searchbox').fill(q); }, like = (name) => dlg().getByRole('region', { name: 'Similar dishes' }).getByRole('button').filter({ hasText: name }).click();
    await page.goto(`${URL_}#/diary`); await type('schezwan noodles'); await see(dlg(), 'Use a similar dish?'); await shot('similar'); await like('Egg hakka noodles'); await see(dlg(), 'Using the values of Egg hakka noodles'); await shot('log-similar'); await btn('Add to Diary', dlg()).click(); await closed(); await see(meal('dinner'), 'Schezwan noodles');
    await type('schezwan'); await btn('Add Schezwan noodles now', dlg()).click(); await closed(); await page.waitForFunction(() => document.querySelectorAll('[data-meal=dinner] [data-testid=entry]').length === 2);
    await type('paneer momos'); await like('Momos, veg steamed'); await dlg().getByLabel('Remember this dish').uncheck(); await btn('Add to Diary', dlg()).click(); await closed(); await see(meal('dinner'), 'Paneer momos');
    await type('paneer momos'); await dlg().getByRole('region', { name: 'Similar dishes' }).waitFor(); assert.equal(await btn('Add Paneer momos now', dlg()).count(), 0); await btn('Close', dlg()).click(); await closed();
    await type('xyzzy'); await btn('Quick Add “xyzzy”', dlg()).click(); await see(dlg().locator('h2'), 'Quick Add'); assert.equal(await dlg().getByLabel(/^Food name/).inputValue(), 'xyzzy'); await page.keyboard.press('Escape'); await closed();
  });
  await step('the tab bar stays still while the content scrolls', async () => {
    await page.goto(`${URL_}#/settings`); const bar = page.getByRole('navigation', { name: 'Main' }).last(), before = await bar.boundingBox(); await page.getByText('Daily goals').first().waitFor();
    await page.locator('main').evaluate((m) => m.scrollTo(0, 500)); await page.evaluate(() => scrollTo(0, 500)); await page.waitForTimeout(150);
    assert.ok(await page.locator('main').evaluate((m) => m.scrollTop) > 300); assert.equal(await page.evaluate(() => scrollY), 0); assert.deepEqual(await bar.boundingBox(), before);
    await page.locator('main').evaluate((m) => m.scrollTo(0, m.scrollHeight)); await shot('settings-end'); await page.goto(`${URL_}#/foods`); await btn('New food').click(); for (const n of ['Enter by hand', 'Scan barcode', 'Scan nutrition label']) await btn(n, dlg()).waitFor(); await shot('new-food'); await page.keyboard.press('Escape'); await closed(); await page.goto(`${URL_}#/diary`);
  });
  await step('Back returns to the page you came from, with the arrow and with the browser', async () => {
    const at = (re) => page.waitForFunction((x) => new RegExp(x).test(location.hash), re), arrow = () => btn('Back').click(), tab = (n) => page.getByRole('navigation', { name: 'Main' }).last().getByRole('link', { name: n }).click();
    const scanFromFoods = async () => { await btn('Scan').click(); await btn('Barcode', dlg()).click(); await at('scan'); await page.getByLabel('Barcode number').waitFor(); await closed(); };
    await page.goto(URL_ + '#/diary'); await tab('Foods'); await at('foods'); await scanFromFoods(); await arrow(); await at('foods'); await scanFromFoods(); await page.goBack(); await at('foods');
    await tab('Settings'); await btn('Backup & restore').or(page.getByRole('button', { name: /^Backup &/ })).first().click(); await at('backup'); await arrow(); await at('settings'); await page.goBack(); await at('foods');
    await tab('Diary'); await btn('Previous week').click(); await at('date='); const day = await page.evaluate(() => location.hash); await btn('Scan barcode for Lunch').click(); await at('scan'); await arrow(); await page.waitForFunction((h) => location.hash === h, day);
    const fresh = await ctx.newPage(); await fresh.goto(URL_ + '#/scan'); await fresh.getByRole('button', { name: 'Back', exact: true }).click(); await fresh.locator('[data-meal]').first().waitFor(); await fresh.close();
  });
  await step('Quick Add can be built from ingredients, for one meal or saved as a recipe', async () => {
    const add = async (q, name, qty) => { await btn('Add ingredient', dlg()).click(); await dlg().getByRole('searchbox').fill(q); await dlg().locator('li button').filter({ hasText: name }).first().click(); await dlg().getByLabel(`${name} quantity`).fill(qty); }, how = (n) => dlg().getByRole('group', { name: 'How to add nutrition' }).getByRole('button', { name: n }).click();
    const start = async (name) => { await btn('Quick Add', meal('dinner')).click(); await fill('Food name', name); }, row = (name) => meal('dinner').getByTestId('entry').filter({ hasText: name });
    await page.goto(`${URL_}#/diary`); await start('Anda fry'); await fill('Calories', '77'); await how('From ingredients'); assert.equal(await dlg().getByLabel('Calories', { exact: true }).count(), 0); await shot('quick-ingredients-empty');
    await btn('Add to Diary', dlg()).click(); await see(dlg(), 'Add at least one ingredient.'); await add('anda', 'Egg, raw', '2'); await add('tel', 'Oil, cooking', '1'); await preview(/263 kcal/); await shot('quick-ingredients');
    await how('Enter values'); await preview(/77 kcal/); await how('From ingredients'); await preview(/263 kcal/); // switching loses nothing
    await fill('Servings in the dish', '2'); await preview(/132 kcal/); await fill('Servings you ate', '0'); await btn('Add to Diary', dlg()).click(); await see(dlg(), 'Servings you ate must be'); await fill('Servings you ate', '1'); await toDiary(); await see(row('Anda fry'), '132');
    await row('Anda fry').click(); await fill('Quantity', '2'); await btn('Save changes', dlg()).click(); await closed(); await see(row('Anda fry'), '263');
    await start('Aloo fry'); await how('From ingredients'); await add('aloo', 'Potato, raw', '200'); await add('tel', 'Oil, cooking', '1'); await dlg().getByLabel(/Also save this as a recipe/).check(); await toDiary(); await see(row('Aloo fry'), '258');
    await page.goto(`${URL_}#/recipes`); await see(page.locator('main li'), '2 ingredients'); assert.equal(await page.locator('main li').count(), 1, 'only the ticked one became a recipe'); await page.goto(`${URL_}#/diary`);
    await btn('Add Food', meal('dinner')).click(); await dlg().getByRole('searchbox').fill('onion, raw'); await see(dlg(), 'Nothing matches'); await btn('Close', dlg()).click(); await closed();
  });
  await step('meal buttons: a default is chosen and can be changed in one tap', async () => {
    await page.goto(`${URL_}#/diary`); await btn('Quick Add', meal('lunch')).click(); const g = dlg().getByRole('group', { name: 'Meal' });
    assert.equal(await g.getByRole('button').count(), 4); assert.equal(await g.locator('[aria-pressed=true]').innerText(), 'Lunch'); await fill('Food name', 'Moved roti'); await fill('Calories', '100'); await g.getByRole('button', { name: 'Breakfast' }).click(); await shot('meal-buttons'); await toDiary(); await see(meal('breakfast'), 'Moved roti');
    await page.goto(`${URL_}#/foods`); await btn('Scan').click(); await dlg().getByRole('button', { name: 'Nutrition label' }).waitFor(); await shot('scan-choice'); await page.keyboard.press('Escape'); await closed(); await page.goto(`${URL_}#/diary`);
  });
  await step('trends: a tap on the cumulative deficit shows that day without leaving', async () => {
    await page.goto(`${URL_}#/trends`); await see(page.locator('main'), 'Starts tomorrow');
    await page.goto(`${URL_}#/diary?date=${await day(-2)}`); await btn('Quick Add', meal('dinner')).click(); await fill('Food name', 'Tap khichdi'); await fill('Calories', '1700'); await toDiary(); await see(meal('dinner'), 'Tap khichdi');
    await page.goto(`${URL_}#/trends`); const c = page.getByTestId('chart-total'); await c.locator('circle').first().tap(); await see(c.locator('.recharts-tooltip-wrapper'), '+300 kcal'); assert.match(page.url(), /#\/trends/); await shot('deficit-tap');
    await btn('Show table').click(); await page.locator('main table button').nth(2).click(); await see(meal('dinner'), 'Tap khichdi'); await page.goto(`${URL_}#/diary`);
  });
  await step('bottom navigation, scan shortcut, no sideways scrolling on any screen', async () => {
    await btn('Quick Add', meal('breakfast')).click(); await fill('Food name', 'Poha with peanuts, coriander and lemon'); await fill('Calories', '250'); await fill('Protein', '6'); await fill('Carbohydrates', '42'); await fill('Total fat', '7'); await shot('quick-iphone'); await toDiary(); await shot('diary-iphone'); assert.ok(await page.getByRole('link', { name: 'Scan barcode' }).locator('visible=true').isVisible());
    for (const p of ['diary', 'foods', 'recipes', 'trends', 'settings', 'backup', 'scan']) { await page.goto(`${URL_}#/${p}`); await page.waitForTimeout(400); const o = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(o <= 0, `${p} overflows by ${o}px`); await shot(`iphone-${p}`); }
  });
},
};

console.log(`${PART} (${WK ? 'WebKit' : 'Chrome'})`);
page.setDefaultTimeout(12000);
await page.goto(URL_);
try { await parts[PART](); } catch (e) { failed++; console.log(`  FAIL  setup: ${e.message.split('\n')[0]}`); }
await step('no page errors', async () => assert.deepEqual([...new Set(errors)], []));
await step('only Open Food Facts is ever contacted', async () => assert.deepEqual([...outside].filter((h) => !/(^|\.)openfoodfacts\.org$/.test(h)), []));
await browser.close(); server.close(); rmSync(tmp, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
