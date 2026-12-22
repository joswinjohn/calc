// Drives the running app in Chrome: node e2e/smoke.mjs [url] [screenshot folder]
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const url = process.argv[2] ?? 'http://localhost:5199/', shots = process.argv[3];
const problems = [];

/** Each group gets its own browser (and clipboard), so they can all run at once. */
async function group(body) {
  const log = [];
  const browser = await chromium.launch({ channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'light', permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
    page.setDefaultTimeout(4000);
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.stack)); page.on('console', (m) => m.type() === 'error' && problems.push('console: ' + m.text()));
  const shot = (n) => shots && page.screenshot({ path: `${shots}/${n}.png` });
  const M = process.platform === 'darwin' ? 'Meta' : 'Control';
  const clip = () => page.evaluate(() => navigator.clipboard.readText());
  const setClip = (t) => page.evaluate((x) => navigator.clipboard.writeText(x), t);
  const doc = async () => { await page.waitForTimeout(550); return page.evaluate(() => JSON.parse(localStorage['calc:doc:' + JSON.parse(localStorage['calc:current'])])); };
  const step = async (name, f) => { try { await f(); log.push('ok   ' + name); } catch (e) { problems.push(name); log.push('FAIL ' + name + '\n     ' + e.message.split('\n').slice(0, 12).join('\n     ')); } };
  const fresh = async () => { await page.click('text=File'); await page.click('text=New graph'); await page.waitForTimeout(80); };
  const type = (t) => page.keyboard.type(t);
  
  await page.goto(url);
  await page.waitForTimeout(400);
  await body({ page, ctx, step, fresh, type, clip, setClip, doc, shot, M });
  await browser.close();
  console.log(log.join('\n'));
}

await Promise.all([
  // clipboard
  group(async ({ page, ctx, step, fresh, type, clip, setClip, doc, shot, M }) => {
    await step('typing builds the fraction from the screenshot', async () => {
      await type('sqrtx+1'); await page.keyboard.press('ArrowRight');
      await page.keyboard.press(`${M}+a`); await type('/2');
      assert.equal((await doc()).items[0].latex, '\\frac{\\sqrt{x+1}}{2}');
    });
    await step('copy gives text', async () => { await page.keyboard.press(`${M}+a`); await page.keyboard.press(`${M}+c`); assert.equal(await clip(), 'sqrt(x+1)/2'); });
    await step('right-click keeps the selection and copies TeX', async () => {
      await page.click('.row .mathfield', { button: 'right', position: { x: 25, y: 25 } });
      await shot('contextmenu');
      assert.ok(await page.locator('.mq-selection').count());
      await page.click('text="Copy as TeX"'); assert.equal(await clip(), '\\frac{\\sqrt{x+1}}{2}');
      await page.click('.row .mathfield', { button: 'right', position: { x: 25, y: 25 } });
      await page.click('.menu button:has-text("Copy") >> nth=0'); assert.equal(await clip(), 'sqrt(x+1)/2');
    });
    await step('partial selection copies just that part', async () => {
      await fresh(); await type('x+12'); await page.keyboard.press('Shift+ArrowLeft'); await page.keyboard.press('Shift+ArrowLeft'); await page.keyboard.press('Shift+ArrowLeft');
      await page.keyboard.press(`${M}+c`); assert.equal(await clip(), '+12');
    });
    await step('cut then paste text back', async () => {
      await fresh(); await setClip('sqrt(x+1)/2'); await page.keyboard.press(`${M}+v`);
      assert.equal((await doc()).items[0].latex, '\\frac{\\sqrt{x+1}}{2}');
      await page.keyboard.press(`${M}+a`); await page.keyboard.press(`${M}+x`); assert.equal((await doc()).items[0].latex ?? '', ''); 
      await page.keyboard.press(`${M}+v`); assert.equal((await doc()).items[0].latex, '\\frac{\\sqrt{x+1}}{2}');
    });
    await step('undo and redo', async () => {
      await page.keyboard.press(`${M}+z`); assert.equal((await doc()).items[0].latex, ''); await page.keyboard.press(`${M}+Shift+z`); assert.match((await doc()).items[0].latex, /frac/);
    });
  }),
  // graphing
  group(async ({ page, ctx, step, fresh, type, clip, setClip, doc, shot, M }) => {
    await step('missing names become sliders, sliders drive the graph', async () => {
      await fresh(); await type('y=asin(bx)'); await page.waitForTimeout(100);
      await page.click('.chip:has-text("all")'); await page.waitForTimeout(100); assert.equal(await page.locator('.slider').count(), 2);
      assert.equal(await page.locator('.row .error').count(), 0);
      for (const r of await page.locator('.row').all()) assert.ok((await r.boundingBox()).height >= 58);
    });
    await step('several lines paste as several expressions', async () => {
      await fresh(); await setClip('y=sin(x)\nx^2+y^2=9\ny<x/2-1\n(3cos(t),2sin(t))\nr=2sin(3theta)\nm=0.5\ny=m*x+c'); await page.keyboard.press(`${M}+v`);
      await page.waitForTimeout(200); assert.equal(await page.locator('.row').count(), 7);
      await page.click('.missing .chip'); await page.waitForTimeout(100); assert.equal(await page.locator('.slider').count(), 2);
      await page.fill('.domain .bound >> nth=1', '2pi'); await page.waitForTimeout(100);
      const s = page.locator('.track').first(); const b = await s.boundingBox(); await page.mouse.click(b.x + b.width * 0.7, b.y + b.height / 2);
      const m = (await doc()).items[5].latex; assert.match(m, /^m=\d/); assert.notEqual(m, 'm=0.5');
      await page.click('.row >> nth=0 >> .mathfield'); await page.waitForTimeout(100); await shot('light');
    });
    await step('theme switches and is remembered', async () => {
      await page.click('[title="Switch to dark mode"]'); await page.waitForTimeout(150); await shot('dark');
      await page.reload(); await page.waitForTimeout(400); assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
      assert.equal(await page.locator('.row').count(), 8);
    });
  }),
  // constants
  group(async ({ page, ctx, step, fresh, type, clip, setClip, doc, shot, M }) => {
    await step('constants: search, insert at cursor, add as line', async () => {
      await fresh(); await type('n*'); await page.click('.const-btn'); await type('gas constant atm'); await page.waitForTimeout(100); await shot('constants-dark');
      await page.keyboard.press('Enter'); assert.equal((await doc()).items[0].latex, 'n\\cdot0.08205736608');
      await page.keyboard.press(`${M}+k`); await type('boltzmann'); await page.click('.define >> nth=0');
      await page.keyboard.press(`${M}+k`); await type('boltzmann eV'); await page.click('.define >> nth=0');
      const it = (await doc()).items; assert.equal(it[1].latex, 'k_{B}=1.380649\\cdot10^{-23}'); assert.equal(it[2].latex, 'k_{B2}=8.617333262\\cdot10^{-5}');
      assert.match(await page.textContent('.caption >> nth=0'), /Boltzmann constant, J\/K/); await shot('constants-lines');
    });
  }),
  // data
  group(async ({ page, ctx, step, fresh, type, clip, setClip, doc, shot, M }) => {
    await step('typing leaves subscripts at operators', async () => {
      for (const [t, want] of [['y_1~mx_1+b', 'y_1\\sim mx_1+b'], ['a_1<=3', 'a_1\\le3'], ['(x_1,y_1)', '\\left(x_1,y_1\\right)'], ['x_12*2', 'x_{12}\\cdot2']]) { await fresh(); await type(t); assert.equal((await doc()).items[0].latex, want); }
    });
    await step('table with regression', async () => {
      await fresh(); await setClip('x\ty\n1\t2.1\n2\t3.9\n3\t6.2\n4\t7.8'); await page.keyboard.press(`${M}+v`); await page.waitForTimeout(150);
      assert.equal(await page.locator('.row.table').count(), 1);
      await page.click('.tail'); await type('y_1~mx_1+b'); await page.waitForTimeout(900); assert.match(await page.textContent('.fit'), /R²/); await shot('table');
    });
    await step('dragging a literal point rewrites it', async () => {
      await fresh(); await type('(1,2)'); await page.waitForTimeout(200);
      const v = (await doc()).view, c = await page.locator('canvas').boundingBox();
      const px = (x, y) => [c.x + c.width / 2 + (x - v.cx) / v.ux, c.y + c.height / 2 - (y - v.cy) / v.uy];
      await page.mouse.move(...px(1, 2)); await page.mouse.down(); await page.mouse.move(...px(2, 2.5)); await page.mouse.move(...px(3, 4)); await page.mouse.up();
      assert.equal((await doc()).items[0].latex, '\\left(3,4\\right)');
    });
    await step('share link reopens the graph', async () => {
      await page.click('text=Copy link'); await page.waitForTimeout(100); const link = await clip(); const p2 = await ctx.newPage(); await p2.goto(link); await p2.waitForTimeout(500);
      assert.match(await p2.textContent('.point output'), /\(3, 4\)/); await p2.close();
    });
  }),
  // layout
  group(async ({ page, ctx, step, fresh, type, clip, setClip, doc, shot, M }) => {
    await step('settings, keypad and mobile layout render', async () => {
      await fresh(); await type('y=xsin(x)'); await page.click('[title="Graph settings"]'); await page.click('text=Polar'); await page.click('text=Degrees'); await page.waitForTimeout(100); await shot('settings');
      await page.keyboard.press('Escape'); await page.click('.pad-btn'); await page.waitForTimeout(150); await shot('keypad');
      await page.setViewportSize({ width: 390, height: 800 }); await page.waitForTimeout(200); await shot('mobile');
    });
  }),
]);
console.log(problems.length ? '\nProblems:\n' + problems.join('\n') : '\nNo problems');
process.exit(problems.length ? 1 : 0);
