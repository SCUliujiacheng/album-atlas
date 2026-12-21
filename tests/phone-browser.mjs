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
    window.largeLibrary = () => {
      Object.assign(albums[1], { count: 1064, review: 2 });
      albums.push(...Array.from({length: 80}, (_,i)=>({path:'Pictures/Trip-'+i+'/', count:33, writable:true})));
    };
    window.filedAll = () => { albums.splice(0,3); };
    window.actions = [];
    // A separate two-page plan. Re-scan sees durable keeps even if next fails.
    window.startReviewTest = scenario => {
      const path = 'Pictures/Screenshots/';
      const queue = ['101','102','103'].map(id => ({id, name:'review-'+id+'.jpg', path}));
      const refs = [{id:'example',path:'Pictures/Trip-74/'}];
      const albums = [{path,count:3,review:3,writable:true},{path:refs[0].path,count:1,writable:true}];
      window.reviewReply = request => {
        if (request.action === 'keepReviewed') {
          const kept = request.ids.length;
          Object.assign(albums[0], {review:queue.length-kept,kept});
          return {kept,canContinue:request.continueReview === true && scenario !== 'stale'};
        }
        return {
          authorize:{albums}, scan:{albums,hasFiledPhotos:true}, covers:{covers:[photos[0]]},
          prepare:request.review ? {offset:0,total:3,refs,loose:queue.slice(0,2)} : {error:'unexpected'},
          next:scenario === 'fail-next' ? {error:'stale'} : {offset:2,total:3,refs,loose:queue.slice(2)},
          thumb:scenario === 'unreadable' && request.id === '102' ? {error:'unreadable'} : {jpeg:photos[0]},
          apply:{applied:0,ids:[],moved:[]},
        }[request.action] || {error:'unexpected'};
      };
      return window.actions.length;
    };
    const examples = [{id:'x',path:'Pictures/Coast/'},{id:'y',path:'Pictures/Forest/'}];
    const recovery = {
      token:'test-preview', id:'1788888800000',
      rows:['missing','existing','conflict','alternate','unsupported','blocked','moved','damaged'].map((state,i)=>({
        state, eligible:[0,2,3].includes(i), bytes:1900, image:photos[0],
        source:'DCIM/Camera/IMG-相机-0000-2026-very-long-filename-'+i+'.jpg',
        dest:i<2?'DCIM/Camera/IMG-相机-0000-2026-very-long-filename-'+i+'.jpg':'Pictures/Photos Helper 1788888800000/'+i+'-shot.jpg',
      })),
    };
    port1.onmessage = ({data}) => {
      const request = JSON.parse(data);
      window.actions.push(request);
      if (window.reviewReply) return port1.postMessage(JSON.stringify(window.reviewReply(request)));
      if (request.action === 'keepReviewed') Object.assign(albums[1], { review:1, kept:1 });
      if (request.action === 'reopenKept') Object.assign(albums[1], { review:2, kept:0 });
      const reply = {
        keepReviewed:{kept:1}, reopenKept:{reopened:1},
        authorize:{albums}, scan:{albums,hasFiledPhotos:true}, covers:{covers:photos},
        importBackup:window.badBackup ? {error:'badBackup'} : recovery,
        recoverLocal:recovery,
        restoreSelected:{results:[{index:0,state:'restored'},{index:2,state:'changed'}]},
        prepare:request.review ? {offset:0, total:2, refs:[{path:'Pictures/Trip-74/'}],
          loose:[{id:'1',name:'valid.jpg'},{id:'2',name:'broken.jpg'}]} : {
            offset:0,total:4,refs:examples,loose:[
              {id:'1',name:'long-photo-name-summer-2026-very-long-name.jpg',path:'DCIM/Camera/'},
              {id:'2',name:'broken.jpg',path:'DCIM/Camera/'},
              {id:'3',name:'download.jpg',path:'Download/'},
            ]},
        next:{offset:3,total:4,refs:examples,loose:[{id:'4',name:'next.jpg',path:'DCIM/Camera/'}]},
        thumb: request.id==='2' ? {error:'unreadable'} : {jpeg:photos[request.id==='y'||request.id==='3'?1:0]},
        apply:{ids:['1'],moved:[],applied:1},
        details:{items:[{state:'applied',move:false,source:'Download/photo.jpg',dest:'Pictures/Forest/photo.jpg'}]},
        undoRun:{batches:2,undone:4,remaining:1},
        history:{batches:window.runRows || (request.query === 'absent' ? [] : [{id:'1788888800000',applied:4,interrupted:0,undone:0,
          move:false,bytes:600000,count:4,match:request.query ? 'Download/<tag>photo.jpg' : ''}])},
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
  await page.locator('#preview-plan').click();
  await page.locator('#file-picked:enabled').waitFor();
  const writes = () => page.evaluate(()=>window.actions.filter(r=>['apply','defer','resetReview'].includes(r.action)));
  assert.deepEqual(await writes(),[]);
  // Isolate grouped choices from the actual preview and the native bridge.
  const grouped = await page.evaluate(async photos => {
    const { renderPhotos } = await import('/src/phone-results.js');
    const el = (tag, text = '', cls = '') => Object.assign(document.createElement(tag), {textContent:text, className:cls});
    const panel = el('div');
    const results = [{}, {}, {}, {edited:true}, {choice:'Forest'}, {target:'Coast'},
      {strength:'strong'}, {strength:'weak'}, {unreadable:true}, {applied:true}, {conflict:true},
      {suggestion:'Forest'}, {suggestion:'Removed'}, {suggestion:'Removed'}]
      .map((overrides, i) => ({name:i+'.jpg', strength:'similar', suggestion:'Coast', choice:'',
        thumb:'data:image/jpeg;base64,'+photos[0], example:'data:image/jpeg;base64,'+photos[1], ...overrides}));
    const protectedRows = JSON.stringify(results.slice(3));
    const update = () => {
      panel.replaceChildren();
      renderPhotos({panel, results, el, targets:['Coast','Forest'], albumLabel:p=>p, t:cn=>cn, busy:false, update});
    };
    update();
    const toggle = () => panel.querySelector('.group-toggle').click();
    const state = {groups:panel.querySelectorAll('.review-group').length, images:panel.querySelectorAll('.group-photos img').length};
    panel.querySelector('.group-photos button').click();
    const dialog = document.querySelector('dialog.inspect-photo[open]');
    state.comparison = dialog.querySelectorAll('img').length;
    dialog.close();
    toggle();
    state.picked = results.slice(0,3).every(r=>r.edited && r.choice==='Coast');
    const select = panel.querySelector('.photo-row select');
    select.value = 'Forest';
    select.dispatchEvent(new Event('change'));
    toggle();
    state.cleared = results.slice(0,3).map(r=>r.choice);
    toggle();
    state.reselected = results.slice(0,3).map(r=>r.choice);
    state.preserved = JSON.stringify(results.slice(3))===protectedRows;
    return state;
  }, photos);
  assert.deepEqual(grouped, {groups:1, images:3, comparison:2, picked:true, cleared:['Forest','',''],
    reselected:['Forest','Coast','Coast'], preserved:true});
  // Review a close call and protect explicit skips without touching the bridge.
  await page.evaluate(async photos => {
    const { renderPhotos } = await import('/src/phone-results.js');
    const el = (tag, text = '', cls = '') => Object.assign(document.createElement(tag), {textContent:text, className:cls});
    const panel = el('div');
    panel.id = 'choice-check';
    document.body.prepend(panel);
    const src = i => 'data:image/jpeg;base64,' + photos[i];
    const results = [0, 1, 2, 3].map(i => ({ name:'review-'+i+'.jpg', thumb:src(i%3), strength:'similar',
      suggestion:'Coast', choice:'', example:src(0), alternative:'Forest', alternativeExample:src(1) }));
    results.push({ ...results[0], name:'previous.jpg', applied:true, target:'Coast' });
    const update = () => {
      panel.replaceChildren();
      renderPhotos({panel, results, el, targets:['Coast','Forest'], albumLabel:p=>p, t:cn=>cn, busy:false, update});
    };
    update();
  }, photos);
  const sandbox = page.locator('#choice-check');
  const choices = () => sandbox.locator('.photo-row select').evaluateAll(nodes=>nodes.map(n=>n.value));
  const skip = sandbox.locator('.group-skip'), group = sandbox.locator('.group-toggle');
  await skip.first().click();
  await group.click();
  assert.deepEqual(await choices(),['','Coast','Coast','Coast']);
  await skip.nth(1).click();
  await group.click();
  assert.deepEqual(await choices(),['','','','']);
  await group.click();
  assert.deepEqual(await choices(),['','','Coast','Coast']);
  await skip.first().click();
  assert.deepEqual(await choices(),['','','Coast','Coast']);
  await sandbox.locator('.group-photos .inspect').nth(2).click();
  const modal = page.locator('.inspect-photo[open]');
  assert.deepEqual(await modal.locator('img').evaluateAll(nodes=>nodes.map(n=>n.alt)),['review-2.jpg','Coast','Forest']);
  assert.equal(await modal.locator('.inspect-pick[aria-pressed=true]').count(),1);
  await check('phone-compare');
  await modal.locator('.inspect-pick').nth(1).click();
  assert.deepEqual(await choices(),['','','Forest','Coast']);
  await group.click();
  assert.deepEqual(await choices(),['Coast','','Forest','Coast']);
  await sandbox.locator('.group-photos .inspect').first().click();
  await modal.locator('.inspect-skip').click();
  await skip.last().click();
  assert.ok(await group.isDisabled());
  assert.deepEqual(await choices(),['','','Forest','']);
  await sandbox.locator('.photo-row .inspect').last().click();
  assert.equal(await modal.locator('.inspect-pick, .inspect-skip').count(),0);
  await page.evaluate(()=>window.atlasBack());
  await sandbox.evaluate(node=>node.remove());
  assert.deepEqual(await writes(),[]);
  // A full page must scroll inside the dialog. Shrinking the tracks can hide
  // the bottom half of every tile behind the next row on a short screen.
  await page.evaluate(async photos => {
    const { chooseKept } = await import('/src/phone-results.js');
    const el = (tag, text = '', cls = '') => Object.assign(document.createElement(tag), {textContent:text, className:cls});
    const rows = Array.from({length:30}, (_,i) => ({id:String(i),name:i+'.jpg',thumb:'data:image/jpeg;base64,'+photos[i%2]}));
    chooseKept({ rows, el, t:cn=>cn, save:ids=>{ window.keptIds=ids; } });
  }, photos);
  await page.locator('#keep-all').click();
  for (const [width,height] of [[320,620],[360,780],[780,360]]) {
    await page.setViewportSize({width,height});
    const fits = await page.locator('.keep-grid').evaluate(grid => {
      const tiles = Array.from(grid.children,t=>t.getBoundingClientRect());
      return grid.scrollHeight > grid.clientHeight && grid.scrollWidth <= grid.clientWidth + 1 &&
        tiles.every((t,i)=>t.height >= 65 && (i<3 || tiles[i-3].bottom<=t.top));
    });
    assert.ok(fits,'Review grid overlapped at '+width);
  }
  await page.locator('.keep-grid button').last().click();
  await page.locator('#confirm-keep').click();
  assert.deepEqual(await page.evaluate(()=>window.keptIds),Array.from({length:29},(_,i)=>String(i)));
  await page.setViewportSize({width:360,height:780});
  assert.deepEqual(await writes(),[]);
  assert.equal(await page.locator('.photo-row select').count(),2);
  assert.equal(await page.locator('.photo-row select').first().inputValue(),'Pictures/Coast/');
  assert.equal(await page.locator('.photo-row select').last().inputValue(),'Pictures/Forest/');
  await check('phone-preview');
  assert.equal(await page.locator('#keep-reviewed').count(),0);
  await page.locator('.inspect').first().click();
  assert.equal(await page.locator('.inspect-photo img').count(),2);
  assert.match(await page.locator('.inspect-photo').innerText(),/最相似的样片 · Coast/);
  await check('phone-inspect');
  await page.evaluate(()=>window.atlasBack());
  await page.locator('#next-batch').click();
  await page.getByText('next.jpg').waitFor();
  assert.deepEqual(await writes(),[]);
  await page.locator('#rescan').click();
  await page.locator('#file-move').click();
  await page.locator('#preview-plan').click();
  await page.locator('#file-picked:enabled').waitFor();
  assert.match(await page.locator('#file-picked').textContent(),/移动 1 张、复制 1 张/);
  await page.locator('#clear-picks').click();
  assert.ok(await page.locator('#file-picked').isDisabled());
  await page.locator('.photo-row select').first().selectOption('Pictures/Forest/');
  page.once('dialog', d => d.dismiss());
  await page.locator('#tab-backup').click();
  assert.equal(await page.locator('.photo-row select').first().inputValue(),'Pictures/Forest/');
  assert.deepEqual(await writes(),[]);
  await page.locator('#file-picked').click();
  await page.getByText('手动分配完成，共 1 张。').waitFor();
  assert.deepEqual(await writes(),[{action:'apply',items:[{id:'1',target:'Pictures/Forest/'}],move:true}]);
  await page.locator('#rescan').click();
  await page.locator('#library summary').click();
  await page.locator('.album-row select').first().selectOption('ignore');
  assert.match(await page.locator('.scope-count').textContent(), /4 张散图/);
  await page.locator('#file-move').click();
  assert.equal(await page.locator('#file-move').getAttribute('aria-pressed'), 'true');
  await page.locator('#tab-backup').click();
  await page.locator('.batch .miniatures img').first().waitFor();
  await check('phone-history');
  const search = page.locator('#backup-query');
  await search.fill('absent');
  await search.press('Enter');
  await page.getByText('没有找到匹配的备份。').waitFor();
  await search.fill('  photo ');
  await search.press('Enter');
  await page.locator('.backup-match').waitFor();
  assert.equal(await search.inputValue(),'photo');
  assert.equal(await page.locator('.backup-match').textContent(),'Download/<tag>photo.jpg');
  await page.locator('#reset-backups').click();
  await page.locator('#reset-backups').waitFor({state:'detached'});
  const writesToGallery=()=>page.evaluate(()=>window.actions.filter(r=>r.action==='restoreSelected'));
  await page.locator('#import-backup').click();
  await page.locator('#confirm-recovery:enabled').waitFor();
  assert.equal(await page.locator('.restore-row input').count(),3);
  assert.equal(await page.locator('.restore-row img').count(),8);
  await page.getByText('原图已移动，返回备份可撤回').waitFor();
  await page.getByText('本机备份受损，请尝试导出的 ZIP').waitFor();
  assert.equal(await page.locator('.restore-row input:checked').count(),1);
  await check('phone-recovery');
  await page.locator('#recover-item-2').check();
  assert.match(await page.locator('#confirm-recovery').innerText(),/恢复 2 张/);
  page.once('dialog',d=>d.dismiss());
  await page.locator('#confirm-recovery').click();
  assert.deepEqual(await writesToGallery(),[]);
  assert.equal(await page.locator('.restore-row input:checked').count(),2);
  page.once('dialog',d=>d.accept());
  await page.locator('#confirm-recovery').click();
  await page.getByText('恢复结果',{exact:true}).waitFor();
  assert.deepEqual(await writesToGallery(),[{action:'restoreSelected',token:'test-preview',indices:[0,2]}]);
  assert.equal(await page.locator('#confirm-recovery').count(),0);
  assert.match(await page.locator('.restore-list').innerText(),/文件状态变化/);
  await check('phone-recovery-done');
  await page.locator('#close-recovery').click();
  await page.evaluate(()=>{window.badBackup=true;});
  await page.locator('#import-backup').click();
  await page.getByText(/无法验证备份/).waitFor();
  assert.equal(await page.locator('#confirm-recovery').count(),0);
  await page.locator('#recover-1788888800000').click();
  await page.locator('#confirm-recovery:enabled').waitFor();
  await page.locator('#language').click();
  await check('phone-recovery-en');
  await page.locator('#language').click();
  await page.locator('#close-recovery').click();
  assert.equal((await writesToGallery()).length,1);
  await page.locator('[id^=detail-]').click();
  await page.locator('.batch-items').waitFor();
  assert.match(await page.locator('.batch-items').textContent(), /Pictures\/Forest\/photo.jpg/);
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
  await page.evaluate(()=>window.largeLibrary());
  await page.locator('#tab-album').click();
  await page.locator('#read-library').click();
  await page.locator('#clear-targets:enabled').waitFor();
  assert.ok(await page.locator('#file-now').isDisabled());
  await page.locator('#clear-targets').click();
  const setRole = async (name,role) => page.locator('[data-path="pictures/'+name+'/"] select').selectOption(role);
  await setRole('trip-74','target');
  await setRole('coast','target');
  assert.equal(await page.locator('.one-example').count(),0);
  await setRole('trip-75','target');
  await page.locator('#library details summary').click();
  assert.match(await page.locator('.one-example').innerText(),/Only one example in Coast/);
  await check('phone-mixed');
  await page.locator('#library details summary').click();
  await setRole('trip-76','target');
  await setRole('trip-77','target');
  assert.equal(await page.locator('.expanded-examples').count(), 0);
  await setRole('coast','ignore');
  assert.match(await page.locator('.expanded-examples').innerText(), /16 examples/);
  assert.ok(!await page.getByText(/Up to 4 examples/).count());
  await page.locator('#library details summary').click();
  await check('phone-expanded');
  await page.locator('#library details summary').click();
  for (const i of [71,72,73]) await setRole('trip-'+i,'target');
  assert.equal(await page.locator('.expanded-examples').count(), 0);
  await page.locator('#clear-targets').click();
  await page.locator('#filter-albums').fill('trip-74');
  assert.equal(await page.locator('.album-row:visible').count(),1);
  await page.locator('.album-row:visible select').selectOption('target');
  assert.ok(await page.locator('#file-now').isEnabled());
  assert.equal(await page.locator('#filter-albums').inputValue(), 'trip-74');
  await page.locator('#all-batches').check();
  assert.ok(await page.locator('#all-batches').isChecked());
  await page.locator('#file-move').click();
  assert.equal(await page.locator('#all-batches').count(),0);
  await page.locator('#file-copy').click();
  assert.ok(!await page.locator('#all-batches').isChecked());
  await check('phone-queue');
  await page.locator('#suggest-review').click();
  await page.locator('#file-picked:enabled').waitFor();
  assert.match(await page.locator('#library').innerText(),/Others stay in review/);
  assert.equal((await writes()).length,1);
  assert.equal(await page.locator('#keep-reviewed').count(),0);
  await page.locator('#clear-picks').click();
  await page.locator('#keep-reviewed').click();
  await page.locator('#keep-all').click();
  await page.keyboard.press('Escape');
  await page.locator('.keep-review').waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>window.actions.some(a=>a.action==='keepReviewed')),false);
  await page.locator('#rescan').click();
  await page.locator('#review-photos').click();
  await page.locator('#keep-reviewed').click();
  assert.equal(await page.locator('.keep-grid button').count(),1);
  assert.ok(await page.locator('#confirm-keep').isDisabled());
  await page.locator('#keep-all').click();
  assert.equal(await page.locator('.keep-grid button').getAttribute('aria-pressed'),'true');
  await page.locator('.keep-grid button').click();
  assert.ok(await page.locator('#confirm-keep').isDisabled());
  await page.locator('.keep-grid button').click();
  await check('phone-keep');
  await page.locator('#confirm-keep').click();
  await page.locator('#reopen-kept:enabled').waitFor();
  assert.deepEqual(await page.evaluate(()=>window.actions.filter(a=>a.action==='keepReviewed')),[{action:'keepReviewed',ids:['1']}]);
  assert.match(await page.locator('#review-photos').innerText(),/Review 1/);
  await check('phone-kept');
  page.once('dialog',d=>d.dismiss());
  await page.locator('#reopen-kept').click();
  assert.equal(await page.evaluate(()=>window.actions.some(a=>a.action==='reopenKept')),false);
  page.once('dialog',d=>d.accept());
  await page.locator('#reopen-kept').click();
  await page.locator('#reopen-kept').waitFor({state:'detached'});
  assert.match(await page.locator('#review-photos').innerText(),/Review 2/);
  assert.equal((await writes()).length,1);
  await page.locator('#review-photos').click();
  await page.getByText('Unreadable', {exact:true}).waitFor();
  assert.equal(await page.locator('.album-row select').count(),1);
  await page.locator('.album-row select').selectOption('Pictures/Trip-74/');
  assert.equal(await page.locator('#keep-reviewed').count(),0);
  await page.locator('#file-picked').click();
  await page.getByText('Manually filed 1 photo.', {exact:true}).waitFor();
  assert.equal(await page.locator('.album-row select').count(),0);
  await check('phone-review');
  await page.evaluate(()=>window.filedAll());
  await page.locator('#rescan').click();
  await page.locator('#completed-backups').waitFor();
  assert.equal(await page.locator('#file-now').count(),0);
  assert.match(await page.locator('#library').innerText(),/Nothing left/);
  await check('phone-completed');
  await page.evaluate(()=>{
    window.runRows=['one','two','one',undefined,'two'].map((runId,index)=>({
      runId,id:String(1788888800000-index),applied:index===0?3:2,interrupted:0,undone:0,
      move:index===4,bytes:4000,count:3,
    }));
  });
  await page.locator('#tab-backup').click();
  const groupUndo=page.locator('[id^="revert-run-"]');
  await groupUndo.first().waitFor();
  assert.equal(await groupUndo.count(),1);
  await check('phone-run');
  page.once('dialog',d=>d.dismiss());
  await groupUndo.click();
  assert.equal(await page.evaluate(()=>window.actions.filter(a=>a.action==='undoRun').length),0);
  page.once('dialog',d=>d.accept());
  await groupUndo.click();
  await page.getByText(/1 protected/).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.actions.filter(a=>a.action==='undoRun')),[
    {action:'undoRun',runId:'one',ids:['1788888800000','1788888799998'],remaining:5},
  ]);
  await page.locator('#backup-query').fill('test');
  await page.locator('#backup-query').press('Enter');
  await page.locator('#reset-backups').waitFor();
  assert.equal(await groupUndo.count(),0);
  await page.evaluate(()=>window.runRows.push({id:'bad',damaged:true}));
  await page.locator('#reset-backups').click();
  await page.locator('#reset-backups').waitFor({state:'detached'});
  assert.equal(await groupUndo.count(),0);

  // Keeping a page is an explicit choice, independent of whether we ask for suggestions.
  const keep = page.locator('#keep-reviewed:enabled');
  const selectPage = page.locator('#keep-all');
  const advance = page.locator('#keep-continue');
  const saveKeep = page.locator('#confirm-keep');
  let start;
  const calls = () => page.evaluate(i => window.actions.slice(i), start);
  const operations = async () => (await calls()).filter(r =>
    !['authorize','covers','prepare','thumb','scan'].includes(r.action));
  const keptPage = {action:'keepReviewed',ids:['101','102']};
  const keepAndNext = [{...keptPage,continueReview:true},{action:'next'}];
  const beginReview = async (scenario, entry = 'review-photos') => {
    start = await page.evaluate(s => window.startReviewTest(s), scenario);
    await page.locator('#tab-album').click();
    await page.locator('#read-library:enabled').click();
    await page.locator('#'+entry+':enabled').click();
    if (entry === 'suggest-review') {
      await page.locator('#file-picked:enabled').waitFor();
      await page.locator('#clear-picks').click();
    }
    await keep.waitFor();
  };
  const continueReview = async () => {
    await keep.click();
    await selectPage.click();
    assert.equal(await advance.isChecked(),false);
    await advance.check();
    await saveKeep.click();
  };
  const cancelKeep = async () => {
    await page.keyboard.press('Escape');
    await page.locator('.keep-review').waitFor({state:'detached'});
  };

  await beginReview('ok');
  await keep.click();
  assert.ok(await advance.isDisabled());
  const firstTile = page.locator('.keep-grid button').first();
  await firstTile.click();
  assert.ok(await advance.isDisabled());
  await selectPage.click();
  assert.ok(await advance.isEnabled());
  assert.equal(await advance.isChecked(),false);
  await advance.check();
  await check('phone-keep-continue');
  await firstTile.click();
  assert.ok(await advance.isDisabled());
  assert.equal(await advance.isChecked(),false);
  await selectPage.click();
  assert.equal(await advance.isChecked(),false);
  await advance.check();
  await cancelKeep();
  assert.deepEqual(await operations(),[]);
  await keep.click();
  await selectPage.click();
  await saveKeep.click();
  await page.locator('#reopen-kept:enabled').waitFor();
  assert.deepEqual(await operations(),[keptPage]);

  for (const scenario of ['unreadable','conflict']) {
    await beginReview(scenario);
    if (scenario === 'conflict') {
      await page.locator('.photo-row select').first().selectOption('Pictures/Trip-74/');
      await page.locator('#file-picked:enabled').click();
      await page.getByText('Name or write conflict',{exact:true}).waitFor();
    }
    await keep.click();
    assert.equal(await page.locator('.keep-grid button').count(),1);
    await selectPage.click();
    assert.equal(await advance.count(),0);
    await cancelKeep();
  }

  await beginReview('stale');
  await continueReview();
  await page.locator('#reopen-kept:enabled').waitFor();
  assert.deepEqual(await operations(),keepAndNext.slice(0,1));

  await beginReview('fail-next','suggest-review');
  await continueReview();
  await page.locator('#retry:enabled').waitFor();
  assert.match(await page.locator('.phone-status').innerText(),/Kept in place · 2.*Read albums again/);
  assert.equal(await page.locator('#keep-reviewed,#file-picked,#next-batch,.photo-row,.keep-review[open]').count(),0);
  await page.locator('#retry').click();
  await page.locator('#reopen-kept:enabled').waitFor();
  assert.match(await page.locator('#review-photos').innerText(),/Review 1/);
  assert.deepEqual(await operations(),keepAndNext);

  for (const entry of ['review-photos','suggest-review']) {
    await beginReview('ok',entry);
    await continueReview();
    await page.getByText('review-103.jpg',{exact:true}).waitFor();
    assert.deepEqual(await page.locator('.photo-name').allTextContents(),['review-103.jpg']);
    assert.deepEqual(await operations(),keepAndNext);
    const reads = (await calls()).filter(r => r.action === 'thumb').map(r => r.id);
    assert.deepEqual(reads,entry === 'suggest-review' ? ['example','101','102','103'] : ['101','102','103']);
    if (entry === 'suggest-review') {
      await page.locator('#file-picked:enabled').waitFor();
      await page.locator('#clear-picks').click();
    }
    await keep.click();
    await selectPage.click();
    assert.equal(await advance.count(),0);
    await cancelKeep();
  }
  assert.deepEqual(errors, []);
  console.log('PASS phone tabs, roles, copy default, read-only preview, sample comparison, choice edits, move and copy counts, backup details, 86 albums, manual review, keep & continue with retry, unreadable sources, zh/en portrait/landscape');
} finally {
  await browser.close();
  server.close();
}
