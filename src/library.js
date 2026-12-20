import { extractEmbedding } from './embedding.js';
import { icon } from './phone-icons.js';
import { classify } from './ml.js';

export function defaultRole(album) {
  const name = album.path.replace(/\/+$/, '').split('/').pop().toLowerCase();
  if (/^(camera|screenshots?|screen shots|downloads?|相机|截屏|截图|屏幕截图|下载)$/.test(name)) return 'source';
  return album.writable ? 'target' : 'ignore';
}

export async function matchLibrary(plan, read, progress) {
  const training = new Map(), results = [];
  let done = 0;
  for (const item of [...plan.refs, ...plan.loose]) {
    progress(++done, plan.refs.length + plan.loose.length);
    const { vector, thumb } = await read(item);
    if (done <= plan.refs.length) {
      if (!training.has(item.path)) training.set(item.path, { id: item.path, vectors: [] });
      training.get(item.path).vectors.push(vector);
    } else {
      const result = classify(vector, [...training.values()]);
      results.push({ ...item, thumb, target: result.albumId, suggestion: result.suggestionId });
    }
  }
  return results;
}

export function mountLibrary(t) {
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const $ = s => document.querySelector(s);
  function label(node, cn, en) {
    node.dataset.cn = cn;
    node.dataset.en = en;
  }
  const hero = $('.hero');
  const workspace = $('#workspace');
  const nav = el('nav', '', 'phone-nav');
  document.body.append(nav);
  label($('#hero-title'), '相册罗盘', 'photos helper');
  label($('.hero-copy > p'), '把散落的照片，分到已有相册。', 'Sort loose photos into your existing albums.');
  $('.brand').onclick = e => { e.preventDefault(); if (!busy) home(); };
  label($('#work-title'), '手动整理与导出', 'Manual workspace');
  label($('footer span[data-cn]'), '照片与模型均在本机处理。', 'Photos and models stay on this device.');
  label($('#draft-tools .note'), '保存后可在此设备恢复照片与分组。新草稿将替换上一份。', 'A new draft replaces your previous on-device draft.');
  label($('#clear-dialog p'), '清空手动分组和未导出的改动？手机相册和分配备份会保留。', 'Clear manual edits? Albums and distribution backups will remain.');
  const credits = $('footer a');
  label(credits, '照片署名与许可', 'Credits & licenses');
  const creditsDialog = el('dialog');
  document.body.append(creditsDialog);
  credits.onclick = async ev => {
    ev.preventDefault();
    const close = el('button', t('关闭', 'Close'), 'button quiet');
    close.onclick = () => creditsDialog.close();
    const pre = el('pre');
    creditsDialog.replaceChildren(close, pre);
    creditsDialog.showModal();
    for (const file of ['assets/DEMO-CREDITS.md', 'THIRD_PARTY.md', 'LICENSE', 'vendor/APACHE-2.0.txt', 'vendor/exifr.LICENSE', 'vendor/fflate.LICENSE']) {
      pre.textContent += await (await fetch('/' + file)).text() + '\n';
    }
  };
  const section = el('section');
  section.id = 'library';
  $('.ruler').before(section);
  const start = el('div', '', 'actions');
  const shortcuts = $('.hero-copy .actions');
  hero.append(start);
  $('#workspace .mode-switch').before(shortcuts);
  shortcuts.classList.add('manual-actions');
  const status = el('p', '', 'phone-status');
  status.setAttribute('role', 'status');
  const panel = el('div');
  section.append(status, panel);

  let offset = 0, more = 0, targetsForReview = [];
  const albumLabel = path => {
    const name = path.split('/').slice(-2)[0];
    return ({ camera: t('相机', 'Camera'), screenshots: t('截图', 'Screenshots'), download: t('下载', 'Downloads') })[name.toLowerCase()] || name;
  };
  let port, waiting, busy = false, view = '', scan, move = false, batches = [], results = [];
  let roles = Object.create(null);
  try { Object.assign(roles, JSON.parse(localStorage.getItem('atlas-roles') || '{}')); } catch { /* optional */ }
  window.addEventListener('message', ev => {
    if (port || ev.data !== 'atlas-library-v1' || ev.ports.length !== 1) return;
    port = ev.ports[0];
    port.onmessage = event => {
      if (!waiting) return;
      const { resolve, reject } = waiting;
      waiting = null;
      const data = JSON.parse(event.data);
      if (data.error) reject(new Error(data.error));
      else resolve(data);
    };
    render();
  });
  const request = (action, data = {}) => new Promise((resolve, reject) => {
    if (!port || waiting) return reject(new Error('bridge'));
    waiting = { resolve, reject };
    port.postMessage(JSON.stringify({ action, ...data }));
  });
  const messages = {
    permission: ['需要允许访问照片才能识别相册。也可以在下方手动选图。', 'Allow photo access or use the manual picker below.'],
    cancelled: ['已取消，手机相册未更改。', 'Cancelled. Your albums are unchanged.'],
    stale: ['相册内容已改变，请重新读取。', 'Album contents changed. Refresh the library.'],
    tooMany: ['每次最多选择 24 个目标相册，请把其余相册设为忽略。', 'Choose at most 24 destination albums.'],
    space: ['空间不足，未开始分配。请先腾出备份空间。', 'Free up storage for a backup. Nothing was filed.'],
    scope: ['至少选择一个散图来源和一个有样片的目标相册。', 'Choose a source and at least one album with photos.'],
    preview: ['有照片无法识别，已停止分配。请检查照片和本机模型。', 'Could not read a photo or the local model. Filing stopped.'],
  };
  async function run(task) {
    if (busy) return;
    busy = true;
    status.textContent = '';
    section.setAttribute('aria-busy', 'true');
    window.scrollTo(0, 0);
    render();
    try { await task(); }
    catch (error) {
      status.textContent = t(...(messages[error.message] || [
        '操作未完成。请检查权限、空间及「备份与撤回」中的本次记录。',
        'Could not finish. Check access, storage and the latest backup.',
      ]));
      if (view === 'scope') scan = null;
    } finally {
      busy = false;
      section.setAttribute('aria-busy', 'false');
      render();
      window.scrollTo(0, 0);
    }
  }
  function button(id, text, task, style = 'small-action') {
    const b = el('button', text, style);
    b.id = id;
    b.type = 'button';
    b.disabled = busy || !port;
    b.onclick = () => run(task);
    return b;
  }
  async function loadScope(authorize = false, next = 0) {
    view = 'scope';
    offset = next;
    scan = null;
    status.textContent = t('正在读取本机相册…', 'Reading albums…');
    render();
    scan = await request(authorize ? 'authorize' : 'scan');
    for (const a of scan.albums) {
      if (!['source', 'target', 'ignore'].includes(roles[a.path])) roles[a.path] = defaultRole(a);
    }
    const paths = scan.albums.filter(a => a.writable && roles[a.path] === 'target').slice(0, 24).map(a => a.path);
    const { covers } = await request('covers', { paths });
    scan.covers = new Map(paths.map((p, i) => [p, covers[i]]));
    status.textContent = '';
  }
  async function history() {
    view = 'history';
    batches = (await request('history')).batches;
    for (const b of batches.slice(0, 6)) {
      b.images = (await request('mini', { id: b.id })).images;
    }
  }
  async function read(item) {
    try {
      const { jpeg } = await request('thumb', { id: item.id });
      const thumb = 'data:image/jpeg;base64,' + jpeg;
      const image = new Image();
      image.src = thumb;
      await image.decode();
      const { vector } = await extractEmbedding(image, { requiredModel: true });
      return { vector, thumb };
    } catch { throw new Error('preview'); }
  }
  async function distribute() {
    const plan = await request('prepare', { roles, offset });
    targetsForReview = [...new Set(plan.refs.map(r => r.path))];
    results = await matchLibrary(plan, read, (n, total) => {
      status.textContent = (n === 1 ? t('正在加载本机模型，首次使用可能需要几十秒… ', 'Starting offline model… ') : t('正在本机识别照片 ', 'Analyzing on device ')) + n + ' / ' + total;
    });
    const items = results.filter(r => r.target).map(({ id, target }) => ({ id, target }));
    let applied = 0, moved = 0;
    if (items.length) {
      status.textContent = t('正在备份原图并核对文件…', 'Backing up and verifying originals…');
      const batch = await request('apply', { items, move });
      applied = batch.applied;
      moved = batch.moved.length;
      for (const r of results) r.applied = batch.ids.includes(r.id);
    }
    const rest = plan.total - offset - results.length;
    more = rest;
    status.textContent = t(
      (moved ? '移动 ' + moved + ' 张，' : '') + '复制 ' + (applied - moved) + ' 张，未分配 ' + (results.length - applied) + ' 张。' + (rest ? '本批之外还有 ' + rest + ' 张。' : ''),
      moved + ' moved · ' + (applied - moved) + ' copied · ' + (results.length - applied) + ' left in place · ' + rest + ' outside this batch.',
    );
    view = 'result';
    scan = null;
  }
  function renderScope() {
    if (!scan) return;
    const albums = scan.albums;
    let sources = 0, targets = 0;
    const details = el('details');
    const summary = el('summary');
    details.append(summary);
    for (const a of albums) {
      const row = el('label', '', 'album-row');
      const select = el('select');
      select.disabled = busy;
      for (const [role, name] of [['source', t('散图来源', 'Source')], ['target', t('目标相册', 'Album')], ['ignore', t('忽略', 'Ignore')]]) {
        if (role === 'target' && !a.writable) continue;
        select.add(new Option(name, role, false, roles[a.path] === role));
      }
      select.onchange = () => {
        roles[a.path] = select.value;
        offset = 0;
        try { localStorage.setItem('atlas-roles', JSON.stringify(roles)); } catch { /* use in memory */ }
        render();
        panel.querySelector('details').open = true;
      };
      if (roles[a.path] === 'source') sources += a.count;
      if (roles[a.path] === 'target') targets++;
      row.append(el('span', a.path.slice(0, -1) + ' · ' + a.count), select);
      details.append(row);
    }
    panel.append(el('h2', t('本次整理', 'This batch')));
    if (scan.partial) panel.append(button('change-access', t('仅显示已授权照片 · 重新选择', 'Limited access · Change selection'), () => loadScope(true)));
    const scope = el('p', t(sources + ' 张散图 · ' + targets + ' 个目标相册', sources + ' loose photos · ' + targets + ' destinations'), 'scope-count');
    const sourcesText = albums.filter(a => roles[a.path] === 'source').map(a => albumLabel(a.path)).join(t('、', ', '));
    const names = el('span');
    names.append(el('strong', t('散图来源', 'Photo sources')), el('small', sourcesText || '—'));
    summary.append(icon('camera'), names, icon('chevron'));
    summary.setAttribute('aria-label', t('调整相册范围', 'Change albums'));
    const strip = el('div', '', 'album-strip');
    for (const a of albums.filter(a => roles[a.path] === 'target')) {
      const cover = el('figure');
      const jpeg = scan.covers?.get(a.path);
      if (jpeg) {
        const img = el('img');
        img.alt = '';
        img.src = 'data:image/jpeg;base64,' + jpeg;
        cover.append(img);
      } else cover.append(icon('album'));
      cover.append(el('figcaption', albumLabel(a.path)));
      strip.append(cover);
    }
    panel.append(scope, details, strip);
    if (offset >= sources) offset = 0;
    if (sources > 30) panel.append(el('p', t('本批第 ', 'Batch ') + (offset + 1) + ' – ' + Math.min(sources, offset + 30), 'note'));
    if (!targets || !sources || targets > 24) {
      details.open = true;
      panel.append(el('p', t(...messages[targets > 24 ? 'tooMany' : 'scope']), 'note'));
    }
    const switcher = el('div', '', 'mode-switch');
    for (const flag of [false, true]) {
      const b = el('button', flag ? t('移动原图', 'Move') : t('保留原图', 'Keep originals'), 'mode');
      b.id = flag ? 'file-move' : 'file-copy';
      b.setAttribute('aria-pressed', String(move === flag));
      b.disabled = busy;
      b.onclick = () => { move = flag; render(); };
      switcher.append(b);
    }
    const action = button('file-now', t('一键智能分配', 'Auto-file photos'), distribute, 'button primary');
    action.disabled ||= !targets || !sources || targets > 24;
    panel.append(switcher, el('p', move
      ? t('先备份再请求系统授权。仅移动 DCIM 和 Pictures 中的照片，下载等其他目录只复制。重名或不确定的照片留在原位。', 'Android will ask before moving files from DCIM and Pictures. Downloads and other sources are copied. Uncertain photos stay put.')
      : t('先备份，再把匹配明确的照片复制到已有相册。拿不准的留在原位。', 'Back up first, then copy confident matches. Uncertain photos stay in place.'), 'note'),
      action, el('p', t('每批最多 30 张，每本最多取 4 张样片。系统提供的副本和备份可能不含 GPS 信息。', 'Up to 30 photos per batch, 4 examples per album. Copies and backups may omit GPS data.'), 'note'));
  }
  function renderHistory() {
    panel.append(el('h2', t('备份与撤回', 'Backups & undo')),
      el('p', t('备份含系统提供的照片副本和原位置，可能不含 GPS 信息。卸载前请导出。撤回会跳过已改动的文件。', 'System-provided copies may omit GPS. Export before uninstalling. Changed files are protected.'), 'note'));
    if (!batches.length) panel.append(el('p', t('还没有分配记录。', 'No batches yet.'), 'note'));
    for (const b of batches) {
      const row = el('article', '', 'batch');
      const remaining = b.applied + b.interrupted;
      const when = new Date(Number(b.id)).toLocaleString(t('zh-CN', 'en'), { dateStyle: 'medium', timeStyle: 'short' });
      const group = el('div', '', 'miniatures');
      for (const jpeg of b.images || []) {
        const img = el('img');
        img.alt = '';
        img.src = 'data:image/jpeg;base64,' + jpeg;
        group.append(img);
      }
      if (group.children.length) row.append(group);
      row.append(el('strong', (b.move ? t('移动', 'Move') : t('复制', 'Copy')) + ' · ' + when),
        el('p', t('备份 ' + b.count + ' 张，已分配 ' + b.applied + ' 张，已撤回 ' + b.undone + ' 张',
          b.count + ' backed up · ' + b.applied + ' filed · ' + b.undone + ' undone') + ' · ' + (b.bytes / 1048576).toFixed(1) + ' MiB', 'note'));
      if (b.interrupted) row.append(el('p', t('有未完成操作，可尝试撤回。', 'An operation was interrupted. Try undo.'), 'note'));
      const actions = el('div', '', 'actions');
      actions.append(button('export-' + b.id, t('导出备份', 'Export backup'), async () => {
        await request('export', { id: b.id });
        status.textContent = t('备份已导出至下载目录下的 PhotosHelper 文件夹。', 'Backup saved to Downloads/PhotosHelper.');
      }));
      if (remaining) actions.append(button('undo-' + b.id, t('撤回本次分配', 'Undo batch'), async () => {
        if (!confirm(b.move ? t('将照片移回原相册、移除本次副本？已改动的文件会保留。', 'Move originals back and remove new copies? Changed files will be protected.')
          : t('仅移除本次创建且未改动的副本？原图会保留。', 'Remove only the unchanged copies from this batch? Originals will stay.'))) return;
        const after = await request('undo', { id: b.id });
        const left = after.applied + after.interrupted;
        status.textContent = left ? t('还有 ' + left + ' 张未撤回。请检查文件改动、权限或重名。', left + ' protected. Check edits, access or name conflicts.')
          : t('已撤回本次分配，备份仍保留。', 'Batch undone. Your backup is retained.');
        await history();
      }));
      else actions.append(button('clear-' + b.id, t('删除备份', 'Delete backup'), async () => {
        if (confirm(t('永久删除这一批应用内备份？手机相册不会改变。', 'Permanently delete this backup? Albums will not change.'))) {
          await request('clear', { id: b.id });
          await history();
        }
      }));
      row.append(actions);
      panel.append(row);
    }
  }
  function go(page) {
    view = page;
    status.textContent = '';
    scan = null;
    results = [];
    move = false;
    render();
    window.scrollTo(0, 0);
  }
  function home() { go(''); }
  function link(id, title, subtitle, symbol, onClick) {
    const b = el('button', '', 'phone-link');
    b.id = id;
    b.type = 'button';
    const copy = el('span');
    copy.append(el('strong', title), el('small', subtitle));
    b.append(icon(symbol), copy, icon('chevron'));
    b.disabled = busy;
    b.onclick = onClick;
    return b;
  }
  function render() {
    const manual = view === 'manual';
    hero.hidden = !!view;
    workspace.hidden = !manual;
    $('footer').hidden = !manual;
    section.hidden = !view || manual;
    const launch = button('read-library', t('智能整理相册', 'Organize photos'), () => loadScope(true), 'button primary');
    launch.prepend(icon('spark'));
    const privacy = el('p', t('照片只在本机处理', 'Photos stay on this device'), 'privacy');
    privacy.prepend(icon('lock'));
    start.replaceChildren(launch,
      link('backups', t('备份与撤回', 'Backups & undo'), t('分配前自动备份', 'Automatic backup before filing'), 'backup', () => run(history)),
      link('sample', t('试用示例', 'Try a demo'), t('用示例照片体验', 'Use sample photos'), 'album', () => { go('manual'); $('#demo').click(); }),
      privacy);
    nav.replaceChildren();
    const active = manual ? 'manual' : view === 'history' ? 'backup' : 'album';
    for (const [key, text, action] of [['album', t('整理', 'Organize'), home],
      ['backup', t('备份', 'Backups'), () => run(history)], ['manual', t('手动', 'Manual'), () => go('manual')]]) {
      const tab = el('button', text);
      tab.id = 'tab-' + key;
      tab.prepend(icon(key));
      tab.disabled = busy;
      tab.onclick = action;
      if (key === active) tab.setAttribute('aria-current', 'page');
      nav.append(tab);
    }
    panel.replaceChildren();
    if (view === 'scope') {
      renderScope();
      if (!scan && !busy) panel.append(button('retry', t('重新读取相册', 'Read albums again'), () => loadScope(true), 'button primary'));
    }
    if (view === 'history') renderHistory();
    if (view === 'result') {
      panel.append(el('h2', t('分配结果', 'Results')));
      for (const r of results) {
        const row = el('div', '', 'album-row');
        const img = el('img');
        img.src = r.thumb;
        img.alt = '';
        row.append(img, el('span', r.name));
        if (!r.target) {
          const select = el('select');
          select.setAttribute('aria-label', t('指定相册 ', 'File manually ') + r.name);
          select.add(new Option(t('留在原位', 'Unchanged'), ''));
          for (const path of targetsForReview) select.add(new Option(albumLabel(path), path));
          select.value = r.choice || '';
          select.disabled = busy;
          select.onchange = () => { r.choice = select.value; render(); };
          row.append(select);
        } else row.append(el('strong', r.applied ? albumLabel(r.target) : t('留在原位', 'Unchanged')));
        panel.append(row);
      }
      const actions = el('div', '', 'actions');
      const picked = results.filter(r => !r.target && r.choice);
      if (picked.length) actions.append(button('file-picked', t('备份并分配所选 ', 'Back up & file ') + picked.length, async () => {
        const batch = await request('apply', { items: picked.map(r => ({ id: r.id, target: r.choice })), move });
        for (const r of picked) {
          r.applied = batch.ids.includes(r.id);
          r.target = r.choice;
        }
        status.textContent = t('手动分配完成，共 ', 'Manually filed ') + batch.applied + t(' 张。', ' photos.');
      }, 'button primary'));
      if (more > 0) actions.append(button('next-batch', t('下一批', 'Next batch'), () =>
        loadScope(false, offset + results.filter(r => !r.applied).length)));
      actions.append(button('review-batches', t('查看备份与撤回', 'Backups & undo'), history),
        button('rescan', t('继续整理', 'Scan again'), () => loadScope()));
      panel.append(actions);
    }
  }
  return { render, busy: () => busy, back() {
    if (!view || window.scrollY > 16) return false;
    home();
    return true;
  } };
}
