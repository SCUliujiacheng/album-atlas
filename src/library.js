import { extractEmbedding } from './embedding.js';
import { icon } from './phone-icons.js';
import { chooseKept, renderPhotos } from './phone-results.js';
import { chosenIndices, recoveryPlan, renderRecovery } from './recovery.js';
import { fileQueue, reviewPage, scopeCounts } from './library-queue.js';
export { matchLibrary } from './library-queue.js';

export function defaultRole(album) {
  if (/^Pictures\/Photos Helper \d{13}\/?$/i.test(album.path)) return 'ignore';
  const name = album.path.replace(/\/+$/, '').split('/').pop().toLowerCase();
  if (/^(camera|screenshots?|screen shots|downloads?|相机|截屏|截图|屏幕截图|下载)$/.test(name)) return 'source';
  return album.writable ? 'target' : 'ignore';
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

  let more = 0, targetsForReview = [], reviewing = false, continuous = false;
  let processing = false, stop = false, preview = null, recovery = null;
  let filter = '', duplicateNames = new Set();
  const stopButton = el('button', '', 'small-action');
  stopButton.id = 'stop-filing';
  stopButton.hidden = true;
  stopButton.onclick = () => {
    stop = true;
    stopButton.disabled = true;
    stopButton.textContent = t('正在安全停止…', 'Stopping safely…');
  };
  status.after(stopButton);
  const albumLabel = path => {
    const name = path.split('/').slice(-2)[0];
    if (duplicateNames.has(name.toLowerCase())) return path.slice(0, -1);
    return ({ camera: t('相机', 'Camera'), screenshots: t('截图', 'Screenshots'), download: t('下载', 'Downloads') })[name.toLowerCase()] || name;
  };
  let port, waiting, busy = false, view = '', scan, move = false, batches = [], results = [];
  const canLeave = () => view !== 'result' || !results.some(r => r.edited && !r.applied && r.choice)
    || confirm(t('手动选择还没有分配。放弃这些选择吗？', 'Discard your unfiled manual choices?'));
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
    runStale: ['这次整理的备份已变化，请重新打开备份页核对。', 'This filing run has changed. Reopen Backups to check it.'],
    badBackup: ['无法验证备份。请使用相册罗盘导出的完整备份 ZIP，保留原文件。', 'Backup verification failed. Use an intact photos helper backup ZIP. Keep the original archive.'],
    restoreAccess: ['需要完整照片权限才能比对现有文件。请在系统设置中允许访问全部照片后重试。', 'Allow full photo access in Settings to check for existing photos.'],
    restoreSpace: ['恢复空间不足。请为临时 ZIP、所选照片及系统运行预留空间。', 'Free up space for the temporary ZIP, selected photos and system storage.'],
    restoreLimit: ['备份过大。单批照片合计上限为 2 GiB。请在电脑上手动解压核对。', 'Backups over 2 GiB require manual extraction on a computer.'],
    restoreStale: ['备份已改变或预览已失效。请重新打开核对。', 'Backup changed or preview expired. Reopen it to check again.'],
    picker: ['无法打开系统文件选择器。请检查文件应用。', 'Cannot open the Android file picker. Check the Files app.'],
    permission: ['需要允许访问照片才能识别相册。也可以在下方手动选图。', 'Allow photo access or use the manual picker below.'],
    fullAccess: ['需要完整相册权限才能核对缺失的副本。未改动任何文件。', 'Full photo access is required to check missing copies. Nothing changed.'],
    archive: ['导出的 ZIP 丢失、已修改或校验失败。应用内备份已保留，请重新导出。', 'ZIP missing or changed. The in-app backup is safe. Export again.'],
    archiveSpace: ['空间不足，暂时无法核对 ZIP。应用内备份已保留。', 'Not enough room to check the ZIP. Your backup was kept.'],
    batchLimit: ['本批超过 2 GiB，未开始分配。请在预览中减少选择。', 'Batch exceeds 2 GiB. Select fewer photos in preview.'],
    backupNames: ['照片或路径无法安全备份，本批未开始分配。请核对重名文件、特殊字符或过长路径。', 'Cannot safely back up this batch. Check duplicate names, special characters or long paths.'],
    cancelled: ['已取消，手机相册未更改。', 'Cancelled. Your albums are unchanged.'],
    stale: ['相册内容已改变，请重新读取。', 'Album contents changed. Refresh the library.'],
    tooMany: ['每次最多选择 24 个目标相册，请把其余相册设为忽略。', 'Choose at most 24 destination albums.'],
    space: ['本批备份空间不足，请先腾出空间。', 'Free up storage for this batch’s backup.'],
    scope: ['至少选择一个散图来源和一个有样片的目标相册。', 'Choose a source and at least one album with photos.'],
    preview: ['本机模型加载失败，请重启应用再试。已完成的批次可在备份中查看。', 'Restart the app to reload the model. Check backups for any completed batches.'],
    unreadable: ['目标相册中有无法读取的样片。请检查相册或将它设为忽略。', 'An album example could not be read. Check the album or exclude it.'],
    stopped: ['已停止，本批未写入。可重新扫描继续整理。', 'Stopped before filing this batch. Scan again to continue.'],
    journal: ['有备份记录无法读取，为避免重复整理，已暂停新的分配。其他记录仍可在备份页查看。', 'A backup record is unreadable. New filing is paused. Other backups are still accessible.'],
  };
  async function run(task, preserve = false) {
    if (busy) return;
    busy = true;
    status.textContent = '';
    section.setAttribute('aria-busy', 'true');
    const previousY = preserve ? window.scrollY : 0;
    if (!preserve) window.scrollTo(0, 0);
    render();
    try { await task(); }
    catch (error) {
      const summary = error.completed;
      const prior = summary ? t('此前已处理 ' + summary.processed + ' 张，已分配 ' + summary.applied + ' 张。', summary.processed + ' processed, ' + summary.applied + ' filed before this batch. ') : '';
      status.textContent = prior + t(...(messages[error.message] || [
        '操作未完成。请检查权限、空间及「备份与撤回」中的本次记录。',
        'Could not finish. Check access, storage and the latest backup.',
      ]));
      if (view === 'recovery') {
        recovery = null;
        view = 'history';
      } else if (view === 'scope' || view === 'result') {
        view = 'scope';
        preview = null;
        scan = null;
        results = [];
      }
    } finally {
      processing = false;
      stopButton.hidden = true;
      busy = false;
      section.setAttribute('aria-busy', 'false');
      render();
      window.scrollTo(0, status.textContent ? 0 : previousY);
    }
  }
  function button(id, text, task, style = 'small-action') {
    const b = el('button', text, style);
    b.id = id;
    b.type = 'button';
    b.disabled = busy || !port;
    b.onclick = () => run(task, id.startsWith('detail-'));
    return b;
  }
  async function loadScope(authorize = false) {
    preview = null;
    view = 'scope';
    filter = '';
    continuous = false;
    reviewing = false;
    results = [];
    scan = null;
    status.textContent = t('正在读取本机相册…', 'Reading albums…');
    render();
    scan = await request(authorize ? 'authorize' : 'scan');
    duplicateNames = new Set();
    const names = new Set();
    for (const a of scan.albums) {
      const name = a.path.split('/').slice(-2)[0].toLowerCase();
      if (names.has(name)) duplicateNames.add(name);
      names.add(name);
      if (!['source', 'target', 'ignore'].includes(roles[a.path])) roles[a.path] = defaultRole(a);
    }
    const paths = scan.albums.filter(a => a.writable && roles[a.path] === 'target').slice(0, 24).map(a => a.path);
    const { covers } = await request('covers', { paths });
    scan.covers = new Map(paths.map((p, i) => [p, covers[i]]));
    status.textContent = '';
  }
  let historyFilter = '';
  async function history(query = historyFilter) {
    recovery = null;
    preview = null;
    results = [];
    view = 'history';
    batches = (await request('history', { query })).batches;
    historyFilter = query;
    for (const b of batches.slice(0, 6)) {
      if (b.damaged || b.archived) continue;
      b.images = (await request('mini', { id: b.id })).images;
    }
  }
  async function thumbnail(item) {
    const { jpeg } = await request('thumb', { id: item.id });
    return { thumb: 'data:image/jpeg;base64,' + jpeg };
  }
  async function read(item, dual) {
    if (dual) {
      const { jpeg, descriptor } = await request('embed', { id: item.id });
      return { vector: descriptor, thumb: 'data:image/jpeg;base64,' + jpeg };
    }
    const { thumb } = await thumbnail(item);
    const image = new Image();
    image.src = thumb;
    try { await image.decode(); } catch { throw new Error('unreadable'); }
    try {
      const { vector } = await extractEmbedding(image, { requiredModel: true });
      return { vector, thumb };
    } catch { throw new Error('preview'); }
  }
  async function openReview(next = false) {
    status.textContent = t('正在读取待确认的照片…', 'Loading photos for review…');
    const plan = next ? await request('next') : await request('prepare', { roles, review: true });
    results = await reviewPage(plan, thumbnail);
    targetsForReview = [...new Set(plan.refs.map(r => r.path))];
    more = plan.total - plan.offset - results.length;
    reviewing = true;
    view = 'result';
    scan = null;
    status.textContent = t('选定相册后再确认分配。未选择的照片会保留在待确认中。', 'Choose albums and confirm. Other photos stay in review.');
  }
  async function distribute(next = false, previewOnly = false) {
    processing = true;
    stop = false;
    stopButton.disabled = false;
    stopButton.hidden = false;
    stopButton.textContent = t('停止整理', 'Stop filing');
    render();
    const result = await fileQueue({
      request, read, roles, move, continuous: continuous && !move, next, stopped: () => stop, preview: previewOnly, review: reviewing,
      previousExamples: preview?.examples,
      progress(n, total, plan) {
        const current = Math.max(0, n - plan.refs.length) + plan.offset;
        status.textContent = current === 0
          ? t('正在读取本机模型与样片 ', 'Loading model & examples ') + n + ' / ' + plan.refs.length
          : t('正在本机识别照片 ', 'Analyzing on device ') + current + ' / ' + plan.total;
      },
      saving() {
        status.textContent = t('正在备份并核对文件，已开始的写入会安全完成。', 'Backing up and verifying. Active writes will finish safely.');
      },
    });
    const { applied, moved, processed, pages } = result;
    results = result.results;
    targetsForReview = [...new Set(result.refs.map(r => r.path))];
    more = result.more;
    view = 'result';
    scan = null;
    if (previewOnly) {
      preview = { offset: result.offset, total: result.total, examples: more ? result.examples : null };
      status.textContent = '';
      return;
    }
    const rate = Math.round(100 * applied / processed);
    status.textContent = (result.stopped ? t('已停止。', 'Stopped. ') : '') +
      (processed ? t('自动分配率 ' + rate + '%。', rate + '% filed automatically. ') : '') + t(
      (moved ? '移动 ' + moved + ' 张，' : '') + '复制 ' + (applied - moved) + ' 张，待确认 ' + (processed - applied) + ' 张。' + (more ? '还有 ' + more + ' 张未处理。' : ''),
      moved + ' moved · ' + (applied - moved) + ' copied · ' + (processed - applied) + ' to review · ' + more + ' remaining.',
    ) + (pages > 1 ? t('已处理 ' + pages + ' 批。可在备份页整次或逐批撤回。', ' Processed ' + pages + ' batches. Undo together or separately in Backups.') : '');
  }
  function renderScope() {
    if (!scan || processing) return;
    const albums = scan.albums;
    const {pending: sources, review, kept, targets} = scopeCounts(albums, roles);
    const details = el('details');
    const summary = el('summary');
    details.append(summary);
    const refresh = () => {
      const y = window.scrollY;
      continuous = false;
      try { localStorage.setItem('atlas-roles', JSON.stringify(roles)); } catch { /* use in memory */ }
      render();
      panel.querySelector('details').open = true;
      window.scrollTo(0, y);
    };
    if (albums.length > 8) {
      const search = el('input');
      search.id = 'filter-albums';
      search.type = 'search';
      search.disabled = busy;
      search.placeholder = t('按相册名称或路径查找', 'Find an album by name or path');
      search.setAttribute('aria-label', search.placeholder);
      search.value = filter;
      search.oninput = () => {
        filter = search.value;
        for (const row of details.querySelectorAll('.album-row')) {
          row.hidden = !row.dataset.path.includes(filter.trim().toLowerCase());
        }
      };
      details.append(search);
      const tools = el('div', '', 'actions');
      for (const [key, text] of [['clear-targets', t('取消所有目标', 'Clear destinations')], ['default-roles', t('恢复默认范围', 'Reset scope')]]) {
        const edit = el('button', text, 'small-action');
        edit.id = key;
        edit.disabled = busy;
        edit.onclick = () => {
          filter = '';
          for (const album of albums) {
            if (key === 'default-roles') roles[album.path] = defaultRole(album);
            else if (roles[album.path] === 'target') roles[album.path] = 'ignore';
          }
          refresh();
        };
        tools.append(edit);
      }
      details.append(tools);
    }
    for (const a of albums) {
      const row = el('label', '', 'album-row');
      row.dataset.path = a.path.toLowerCase();
      row.hidden = !row.dataset.path.includes(filter.trim().toLowerCase());
      const select = el('select');
      select.disabled = busy;
      for (const [role, name] of [['source', t('散图来源', 'Source')], ['target', t('目标相册', 'Album')], ['ignore', t('忽略', 'Ignore')]]) {
        if (role === 'target' && !a.writable) continue;
        select.add(new Option(name, role, false, roles[a.path] === role));
      }
      select.onchange = () => {
        roles[a.path] = select.value;
        refresh();
      };
      row.append(el('span', a.path.slice(0, -1) + ' · ' + a.count), select);
      details.append(row);
    }
    panel.append(el('h2', t('本次整理', 'This batch')));
    if (scan.partial) panel.append(button('change-access', t('仅显示已授权照片 · 重新选择', 'Limited access · Change selection'), () => loadScope(true)));
    const scope = el('p', (review || kept ? t(sources + ' 张待整理', sources + ' pending')
      : t(sources + ' 张散图', sources + (sources === 1 ? ' loose photo' : ' loose photos'))) +
      t(' · ' + targets + ' 个目标相册', ' · ' + targets + (targets === 1 ? ' destination' : ' destinations')), 'scope-count');
    const sourcesText = albums.filter(a => roles[a.path] === 'source').map(a => albumLabel(a.path)).join(t('、', ', '));
    const names = el('span');
    names.append(el('strong', t('散图来源', 'Photo sources')), el('small', sourcesText || '—'));
    summary.append(icon('camera'), names, icon('chevron'));
    summary.setAttribute('aria-label', t('调整相册范围', 'Change albums'));
    const strip = el('div', '', 'album-strip');
    for (const a of albums.filter(a => roles[a.path] === 'target').slice(0,24)) {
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
    const selected = albums.filter(a => roles[a.path] === 'target' && a.writable);
    const expanded = !scan.partial && selected.length >= 4 && selected.length <= 6 &&
      selected.every(a => a.count >= 16);
    if (!scan.partial && targets <= 24 && selected.filter(a => a.count >= 3).length >= 2) {
      const lone = selected.filter(a => a.count === 1);
      const note = el('p', t('双模型核对照片细节和整体内容，意见不一致时留给你确认。',
        'Two offline models compare detail and content. Disagreements stay in review.'), 'note');
      if (expanded) note.append(el('span', t('每本取 16 张样片，分成四组交叉核对。首次识别会稍慢。',
        'Comparing 16 examples per album in four groups. The first pass takes longer.'), 'expanded-examples'));
      if (lone.length) {
        const names = lone.map(a => albumLabel(a.path)).join(t('、', ', '));
        note.append(el('span', t(names + (lone.length === 1 ? '只有一张样片，分配到这本相册需要你确认。' : '各只有一张样片，分配到这些相册需要你确认。'),
          'Only one example in ' + names + '. Review these matches manually.'), 'one-example'));
      }
      panel.append(note);
    } else if (targets && targets <= 24) {
      panel.append(el('p', scan.partial ? t('部分授权下使用基础模型。', 'Limited access uses the basic model.') :
        t('当前使用基础模型。至少选择两本各有 3 张照片的相册，即可用双模型核对。',
          'Using the basic model. Select two or more albums with at least 3 photos each to use both models.'), 'note'));
    }
    if (kept) {
      const keptBar = el('div', '', 'keep-toolbar kept-summary');
      keptBar.append(el('strong', t('已留原位 · ' + kept + ' 张', 'Kept in place · ' + kept)),
        button('reopen-kept', t('重新加入待确认', 'Return to review'), async () => {
          if (!confirm(t('将所选来源中已留原位的 ' + kept + ' 张照片全部放回待确认？原文件不变。',
            'Return all ' + kept + ' kept photos in these sources to review? Files will stay unchanged.'))) return;
          const { reopened } = await request('reopenKept', { roles });
          await loadScope();
          status.textContent = t('已重新加入待确认 ' + reopened + ' 张。', 'Returned to review · ' + reopened);
        }));
      panel.append(keptBar);
    }
    if ((scan.hasFiledPhotos || kept) && !sources && !review) {
      panel.append(el('p', t('当前范围没有待整理的照片。已分配的照片不会重复入队。可查看之前的分配记录，或展开上方选项更改来源。',
        'Nothing left in this selection. Filed photos stay out of the queue. Check your backups or change the source folders.'), 'note'),
        button('completed-backups', t('查看备份与撤回', 'Backups & undo'), history));
      return;
    }
    if (!targets || (!sources && !review) || targets > 24) {
      details.open = true;
      panel.append(el('p', t(...messages[targets > 24 ? 'tooMany' : 'scope']), 'note'));
    }
    if (review) {
      const reviewBar = el('div', '', 'review-bar');
      const check = button('review-photos', t('待确认 · ' + review + ' 张', 'Review ' + review + (review === 1 ? ' photo' : ' photos')), openReview);
      check.disabled ||= !targets || targets > 24;
      const suggest = button('suggest-review', t('查看建议', 'Suggestions'), () => {
        reviewing = true;
        return distribute(false, true);
      });
      suggest.disabled ||= check.disabled;
      reviewBar.append(check, suggest, button('retry-photos', t('重新识别', 'Requeue'), async () => {
        if (!confirm(t('把所选来源的待确认照片放回待整理列表？这一步不会更改照片。', 'Return these photos to the unfiled list? No photos will change.'))) return;
        await request('resetReview', { roles });
        await loadScope();
      }));
      panel.append(reviewBar);
    }
    const switcher = el('div', '', 'mode-switch');
    for (const flag of [false, true]) {
      const b = el('button', flag ? t('移动原图', 'Move') : t('保留原图', 'Keep originals'), 'mode');
      b.id = flag ? 'file-move' : 'file-copy';
      b.setAttribute('aria-pressed', String(move === flag));
      b.disabled = busy;
      b.onclick = () => { move = flag; continuous = false; render(); };
      switcher.append(b);
    }
    const action = button('file-now', t('一键智能分配', 'Auto-file photos'), distribute, 'button primary');
    action.disabled ||= !targets || !sources || targets > 24;
    panel.append(switcher, el('p', move
      ? t('先备份再请求系统授权。仅移动 DCIM 和 Pictures 中的照片，下载等其他目录只复制。重名或不确定的照片留在原位。', 'Android will ask before moving files from DCIM and Pictures. Downloads and other sources are copied. Uncertain photos stay put.')
      : t('先备份，再把匹配明确的照片复制到已有相册。拿不准的留在原位。', 'Back up first, then copy confident matches. Uncertain photos stay in place.'), 'note'));
    if (sources > 30) {
      if (!move) {
        const all = el('label', '', 'continuous');
        const input = el('input');
        input.type = 'checkbox';
        input.id = 'all-batches';
        input.checked = continuous;
        input.disabled = busy;
        input.onchange = () => { continuous = input.checked; render(); };
        all.append(input, el('span', t('连续整理全部 ' + sources + ' 张', 'Process all ' + sources + ' photos')));
        panel.append(all);
      }
      panel.append(el('p', continuous && !move
        ? t('请保持应用在前台。每 30 张单独备份，随时可以停止。', 'Keep the app open. Separate backups every 30 photos. Stop any time.')
        : t('本批处理前 30 张。', 'This batch processes the first 30 photos.'), 'note'));
    }
    if (sources) {
      const previewButton = button('preview-plan', t('先看分配建议', 'Preview suggestions'),
        () => distribute(false, true), 'button outline');
      previewButton.disabled ||= action.disabled;
      panel.append(action, previewButton, el('p', t('预览每次最多 30 张，确认前不写入。',
        'Preview up to 30 at a time before writing. ') + (expanded ? '' :
        t('每本最多取 4 张样片。', 'Up to 4 examples per album. ')) +
        t('系统提供的副本和备份可能不含 GPS 信息。', 'Copies and backups may omit GPS.'), 'note'));
    }
  }
  async function openRecovery(id) {
    status.textContent = t('正在核对照片和备份，暂不写入…', 'Checking the backup and existing photos. No writes yet…');
    const plan = id ? await request('recoverLocal', { id }) : await request('importBackup');
    recovery = recoveryPlan(plan);
    view = 'recovery';
    status.textContent = '';
  }
  async function applyRecovery() {
    const indices = chosenIndices(recovery);
    if (!indices.length || !confirm(t('确认从备份恢复 ' + indices.length + ' 张？只新增文件，不删除已有照片。恢复操作不会加入分配撤回记录。',
      'Restore ' + indices.length + ' from backup? Only new files will be added. This action has no automatic undo.'))) return;
    status.textContent = t('正在重新验证备份并恢复照片，请保持应用打开…', 'Rechecking and restoring. Keep the app open…');
    const { results } = await request('restoreSelected', { token: recovery.token, indices });
    for (const { index, state } of results) recovery.rows[index].state = state;
    recovery.completed = true;
    status.textContent = '';
  }
  function renderRun(group, when) {
    const { runId, ids, remaining } = group;
    const bar = el('section', '', 'run-summary');
    bar.append(el('strong', t('连续整理 · ', 'Filing run · ') + when),
      el('p', t('共 ' + ids.length + ' 批，尚有 ' + remaining + ' 张可核对。原图和备份会保留。',
        ids.length + ' batches · ' + remaining + ' left to check. Originals and backups stay intact.'), 'note'));
    bar.append(button('revert-run-' + ids[0], t('撤回整次整理', 'Undo entire run'), async () => {
      if (!confirm(t('撤回这次连续整理的 ' + ids.length + ' 批？将核对 ' + remaining + ' 张，只移除原图完整、未改动的副本。保留备份。',
        'Undo these ' + ids.length + ' batches? Check ' + remaining + ' copies. Only unchanged copies with intact originals will be removed. Keep backups.'))) return;
      status.textContent = t('正在核对原图并逐批撤回，请保持应用打开…', 'Checking originals and undoing batches. Keep the app open…');
      let after;
      try {
        after = await request('undoRun', { runId, ids, remaining });
      } finally {
        await history('');
      }
      status.textContent = t('本次撤回 ' + after.undone + ' 张。', after.undone + ' copies undone. ') + (after.remaining ?
        t('还有 ' + after.remaining + ' 张受保护，请逐批检查原图、改动和权限。', after.remaining + ' protected. Check originals, edits and permissions per batch.') :
        t('原图和备份已保留。', 'Originals and backups kept.'));
    }, 'button outline'));
    return bar;
  }
  function renderHistory() {
    panel.append(el('h2', t('备份与撤回', 'Backups & undo')),
      el('p', t('备份含系统提供的照片副本和原位置，可能不含 GPS 信息。卸载前请导出。撤回会跳过已改动的文件。', 'System-provided copies may omit GPS. Export before uninstalling. Changed files are protected.'), 'note'));
    panel.append(button('import-backup', t('从备份 ZIP 恢复照片', 'Restore from backup ZIP'), openRecovery, 'button outline'),
      el('p', t('仅打开可信的相册罗盘备份。先核对完整性和已有照片，再选择恢复。', 'Use only trusted photos helper backups. Verify first, then choose what to restore.'), 'note'));
    if (batches.length || historyFilter) {
      const search = el('form', '', 'backup-search');
      search.setAttribute('role', 'search');
      const input = el('input');
      input.type = 'search';
      input.id = 'backup-query';
      input.disabled = busy;
      input.value = historyFilter;
      input.maxLength = 255;
      input.placeholder = t('文件名或相册路径', 'File or album path');
      input.setAttribute('aria-label', input.placeholder);
      const submit = el('button', t('搜索', 'Search'), 'small-action');
      submit.type = 'submit';
      submit.disabled = busy;
      search.onsubmit = e => {
        e.preventDefault();
        run(() => history(input.value.trim()));
      };
      search.append(input, submit);
      panel.append(search);
      if (historyFilter) panel.append(button('reset-backups', t('查看全部备份', 'Show all backups'), () => history('')));
    }
    if (!batches.length) panel.append(el('p', historyFilter ? t('没有找到匹配的备份。', 'No matching backups.')
      : t('还没有分配记录。', 'No batches yet.'), 'note'));
    // A filtered view can hide other batches. Only offer multi-batch undo
    // on complete, undamaged history, using an explicit native run ID.
    const groups = new Map();
    if (!historyFilter && !batches.some(b => b.damaged)) {
      for (const b of batches) {
        if (!b.runId) continue;
        if (!groups.has(b.runId)) groups.set(b.runId, { runId:b.runId, ids:[], remaining:0, copy:true });
        const group = groups.get(b.runId);
        group.ids.push(b.id);
        group.remaining += b.applied + b.interrupted;
        group.copy &&= b.move === false;
      }
    }
    for (const b of batches) {
      const row = el('article', '', 'batch');
      const remaining = b.applied + b.interrupted;
      const when = new Date(Number(b.id)).toLocaleString(t('zh-CN', 'en'), { dateStyle: 'medium', timeStyle: 'short' });
      const runGroup = groups.get(b.runId);
      if (runGroup?.copy && runGroup.ids.length > 1 && runGroup.remaining && b.id === runGroup.ids[0]) {
        panel.append(renderRun(runGroup, when));
      }
      if (b.damaged) {
        row.append(el('strong', when), el('p', t('无法读取本批记录，照片与备份均已保留。', 'Unreadable record. Files left untouched.'), 'note'));
        panel.append(row);
        continue;
      }
      const group = el('div', '', 'miniatures');
      for (const jpeg of b.images || []) {
        const img = el('img');
        img.alt = '';
        img.src = 'data:image/jpeg;base64,' + jpeg;
        group.append(img);
      }
      if (group.children.length) row.append(group);
      const size = b.bytes >= 1048576 ? (b.bytes / 1048576).toFixed(1) + ' MiB'
        : b.bytes >= 1024 ? Math.ceil(b.bytes / 1024) + ' KiB' : b.bytes + ' B';
      row.append(el('strong', (b.move ? t('移动', 'Move') : t('复制', 'Copy')) + ' · ' + when),
        el('p', t('备份 ' + b.count + ' 张，已分配 ' + b.applied + ' 张，已撤回 ' + b.undone + ' 张',
          b.count + ' backed up · ' + b.applied + ' filed · ' + b.undone + ' undone') + ' · ' + size, 'note'));
      if (b.match) row.append(el('p', b.match, 'note backup-match'));
      if (b.interrupted) row.append(el('p', t(b.interrupted + ' 张写入中断，可尝试撤回。', b.interrupted + ' interrupted. Try undo.'), 'note'));
      if (b.unfiled) row.append(el('p', t(b.unfiled + ' 张未分配，仍在原位。', b.unfiled + ' not filed.'), 'note'));
      if (b.released) row.append(el('p', t(b.released + ' 张已解除分配。', b.released + ' released.'), 'note'));
      if (b.archived) row.append(el('p', t('原图备份已转存至下载目录，请保管 ZIP。仍可撤回未改动的文件。', 'Originals archived to Downloads. Keep the ZIP. Unchanged files can still be undone.'), 'note'));
      const actions = el('div', '', 'actions');
      if (!b.archived) actions.append(button('export-' + b.id, t('导出备份', 'Export backup'), async () => {
        await request('export', { id: b.id });
        b.exported = true;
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
        const current = batches.find(item => item.id === b.id);
        if (current && left && after.applied) current.checkMissing = true;
      }));
      else actions.append(button('clear-' + b.id, t('删除备份', 'Delete backup'), async () => {
        if (confirm(t('永久删除这一批应用内备份？手机相册不会改变。', 'Permanently delete this backup? Albums will not change.'))) {
          await request('clear', { id: b.id });
          await history();
        }
      }));
      if (!b.archived) actions.append(button('recover-' + b.id, t('找回原图', 'Restore originals'), () => openRecovery(b.id)));
      actions.append(button('detail-' + b.id, b.items ? t('收起明细', 'Hide files') : t('照片去向', 'Show files'), async () => {
        b.items = b.items ? null : (await request('details', { id: b.id })).items;
      }));
      if (b.checkMissing) actions.append(button('missing-' + b.id, t('核对缺失的目标照片', 'Check missing files'), async () => {
        if (!confirm(t('若目标照片已找不到且原图完整，将原图重新列入待整理。不会删除照片，备份仍保留。继续吗？', 'Requeue intact originals whose filed photos are missing? No files will be deleted. Backups are kept.'))) return;
        const {count} = await request('releaseMissing', {id: b.id});
        status.textContent = t('已重新列入待整理 ' + count + ' 张。其他冲突仍保留。', count + ' returned to the queue. Other conflicts remain protected.');
        await history();
      }));
      if (b.exported && !b.archived && remaining && !b.interrupted) {
        actions.append(button('archive-' + b.id, t('释放备份空间', 'Free space'), async () => {
          if (!confirm(t('核对下载目录中的 ZIP 后，删除本批应用内原图备份？保留分配记录和撤回功能。请勿删除 ZIP。', 'Verify the ZIP in Downloads and remove in-app backup images? Filing records and undo stay available. Keep your ZIP.'))) return;
          await request('archive', { id: b.id });
          await history();
          status.textContent = t('已核对 ZIP 并释放应用内备份空间。', 'ZIP verified. In-app space reclaimed.');
        }));
      }
      row.append(actions);
      if (b.items) {
        const list = el('ol', '', 'batch-items');
        for (const item of b.items) {
          const state = item.state === 'undone' ? t('已撤回', 'Undone')
            : item.state === 'released' ? t('副本缺失，已解除分配', 'Missing copy, released')
            : item.state === 'conflict' ? t('重名，未移动', 'Name conflict, not moved')
            : item.state === 'writing' || item.state === 'deleting' ? t('操作中断', 'Interrupted')
            : item.state === 'applied' ? item.move ? t('已移动', 'Moved') : t('已复制', 'Copied')
            : t('未分配', 'Not filed');
          const line = el('li');
          line.append(el('b', state), el('span', item.source), el('span', '→ ' + item.dest));
          list.append(line);
        }
        row.append(list);
      }
      panel.append(row);
    }
  }
  function go(page) {
    if (!canLeave()) return;
    preview = null;
    recovery = null;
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
    const active = manual ? 'manual' : ['history', 'recovery'].includes(view) ? 'backup' : 'album';
    for (const [key, text, action] of [['album', t('整理', 'Organize'), home],
      ['backup', t('备份', 'Backups'), () => { if (canLeave()) run(history); }], ['manual', t('手动', 'Manual'), () => go('manual')]]) {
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
    if (view === 'recovery') renderRecovery({ plan: recovery, panel, el, button, t, busy, apply:applyRecovery, history });
    if (view === 'result' && !processing) {
      panel.append(el('h2', preview ? t('分配预览', 'Preview') : reviewing ? t('待确认', 'Review photos')
        : continuous ? t('最近一批', 'Last batch') : t('分配结果', 'Results')));
      if (preview) {
        const range = (preview.offset + 1) + '–' + (preview.offset + results.length) + ' / ' + preview.total;
        const title = el('div', '', 'preview-tools');
        const clear = el('button', t('清空选择', 'Clear selection'), 'small-action');
        clear.id = 'clear-picks';
        clear.disabled = busy || !results.some(r => r.choice);
        clear.onclick = () => {
          for (const r of results) {
            r.choice = '';
            if (r.groupChoice) {
              delete r.groupChoice;
              r.edited = false;
            }
          }
          render();
        };
        title.append(el('strong', range), clear);
        panel.append(title, el('p', t('点缩略图对照样片。仅预选匹配明确的照片，确认后才会备份和分配。',
          'Tap a photo to compare. Only strong matches are preselected. Confirm to back up and file.') +
          (reviewing ? t('未选的仍在待确认中。', ' Others stay in review.') : t('未选的仍在待整理中。', ' Others stay pending.')), 'note'));
      }
      const picked = results.filter(r => !r.target && r.choice && !r.unreadable);
      const update = () => {
        const y = window.scrollY;
        const i = [...panel.querySelectorAll('.photo-row select')].indexOf(document.activeElement);
        render();
        if (i >= 0) panel.querySelectorAll('.photo-row select')[i]?.focus({preventScroll:true});
        window.scrollTo(0, y);
      };
      if (reviewing) {
        const rows = results.filter(r => r.thumb && !r.unreadable && !r.applied && !r.conflict && !r.target);
        if (rows.length && !picked.length) {
          const keep = el('button', t('已核对，留在原位', 'Keep in place'), 'small-action');
          keep.id = 'keep-reviewed';
          keep.disabled = busy;
          const hasNext = more > 0 && rows.length === results.filter(r => !r.applied).length;
          keep.onclick = () => chooseKept({ rows, t, el, hasNext, save: (ids, advance) => run(async () => {
            const { kept, canContinue } = await request('keepReviewed', advance ? { ids, continueReview: true } : { ids });
            const saved = t('已留原位 ' + kept + ' 张。照片未改动。', 'Kept in place · ' + kept + '. Files unchanged.');
            // The keep is durable even if the next page cannot be loaded.
            // Retire the old actions before loading and reuse only this plan's examples.
            results = [];
            more = 0;
            try {
              if (advance && canContinue && kept === ids.length) {
                if (preview) await distribute(true, true);
                else await openReview(true);
              } else {
                await loadScope();
              }
              status.textContent = saved;
            } catch (error) {
              preview = null;
              reviewing = false;
              view = 'scope';
              scan = null;
              status.textContent = saved + ' ' + t('请重新读取相册后继续核对。', 'Read albums again to continue reviewing.');
            }
          }) });
          panel.append(keep, el('p', t('没有合适的相册？选好后移出待确认，随时可重新加入。',
            'No matching album? Pick photos to take out of review. You can bring them back.'), 'note'));
        }
      }
      renderPhotos({ panel, results, targets: targetsForReview, albumLabel, t, el, busy, update });
      const actions = el('div', '', 'actions');
      const leave = task => () => { if (canLeave()) return task(); };
      if (more > 0 && results.length) {
        const next = button('next-batch', preview ? t('预览下一批', 'Preview next batch') : t('下一批', 'Next batch'),
          leave(() => reviewing && !preview ? openReview(true) : distribute(true, !!preview)));
        next.disabled ||= !preview && picked.length > 0;
        actions.append(next);
      }
      actions.append(button('rescan', preview ? t('返回整理范围', 'Back to albums') : t('继续整理', 'Scan again'), leave(() => loadScope())),
        button('review-batches', t('查看备份与撤回', 'Backups & undo'), leave(history)));
      if (picked.length || preview) {
        const bar = el('div', '', 'commit-bar');
        const moves = move ? picked.filter(r => /^(DCIM|Pictures)\//.test(r.path) && !r.path.includes('..')).length : 0;
        const copies = picked.length - moves;
        const label = !picked.length ? t('尚未选择照片', 'No photos selected') :
          t('备份并', 'Back up & ') + [
            moves && t('移动 ' + moves + ' 张', 'move ' + moves),
            copies && t('复制 ' + copies + ' 张', 'copy ' + copies),
          ].filter(Boolean).join(t('、', ' + '));
        const commit = button('file-picked', label, async () => {
          status.textContent = t('正在备份和核对所选照片…', 'Backing up and checking your selection…');
          const batch = await request('apply', { items: picked.map(r => ({ id: r.id, target: r.choice })), move });
          for (const r of picked) {
            r.applied = batch.ids.includes(r.id);
            r.moved = batch.moved.includes(r.id);
            if (r.applied) r.target = r.choice;
            else r.conflict = true;
            r.choice = '';
            r.edited = false;
          }
          status.textContent = t('手动分配完成，共 ' + batch.applied + ' 张。',
            'Manually filed ' + batch.applied + (batch.applied === 1 ? ' photo.' : ' photos.')) +
            (batch.applied < picked.length ? t('未完成的照片已留在原位。', ' Other photos stayed in place.') : '');
        }, 'button primary');
        commit.disabled ||= !picked.length;
        bar.append(commit);
        panel.append(bar);
      }
      panel.append(actions);
    }
  }
  return { render, busy: () => busy, back() {
    const keepDialog = document.querySelector('.keep-review[open]');
    if (keepDialog) { keepDialog.close(); return true; }
    if (!view || window.scrollY > 16) return false;
    if (view === 'recovery') { run(history); return true; }
    home();
    return true;
  } };
}
