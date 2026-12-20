// Exercise the packaged UI with a fake, local-only bridge. Real MediaStore
// permissions, file placement and rollback require the emulator test in docs.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { startServer } from '../scripts/serve.mjs';

const server = await startServer({ port: 0 });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
const host = 'https://appassets.androidplatform.net';
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
const photos = await Promise.all(['shore','forest','city'].map(async key =>
  (await readFile(new URL('../assets/demo/' + key + '-01.jpg', import.meta.url))).toString('base64')));
try {
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    assert.equal(url.origin, host);
    const response = await route.fetch({ url: 'http://127.0.0.1:' + server.address().port + url.pathname });
    await route.fulfill({ response });
  });
  await page.goto(host + '/index.html');
  assert.match(await page.title(), /photos helper/);
  await page.evaluate(photos => {
    const {port1, port2} = new MessageChannel();
    const albums = ['DCIM/Camera/', 'Pictures/Screenshots/', 'Download/', 'Pictures/Coast/', 'Pictures/Forest/', 'Pictures/City/']
      .map((path,i) => ({path, count:i < 3 ? 2 : 1, writable:i !== 2}));
    port1.onmessage = ({data}) => {
      const request = JSON.parse(data);
      const reply = {
        authorize:{albums}, covers:{covers:photos},
        history:{batches:[{id:'1788888800000',applied:4,interrupted:0,undone:0,move:false,bytes:600000,count:4}]},
        mini:{images:photos},
      }[request.action] || { error:'unexpected' };
      port1.postMessage(JSON.stringify(reply));
    };
    window.postMessage('atlas-library-v1', location.origin, [port2]);
  }, photos);
  const check = async name => {
    for (const width of [320, 360, 412, 780]) {
      await page.setViewportSize({width, height:width === 780 ? 360 : 780});
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(overflow <= 1, name + ' overflow ' + overflow + ' at ' + width);
      if (width === 360 && process.env.PHONE_CAPTURES) {
        await page.screenshot({path:process.env.PHONE_CAPTURES + '/' + name + '.png'});
      }
    }
    await page.setViewportSize({width:360,height:780});
  };
  await page.locator('#read-library:enabled').waitFor();
  await check('phone-home');
  await page.locator('#read-library').click();
  await page.locator('#file-now:enabled').waitFor();
  assert.match(await page.locator('.scope-count').textContent(), /6 张散图 · 3 个目标相册/);
  assert.equal(await page.locator('#file-copy').getAttribute('aria-pressed'), 'true');
  await check('phone-scope');
  await page.locator('#library summary').click();
  await page.locator('.album-row select').first().selectOption('ignore');
  assert.match(await page.locator('.scope-count').textContent(), /4 张散图/);
  await page.locator('#file-move').click();
  assert.equal(await page.locator('#file-move').getAttribute('aria-pressed'), 'true');
  await page.locator('#tab-backup').click();
  await page.locator('.batch .miniatures img').first().waitFor();
  await check('phone-history');
  await page.locator('#tab-album').click();
  await page.locator('#language').click();
  await check('phone-english');
  await page.locator('#read-library').click();
  await page.locator('#file-now:enabled').waitFor();
  assert.equal(await page.locator('#file-copy').getAttribute('aria-pressed'), 'true');
  assert.match(await page.locator('.scope-count').textContent(), /4 loose photos/);
  await check('phone-english-scope');
  await page.locator('#tab-manual').click();
  await page.locator('#choose').waitFor();
  await check('phone-manual');
  assert.deepEqual(errors, []);
  console.log('PASS phone tabs, album roles, copy default, backup previews, zh/en and portrait/landscape layouts');
} finally {
  await browser.close();
  server.close();
}
