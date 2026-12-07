import { chromium } from '@playwright/test';
import { pathToFileURL } from 'node:url';
const [, , ...dirs] = process.argv;
const b = await chromium.launch();
for (const dir of dirs) {
  const p = await b.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  const url = pathToFileURL(dir + '/index.html').href;
  for (const hash of ['#/overview', '#/groups', '#/flaky']) {
    await p.goto(url + hash); await p.waitForTimeout(300);
    const h1 = await p.locator('main h1, main h2, #app h1, #app h2').first().textContent();
    const extra = await p.locator('#flaky-groups, th:has-text("Likely cause")').allTextContents();
    console.log(`${dir.split(/[\/]/).slice(-2).join('/')} ${hash}: "${h1}" ${extra.join(' | ')}`);
  }
  await p.goto(url + '#/flaky'); await p.screenshot({ path: dir + '/../flaky-tab.png', fullPage: true });
  console.log('  errors:', errs.length ? errs : 'none');
}
await b.close();
