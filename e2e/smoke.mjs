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
      for (const r of await page.locator('.row').all()) assert.ok((await r.boundingBox()).height >= 52);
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
    await step('typing euler gives one bold e, and plain e is a variable', async () => {
      await fresh(); await type('y=euler^x'); assert.equal((await doc()).items[0].latex, 'y=\\mathbf{e}^x'); assert.equal(await page.locator('.row .euler').count(), 1); assert.equal(await page.locator('.error,.missing').count(), 0);
      await shot('euler'); await page.keyboard.press(`${M}+a`); await page.keyboard.press(`${M}+c`); assert.equal(await clip(), 'y=euler^x');
      await page.keyboard.press(`${M}+v`); assert.equal((await doc()).items[0].latex, 'y=\\mathbf{e}^x');
      await fresh(); await type('2euler'); await page.keyboard.press('Backspace'); assert.equal((await doc()).items[0].latex, '2');
      await fresh(); await type('e+tau'); await page.waitForTimeout(100); assert.match(await page.textContent('.missing'), /type “euler”/); await shot('plain-e');
    });
    await step('graphs saved before the change keep their meaning', async () => {
      await page.evaluate(() => { localStorage['calc:doc:old'] = JSON.stringify({ title: 'Old', items: [{ type: 'expr', latex: 'e^{0}+\\sec\\left(0\\right)+a_{e}' }, { type: 'expr', latex: '\\frac{\\tau}{\\pi}+\\operatorname{mean}\\left(2\\right)' }] }); });
      const p2 = await ctx.newPage(); await p2.addInitScript(() => { localStorage['calc:current'] = '"old"'; }); await p2.goto(page.url()); await p2.waitForTimeout(300);
      assert.match(await p2.locator('.row >> nth=1').textContent(), /= 4$/); assert.equal(await p2.locator('.row >> nth=0 >> .euler').count(), 1); await p2.close();
    });
    await step('table with regression', async () => {
      await fresh(); await setClip('x\ty\n1\t2.1\n2\t3.9\n3\t6.2\n4\t7.8'); await page.keyboard.press(`${M}+v`); await page.waitForTimeout(150);
      assert.equal(await page.locator('.row.table').count(), 1);
      await page.click('.tail'); await type('y_1~mx_1+b'); await page.waitForTimeout(900); assert.match(await page.textContent('.fit'), /R²/); await shot('table');
    });
    await step('a clicked point can be saved to the list', async () => {
      const px = async (x, y) => { const v = (await doc()).view, b = await page.locator('canvas').boundingBox(); return [b.x + b.width / 2 + (x - v.cx) / v.ux, b.y + b.height / 2 - (y - v.cy) / v.uy]; };
      const lines = async () => (await doc()).items.map((i) => i.latex);
      await fresh(); await setClip('y=sqrt(x+1)/2\ny=2'); await page.keyboard.press(`${M}+v`);
      // Line 2 is selected, so one click has to select the curve and find its intercept, wobble included.
      const [x, y] = await px(0, 0.5); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 1, y + 1); await page.mouse.up();
      assert.equal(await page.textContent('button.pin'), '(0, 0.5)'); await page.waitForTimeout(150); await shot('pin');
      await page.mouse.click(x, y); assert.equal(await page.locator('button.pin').count(), 0);
      await page.mouse.click(x, y); await page.click('button.pin'); await page.waitForTimeout(150); await shot('pin-saved');
      assert.deepEqual(await lines(), ['y=\\frac{\\sqrt{x+1}}{2}', '\\left(0,0.5\\right)', 'y=2']); assert.equal(await page.locator('button.pin').count(), 0);
      await type('+(1,1)'); assert.equal((await lines())[1], '\\left(0,0.5\\right)+\\left(1,1\\right)');
      await page.mouse.click(...await px(-1, 0)); assert.equal(await page.textContent('button.pin'), '(−1, 0)'); await shot('pin-start');
      // Tracing along the line shows the same label, minus the button.
      const look = (q) => page.locator(q).evaluate((e) => { const c = getComputedStyle(e); return [c.font, c.color, c.backgroundColor, c.borderColor, c.borderRadius, c.boxShadow, e.offsetHeight].join(); });
      const point = await look('button.pin'); await page.mouse.move(...await px(3, 1)); await page.mouse.down(); await page.waitForTimeout(80);
      assert.equal(await page.textContent('.tip'), '(3, 1)'); assert.equal(await look('.tip'), point); assert.equal(await page.locator('.tip svg').count(), 0); await shot('trace');
      await page.mouse.up(); await page.mouse.move(5, 5); await page.waitForTimeout(80); assert.equal(await page.locator('.tip:visible').count(), 0);
      // An intersection keeps the digits its label rounds away.
      await fresh(); await setClip('y=x^2\ny=2'); await page.keyboard.press(`${M}+v`); await page.mouse.click(...await px(-Math.SQRT2, 2)); await page.click('button.pin');
      assert.ok((await lines()).includes('\\left(-1.414213562,2\\right)'), String(await lines()));
      // Editing the equation drops its labels; a computed point can be saved too.
      await fresh(); await type('y=x-2'); await page.mouse.click(...await px(2, 0)); assert.equal(await page.locator('button.pin').count(), 1);
      await page.click('.row .mathfield'); await page.keyboard.press('End'); await type('1'); await page.waitForTimeout(100); assert.equal(await page.locator('button.pin').count(), 0);
      await fresh(); await setClip('f(x)=x^2+1\n(1,f(1))'); await page.keyboard.press(`${M}+v`); await page.mouse.click(...await px(1, 2)); await page.click('button.pin'); assert.equal((await lines())[2] , '\\left(1,2\\right)');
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
  // complex
  group(async ({ page, ctx, step, fresh, type, clip, setClip, doc, shot, M }) => {
    await step('complex mode turns on from the suggestion', async () => {
      await type('3+2i'); await page.click('text=Turn on complex mode'); await page.waitForTimeout(150);
      assert.equal((await doc()).settings.complex, true); assert.equal(await page.textContent('.point output'), '3 + 2i');
    });
    await step('dragging a complex point rewrites it, even across the real axis', async () => {
      const v = (await doc()).view, c = await page.locator('canvas').boundingBox();
      const px = (x, y) => [c.x + c.width / 2 + (x - v.cx) / v.ux, c.y + c.height / 2 - (y - v.cy) / v.uy];
      await page.mouse.move(...px(3, 2)); await page.mouse.down(); await page.mouse.move(...px(2, 0)); await page.waitForTimeout(80); await page.mouse.move(...px(2, -1)); await page.waitForTimeout(80); await page.mouse.move(...px(2, -4)); await page.mouse.up();
      assert.equal((await doc()).items[0].latex, '2-4i');
    });
    await step('complex values, loci and curves', async () => {
      await page.click('.tail'); await setClip('z=1+2i\nz^2\n[3euler^(2pi*i*k/7) for k=[1...7]]\n|x+i*y-1|=2\ny=sqrt(x)\n(1+t)euler^(6i*t)\neuler^(i*pi)'); await page.keyboard.press(`${M}+v`); await page.waitForTimeout(200);
      assert.equal(await page.locator('.error').count(), 0); assert.match(await page.locator('.row >> nth=2').textContent(), /−3 \+ 4i/); assert.match(await page.locator('.row >> nth=7').textContent(), /−1$/);
      await page.click('[title="Graph settings"]'); assert.ok(await page.locator('.segmented button:has-text("Degrees")').isDisabled()); await shot('complex');
      await page.keyboard.press('Escape'); await page.click('.pad-btn'); await page.click('text=Functions'); await page.waitForTimeout(150); assert.ok(await page.locator('.key[title="Imaginary unit"]').isVisible()); await shot('complex-pad');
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
